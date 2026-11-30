/* Coleta dos três catálogos. Cada coletor devolve uma lista de
   {titulo, area, link, carga?, inst?} ou lança erro. Quem decide o que fazer com
   lista vazia ou pequena demais é o script principal. */
const { decodificarHtml, buscar, espera, emLotes } = require("./util");

/* ---------- Aprenda Mais (MEC) ----------
   As categorias de topo do portal guardam a turma em andamento; as turmas antigas
   ficam em "Turmas anteriores". Os cursos aparecem como "Título - Turma 2026B" e
   cada turma tem ids novos, por isso a turma vigente é descoberta a cada execução. */
const AM_BASE = "https://aprendamais.mec.gov.br";
const AM_AREAS = {   // categoria do portal -> área usada no site
  "ambiente e saude": "Saúde e Cuidados",
  "gestao e negocios": "Administração e Gestão",
  "informacao e comunicacao": "Tecnologia da Informação",
  "infraestrutura": "Construção e Manutenção",
  "producao alimenticia": "Alimentação",
  "recursos naturais": "Meio Ambiente e Agro",
  "turismo, hospitalidade e lazer": "Turismo e Hotelaria",
  // nomes das categorias do +IFMG
  "desenvolvimento de sistemas e ti": "Tecnologia da Informação",
  "saude": "Saúde e Cuidados",
  "meio ambiente": "Meio Ambiente e Agro"
  // demais categorias (exatas, humanas, educação, idiomas, cultura, segurança...) = "Outros"
};
const semAcento = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/* O resumo do curso (info.php) é uma sequência "Rótulo: valor". Corta o valor de cada rótulo no
   começo do próximo (o espaço antes dos dois pontos varia: "Módulos : 04"). */
const AM_ROTULOS = ["Conclusão do curso", "Carga horária", "Prazo mínimo para obtenção do certificado", "Público-alvo", "Requisitos", "Módulos", "Metodologia", "Instituição", "Nível", "Idioma", "Informações"];
function lerResumoAM(texto){
  const i = texto.indexOf("Conclusão do curso");
  const t = i >= 0 ? texto.slice(i) : texto;
  const achados = [];
  for(const r of AM_ROTULOS){
    const m = t.match(new RegExp(r + "\\s*:"));
    if(m) achados.push({ r, ini: m.index, fimRotulo: m.index + m[0].length });
  }
  achados.sort((a, b) => a.ini - b.ini);
  const saida = {};
  achados.forEach((a, k) => {
    const fim = k + 1 < achados.length ? achados[k + 1].ini : Math.min(t.length, a.fimRotulo + 400);
    saida[a.r] = t.slice(a.fimRotulo, fim).trim().slice(0, 400);
  });
  return saida;
}

async function coletarAprendaMais({ minimoEsperado = 0 } = {}){
  const indice = await buscar(AM_BASE + "/course/index.php");
  if(indice.status !== 200) throw new Error("índice do Aprenda Mais respondeu HTTP " + indice.status);

  const nomes = {};
  for(const m of indice.texto.matchAll(/course\/index\.php\?categoryid=(\d+)">([^<]+)/g)){
    if(!nomes[m[1]]) nomes[m[1]] = decodificarHtml(m[2]);
  }
  const topo = [...new Set([...indice.texto.matchAll(/data-categoryid="(\d+)" data-depth="1"/g)].map(m => m[1]))]
    .filter(id => nomes[id] && !/^turmas anteriores/i.test(semAcento(nomes[id])));
  if(!topo.length) throw new Error("nenhuma categoria de topo encontrada no Aprenda Mais");

  const brutos = [];
  const paginas = await emLotes(topo, 3, async id => {
    const r = await buscar(AM_BASE + "/course/index.php?categoryid=" + id + "&perpage=500");
    if(r.status !== 200) throw new Error("categoria " + id + " respondeu HTTP " + r.status);
    return { id, texto: r.texto };
  });
  for(const { id, texto } of paginas){
    const area = AM_AREAS[semAcento(nomes[id])] || "Outros";
    for(const m of texto.matchAll(/coursename"><a class="aalink" href="[^"]*?course\/view\.php\?id=(\d+)">([^<]+)<\/a>/g)){
      const completo = decodificarHtml(m[2]);
      const t = completo.match(/^(.*?)\s+-\s+Turma\s+(\d{4})([AB])\s*$/i);
      brutos.push({
        titulo: t ? t[1].trim() : completo,
        turma: t ? t[2] + t[3].toUpperCase() : null,
        area,
        link: AM_BASE + "/course/view.php?id=" + m[1]
      });
    }
  }

  /* turma vigente = a mais recente que tenha tamanho de catálogo de verdade.
     Uma turma recém-aberta, ainda com poucos cursos, não derruba o catálogo. */
  const contagem = {};
  brutos.forEach(c => { if(c.turma) contagem[c.turma] = (contagem[c.turma] || 0) + 1; });
  const turmas = Object.keys(contagem).sort().reverse();
  if(!turmas.length) throw new Error("nenhuma turma identificada nos títulos do Aprenda Mais");
  const vigente = turmas.find(t => contagem[t] >= minimoEsperado * 0.8) || turmas[0];

  const vistos = new Set(), cursos = [];
  for(const c of brutos){
    if(c.turma !== vigente || vistos.has(c.link)) continue;
    vistos.add(c.link);
    cursos.push({ titulo: c.titulo, carga: "", area: c.area, link: c.link });
  }

  /* Carga horária REAL de cada curso: course/info.php (abre sem login). A listagem só traz o
     resumo inline para os primeiros cursos de cada categoria; os demais vêm "colapsados". */
  await emLotes(cursos, 4, async c => {
    try{
      const id = (c.link.match(/id=(\d+)/) || [])[1];
      const r = await buscar(AM_BASE + "/course/info.php?id=" + id, { tentativas: 3 });
      if(r.status === 200){
        const t = decodificarHtml(r.texto.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]*>/g, " "));
        const m = t.match(/Carga hor[aá]ria:\s*(\d+(?:[.,]\d+)?)/i);
        if(m) c.carga = m[1].replace(",", ".") + "h";
        const resumo = lerResumoAM(t);
        c.publico = resumo["Público-alvo"] || ""; c.requisitos = resumo["Requisitos"] || "";
      }
    }catch(_){ /* fica sem carga; a conferência abaixo decide se isso é grave */ }
    await espera(50);
  });
  const semCarga = cursos.filter(c => !c.carga).length;
  if(semCarga > cursos.length * 0.1)
    throw new Error("não foi possível ler a carga horária de " + semCarga + " dos " + cursos.length + " cursos (course/info.php)");

  return { cursos, detalhe: "turma " + vigente + (turmas[0] !== vigente ? " (a " + turmas[0] + " ainda está incompleta)" : "") };
}

/* ---------- Escola Virtual de Governo ---------- */
/* Desde out/2026 o site da EVG é um aplicativo (a página chega vazia, sem cursos). O próprio site oferece
   a exportação do catálogo em CSV (escolavirtual.gov.br/catalogo/exportar/csv leva a este endereço):
   campos separados por "|", com ID, nome, conteudista, carga horária e tipo de oferta.
   "Curso Exclusivo" (restrito a um órgão) não entra. A página do curso é /cursos/<id>. */
const EVG_BASE = "https://www.escolavirtual.gov.br";
const EVG_CSV = "https://api-evg.enap.gov.br/v1/cursos/exportar/csv";
function lerCsvSeparador(texto, sep){
  const linhas = [];
  let campo = "", linha = [], aspas = false;
  for(let i = 0; i < texto.length; i++){
    const ch = texto[i];
    if(aspas){
      if(ch === '"' && texto[i + 1] === '"'){ campo += '"'; i++; }
      else if(ch === '"') aspas = false;
      else campo += ch;
    }else if(ch === '"' && campo === "") aspas = true;
    else if(ch === sep){ linha.push(campo); campo = ""; }
    else if(ch === "\n" || ch === "\r"){
      if(ch === "\r" && texto[i + 1] === "\n") i++;
      linha.push(campo); campo = "";
      if(linha.some(c => c !== "")) linhas.push(linha);
      linha = [];
    }else campo += ch;
  }
  linha.push(campo);
  if(linha.some(c => c !== "")) linhas.push(linha);
  return linhas;
}
function lerCatalogoEVG(texto){
  const linhas = lerCsvSeparador(String(texto).replace(/^﻿/, ""), "|");
  const cab = (linhas[0] || []).map(c => semAcento(c).trim());
  const col = nome => cab.findIndex(c => c.startsWith(nome));
  const iId = col("id do curso"), iNome = col("nome do curso"), iCont = col("conteudista"), iCarga = col("carga horaria"), iTipo = col("tipo de oferta");
  if([iId, iNome, iCarga].some(i => i < 0)) throw new Error("o CSV da EVG mudou de colunas (cabeçalho: " + (linhas[0] || []).join(" | ").slice(0, 200) + ")");
  const cursos = [], vistos = new Set();
  for(const l of linhas.slice(1)){
    const id = (l[iId] || "").trim(), titulo = (l[iNome] || "").replace(/\s+/g, " ").trim();
    if(!/^\d+$/.test(id) || !titulo || vistos.has(id)) continue;
    if(iTipo >= 0 && /exclusiv/i.test(l[iTipo] || "")) continue;
    vistos.add(id);
    const carga = (l[iCarga] || "").trim();
    cursos.push({ titulo, inst: iCont >= 0 ? (l[iCont] || "").trim() : "", carga: carga ? cargaH(carga) : "", area: "Outros", link: EVG_BASE + "/cursos/" + id });
  }
  return cursos;
}
async function coletarEVG(){
  const r = await buscar(EVG_CSV, { timeoutMs: 120000 });
  if(r.status !== 200) throw new Error("a exportação do catálogo da EVG respondeu HTTP " + r.status);
  const cursos = lerCatalogoEVG(r.texto);
  return { cursos, detalhe: cursos.length + " cursos abertos no catálogo oficial (CSV)" };
}

/* ---------- Escola Virtual · Fundação Bradesco ---------- */
const EV_BASE = "https://www.ev.org.br";
async function coletarBradesco(){
  const cursos = [], vistos = new Set();
  for(let p = 1; p <= 60; p++){
    const r = await buscar(EV_BASE + "/cursos?pagina=" + p);
    if(r.status !== 200) throw new Error("Bradesco página " + p + " respondeu HTTP " + r.status);
    const blocos = r.texto.split('<article class="m-card').slice(1);
    let novos = 0;
    for(const b of blocos){
      const link = b.match(/class="m-card_link" href="(\/cursos\/[^"?#]+)"/);
      const titulo = b.match(/<h3 class="m-card_title"[^>]*>([\s\S]*?)<\/h3>/);
      if(!link || !titulo) continue;
      const url = EV_BASE + decodificarHtml(link[1]);
      if(vistos.has(url)) continue;
      vistos.add(url); novos++;
      const carga = b.match(/Dura[çc][ãa]o\s*<strong>\s*([^<]*?)\s*<\/strong>/);
      cursos.push({ titulo: decodificarHtml(titulo[1].replace(/<[^>]*>/g, "")), carga: carga ? decodificarHtml(carga[1]) : "", area: "Outros", link: url });
    }
    if(!novos) break;
    await espera(150);
  }
  return { cursos, detalhe: cursos.length + " cursos no catálogo público" };
}

/* ---------- Institutos Federais com plataforma própria ----------
   Só metadados públicos (título, carga horária, link), sem login: o conteúdo dos cursos
   fica na plataforma de origem, o portal apenas aponta para ela. */
const cargaH = texto => { const m = String(texto || "").match(/\d+(?:[.,]\d+)?/); return m ? m[0].replace(",", ".") + "h" : ""; };

/* +IFMG: Moodle (tema Moove desde out/2026) com busca que devolve todos os cursos numa página.
   Cada curso é um cartão `data-region="course-content" data-course-id="N"`, com a categoria em
   `course-category`, o título no link `coursename` e campos como "Curso gratuito: Sim".
   Carga, "gratuito" e "certificado" ficam em course/info.php. Curso que diz explicitamente
   "Gratuito: não" ou "Certificado: não" não entra. */
const IFMG_BASE = "https://mais.ifmg.edu.br/maisifmg";
function lerCartoesIFMG(html){
  const saida = [];
  for(const b of html.split(/<div class="card dashboard-card[^"]*"[^>]*data-region="course-content"/).slice(1)){
    const id = (b.match(/^[^>]*data-course-id="(\d+)"/) || [])[1];
    const titulo = b.match(/<a [^>]*class="aalink coursename[^"]*"[^>]*>([\s\S]*?)<\/a>/);
    if(!id || !titulo) continue;
    const cat = (b.match(/<div class="course-category">([\s\S]*?)<\/div>/) || [])[1];
    const gratuito = (b.match(/customfield_eh_gratuito[\s\S]*?customfieldvalue">([^<]*)/) || [])[1];
    saida.push({ id, titulo: decodificarHtml(titulo[1].replace(/<[^>]*>/g, "")), categoria: cat ? decodificarHtml(cat.replace(/<[^>]*>/g, "")) : "",
                 pago: /^\s*n[aã]o\s*$/i.test(gratuito || "") });
  }
  return saida;
}
async function coletarIFMG(){
  const porId = new Map();
  for(const termo of ["a", "e", "o"]){   // a busca casa com título/resumo: a união de três termos evita perder curso
    const r = await buscar(IFMG_BASE + "/course/search.php?search=" + termo + "&perpage=500");
    if(r.status !== 200) throw new Error("busca do +IFMG respondeu HTTP " + r.status);
    for(const c of lerCartoesIFMG(r.texto)) if(!c.pago && !porId.has(c.id)) porId.set(c.id, c);
    await espera(200);
  }
  if(!porId.size) throw new Error("a busca do +IFMG não trouxe nenhum cartão de curso (o site mudou o formato?)");
  const brutos = [...porId.values()];
  const cursos = [];
  await emLotes(brutos, 4, async c => {
    let t = "";
    try{ t = decodificarHtml((await buscar(IFMG_BASE + "/course/info.php?id=" + c.id, { tentativas: 2 })).texto.replace(/<[^>]*>/g, " ")); }catch(_){ /* sem info */ }
    await espera(60);
    const campo = nome => (t.match(new RegExp(nome + "\\s*:\\s*(\\S+)", "i")) || [])[1] || "";
    if(/^n[aã]o$/i.test(campo("Gratuito")) || /^n[aã]o$/i.test(campo("Certificado"))) return;
    cursos.push({ id: +c.id, titulo: c.titulo, carga: cargaH((t.match(/Dura[çc][ãa]o\s*:\s*([^\n]*?)(?=\s+[ÁA]rea|$)/) || [])[1]),
                  area: AM_AREAS[semAcento(c.categoria)] || "Outros", link: IFMG_BASE + "/course/view.php?id=" + c.id });
  });
  cursos.sort((a, b) => a.id - b.id).forEach(c => delete c.id);
  return { cursos, detalhe: cursos.length + " cursos" };
}

/* Mundi (IFSul): uma única página HTML estática lista todos os cursos, com a duração. */
const MUNDI_BASE = "https://mundi.ifsul.edu.br/portal/";
async function coletarMundi(){
  const r = await buscar(MUNDI_BASE);
  if(r.status !== 200) throw new Error("Mundi respondeu HTTP " + r.status);
  const cursos = [], vistos = new Set();
  for(const b of r.texto.split(/<li class="item thumb/).slice(1)){
    const a = b.match(/<h4 class="post-title"><a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if(!a) continue;
    const link = new URL(a[1], MUNDI_BASE).href;
    if(vistos.has(link)) continue;
    vistos.add(link);
    const dur = (b.match(/mundi-unit"[^>]*>\s*(\d+\s*h[^<]*)</) || [])[1];
    const agro = /ciencias_agrarias/.test((b.match(/^([^"]*)"/) || [])[1] || "");
    cursos.push({ titulo: decodificarHtml(a[2].replace(/<[^>]*>/g, "")), carga: cargaH(dur), area: agro ? "Meio Ambiente e Agro" : "Outros", link });
  }
  return { cursos, detalhe: cursos.length + " cursos" };
}

/* ---------- Kultivi (kultivi.com) ----------
   Plataforma de cursos livres. O mapa do site (public.kultivi.com/sitemap.xml, indicado no robots.txt dele) lista cada curso em /curso/<slug>.
   Cada página traz, no HTML do servidor: o nome (dados estruturados), as horas ("01h:55m horas de conteúdo"), a categoria (trilha de
   navegação) e o texto sobre certificado gratuito. Regras do programa (decisão da equipe, 30/11/2026):
     - o curso E o certificado precisam ser gratuitos, e o texto tem de estar na página (não se presume);
     - carga entre 15 h e 60 h; nível básico (fora "intermediário" e "avançado");
     - fora as categorias Concursos, Enem e OAB (preparatórios que não servem ao público do programa).
   Poucas requisições (3 em paralelo, com pausa): o robots.txt do Kultivi permite /curso/ e o mapa. */
const KULTIVI_SITEMAP = "https://public.kultivi.com/sitemap.xml";
const KULTIVI_CARGA_MIN = 15, KULTIVI_CARGA_MAX = 60;
const KULTIVI_FORA_CATEGORIA = /concurso|enem|oab/i;
const KULTIVI_FORA_NIVEL = /avan[çc]ad|intermedi[áa]ri/i;
async function coletarKultivi(){
  const sm = await buscar(KULTIVI_SITEMAP);
  if(sm.status !== 200) throw new Error("Kultivi (mapa do site) respondeu HTTP " + sm.status);
  const urls = [...new Set([...sm.texto.matchAll(/<loc>(https:\/\/kultivi\.com\/curso\/[^<\s]+)<\/loc>/g)].map(m => decodificarHtml(m[1])))];
  if(!urls.length) throw new Error("o mapa do site do Kultivi não trouxe nenhum curso");
  const c = { lidos: 0, erro: 0, foraDaCarga: 0, foraDaCategoria: 0, foraDoNivel: 0, semCertificadoGratis: 0 };
  const cursos = [];
  await emLotes(urls, 3, async url => {
    await espera(150);
    let r;
    try{ r = await buscar(url, { tentativas: 2 }); }catch(_){ c.erro++; return; }
    if(r.status !== 200){ c.erro++; return; }
    c.lidos++;
    let nome = "", cats = [];
    try{
      const ld = (r.texto.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) || [])[1];
      const grafo = (JSON.parse(ld) || {})["@graph"] || [];
      const curso = grafo.find(n => n["@type"] === "Course");
      nome = curso ? decodificarHtml(curso.name) : "";
      const trilha = grafo.find(n => n["@type"] === "BreadcrumbList");
      cats = ((trilha && trilha.itemListElement) || []).map(i => decodificarHtml(i.name || (i.item && i.item.name) || "")).filter(Boolean);
    }catch(_){}
    const hm = r.texto.match(/(\d+)h:(\d+)m\s*horas de conte/i);
    if(!nome || !hm){ c.erro++; return; }
    const horas = Number(hm[1]) + Number(hm[2]) / 60;
    const certGratis = /(emit\w+ gratuitamente|certificado (digital )?gratuito|certificado 100% gratuito)/i.test(r.texto);
    const cursoGratis = /100% gratuito/i.test(r.texto);
    if(!certGratis || !cursoGratis){ c.semCertificadoGratis++; return; }
    if(horas < KULTIVI_CARGA_MIN || horas > KULTIVI_CARGA_MAX){ c.foraDaCarga++; return; }
    if(KULTIVI_FORA_CATEGORIA.test(cats.join(" ")) || KULTIVI_FORA_CATEGORIA.test(nome)){ c.foraDaCategoria++; return; }
    if(KULTIVI_FORA_NIVEL.test(nome)){ c.foraDoNivel++; return; }
    cursos.push({ titulo: nome, carga: Math.round(horas) + "h", area: "Outros", link: url });
  });
  if(c.lidos < urls.length * 0.5) throw new Error(`só ${c.lidos} das ${urls.length} páginas do Kultivi foram lidas (${c.erro} com erro)`);
  cursos.sort((a, b) => a.titulo.localeCompare(b.titulo, "pt-BR"));
  return { cursos, detalhe: `${cursos.length} aceitos de ${c.lidos} cursos lidos (fora: ${c.foraDaCarga} pela carga, ${c.foraDaCategoria} concurso/ENEM/OAB, ${c.foraDoNivel} pelo nível, ${c.semCertificadoGratis} sem certificado gratuito no texto)` };
}

/* ---------- Cate · Trabalho e Empreendedorismo (Prefeitura de São Paulo) ----------
   Cursos e trilhas online do Cate (cate.prefeitura.sp.gov.br). O mapa do site (sitemap_index.xml) lista cada curso em /cursos/<slug> e cada
   trilha em /trilhas/<slug>; a página traz, em HTML do servidor, os rótulos "Carga Horária", "Modelo" e "Certificado" com o valor logo abaixo.
   Regras do programa (decisão da equipe, 30/11/2026): modelo Online; "Certificado: Sim"; carga entre 15 h e 60 h; nível básico (fora
   "intermediário" e "avançado"). Os "cursos externos" do Cate (em outras plataformas) ficam de fora: custo e certificado não foram verificados.
   O cadastro no Cate pede CPF ou RNE e idade mínima de 14 anos. O Cate não publica robots.txt (404); poucas requisições, 3 em paralelo, com pausa. */
const CATE_BASE = "https://cate.prefeitura.sp.gov.br";
const CATE_CARGA_MIN = 15, CATE_CARGA_MAX = 60;
const CATE_FORA_NIVEL = /avan[çc]ad|intermedi[áa]ri/i;
function cateCampo(html, rotulo){
  const i = html.search(rotulo);
  if(i < 0) return "";
  const m = html.slice(i).match(/<\/p>\s*<p[^>]*>([^<]*)<\/p>/);
  return m ? decodificarHtml(m[1]) : "";
}
async function coletarCate(){
  const urls = [];
  for(const mapa of ["trilha-sitemap.xml", "curso-sitemap.xml"]){
    const r = await buscar(CATE_BASE + "/" + mapa);
    if(r.status !== 200) throw new Error("Cate (" + mapa + ") respondeu HTTP " + r.status);
    for(const m of r.texto.matchAll(/<loc>(https:\/\/cate\.prefeitura\.sp\.gov\.br\/(?:cursos|trilhas)\/[^<\s]+)<\/loc>/g)) urls.push(decodificarHtml(m[1]));
  }
  const unicas = [...new Set(urls)];
  if(!unicas.length) throw new Error("o mapa do site do Cate não trouxe nenhum curso");
  const c = { lidos: 0, erro: 0, foraDaCarga: 0, foraDoNivel: 0, foraDoModelo: 0, semCertificado: 0 };
  const cursos = [];
  await emLotes(unicas, 3, async url => {
    await espera(150);
    let r;
    try{ r = await buscar(url, { tentativas: 2 }); }catch(_){ c.erro++; return; }
    if(r.status !== 200){ c.erro++; return; }
    c.lidos++;
    const titulo = decodificarHtml(((r.texto.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || "").replace(/<[^>]+>/g, ""));
    const cargaTxt = cateCampo(r.texto, /Carga Hor.ria/), modelo = cateCampo(r.texto, />Modelo</), cert = cateCampo(r.texto, />Certificado</);
    const h = (cargaTxt.match(/\d+(?:[.,]\d+)?/) || [])[0];
    if(!titulo || !h){ c.erro++; return; }
    const horas = parseFloat(h.replace(",", "."));
    if(!/^online$/i.test(modelo)){ c.foraDoModelo++; return; }
    if(!/^sim$/i.test(cert)){ c.semCertificado++; return; }
    if(horas < CATE_CARGA_MIN || horas > CATE_CARGA_MAX){ c.foraDaCarga++; return; }
    if(CATE_FORA_NIVEL.test(titulo)){ c.foraDoNivel++; return; }
    cursos.push({ titulo, carga: Math.round(horas) + "h", area: "Outros", link: url });
  });
  if(c.lidos < unicas.length * 0.5) throw new Error(`só ${c.lidos} das ${unicas.length} páginas do Cate foram lidas (${c.erro} com erro)`);
  cursos.sort((a, b) => a.titulo.localeCompare(b.titulo, "pt-BR"));
  return { cursos, detalhe: `${cursos.length} aceitos de ${c.lidos} cursos e trilhas lidos (fora: ${c.foraDaCarga} pela carga, ${c.foraDoNivel} pelo nível, ${c.foraDoModelo} fora do modelo online, ${c.semCertificado} sem certificado)` };
}

module.exports = { coletarAprendaMais, coletarEVG, coletarBradesco, coletarIFMG, coletarMundi, coletarKultivi, coletarCate };
