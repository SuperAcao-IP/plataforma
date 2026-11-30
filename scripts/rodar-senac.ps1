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

Write-Log "Atualizando o repositório..."
git pull --rebase origin main 2>&1 | ForEach-Object { Write-Log "$_" }

Write-Log "Coletando o Senac (unidades e cursos com bolsa)..."
$env:COLETAR_SENAC = "1"
$relatorio = Join-Path $pasta "relatorio-senac-$hoje.md"
node scripts/atualizar-mapa.js --ignorar senai,bibliotecas,pontos --relatorio $relatorio 2>&1 | ForEach-Object { Write-Log "$_" }
if ($LASTEXITCODE -ne 0) { Write-Log "A coleta terminou com erro ($LASTEXITCODE). Nada foi publicado."; exit 1 }

git add dados/unidades.js dados/geocache.json dados/pontos-computador.js dados/pontos-geocodificados.js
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
# Espelha o Senac no repositorio OFICIAL (SuperAcao-IP/plataforma): a coleta e feita UMA vez so (dobrar as requisicoes ao site do Senac
# nao vale a pena) e o resultado e publicado nos dois repositorios. Usa um clone proprio, so para isso (nao mexe no clone de trabalho da plataforma).
try {
    $Oficial = Join-Path $env:USERPROFILE "plataforma-senac"
    if (-not (Test-Path (Join-Path $Oficial ".git"))) {
        Write-Log "Clonando o repositorio oficial em $Oficial ..."
        git clone https://github.com/SuperAcao-IP/plataforma.git $Oficial 2>&1 | ForEach-Object { Write-Log "$_" }
    }
    git -C $Oficial checkout main 2>&1 | ForEach-Object { Write-Log "$_" }
    git -C $Oficial pull --rebase origin main 2>&1 | ForEach-Object { Write-Log "$_" }
    node scripts/espelhar-senac.js (Join-Path $Repo "dados\unidades.js") (Join-Path $Oficial "dados\unidades.js") 2>&1 | ForEach-Object { Write-Log "$_" }
    git -C $Oficial add dados/unidades.js
    git -C $Oficial diff --cached --quiet
    if ($LASTEXITCODE -ne 0) {
        Write-Log "Publicando o Senac no oficial..."
        git -C $Oficial commit -m "Senac: coleta no computador da equipe ($hoje)" 2>&1 | ForEach-Object { Write-Log "$_" }
        git -C $Oficial pull --rebase origin main 2>&1 | ForEach-Object { Write-Log "$_" }
        git -C $Oficial push origin HEAD:main 2>&1 | ForEach-Object { Write-Log "$_" }
    } else {
        Write-Log "Oficial: o Senac ja esta igual, nada a publicar."
    }
} catch {
    Write-Log "Aviso: nao consegui publicar o Senac no oficial: $($_.Exception.Message)"
}

Write-Log "Fim. Log em $log"
