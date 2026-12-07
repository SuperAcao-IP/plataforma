# Cardápio de Oportunidades (SuperAção SP) · regras do projeto

Plataforma desenvolvida pela equipe da FGV Projetos para ampliar e facilitar o acesso de agentes a vagas de qualificação e emprego. Reúne em um só portal cursos (online e presenciais) e vagas de trabalho (remotas, híbridas e presenciais), organizados por município.

O README descreve o site e os robôs. Este arquivo guarda o que não está lá: como contar, onde estão as regras de verdade e como trabalhar aqui. Contato técnico e de negócio do projeto: a definir pela equipe.

## 1. Escopo e tipos de oportunidade
- **Blocos de municípios** (fonte única: `dados/blocos.js`): Bloco Piloto (8 municípios), Bloco 2 (12) e Bloco 3 (27). Cursos online e vagas remotas valem para todos os blocos.

| Tipo | Tem município? | Observação |
|---|---|---|
| Curso online | Não | Vale para todos. Não dá para separar por bloco. |
| Curso presencial | Sim | Pode ser oferecido em mais de um município do bloco. |
| Vaga remota | Não | Acessível a todos os municípios. |
| Vaga híbrida | Sim | Vinculada à localização da vaga. |
| Vaga presencial | Sim | |
| Jovem Aprendiz | Sim | Conta como curso, venha de onde vier (regra 3.1). |

## 2. Como o trabalho flui
- **Só o repositório oficial (SuperAcao-IP/plataforma) roda os robôs.** O areateste só espelha os dados (workflow "Espelhar do oficial"; `dados/`, `dados.json` e `robo-vagas/` vêm de lá). Os robôs do areateste estão desligados.
- **Ambientes:** oficial em https://superacao-ip.github.io/plataforma/ e areateste em https://superacao-ip.github.io/areateste/. Site estático (HTML, CSS e JavaScript, sem build); para rodar local, `python -m http.server 8000` na raiz. Robôs em Node nas GitHub Actions.
- **Mudança de código:** branch no oficial, pull request, mescla (squash) **só quando a usuária pedir por escrito** ("mescle o #N"; sem isso o Claude Code bloqueia o comando), e depois o mesmo arquivo é copiado ao areateste num commit "Mesmo código do oficial: ...". Nada vai direto para a main. Nunca editar à mão dados gerados pelos robôs.
- **E-mail do resumo semanal:** sai **uma vez, na segunda às 9h** (Brasília), pelo feed `dados/resumo-semanal.xml` lido pelo Power Automate. O workflow não monta de novo se o feed já tem resumo das últimas 20 h. Detalhes em `docs/EMAIL-SEMANAL.md`. Não criar nada que publique um segundo item no feed.
- **Robô de vagas:** Gupy, Catho, InfoJobs e vagas.com rodam no GitHub; LinkedIn e Indeed rodam no computador da usuária, **toda segunda às 7h30** (tarefa do Windows, clone em `C:\Users\luiza.campello\plataforma-senac`). O relatório dos robôs sai **segunda às 8h30**, depois do LinkedIn/Indeed, e mostra o que falhou. Vagas dessas duas fontes só entram nas contagens depois da execução. Senac é coletado no computador no domingo às 8h.
- Relatórios feitos aqui (parágrafos por bloco, planilhas) ficam em `C:\Users\luiza.campello\Documents\`, não no repositório.

## 3. Regras de contagem (valem para qualquer número citado)
1. **Jovem Aprendiz é curso, venha de onde vier.** Os programas do cadastro (CIEE, ESPRO, Uirapuru, NUBE...) e as vagas de aprendiz do robô (Gupy, InfoJobs...) somam-se como ofertas de curso presencial, na área "Jovem Aprendiz (14 a 24 anos)". Entram nas ofertas, nas áreas e, nas instituições, como "plataformas de emprego, com vagas de Jovem Aprendiz". Em `js/areas.js`, Jovem Aprendiz é a **primeira** área na ordem das vagas: qualquer "aprendiz" no título vai para ela.
2. **Vagas de trabalho = tudo menos Jovem Aprendiz.** Para não contar duas vezes, as vagas de aprendiz saem das contagens de vagas.
3. **Curso diferente e oferta, sempre dizer qual:** *curso diferente* é o curso contado uma vez; *oferta* é o curso contado em cada município onde aparece (1 curso em 3 municípios = 1 curso diferente e 3 ofertas). Cada município listado é uma turma/unidade na própria cidade, não um curso que "atende" vários. Evitar "cursos únicos" (parece um curso só). **Nunca escrever "por município" ao lado de um total**: escrever "somando todos os municípios".
4. **Cursos online não têm município:** valem para todos e ficam fora das contagens de bloco. Trampolim SP e Sebrae SP online entram só nos números gerais.
5. **Acumulado e "hoje".** Acumulado: tudo o que já passou pelo portal desde o início do histórico, cada item contado uma vez. "Hoje": o último retrato do histórico (campo `atualizado`, sempre um domingo); citar a data quando falar dele.
6. **Janela do histórico:** cursos desde 02/09/2026, vagas desde 19/11/2026. Todo acumulado cita a janela; o de vagas é bem mais curto e não é o total desde o início do programa.
7. **Instituições, agrupar:** Senac* (inclui "SENAC - Faccini" etc.), SENAI*, Fundo Social e FUSSP (inclui Carreta) como uma só, Praça da Cidadania, Trampolim SP, Fundação Bradesco, Sebrae (SP e variações), Cate (todas as variações), Aprenda Mais (com e sem ponto); o resto vira "outras". Em vagas, plataformas de emprego = Gupy, InfoJobs, Catho e vagas.com (as três últimas juntas como "outras plataformas" quando fizer sentido).
8. **Limite de vagas:** o portal mostra no máximo as 25 melhores por município. Município com 25 está no teto, não tem exatamente 25 (e não explicar isso nos relatórios). A mesma vaga pode valer em mais de um município do bloco: o total único é menor que a soma por município.
9. **Remotas e híbridas:** campo `modalidade` de `dados/vagas-robo.json`. Remotas valem para todos os municípios; híbridas contam no município da vaga (para um bloco, só as dos municípios dele).
10. **"Áreas sem oferta" (cursos presenciais) comparam com as áreas de CURSO**: as 13 áreas da lista `areasParaCursos()` em `js/areas.js`, sem "Outros". Limpeza e Conservação, Segurança e Portaria e Atendimento e Vendas só existem para vagas e **nunca** entram nessa frase. Dizer se é no acumulado ou hoje.
11. **Antes de citar um número, recalcular** com os dados do repositório; não reaproveitar de memória ou de relatório anterior, e **não gravar neste arquivo números de período** (eles mudam a cada retrato).

## 4. Onde estão as regras de verdade (não copiar para outro lugar)
| O quê | Onde |
|---|---|
| Blocos e seus municípios | `dados/blocos.js` (nomes iguais aos de `dados/municipios.js`) |
| Áreas e palavras-chave, para cursos e para vagas | `js/areas.js` (`classificar`/`areaDoCurso` para cursos; `classificarVaga`/`areaDaVaga` para vagas) |
| Histórico acumulado | `dados/historico-cursos.json` e `dados/historico-vagas.json` |
| Quem monta o histórico | `scripts/atualizar-historico.js` |
| Vagas mostradas no portal (modalidade, município) | `dados/vagas-robo.json` |
| Lista completa de áreas do portal | `dados/cobertura.json` → `areas` |

- **Comparar municípios sem acento e sem pontuação**: o histórico escreve "Santa Bárbara d´Oeste" (acento agudo) e `dados/blocos.js` escreve "d'Oeste".
- O histórico junta cursos pela chave fonte + título + modalidade; o `inst` mostrado é o da última unidade vista (Senac e Senai em vários municípios = unidades diferentes).
- O histórico de **vagas** usa o classificador de **vagas** (`areaDaVaga`), o mesmo do portal. Não usar o de cursos para vagas.
- **Mudou palavra-chave de área?** O histórico só atualiza a área de um item quando ele reaparece. Rodar também um script que reclassifica `area` de todos os itens já gravados (preservar CRLF e o formato de uma linha por item) e conferir que "Outros" caiu.
- Fontes de cursos: Aprenda Mais (MEC), SENAI, Senac, Mundi/IFSul, Sebrae SP, +IFMG, Cate (Prefeitura de SP), Trampolim SP, Fundo Social/FUSSP, Praça da Cidadania, Fundação Bradesco, GCursos, Enap, Receita Federal, entre outras. Fontes de vagas: Gupy, InfoJobs, Catho, vagas.com, Trampolim SP, e LinkedIn e Indeed pelo robô local.

## 5. Relatórios por bloco
- **Texto corrido**, sem tabelas nem listas, em parágrafos: (1) cursos online e vagas remotas; (2) cursos presenciais; (3) vagas presenciais; (4) observação final (o Cardápio mostra só uma parcela do que se consegue reunir, por fontes automáticas e filtros do programa, então os números descrevem o que o portal mostrou).
- Abrir com "foram disponibilizados". Usar "respectivamente" em pares de números. Percentuais com uma casa decimal.
- Citar a data do retrato ao falar do atual. Acumulado e atual lado a lado quando a usuária pedir; não é obrigatório.
- Não citar plataformas pequenas uma a uma (agrupar em "outras plataformas"); ao listar municípios com poucos números, o menor vem por último.
- Antes de entregar, **conferir que as somas fecham** (instituições, áreas, municípios e totais) e apontar divergências em vez de escondê-las. A cada correção pedida, devolver o **texto completo**, não só o trecho.
- Idioma: português do Brasil.

## 6. Convenções
- Dados pessoais de agentes não aparecem em relatórios nem em exemplos; o resumo e o feed só trazem números agregados.
- Ao terminar uma tarefa: dizer o que foi mesclado e o que ficou pendente, e o que mudou nos números por causa de regra nova (por exemplo, reclassificação de área).
