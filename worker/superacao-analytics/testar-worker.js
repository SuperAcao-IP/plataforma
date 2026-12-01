#!/usr/bin/env node
/* Testes do Worker v2 contra um banco SQLite em memória (sem Cloudflare, sem rede, sem chave de verdade).
   O banco de teste imita a tabela `eventos` do D1; os eventos são sintéticos e determinísticos.
   Cada resultado do Worker é conferido contra uma contagem feita em JavaScript sobre os mesmos eventos.
   Uso: node worker/superacao-analytics/testar-worker.js [--worker index.v2.1-otimizada.js] */
const { DatabaseSync } = require("node:sqlite");
const path = require("path");
const { pathToFileURL } = require("url");

let ok = 0, falhas = 0;
const t = (nome, cond, det) => { if(cond){ ok++; console.log("PASSOU  | " + nome); } else { falhas++; console.log("FALHOU  | " + nome + (det ? " | " + det : "")); } };

/* ---- D1 de mentira: mesma interface que o Worker usa (prepare → bind → all/run) ---- */
function criarD1(db){
  return { prepare(sql){ return { bind(...args){ const st = db.prepare(sql); return {
    all: async () => ({ results: st.all(...args).map(r => ({ ...r })) }),
    run: async () => { st.run(...args); return {}; }
  }; } }; } };
}

/* ---- eventos sintéticos ---- */
const PROG = ["Barueri", "Cabreúva", "Campinas", "Embu das Artes", "Itaquaquecetuba", "Paulínia", "São Roque", "São Vicente",
              "Carapicuíba", "Guarulhos", "Osasco", "Santo André", "Americana", "Limeira", "Jundiaí", "Itu"];
const BLOCO_A = ["Barueri", "Campinas", "Paulínia", "São Roque"];           // "Bloco Piloto" de teste
const BLOCO_B = ["Guarulhos", "Osasco", "Santo André", "Carapicuíba"];
let semente = 12345;
const rnd = () => (semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = a => a[Math.floor(rnd() * a.length)];
const AGORA = Date.now();
const D = 864e5;

function gerar(){
  const ev = [];
  const add = (dias, e, o) => ev.push(Object.assign({ ts: AGORA - dias * D - Math.floor(rnd() * 3600e3), ev: e, cidade: null, area: null, fonte: null, item: null, n: null, sid: "s" + Math.floor(rnd() * 400), dispositivo: "m", uf_ip: "SP", cidade_ip: "x" }, o));
  const cidades = PROG.concat(["Suzano", null, null, "", "   "]);
  const fCurso = ["trampolim", "sebrae", "senac", "senai", "ifmg", "mundi", "aprendamais", "evg", "bradesco", "manual", "manual", "preparacao", "preparacao", "Fortaleza/CE", null];
  const fVaga = ["robo", "robo", "trampolim", "spme", "planilha", "manual", " Fortaleza/CE ", null];
  const itensC = ["Beleza", "Confeitaria", "Informática Básica", "Excel", "Assistente Administrativo", "Panificação", "Inteligência Emocional", "Operador de Empilhadeira"];
  const prep = ["Preparação · Monte o currículo", "Preparação · Treine a entrevista", "Preparação · Estratégia de inserção", "Preparação · Habilidades socioemocionais"];
  const itensV = ["Atendente", "Jovem Aprendiz Dp", "Auxiliar de Logística", "Ajudante Geral", "Assistente Comercial", "Operador de Caixa"];
  for(let i = 0; i < 6000; i++){
    const dias = rnd() * 120, c = pick(cidades), r = rnd();
    if(r < 0.20) add(dias, "visitou", {});
    else if(r < 0.35) add(dias, "selecionou_municipio", { cidade: c });
    else if(r < 0.50) add(dias, "viu_resultados", { cidade: c });
    else if(r < 0.54) add(dias, "busca_sem_resultado", { cidade: c, area: "Beleza" });
    else if(r < 0.82){ const f = pick(fCurso); add(dias, "clique_curso", { cidade: c, fonte: f, item: f === "preparacao" ? pick(prep) : pick(itensC) }); }
    else if(r < 0.94) add(dias, "clique_vaga", { cidade: c, fonte: pick(fVaga), item: pick(itensV) });
    else add(dias, pick(["clique_pin_vaga", "clique_pin_escola", "abriu_mapa"]), { cidade: c });
  }
  return ev;
}
const EVENTOS = gerar();
const nova = () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE eventos (ts INTEGER, ev TEXT, cidade TEXT, area TEXT, fonte TEXT, item TEXT, n INTEGER, sid TEXT, dispositivo TEXT, uf_ip TEXT, cidade_ip TEXT)");
  const ins = db.prepare("INSERT INTO eventos VALUES (?,?,?,?,?,?,?,?,?,?,?)");
  for(const e of EVENTOS) ins.run(e.ts, e.ev, e.cidade, e.area, e.fonte, e.item, e.n, e.sid, e.dispositivo, e.uf_ip, e.cidade_ip);
  return db;
};
const FONTES_CURSO = new Set(["evg", "sebrae", "bradesco", "trampolim", "senac", "senai", "ifmg", "mundi", "aprendamais", "spme", "manual"]);
const FONTES_VAGA = new Set(["robo", "trampolim", "spme", "planilha", "manual"]);
const noPeriodo = dias => EVENTOS.filter(e => e.ts >= AGORA - dias * D);
const temCidade = c => c != null && String(c).trim() !== "";
const soma = (m) => Object.values(m).reduce((s, v) => s + v, 0);

(async () => {
  const dir = __dirname;
  const iW = process.argv.indexOf("--worker"), arquivoV2 = iW >= 0 ? process.argv[iW + 1] : "index.js";   // por padrão a v2; --worker index.v2.1-otimizada.js testa a v2.1
  console.log("Testando: " + arquivoV2);
  const v2 = (await import(pathToFileURL(path.join(dir, arquivoV2)).href)).default;
  const v1 = (await import(pathToFileURL(path.join(dir, "index.v1-producao.js")).href)).default;
  const db = nova(), env = { DB: criarD1(db), PAINEL_CHAVE: "chave-de-teste" };
  const chamar = async (w, qs, extra) => { const r = await w.fetch(new Request("https://exemplo.test" + qs, extra), env); return r; };
  const dash = async (w, dias, cidades) => { const r = await chamar(w, "/dash?k=chave-de-teste&dias=" + dias + (cidades ? "&cidades=" + encodeURIComponent(cidades.join(",")) : "")); return r.json(); };

  /* 1. retrocompatibilidade: campos antigos idênticos aos da versão em produção */
  for(const dias of [7, 30, 90, 365]){
    const a = await dash(v1, dias), b = await dash(v2, dias);
    /* v2: idêntico (mesmo SQL). v2.1: soma em JavaScript; só a ORDEM entre itens empatados pode mudar (a v1 também não a define) */
    const val = l => l.cliques != null ? l.cliques : l.buscas != null ? l.buscas : l.vezes;
    const chv = l => JSON.stringify([l.item, l.fonte, l.cidade, l.area]);
    const eqLista = (x, y) => { if(x.length !== y.length || JSON.stringify(x.map(val)) !== JSON.stringify(y.map(val))) return false; const corte = x.length ? val(x[x.length - 1]) : 0; const ix = new Set(x.filter(l => val(l) > corte).map(chv)), iy = new Set(y.filter(l => val(l) > corte).map(chv)); return ix.size === iy.size && [...ix].every(k => iy.has(k)); };
    const estrito = arquivoV2 === "index.js";
    const igual = ["dias", "resumo"].every(k => JSON.stringify(a[k]) === JSON.stringify(b[k])) &&
      ["cidades", "lacunas", "cursos", "vagas"].every(k => estrito ? JSON.stringify(a[k]) === JSON.stringify(b[k]) : eqLista(a[k], b[k]));
    t("1. retrocompatível (" + dias + " dias): dias, resumo, cidades, lacunas, cursos e vagas " + (estrito ? "idênticos" : "equivalentes (empates podem mudar de ordem)") + " aos da v1", igual);
  }
  { const a = await dash(v1, 30), b = await dash(v2, 30); const novos = Object.keys(b).filter(k => !(k in a)).sort();
    t("1b. a v2 só ACRESCENTA campos: todos os da v1 continuam e os novos são " + novos.join(", "), Object.keys(a).every(k => k in b) && JSON.stringify(novos) === JSON.stringify(["filtro_cidades", "manual_itens", "origem_cursos", "origem_vagas", "preparacao", "preparacao_total", "sem_municipio", "versao"]), novos.join(",")); }
  /* 2. segurança */
  t("2. chave errada → 401", (await chamar(v2, "/dash?k=errada&dias=30")).status === 401);
  t("2b. sem chave → 401", (await chamar(v2, "/dash?dias=30")).status === 401);

  for(const dias of [7, 30, 90, 365]){
    const j = await dash(v2, dias), E = noPeriodo(dias);
    const cc = E.filter(e => e.ev === "clique_curso"), prep = cc.filter(e => e.fonte === "preparacao"), semPrep = cc.filter(e => e.fonte !== "preparacao");
    const cv = E.filter(e => e.ev === "clique_vaga");
    /* 3. totais por origem fecham com os eventos */
    const somaOC = j.origem_cursos.reduce((s, o) => s + o.cliques, 0), somaOV = j.origem_vagas.reduce((s, o) => s + o.cliques, 0);
    t("3. (" + dias + "d) origem_cursos soma = cliques em curso sem preparação (" + semPrep.length + ")", somaOC === semPrep.length, somaOC + " x " + semPrep.length);
    t("3b. (" + dias + "d) origem_vagas soma = cliques em vaga (" + cv.length + ")", somaOV === cv.length, somaOV + " x " + cv.length);
    t("3c. (" + dias + "d) resumo.clique_curso − preparacao_total = soma de origem_cursos", (j.resumo.find(r => r.ev === "clique_curso") || { total: 0 }).total - j.preparacao_total === somaOC);
    t("3d. (" + dias + "d) preparacao_total = eventos da preparação (" + prep.length + ") e a soma dos passos", j.preparacao_total === prep.length && j.preparacao.reduce((s, p) => s + p.cliques, 0) === prep.length);
    /* 4. cada origem confere com a contagem independente; fonte suja vira nao_identificada */
    const esperadoC = {}; semPrep.forEach(e => { const f = FONTES_CURSO.has(e.fonte) ? e.fonte : "nao_identificada"; esperadoC[f] = (esperadoC[f] || 0) + 1; });
    const obtidoC = Object.fromEntries(j.origem_cursos.map(o => [o.fonte, o.cliques]));
    t("4. (" + dias + "d) cada origem de curso = contagem independente; 'Fortaleza/CE' e vazio → nao_identificada", JSON.stringify(esperadoC, Object.keys(esperadoC).sort()) === JSON.stringify(obtidoC, Object.keys(esperadoC).sort()), JSON.stringify(obtidoC));
    const esperadoV = {}; cv.forEach(e => { const f = FONTES_VAGA.has(e.fonte) ? e.fonte : "nao_identificada"; esperadoV[f] = (esperadoV[f] || 0) + 1; });
    const obtidoV = Object.fromEntries(j.origem_vagas.map(o => [o.fonte, o.cliques]));
    t("4b. (" + dias + "d) cada origem de vaga = contagem independente (' Fortaleza/CE ' → nao_identificada)", JSON.stringify(esperadoV, Object.keys(esperadoV).sort()) === JSON.stringify(obtidoV, Object.keys(esperadoV).sort()));
    /* 5. manual_itens fecha com a origem "manual" */
    const manual = semPrep.filter(e => e.fonte === "manual").length;
    t("5. (" + dias + "d) manual_itens soma = origem 'manual' (" + manual + ")", j.manual_itens.reduce((s, m) => s + m.cliques, 0) === manual);
    /* 6. cliques sem município */
    const sc = semPrep.filter(e => !temCidade(e.cidade)).length, sv = cv.filter(e => !temCidade(e.cidade)).length;
    t("6. (" + dias + "d) sem_municipio = cliques sem cidade (cursos " + sc + ", vagas " + sv + ")", j.sem_municipio.cursos === sc && j.sem_municipio.vagas === sv, JSON.stringify(j.sem_municipio));
  }

  /* 7. filtro por cidades: rankings só do bloco; resto continua global */
  for(const [nome, bloco] of [["bloco A", BLOCO_A], ["bloco B", BLOCO_B]]){
    const dias = 90, j = await dash(v2, dias, bloco), g = await dash(v2, dias), E = noPeriodo(dias);
    const contar = (ev) => { const m = {}; E.filter(e => e.ev === ev && bloco.includes(e.cidade)).forEach(e => { const k = e.item + "|" + e.fonte; m[k] = (m[k] || 0) + 1; }); return m; };
    const totalLista = l => l.reduce((s, x) => s + x.cliques, 0);
    const ec = contar("clique_curso"), ev_ = contar("clique_vaga");
    t("7. (" + nome + ") filtro_cidades = true e versao 2", j.filtro_cidades === true && j.versao === 2);
    t("7b. (" + nome + ") ranking de cursos só com cliques de cidades do bloco (soma " + soma(ec) + ", até 200 itens)", totalLista(j.cursos) === Math.min(soma(ec), totalLista(j.cursos)) && j.cursos.every(x => (ec[x.item + "|" + x.fonte] || 0) === x.cliques) && j.cursos.length === Math.min(200, Object.keys(ec).length));
    t("7c. (" + nome + ") ranking de vagas só com cliques de cidades do bloco", j.vagas.every(x => (ev_[x.item + "|" + x.fonte] || 0) === x.cliques) && j.vagas.length === Math.min(200, Object.keys(ev_).length));
    t("7d. (" + nome + ") totais, origens, preparação e cidades continuam do portal inteiro (iguais à chamada sem filtro)", ["resumo", "cidades", "lacunas", "origem_cursos", "origem_vagas", "preparacao", "preparacao_total", "manual_itens", "sem_municipio"].every(k => JSON.stringify(j[k]) === JSON.stringify(g[k])));
    t("7e. (" + nome + ") a soma do ranking = cliques com cidade do bloco; cliques sem cidade ficam de fora", totalLista(j.cursos) === soma(ec) && E.filter(e => e.ev === "clique_curso" && !temCidade(e.cidade)).length > 0 && totalLista(j.cursos) < E.filter(e => e.ev === "clique_curso").length);
  }
  { const a = await dash(v2, 90, BLOCO_A), b = await dash(v2, 90, BLOCO_B), todas = await dash(v2, 90, PROG);
    const s = l => l.reduce((n, x) => n + x.cliques, 0);
    t("7f. blocos disjuntos: ranking de A + ranking de B ≤ ranking das duas cidades somadas (nenhum clique em dois blocos)", s(a.cursos) + s(b.cursos) <= s(todas.cursos) && s(a.vagas) + s(b.vagas) <= s(todas.vagas)); }

  /* 8. entradas hostis e limites */
  { const r = await dash(v2, 30, ["'; DROP TABLE eventos; --", "x' OR '1'='1"]);
    const n = db.prepare("SELECT COUNT(*) n FROM eventos").get().n;
    t("8. injeção de SQL pelo parâmetro cidades: tabela intacta e ranking vazio", n === EVENTOS.length && r.cursos.length === 0 && r.vagas.length === 0); }
  { const muitas = Array.from({ length: 200 }, (_, i) => "Cidade" + i).concat(["Campinas"]);
    const r = await dash(v2, 30, muitas); t("8b. mais de 60 cidades: aceita só as 60 primeiras sem erro (resposta 200 e filtro ativo)", r.filtro_cidades === true && Array.isArray(r.cursos)); }
  { const r = await chamar(v2, "/dash?k=chave-de-teste&dias=30&cidades=,,%20,"); const j = await r.json(); t("8c. cidades vazias (',,  ,') = sem filtro", r.status === 200 && j.filtro_cidades === false); }
  { const r = await dash(v2, 99999); t("8d. dias acima de 365 é limitado a 365", r.dias === 365); }

  /* 9. período: evento fora da janela não conta */
  { const a = await dash(v2, 7), b = await dash(v2, 30);
    const t7 = a.resumo.reduce((s, r) => s + r.total, 0), t30 = b.resumo.reduce((s, r) => s + r.total, 0);
    t("9. período: total de eventos de 7 dias < 30 dias e = contagem independente", t7 < t30 && t7 === noPeriodo(7).length && t30 === noPeriodo(30).length, t7 + " / " + t30); }

  /* 10. /ev continua gravando e validando como antes */
  { const nAntes = db.prepare("SELECT COUNT(*) n FROM eventos").get().n;
    const ok1 = await chamar(v2, "/ev", { method: "POST", headers: { Origin: "https://superacao-ip.github.io" }, body: JSON.stringify({ ev: "clique_curso", cidade: "Campinas", fonte: "senac", item: "Teste" }) });
    const ruim = await chamar(v2, "/ev", { method: "POST", headers: { Origin: "https://superacao-ip.github.io" }, body: JSON.stringify({ ev: "evento_que_nao_existe" }) });
    const fora = await chamar(v2, "/ev", { method: "POST", headers: { Origin: "https://outro.site" }, body: JSON.stringify({ ev: "visitou" }) });
    t("10. /ev: grava evento válido (204), recusa evento desconhecido (400) e origem estranha (403)", ok1.status === 204 && ruim.status === 400 && fora.status === 403 && db.prepare("SELECT COUNT(*) n FROM eventos").get().n === nAntes + 1); }
  { const o = await chamar(v2, "/qualquer", { method: "OPTIONS" }); const x = await chamar(v2, "/outra-rota"); t("10b. OPTIONS 204 e rota desconhecida responde 'ok' (igual à v1)", o.status === 204 && (await x.text()) === "ok"); }

  /* 11. desempenho com 6.000 eventos */
  { const ini = Date.now(); await dash(v2, 365, BLOCO_A); const ms = Date.now() - ini; t("11. /dash com filtro e 6.000 eventos responde em menos de 1 s (" + ms + " ms, em memória)", ms < 1000); }

  console.log("\n" + (ok + falhas) + " testes: " + ok + " passaram, " + falhas + " falharam");
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error("ERRO NO TESTE:", e); process.exit(2); });
