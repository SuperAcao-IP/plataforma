# Relatorio semanal dos robos por e-mail (roda no computador da equipe; a Tarefa do Windows chama este arquivo toda segunda as 9h30).
#   1. atualiza o repositorio (git pull);
#   2. monta o relatorio com scripts/relatorio-robos.js (entregas por fonte, cursos e vagas, e as lacunas);
#   3. manda pelo Outlook deste computador (a conta ja entrada no Outlook e a remetente).
#
# Uso:  powershell -ExecutionPolicy Bypass -File scripts\enviar-relatorio-robos.ps1 -Para nome@fgv.br            (envia)
#       powershell -ExecutionPolicy Bypass -File scripts\enviar-relatorio-robos.ps1 -Teste                        (so gera o HTML e mostra onde ficou; nao envia)
# -Para aceita varios enderecos separados por ponto e virgula.
#
# ATENCAO: este arquivo e de proposito so ASCII (sem acento). O PowerShell 5.1 le arquivo sem BOM como ANSI e estraga os acentos
# (o assunto chegou com letras estranhas no lugar dos acentos). Os acentos do assunto sao montados por codigo de caractere. Mantenha assim.
param([string]$Para, [switch]$Teste)

$ErrorActionPreference = "Stop"
$Repo = Split-Path -Parent $PSScriptRoot
Set-Location $Repo
$hoje = Get-Date -Format "yyyy-MM-dd"
$pasta = Join-Path $Repo "robo-vagas\relatorios"
New-Item -ItemType Directory -Force $pasta | Out-Null
$log = Join-Path $pasta "$hoje-relatorio-robos.log"
function Write-Log([string]$msg) {
    $l = "$(Get-Date -Format 'HH:mm:ss') $msg"
    Write-Host $l
    try { Add-Content -Path $log -Value $l -Encoding utf8 } catch { }   # o log nunca derruba o envio
}

try {
    if (-not $Teste -and -not $Para) { throw "Faltou o destinatario: use -Para nome@fgv.br (ou -Teste para so gerar o relatorio)." }

    Write-Log "Atualizando o repositorio..."
    # se o pull falhar (sem rede, mudancas locais), segue com os dados que ja estao aqui e avisa no log
    # (o git escreve progresso em stderr; o PowerShell 5.1 trata isso como erro, por isso "Continue" so nesta linha)
# Antes de mexer no repositorio: ele tem de estar na main e sem rebase/merge pela metade. Em 07/12/2026 o clone ficou travado num rebase,
# numa branch de relatorio: a coleta do Senac nao foi publicada, o robo do LinkedIn parou no git pull e o relatorio saiu sem as vagas.
$gitDir = (git rev-parse --git-dir 2>$null)
if ((Test-Path (Join-Path $gitDir "rebase-merge")) -or (Test-Path (Join-Path $gitDir "rebase-apply")) -or (Test-Path (Join-Path $gitDir "MERGE_HEAD"))) {
    Write-Log "O repositorio esta no meio de um rebase/merge. Nada foi feito. Resolva (git rebase --abort) e rode de novo."
    exit 1
}
$ramo = (git rev-parse --abbrev-ref HEAD 2>$null)
if ($ramo -ne "main") {
    Write-Log "O repositorio estava na branch '$ramo'; voltando para a main."
    $ea = $ErrorActionPreference; $ErrorActionPreference = "Continue"
    git checkout main 2>&1 | ForEach-Object { Write-Log "$_" }
    $ErrorActionPreference = $ea
    if ($LASTEXITCODE -ne 0) { Write-Log "Nao consegui voltar para a main (ha mudancas locais?). Nada foi feito."; exit 1 }
}
    try { $ErrorActionPreference = "Continue"; git pull --rebase --autostash origin main 2>&1 | ForEach-Object { Write-Log "$_" }; $ErrorActionPreference = "Stop" } catch { Write-Log "Aviso: nao consegui atualizar o repositorio ($($_.Exception.Message)). Uso os dados que ja estao aqui." }
    if ($LASTEXITCODE -ne 0) { Write-Log "Aviso: o git pull terminou com erro ($LASTEXITCODE). Uso os dados que ja estao aqui." }

    $html = Join-Path $env:TEMP "relatorio-robos-$hoje.html"
    Write-Log "Montando o relatorio..."
    $resumo = node (Join-Path $Repo "scripts\relatorio-robos.js") $html
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $html)) { throw "O relatorio nao foi gerado (node terminou com erro $LASTEXITCODE)." }
    Write-Log "Relatorio gerado em $html"

    if ($Teste) { Write-Log "Modo teste: nada foi enviado."; exit 0 }

    # "Robos SuperAcao SP . entregas da semana . dd/MM/yyyy" com os acentos por codigo de caractere (o-circunflexo, c-cedilha, a-til, ponto medio)
    $o = [char]0x00F4; $c = [char]0x00E7; $a = [char]0x00E3; $pm = [char]0x00B7
    $assunto = "Rob${o}s Supera${c}${a}o SP $pm entregas da semana $pm $(Get-Date -Format 'dd/MM/yyyy')"

    $outlook = New-Object -ComObject Outlook.Application
    $msg = $outlook.CreateItem(0)
    $msg.To = $Para
    $msg.Subject = $assunto
    $msg.HTMLBody = [System.IO.File]::ReadAllText($html, [System.Text.Encoding]::UTF8)
    $msg.Send()
    Write-Log "E-mail enviado para $Para (pelo Outlook)."
}
catch {
    Write-Log "ERRO: $($_.Exception.Message)"
    exit 1
}
