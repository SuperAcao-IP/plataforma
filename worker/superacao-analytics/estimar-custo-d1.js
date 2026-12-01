#!/usr/bin/env node
/* Estimativa de linhas lidas no D1 (pior caso, sem índice) por versão do Worker, com o volume REAL medido em 01/12/2026.
   Limites do D1 (documentação da Cloudflare, https://developers.cloudflare.com/d1/platform/pricing/, consultada em 01/12/2026):
     · plano gratuito: 5 milhões de linhas lidas por dia; ao atingir, as consultas ao D1 PARAM até o dia seguinte;
     · Workers Paid: 25 bilhões de linhas lidas por mês incluídos (depois, US$ 0,001 por milhão).
   Quem contrata qual plano só a conta da Cloudflare diz: confira em Workers & Pages → Plans.
   Uso: node worker/superacao-analytics/estimar-custo-d1.js */
const REAL = { 7: 4712, 30: 14074, 90: 42404, 365: 50443 };   // eventos na janela, auditoria real de 01/12/2026
const LEITURAS = { v1: 5, v2: 11, "v2.1": 2 };
const LIMITE_GRATIS_DIA = 5e6, INCLUIDO_PAGO_MES = 25e9;
const num = n => Math.round(n).toLocaleString("pt-BR");
/* linhas da janela de w dias: interpola entre os pontos reais; o portal começou há ~120 dias, então acima disso é a tabela inteira */
const pts = [[0, 0], [7, 4712], [30, 14074], [90, 42404], [120, 50443], [365, 50443]];
const janela = w => { for(let i = 1; i < pts.length; i++) if(w <= pts[i][0]){ const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + (y1 - y0) * (w - x0) / (x1 - x0); } return 50443; };

console.log("## Linhas lidas por chamada ao /dash (pior caso)\n\n| Período | Eventos na janela | v1 | v2 | v2.1 |\n|---|---|---|---|---|");
for(const d of [7, 30, 90, 365]) console.log(`| ${d} dias | ${num(REAL[d])} | ${num(5 * REAL[d])} | ${num(11 * REAL[d])} | ${num(2 * REAL[d])} |`);

console.log("\n## Quantas aberturas do painel por dia cabem no limite gratuito (5 milhões de linhas/dia)\n\n| Período aberto | v1 | v2 | v2.1 |\n|---|---|---|---|");
for(const d of [7, 30, 90, 365]) console.log(`| ${d} dias | ${num(LIMITE_GRATIS_DIA / (5 * REAL[d]))} | ${num(LIMITE_GRATIS_DIA / (11 * REAL[d]))} | ${num(LIMITE_GRATIS_DIA / (2 * REAL[d]))} |`);
console.log("(Cada troca de período, de bloco e cada clique em Atualizar é uma chamada; o painel abre no período de 30 dias.)");

let rec = { v1: 0, v2: 0, "v2.1": 0 };
for(let k = 1; k <= 52; k++) for(const v of Object.keys(rec)) rec[v] += LEITURAS[v] * janela(7 * k);
console.log("\n## `atualizar-uso.js --reconstruir` (52 chamadas, janelas de 7 a 364 dias; uso raro: só na primeira vez ou ao refazer)\n");
console.log("| Versão | Linhas lidas na reconstrução | % do limite gratuito de 1 dia |\n|---|---|---|");
for(const v of Object.keys(rec)) console.log(`| ${v} | ${num(rec[v])} | ${Math.round(rec[v] / LIMITE_GRATIS_DIA * 100)}% |`);
console.log("\nA execução semanal normal faz 1 chamada de 7 dias: v1 " + num(5 * REAL[7]) + " · v2 " + num(11 * REAL[7]) + " · v2.1 " + num(2 * REAL[7]) + " linhas.");

console.log("\n## Cenários de uso diário, no período de 30 dias (padrão do painel)\n\n| Aberturas por dia | v1 | v2 | v2.1 | v2 como % do limite gratuito | v2.1 como % |\n|---|---|---|---|---|---|");
for(const n of [10, 25, 50, 100]) console.log(`| ${n} | ${num(n * 5 * REAL[30])} | ${num(n * 11 * REAL[30])} | ${num(n * 2 * REAL[30])} | ${Math.round(n * 11 * REAL[30] / LIMITE_GRATIS_DIA * 100)}% | ${Math.round(n * 2 * REAL[30] / LIMITE_GRATIS_DIA * 100)}% |`);
console.log("\nNo plano pago, mesmo 100 aberturas por dia em 365 dias com a v2 (" + num(100 * 11 * REAL[365] * 30) + " linhas/mês) são " + (100 * 11 * REAL[365] * 30 / INCLUIDO_PAGO_MES * 100).toFixed(2) + "% das 25 bilhões incluídas.");
