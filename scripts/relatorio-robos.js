#!/usr/bin/env node
/* Relatório semanal dos robôs (e-mail separado do resumo do portal): o que cada robô e cada fonte entregou na semana.

   Quatro partes, nesta ordem: 1) os robôs rodaram? 2) cursos 3) vagas 4) o que pede atenção.
   Lê só arquivos do repositório (números agregados, sem dado pessoal):
     dados/historico-cursos.json, dados/historico-vagas.json   o que está no portal e o que entrou/saiu (retratos semanais)
     dados/status-catalogos.json, status-trampolim.json, status-mapa.json   lidos × aprovados de cada fonte, gravados pelos robôs
     robo-vagas/dados/fontes/*.json   o que cada fonte do robô de vagas leu e aprovou em cada busca
   Regras: onde a fonte não registra um número, aparece "–" e o motivo (nada é estimado).
   Uso: node scripts/relatorio-robos.js [saida.html]   (sem argumento, mostra o texto no terminal) */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const RAIZ = path.join(__dirname, "..");
const ler = arq => { try{ return JSON.parse(fs.readFileSync(path.join(RAIZ, arq), "utf8")); }catch(_){ return null; } };
const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = n => (n || 0).toLocaleString("pt-BR");
const dataBR = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "?";
const curta = iso => dataBR(iso).slice(0, 5);
const VERDE = "#1B7F3B", LARANJA = "#B06F0B";

/* por fonte: no portal agora, novos e saíram, comparando com o retrato mais perto de 7 dias antes do último
   (um retrato extra no meio da semana, rodado à mão, não pode virar "desde ontem") */
function porFonte(hist, campo){
  if(!hist || !hist.semanas || !hist.semanas.length) return null;
  const u = hist.semanas.length - 1, itens = hist[campo] || [];
  const dia = s => Date.parse(s + "T12:00:00Z");
  let a = -1, melhor = Infinity;
  for(let i = 0; i < u; i++){ const d = Math.abs((dia(hist.semanas[u]) - dia(hist.semanas[i])) / 864e5 - 7); if(d < melhor){ melhor = d; a = i; } }
  const tem = (c, i) => i >= 0 && (c.p || []).includes(i);
  const fontes = {};
  const f = c => (fontes[c.fonte || "Sem fonte"] = fontes[c.fonte || "Sem fonte"] || { agora: 0, novos: 0, sairam: 0, online: 0, remotas: 0, semMod: 0 });
  itens.forEach(c => {
    if(tem(c, u)){ f(c).agora++; if(campo === "cursos" && c.classe === "online") f(c).online++; if(campo === "vagas"){ if(!c.modalidade) f(c).semMod++; else if(/remot|home office|h[ií]brid/i.test(c.modalidade)) f(c).remotas++; } if(a >= 0 && Math.min(...c.p) > a) f(c).novos++; }
    else if(tem(c, a)) f(c).sairam++;
  });
  return { de: a >= 0 ? hist.semanas[a] : null, ate: hist.semanas[u], fontes, comparavel: a >= 0 };
}

/* ---------- 1) os robôs rodaram? (última execução terminada de cada um, pela API do GitHub) ---------- */
const REPO = "SuperAcao-IP/plataforma";
const ROBOS = [
  ["atualizar-catalogos.yml", "Cursos · catálogos online"],
  ["atualizar-historico.yml", "Cursos e vagas · histórico da semana"],
  ["buscar-vagas.yml", "Vagas · Gupy, Catho, InfoJobs, vagas.com"],
  ["atualizar-mapa.yml", "Mapa · Senai e bibliotecas"],
  ["atualizar-uso-diario.yml", "Uso do portal · dia a dia"],
  ["atualizar-uso.yml", "Uso do portal por semana e logins"]
];
/* a API sem identificação tem limite baixo (60 consultas por hora por IP) e devolvia HTTP 403: usa o token do GitHub (variável do workflow ou do "gh" do computador) */
function tokenGitHub(){
  if(process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  try{ return execFileSync("gh", ["auth", "token"], { encoding: "utf8", timeout: 10000 }).trim(); }catch(_){ return ""; }
}
async function carregarRobos(){
  const cab = { "User-Agent": "relatorio-robos", "Accept": "application/vnd.github+json" };
  const token = tokenGitHub();
  if(token) cab.Authorization = "Bearer " + token;
  const pegar = async url => {
    const r = await fetch(url, { headers: cab, signal: AbortSignal.timeout(20000) });
    if(!r.ok) throw new Error(r.status === 403 ? "limite de consultas do GitHub" : "HTTP " + r.status);
    return r.json();
  };
  const doGithub = Promise.all(ROBOS.map(async ([arq, nome]) => {
    try{
      const u = ((await pegar(`https://api.github.com/repos/${REPO}/actions/workflows/${arq}/runs?per_page=5&status=completed&exclude_pull_requests=true`)).workflow_runs || [])[0];
      if(!u) return { nome, erro: "nenhuma execução encontrada" };
      return { nome, ok: u.conclusion === "success", conclusao: u.conclusion, quando: Date.parse(u.updated_at || u.created_at) };
    }catch(e){ return { nome, erro: e.message }; }
  }));
  /* Senac: coletado no computador da equipe (não há execução no GitHub); o sinal é o último commit "Senac: coleta ..." em dados/unidades.js */
  const senac = (async () => {
    const nome = "Cursos · Senac (coleta de domingo)";
    try{
      const c = (await pegar(`https://api.github.com/repos/${REPO}/commits?path=dados/unidades.js&per_page=40`)).find(x => /^Senac: coleta/i.test((x.commit && x.commit.message) || ""));
      return c ? { nome, ok: true, conclusao: "success", quando: Date.parse(c.commit.committer.date) } : { nome, ok: false, conclusao: "sem coleta", quando: 0 };
    }catch(e){ return { nome, erro: e.message }; }
  })();
  return [...await doGithub, await senac];
}

function montar(robos){
  const cursos = porFonte(ler("dados/historico-cursos.json"), "cursos");
  const vagas = porFonte(ler("dados/historico-vagas.json"), "vagas");
  const atencao = [];   // o que pede atenção (parte 4)
  const quandoBR = ms => { const d = new Date(ms - 3 * 3600 * 1000).toISOString(); return `${d.slice(8, 10)}/${d.slice(5, 7)} às ${d.slice(11, 13)}h${d.slice(14, 16)}`; };

  /* ===== 1) os robôs rodaram? ===== */
  const doComputador = vagas ? Object.entries(vagas.fontes).filter(([n]) => /linkedin|indeed/i.test(n)).reduce((n, [, v]) => n + v.agora, 0) : 0;
  const falhouTudo = robos && robos.length && robos.every(r => r.erro);
  const execs = falhouTudo ? [] : (robos || []).map(r => {
    if(r.erro) return { nome: r.nome, ok: false, estado: "não consegui conferir", det: r.erro };
    if(r.conclusao === "sem coleta") return { nome: r.nome, ok: false, estado: "sem coleta", det: "nenhuma coleta publicada (a tarefa roda no computador da equipe, domingo às 8h)" };
    if(!r.ok) return { nome: r.nome, ok: false, estado: "falhou", det: `última execução: ${quandoBR(r.quando)} (${r.conclusao})` };
    if((Date.now() - r.quando) / 864e5 > 8) return { nome: r.nome, ok: false, estado: "atrasado", det: `última execução com sucesso: ${quandoBR(r.quando)}` };
    return { nome: r.nome, ok: true, estado: "rodou", det: quandoBR(r.quando) };
  });
  if(!falhouTudo) execs.push({ nome: "Vagas · LinkedIn e Indeed (computador da equipe)", ok: doComputador > 0, estado: doComputador > 0 ? "rodou" : "sem resultado",
    det: doComputador > 0 ? `${fmt(doComputador)} vagas no portal` : "nenhuma vaga dessas fontes no portal; a tarefa roda segunda às 7h30" });
  const nAtencao = execs.filter(e => !e.ok).length;
  const htmlExecs = falhouTudo
    ? `<h2>1. Os robôs rodaram?</h2><p class="lac"><b>Não consegui consultar o GitHub agora</b> (${esc(robos[0].erro)}). Peça de novo o relatório daqui a alguns minutos.</p>`
    : `<h2>1. Os robôs rodaram?</h2><table><tr><th>Robô</th><th>Situação</th><th>Detalhe</th></tr>` +
      execs.map(e => `<tr><td>${esc(e.nome)}</td><td style="color:${e.ok ? VERDE : LARANJA}"><b>${e.ok ? "✔" : "⚠"} ${esc(e.estado)}</b></td><td>${esc(e.det)}</td></tr>`).join("") + "</table>";
  const txtExecs = "1. Os robôs rodaram?\n" + (falhouTudo ? `  Não consegui consultar o GitHub agora (${robos[0].erro}).\n`
    : execs.map(e => `  ${e.ok ? "OK      " : "ATENÇÃO "}${e.nome}: ${e.estado} (${e.det})`).join("\n") + "\n");
  execs.filter(e => !e.ok).forEach(e => atencao.push(`${e.nome}: ${e.estado} (${e.det}).`));

  /* ===== 2) cursos: UMA tabela com todas as fontes ===== */
  const st = ler("dados/status-catalogos.json"), stT = ler("dados/status-trampolim.json"), sm = ler("dados/status-mapa.json") || {};
  const porNome = {}; ((st && st.fontes) || []).forEach(f => { porNome[f.chave] = f; });
  const fh = n => (cursos && cursos.fontes && cursos.fontes[n]) || null;
  const novosDe = n => { const f = fh(n); return f && cursos.comparavel ? fmt(f.novos) : "–"; };
  const linhas = [];
  [["aprendaMais", "Aprenda Mais · MEC", "robô lê o site do MEC (turma vigente)"], ["ifmg", "+IFMG", "robô lê mais.ifmg.edu.br"], ["mundi", "Mundi · IFSul", "robô lê mundi.ifsul.edu.br"], ["kultivi", "Kultivi", "robô lê o mapa do site e as páginas de curso (kultivi.com)"], ["cate", "Cate · Prefeitura de SP", "robô lê o mapa do site, cursos e trilhas (cate.prefeitura.sp.gov.br)"],
   ["bradesco", "Fundação Bradesco", "robô lê ev.org.br"], ["evg", "Escola Virtual de Governo", "robô lê a exportação oficial (CSV) da EVG"]].forEach(([k, nome, como]) => {
    const f = porNome[k];
    if(!f) return linhas.push({ nome, como, lidos: "–", aprov: "–", nl: "–", na: "–", sit: "sem registro da última execução", ruim: true });
    if(f.status !== "ok") return linhas.push({ nome, como, lidos: "–", aprov: fmt(f.visiveis), nl: "–", na: "–", sit: f.status === "falhou" ? "FALHOU: " + (f.motivo || "") : "não coletada (vale a versão anterior)", ruim: true });
    linhas.push({ nome, como, lidos: fmt(f.lidos), aprov: fmt(f.visiveis), nl: fmt(f.novosLidos), na: fmt(f.novosAprovados), sit: "ok" });
  });
  linhas.push(!stT
    ? { nome: "Trampolim SP", como: "API ao vivo, lida toda semana pelo histórico", lidos: "–", aprov: "–", nl: "–", na: "–", sit: "sem registro ainda", ruim: true }
    : { nome: "Trampolim SP", como: "API ao vivo, lida toda semana pelo histórico", lidos: fmt(stT.lidos), aprov: fmt(stT.aprovados), nl: stT.novosLidos == null ? "–" : fmt(stT.novosLidos),
        na: stT.novosAprovados == null ? "–" : fmt(stT.novosAprovados), sit: stT.situacao === "ok" ? (stT.novosLidos == null ? "ok · 1ª semana, sem comparação" : "ok") : `parcial (${stT.falhas} consulta(s) falharam)`, ruim: stT.situacao !== "ok" });
  linhas.push({ nome: "Sebrae SP", como: "loja do Sebrae ao vivo (só gratuitos), lida toda semana pelo histórico", lidos: stT && stT.sebrae ? fmt(stT.sebrae.lidos) : "–",
    aprov: fh("Sebrae SP") ? fmt(fh("Sebrae SP").agora) : "–", nl: "–", na: novosDe("Sebrae SP"), sit: fh("Sebrae SP") ? "ok" : "sem registro", ruim: !fh("Sebrae SP") });
  [["Senai", "senai", "robô do mapa no GitHub (domingo)"], ["Senac", "senac", "coleta no computador da equipe (domingo 8h)"]].forEach(([nome, chave, como]) => {
    const m = sm[chave] || {}, f = fh(nome);
    const oferta = m.ofertas != null ? `${fmt(m.ofertas)} ofertas em ${fmt(m.unidades)} unidades` : "";
    const primeira = f && cursos.comparavel && f.novos > 0 && f.novos === f.agora ? " · 1ª vez no histórico" : "";
    linhas.push({ nome, como, lidos: m.lidos != null ? fmt(m.lidos) : "–", aprov: m.aceitos != null ? fmt(m.aceitos) : (m.ofertas != null ? fmt(m.ofertas) : "–"), nl: "–", na: novosDe(nome),
      sit: `ok · ${oferta}${primeira}`, ruim: !(m.ofertas > 0) });
  });
  linhas.push({ nome: "Cadastro do programa", como: "planilha preenchida à mão pela equipe", lidos: "–", aprov: fh("Cadastro do programa") ? fmt(fh("Cadastro do programa").agora) : "–", nl: "–", na: novosDe("Cadastro do programa"), sit: "manual (a equipe decide o que entra)" });
  const totC = cursos ? Object.values(cursos.fontes).reduce((t, v) => ({ agora: t.agora + v.agora, novos: t.novos + v.novos, sairam: t.sairam + v.sairam, online: t.online + v.online }), { agora: 0, novos: 0, sairam: 0, online: 0 }) : null;
  const perC = cursos && cursos.comparavel ? `semana de ${curta(cursos.de)} a ${curta(cursos.ate)}` : "último retrato";
  const htmlCursos = `<h2>2. Cursos <small>· ${esc(perC)}</small></h2><table><tr><th>Fonte</th><th>Lidos</th><th>Aprovados<br>(no portal)</th><th>Novos<br>lidos</th><th>Novos<br>aprovados</th><th>Situação</th></tr>` +
    linhas.map(l => `<tr><td><b>${esc(l.nome)}</b><br><span class="peq">${esc(l.como)}</span></td><td>${l.lidos}</td><td><b>${l.aprov}</b></td><td>${l.nl}</td><td>${l.na}</td><td${l.ruim ? ' class="lac"' : ""}>${esc(l.sit)}</td></tr>`).join("") + "</table>" +
    (totC ? `<p><b>No portal agora: ${fmt(totC.agora)} cursos</b> (${fmt(totC.online)} online e ${fmt(totC.agora - totC.online)} presenciais) · novos na semana: ${cursos.comparavel ? fmt(totC.novos) : "–"} · saíram: ${cursos.comparavel ? fmt(totC.sairam) : "–"}</p>` : "");
  const txtCursos = `2. Cursos (${perC})\n` + linhas.map(l => `  ${l.nome} [${l.como}]: ${l.lidos} lidos, ${l.aprov} aprovados, ${l.nl} novos lidos, ${l.na} novos aprovados, ${l.sit}`).join("\n") + "\n" +
    (totC ? `  No portal agora: ${totC.agora} cursos (${totC.online} online, ${totC.agora - totC.online} presenciais); novos na semana: ${totC.novos}; saíram: ${totC.sairam}\n` : "");
  linhas.filter(l => l.ruim).forEach(l => atencao.push(`${l.nome}: ${l.sit}.`));
  if(!(stT && stT.sebrae)) atencao.push("Sebrae SP: o número de cursos lidos aparece depois do próximo histórico.");
  if(!(sm.senac && sm.senac.coletadoEm) || !(sm.senai && sm.senai.coletadoEm)) atencao.push("Senai e Senac: \"lidos\" aparece depois da próxima coleta de cada um (domingo); até lá a tabela mostra o que está no mapa.");

  /* ===== 3) vagas: UMA tabela ===== */
  const dirFontes = path.join(RAIZ, "robo-vagas", "dados", "fontes");
  const buscas = [];   // buscas do robô de vagas dentro do período da semana (normalmente 1; mais de uma se houve busca extra)
  let ultima = null;
  try{
    fs.readdirSync(dirFontes).filter(x => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort().forEach(x => {
      const b = { dia: x.slice(0, 10), fontes: JSON.parse(fs.readFileSync(path.join(dirFontes, x), "utf8")) };
      ultima = b;
      if(vagas && vagas.comparavel && b.dia > vagas.de && b.dia <= vagas.ate) buscas.push(b);
    });
  }catch(_){}
  if(!buscas.length && ultima) buscas.push(ultima);
  const lidasNa = n => (ultima && ultima.fontes[n]) ? fmt(ultima.fontes[n].vagas) : "–";
  const aprovSemana = n => (ultima && ultima.fontes[n]) ? fmt(buscas.reduce((t, b) => t + ((b.fontes[n] || {}).aprovadas || 0), 0)) : "–";
  const linhasV = [];
  ["Gupy", "Catho", "InfoJobs", "vagas.com"].forEach(n => {
    const f = vagas && vagas.fontes["Robô · " + n], sBusca = ultima && ultima.fontes[n];
    linhasV.push({ nome: n, como: "robô (GitHub)", lidas: lidasNa(n), aprov: aprovSemana(n), novos: f && vagas.comparavel ? fmt(f.novos) : "–", sairam: f && vagas.comparavel ? fmt(f.sairam) : "–", agora: f ? fmt(f.agora) : "–",
      sit: sBusca ? (sBusca.status === "OK" ? "ok" : `${sBusca.status} ${sBusca.motivo || ""}`.trim()) : "sem registro", ruim: !!sBusca && sBusca.status !== "OK" });
  });
  [["Trampolim SP", "API ao vivo"], ["Cadastro do programa", "planilha da equipe"]].forEach(([nome, como]) => {
    const f = vagas && vagas.fontes[nome];
    if(f) linhasV.push({ nome, como, lidas: "–", aprov: "–", novos: vagas.comparavel ? fmt(f.novos) : "–", sairam: vagas.comparavel ? fmt(f.sairam) : "–", agora: fmt(f.agora), sit: "" });
  });
  Object.keys(vagas ? vagas.fontes : {}).filter(n => /linkedin|indeed/i.test(n)).forEach(n => {
    const f = vagas.fontes[n];
    linhasV.push({ nome: n.replace(/^Robô · /, ""), como: "robô no computador da equipe", lidas: "–", aprov: "–", novos: vagas.comparavel ? fmt(f.novos) : "–", sairam: vagas.comparavel ? fmt(f.sairam) : "–", agora: fmt(f.agora), sit: "" });
  });
  const totV = vagas ? Object.values(vagas.fontes).reduce((t, v) => ({ agora: t.agora + v.agora, novos: t.novos + v.novos, sairam: t.sairam + v.sairam, remotas: t.remotas + v.remotas, semMod: t.semMod + v.semMod }), { agora: 0, novos: 0, sairam: 0, remotas: 0, semMod: 0 }) : null;
  const perV = vagas && vagas.comparavel ? `semana de ${curta(vagas.de)} a ${curta(vagas.ate)}` : "último retrato";
  const diasBuscas = buscas.map(b => curta(b.dia)).join(" e ");
  const naBase = (ler("dados/vagas-robo.json") || {}).no_robo || 0;
  const htmlVagas = `<h2>3. Vagas <small>· ${esc(perV)}</small></h2><table><tr><th>Fonte</th><th>Lidas<br>(última busca)</th><th>Aprovadas<br>na semana</th><th>Entraram<br>no portal</th><th>Saíram</th><th>No portal<br>agora</th><th>Situação</th></tr>` +
    linhasV.map(l => `<tr><td><b>${esc(l.nome)}</b><br><span class="peq">${esc(l.como)}</span></td><td>${l.lidas}</td><td>${l.aprov}</td><td><b>${l.novos}</b></td><td>${l.sairam}</td><td>${l.agora}</td><td${l.ruim ? ' class="lac"' : ""}>${esc(l.sit)}</td></tr>`).join("") +
    (totV ? `<tr class="tot"><td>Total</td><td></td><td></td><td>${vagas.comparavel ? fmt(totV.novos) : "–"}</td><td>${vagas.comparavel ? fmt(totV.sairam) : "–"}</td><td>${fmt(totV.agora)}</td><td></td></tr>` : "") + "</table>" +
    (totV && (totV.agora - totV.semMod) > 0 ? `<p><b>No portal agora: ${fmt(totV.agora)} vagas</b> (${fmt(totV.agora - totV.remotas)} presenciais e ${fmt(totV.remotas)} remotas ou híbridas; vaga sem modalidade informada conta como presencial, como no portal)</p>` : "") +
    `<p class="peq">Aprovadas = vagas novas que passaram no filtro e foram para a base do robô (${fmt(naBase)} vagas no total)${buscas.length ? `; a semana teve ${buscas.length} busca${buscas.length > 1 ? "s" : ""} (${esc(diasBuscas)})` : ""}. O portal mostra todas as aprovadas que ainda estão abertas; a conferência semanal tira as que fecharam.</p>`;
  const txtVagas = `3. Vagas (${perV})\n` + linhasV.map(l => `  ${l.nome}: ${l.lidas} lidas na última busca, ${l.aprov} aprovadas na semana, ${l.novos} entraram, ${l.sairam} saíram, ${l.agora} no portal ${l.sit}`.trim()).join("\n") + "\n" +
    (totV ? `  Total: ${totV.novos} entraram, ${totV.sairam} saíram, ${totV.agora} no portal\n` : "");
  if(!ultima) atencao.push("Sem registro da última busca do robô de vagas.");
  if(!(vagas && vagas.comparavel)) atencao.push("Vagas: só há um retrato, não dá para contar o que entrou na semana.");

  /* ===== 4) o que pede atenção ===== */
  const unicas = [...new Set(atencao)];
  const htmlAtencao = `<h2>4. O que pede atenção</h2>` + (unicas.length ? `<ul class="lac">${unicas.map(l => `<li>${esc(l)}</li>`).join("")}</ul>` : `<p style="color:${VERDE}"><b>Nada pede atenção esta semana.</b></p>`);
  const txtAtencao = "4. O que pede atenção\n" + (unicas.length ? unicas.map(l => "  - " + l).join("\n") : "  nada") + "\n";

  const hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const titulo = `Robôs SuperAção SP · entregas da semana · ${dataBR(hoje)}`;
  const resumoLinha = `${nAtencao ? nAtencao + " robô(s) pedem atenção" : "todos os robôs rodaram"} · ${totC && cursos.comparavel ? fmt(totC.novos) + " cursos novos" : "cursos: sem comparação"} · ${totV && vagas.comparavel ? fmt(totV.novos) + " vagas entraram no portal" : "vagas: sem comparação"}`;
  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title>
<style>body{font:15px Arial,sans-serif;color:#002D4D}table{border-collapse:collapse;margin:6px 0 10px}th,td{padding:6px 14px 6px 0;text-align:left;border-bottom:1px solid #E3E6EA;vertical-align:top}th{color:#5C5B5F;font-weight:600}h2{margin:22px 0 4px;font-size:18px;color:#003A79}small{font-weight:400;color:#5C5B5F;font-size:13px}.tot td{font-weight:700;border-top:2px solid #0C63AA}.lac{color:${LARANJA}}.peq{font-size:12.5px;color:#5C5B5F;font-weight:400}p{margin:6px 0}</style></head>
<body><h1 style="font-size:22px;margin:0 0 4px;color:#002D4D">${esc(titulo)}</h1>
<p style="color:#5C5B5F">${esc(resumoLinha)}</p>
${htmlExecs}${htmlCursos}${htmlVagas}${htmlAtencao}
<p class="peq" style="margin-top:18px"><b>Como ler:</b> <b>Lidos</b> = o que a fonte tem. <b>Aprovados / no portal</b> = o que passou no filtro de público. <b>Novos</b> = o que chegou nos últimos 7 dias. O Trampolim é contado por título de curso e oscila muito de um dia para o outro (a API devolve de 10 a 50 cursos conforme o dia), então os "novos" dele são só um indício.</p>
</body></html>`;
  const txt = `${titulo}\n${resumoLinha}\n\n${txtExecs}\n${txtCursos}\n${txtVagas}\n${txtAtencao}`;
  return { titulo, html, txt, resumo: resumoLinha };
}

(async () => {
  const r = montar(await carregarRobos());
  const saida = process.argv[2];
  if(saida){ fs.writeFileSync(saida, r.html, "utf8"); console.log(r.titulo + " · " + r.resumo + " → " + saida); }
  else console.log(r.txt);
})().catch(e => { console.error("ERRO:", e.message); process.exit(1); });
