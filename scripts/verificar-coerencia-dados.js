#!/usr/bin/env node
/* Confere se os arquivos gerados no mesmo retrato semanal combinam entre si (sem rede, só leitura).
   Garante que oferta atual, histórico e cobertura são da MESMA coleta, e que o histórico foi preservado.
   Uso:  node scripts/verificar-coerencia-dados.js [pasta-do-projeto] [--anterior pasta-com-a-versao-anterior-dos-dados]
   Sem pasta, usa este repositório. Com --anterior, também confere que nada do histórico anterior se perdeu. */
const fs = require("fs");
const path = require("path");

const args = process.argv.slice(2);
const iAnt = args.indexOf("--anterior");
const ANTERIOR = iAnt >= 0 ? path.resolve(args[iAnt + 1]) : "";
const RAIZ = path.resolve(args.find((a, i) => !a.startsWith("--") && (iAnt < 0 || i !== iAnt + 1)) || path.join(__dirname, ".."));
const ler = (raiz, f) => JSON.parse(fs.readFileSync(path.join(raiz, "dados", f), "utf8"));

let ok = 0, falhas = 0;
const t = (nome, cond, det) => { if(cond){ ok++; console.log("PASSOU  | " + nome); } else { falhas++; console.log("FALHOU  | " + nome + (det ? " | " + det : "")); } };

const hist = ler(RAIZ, "historico-cursos.json"), oferta = ler(RAIZ, "oferta-atual.json"), cob = ler(RAIZ, "cobertura.json");
const ult = hist.semanas[hist.semanas.length - 1], iUlt = hist.semanas.length - 1;
const blocos = fs.readFileSync(path.join(RAIZ, "dados", "blocos.js"), "utf8");
const programa = [...blocos.matchAll(/"([^"]+)"/g)].map(m => m[1]).filter(x => !/^(piloto|bloco\d|Bloco)/.test(x));
const munUnidos = fs.readFileSync(path.join(RAIZ, "dados", "municipios.js"), "utf8");

t("1. mesma data nos três arquivos (oferta, histórico, cobertura)", oferta.atualizado === ult && cob.atualizado === ult, `oferta ${oferta.atualizado} · histórico ${ult} · cobertura ${cob.atualizado}`);
const porK = new Map(hist.cursos.map(c => [c.k, c]));
const semHist = oferta.ofertas.filter(o => !porK.has(o.k) || !porK.get(o.k).p.includes(iUlt));
t("2. todo curso da oferta atual está no histórico, presente no último retrato", semHist.length === 0, semHist.slice(0, 3).map(o => o.k).join(" ; "));
const presentesPres = hist.cursos.filter(c => c.p.includes(iUlt) && c.classe === "presencial" && (c.municipios || []).some(m => m !== "Online"));
const faltam = presentesPres.filter(c => !oferta.ofertas.some(o => o.k === c.k));
t("3. todo curso presencial presente no último retrato (com município) está na oferta atual", faltam.length === 0, faltam.slice(0, 3).map(c => c.k).join(" ; "));
const fora = oferta.ofertas.filter(o => o.municipios.some(m => !(porK.get(o.k) || { municipios: [] }).municipios.includes(m)));
t("4. os municípios da oferta atual estão no histórico acumulado do curso (a oferta é um subconjunto)", fora.length === 0, fora.slice(0, 3).map(o => o.k).join(" ; "));
const dif = [];
for(const m of Object.keys(cob.municipios)){
  const soma = Object.values(cob.municipios[m] || {}).reduce((s, v) => s + v[0], 0);
  const n = oferta.ofertas.filter(o => o.municipios.includes(m)).length;
  if(soma !== n) dif.push(`${m}: cobertura ${soma} × oferta ${n}`);
}
t("5. soma da cobertura por município = ofertas por município (" + Object.keys(cob.municipios).length + " municípios)", dif.length === 0, dif.slice(0, 3).join(" ; "));
const variantes = JSON.stringify([hist.cursos.map(c => c.municipios), oferta.ofertas.map(o => o.municipios)]).match(/d´Oeste|d’Oeste/g) || [];
t("6. nenhuma grafia 'd´Oeste' (ou d’Oeste) no histórico nem na oferta", variantes.length === 0, variantes.length + " ocorrência(s)");
const dup = hist.cursos.filter(c => new Set(c.municipios).size !== c.municipios.length);
t("7. nenhum município repetido dentro de um mesmo curso do histórico", dup.length === 0, dup.length + " curso(s)");

if(ANTERIOR){
  const ant = ler(ANTERIOR, "historico-cursos.json");
  const antK = new Map(ant.cursos.map(c => [c.k, c]));
  t("8. nenhuma semana do histórico anterior foi apagada", ant.semanas.every(s => hist.semanas.includes(s)), "antes " + ant.semanas.length + " · agora " + hist.semanas.length);
  const sumiu = ant.cursos.filter(c => !porK.has(c.k));
  t("9. nenhum curso do histórico anterior foi apagado (" + ant.cursos.length + " antes, " + hist.cursos.length + " agora)", sumiu.length === 0, sumiu.slice(0, 3).map(c => c.k).join(" ; "));
  const norm = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[´`’‘]/g, "'");
  const perdeuMun = ant.cursos.filter(c => porK.has(c.k)).filter(c => c.municipios.some(m => !porK.get(c.k).municipios.some(n => norm(n) === norm(m))));
  t("10. nenhum município deixou de constar no histórico acumulado de um curso (só a grafia pode mudar)", perdeuMun.length === 0, perdeuMun.slice(0, 3).map(c => c.k).join(" ; "));
  const mudouSemanas = ant.cursos.filter(c => porK.has(c.k)).filter(c => {
    const a = new Set(c.p.map(i => ant.semanas[i])), b = new Set(porK.get(c.k).p.map(i => hist.semanas[i]));
    return [...a].some(s => !b.has(s));
  });
  t("11. as semanas em que cada curso já esteve no portal foram preservadas", mudouSemanas.length === 0, mudouSemanas.length + " curso(s)");
  const corrigidos = ant.cursos.filter(c => porK.has(c.k) && JSON.stringify([...c.municipios].sort()) !== JSON.stringify([...porK.get(c.k).municipios].filter(m => c.municipios.includes(m) || true).sort()) && c.municipios.some(m => /d´Oeste/.test(m)));
  console.log("   (informativo) registros antigos com grafia corrigida: " + corrigidos.length);
}
console.log("\n" + (ok + falhas) + " verificações: " + ok + " passaram, " + falhas + " falharam");
process.exit(falhas ? 1 : 0);
