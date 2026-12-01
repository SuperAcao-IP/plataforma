# Auditoria com dados reais · 01/12/2026 (somente leitura)

Executada pelo workflow "Auditoria com dados reais (somente leitura)" (`scripts/auditar-dados-reais.js`), que usa o Secret `PAINEL_CHAVE`.
Leituras: 21 chamadas `GET /dash` ao Worker **em produção (v1)** e 1 leitura da planilha de acessos. Nada foi gravado, migrado ou reclassificado.
O repositório é público: o log e o artefato trazem só números agregados (sem chave, e-mail, sessão nem contagem por município de pessoas).

## O que foi possível e o que não foi

| Pedido | Situação |
|---|---|
| Dados reais em modo somente leitura | **Feito** (`/dash` da v1 e planilha de acessos). |
| Comparar Worker atual × v2 nos 4 períodos | **Parcial.** A v2 não pode rodar sobre o D1 real: o único acesso autorizado é a chave do painel, que só alcança o `/dash` da v1. A comparação foi feita (a) sobre dados reais da v1, medindo exatamente o que a v2 corrige, e (b) v1 × v2 × v2.1 sobre um banco de teste do **tamanho real** (50 mil eventos). |
| Totais por origem, preparação, cliques manuais, sem município | **Não verificáveis com a v1** (ela não devolve esses números). Conferência pronta para quem tem acesso ao D1: `auditoria-real-30d.sql` e `auditoria-real-365d.sql` (só SELECT). |
| Rankings por bloco × contagem independente | **Idem.** A v1 não devolve cidade nos rankings. Mesmos arquivos SQL. |
| Impacto das 11 consultas ao D1 | **Estimado** com o volume real (pior caso, sem índice). Linhas lidas reais exigem o console do D1. |
| Rollback | **Documentado e ensaiado** (README, "Plano de rollback"). |

## Resultados reais (Worker em produção, v1)

| | 7 dias | 30 dias | 90 dias | 365 dias |
|---|---|---|---|---|
| Eventos na janela | 4.712 | 14.074 | 42.404 | 50.443 |
| Cliques em cursos (sem preparação) | 426 | 1.499 | 4.547 | 5.262 |
| Quanto a lista "mais clicados" captura | 157 (37%) | 627 (42%) | 1.894 (42%) | 2.162 (41%) |
| Cliques em vagas | 142 | 222 | 689 | 901 |
| Quanto a lista captura | 83 (58%) | 106 (48%) | 429 (62%) | 574 (64%) |
| **Preparação vista na lista** | 57 | 57 | **0** | **0** |
| Cliques de origem "manual" na lista | 36% | 56% | 46% | 42% |
| Municípios devolvidos (todos do programa) | 41 | 45 | 47 | 47 |
| Latência real do `/dash` (5 chamadas) | mediana 265 ms | 271 ms | 303 ms | 336 ms |

Consistência da v1: total por evento cresce de 7 → 30 → 90 → 365 dias nos 16 tipos de evento; sessões ≤ total; chave errada → HTTP 401.

### Achados reais
1. **A rosca é amostra de verdade.** As listas capturam 37% a 64% dos cliques; os KPIs usam o total. Confirma o diagnóstico das 32 divergências.
2. **Defeito real em produção hoje:** a preparação para o trabalho **some** da lista em 90 e 365 dias (57 → 0). Nesses períodos o KPI "Preparação" mostra
   0 (deveria mostrar pelo menos 57) e o KPI "Cliques em cursos" deixa de descontá-la (superestima em pelo menos 57). O Worker v2 corrige com `preparacao_total`.
3. **Origem "manual" é 36% a 56% dos cliques listados.** A reclassificação pelo nome do curso (já existente no painel) pesa muito; a v2 entrega `manual_itens` para
   fazê-la sobre o total e não sobre a amostra.
4. **Nenhuma origem fora da lista conhecida** apareceu nas listas reais (a limpeza de `fonte` suja da v2 fica como proteção; o caso "Fortaleza/CE" visto antes não reapareceu nesta amostra).
5. **Municípios:** 47 em 90 e 365 dias, nenhum fora do programa; todas as consultas de município têm cidade; o limite de 50 não corta (47 < 50).
6. **Latência:** 265 a 336 ms de mediana (máx. 766 ms na primeira chamada).

### Planilha de acessos (conferência das mudanças da Etapa 2)
- 353 pessoas (todas com e-mail reconhecido) e 357 logins. Cabeçalhos reais: `email, primeiro_acesso, ultimo_acesso, acessos, municipio, bloco`
  (o Apps Script já os normaliza; a leitura sem distinção de maiúsculas fica como proteção). Todas as colunas são reconhecidas.
- Classificação: em algum bloco 323 (Piloto 105, Bloco 2 161, Bloco 3 57); **fora dos blocos 30**; sem município 0.
- Janelas de 7 e 30 dias corridos: hoje a regra nova e a antiga dão o mesmo número (259 ativas, 19 novas), pois ninguém está exatamente no limite.
- A planilha tem coluna `bloco` própria. Rótulos reais: "Piloto", "Bloco 2", "bloco 3", "bloco 2" (caixa diferente), "Administrativo" (15) e vazio (12).
  Confronto com o bloco calculado pelo município: **335 iguais, 0 divergentes entre blocos**; 3 pessoas têm bloco na planilha mas município não reconhecido
  nos blocos (provável grafia do município); os 15 "Administrativo" não têm município de bloco, então não entram na contagem dos blocos no painel.

## Custo no D1 (11 consultas × volume real)

Pior caso (sem índice em `ts`): linhas lidas = leituras da tabela × linhas da janela.

| Versão | Leituras por chamada | 30 dias | 365 dias |
|---|---|---|---|
| v1 (produção) | 5 | 70.370 | 252.215 |
| v2 | 11 | 154.814 | 554.873 |
| v2.1 | 2 | 28.148 | 100.886 |

**Risco:** a v2 mais que dobra as linhas lidas da v1. Com crescimento do uso, em planos com teto diário de leitura (o plano gratuito do D1 tem um; confira o valor
atual na Cloudflare) poucas aberturas do painel em 365 dias bastariam para esgotá-lo. A v2.1 devolve a **mesma resposta** (25 verificações de equivalência em 20 combinações
de período × filtro) lendo a tabela 2 vezes, ficando abaixo da própria v1.

## Limitações e riscos
- A v2/v2.1 **ainda não rodaram sobre o D1 real.** Falta executar os dois arquivos SQL (só SELECT) e ver "ok" nas linhas de conferência. É barato (uma leitura da janela de cada período).
- Não foi possível verificar índices nem as linhas realmente lidas no D1 (exige acesso ao banco).
- Eventos de teste sintéticos exercitam o código, mas não os padrões reais de `fonte`, `item` e `cidade`.
- Itens empatados podem aparecer em ordem diferente na v2.1 (a v1 também não define).

## Recomendação
**Publicar a v2.1, não a v2, e só depois de:** (1) rodar `auditoria-real-30d.sql` e `auditoria-real-365d.sql` no D1 e ver "ok" em todas as linhas de conferência;
(2) conferir o plano do D1; (3) ter o rollback (README) à mão. Risco residual: baixo (mudança só de leitura, retrocompatível, reversível em minutos, painel já testado com as duas versões).
A publicação continua dependendo de autorização expressa.
