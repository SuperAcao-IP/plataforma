# Coleta do Senac no computador da equipe (o GitHub leva 503 do firewall do Senac; aqui, com o IP de casa, funciona).
# A Tarefa do Windows chama este arquivo todo DOMINGO às 8h (antes do robô do mapa, do histórico e do resumo da noite, que usam o que este publica):
#   1. atualiza o repositório;
#   2. coleta unidades e cursos com bolsa do Senac (1 requisição por segundo; para no primeiro 403);
#   3. publica dados/unidades.js no GitHub.
# Os termos de uso do site do Senac proíbem acesso automatizado; a equipe decidiu coletar em 19/11/2026 (veja scripts/atualizar-mapa.js).
# Uso: powershell -ExecutionPolicy Bypass -File scripts\rodar-senac.ps1
$ErrorActionPreference = "Continue"   # o git/node escrevem avisos normais em stderr; o PowerShell 5 trataria como erro. Os erros reais são conferidos por $LASTEXITCODE.
$Repo = Split-Path -Parent $PSScriptRoot
Set-Location $Repo
$hoje = Get-Date -Format "yyyy-MM-dd"
$pasta = Join-Path $env:LOCALAPPDATA "SuperAcaoSenac"
New-Item -ItemType Directory -Force -Path $pasta | Out-Null
$log = Join-Path $pasta "senac-$hoje.log"
function Write-Log([string]$msg) {
    $linha = "$(Get-Date -Format 'HH:mm:ss') $msg"
    Write-Host $linha
    Add-Content -Path $log -Value $linha -Encoding utf8
}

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
Write-Log "Atualizando o repositório..."
git pull --rebase origin main 2>&1 | ForEach-Object { Write-Log "$_" }

Write-Log "Coletando o Senac (unidades e cursos com bolsa)..."
$env:COLETAR_SENAC = "1"
$relatorio = Join-Path $pasta "relatorio-senac-$hoje.md"
node scripts/atualizar-mapa.js --ignorar senai,bibliotecas,pontos --relatorio $relatorio 2>&1 | ForEach-Object { Write-Log "$_" }
if ($LASTEXITCODE -ne 0) { Write-Log "A coleta terminou com erro ($LASTEXITCODE). Nada foi publicado."; exit 1 }

git add dados/unidades.js dados/geocache.json dados/pontos-computador.js dados/pontos-geocodificados.js dados/status-mapa.json
git diff --cached --quiet
if ($LASTEXITCODE -ne 0) {
    Write-Log "Publicando no GitHub..."
    git commit -m "Senac: coleta no computador da equipe ($hoje)" 2>&1 | ForEach-Object { Write-Log "$_" }
    git pull --rebase origin main 2>&1 | ForEach-Object { Write-Log "$_" }
    git push origin HEAD:main 2>&1 | ForEach-Object { Write-Log "$_" }
} else {
    Write-Log "Nada novo para publicar."
}
# (Não aciona mais o vigia: ele roda segunda e quarta pelo agendamento. Acionado num domingo de manhã, ele acharia que os robôs da semana
#  "faltaram" e os dispararia cedo demais. O arquivo-gatilho também era gravado no caminho errado, então nunca chegou a funcionar.)
Write-Log "Fim. Log em $log"
