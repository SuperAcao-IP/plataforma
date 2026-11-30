#!/usr/bin/env node
/* Copia as unidades e os cursos do SENAC de um dados/unidades.js para outro.

   Por quê: o site do Senac bloqueia o GitHub, então a coleta roda no computador da equipe, uma vez por semana (scripts/rodar-senac.ps1).
   Como o portal existe em dois repositórios (areateste e plataforma), a coleta é feita UMA vez e este script copia o resultado para o outro,
   em vez de coletar duas vezes (o que dobraria as requisições ao site do Senac).

   Só troca as unidades do Senac no destino; o resto (Senai etc.) fica como está. Mesma ordem do gerador (scripts/atualizar-mapa.js):
   Senac primeiro, depois o restante. Se a origem não tiver nenhum curso do Senac, não faz nada (para não apagar o destino por engano).
   Uso: node scripts/espelhar-senac.js <origem/unidades.js> <destino/unidades.js> */
const fs = require("fs");

const [origem, destino] = process.argv.slice(2);
if(!origem || !destino){ console.error("Uso: node scripts/espelhar-senac.js <origem/unidades.js> <destino/unidades.js>"); process.exit(2); }

const ler = arq => {
  const texto = fs.readFileSync(arq, "utf8");
  return { texto, lista: new Function(texto + "\nreturn UNIDADES;")() };
};
const o = ler(origem), d = ler(destino);
const senacOrigem = o.lista.filter(u => u.inst === "Senac");
const cursos = senacOrigem.reduce((n, u) => n + (u.cursos || []).length, 0);
if(!senacOrigem.length || !cursos){
  console.log(`A origem não tem cursos do Senac (${senacOrigem.length} unidades, ${cursos} cursos): nada copiado.`);
  process.exit(0);
}
const novo = senacOrigem.concat(d.lista.filter(u => u.inst !== "Senac"));
const cabecalho = d.texto.slice(0, d.texto.indexOf("const UNIDADES = ["));
const saida = cabecalho + "const UNIDADES = [\n" + novo.map(x => " " + JSON.stringify(x)).join(",\n") + "\n];\n";
if(saida === d.texto){ console.log(`Senac já igual no destino (${senacOrigem.length} unidades, ${cursos} cursos).`); process.exit(0); }
fs.writeFileSync(destino, saida, "utf8");
console.log(`Senac copiado: ${senacOrigem.length} unidades, ${cursos} cursos → ${destino}`);
