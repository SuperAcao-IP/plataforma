# Contagem de cursos presenciais no painel

Regra adotada na revisão do painel de 01/12/2026. Vale para a Visão geral (Comparativo dos blocos, tabela por município,
KPI "Cursos no portal"), para a aba Vazios do catálogo e para o texto de "Copiar resumo".

## Unidade de contagem

**Uma oferta = município + título + origem** (origem = a fonte do curso: Senac, Senai, Cadastro do programa, etc.).

| Situação | Como conta |
|---|---|
| A mesma oferta repetida no mesmo município (turmas "2026A/2026B", grafias do nome do município) | 1 oferta |
| O mesmo curso em municípios diferentes | 1 oferta em cada município |
| O mesmo título em origens diferentes, no mesmo município | 2 ofertas (a origem faz parte da unidade) |
| Curso online | Não entra na contagem de presenciais; vale para todos os blocos e é contado à parte |
| Curso híbrido | Conta como presencial (mesmo critério do portal) |

## Duas métricas, que não se misturam

- **Ofertas presenciais** de um bloco = soma, por município do bloco, das ofertas do município. A soma dos três blocos é o total de ofertas do programa.
- **Cursos presenciais distintos** de um bloco = título + origem, contados **uma vez** no conjunto de municípios do bloco. Um curso oferecido em municípios de mais de um bloco entra nos distintos de cada um; por isso a **soma** dos distintos dos blocos pode ser maior que os distintos **do programa** (linha "Programa", que conta cada curso uma vez).

## Oferta atual × histórico

| | Oferta atual | Histórico |
|---|---|---|
| Arquivo | `dados/oferta-atual.json` | `dados/historico-cursos.json` |
| O que representa | Onde cada curso está sendo oferecido **hoje** (retrato da semana) | Todos os cursos que já passaram pelo portal e **todos os municípios em que já estiveram** (acumulado) |
| Como muda | É refeito toda semana; curso que saiu de um município some do arquivo | Só cresce: nada é apagado |
| Onde aparece | Visão geral, Comparativo, KPI "Cursos no portal", Vazios do catálogo | Aba Histórico (coluna "Já esteve em"), KPIs "já passaram" |

O robô "Histórico de cursos" (domingo) gera os dois a partir das mesmas linhas do retrato, e a aba Vazios (`cobertura.json`)
usa a mesma regra: a soma, por município, dos cursos da aba Vazios é igual às ofertas do município.

Se `dados/oferta-atual.json` ainda não existir, o painel usa o histórico acumulado e diz isso na tela
("a oferta atual por município ainda não foi gerada").

Para gerar só esse arquivo, sem tocar em nenhum histórico: `node scripts/atualizar-historico.js --so-oferta-atual`.

## Grafia dos municípios

Os nomes são comparados sem acento, sem maiúsculas e com qualquer apóstrofo (`'`, `´`, `` ` ``, `’`) igual. Se batem com um
município de `dados/municipios.js`, valem pela grafia oficial (ex.: "Santa Bárbara d´Oeste" → "Santa Bárbara d'Oeste").
Cidades vizinhas fora do programa ficam como vieram. No histórico existente só a grafia é corrigida (e duplicatas de
grafia são juntadas); nenhum município nem semana é apagado.

## Teste

`node scripts/testar-oferta-atual.js` (sem rede) cobre: oferta repetida, municípios diferentes, origens diferentes,
blocos diferentes (soma dos distintos × distintos do programa), online/híbrido, grafia canônica, preservação do histórico
e igualdade com a cobertura. `node scripts/testar-oferta-atual.js --real` repete a comparação com as linhas reais de hoje (usa a rede).
