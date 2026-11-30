#!/usr/bin/env node
/* Relatório semanal dos robôs: quantos itens cada fonte entregou, por tipo (cursos ou vagas).

   Lê só arquivos do repositório (números agregados, sem dado pessoal):
     dados/historico-cursos.json   cursos por semana (campo "p" = em quais retratos o curso aparece)
     dados/historico-vagas.json    vagas por semana
     robo-vagas/dados/fontes/*.json  o que cada fonte do robô de vagas leu e aprovou na última busca
   Regras do relatório:
     - "entregou" = item que apareceu pela primeira vez no último retrato (e não estava no anterior);
     - o número vem por FONTE, que é o que os dados registram (não há contagem por robô);
     - quando não há dado para uma fonte, o relatório diz isso, sem estimar.
   Uso: node scripts/relatorio-robos.js [saida.html]   (sem argumento, mostra o texto no terminal) */
const fs = require("fs");
const path = require("path");

const RAIZ = path.join(__dirname, "..");
const ler = arq => { try{ return JSON.parse(fs.readFileSync(path.join(RAIZ, arq), "utf8")); }catch(_){ return null; } };
const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = n => (n || 0).toLocaleString("pt-BR");
const dataBR = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "?";
const MANUAL = /^Cadastro/i;   // cadastro à mão na planilha: não é robô

/* por fonte: no portal agora, entraram e saíram entre os dois últimos retratos */
function porFonte(hist, campo){
  if(!hist || !hist.semanas || !hist.semanas.length) return null;
  const u = hist.semanas.length - 1, itens = hist[campo] || [];
  /* compara com o retrato mais perto de 7 dias antes do último (igual ao resumo semanal): um retrato extra no meio da semana não pode virar "desde ontem" */
  const dia = s => Date.parse(s + "T12:00:00Z");
  let a = -1, melhor = Infinity;
  for(let i = 0; i < u; i++){ const d = Math.abs((dia(hist.semanas[u]) - dia(hist.semanas[i])) / 864e5 - 7); if(d < melhor){ melhor = d; a = i; } }
  const tem = (c, i) => i >= 0 && (c.p || []).includes(i);
  const fontes = {};
  const f = c => (fontes[c.fonte || "Sem fonte"] = fontes[c.fonte || "Sem fonte"] || { agora: 0, novos: 0, sairam: 0 });
  itens.forEach(c => {
    if(tem(c, u)){ f(c).agora++; if(a >= 0 && Math.min(...c.p) > a) f(c).novos++; }   // mesma regra do resumo semanal: apareceu depois do retrato de comparação
    else if(tem(c, a)) f(c).sairam++;
  });
  return { de: a >= 0 ? hist.semanas[a] : null, ate: hist.semanas[u], fontes, comparavel: a >= 0 };
}

/* Robôs semanais do GitHub: a última execução terminada de cada um (a API é pública; com GITHUB_TOKEN o limite é maior) */
const REPO = "SuperAcao-IP/plataforma";
const ROBOS = [
  ["atualizar-catalogos.yml", "Cursos · catálogos"],
  ["atualizar-historico.yml", "Cursos · histórico"],
  ["buscar-vagas.yml", "Vagas · Gupy, Catho, InfoJobs, vagas.com"],
  ["atualizar-mapa.yml", "Mapa"],
  ["atualizar-uso.yml", "Uso do portal"]
];
async function carregarRobos(){
  const cab = { "User-Agent": "relatorio-robos", "Accept": "application/vnd.github+json" };
  if(process.env.GITHUB_TOKEN) cab.Authorization = "Bearer " + process.env.GITHUB_TOKEN;
  const doGithub = Promise.all(ROBOS.map(async ([arq, nome]) => {
    try{
      const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${arq}/runs?per_page=5&status=completed&exclude_pull_requests=true`, { headers: cab, signal: AbortSignal.timeout(20000) });
      if(!r.ok) throw new Error("HTTP " + r.status);
      const u = ((await r.json()).workflow_runs || [])[0];
      if(!u) return { nome, erro: "nenhuma execução encontrada" };
      return { nome, ok: u.conclusion === "success", conclusao: u.conclusion, quando: Date.parse(u.updated_at || u.created_at) };
    }catch(e){ return { nome, erro: e.message }; }
  }));
  /* Senac: coletado no computador da equipe (não há execução no GitHub); o sinal é o último commit "Senac: coleta ..." em dados/unidades.js */
  const senac = (async () => {
    const nome = "Cursos · Senac";
    try{
      const r = await fetch(`https://api.github.com/repos/${REPO}/commits?path=dados/unidades.js&per_page=40`, { headers: cab, signal: AbortSignal.timeout(20000) });
      if(!r.ok) throw new Error("HTTP " + r.status);
      const c = (await r.json()).find(x => /^Senac: coleta/i.test((x.commit && x.commit.message) || ""));
      return c ? { nome, ok: true, conclusao: "success", quando: Date.parse(c.commit.committer.date) } : { nome, ok: false, conclusao: "sem coleta", quando: 0 };
    }catch(e){ return { nome, erro: e.message }; }
  })();
  return [...await doGithub, await senac];
}

function montar(robos){
  const cursos = porFonte(ler("dados/historico-cursos.json"), "cursos");
  const vagas = porFonte(ler("dados/historico-vagas.json"), "vagas");
  const dirFontes = path.join(RAIZ, "robo-vagas", "dados", "fontes");
  let busca = null;
  try{
    const arq = fs.readdirSync(dirFontes).filter(x => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort().pop();
    if(arq) busca = { dia: arq.slice(0, 10), fontes: JSON.parse(fs.readFileSync(path.join(dirFontes, arq), "utf8")) };
  }catch(_){}

  const lacunas = [];
  const secao = (titulo, tipo, d) => {
    if(!d){ lacunas.push(`Sem histórico de ${tipo}.`); return { html: `<h2>${esc(titulo)}</h2><p>Sem dados.</p>`, txt: `${titulo}: sem dados.\n`, total: null }; }
    const periodo = d.comparavel ? `retrato de ${dataBR(d.de)} para ${dataBR(d.ate)}` : `retrato de ${dataBR(d.ate)} (sem retrato anterior para comparar)`;
    const linhas = Object.entries(d.fontes).sort((x, y) => y[1].novos - x[1].novos || y[1].agora - x[1].agora);
    const tot = linhas.reduce((s, [, v]) => ({ agora: s.agora + v.agora, novos: s.novos + v.novos, sairam: s.sairam + v.sairam }), { agora: 0, novos: 0, sairam: 0 });
    const rot = nome => nome + (MANUAL.test(nome) ? " (cadastro manual, não é robô)" : "");
    const html = `<h2>${esc(titulo)} <small>· ${esc(periodo)}</small></h2><table>` +
      `<tr><th>Fonte</th><th>Novos</th><th>Saíram</th><th>No portal agora</th></tr>` +
      linhas.map(([n, v]) => `<tr><td>${esc(rot(n))}</td><td><b>${d.comparavel ? fmt(v.novos) : "–"}</b></td><td>${d.comparavel ? fmt(v.sairam) : "–"}</td><td>${fmt(v.agora)}</td></tr>`).join("") +
      `<tr class="tot"><td>Total</td><td>${d.comparavel ? fmt(tot.novos) : "–"}</td><td>${d.comparavel ? fmt(tot.sairam) : "–"}</td><td>${fmt(tot.agora)}</td></tr></table>`;
    const txt = `${titulo} (${periodo})\n` + linhas.map(([n, v]) => `  ${rot(n)}: ${d.comparavel ? v.novos : "–"} novos, ${d.comparavel ? v.sairam : "–"} saíram, ${v.agora} no portal`).join("\n") + `\n  Total: ${tot.novos} novos, ${tot.sairam} saíram, ${tot.agora} no portal\n`;
    return { html, txt, total: tot };
  };
  const c = secao("Cursos", "cursos", cursos), v = secao("Vagas", "vagas", vagas);

  /* de onde vêm os cursos: quem tem robô mostra lidos e aprovados pelo filtro; quem é consulta ao vivo ou manual diz isso */
  const st = ler("dados/status-catalogos.json");
  const porNome = {}; ((st && st.fontes) || []).forEach(f => { porNome[f.chave] = f; });
  const ROB = [["aprendaMais", "Aprenda Mais · MEC", "site do portal do MEC (turma vigente)"], ["ifmg", "+IFMG", "site mais.ifmg.edu.br"],
    ["mundi", "Mundi · IFSul", "página mundi.ifsul.edu.br"], ["bradesco", "Fundação Bradesco", "site ev.org.br"], ["evg", "Escola Virtual de Governo", "exportação oficial (CSV) do catálogo da EVG"]];
  const linhasOrigem = ROB.map(([k, nome, como]) => {
    const f = porNome[k];
    if(!f) return { nome, rotulo: "robô · " + como, sit: "sem registro da última execução", lidos: "–", aprov: "–", novosL: "–", novosA: "–" };
    if(f.status !== "ok") return { nome, rotulo: "robô · " + como, sit: f.status === "falhou" ? "FALHOU: " + (f.motivo || "") : "não coletada (vale a versão anterior)", lidos: "–", aprov: fmt(f.visiveis), novosL: "–", novosA: "–", ruim: true };
    return { nome, rotulo: "robô · " + como, sit: "ok", lidos: fmt(f.lidos), aprov: fmt(f.visiveis), novosL: fmt(f.novosLidos), novosA: fmt(f.novosAprovados) };
  });
  /* Trampolim: sem robô próprio (a API é consultada ao vivo); quem lê a API toda semana é o histórico, que grava dados/status-trampolim.json (em títulos de curso) */
  const stT = ler("dados/status-trampolim.json");
  linhasOrigem.push(!stT
    ? { nome: "Trampolim SP", rotulo: "API ao vivo, lida toda semana pelo histórico", sit: "sem registro ainda (entra no próximo histórico)", lidos: "–", aprov: "–", novosL: "–", novosA: "–", ruim: true }
    : { nome: "Trampolim SP", rotulo: "API ao vivo, lida toda semana pelo histórico", sit: stT.situacao === "ok" ? "ok" : `parcial (${stT.falhas} consulta(s) falharam)`, lidos: fmt(stT.lidos), aprov: fmt(stT.aprovados),
        novosL: stT.novosLidos == null ? "–" : fmt(stT.novosLidos), novosA: stT.novosAprovados == null ? "–" : fmt(stT.novosAprovados), ruim: stT.situacao !== "ok" });
  /* Sebrae, Senai, Senac e Cadastro: "lidos" vem do registro da última coleta (quando existe); "aprovados" e "novos aprovados" vêm do retrato do portal
     (histórico) e do que está no mapa; onde a fonte não registra, aparece "–" e a Situação diz o motivo. */
  const fh = n => (cursos && cursos.fontes && cursos.fontes[n]) || null;
  const novosDe = n => { const f = fh(n); return f && cursos.comparavel ? fmt(f.novos) : "–"; };
  const sm = ler("dados/status-mapa.json") || {};
  const linhaMapa = (nome, chave, como) => {
    const m = sm[chave] || {}, f = fh(nome);
    const oferta = m.ofertas != null ? `${fmt(m.ofertas)} ofertas em ${fmt(m.unidades)} unidades` : "";
    const quando = m.coletadoEm ? `coleta de ${dataBR(m.coletadoEm)}` : "coleta ainda sem registro de lidos";
    return { nome, rotulo: como, lidos: m.lidos != null ? fmt(m.lidos) : "–", aprov: m.aceitos != null ? fmt(m.aceitos) : (m.ofertas != null ? fmt(m.ofertas) : "–"),
      novosL: "–", novosA: novosDe(nome), sit: `ok · ${quando}${oferta ? " · " + oferta : ""}`, ruim: !(m.ofertas > 0) };
  };
  linhasOrigem.push(
    { nome: "Sebrae SP", rotulo: "loja do Sebrae, consultada ao vivo (só gratuitos); lida toda semana pelo histórico", lidos: stT && stT.sebrae ? fmt(stT.sebrae.lidos) : "–",
      aprov: fh("Sebrae SP") ? fmt(fh("Sebrae SP").agora) : "–", novosL: "–", novosA: novosDe("Sebrae SP"), sit: fh("Sebrae SP") ? "ok" : "sem registro", ruim: !fh("Sebrae SP") },
    linhaMapa("Senai", "senai", "robô do mapa no GitHub (domingo)"),
    linhaMapa("Senac", "senac", "coleta no computador da equipe (domingo, 8h; o site bloqueia o GitHub)"),
    { nome: "Cadastro do programa", rotulo: "planilha preenchida à mão pela equipe (não é robô)", lidos: "–", aprov: fh("Cadastro do programa") ? fmt(fh("Cadastro do programa").agora) : "–",
      novosL: "–", novosA: novosDe("Cadastro do programa"), sit: "manual: a equipe decide o que entra", ruim: false });

  /* cursos presenciais do Senai e do Senac: vêm de dados/unidades.js (mapa), não dos catálogos online */
  let unid = [];
  try{ unid = new Function(fs.readFileSync(path.join(RAIZ, "dados", "unidades.js"), "utf8") + "\nreturn UNIDADES;")(); }catch(_){}
  const resumoUnid = inst => { const u = unid.filter(x => x.inst === inst); return { unidades: u.length, cursos: u.reduce((s, x) => s + (x.cursos || []).length, 0) }; };
  const senai = resumoUnid("Senai"), senac = resumoUnid("Senac");
  const OUTRAS = [];   // todas as fontes de curso agora são linhas da tabela acima
  if(unid.length && !senac.cursos) lacunas.push("Senac: nenhum curso do Senac está no portal (só as unidades). A coleta de cursos com bolsa do Senac roda no computador da equipe e precisa publicar neste repositório.");
  const dataSt = st ? dataBR(st.atualizado) : "?";
  const htmlOrigem = `<h2>De onde vêm os cursos <small>· última execução dos robôs de catálogo em ${esc(dataSt)}</small></h2>` +
    `<p style="color:#5C5B5F"><b>Lidos</b> e <b>Aprovados</b> são o total de agora: o que a fonte tem e o que passou no filtro de público e aparece no portal. <b>Novos lidos</b> e <b>Novos aprovados</b> são só o que chegou nos <b>últimos 7 dias</b>. Por exemplo, 80 aprovados e 0 novos aprovados quer dizer que os 80 já estavam no portal e nada novo chegou na semana. Cursos cadastrados à mão pela equipe não entram na conta de novos. No Trampolim a contagem é de títulos de curso (o mesmo curso em várias cidades conta uma vez) e o número oscila muito de um dia para o outro (a API devolve de 10 a 50 cursos conforme o dia), então "novos" ali é só um indício. Senac e Senai: lidos e aprovados são os cursos vistos nos sites e os aceitos pelas regras de público; o Sebrae só devolve gratuitos; no Cadastro a equipe decide o que entra, então não há "lidos".</p>` +
    `<table><tr><th>Fonte</th><th>Como chega</th><th>Lidos</th><th>Aprovados</th><th>Novos lidos</th><th>Novos aprovados</th><th>Situação</th></tr>` +
    linhasOrigem.map(l => `<tr><td>${esc(l.nome)}</td><td>${esc(l.rotulo)}</td><td>${l.lidos}</td><td><b>${l.aprov}</b></td><td>${l.novosL}</td><td>${l.novosA}</td><td${l.ruim ? ' class="lac"' : ""}>${esc(l.sit)}</td></tr>`).join("") +
    OUTRAS.map(([n, como]) => `<tr><td>${esc(n)}</td><td colspan="6">${esc(como)}</td></tr>`).join("") + "</table>";
  const txtOrigem = `De onde vêm os cursos (última execução dos robôs de catálogo em ${dataSt})\n` +
    linhasOrigem.map(l => `  ${l.nome} [${l.rotulo}]: ${l.lidos} lidos, ${l.aprov} aprovados, ${l.novosL} novos lidos, ${l.novosA} novos aprovados, ${l.sit}`).join("\n") + "\n" +
    OUTRAS.map(([n, como]) => `  ${n}: ${como}`).join("\n") + "\n";
  if(!st) lacunas.push("Sem registro da última execução do robô de catálogos (dados/status-catalogos.json).");
  else linhasOrigem.filter(l => l.ruim).forEach(l => lacunas.push(`${l.nome}: ${l.sit}`));
  if(!(stT && stT.sebrae)) lacunas.push("Sebrae SP: ainda sem registro de quantos cursos foram lidos (aparece depois do próximo histórico).");
  if(!(sm.senac && sm.senac.coletadoEm) || !(sm.senai && sm.senai.coletadoEm)) lacunas.push("Senai e Senac: \"lidos\" e \"aprovados\" aparecem depois da próxima coleta de cada um (domingo); até lá a tabela mostra só o que está no mapa.");

  /* robôs: rodou? deu certo? Verde = rodou e está em dia; laranja = falhou, atrasado ou sem resultado. */
  const quandoBR = ms => { const d = new Date(ms - 3 * 3600 * 1000).toISOString(); return `${d.slice(8, 10)}/${d.slice(5, 7)} às ${d.slice(11, 13)}h${d.slice(14, 16)}`; };
  const doComputador = vagas ? Object.entries(vagas.fontes).filter(([n]) => /linkedin|indeed/i.test(n)).reduce((n, [, v]) => n + v.agora, 0) : 0;
  const execs = (robos || []).map(r => {
    if(r.erro) return { nome: r.nome, ok: false, estado: "não consegui conferir", det: r.erro };
    if(r.conclusao === "sem coleta") return { nome: r.nome, ok: false, estado: "sem coleta", det: "nenhuma coleta do Senac publicada neste repositório (a tarefa roda no computador da equipe, domingo às 8h)" };
    if(!r.ok) return { nome: r.nome, ok: false, estado: "falhou", det: `última execução: ${quandoBR(r.quando)} (${r.conclusao})` };
    if((Date.now() - r.quando) / 864e5 > 8) return { nome: r.nome, ok: false, estado: "atrasado", det: `última execução com sucesso: ${quandoBR(r.quando)}` };
    return { nome: r.nome, ok: true, estado: "rodou", det: quandoBR(r.quando) };
  });
  execs.push({ nome: "Vagas · LinkedIn e Indeed (computador da equipe)", ok: doComputador > 0, estado: doComputador > 0 ? "rodou" : "sem resultado",
    det: doComputador > 0 ? `${fmt(doComputador)} vagas no portal` : "nenhuma vaga dessas fontes no portal: confira se a tarefa do computador rodou (segunda, 9h30)" });
  const nAtencao = execs.filter(e => !e.ok).length;
  const htmlExecs = `<h2>Robôs da semana <small>· rodou? deu certo?</small></h2><table><tr><th>Robô</th><th>Situação</th><th>Detalhe</th></tr>` +
    execs.map(e => `<tr><td>${esc(e.nome)}</td><td${e.ok ? ' style="color:#1B7F3B"' : ' class="lac"'}><b>${e.ok ? "✔" : "⚠"} ${esc(e.estado)}</b></td><td>${esc(e.det)}</td></tr>`).join("") + "</table>" +
    `<p style="color:${nAtencao ? "#B06F0B" : "#1B7F3B"}"><b>${nAtencao ? nAtencao + " item(ns) pedem atenção." : "Todos os robôs rodaram."}</b></p>`;
  const txtExecs = "Robôs da semana\n" + execs.map(e => `  ${e.ok ? "OK " : "ATENÇÃO"} ${e.nome}: ${e.estado} (${e.det})`).join("\n") + "\n";

  /* o que o robô de vagas do GitHub leu em cada fonte na última busca (nível "por robô"; separado do quadro acima) */
  const ativasNaBase = (ler("dados/vagas-robo.json") || {}).no_robo || 0;
  let maxPorMunicipio = 0;
  try{ maxPorMunicipio = +(fs.readFileSync(path.join(RAIZ, "robo-vagas", "config.toml"), "utf8").match(/^max_por_municipio\s*=\s*(\d+)/m) || [])[1] || 0; }catch(_){}
  let htmlBusca = "", txtBusca = "";
  if(busca){
    const linhas = Object.entries(busca.fontes);
    /* a semana pode ter mais de uma busca (a rotina semanal e, às vezes, uma busca extra à mão ou pelo vigia): soma as aprovadas de todas as buscas
       dentro do MESMO período em que se contam as que entraram no portal, para as duas colunas serem comparáveis */
    const janela = vagas && vagas.comparavel ? [vagas.de, vagas.ate] : [busca.dia, busca.dia];
    const buscasSemana = [];
    try{
      fs.readdirSync(dirFontes).filter(x => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort().forEach(x => {
        const d = x.slice(0, 10); if(d > janela[0] && d <= janela[1]) buscasSemana.push({ dia: d, fontes: JSON.parse(fs.readFileSync(path.join(dirFontes, x), "utf8")) });
      });
    }catch(_){}
    if(!buscasSemana.length) buscasSemana.push(busca);
    const aprovSemana = n => buscasSemana.reduce((t, b) => t + ((b.fontes[n] || {}).aprovadas || 0), 0);
    const periodo = vagas && vagas.comparavel ? dataBR(vagas.de).slice(0, 5) + " a " + dataBR(vagas.ate).slice(0, 5) : "semana";
    const diasBuscas = buscasSemana.map(b => dataBR(b.dia).slice(0, 5)).join(" e ");
    const entrou = n => vagas && vagas.fontes["Robô · " + n] ? (vagas.comparavel ? fmt(vagas.fontes["Robô · " + n].novos) : "–") : "–";
    htmlBusca = `<h2>Robô de vagas (GitHub) <small>· busca de ${dataBR(busca.dia)}; semana de ${esc(periodo)}</small></h2><table><tr><th>Fonte</th><th>Situação</th><th>Lidas na última busca</th><th>Aprovadas na última busca</th><th>Aprovadas na semana (${buscasSemana.length} busca${buscasSemana.length > 1 ? "s: " + esc(diasBuscas) : ""})</th><th>Entraram no portal na semana</th></tr>` +
      linhas.map(([n, s]) => `<tr><td>${esc(n)}</td><td>${s.status === "OK" ? "ok" : "<b>" + esc(s.status || "sem resposta") + "</b> " + esc(s.motivo || "")}</td><td>${fmt(s.vagas)}</td><td>${fmt(s.aprovadas)}</td><td><b>${fmt(aprovSemana(n))}</b></td><td><b>${entrou(n)}</b></td></tr>`).join("") + "</table>" +
      `<p style="color:#5C5B5F">"Aprovadas" são as vagas novas que passaram no filtro e foram para a base do robô (${fmt(ativasNaBase)} vagas no total). ${maxPorMunicipio > 0 ? `O portal mostra só as <b>${maxPorMunicipio} melhores de cada município</b>, por isso entram menos do que foram aprovadas.` : "O portal mostra todas as aprovadas que ainda estão abertas (a conferência semanal tira as que fecharam)."} As duas últimas colunas cobrem o mesmo período (${esc(periodo)}), incluindo todas as buscas dele.</p>`;
    txtBusca = `Robô de vagas (GitHub), busca de ${dataBR(busca.dia)}; semana de ${periodo} (${buscasSemana.length} busca(s): ${diasBuscas})\n` + linhas.map(([n, s]) => `  ${n}: ${s.status}, ${s.vagas} lidas e ${s.aprovadas} aprovadas na última busca; ${aprovSemana(n)} aprovadas na semana; ${entrou(n)} entraram no portal na semana`).join("\n") + "\n";
  }else lacunas.push("Sem registro da última busca do robô de vagas (robo-vagas/dados/fontes).");

  /* lacunas conhecidas: fontes que deveriam existir e não aparecem nos dados */
  const nomesVagas = Object.keys(vagas ? vagas.fontes : {});
  ["LinkedIn", "Indeed"].forEach(n => { if(!nomesVagas.some(x => x.toLowerCase().includes(n.toLowerCase()))) lacunas.push(`Nenhuma vaga de ${n} no portal: o robô do computador não deixou resultado (confira se a tarefa rodou).`); });
  if(busca) Object.entries(busca.fontes).forEach(([n, s]) => { if(s.status !== "OK") lacunas.push(`${n}: ${s.status} ${s.motivo || ""}`.trim()); });
  if(!(vagas && vagas.comparavel)) lacunas.push("Vagas: só há um retrato, não dá para contar o que entrou na semana.");

  const hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const titulo = `Robôs SuperAção SP · entregas da semana · ${dataBR(hoje)}`;
  const resumo = (t, nome, novos) => t.total ? `${fmt(t.total.novos)} ${nome} ${novos}` : `${nome}: sem dados`;
  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title>
<style>body{font:15px Arial,sans-serif;color:#002D4D}table{border-collapse:collapse;margin:6px 0 14px}th,td{padding:5px 14px 5px 0;text-align:left;border-bottom:1px solid #E3E6EA}th{color:#5C5B5F;font-weight:600}h2{margin:18px 0 4px;font-size:18px;color:#003A79}small{font-weight:400;color:#5C5B5F;font-size:13px}.tot td{font-weight:700;border-top:2px solid #0C63AA}.lac{color:#B06F0B}</style></head>
<body><h1 style="font-size:22px;color:#002D4D">${esc(titulo)}</h1>
<p style="color:#5C5B5F">"Novos" = itens que apareceram pela primeira vez no último retrato. Os números vêm por fonte, que é como os dados são registrados.</p>
${htmlExecs}${htmlOrigem}${c.html}${v.html}${htmlBusca}
<h2>Lacunas nos dados</h2>${lacunas.length ? `<ul class="lac">${lacunas.map(l => `<li>${esc(l)}</li>`).join("")}</ul>` : "<p>Nenhuma lacuna encontrada.</p>"}
</body></html>`;
  const txt = `${titulo}\n\n${txtExecs}\n${txtOrigem}\n${c.txt}\n${v.txt}\n${txtBusca}\nLacunas:\n${lacunas.length ? lacunas.map(l => "  - " + l).join("\n") : "  nenhuma"}\n`;
  return { titulo, html, txt, resumo: `${resumo(c, "cursos", "novos")}, ${resumo(v, "vagas", "novas")}` };
}

(async () => {
  const r = montar(await carregarRobos());
  const saida = process.argv[2];
  if(saida){ fs.writeFileSync(saida, r.html, "utf8"); console.log(r.titulo + " · " + r.resumo + " → " + saida); }
  else console.log(r.txt);
})().catch(e => { console.error("ERRO:", e.message); process.exit(1); });
