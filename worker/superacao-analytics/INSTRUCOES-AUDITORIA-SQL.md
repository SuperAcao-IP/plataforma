# Instruções para executar a auditoria SQL no D1 (Bia, ou quem tiver acesso autorizado ao banco)

> Versão técnica. **Para a Bia (não desenvolvedora), use o `GUIA-BIA-AUDITORIA.md`**, que tem o passo a passo completo, inclusive a Parte B (plano e consumo na aba Metrics).

Objetivo: conferir, sobre os **eventos reais**, que o que o Worker v2.1 vai devolver fecha com contagens independentes: totais por origem,
preparação, cliques de origem "manual", cliques sem município e rankings por bloco. **Todas** as linhas de conferência precisam dar `ok`.

**Segurança:** cada arquivo `.sql` é um único comando `SELECT` (nenhuma escrita, nenhuma migração, nenhuma alteração de configuração).
O resultado são só números agregados, sem nome de pessoa, e-mail, sessão nem nome de item. Não envie nem cole a chave do painel em lugar nenhum.

## Passo a passo

1. **Confirmar o acesso.** Cloudflare → Storage & Databases → D1 → o banco de estatísticas → aba **Console**. Se não houver acesso autorizado, pare e avise.
2. **Executar um período por vez, do mais barato ao mais caro:** `auditoria-real-7d.sql`, `30d`, `90d`, `365d` (esta pasta). Abra o arquivo, copie todo o conteúdo,
   cole no Console e execute. (Alternativa em linha de comando:
   `npx wrangler d1 execute NOME_DO_BANCO --remote --json --file=worker/superacao-analytics/auditoria-real-30d.sql > resultado-30d.json`.)
3. **Guardar o resultado de cada período**: se o Console tiver botão de exportar (CSV/JSON), use-o; senão, selecione a tabela de resultado (com a linha de títulos),
   copie e cole num arquivo de texto (o verificador entende texto separado por tabulação); ou use o `> resultado-<dias>d.json` acima. O `wrangler` informa `rows_read` na
   resposta JSON; **não está confirmado** que o Console do painel mostre "rows read" por consulta (use a aba **Metrics** para o consumo).
4. **Conferir automaticamente** (precisa de Node 22+; o comando só lê os arquivos, não acessa a rede nem o banco):
   ```
   node worker/superacao-analytics/verificar-resultado-sql.js resultado-7d.json resultado-30d.json resultado-90d.json resultado-365d.json --saida resumo.md
   ```
   O resumo diz **APROVADO** ou **REPROVADO** por período e no geral (e lista qualquer linha ausente ou `DIFERE`).
5. **Entregar a evidência:** os arquivos de resultado (só contêm números) e o `resumo.md`, para anexar ao PR #61 ou enviar à Luiza.
6. **Confirmar o plano e o consumo reais** (preencher a tabela abaixo): Cloudflare → Workers & Pages → Plans (ou Billing) para o plano; D1 → o banco → Metrics
   para as "rows read" dos últimos 7 e 30 dias.

## Custo esperado da auditoria

Cada execução lê a janela do período uma vez (a tabela é materializada em um `WITH` e as conferências trabalham sobre ela). Em 01/12/2026: 7 dias ≈ 4,7 mil eventos,
30 dias ≈ 14 mil, 90 dias ≈ 42 mil, 365 dias ≈ 50 mil. Somando os quatro períodos, algo na casa de **~110 mil a ~220 mil linhas lidas** (o limite gratuito é de 5 milhões por dia).
O valor real aparece em "rows read" e deve ser anotado.

## Quando parar e avisar

- Qualquer linha `DIFERE` (não publicar o Worker até entender a causa).
- Erro de sintaxe no Console (o D1 usa SQLite; se `MATERIALIZED` não for aceito, troque `WITH e AS MATERIALIZED (` por `WITH e AS (` e avise).
- Qualquer sinal de que a execução alterou algo (não deveria: é só `SELECT`).

## Modelo de evidência (preencher e anexar)

| Item | Valor |
|---|---|
| Quem executou / data e hora | |
| Plano da Cloudflare (Gratuito ou Workers Paid) | |
| Rows read: 7d / 30d / 90d / 365d | |
| Resultado do `verificar-resultado-sql.js` | APROVADO / REPROVADO |
| D1 → Metrics: rows read últimos 7 dias | |
| D1 → Metrics: rows read últimos 30 dias | |
| Observações | |
