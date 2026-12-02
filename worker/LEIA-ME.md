# Servidor de estatísticas (Worker `superacao-analytics`)

Recebe os eventos de uso do portal e guarda numa tabela do banco D1 (`eventos`). O painel e os robôs leem os números por ele. Fica na conta da Cloudflare **beatrizgribas**, mas o código vive aqui: toda mudança passa por esta pasta antes de ir para a Cloudflare.

| Arquivo | O que é |
| --- | --- |
| `index.js` | O código do Worker, exatamente o que está publicado na Cloudflare |
| `schema.sql` | Comandos do banco: conferência dos índices `idx_ts` e `idx_ev_ts` (já existiam) e a tabela `consumo` |

## Rotas

| Rota | Quem usa | O que faz |
| --- | --- | --- |
| `POST /ev` | portal (`js/analytics.js`) | Grava um evento. Aceita `t` (hora original, até 7 dias atrás) para eventos reenviados |
| `GET /dash?k=CHAVE&dias=N` | painel, até a fase 4 | Totais dos últimos N dias, no máximo 90 |
| `GET /export?k=CHAVE&dia=AAAA-MM-DD` | robô diário (`scripts/atualizar-uso-diario.js`) | Números somados de um dia já terminado, no horário de Brasília |
| `GET /saude?k=CHAVE` | qualquer pessoa da equipe com a chave | Linhas lidas hoje e se a trava está ativa |

## Respostas de erro

Todas têm o cabeçalho CORS, então o navegador mostra o motivo em vez de "Failed to fetch".

| Status | `erro` | Quando |
| --- | --- | --- |
| 401 | (texto `nao autorizado`) | Chave errada |
| 503 | `limite_preventivo` | O Worker já leu mais de 3 milhões de linhas no dia. `/dash` e `/export` param; `/ev` continua gravando |
| 503 | `limite_diario` | O banco bateu no limite gratuito da Cloudflare (5 milhões de linhas lidas por dia). Volta às 21h |
| 503 | `banco_indisponivel` | Outro erro do banco |
| 400 | `dia_invalido` / `dia_incompleto` | `/export` com data errada, ou com o dia de hoje (que ainda não terminou) |
| 410 | `desligado` | `/dash` depois da fase 4 |

## Ajustes no topo do `index.js`

- `LIMITE_PREVENTIVO = 3000000`: linhas lidas por dia a partir das quais as consultas param. Deixa 2 milhões de folga para a gravação de eventos.
- `DASH_MAX_DIAS = 90`: período máximo do `/dash`.
- `DASH_DESLIGADO = false`: mudar para `true` na fase 4, quando o painel passar a ler `dados/uso-diario.json`.

## Como publicar uma mudança

1. Altere o `index.js` aqui no repositório (de preferência por pull request).
2. Na Cloudflare: **Workers & Pages → superacao-analytics → Edit code**.
3. Selecione todo o conteúdo do arquivo principal, apague, cole o `index.js` desta pasta e clique em **Deploy**.
4. Confira `https://superacao-analytics.beatrizgribas.workers.dev/saude?k=CHAVE`.

## Como voltar para a versão anterior

Na Cloudflare: **Workers & Pages → superacao-analytics → Deployments** (ou **Versions**). Escolha a versão anterior e use **Rollback** (ou **Deploy** nela). O banco não muda.

Para desfazer a trava: no console do D1, `DROP TABLE consumo;` (o Worker segue funcionando sem ela, só sem a trava). Os índices `idx_ts` e `idx_ev_ts` já existiam antes da versão 2 e devem ficar.

## Regras

- Nenhuma rota lê a tabela inteira: toda consulta filtra por `ts`. As que agrupam por evento usam `INDEXED BY idx_ts`, porque sem isso o banco escolhe percorrer o `idx_ev_ts` inteiro. Não apague o `idx_ts`: sem ele essas consultas dão erro.
- Consultas ao vivo cobrem no máximo 90 dias. Período maior vem do arquivo diário.
- Antes de criar uma rota ou um robô que faz muitas chamadas, estime as linhas lidas (o painel da Cloudflare mostra "Rows read" por dia).
