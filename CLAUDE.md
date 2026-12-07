# SuperAção SP · regras do projeto para quem mexe nos dados e nos relatórios

O README descreve o site e os robôs. Este arquivo guarda o que não está lá: como contar, onde estão as regras de verdade e como trabalhar aqui.

## 1. Como o trabalho flui
- **Só o repositório oficial (SuperAcao-IP/plataforma) roda os robôs.** O areateste só espelha os dados (workflow "Espelhar do oficial"; `dados/`, `dados.json` e `robo-vagas/` vêm de lá). Os robôs do areateste estão desligados.
- **Mudança de código:** branch no oficial, pull request, mescla (squash) **só quando a usuária pedir ou autorizar**, e depois o mesmo arquivo é copiado ao areateste num commit "Mesmo código do oficial: ...". Nunca editar dados gerados à mão: eles são refeitos pelos robôs.
- **E-mail do resumo semanal:** sai **uma vez, na segunda às 9h** (Brasília), pelo feed `dados/resumo-semanal.xml` lido pelo Power Automate. O workflow não monta de novo se o feed já tem resumo das últimas 20 h. Detalhes em `docs/EMAIL-SEMANAL.md`. Não criar nada que publique um segundo item no feed.
- Tarefas do Windows no computador da usuária (Senac domingo 8h, LinkedIn/Indeed e relatório dos robôs segunda 9h30) rodam a partir de `C:\Users\luiza.campello\plataforma-senac` (clone do oficial).
- Relatórios feitos aqui (parágrafos por bloco, planilhas) ficam em `C:\Users\luiza.campello\Documents\`, não no repositório.

## 2. Onde estão as regras de verdade (não copiar para outro lugar)
| O quê | Onde |
|---|---|
| Blocos (Piloto, 2, 3) e seus municípios | `dados/blocos.js` (fonte única; nomes iguais aos de `dados/municipios.js`) |
| Áreas e palavras-chave, para cursos e para vagas | `js/areas.js` (`classificar`/`areaDoCurso` para cursos; `classificarVaga`/`areaDaVaga` para vagas) |
| Histórico acumulado | `dados/historico-cursos.json` (desde 02/09/2026) e `dados/historico-vagas.json` (desde 19/11/2026) |
| Quem monta o histórico | `scripts/atualizar-historico.js` |
| Lista das 17 áreas do portal | `dados/cobertura.json` → `areas` |
| Vagas mostradas no portal (modalidade, município) | `dados/vagas-robo.json` |

- **Comparar municípios sem acento e sem pontuação**: o histórico escreve "Santa Bárbara d´Oeste" (com acento agudo) e `dados/blocos.js` escreve "d'Oeste".
- **Mudou palavra-chave de área?** O histórico só atualiza a área de um item quando ele reaparece. Rodar também um script que reclassifica `area` de todos os itens já gravados (preservar CRLF e o formato de uma linha por item) e conferir que "Outros" caiu.
- O histórico de **vagas** usa o classificador de **vagas** (`areaDaVaga`), o mesmo do portal. Não usar o de cursos para vagas.

## 3. Regras de contagem (valem para qualquer número que for citado)
1. **Jovem Aprendiz é curso, venha de onde vier.** Os programas do cadastro (CIEE, ESPRO, Uirapuru, NUBE...) e as vagas de aprendiz do robô (Gupy, InfoJobs...) somam-se como ofertas de curso presencial, na área "Jovem Aprendiz (14 a 24 anos)". Não separar nem explicar a diferença no texto. Em `js/areas.js`, Jovem Aprendiz é a **primeira** área na ordem das vagas: qualquer "aprendiz" no título vai para ela.
2. **Vagas de trabalho = tudo menos Jovem Aprendiz.** Para não contar duas vezes, as vagas de aprendiz saem das contagens de vagas.
3. **Dois jeitos de contar curso, sempre dizer qual:** *cursos únicos* (um por nome) e *ofertas por município* (o mesmo curso em dois municípios conta uma vez em cada). Cada município listado é uma turma/unidade na própria cidade, e não um curso que "atende" vários. O histórico junta cursos pela chave fonte + título + modalidade; o `inst` mostrado é o da última unidade vista (Senac e Senai em vários municípios = unidades diferentes).
4. **Cursos online não têm município:** valem para todos e ficam fora das contagens de bloco. Trampolim SP e Sebrae SP online entram só nos números gerais.
5. **"Hoje" é o último retrato do histórico** (campo `atualizado`, sempre um domingo). Citar a data no texto. Acumulado: cursos desde 02/09/2026, vagas desde 19/11/2026. Dizer a janela quando misturar as duas.
6. **Instituições, agrupar:** Senac*, Senai*, FUSSP / Fundo Social (inclui Carreta), Praça da Cidadania, Trampolim SP, Fundação Bradesco; o resto vira "outras". Em vagas, plataformas de emprego = Gupy, InfoJobs, Catho, vagas.com (as três últimas juntas como "outras plataformas" quando fizer sentido).
7. **Vagas:** o portal mostra no máximo as 25 melhores por município (não explicar isso no relatório; é só a causa de vários municípios empatarem em 25). A mesma vaga pode valer em mais de um município do bloco: o total único é menor que a soma por município.
8. **Remotas e híbridas:** campo `modalidade` de `dados/vagas-robo.json`. Remotas valem para todos os municípios; híbridas contam no município da vaga (para um bloco, só as híbridas dos municípios dele).
9. **"Áreas sem oferta" (cursos presenciais) comparam com as áreas de CURSO**: as 13 áreas da lista `areasParaCursos()` em `js/areas.js`, sem "Outros". Limpeza e Conservação, Segurança e Portaria e Atendimento e Vendas só existem para vagas e **nunca** entram nessa frase. Dizer se é no acumulado ou hoje.
10. **Antes de citar um número**, recalcular com os dados do repositório; nunca reaproveitar de memória ou de relatório anterior.

## 4. Estilo dos relatórios por bloco
- Parágrafos corridos em português, na ordem: cursos online e remotas, cursos presenciais, vagas, observação final.
- Não citar plataformas pequenas uma a uma (agrupar em "outras plataformas"); não explicar o limite de 25; citar a data do retrato; ao listar municípios, o de menor número por último.
- Percentuais com uma casa decimal e total da mesma base do texto (cursos + vagas de aprendiz).
- Observação final: o Cardápio mostra só uma parcela do que se consegue reunir (fontes automáticas, filtros do programa), então os números descrevem o que o portal mostrou.

## 5. Antes de dar uma tarefa por terminada
- Rodou a conta com os dados atuais e conferiu totais (a soma por área e por instituição tem de bater com o total do texto).
- Mudanças de código passaram por PR no oficial e foram copiadas ao areateste; o que não foi mesclado está dito.
- Ficou claro para a usuária o que mudou nos números por causa de regra nova (por exemplo, reclassificação de área).
