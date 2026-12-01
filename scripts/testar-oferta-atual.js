#!/usr/bin/env node
/* Teste da regra de contagem de cursos presenciais (sem rede, sem tocar nos arquivos do projeto).
   Regra: a unidade é município + título + origem. Ver docs/CONTAGEM-CURSOS-PRESENCIAIS.md.
   Uso: node scripts/testar-oferta-atual.js */
const fs = require("fs");
const os = require("os");
const path = require("path");
const H = require("./atualizar-historico.js");

let ok = 0, falhas = 0;
const t = (nome, cond, det) => { if(cond){ ok++; console.log("PASSOU  | " + nome); } else { falhas++; console.log("FALHOU  | " + nome + (det ? " | " + det : "")); } };

const OFICIAIS = ["Campinas", "Barueri", "Guarulhos", "Osasco", "Santa Bárbara d'Oeste", "Americana"];
H.definirMunicipiosOficiais(OFICIAIS);
const BLOCO = { piloto: ["Campinas", "Barueri"], b2: ["Guarulhos", "Osasco"], b3: ["Santa Bárbara d'Oeste", "Americana"] };
const L = (curso, fonte, municipio, extra) => Object.assign({ curso, inst: fonte, fonte, modalidade: "Presencial", carga: "40h", area: "Beleza", link: "", municipio }, extra || {});
const por = (of, ms) => ({ ofertas: ms.reduce((n, m) => n + of.filter(o => o.municipios.includes(m)).length, 0), distintos: of.filter(o => o.municipios.some(m => ms.includes(m))).length });

/* 1. oferta repetida no mesmo município conta uma vez (também com turmas e grafias diferentes do nome do município) */
{
  const of = H.ofertaAtual([L("Manicure", "Senac", "Campinas"), L("Manicure - Turma 2026A", "Senac", "Campinas"), L("MANICURE", "Senac", " campinas ")]);
  t("1. mesma oferta repetida no mesmo município = 1 oferta", of.length === 1 && of[0].municipios.length === 1 && of[0].municipios[0] === "Campinas", JSON.stringify(of));
}
/* 2. mesmo curso em municípios diferentes: conta em cada município, e 1 curso distinto */
{
  const of = H.ofertaAtual([L("Informática", "Senai", "Campinas"), L("Informática", "Senai", "Barueri"), L("Informática", "Senai", "Osasco")]);
  const c = por(of, ["Campinas", "Barueri"]);
  t("2. mesmo curso em 3 municípios: 1 curso, 3 ofertas no total", of.length === 1 && por(of, OFICIAIS).ofertas === 3, JSON.stringify(of));
  t("2b. no bloco com 2 desses municípios: 2 ofertas e 1 curso distinto", c.ofertas === 2 && c.distintos === 1, JSON.stringify(c));
}
/* 3. mesmo título em origens diferentes no mesmo município = 2 ofertas (a origem faz parte da unidade) */
{
  const of = H.ofertaAtual([L("Excel Básico", "Senac", "Campinas"), L("Excel Básico", "Senai", "Campinas")]);
  t("3. mesmo título, origens diferentes, mesmo município = 2 ofertas", of.length === 2 && por(of, ["Campinas"]).ofertas === 2, JSON.stringify(of.map(o => o.k)));
}
/* 4. oferta em blocos diferentes: soma dos distintos dos blocos pode superar os distintos do programa */
{
  const of = H.ofertaAtual([L("Costura", "Senac", "Campinas"), L("Costura", "Senac", "Guarulhos"), L("Culinária", "Senac", "Americana")]);
  const p = por(of, BLOCO.piloto), b2 = por(of, BLOCO.b2), b3 = por(of, BLOCO.b3), prog = por(of, OFICIAIS);
  t("4. curso em 2 blocos entra nos distintos de cada bloco", p.distintos === 1 && b2.distintos === 1 && b3.distintos === 1, JSON.stringify({ p, b2, b3 }));
  t("4b. soma dos distintos dos blocos (3) > distintos do programa (2)", p.distintos + b2.distintos + b3.distintos === 3 && prog.distintos === 2, JSON.stringify(prog));
  t("4c. soma das ofertas dos blocos = ofertas do programa (3)", p.ofertas + b2.ofertas + b3.ofertas === 3 && prog.ofertas === 3);
}
/* 5. online e vazios não entram; híbrido conta como presencial */
{
  const of = H.ofertaAtual([L("Curso online", "EVG", "", { modalidade: "Online" }), L("Curso online 2", "EVG", "Campinas", { modalidade: "Online" }), L("Híbrido", "Senac", "Campinas", { modalidade: "Híbrido" }), L("Sem município", "Senac", "")]);
  t("5. online e linhas sem município ficam de fora; híbrido conta como presencial", of.length === 1 && of[0].curso === "Híbrido", JSON.stringify(of.map(o => o.curso)));
}
/* 6. grafia canônica (Santa Bárbara d'Oeste) */
{
  const of = H.ofertaAtual([L("Padaria", "Senac", "Santa Bárbara d´Oeste"), L("Padaria", "Senac", "Santa Bárbara d'Oeste"), L("Padaria", "Senac", "SANTA BARBARA D’OESTE")]);
  t("6. as três grafias viram uma só e uma oferta", of.length === 1 && of[0].municipios.length === 1 && of[0].municipios[0] === "Santa Bárbara d'Oeste", JSON.stringify(of));
  t("6b. cidade fora do programa fica como veio", H.municipioCanonico("Suzano") === "Suzano" && H.municipioCanonico("  Barueri ") === "Barueri");
}
/* 7. histórico preservado: curso que deixou de estar em um município continua com o registro de que já esteve */
{
  const arq = path.join(os.tmpdir(), "teste-historico-" + process.pid + ".json");
  const ordem = (a, b) => a.fonte.localeCompare(b.fonte) || a.curso.localeCompare(b.curso);
  try{
    let hist = H.lerHistorico(arq, "cursos");
    const sem1 = [L("Barbearia", "Senac", "Campinas"), L("Barbearia", "Senac", "Barueri"), L("Soldagem", "Senai", "Osasco"), L("Padaria", "Senac", "Santa Bárbara d´Oeste")];
    H.acrescentarCursos(hist, "2026-11-23", sem1);
    H.gravarHistorico(arq, hist, "cursos", "teste", ordem);
    // semana 2: Barbearia saiu de Barueri; Soldagem saiu de vez; Padaria segue (agora com a grafia certa)
    hist = H.lerHistorico(arq, "cursos");
    const sem2 = [L("Barbearia", "Senac", "Campinas"), L("Padaria", "Senac", "Santa Bárbara d'Oeste")];
    H.acrescentarCursos(hist, "2026-11-30", sem2);
    H.gravarHistorico(arq, hist, "cursos", "teste", ordem);
    const j = JSON.parse(fs.readFileSync(arq, "utf8"));
    const barb = j.cursos.find(c => c.curso === "Barbearia"), sold = j.cursos.find(c => c.curso === "Soldagem"), pad = j.cursos.find(c => c.curso === "Padaria");
    t("7. histórico guarda as 2 semanas e nenhum curso foi apagado", j.semanas.length === 2 && j.cursos.length === 3, JSON.stringify(j.semanas));
    t("7b. Barbearia continua registrando que já esteve em Barueri", barb.municipios.includes("Barueri") && barb.municipios.includes("Campinas"), JSON.stringify(barb.municipios));
    t("7c. curso que saiu de vez continua no histórico (esteve só na semana 1)", sold && sold.semanas === 1 && sold.ultima === "2026-11-23");
    t("7d. Padaria: sem município duplicado e com a grafia oficial", pad.municipios.length === 1 && pad.municipios[0] === "Santa Bárbara d'Oeste", JSON.stringify(pad.municipios));
    const of = H.ofertaAtual(sem2);
    const barbOf = of.find(o => o.curso === "Barbearia");
    t("7e. oferta atual: Barbearia só em Campinas (Barueri não conta mais); Soldagem fora", barbOf.municipios.length === 1 && barbOf.municipios[0] === "Campinas" && !of.some(o => o.curso === "Soldagem"), JSON.stringify(of.map(o => [o.curso, o.municipios])));
  } finally { try{ fs.unlinkSync(arq); }catch(e){} }
}
/* 8. a cobertura (aba Vazios) e a oferta atual usam a mesma regra: soma por município igual */
{
  const norm = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const p = { todasAreas: () => [{ nome: "Beleza" }, { nome: "TI" }], normTxt: norm, municipios: OFICIAIS, vizinhas: {} };
  const linhas = [L("A", "Senac", "Campinas"), L("A - Turma 2026A", "Senac", "Campinas"), L("B", "Senac", "Campinas", { area: "TI" }), L("A", "Senac", "Barueri"), L("A", "Senai", "Barueri"), L("C", "Senai", "Guarulhos", { area: "TI" })];
  const cob = H.cobertura(p, linhas, () => "");
  const of = H.ofertaAtual(linhas);
  const somaCob = m => Object.values(cob.municipios[m] || {}).reduce((s, v) => s + v[0], 0);
  const dif = OFICIAIS.filter(m => somaCob(m) !== of.filter(o => o.municipios.includes(m)).length);
  t("8. soma da cobertura por município = ofertas atuais por município", dif.length === 0, "diferem: " + dif.join(", "));
}

/* 9. (opcional, usa a rede) com as MESMAS linhas reais de hoje, cobertura e oferta atual fecham em todos os municípios do programa */
async function real(){
  const { p } = H.carregarPortal();
  H.definirMunicipiosOficiais(p.municipios);
  const nomeArea = id => (p.todasAreas().find(a => a.id === id) || {}).nome || "Outros";   // igual ao main() do robô
  const rc = await H.retratoCursos(p, nomeArea, []);
  rc.linhas.forEach(l => { if(l.municipio) l.municipio = H.municipioCanonico(l.municipio); });
  const cob = H.cobertura(p, rc.linhas, nomeArea);
  const of = H.ofertaAtual(rc.linhas);
  const somaCob = m => Object.values(cob.municipios[m] || {}).reduce((s, v) => s + v[0], 0);
  const dif = p.municipios.filter(m => somaCob(m) !== of.filter(o => o.municipios.includes(m)).length);
  t("9. (dados reais de hoje) cobertura = oferta atual nos " + p.municipios.length + " municípios", dif.length === 0, "diferem: " + dif.join(", "));
}
(async () => {
  if(process.argv.includes("--real")) await real();
  console.log("\n" + (ok + falhas) + " testes: " + ok + " passaram, " + falhas + " falharam");
  process.exit(falhas ? 1 : 0);
})();
