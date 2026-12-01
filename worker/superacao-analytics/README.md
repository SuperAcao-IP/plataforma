# Worker `superacao-analytics` · versão 2 (proposta, NÃO publicada)

Esta pasta guarda a proposta de nova versão do servidor de estatísticas do painel. **Nada aqui é publicado pelo GitHub**:
o Worker em produção só muda quando alguém colar o `index.js` na Cloudflare, com autorização expressa.

| Arquivo | O que é |
|---|---|
| `index.v1-producao.js` | Cópia do código que está em produção (colado pela equipe em 01/12/2026). Serve para comparar e para voltar atrás. |
| `index.js` | Versão 2 proposta (11 leituras da tabela por chamada ao /dash). |
| `index.v2.1-otimizada.js` | Versão 2.1, **recomendada**: mesma resposta da v2, lendo a tabela só 2 vezes por chamada. |
| `comparar-versoes.js` | Compara v1, v2 e v2.1 sobre o mesmo banco de teste (equivalência e número de leituras). |
| `auditoria-real-7d.sql`, `-30d`, `-90d`, `-365d` | Só SELECT, um por período: conferem a v2/v2.1 sobre os eventos **reais** no D1 (gerados por `gerar-sql-auditoria.js`). Passo a passo em `INSTRUCOES-AUDITORIA-SQL.md`. |
| `verificar-resultado-sql.js` | Confere o resultado dos SQL acima (APROVADO/REPROVADO por período) e gera o resumo para anexar como evidência. |
| `testar-rollback.js` | Ensaio do rollback v1 → v2.1 → v1: nada se perde, o esquema não muda, a única escrita (/ev) é idêntica à da v1. |
| `estimar-custo-d1.js` | Estimativa de linhas lidas por versão, com o volume real e os limites de plano do D1. |
| `AUDITORIA-REAL-2026-12-01.md` | Relatório da auditoria com dados reais. |
| `CHECKLIST-PRE-PUBLICACAO.md` | As validações que faltam antes de qualquer publicação (quem, como, evidência). |
| `conferir-codigo-publicado.js` | Compara o código publicado na Cloudflare com `index.v1-producao.js` (passo 1 do rollback). |
| `wrangler.toml` | Só com marcadores (`COLE_O_NOME_DO_BANCO`, `COLE_O_ID_DO_BANCO`): sem ids reais. |
| `testar-worker.js` | Testes contra um SQLite em memória (Node 22+; sem Cloudflare, sem rede, sem chave). |

## O que muda (só o `/dash`, de forma retrocompatível)

Todos os campos antigos continuam **idênticos** (conferido por teste nos 4 períodos). A resposta ganha:

| Campo novo | Conteúdo | Para quê |
|---|---|---|
| `versao` | `2` | o painel sabe que pode usar os totais |
| `origem_cursos` | `[{fonte, cliques}]` todos os cliques em curso do período, por origem, **sem** a preparação | rosca de cursos fecha com o KPI |
| `origem_vagas` | idem para vagas | rosca de vagas fecha com o KPI |
| `preparacao`, `preparacao_total` | os 4 passos e a soma, **todos** os cliques | KPI de preparação exato (hoje é um mínimo) |
| `manual_itens` | cliques de origem `manual` por curso (até 500) | o painel reclassifica cliques antigos pelo nome do curso, sobre o total |
| `sem_municipio` | `{cursos, vagas}` cliques sem cidade identificada | transparência: esses cliques não vão para nenhum bloco |
| `filtro_cidades` | `true` quando `?cidades=` foi aplicado | |

Parâmetro novo opcional: `?cidades=A,B,C` (até 60 nomes). Filtra **só os rankings** `cursos` e `vagas` (30 itens sem filtro, 200 com).
Totais, origens e preparação continuam do portal inteiro: os indicadores de uso são sempre gerais; só os rankings seguem o bloco.
Os nomes das cidades entram sempre por parâmetro (`bind`), nunca no texto do SQL (testado com tentativa de injeção).

Valores de `fonte` fora da lista conhecida (por exemplo, cidade gravada por engano, ou vazio) somam em `nao_identificada`.
Nenhum evento é alterado ou apagado: a mudança é só de leitura.

Custo: a v2 passa de 5 para 11 leituras da tabela por chamada ao /dash; a v2.1 faz 2 (ver "Custo no D1").
O painel chama o `/dash` ao abrir, ao trocar de período ou de bloco e ao clicar em Atualizar (travado por 3 s).

## Testes

```
node --no-warnings worker/superacao-analytics/testar-worker.js                                   # v2
node --no-warnings worker/superacao-analytics/testar-worker.js --worker index.v2.1-otimizada.js   # v2.1
node --no-warnings worker/superacao-analytics/comparar-versoes.js 50000 [semente]                 # v1 × v2 × v2.1, 50 mil eventos
node --no-warnings worker/superacao-analytics/testar-rollback.js                                  # ensaio do rollback
node worker/superacao-analytics/estimar-custo-d1.js                                              # custo no D1
```
58 testes: retrocompatibilidade com a v1, chave, totais por origem × eventos, preparação, fonte suja, `manual_itens`,
cliques sem município, filtro por cidades (blocos disjuntos, resto do portal inteiro), injeção de SQL, limite de 60 cidades,
período, `/ev` (grava, recusa evento desconhecido e origem estranha), desempenho. Passam 58/58 na v2 e 58/58 na v2.1;
`comparar-versoes.js`: 25/25 por conjunto de dados (5 conjuntos, 4 períodos × 5 filtros de cidades = 100 combinações equivalentes);
`testar-rollback.js`: 13/13. O painel (80 combinações, 1.092 verificações) também passa 100% com a v2.1.

## Custo no D1 (medido com o volume real de 01/12/2026)

O D1 cobra **linhas lidas**. Cada leitura da tabela `eventos` com filtro de data percorre as linhas da janela (pior caso, sem índice;
com 50.443 eventos em 365 dias, a janela de 365 dias é a tabela inteira).

| Versão | Leituras da tabela por chamada | Linhas lidas, 30 dias (14.074 eventos) | Linhas lidas, 365 dias (50.443 eventos) |
|---|---|---|---|
| v1 (produção) | 5 | 70.370 | 252.215 |
| v2 | 11 | 154.814 | 554.873 |
| **v2.1** | **2** | **28.148** | **100.886** |

A v2.1 devolve exatamente o mesmo que a v2 (teste de equivalência em 20 combinações de período × filtro de cidades, mais a comparação com a v1),
somando em JavaScript o que a v2 pedia em consultas separadas. Só a ordem entre itens **empatados** pode variar (a v1 também não a define).

Limites do D1 (documentação da Cloudflare, https://developers.cloudflare.com/d1/platform/pricing/, consultada em 01/12/2026): **plano gratuito = 5 milhões de linhas
lidas por dia, e ao atingir o limite as consultas ao D1 param até o dia seguinte**; Workers Paid = 25 bilhões de linhas lidas por mês incluídos. O plano contratado só
a conta da Cloudflare informa. Cenários completos em `node worker/superacao-analytics/estimar-custo-d1.js`; resumo: no plano gratuito, a v2 comporta cerca de 32 aberturas
do painel por dia no período de 30 dias, a v1 cerca de 71 e a v2.1 cerca de 178; a reconstrução de 52 semanas (`atualizar-uso.js --reconstruir`) custaria ~11 milhões de linhas na v1,
~25 milhões na v2 e ~4,5 milhões na v2.1.

## Plano de rollback (voltar para a v1 em menos de 2 minutos)

A mudança é **somente de leitura**: nenhum evento, tabela, índice, Secret ou configuração é alterado. Voltar atrás não perde nem corrompe dado algum.

1. **Antes de publicar:** no editor da Cloudflare (Workers & Pages → `superacao-analytics` → Edit code), copie o código atual para um arquivo (`publicado.js`)
   e rode `node worker/superacao-analytics/conferir-codigo-publicado.js publicado.js`: precisa dar **IGUAIS** (ignora fim de linha e espaços no fim). Se houver diferença, pare e avise: este repositório
   deixou de ser a referência de rollback.
2. **Publicar** (Deploy). A Cloudflare costuma guardar o histórico de publicações (*Deployments → Rollback*, se estiver disponível na conta);
   a cópia da v1 deste repositório é a garantia independente, que não depende disso.
3. **Teste de fumaça** (sem imprimir a chave): abrir o painel, escolher 30 dias, conferir (a) que a aba Visão geral carrega, (b) que a nota de "Cliques
   por origem" diz "Todos os cliques do período" (v2/v2.1) e (c) que a preparação deixa de ter "mínimo". Trocar de bloco e conferir o aviso de
   cliques sem município nos rankings.
4. **Voltar atrás, se algo estranho aparecer:** colar `index.v1-producao.js` e Deploy (ou Deployments → Rollback, se disponível). O painel já funciona com a v1: as roscas voltam a
   aparecer rotuladas como amostra, a preparação volta a ter "mínimo" e os rankings por bloco voltam ao aviso "dados gerais do portal".
   (Testado: a bateria de 80 combinações do painel passa com a v1, 1.040 verificações, e com a v2, 1.092.)
5. **Depois do rollback:** nada a limpar. O `dados/uso-semanal.json` só ganha os campos novos quando a v2 responde; com a v1 eles simplesmente não são gravados
   (testado) e as semanas já gravadas continuam válidas.

Sinais para voltar atrás: o painel mostrando "não carregou", `/dash` respondendo erro, tempo de resposta muito maior que o normal (hoje: mediana ~270 ms) ou
aviso de limite de leitura do D1.

## Como publicar (SOMENTE com autorização expressa, depois de revisar)

1. Cloudflare → Workers & Pages → `superacao-analytics` → **Edit code**.
2. Conferir o código atual contra `index.v1-producao.js` (passo 1 do plano de rollback acima).
3. Colar o `index.v2.1-otimizada.js` (recomendado) ou o `index.js` e **Deploy**. Não mexer em Secrets (`PAINEL_CHAVE`) nem no banco.
4. Conferir no painel (aba Visão geral, "Cliques por origem"): a nota deve dizer "Todos os cliques do período" e a soma de cada rosca
   igual ao KPI; a preparação deixa de ter "mínimo".
5. Para voltar atrás: colar `index.v1-producao.js` e **Deploy**. O painel funciona com as duas versões (com a v1, as roscas
   aparecem rotuladas como amostra).

O painel já está preparado para as duas versões, então a ordem de publicação não importa.
