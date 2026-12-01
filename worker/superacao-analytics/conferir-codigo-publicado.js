#!/usr/bin/env node
/* Confere se o código que está PUBLICADO na Cloudflare é igual ao index.v1-producao.js deste repositório (a referência de rollback).
   Só lê dois arquivos locais; não acessa a rede nem a Cloudflare. Ignora diferenças de fim de linha (CRLF/LF), espaços no fim das linhas e linhas em branco extras no fim.
   Como obter o código publicado: Cloudflare → Workers & Pages → superacao-analytics → Edit code → selecionar tudo, copiar e salvar num arquivo (por exemplo publicado.js).
   Uso: node worker/superacao-analytics/conferir-codigo-publicado.js publicado.js [--referencia outro.js] */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const args = process.argv.slice(2);
const iR = args.indexOf("--referencia");
const REF = iR >= 0 ? args[iR + 1] : path.join(__dirname, "index.v1-producao.js");
const arq = args.find((a, i) => !a.startsWith("--") && (iR < 0 || i !== iR + 1));
if(!arq){ console.error("Informe o arquivo com o código publicado."); process.exit(2); }
const limpa = f => fs.readFileSync(f, "utf8").replace(/^﻿/, "").replace(/\r\n/g, "\n").split("\n").map(l => l.replace(/\s+$/, ""));
const tira = l => { while(l.length && l[l.length - 1] === "") l.pop(); return l; };
const a = tira(limpa(REF)), b = tira(limpa(arq));
/* o cabeçalho de comentário que só existe na cópia do repositório (linhas iniciais do tipo "Worker ... versão 1") não conta */
const semCab = l => { const i = l.findIndex(x => x.startsWith("const ORIGENS")); return i > 0 ? l.slice(i) : l; };
const A = semCab(a), B = semCab(b);
const sha = l => crypto.createHash("sha256").update(l.join("\n")).digest("hex").slice(0, 16);
console.log(`Referência (${path.basename(REF)}): ${A.length} linhas, impressão ${sha(A)}`);
console.log(`Publicado  (${path.basename(arq)}): ${B.length} linhas, impressão ${sha(B)}`);
const difs = [];
for(let i = 0; i < Math.max(A.length, B.length); i++) if(A[i] !== B[i]) difs.push(i + 1);
if(!difs.length){ console.log("\nRESULTADO: IGUAIS. O código publicado é a referência de rollback."); process.exit(0); }
console.log(`\nRESULTADO: DIFERENTES em ${difs.length} linha(s). Primeiras diferenças (linha: referência | publicado):`);
difs.slice(0, 8).forEach(n => console.log(`  ${n}: ${JSON.stringify((A[n - 1] || "").slice(0, 90))} | ${JSON.stringify((B[n - 1] || "").slice(0, 90))}`));
console.log("\nNÃO publique a v2.1 ainda: este repositório deixou de ser a referência de rollback. Avise para atualizar o index.v1-producao.js com o código real.");
process.exit(1);
