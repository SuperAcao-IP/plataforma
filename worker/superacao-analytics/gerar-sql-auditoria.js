#!/usr/bin/env node
/* Gera os arquivos SQL de auditoria do D1 (SOMENTE SELECT, um único comando por arquivo, só números agregados).
   Cada arquivo confere, sobre os eventos REAIS de um período, o que o Worker v2 devolve: totais por origem, preparação,
   cliques de origem "manual", cliques sem município e rankings por bloco, contra contagens independentes.
   Uso: node worker/superacao-analytics/gerar-sql-auditoria.js   (gera auditoria-real-7d, 30d, 90d e 365d .sql)
   Quem executa é uma pessoa com acesso ao D1 (console da Cloudflare ou `wrangler d1 execute <banco> --remote --file=...`). */
const fs = require("fs");
const path = require("path");

const BLOCOS = (() => { const c = {}; new Function("OUT", fs.readFileSync(path.join(__dirname, "..", "..", "dados", "blocos.js"), "utf8").replace("const BLOCOS =", "OUT.b =") )(c); return c.b; })();
const aspas = s => "'" + String(s).replace(/'/g, "''") + "'";
const lista = ms => ms.map(aspas).join(", ");
const CURSO = ["evg", "sebrae", "bradesco", "trampolim", "senac", "senai", "ifmg", "mundi", "aprendamais", "spme", "manual"];
const VAGA = ["robo", "trampolim", "spme", "planilha", "manual"];

function montar(dias){
  const semPrep = "ev = 'clique_curso' AND (fonte IS NULL OR fonte <> 'preparacao')";
  const todos = BLOCOS.flatMap(b => b.municipios);
  const partes = [], nomes = [];
  const info = (nome, expr) => { nomes.push({ nome, confere: false }); partes.push(`SELECT ${aspas(nome)} AS verificacao, ${dias} AS dias, ${expr} AS a, NULL AS b`); };
  const par = (nome, a, b) => { nomes.push({ nome, confere: true }); partes.push(`SELECT ${aspas(nome)}, ${dias}, ${a}, ${b}`); };
  info("eventos na janela", "(SELECT COUNT(*) FROM e)");
  info("cliques em curso (com preparação)", "(SELECT COUNT(*) FROM e WHERE ev = 'clique_curso')");
  info("cliques em vaga", "(SELECT COUNT(*) FROM e WHERE ev = 'clique_vaga')");
  par("origem_cursos: soma = cliques em curso − preparação", `(SELECT COUNT(*) FROM e WHERE ev = 'clique_curso') - (SELECT COUNT(*) FROM e WHERE ev = 'clique_curso' AND fonte = 'preparacao')`,
      `(SELECT SUM(c) FROM (SELECT COUNT(*) c FROM e WHERE ${semPrep} GROUP BY fonte))`);
  par("origem_vagas: soma = cliques em vaga", `(SELECT COUNT(*) FROM e WHERE ev = 'clique_vaga')`, `(SELECT SUM(c) FROM (SELECT COUNT(*) c FROM e WHERE ev = 'clique_vaga' GROUP BY fonte))`);
  par("preparação: total = soma dos passos", `(SELECT COUNT(*) FROM e WHERE ev = 'clique_curso' AND fonte = 'preparacao')`, `(SELECT COALESCE(SUM(c), 0) FROM (SELECT COUNT(*) c FROM e WHERE ev = 'clique_curso' AND fonte = 'preparacao' GROUP BY item))`);
  info("preparação: passos distintos (esperado 4)", "(SELECT COUNT(DISTINCT item) FROM e WHERE ev = 'clique_curso' AND fonte = 'preparacao')");
  info("cursos: cliques com origem fora da lista (viram nao_identificada)", `(SELECT COUNT(*) FROM e WHERE ${semPrep} AND (fonte IS NULL OR fonte NOT IN (${lista(CURSO)})))`);
  info("vagas: cliques com origem fora da lista (viram nao_identificada)", `(SELECT COUNT(*) FROM e WHERE ev = 'clique_vaga' AND (fonte IS NULL OR fonte NOT IN (${lista(VAGA)})))`);
  par("manual_itens: total de cliques 'manual' = soma dos 500 cursos mais clicados", `(SELECT COUNT(*) FROM e WHERE ev = 'clique_curso' AND fonte = 'manual')`,
      `(SELECT COALESCE(SUM(c), 0) FROM (SELECT COUNT(*) c FROM e WHERE ev = 'clique_curso' AND fonte = 'manual' GROUP BY item ORDER BY c DESC LIMIT 500))`);
  info("manual: cursos distintos", "(SELECT COUNT(DISTINCT item) FROM e WHERE ev = 'clique_curso' AND fonte = 'manual')");
  info("sem município: cliques em curso (sem preparação)", `(SELECT COUNT(*) FROM e WHERE ${semPrep} AND (cidade IS NULL OR TRIM(cidade) = ''))`);
  info("sem município: cliques em vaga", "(SELECT COUNT(*) FROM e WHERE ev = 'clique_vaga' AND (cidade IS NULL OR TRIM(cidade) = ''))");
  info("cliques com cidade fora dos três blocos (cursos + vagas)", `(SELECT COUNT(*) FROM e WHERE ev IN ('clique_curso', 'clique_vaga') AND cidade IS NOT NULL AND TRIM(cidade) <> '' AND cidade NOT IN (${lista(todos)}))`);
  for(const b of BLOCOS){
    const ms = lista(b.municipios);
    par(`ranking de cursos do ${b.nome}: soma do ranking = cliques de cidades do bloco (só confere com até 200 itens distintos)`,
        `(SELECT COUNT(*) FROM e WHERE ev = 'clique_curso' AND cidade IN (${ms}))`,
        `CASE WHEN (SELECT COUNT(*) FROM (SELECT 1 FROM e WHERE ev = 'clique_curso' AND cidade IN (${ms}) GROUP BY item, fonte)) <= 200
              THEN (SELECT COALESCE(SUM(c), 0) FROM (SELECT COUNT(*) c FROM e WHERE ev = 'clique_curso' AND cidade IN (${ms}) GROUP BY item, fonte ORDER BY c DESC LIMIT 200))
              ELSE (SELECT COUNT(*) FROM e WHERE ev = 'clique_curso' AND cidade IN (${ms})) END`);
    par(`ranking de vagas do ${b.nome}: soma do ranking = cliques de cidades do bloco (só confere com até 200 itens distintos)`,
        `(SELECT COUNT(*) FROM e WHERE ev = 'clique_vaga' AND cidade IN (${ms}))`,
        `CASE WHEN (SELECT COUNT(*) FROM (SELECT 1 FROM e WHERE ev = 'clique_vaga' AND cidade IN (${ms}) GROUP BY item, fonte)) <= 200
              THEN (SELECT COALESCE(SUM(c), 0) FROM (SELECT COUNT(*) c FROM e WHERE ev = 'clique_vaga' AND cidade IN (${ms}) GROUP BY item, fonte ORDER BY c DESC LIMIT 200))
              ELSE (SELECT COUNT(*) FROM e WHERE ev = 'clique_vaga' AND cidade IN (${ms})) END`);
    info(`${b.nome}: itens distintos de curso clicados (se > 200, o ranking corta)`, `(SELECT COUNT(*) FROM (SELECT 1 FROM e WHERE ev = 'clique_curso' AND cidade IN (${ms}) GROUP BY item, fonte))`);
  }
  par("blocos disjuntos: cliques nos 3 blocos = soma dos cliques de cada bloco",
      `(SELECT COUNT(*) FROM e WHERE ev IN ('clique_curso', 'clique_vaga') AND cidade IN (${lista(todos)}))`,
      BLOCOS.map(b => `(SELECT COUNT(*) FROM e WHERE ev IN ('clique_curso', 'clique_vaga') AND cidade IN (${lista(b.municipios)}))`).join(" + "));
  info("consultas a municípios (evento selecionou_municipio)", "(SELECT COUNT(*) FROM e WHERE ev = 'selecionou_municipio')");
  info("municípios diferentes consultados (o /dash devolve até 50)", "(SELECT COUNT(DISTINCT cidade) FROM e WHERE ev = 'selecionou_municipio' AND cidade IS NOT NULL)");

  return { nomes, sql: `-- AUDITORIA DO WORKER v2 NO D1 · ${dias} DIAS · SOMENTE LEITURA
-- Um único comando SELECT (nenhuma escrita, nenhuma migração). Devolve só números agregados: nenhum nome de pessoa, e-mail, sessão ou item.
-- Gerado por worker/superacao-analytics/gerar-sql-auditoria.js a partir de dados/blocos.js.
--
-- Como executar (alguém com acesso ao D1, uma vez): Cloudflare → Storage & Databases → D1 → o banco → Console → colar este arquivo,
--   ou:  npx wrangler d1 execute NOME_DO_BANCO --remote --file=worker/superacao-analytics/auditoria-real-${dias}d.sql
-- Como ler: "resultado" = ok quando as duas colunas (a e b) são iguais; linhas sem b são só informação.
-- Custo: lê a janela de ${dias} dias uma vez (CTE materializada) e trabalha sobre o resultado; o console do D1 mostra "rows read".
--   Para 30 dias foram ~14 mil eventos e para 365 dias ~50 mil em 01/12/2026. Rode um período por vez (os de 7 e 30 dias são os mais baratos).
WITH e AS MATERIALIZED (
  SELECT ev, cidade, fonte, item FROM eventos
   WHERE ts >= (CAST(strftime('%s', 'now') AS INTEGER) * 1000 - ${dias} * 86400000)
)
SELECT verificacao, dias, a, b,
       CASE WHEN b IS NULL THEN '' WHEN a = b THEN 'ok' ELSE 'DIFERE' END AS resultado
  FROM (
${partes.join("\n    UNION ALL\n")}
  );
` };
}
const gerar = dias => montar(dias).sql;
const nomesEsperados = dias => montar(dias).nomes;
const PERIODOS = [7, 30, 90, 365];
module.exports = { gerar, nomesEsperados, PERIODOS };
if(require.main === module){
  for(const d of PERIODOS){ const f = path.join(__dirname, `auditoria-real-${d}d.sql`); fs.writeFileSync(f, gerar(d), "utf8"); console.log("gerado", path.basename(f)); }
}
