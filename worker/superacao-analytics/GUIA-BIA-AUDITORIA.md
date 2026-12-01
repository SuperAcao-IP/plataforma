# Guia da Bia · Auditoria final do painel SuperAção (passo a passo)

Este guia é só para **olhar e conferir**. Você não vai mudar nada no banco de dados, no painel nem no Worker. Quem decide se algo será publicado é a Luiza, depois de receber o que você enviar.

**Tempo estimado:** de 40 minutos a 1 hora.
**O que você vai fazer:** (A) rodar 4 consultas de leitura no banco D1 e guardar os resultados; (B) anotar o plano e o consumo do D1 na Cloudflare, com prints; (C) mandar tudo de volta.

---

## 0. Regras de segurança (leia antes de começar)

1. **Só cole o conteúdo dos 4 arquivos `.sql` que estão neste guia.** Eles têm uma única consulta, do tipo `SELECT` (só leitura). Não escreva nem altere consultas.
2. **Nunca clique** em botões como *Delete*, *Drop*, *Restore*, *Time Travel*, *Migrate*, *Import*, *Rename* ou *Create* no banco. Você não vai usar nada disso.
3. **Não faça deploy, merge nem publicação.** Você também não vai mexer em código nem em configurações.
4. **Ninguém vai pedir sua senha, token ou chave.** Se alguém pedir, não envie.
5. Nos prints, **corte ou cubra o seu e-mail e o nome da conta** que aparecem no canto da tela da Cloudflare, se quiser.
6. **Se aparecer qualquer erro ou algo estranho, pare** e mande um print para a Luiza. Não tente consertar.

---

## PARTE A · Auditoria do banco D1

### A1. Baixar os arquivos (uma vez)

1. Abra este endereço no navegador (você não precisa de conta no GitHub; o repositório é público):
   `https://github.com/SuperAcao-IP/plataforma/archive/refs/heads/painel-etapa6-auditoria-real.zip`
2. O navegador vai baixar um arquivo `.zip`. Abra a pasta de Downloads, clique com o botão direito no arquivo e escolha **Extrair tudo…**.
3. Dentro da pasta extraída (`plataforma-painel-etapa6-auditoria-real`), abra `worker` → `superacao-analytics`. Os arquivos que você vai usar estão aqui:

| Arquivo | Para quê |
|---|---|
| `auditoria-real-7d.sql` | consulta dos últimos 7 dias |
| `auditoria-real-30d.sql` | consulta dos últimos 30 dias |
| `auditoria-real-90d.sql` | consulta dos últimos 90 dias |
| `auditoria-real-365d.sql` | consulta dos últimos 365 dias |
| `verificar-resultado-sql.js` | conferência automática dos resultados (opcional, ver A6) |
| `INSTRUCOES-AUDITORIA-SQL.md` | versão técnica das instruções (você não precisa dela) |

> Para abrir um `.sql`: clique com o botão direito → **Abrir com** → **Bloco de Notas**.

### A2. Entrar na Cloudflare

1. Abra `https://dash.cloudflare.com` e entre com o **seu login** (e-mail, senha e o código de verificação, se pedir). Faça o login só na página da Cloudflare, nunca envie a senha a ninguém.
2. Se aparecer mais de uma conta, escolha a conta do projeto SuperAção.

> **Não consegui confirmar:** os nomes exatos dos menus da Cloudflare mudam de tempos em tempos. Se um nome abaixo for diferente na sua tela, procure o mais parecido e mande um print se tiver dúvida. Se você **não tiver acesso** ao banco ou à conta, pare aqui e avise a Luiza.

### A3. Achar o banco D1 do SuperAção

Caminho (siga na barra lateral esquerda):

```
Menu esquerdo  →  Storage & Databases  →  D1 SQL database
                                                │
                                                ▼
                       lista de bancos  →  clique no banco de estatísticas do SuperAção
```

1. Clique em **Storage & Databases** e depois em **D1 SQL database** (em algumas telas aparece só como **D1**).
2. Na lista de bancos, procure o banco usado pelo painel de estatísticas do SuperAção. O nome costuma lembrar "superacao" ou "analytics". **Se houver mais de um banco e você não tiver certeza, pergunte à Luiza antes de continuar.**
3. Clique no nome do banco. Você vai ver abas no alto da página (por exemplo **Tables**, **Console**, **Metrics**). A tabela que interessa chama-se `eventos`.

📸 **Print 1:** a lista de bancos com o banco escolhido visível.

### A4. Abrir o Console e executar cada arquivo (um por vez)

Faça nesta ordem, do mais leve ao mais pesado: **7d → 30d → 90d → 365d**. Repita o bloco abaixo quatro vezes.

```
Dentro do banco  →  aba "Console"  →  caixa grande de texto  →  botão "Execute"
```

Para cada arquivo:

1. Clique na aba **Console**.
2. Abra o arquivo `.sql` do período (Bloco de Notas), pressione **Ctrl + A** (seleciona tudo) e **Ctrl + C** (copia).
3. Clique na caixa de texto do Console, apague o que estiver lá, pressione **Ctrl + V** (cola).
4. Clique no botão para executar (**Execute** ou **Run**).
5. Aguarde. Aparece uma **tabela com 26 linhas** e as colunas `verificacao`, `dias`, `a`, `b` e `resultado`.
6. Confira o que importa: na coluna **resultado**, algumas linhas dizem **ok**, as outras ficam em branco. **Nenhuma pode dizer `DIFERE`.**

O que esperar: **11 linhas com `ok`**, 15 linhas em branco (são só informação) e **0 linhas com `DIFERE`**.

📸 **Print 2, 3, 4 e 5:** a tabela de resultado de cada período (7d, 30d, 90d, 365d), inteira, com as 26 linhas visíveis (role a página para pegar todas, em mais de um print se precisar).

> **Se der erro:** pare e mande um print para a Luiza. Não edite a consulta.
> - **Não consegui confirmar** se o Console aceita as linhas de comentário (as que começam com `--`) no topo do arquivo. Se o erro falar de comentário ou de sintaxe logo no começo, você pode **apagar apenas essas linhas de comentário** (as que começam com `--`) e executar de novo. Isso não muda a consulta. Qualquer outro tipo de erro: pare e avise.
> - Se aparecer um erro citando a palavra `MATERIALIZED`, **não mude nada**; mande o print.

### A5. Guardar os resultados

O objetivo é ter, para cada período, um arquivo com a tabela de resultado. O que o Console oferece depende da tela atual (**não consegui confirmar** se existe botão de exportar), então use a primeira opção que funcionar:

1. **Se houver botão de exportar/baixar** (CSV ou JSON): clique e salve o arquivo com o nome `resultado-7d` (ou 30d, 90d, 365d), na pasta de Downloads.
2. **Se não houver:** selecione toda a tabela de resultado com o mouse, copie (**Ctrl + C**), abra o **Bloco de Notas**, cole (**Ctrl + V**) e salve como `resultado-7d.txt` (e assim por diante). Importante: copie **a linha de títulos junto** (`verificacao`, `dias`, `a`, `b`, `resultado`).
3. **Se nenhuma das duas funcionar:** os prints (2 a 5) bastam; a Luiza conferirá olhando.

Guarde os quatro arquivos juntos numa pasta chamada `resultados-d1`.

### A6. Conferência automática (opcional)

Isso só funciona em um computador com o programa **Node.js** instalado. **Se você não souber o que é isso, pule o passo A6:** a Luiza roda a conferência com os arquivos que você enviar. Não instale nada por conta própria.

Se quiser tentar:

1. Abra a pasta extraída `plataforma-painel-etapa6-auditoria-real`. Copie para dentro dela os quatro arquivos de resultado.
2. Na barra de endereço do Explorador de Arquivos (onde aparece o caminho da pasta), apague o texto, digite `cmd` e pressione **Enter**. Abre uma janela preta.
3. Digite `node --version` e Enter. Se aparecer algo como `v22...` ou `v24...`, siga. Se aparecer *"não é reconhecido como comando interno ou externo"*, **pare**: não tem Node. Pule para a Parte C.
4. Digite o comando abaixo (troque a extensão `.csv`/`.json`/`.txt` pela dos seus arquivos) e pressione Enter:

```
node worker\superacao-analytics\verificar-resultado-sql.js resultado-7d.csv resultado-30d.csv resultado-90d.csv resultado-365d.csv --saida resumo.md
```

5. O programa só **lê** os arquivos. Ele não acessa a internet nem o banco.

### A7. Como saber se deu APROVADO ou REPROVADO

No fim do que aparece na janela preta (e dentro do arquivo `resumo.md`) há uma tabela por período e a linha final:

```
Resultado geral: APROVADO      ← tudo certo nos 4 períodos
Resultado geral: REPROVADO     ← alguma conferência falhou ou faltou linha/período
```

- **APROVADO** só vale se aparecerem os **4 períodos** (7, 30, 90 e 365 dias). Se aparecer "ausentes: ...", faltam períodos.
- **REPROVADO:** a seção **Avisos** diz qual linha falhou. Não tente corrigir: envie tudo para a Luiza.

📸 **Print 6:** a janela com a linha `Resultado geral`.

---

## PARTE B · Plano e consumo da Cloudflare

### B1. Ver o plano contratado

> **Não consegui confirmar** o nome exato do menu. Tente nesta ordem:

```
Menu esquerdo  →  Workers & Pages  →  Overview (página inicial)  →  procure "Plan" / "Plans" / "Free" / "Paid"
```

Se não achar: **Menu esquerdo → Billing (ou Manage Account → Billing) → Subscriptions**. Lá aparece se existe a assinatura **Workers Paid** (plano pago). Se não houver nenhuma assinatura do Workers, o plano é o **gratuito**.

📸 **Print 7:** a tela que mostra o plano (gratuito ou Workers Paid).

Anote: **Plano = Gratuito** ou **Workers Paid**.

### B2. Abrir o banco e a aba Metrics

```
Storage & Databases  →  D1 SQL database  →  o banco do SuperAção  →  aba "Metrics"
```

Na página do banco (a mesma da Parte A), clique na aba **Metrics**.

### B3. Achar "Rows read"

Na aba **Metrics** há gráficos. Procure o gráfico (ou indicador) **Rows read** (linhas lidas). Pode haver também **Rows written** (linhas gravadas); não precisa anotar esse.

Por padrão a tela mostra as **últimas 24 horas**. Procure um seletor de período no alto (algo como **Last 24 hours / Past 7 days / Past 30 days**; **não consegui confirmar** os nomes exatos). A Cloudflare guarda esses números por cerca de 31 dias.

### B4. Registrar os dados dos últimos 7 e 30 dias

1. Mude o seletor para **7 dias**. Anote o **total de Rows read** do período (o número no indicador/legenda; se só houver o gráfico, passe o mouse sobre as barras e anote o dia mais alto e, se possível, o total).
   📸 **Print 8:** gráfico de Rows read, 7 dias.
2. Mude para **30 dias**. Anote o total de Rows read.
   📸 **Print 9:** gráfico de Rows read, 30 dias.
3. Se **não houver** opção de 7 ou 30 dias, tire o print do que existir (por exemplo, 24 horas) e anote qual período era.

### B5. Como tirar os prints (Windows)

1. Pressione **Windows + Shift + S** e arraste o mouse sobre a área que quer guardar.
2. Abra o **Paint** ou o **Word**, cole (**Ctrl + V**) e salve como imagem (`print-1.png`, `print-2.png`…).
3. Dê aos arquivos os números indicados neste guia (Print 1 a Print 9).

---

## PARTE C · O que enviar de volta (checklist final)

Envie tudo para a **Luiza** (pasta compartilhada ou e-mail). **Não envie senha, token nem chave.**

**Da Parte A (auditoria SQL)**
- [ ] Arquivo ou texto do resultado de **7 dias**
- [ ] Arquivo ou texto do resultado de **30 dias**
- [ ] Arquivo ou texto do resultado de **90 dias**
- [ ] Arquivo ou texto do resultado de **365 dias**
- [ ] `resumo.md` (só se você conseguiu rodar a conferência do passo A6)
- [ ] Prints 1 a 5 (e o Print 6, se rodou a conferência)
- [ ] Qualquer erro que apareceu (com print), mesmo que tenha conseguido continuar

**Da Parte B (plano e consumo)**
- [ ] Print 7 (plano)
- [ ] Prints 8 e 9 (Rows read de 7 e 30 dias)
- [ ] Os números anotados na tabela abaixo

| Item | Valor |
|---|---|
| Quem executou / data e hora | |
| Plano da Cloudflare (Gratuito ou Workers Paid) | |
| Rows read nos últimos 7 dias | |
| Rows read nos últimos 30 dias | |
| Algum `DIFERE` ou erro? (sim/não, em qual período) | |
| Observações | |

---

## Resumo do que você NÃO fez (para registro)

Nada foi alterado no banco, no Worker, no painel, no código nem em configurações. Nenhum deploy, merge ou publicação foi feito. Só foram executadas consultas de leitura (`SELECT`).
