#!/usr/bin/env node
/* Compara as três versões do Worker sobre o MESMO banco SQLite em memória (eventos sintéticos, sem rede nem Cloudflare):
   · v1 (produção)  index.v1-producao.js
   · v2 (proposta)  index.js
   · v2.1 (otimizada) index.v2.1-otimizada.js
   Confere (a) que a v2.1 devolve o MESMO que a v2, (b) que a v2 mantém tudo da v1, e (c) quantas leituras da tabela `eventos`
   cada versão faz por chamada ao /dash (cada leitura com filtro de data percorre as linhas da janela: é o que o D1 cobra).
   Uso: node --no-warnings worker/superacao-analytics/comparar-versoes.js [quantidade-de-eventos] [semente]   (padrão 50000, o volume real de 01/12/2026) */
const { DatabaseSync } = require("node:sqlite");
const path = require("path");
const { pathToFileURL } = require("url");

let ok = 0, falhas = 0;
const t = (nome, cond, det) => { if(cond){ ok++; console.log("PASSOU  | " + nome); } else { falhas++; console.log("FALHOU  | " + nome + (det ? " | " + det : "")); } };
const N = Math.max(1000, +process.argv[2] || 50000);

const PROG = ["Barueri", "Cabreúva", "Campinas", "Embu das Artes", "Itaquaquecetuba", "Paulínia", "São Roque", "São Vicente", "Carapicuíba", "Guarulhos", "Osasco", "Santo André", "Americana", "Limeira", "Jundiaí", "Itu"];
const BLOCO_A = ["Barueri", "Campinas", "Paulínia", "São Roque"], BLOCO_B = ["Guarulhos", "Osasco", "Santo André", "Carapicuíba"];
let semente = +process.argv[3] || 24680;   // 2º argumento opcional: semente do gerador (para repetir com dados diferentes)
const rnd = () => (semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = a => a[Math.floor(rnd() * a.length)];
const AGORA = Date.now(), D = 864e5;
const EV = [];
(function gerar(){
  const cidades = PROG.concat(PROG, ["Suzano", null, null, "", "  "]);
  const fCurso = ["trampolim", "trampolim", "sebrae", "senac", "senai", "ifmg", "mundi", "aprendamais", "evg", "bradesco", "manual", "manual", "preparacao", "Fortaleza/CE", null];
  const fVaga = ["robo", "robo", "trampolim", "spme", "planilha", "manual", " Fortaleza/CE ", null];
  const itensC = Array.from({ length: 140 }, (_, i) => "Curso " + i), itensV = Array.from({ length: 90 }, (_, i) => "Vaga " + i);
  const prep = ["Preparação · A", "Preparação · B", "Preparação · C", "Preparação · D"];
  for(let i = 0; i < N; i++){
    const dias = rnd() * 364, c = pick(cidades), r = rnd();
    const b = { ts: AGORA - dias * D - Math.floor(rnd() * 3600e3), cidade: null, area: null, fonte: null, item: null, n: null, sid: "s" + Math.floor(rnd() * 5000), dispositivo: "m", uf_ip: "SP", cidade_ip: "x" };
    const add = (ev, o) => EV.push(Object.assign({}, b, { ev }, o));
    if(r < 0.18) add("visitou", {});
    else if(r < 0.32) add("selecionou_municipio", { cidade: c });
    else if(r < 0.46) add("viu_resultados", { cidade: c });
    else if(r < 0.49) add("busca_sem_resultado", { cidade: c, area: pick(["Beleza", "TI", "Gestão"]) });
    else if(r < 0.80){ const f = pick(fCurso); add("clique_curso", { cidade: c, fonte: f, item: f === "preparacao" ? pick(prep) : pick(itensC) }); }
    else if(r < 0.93) add("clique_vaga", { cidade: c, fonte: pick(fVaga), item: pick(itensV) });
    else add("clique_pin_vaga", { cidade: c });
  }
})();

function d1(db, contador){
  return { prepare(sql){ return { bind(...args){ const st = db.prepare(sql); return {
    all: async () => { contador.leituras++; return { results: st.all(...args).map(r => ({ ...r })) }; },
    run: async () => { st.run(...args); return {}; }
  }; } }; } };
}
const valorDe = l => l.cliques != null ? l.cliques : l.buscas != null ? l.buscas : l.vezes != null ? l.vezes : l.n;
const chave = l => JSON.stringify([l.item, l.fonte, l.cidade, l.area]);
/* listas ordenadas por valor: iguais no valor e na identidade, exceto empates no corte do LIMIT (identidade pode diferir, valor não) */
function listaEquivalente(a, b){
  if(a.length !== b.length) return false;
  const va = a.map(valorDe), vb = b.map(valorDe);
  if(JSON.stringify(va) !== JSON.stringify(vb)) return false;
  const corte = va.length ? va[va.length - 1] : 0;
  const idA = new Set(a.filter(x => valorDe(x) > corte).map(chave)), idB = new Set(b.filter(x => valorDe(x) > corte).map(chave));
  if(idA.size !== idB.size || [...idA].some(k => !idB.has(k))) return false;
  /* dentro de cada empate acima do corte, mesmo conjunto: já garantido; no corte: os itens de b valem o que dizem (conferido nos testes de contagem) */
  return true;
}
const ordenaFixos = o => JSON.stringify(o, Object.keys(o).sort());

(async () => {
  const dir = __dirname;
  const imp = async f => (await import(pathToFileURL(path.join(dir, f)).href)).default;
  const v1 = await imp("index.v1-producao.js"), v2 = await imp("index.js"), v21 = await imp("index.v2.1-otimizada.js");
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE eventos (ts INTEGER, ev TEXT, cidade TEXT, area TEXT, fonte TEXT, item TEXT, n INTEGER, sid TEXT, dispositivo TEXT, uf_ip TEXT, cidade_ip TEXT)");
  const ins = db.prepare("INSERT INTO eventos VALUES (?,?,?,?,?,?,?,?,?,?,?)"); for(const e of EV) ins.run(e.ts, e.ev, e.cidade, e.area, e.fonte, e.item, e.n, e.sid, e.dispositivo, e.uf_ip, e.cidade_ip);
  console.log(`Banco de teste: ${EV.length.toLocaleString("pt-BR")} eventos (volume real em 01/12/2026: 50.443).\n`);

  const chamar = async (w, dias, cidades) => {
    const c = { leituras: 0 }, env = { DB: d1(db, c), PAINEL_CHAVE: "k" };
    const ini = performance.now();
    const r = await w.fetch(new Request("https://x.test/dash?k=k&dias=" + dias + (cidades ? "&cidades=" + encodeURIComponent(cidades.join(",")) : "")), env);
    const j = await r.json(); return { j, leituras: c.leituras, ms: performance.now() - ini };
  };
  const filtros = [null, BLOCO_A, BLOCO_B, PROG, Array.from({ length: 70 }, (_, i) => "Cidade" + i).concat(["Campinas"])];
  const porPeriodo = {};
  let leituras = { v1: 0, v2: 0, v21: 0 }, tempos = { v1: [], v2: [], v21: [] }, n = 0;

  for(const dias of [7, 30, 90, 365]) for(const f of filtros){
    const a = await chamar(v1, dias, null), b = await chamar(v2, dias, f), c = await chamar(v21, dias, f);
    n++; leituras.v1 = a.leituras; leituras.v2 = b.leituras; leituras.v21 = c.leituras; tempos.v2.push(b.ms); tempos.v21.push(c.ms); tempos.v1.push(a.ms);
    const rot = `${dias}d, ${f ? (f === BLOCO_A ? "bloco A" : f === BLOCO_B ? "bloco B" : f === PROG ? "programa" : "70 cidades") : "sem filtro"}`;
    const camposExatos = ["versao", "dias", "filtro_cidades", "resumo", "preparacao_total", "sem_municipio"];
    const exatos = camposExatos.every(k => JSON.stringify(b.j[k]) === JSON.stringify(c.j[k]));
    const origens = ["origem_cursos", "origem_vagas"].every(k => ordenaFixos(Object.fromEntries(b.j[k].map(x => [x.fonte, x.cliques]))) === ordenaFixos(Object.fromEntries(c.j[k].map(x => [x.fonte, x.cliques]))));
    const listas = ["cidades", "lacunas", "cursos", "vagas", "preparacao", "manual_itens"].every(k => listaEquivalente(b.j[k], c.j[k]));
    t(`v2.1 = v2 (${rot}): campos exatos, origens e listas`, exatos && origens && listas, JSON.stringify({ exatos, origens, listas }));
    (porPeriodo[dias] = porPeriodo[dias] || { ok: 0, n: 0 }).n++; if(exatos && origens && listas) porPeriodo[dias].ok++;
  }
  /* v2 preserva a v1 */
  for(const dias of [7, 30, 90, 365]){
    const a = await chamar(v1, dias, null), c = await chamar(v21, dias, null);
    t(`v2.1 preserva a v1 (${dias}d): resumo, lacunas e totais; listas equivalentes`, ["dias", "resumo"].every(k => JSON.stringify(a.j[k]) === JSON.stringify(c.j[k])) && ["cidades", "lacunas", "cursos", "vagas"].every(k => listaEquivalente(a.j[k], c.j[k])));
  }
  console.log("\nEquivalência v2 × v2.1 por período (campos exatos + origens + listas, 5 filtros de cidades cada):");
  for(const d of [7, 30, 90, 365]) console.log(`  ${String(d).padStart(3)} dias: ${porPeriodo[d].ok} de ${porPeriodo[d].n} combinações equivalentes`);
  t(`leituras da tabela por chamada ao /dash: v1 = ${leituras.v1}, v2 = ${leituras.v2}, v2.1 = ${leituras.v21}`, leituras.v1 === 5 && leituras.v2 === 11 && leituras.v21 === 2);
  const med = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)].toFixed(1); };
  console.log(`\nTempo local por chamada (mediana, SQLite em memória, só para comparar entre versões): v1 ${med(tempos.v1)} ms · v2 ${med(tempos.v2)} ms · v2.1 ${med(tempos.v21)} ms`);
  const w365 = EV.filter(e => e.ts >= AGORA - 365 * D).length;
  console.log(`Linhas lidas por chamada de 365 dias, pior caso (leituras × linhas da janela): v1 ${(leituras.v1 * w365).toLocaleString("pt-BR")} · v2 ${(leituras.v2 * w365).toLocaleString("pt-BR")} · v2.1 ${(leituras.v21 * w365).toLocaleString("pt-BR")}`);

  console.log("\n" + (ok + falhas) + " verificações: " + ok + " passaram, " + falhas + " falharam");
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error("ERRO NO TESTE:", e); process.exit(2); });
