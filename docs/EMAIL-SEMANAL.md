# E-mail semanal do portal (enviado pela conta coordcampo)

Toda segunda às 9h (os robôs rodam no domingo), o GitHub publica o **resumo da semana**:
- página: <https://superacao-ip.github.io/plataforma/dados/resumo-semanal.html>
- feed RSS: <https://superacao-ip.github.io/plataforma/dados/resumo-semanal.xml>

O e-mail sai da conta **coordcampo.superacao@fgv.br** por um fluxo do **Power Automate** (vem com o Microsoft 365).
O fluxo fica nessa conta, então nenhuma senha fica guardada no GitHub nem em lugar nenhum. O resumo só tem números
agregados (uso, cursos, vagas, municípios sem curso presencial), sem e-mails nem dados pessoais.

## Criar o fluxo (uma vez, uns 5 minutos)

1. Entre em <https://make.powerautomate.com> **com a conta coordcampo.superacao@fgv.br**.
2. **+ Criar** → **Fluxo da nuvem automatizado**.
   - Nome: `Resumo semanal SuperAção`
   - Gatilho: procure **RSS** e escolha **"Quando um item do feed é publicado"** → **Criar**.
3. No gatilho:
   - **URL do feed RSS**: `https://superacao-ip.github.io/plataforma/dados/resumo-semanal.xml`
   - (em "Mostrar opções avançadas", se aparecer **Propriedade de data do gatilho**, deixe `PublishDate`)
4. **+ Nova etapa** → procure **Office 365 Outlook** → **"Enviar um email (V2)"**.
   - **Para**: os e-mails de quem recebe, separados por ponto e vírgula (pode mudar quando quiser).
   - **Assunto**: clique em "Conteúdo dinâmico" e escolha **Título do feed** (`Feed title`).
   - **Corpo**: clique no ícone **</>** (modo código) e escolha em "Conteúdo dinâmico" **Resumo do feed**
     (`Feed summary`). O resumo já vem formatado (títulos, tabelas e o botão para o painel).
   - Em "Mostrar opções avançadas": **Importância** = Normal.
5. **Salvar**. Pronto: o e-mail sai toda segunda, uma vez, quando o resumo novo é publicado.

## Testar agora
No fluxo, clique em **Testar** → **Manualmente**. Depois, no GitHub, rode o workflow
**Actions → Resumo semanal (e-mail) → Run workflow**. Em alguns minutos o Power Automate percebe o item novo e manda o
e-mail (o gatilho de RSS confere o feed de tempos em tempos, então pode levar até uns 30 minutos).
Se rodar duas vezes no mesmo dia, o item do dia é substituído, não duplicado.

## Se não funcionar
- **"RSS" ou "Office 365 Outlook" não aparecem / pedem licença**: a TI da FGV pode ter bloqueado o Power Automate para
  essa conta. Peça a liberação dos conectores **RSS** e **Office 365 Outlook** (são conectores padrão, sem custo extra).
- **O e-mail chega sem formatação**: confira se o corpo está em modo código (</>) com o **Resumo do feed**.
- **Os números de uso não aparecem**: falta o Secret `PAINEL_CHAVE` no GitHub (veja o README).

## Como garantir que o e-mail sai (e como testar sem esperar o domingo)
O e-mail depende de uma cadeia: **robô do histórico → resumo semanal → feed RSS → fluxo do Power Automate → e-mail**.
Em 23/11 a cadeia não rodou: o GitHub não disparou os agendamentos novos, e o resumo só roda depois do histórico.

**E-mail à noite, com tudo da semana (desde 30/11/2026).** Domingo, em ordem: Senac coletado no computador da equipe (8h) → catálogos, uso, mapa e
vagas no GitHub → histórico → resumo, que só publica o item do feed (e portanto só dispara o e-mail) **na segunda às 9h** (Brasília; o GitHub pode atrasar o agendamento). O Senac é coletado no
computador da equipe porque o site bloqueia o GitHub; a tarefa "SuperAcao - coleta do Senac" roda domingo às 8h e o computador precisa estar ligado
(se estiver desligado, ela roda quando ligar). O status de cada robô (rodou? deu certo?) vai no e-mail separado de segunda, não neste resumo.

**Ordem garantida (desde 30/11/2026).** Em 29/11 o GitHub atrasou os agendamentos em ~8 horas e o histórico leu as vagas velhas
(mostrou 0 vagas novas porque começou 40 minutos antes de o robô de vagas publicar). Agora:
- o **histórico** espera o robô de vagas terminar (até 40 min) e atualiza o repositório antes de tirar o retrato;
- o **resumo** espera todos os robôs semanais (catálogos, vagas, mapa, uso, histórico) terminarem (até 60 min) antes de montar;
- o resumo roda só no agendamento de **segunda 9h** (não depende mais do fim do histórico) e **não monta nada** se o histórico da semana ainda não saiu (retrato mais velho que anteontem).
- **um só e-mail:** o agendamento também não monta se o feed já tem um resumo das últimas 20 horas. Antes (06/12) o resumo saiu duas vezes: às 20h e, com o agendamento atrasado, à 1h da manhã com outra data no identificador, e o Power Automate mandou dois e-mails. O botão "Run workflow" continua montando sempre.

O que existe agora:
- **O resumo tem agendamento próprio** (domingo 11h11), além de rodar quando o histórico termina. Se o mesmo dia roda duas vezes,
  o item do dia é substituído e o e-mail não sai duas vezes.
- **Vigia semanal** (`.github/workflows/vigia-semanal.yml`): confere se cada robô semanal teve execução bem-sucedida nos últimos 4 dias e
  dispara o que faltou, **na ordem certa** (primeiro os que coletam; depois o histórico; o resumo e o e-mail saem quando o histórico termina).
  Roda segunda e quarta às 9h07 (agendamento, que pode atrasar) e **sempre que o arquivo `.github/disparar-vigia.txt` muda num push**, que roda
  na hora. A tarefa de segunda do computador da equipe (`scripts/rodar-senac.ps1`) faz esse push, então a semana é conferida mesmo que o
  GitHub falhe. Se algo foi disparado, abre uma issue "Vigia ...".
- **Recuperação de 23/11:** o push que criou o vigia já o rodou na hora (modo real), disparando a coleta da semana que faltou e, depois, o histórico e o e-mail.
  Em 25/11, 08h29, o vigia roda uma vez só para conferir (apague a linha de cron "ÚNICO" depois).
- Se o e-mail não chegar algumas horas depois de o histórico terminar, o problema está depois do GitHub: confira se o fluxo está **Ativado** e o histórico de
  execuções dele em make.powerautomate.com (conta coordcampo). Dá para rodar o fluxo na mão pelo botão **Testar**.
