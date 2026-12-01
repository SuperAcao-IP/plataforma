#!/usr/bin/env node
/* Confere o RESULTADO da auditoria SQL executada no D1 (arquivos auditoria-real-<dias>d.sql) e gera um resumo para anexar como evidência.
   Aceita a saída do `wrangler d1 execute --json`, um JSON com a lista de linhas, ou CSV/TSV com cabeçalho copiado do console do D1.
   Só lê o arquivo informado; não acessa a rede nem o banco.
   Uso: node worker/superacao-analytics/verificar-resultado-sql.js resultado-30d.json [resultado-365d.csv ...] [--saida resumo.md]
   Critério de aprovação: para CADA período presente, as 26 linhas esperadas aparecem, as 11 de conferência têm resultado "ok" e nenhuma é "DIFERE". */
const fs = require("fs");
const path = require("path");
const { nomesEsperados } = require("./gerar-sql-auditoria.js");

const args = process.argv.slice(2);
const iS = args.indexOf("--saida"), SAIDA = iS >= 0 ? args[iS + 1] : "";
const arquivos = args.filter((a, i) => !a.startsWith("--") && (iS < 0 || i !== iS + 1));
if(!arquivos.length){ console.error("Informe pelo menos um arquivo de resultado."); process.exit(2); }

const norm = s => String(s == null ? "" : s).normalize("NFC").trim();
function linhasDoCsv(txt){
  const sep = txt.split("\n")[0].includes("\t") ? "\t" : ",";
  const linhas = []; let campo = "", linha = [], aspas = false;
  for(let i = 0; i < txt.length; i++){
    const c = txt[i];
    if(aspas){ if(c === '"' && txt[i + 1] === '"'){ campo += '"'; i++; } else if(c === '"') aspas = false; else campo += c; }
    else if(c === '"') aspas = true;
    else if(c === sep){ linha.push(campo); campo = ""; }
    else if(c === "\n" || c === "\r"){ if(c === "\r" && txt[i + 1] === "\n") i++; linha.push(campo); campo = ""; if(linha.some(x => x !== "")) linhas.push(linha); linha = []; }
    else campo += c;
  }
  if(campo !== "" || linha.length){ linha.push(campo); linhas.push(linha); }
  const cab = (linhas.shift() || []).map(x => norm(x).toLowerCase());
  return linhas.map(l => Object.fromEntries(cab.map((c, i) => [c, l[i]])));
}
function lerLinhas(arq){
  const txt = fs.readFileSync(arq, "utf8").replace(/^﻿/, "");
  let rowsRead = null, j = null;
  try{ j = JSON.parse(txt); }catch(e){ j = null; }
  if(j){
    const blocos = Array.isArray(j) ? j : [j];
    const linhas = [];
    for(const b of blocos){
      if(b && Array.isArray(b.results)){ linhas.push(...b.results); if(b.meta && typeof b.meta.rows_read === "number") rowsRead = (rowsRead || 0) + b.meta.rows_read; }
      else if(b && b.verificacao !== undefined) linhas.push(b);
    }
    return { linhas, rowsRead };
  }
  return { linhas: linhasDoCsv(txt), rowsRead };
}

const porPeriodo = {}; let rowsReadTotal = null; const avisos = [];
for(const arq of arquivos){
  const { linhas, rowsRead } = lerLinhas(arq);
  if(rowsRead != null) rowsReadTotal = (rowsReadTotal || 0) + rowsRead;
  if(!linhas.length) avisos.push(`${path.basename(arq)}: nenhuma linha reconhecida`);
  for(const l of linhas){
    const d = Number(l.dias); if(!d) continue;
    (porPeriodo[d] = porPeriodo[d] || []).push({ verificacao: norm(l.verificacao), a: l.a === "" || l.a == null ? null : Number(l.a), b: l.b === "" || l.b == null ? null : Number(l.b), resultado: norm(l.resultado) });
  }
}

let aprovado = Object.keys(porPeriodo).length > 0; const md = [];
md.push("# Resultado da auditoria SQL no D1\n");
md.push(`Arquivos: ${arquivos.map(a => path.basename(a)).join(", ")} · conferido em ${new Date().toISOString()}\n`);
if(rowsReadTotal != null) md.push(`Linhas lidas informadas pelo D1 (soma dos arquivos): **${rowsReadTotal.toLocaleString("pt-BR")}**\n`);
md.push("| Período | Linhas encontradas | Conferências ok | Conferências com DIFERE | Linhas esperadas ausentes | Situação |\n|---|---|---|---|---|---|");
for(const d of Object.keys(porPeriodo).map(Number).sort((x, y) => x - y)){
  const rows = porPeriodo[d], esp = nomesEsperados(d);
  const ausentes = esp.filter(e => !rows.some(r => r.verificacao === norm(e.nome)));
  const conf = esp.filter(e => e.confere).map(e => rows.find(r => r.verificacao === norm(e.nome))).filter(Boolean);
  const ok = conf.filter(r => r.resultado === "ok").length, difere = conf.filter(r => r.resultado === "DIFERE").length;
  const naoOk = conf.filter(r => r.resultado !== "ok" && r.resultado !== "DIFERE").length;
  const sit = ausentes.length === 0 && ok === esp.filter(e => e.confere).length && difere === 0 && naoOk === 0;
  if(!sit) aprovado = false;
  md.push(`| ${d} dias | ${rows.length} de ${esp.length} | ${ok} de ${esp.filter(e => e.confere).length} | ${difere} | ${ausentes.length} | ${sit ? "**APROVADO**" : "**REPROVADO**"} |`);
  ausentes.forEach(a => avisos.push(`${d}d: linha esperada ausente: ${a.nome}`));
  conf.filter(r => r.resultado !== "ok").forEach(r => avisos.push(`${d}d: "${r.verificacao}" → ${r.resultado || "(sem resultado)"} (a=${r.a}, b=${r.b})`));
  /* sinais que não reprovam, mas merecem olhar */
  const info = n => (rows.find(r => r.verificacao === norm(n)) || {}).a;
  if(info("preparação: passos distintos (esperado 4)") != null && info("preparação: passos distintos (esperado 4)") !== 4) avisos.push(`${d}d: a preparação tem ${info("preparação: passos distintos (esperado 4)")} passos distintos (esperado 4)`);
  if(!(info("eventos na janela") > 0)) avisos.push(`${d}d: janela sem eventos`);
  rows.filter(r => /itens distintos de curso clicados/.test(r.verificacao) && r.a > 200).forEach(r => avisos.push(`${d}d: ${r.verificacao.split(":")[0]} tem ${r.a} itens distintos: o ranking do bloco é cortado em 200 (esperado) e a conferência de soma não se aplica`));
}
const periodosEsperados = [7, 30, 90, 365], faltam = periodosEsperados.filter(d => !porPeriodo[d]);
md.push(`\nPeríodos presentes: ${Object.keys(porPeriodo).join(", ") || "nenhum"}${faltam.length ? ` · **ausentes: ${faltam.join(", ")}**` : ""}`);
if(avisos.length){ md.push("\n## Avisos"); avisos.forEach(a => md.push("- " + a)); }
md.push(`\n**Resultado geral: ${aprovado ? "APROVADO" : "REPROVADO"}**${faltam.length && aprovado ? " (para os períodos presentes; faltam períodos)" : ""}`);
const texto = md.join("\n") + "\n";
console.log(texto);
if(SAIDA) fs.writeFileSync(SAIDA, texto, "utf8");
process.exit(aprovado ? 0 : 1);
