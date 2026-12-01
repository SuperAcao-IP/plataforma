#!/usr/bin/env node
/* AUDITORIA COM DADOS REAIS · SOMENTE LEITURA
   Lê o /dash do Worker em produção (GET) e a planilha de acessos pelo Apps Script (ação "painel_acessos", que só lê).
   Nada é gravado, migrado ou reclassificado; nenhum evento é enviado ao servidor.

   O repositório é PÚBLICO e os logs do GitHub também: por isso a saída traz SÓ números agregados.
   Nunca imprime a chave, e-mails, identificadores de sessão, nem contagens por município de pessoas cadastradas.
   Precisa da variável PAINEL_CHAVE (Secret do GitHub). Sem ela, avisa e termina.

   Uso: PAINEL_CHAVE=... node scripts/auditar-dados-reais.js [--saida arquivo.json] [--repeticoes N] */
const fs = require("fs");
const path = require("path");

const RAIZ = path.join(__dirname, "..");
const API = process.env.AUDITORIA_API || "https://superacao-analytics.beatrizgribas.workers.dev";   // o mesmo endereço de painel.html (AUDITORIA_API só serve para o teste local com servidor de mentira)
const CHAVE = process.env.PAINEL_CHAVE || "";
const args = process.argv.slice(2);
const iS = args.indexOf("--saida"), SAIDA = iS >= 0 ? args[iS + 1] : "";
const iR = args.indexOf("--repeticoes"), REP = iR >= 0 ? Math.max(1, Math.min(10, +args[iR + 1] || 5)) : 5;
const DIAS = [7, 30, 90, 365];
if(!CHAVE){ console.log("PAINEL_CHAVE não informada: nada foi lido."); process.exit(0); }

const BLOCOS = (() => { const c = {}; new Function("BLOCOS_OUT", fs.readFileSync(path.join(RAIZ, "dados", "blocos.js"), "utf8").replace("const BLOCOS =", "BLOCOS_OUT.b =") )(c); return c.b; })();
const PROGRAMA = BLOCOS.flatMap(b => b.municipios);
const FONTES_CURSO = new Set(["evg", "sebrae", "bradesco", "trampolim", "senac", "senai", "ifmg", "mundi", "aprendamais", "spme", "manual", "preparacao"]);
const FONTES_VAGA = new Set(["robo", "trampolim", "spme", "planilha", "manual"]);
const norm = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[´`’‘]/g, "'").replace(/\s+/g, " ").trim();
const num = n => (n || 0).toLocaleString("pt-BR");
const soma = (l, f) => (l || []).reduce((s, x) => s + (f ? (f(x) ? (x.cliques || 0) : 0) : (x.cliques || 0)), 0);
const mediana = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const R = { gerado: new Date().toISOString(), repeticoes: REP, periodos: {}, acessos: null, avisos: [], limitacoes: [] };
const out = [];
const p = (...x) => { const t = x.join(" "); out.push(t); console.log(t); };

async function dash(dias, chave){
  const t0 = performance.now();
  const r = await fetch(`${API}/dash?k=${encodeURIComponent(chave)}&dias=${dias}`, { signal: AbortSignal.timeout(60000) });
  const ms = performance.now() - t0;
  let j = null; if(r.ok) j = await r.json();
  return { status: r.status, ms, j };
}

async function auditarDash(){
  p("## 1. Servidor atual (v1), dados reais, 4 períodos");
  const respostas = {};
  for(const d of DIAS){
    const tempos = []; let ultima = null, ts = 0;
    for(let i = 0; i < REP; i++){ const r = await dash(d, CHAVE); if(r.status !== 200) throw new Error(`o Worker respondeu HTTP ${r.status} para dias=${d}`); tempos.push(r.ms); ultima = r.j; }
    respostas[d] = ultima;
    const j = ultima, ev = e => (j.resumo.find(x => x.ev === e) || { total: 0, sessoes: 0 });
    const prepLista = soma(j.cursos, c => c.fonte === "preparacao"), cursosLista = soma(j.cursos, c => c.fonte !== "preparacao");
    const kpiCursos = Math.max(0, ev("clique_curso").total - prepLista), kpiVagas = ev("clique_vaga").total;
    const vagasLista = soma(j.vagas || []);
    const eventosTotal = j.resumo.reduce((s, x) => s + x.total, 0);
    const fontesCurso = {}, fontesVaga = {};
    (j.cursos || []).forEach(c => { const f = c.fonte == null ? "(vazio)" : (FONTES_CURSO.has(c.fonte) ? c.fonte : "(fora da lista)"); fontesCurso[f] = (fontesCurso[f] || 0) + c.cliques; });
    (j.vagas || []).forEach(c => { const f = c.fonte == null ? "(vazio)" : (FONTES_VAGA.has(String(c.fonte)) ? c.fonte : "(fora da lista)"); fontesVaga[f] = (fontesVaga[f] || 0) + c.cliques; });
    const cidades = (j.cidades || []).map(c => c.cidade), fora = cidades.filter(c => !PROGRAMA.some(m => norm(m) === norm(c)));
    const somaCid = soma(j.cidades.map(c => ({ cliques: c.buscas })));
    const o = {
      eventos_no_periodo: eventosTotal, sessoes_visitou: ev("visitou").sessoes,
      clique_curso_total: ev("clique_curso").total, preparacao_na_lista: prepLista,
      kpi_cliques_cursos: kpiCursos, soma_lista_cursos_sem_preparacao: cursosLista, itens_lista_cursos: (j.cursos || []).length,
      cobertura_lista_cursos_pct: kpiCursos ? Math.round(cursosLista / kpiCursos * 100) : null,
      clique_vaga_total: kpiVagas, soma_lista_vagas: vagasLista, itens_lista_vagas: (j.vagas || []).length,
      cobertura_lista_vagas_pct: kpiVagas ? Math.round(vagasLista / kpiVagas * 100) : null,
      lista_cursos_cortada_em_30: (j.cursos || []).length >= 30, lista_vagas_cortada_em_30: (j.vagas || []).length >= 30,
      fonte_cursos_na_lista: fontesCurso, fonte_vagas_na_lista: fontesVaga,
      manual_share_cursos_na_lista_pct: cursosLista ? Math.round((fontesCurso.manual || 0) / cursosLista * 100) : null,
      cidades_devolvidas: cidades.length, cidades_fora_do_programa: fora.length,
      consultas_municipio_total: ev("selecionou_municipio").total, consultas_somadas_nas_cidades: somaCid,
      consultas_sem_cidade_ou_fora_do_top50: ev("selecionou_municipio").total - somaCid, lacunas_devolvidas: (j.lacunas || []).length,
      latencia_ms: { mediana: Math.round(mediana(tempos)), maximo: Math.round(Math.max(...tempos)), primeira: Math.round(tempos[0]) }
    };
    R.periodos[d] = o;
    p(`- **${d} dias** · eventos ${num(eventosTotal)} · cliques em cursos (sem preparação) ${num(kpiCursos)} · lista capturou ${num(cursosLista)} (${o.cobertura_lista_cursos_pct}%, ${o.itens_lista_cursos} itens${o.lista_cursos_cortada_em_30 ? ", cortada em 30" : ""}) · cliques em vagas ${num(kpiVagas)} · lista capturou ${num(vagasLista)} (${o.cobertura_lista_vagas_pct}%, ${o.itens_lista_vagas} itens${o.lista_vagas_cortada_em_30 ? ", cortada em 30" : ""})`);
    p(`  · preparação vista na lista: ${num(prepLista)} · origem "manual" na lista: ${o.manual_share_cursos_na_lista_pct}% · fontes fora da lista conhecida (cursos): ${num(fontesCurso["(fora da lista)"] || 0)}, (vagas): ${num(fontesVaga["(fora da lista)"] || 0)}`);
    p(`  · cidades devolvidas ${cidades.length} (fora do programa: ${fora.length}) · consultas a municípios ${num(o.consultas_municipio_total)}, somadas nas cidades ${num(somaCid)} · latência (${REP} chamadas): mediana ${o.latencia_ms.mediana} ms, máx ${o.latencia_ms.maximo} ms`);
  }
  /* consistência interna do servidor atual */
  p("\n### Consistência interna (servidor atual)");
  const eventos = [...new Set(DIAS.flatMap(d => respostas[d].resumo.map(x => x.ev)))];
  const naoMonotonos = eventos.filter(e => { const t = DIAS.map(d => (respostas[d].resumo.find(x => x.ev === e) || { total: 0 }).total); return t.some((v, i) => i && v < t[i - 1]); });
  const sessMaior = []; DIAS.forEach(d => respostas[d].resumo.forEach(x => { if(x.sessoes > x.total) sessMaior.push(`${x.ev}/${d}d`); }));
  R.consistencia = { eventos_com_total_nao_monotono: naoMonotonos, linhas_com_sessoes_maiores_que_total: sessMaior };
  p(`- total por evento cresce de 7 → 30 → 90 → 365 dias: ${naoMonotonos.length ? "FALHOU em " + naoMonotonos.join(", ") : "ok em todos os " + eventos.length + " eventos"}`);
  p(`- sessões ≤ total em todas as linhas: ${sessMaior.length ? "FALHOU em " + sessMaior.join(", ") : "ok"}`);
  /* a preparação para o trabalho só começou há poucas semanas: se ela some da lista nos períodos longos, a lista cortou os 4 passos */
  const prepPorPeriodo = DIAS.map(d => R.periodos[d].preparacao_na_lista);
  const prepSome = prepPorPeriodo.some((v, i) => i && v < prepPorPeriodo[i - 1]);
  R.preparacao_some_em_periodo_longo = prepSome;
  p(`- preparação vista nas listas (7/30/90/365 dias): ${prepPorPeriodo.map(num).join(" / ")} → ${prepSome ? "FALHA REAL: a lista de 30 itens corta a preparação nos períodos longos; o KPI 'Preparação' mostra menos do que aconteceu e o KPI 'Cliques em cursos' deixa de descontá-la" : "ok"}`);
  if(prepSome) R.avisos_conhecidos = (R.avisos_conhecidos || []).concat("preparação truncada nas listas dos períodos longos (corrigido pelo Worker v2: preparacao_total)");
  /* chave errada: não pode vazar nada */
  const ruim = await dash(30, "chave-errada-de-teste");
  R.chave_errada_status = ruim.status; p(`- chave errada → HTTP ${ruim.status} ${ruim.status === 401 ? "(ok, sem dados)" : "(ESPERADO 401)"}`);
  if(ruim.status !== 401) R.avisos.push("chave errada não devolveu 401");
  return respostas;
}

function impactoD1(){
  p("\n## 2. Impacto das 11 consultas ao D1 (estimativa a partir do volume real de eventos)");
  p("O Worker v2 faz 11 consultas por chamada ao /dash (a v1 faz 5), todas leituras sobre `eventos` filtradas por `ts`. O D1 cobra linhas lidas;");
  p("sem um índice em `ts` cada consulta lê todas as linhas da janela (pior caso, usado abaixo). Se houver índice, o custo é menor.");
  const linhas = [];
  for(const d of DIAS){
    const n = R.periodos[d].eventos_no_periodo, v1 = 5 * n, v2 = 11 * n;
    R.periodos[d].d1_linhas_lidas_pior_caso = { v1, v2, fator: +(v2 / v1).toFixed(2) };
    linhas.push(`| ${d} dias | ${num(n)} | ${num(v1)} | ${num(v2)} |`);
  }
  p("\n| Período | Eventos na janela | Linhas lidas por chamada, v1 | v2 |\n|---|---|---|---|\n" + linhas.join("\n"));
  const n365 = R.periodos[365].eventos_no_periodo, n30 = R.periodos[30].eventos_no_periodo;
  R.d1_exemplo_dia = { chamadas_por_dia: 50, linhas_v1_30d: 50 * 5 * n30, linhas_v2_30d: 50 * 11 * n30, linhas_v2_365d: 50 * 11 * n365 };
  p(`\nExemplo: 50 aberturas do painel por dia, no período padrão (30 dias): v1 ≈ ${num(R.d1_exemplo_dia.linhas_v1_30d)} linhas/dia, v2 ≈ ${num(R.d1_exemplo_dia.linhas_v2_30d)}; se todas fossem de 365 dias, v2 ≈ ${num(R.d1_exemplo_dia.linhas_v2_365d)}.`);
  p("Compare com o limite de leitura do plano do D1 (o plano gratuito permite milhões de linhas lidas por dia; confira o valor atual na Cloudflare).");
  R.limitacoes.push("O número real de linhas lidas e a existência de índice em `ts` não puderam ser verificados: exigem acesso ao banco D1 (não autorizado nesta etapa).");
}

const ISO = v => { const d = new Date(v); return isNaN(d) ? null : d; };
async function auditarAcessos(){
  p("\n## 3. Planilha de acessos (somente leitura, só contagens)");
  const cfg = fs.readFileSync(path.join(RAIZ, "js", "config.js"), "utf8");
  const url = process.env.AUDITORIA_APPS_URL || (cfg.match(/APPS_SCRIPT_URL\s*=\s*"([^"]+)"/) || [])[1];
  if(!url){ p("- URL do Apps Script não encontrada em js/config.js: etapa ignorada."); R.acessos = { erro: "sem URL" }; return; }
  let r;
  try{
    const resp = await fetch(url, { method: "POST", redirect: "follow", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ acao: "painel_acessos", chave: CHAVE }), signal: AbortSignal.timeout(60000) });
    r = await resp.json();
  }catch(e){ p("- não consegui ler a planilha (" + (e && e.message ? e.message.split("\n")[0].slice(0, 80) : "erro") + ")."); R.acessos = { erro: "falha de rede" }; return; }
  if(r.status !== 200 || !Array.isArray(r.pessoas)){ p(`- o Apps Script respondeu status ${r.status} (${String(r.mensagem || r.message || "").slice(0, 80)}): sem dados de acessos.`); R.acessos = { erro: "status " + r.status }; return; }
  const campo = (obj, re) => { const k = Object.keys(obj).filter(x => re.test(norm(x).replace(/[^a-z0-9]/g, "")))[0]; return k ? obj[k] : ""; };
  const cabP = r.pessoas.length ? Object.keys(r.pessoas[0]) : [], cabL = (r.logins || []).length ? Object.keys(r.logins[0]) : [];
  const reconhece = (cab, re) => cab.some(c => re.test(norm(c).replace(/[^a-z0-9]/g, "")));
  const antigoEmail = cab => cab.some(c => /^e-?mail$/.test(c));   // regra anterior (sem normalizar)
  const pessoas = r.pessoas.map(x => ({ email: String(campo(x, /^e?mail/) || "").trim(), mun: String(campo(x, /munic/) || "").trim(), prim: ISO(campo(x, /primeir/)), ult: ISO(campo(x, /ultim/)) }));
  const comEmail = pessoas.filter(x => x.email);
  const brHoje = new Date(Date.now() - 3 * 3600e3); const hoje0 = Date.UTC(brHoje.getUTCFullYear(), brHoje.getUTCMonth(), brHoje.getUTCDate());
  const diasDesde = d => d ? Math.floor((hoje0 - (() => { const b = new Date(d.getTime() - 3 * 3600e3); return Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate()); })()) / 864e5) : null;
  const naoVazio = comEmail.filter(x => x.mun);
  const doBloco = b => comEmail.filter(x => b.municipios.some(m => norm(m) === norm(x.mun))).length;
  const nosBlocos = comEmail.filter(x => BLOCOS.some(b => b.municipios.some(m => norm(m) === norm(x.mun)))).length;
  const a = {
    cabecalhos_pessoas: cabP, cabecalhos_logins: cabL,
    pessoas_linhas: r.pessoas.length, logins_linhas: (r.logins || []).length,
    reconhece_email: reconhece(cabP, /^e?mail/), reconhece_municipio: reconhece(cabP, /munic/), reconhece_primeiro: reconhece(cabP, /primeir/), reconhece_ultimo: reconhece(cabP, /ultim/),
    regra_antiga_reconheceria_email: antigoEmail(cabP),
    linhas_sem_email_ignoradas: r.pessoas.length - comEmail.length,
    pessoas_sem_municipio: comEmail.length - naoVazio.length,
    pessoas_fora_dos_blocos_com_municipio: naoVazio.length - naoVazio.filter(x => BLOCOS.some(b => b.municipios.some(m => norm(m) === norm(x.mun)))).length,
    pessoas_por_bloco: Object.fromEntries(BLOCOS.map(b => [b.nome, doBloco(b)])),
    pessoas_em_algum_bloco: nosBlocos,
    ativas_30_dias_regra_nova: comEmail.filter(x => { const d = diasDesde(x.ult); return d != null && d < 30; }).length,
    ativas_30_dias_regra_antiga: comEmail.filter(x => { const d = diasDesde(x.ult); return d != null && d <= 30; }).length,
    novas_7_dias_regra_nova: comEmail.filter(x => { const d = diasDesde(x.prim); return d != null && d < 7; }).length,
    novas_7_dias_regra_antiga: comEmail.filter(x => { const d = diasDesde(x.prim); return d != null && d <= 7; }).length
  };
  /* a planilha real tem coluna "bloco"? compara com o bloco calculado pelo município (só contagens) */
  const colBloco = cabP.find(c => /^bloco$/.test(norm(c).replace(/[^a-z0-9]/g, "")));
  if(colBloco){
    /* o rótulo da planilha vem como "Piloto", "Bloco 2", "bloco 3", "Administrativo"...: normaliza antes de comparar */
    const canon = t => { const n = norm(t); return /piloto/.test(n) ? "piloto" : /bloco\s*2/.test(n) ? "bloco2" : /bloco\s*3/.test(n) ? "bloco3" : n === "" ? "" : n; };
    const canonCalc = b => b ? (/piloto/i.test(b.nome) ? "piloto" : /2/.test(b.nome) ? "bloco2" : "bloco3") : "";
    const doMun = mun => canonCalc(BLOCOS.find(b => b.municipios.some(m => norm(m) === norm(mun))));
    const dist = {}, cruz = { igual: 0, planilha_vazia_municipio_de_bloco: 0, planilha_com_bloco_municipio_fora: 0, bloco_diferente: 0, administrativo: 0, administrativo_com_municipio_de_bloco: 0 };
    r.pessoas.forEach((x, i) => {
      const rot = canon(String(x[colBloco] == null ? "" : x[colBloco]).trim()), calc = doMun(pessoas[i].mun);
      dist[rot || "(vazio)"] = (dist[rot || "(vazio)"] || 0) + 1;
      if(!pessoas[i].email) return;
      if(rot === "administrativo"){ cruz.administrativo++; if(calc) cruz.administrativo_com_municipio_de_bloco++; return; }
      if(rot === calc) cruz.igual++;
      else if(!rot && calc) cruz.planilha_vazia_municipio_de_bloco++;
      else if(rot && !calc) cruz.planilha_com_bloco_municipio_fora++;
      else cruz.bloco_diferente++;
    });
    a.coluna_bloco = { valores_normalizados: dist, comparacao: cruz };
  }
  R.acessos = a;
  p(`- pessoas: ${num(a.pessoas_linhas)} linhas, ${num(comEmail.length)} com e-mail reconhecido (${a.linhas_sem_email_ignoradas} sem e-mail) · logins: ${num(a.logins_linhas)} linhas`);
  p(`- cabeçalhos da aba de pessoas: ${cabP.join(", ") || "(vazia)"} · e-mail reconhecido pela regra nova: ${a.reconhece_email ? "sim" : "NÃO"}; pela regra antiga: ${a.regra_antiga_reconheceria_email ? "sim" : "NÃO"}`);
  p(`- colunas reconhecidas: município ${a.reconhece_municipio ? "sim" : "NÃO"}, primeiro acesso ${a.reconhece_primeiro ? "sim" : "NÃO"}, último acesso ${a.reconhece_ultimo ? "sim" : "NÃO"}`);
  p(`- classificação: em algum bloco ${num(a.pessoas_em_algum_bloco)} (${BLOCOS.map(b => b.nome + " " + a.pessoas_por_bloco[b.nome]).join(", ")}) · sem município ${num(a.pessoas_sem_municipio)} · com município fora dos blocos ${num(a.pessoas_fora_dos_blocos_com_municipio)}`);
  p(`- janelas: ativas em 30 dias ${num(a.ativas_30_dias_regra_nova)} (regra nova) × ${num(a.ativas_30_dias_regra_antiga)} (regra antiga, 31 dias) · novas em 7 dias ${num(a.novas_7_dias_regra_nova)} × ${num(a.novas_7_dias_regra_antiga)} (regra antiga, 8 dias)`);
  if(a.coluna_bloco){ const c = a.coluna_bloco.comparacao;
    p(`- a planilha tem coluna "bloco" (rótulos normalizados): ${Object.entries(a.coluna_bloco.valores_normalizados).map(([k, v]) => `${k} ${v}`).join(", ")}`);
    p(`  · confronto com o bloco calculado pelo município: iguais ${num(c.igual)} · planilha sem bloco mas município de bloco ${num(c.planilha_vazia_municipio_de_bloco)} · planilha com bloco mas município fora dos blocos ${num(c.planilha_com_bloco_municipio_fora)} · blocos diferentes ${num(c.bloco_diferente)}`);
    p(`  · rótulo "administrativo": ${num(c.administrativo)} pessoas, das quais ${num(c.administrativo_com_municipio_de_bloco)} têm município de algum bloco e HOJE entram na contagem desse bloco no painel`);
  }
  if(!a.reconhece_email) R.avisos.push("a planilha real não tem coluna de e-mail reconhecível");
}

(async () => {
  p("# Auditoria com dados reais · somente leitura");
  p(`Gerado em ${R.gerado}. Leituras: ${DIAS.length * REP + 1} chamadas ao /dash (GET) e 1 leitura da planilha de acessos. Nada foi gravado, migrado ou reclassificado.\n`);
  try{
    await auditarDash();
    impactoD1();
    await auditarAcessos();
  }catch(e){ R.avisos.push("erro: " + String(e.message || e).split("\n")[0].slice(0, 120)); p("\nERRO: " + R.avisos[R.avisos.length - 1]); }
  p("\n## 4. Limitações desta auditoria");
  R.limitacoes.push("O Worker v2 NÃO foi executado sobre os dados reais: não há acesso ao banco D1 (só ao /dash da v1, pela chave do painel).");
  R.limitacoes.push("Não verificáveis com a v1: totais por origem, cliques de origem 'manual' por curso, cliques sem município e rankings por bloco (a v1 não devolve cidade nos rankings).");
  R.limitacoes.push("Para validar a v2 nesses pontos é preciso executar as consultas `worker/superacao-analytics/auditoria-real.sql` (só SELECT) no D1, com a conta da Cloudflare, e conferir com `scripts/comparar-auditoria-d1.js`.");
  R.limitacoes.forEach(l => p("- " + l));
  if(SAIDA) fs.writeFileSync(SAIDA, JSON.stringify(R, null, 1) + "\n", "utf8");
  if(process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, out.join("\n") + "\n");
  process.exit(R.avisos.length ? 1 : 0);
})();
