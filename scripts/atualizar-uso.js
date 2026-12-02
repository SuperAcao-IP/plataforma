#!/usr/bin/env node
/* Uso semanal do portal (linha do tempo da aba "Visão geral" do painel e resumo semanal por e-mail).

   Versão 2 (dez/2026): não consulta mais o servidor de estatísticas. Soma, semana a semana, os dias de
   dados/uso-diario.json (gravado todo dia às 4h por scripts/atualizar-uso-diario.js) e regrava dados/uso-semanal.json
   inteiro a cada execução, com números exatos (acabou a reconstrução aproximada por diferença de janelas).
     - Semana = domingo a sábado, no horário de Brasília. Só entram semanas completas (os 7 dias no arquivo diário).
     - "sessoes" = soma das sessões de cada dia (uma visita que atravessa a meia-noite conta duas vezes).
     - Por semana: eventos, buscas por município, buscas sem resultado por município × área, os 20 cursos e as 20
       vagas mais clicados (e todos os passos da Preparação para o trabalho). Nada de e-mail, IP ou identificador.
     - Logins por semana: aba acessos_log da planilha, pelo Apps Script, com a chave do painel (PAINEL_CHAVE).
       Sem a chave, ou se a planilha não responder, as semanas saem sem o número de logins.
   Uso: [PAINEL_CHAVE=...] node scripts/atualizar-uso.js [--simular] */
const fs = require("fs");
const path = require("path");

const RAIZ = path.join(__dirname, "..");
const ARQ = path.join(RAIZ, "dados", "uso-semanal.json");
const DIARIO = path.join(RAIZ, "dados", "uso-diario.json");
const args = process.argv.slice(2);
const SIMULAR = args.includes("--simular");
const CHAVE = process.env.PAINEL_CHAVE || "";
const agora = Date.now() - 3 * 3600 * 1000;   // horário de Brasília
const dataISO = ms => new Date(ms).toISOString().slice(0, 10);
const somaDias = (iso, n) => dataISO(Date.parse(iso + "T00:00:00Z") + n * 864e5);
const diaDaSemana = iso => new Date(iso + "T00:00:00Z").getUTCDay();   // 0 = domingo
const saida = (k, v) => { if(process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`); };

/* soma os 7 dias de uma semana */
function somarSemana(inicio, dias, itens){
  const eventos = {}, cidades = {}, lac = {}, cur = {}, vag = {};
  let sessoes = 0;
  dias.forEach(d => {
    (d.resumo || []).forEach(([ev, total, ses]) => { eventos[ev] = (eventos[ev] || 0) + total; if(ev === "visitou") sessoes += ses; });
    (d.cidades || []).forEach(([cidade, ev, total]) => { if(ev === "selecionou_municipio" && cidade) cidades[cidade] = (cidades[cidade] || 0) + total; });
    (d.lacunas || []).forEach(([cidade, area, vezes]) => { const k = (cidade || "?") + "|" + (area || "?"); lac[k] = (lac[k] || 0) + vezes; });
    (d.cliques || []).forEach(([tipo, , pos, n]) => { const m = tipo === "v" ? vag : cur; m[pos] = (m[pos] || 0) + n; });
  });
  const ranking = m => Object.entries(m)
    .map(([pos, n]) => { const it = itens[pos] || ["", ""]; return { item: it[0] || "Sem nome", fonte: it[1] || "", cliques: n }; })
    .sort((a, b) => b.cliques - a.cliques);
  const todosCursos = ranking(cur);
  const cursos = todosCursos.slice(0, 20).concat(todosCursos.slice(20).filter(c => c.fonte === "preparacao"));
  const vagas = ranking(vag).slice(0, 20);
  const lacunas = Object.entries(lac).map(([k, v]) => { const [cidade, area] = k.split("|"); return { cidade, area, vezes: v }; })
    .sort((a, b) => b.vezes - a.vezes);
  const o = { inicio, fim: somaDias(inicio, 6), aproximado: false, sessoes, eventos, cidades, lacunas, cursos };
  if(vagas.length) o.vagas = vagas;
  return o;
}

function montarSemanas(diario){
  const porDia = new Map((diario.dias || []).map(d => [d.dia, d]));
  const datas = [...porDia.keys()].sort();
  if(!datas.length) return [];
  let inicio = datas[0];
  while(diaDaSemana(inicio) !== 0) inicio = somaDias(inicio, 1);   // primeiro domingo
  const semanas = [];
  for(; somaDias(inicio, 6) <= datas[datas.length - 1]; inicio = somaDias(inicio, 7)){
    const dias = [0, 1, 2, 3, 4, 5, 6].map(i => porDia.get(somaDias(inicio, i)));
    if(dias.some(d => !d)) { console.warn(`Aviso: semana de ${inicio} incompleta no arquivo diário; fica de fora.`); continue; }
    semanas.push(somarSemana(inicio, dias, diario.itens || []));
  }
  while(semanas.length && !semanas[0].sessoes && !Object.keys(semanas[0].eventos).length) semanas.shift();   // antes de o portal registrar uso
  return semanas;
}

/* logins da semana: vêm da aba "acessos_log" da planilha, pelo Apps Script (mesma chave do painel).
   Só entram números (logins e pessoas diferentes); o e-mail é lido na memória e nunca é gravado. Se falhar, a semana fica sem esse número. */
async function buscarLogins(){
  if(!CHAVE){ console.log("Sem PAINEL_CHAVE: as semanas saem sem o número de logins."); return null; }
  try{
    const cfg = fs.readFileSync(path.join(RAIZ, "js", "config.js"), "utf8");
    const url = (cfg.match(/APPS_SCRIPT_URL\s*=\s*"([^"]+)"/) || [])[1];
    if(!url) throw new Error("APPS_SCRIPT_URL não encontrado em js/config.js");
    const r = await fetch(url, { method: "POST", redirect: "follow", headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ acao: "painel_acessos", chave: CHAVE }), signal: AbortSignal.timeout(60000) });
    const j = await r.json();
    if(j.status !== 200) throw new Error(j.status === 401 ? "a chave não confere com a PAINEL_CHAVE do Apps Script" : (j.mensagem || `HTTP ${r.status}`));
    if(!Array.isArray(j.logins)) throw new Error("a resposta não trouxe a lista de logins");
    return j.logins;
  }catch(e){
    console.warn("Aviso: não consegui ler os logins da planilha (" + e.message + "). As semanas ficam sem o número de logins.");
    return null;
  }
}
function comLogins(s, logins){
  if(!logins) return s;
  const pessoas = new Set(); let total = 0;
  logins.forEach(l => {
    const t = Date.parse(l.data_hora); if(isNaN(t)) return;
    const dia = dataISO(t - 3 * 3600 * 1000);   // horário de Brasília
    if(dia < s.inicio || dia > s.fim) return;
    total++; pessoas.add(String(l.email || "").trim().toLowerCase());
  });
  s.logins = total; s.pessoasLogin = pessoas.size;
  return s;
}

function gravar(semanas){
  const texto = "{\n" +
    ` "atualizado": ${JSON.stringify(dataISO(agora))},\n` +
    ` "explicacao": ${JSON.stringify("Uso do portal por semana (domingo a sábado), só números agregados (sem e-mail, IP ou identificador). Gerado por scripts/atualizar-uso.js somando os dias de dados/uso-diario.json. sessoes = soma das sessões de cada dia.")},\n` +
    ` "semanas": [\n` + semanas.map(s => "  " + JSON.stringify(s)).join(",\n") + "\n ]\n}\n";
  if(!SIMULAR) fs.writeFileSync(ARQ, texto, "utf8");
  return texto.length;
}

async function main(){
  if(!fs.existsSync(DIARIO)){
    console.error("ERRO: não encontrei dados/uso-diario.json. Rode antes o robô \"Uso diário do portal\".");
    process.exit(1);
  }
  const diario = JSON.parse(fs.readFileSync(DIARIO, "utf8"));
  const logins = await buscarLogins();
  const semanas = montarSemanas(diario).map(s => comLogins(s, logins));
  if(!semanas.length){ console.log("Nenhuma semana completa no arquivo diário ainda."); saida("semanas", 0); return; }
  const tam = gravar(semanas);
  const ult = semanas[semanas.length - 1];
  console.log(`Uso semanal: ${semanas.length} semanas (${Math.round(tam / 1024)} KB). Última: ${ult.inicio} a ${ult.fim}, ` +
    `${ult.sessoes} sessões, ${Object.keys(ult.cidades).length} municípios` +
    (ult.logins != null ? `, ${ult.logins} logins de ${ult.pessoasLogin} pessoas` : "") + `.${SIMULAR ? " (simulação: nada gravado)" : ""}`);
  saida("semanas", semanas.length);
}

main().catch(e => { console.error("ERRO:", e.message); process.exit(1); });
