#!/usr/bin/env node
/* Ensaio do rollback v1 → v2.1 → v1 sobre um banco SQLite em memória (sem Cloudflare, sem rede).
   Prova, por teste, que publicar a v2.1 e voltar para a v1 não perde nem altera dado algum:
   · estaticamente: tudo o que a v2.1 faz no /dash é SELECT, e o tratamento do /ev (a única escrita) é IDÊNTICO ao da v1;
   · na prática: eventos gravados enquanto a v2.1 está no ar continuam lidos pela v1 depois do rollback, o esquema da tabela não muda
     e as chamadas ao /dash não escrevem nada.
   Uso: node --no-warnings worker/superacao-analytics/testar-rollback.js */
const { DatabaseSync } = require("node:sqlite");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");

let ok = 0, falhas = 0;
const t = (nome, cond, det) => { if(cond){ ok++; console.log("PASSOU  | " + nome); } else { falhas++; console.log("FALHOU  | " + nome + (det ? " | " + det : "")); } };
const lerFonte = f => fs.readFileSync(path.join(__dirname, f), "utf8").replace(/\r\n/g, "\n");
const compacta = s => s.replace(/\s+/g, " ").trim();

/* ---- 1. análise estática ---- */
const v1src = lerFonte("index.v1-producao.js"), v21src = lerFonte("index.v2.1-otimizada.js"), v2src = lerFonte("index.js");
const trechoEv = src => { const i = src.indexOf("url.pathname === '/ev'"), j = src.indexOf("url.pathname === '/dash'"); return compacta(src.slice(i, j)); };
t("1. o tratamento do /ev (única escrita) é IDÊNTICO na v1 e na v2.1", trechoEv(v1src) === trechoEv(v21src) && trechoEv(v1src).includes("INSERT INTO eventos"));
t("1b. o tratamento do /ev é IDÊNTICO na v1 e na v2", trechoEv(v1src) === trechoEv(v2src));
const sqls = src => [...src.matchAll(/(?:prepare|q|qRank)\(\s*`([\s\S]*?)`/g)].map(m => compacta(m[1]));
const dashSrc = src => src.slice(src.indexOf("url.pathname === '/dash'"));
const sqlsDash = sqls(dashSrc(v21src));
t("1c. a v2.1 tem " + sqlsDash.length + " comando(s) SQL no /dash e todos são SELECT", sqlsDash.length === 2 && sqlsDash.every(s => /^SELECT\b/i.test(s)), JSON.stringify(sqlsDash.map(s => s.slice(0, 20))));
t("1d. o /dash da v2.1 nunca chama .run() (escrita): só .all() de SELECT, via um único ponto de acesso ao banco", !/[.]run[(]/.test(dashSrc(v21src)) && (dashSrc(v21src).match(/[.]prepare[(]/g) || []).length === 1);
t("1e. a v2.1 não usa KV, R2, Durable Objects, cache nem outro armazenamento (só env.DB e env.PAINEL_CHAVE)", [...v21src.matchAll(/env\.(\w+)/g)].every(m => ["DB", "PAINEL_CHAVE"].includes(m[1])), [...new Set([...v21src.matchAll(/env\.(\w+)/g)].map(m => m[1]))].join(","));

/* ---- 2. ensaio com banco ---- */
function d1(db, contador){
  return { prepare(sql){ return { bind(...args){ const st = db.prepare(sql); return {
    all: async () => ({ results: st.all(...args).map(r => ({ ...r })) }),
    run: async () => { contador.escritas++; st.run(...args); return {}; }
  }; } }; } };
}
(async () => {
  const imp = async f => (await import(pathToFileURL(path.join(__dirname, f)).href)).default;
  const v1 = await imp("index.v1-producao.js"), v21 = await imp("index.v2.1-otimizada.js");
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE eventos (ts INTEGER, ev TEXT, cidade TEXT, area TEXT, fonte TEXT, item TEXT, n INTEGER, sid TEXT, dispositivo TEXT, uf_ip TEXT, cidade_ip TEXT)");
  const ins = db.prepare("INSERT INTO eventos VALUES (?,?,?,?,?,?,?,?,?,?,?)"); const agora = Date.now();
  for(let i = 0; i < 2000; i++) ins.run(agora - (i % 300) * 864e5 / 4, ["visitou", "clique_curso", "clique_vaga", "selecionou_municipio"][i % 4], ["Campinas", "Osasco", null][i % 3], null, ["senac", "manual", "preparacao", "robo"][i % 4], "i" + (i % 25), null, "s" + i, "m", "SP", "x");
  const esquema = () => JSON.stringify(db.prepare("PRAGMA table_info(eventos)").all());
  const total = () => db.prepare("SELECT COUNT(*) n FROM eventos").get().n;
  const c = { escritas: 0 }, env = { DB: d1(db, c), PAINEL_CHAVE: "k" };
  const dash = async (w, dias = 30) => (await w.fetch(new Request("https://x.test/dash?k=k&dias=" + dias), env)).json();
  const postEv = async (w, ev, cidade) => (await w.fetch(new Request("https://x.test/ev", { method: "POST", headers: { Origin: "https://superacao-ip.github.io" }, body: JSON.stringify({ ev, cidade, fonte: "senac", item: "Teste de rollback" }) }), env)).status;
  const esquema0 = esquema(), total0 = total();

  /* fase A: v1 (produção) */
  const a1 = await dash(v1);
  t("2. fase A (v1): /dash lê sem escrever (nenhuma escrita, tabela com o mesmo número de linhas)", c.escritas === 0 && total() === total0);
  /* fase B: publica a v2.1 */
  const st = []; for(let i = 0; i < 10; i++) st.push(await postEv(v21, "clique_curso", "Campinas"));
  const b1 = await dash(v21);
  t("2b. fase B (v2.1): /ev continua gravando (10 de 10 respostas 204) e a tabela cresceu exatamente 10 linhas", st.every(s => s === 204) && total() === total0 + 10, st.join(","));
  t("2c. fase B (v2.1): as chamadas ao /dash não escrevem (escritas = apenas os 10 eventos)", c.escritas === 10);
  t("2d. fase B: o esquema da tabela não mudou", esquema() === esquema0);
  /* fase C: rollback para a v1 */
  const c1 = await dash(v1);
  const totalClique = r => (r.resumo.find(x => x.ev === "clique_curso") || { total: 0 }).total;
  t("2e. fase C (rollback para a v1): os 10 eventos gravados durante a v2.1 aparecem na v1 (cliques em curso +10 em relação à fase A)", totalClique(c1) === totalClique(a1) + 10, totalClique(a1) + " → " + totalClique(c1));
  t("2f. fase C: a v1 lê o mesmo que a v2.1 nos campos antigos (resumo idêntico)", JSON.stringify(c1.resumo) === JSON.stringify(b1.resumo));
  t("2g. fase C: o esquema continua idêntico ao original e nenhuma linha se perdeu", esquema() === esquema0 && total() === total0 + 10);
  const st2 = await postEv(v1, "clique_vaga", "Osasco");
  t("2h. fase C: a v1 volta a gravar eventos normalmente (204) e a v2.1 republicada lê esse evento", st2 === 204 && (await dash(v21)).resumo.find(x => x.ev === "clique_vaga").total === (c1.resumo.find(x => x.ev === "clique_vaga") || { total: 0 }).total + 1);

  console.log("\n" + (ok + falhas) + " verificações: " + ok + " passaram, " + falhas + " falharam");
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error("ERRO NO TESTE:", e); process.exit(2); });
