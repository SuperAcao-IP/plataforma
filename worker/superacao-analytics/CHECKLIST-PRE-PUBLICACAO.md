# Checklist de pré-publicação do Worker v2.1

Status em 01/12/2026: **publicação SUSPENSA.** A v2.1 está aprovada tecnicamente como candidata; a v2 foi descartada pelo custo (11 leituras por chamada).
Nada abaixo é feito automaticamente: cada item precisa de uma pessoa com acesso e de evidência anexada. A publicação continua dependendo de autorização expressa.

| # | Validação | Quem | Como | Evidência | Situação |
|---|---|---|---|---|---|
| 1 | Auditoria SQL nos 4 períodos no D1 real: todas as conferências `ok` | Bia (ou quem tiver acesso autorizado ao D1) | `INSTRUCOES-AUDITORIA-SQL.md`; resultado conferido por `verificar-resultado-sql.js` | arquivos de resultado + `resumo.md` com **APROVADO nos 4 períodos** | **Pendente** |
| 2 | Plano contratado, limite de leitura e consumo atual do D1 | Luiza ou Bia (conta da Cloudflare) | Workers & Pages → Plans (plano); D1 → o banco → Metrics (rows read dos últimos 7 e 30 dias). Limite gratuito: 5 milhões de linhas lidas por dia (https://developers.cloudflare.com/d1/platform/pricing/) | tabela do `INSTRUCOES-AUDITORIA-SQL.md` preenchida (plano, limite, consumo) | **Pendente** |
| 3 | Código publicado = `index.v1-producao.js` | Quem for publicar | Edit code → copiar tudo → salvar como `publicado.js` → `node worker/superacao-analytics/conferir-codigo-publicado.js publicado.js` | saída com **IGUAIS** (ou diferenças listadas) | **Pendente** |
| 4 | Estimativa de impacto atualizada com o consumo real | Eu (Claude), quando a evidência 2 chegar | `node worker/superacao-analytics/estimar-custo-d1.js` comparado com as "rows read" reais | relatório consolidado | Aguarda 2 |

## Regras até o fim

- Se o item 3 mostrar diferença: **não publicar**; o rollback só é garantido se a referência for o código real. Atualizar `index.v1-producao.js` com o código publicado, rever o plano e repetir o item.
- Se o item 1 mostrar qualquer `DIFERE` ou linha ausente: **não publicar**; investigar a causa.
- Se o item 2 mostrar plano gratuito com consumo atual alto (por exemplo, mais de 50% do limite diário só com a v1): reavaliar o horário de publicação e o uso do botão Atualizar antes de publicar.
- Ao publicar: seguir "Plano de rollback" e "Como publicar" do `README.md`, com a v1 pronta para voltar. Não alterar Secrets nem o banco.
- PRs #56 a #61 permanecem abertos e sem merge; `main` em `fd10b27`; marco `painel-pre-auditoria-2026-12-01` preservado. O merge dos PRs do painel é uma decisão separada da publicação do Worker.
