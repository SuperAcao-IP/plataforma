# Worker `superacao-analytics` · versão 2 (proposta, NÃO publicada)

Esta pasta guarda a proposta de nova versão do servidor de estatísticas do painel. **Nada aqui é publicado pelo GitHub**:
o Worker em produção só muda quando alguém colar o `index.js` na Cloudflare, com autorização expressa.

| Arquivo | O que é |
|---|---|
| `index.v1-producao.js` | Cópia do código que está em produção (colado pela equipe em 01/12/2026). Serve para comparar e para voltar atrás. |
| `index.js` | Versão 2 proposta. |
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

Custo: o `/dash` passa de 5 para 11 consultas ao D1 (leituras com `GROUP BY` sobre `eventos`, poucas linhas de resultado).
O painel chama o `/dash` ao abrir, ao trocar de período ou de bloco e ao clicar em Atualizar (travado por 3 s).

## Testes

```
node --no-warnings worker/superacao-analytics/testar-worker.js
```
58 testes: retrocompatibilidade com a v1, chave, totais por origem × eventos, preparação, fonte suja, `manual_itens`,
cliques sem município, filtro por cidades (blocos disjuntos, resto do portal inteiro), injeção de SQL, limite de 60 cidades,
período, `/ev` (grava, recusa evento desconhecido e origem estranha), desempenho.

## Como publicar (SOMENTE com autorização expressa, depois de revisar)

1. Cloudflare → Workers & Pages → `superacao-analytics` → **Edit code**.
2. Guardar o código atual (já está em `index.v1-producao.js`).
3. Colar o `index.js` e **Deploy**. Não mexer em Secrets (`PAINEL_CHAVE`) nem no banco.
4. Conferir no painel (aba Visão geral, "Cliques por origem"): a nota deve dizer "Todos os cliques do período" e a soma de cada rosca
   igual ao KPI; a preparação deixa de ter "mínimo".
5. Para voltar atrás: colar `index.v1-producao.js` e **Deploy**. O painel funciona com as duas versões (com a v1, as roscas
   aparecem rotuladas como amostra).

O painel já está preparado para as duas versões, então a ordem de publicação não importa.
