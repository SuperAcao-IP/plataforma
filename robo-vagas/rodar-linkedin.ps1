# Robô de vagas · LinkedIn e Indeed (roda no computador da equipe; a Tarefa do Windows chama este arquivo toda segunda às 9h).
#   1. atualiza o repositório;
#   2. abre o Claude Code com o comando /buscar-linkedin-indeed (Chrome logado no LinkedIn com o e-mail do robô);
#   3. publica no GitHub as vagas novas (dados/vagas-robo.json) e o histórico.
#
# Uso:  powershell -ExecutionPolicy Bypass -File robo-vagas\rodar-linkedin.ps1               (sozinho, sem janela de conversa)
#       powershell -ExecutionPolicy Bypass -File robo-vagas\rodar-linkedin.ps1 -Interativo   (abre o Claude Code com o comando pronto)
# O modo sozinho depende de o Claude no Chrome funcionar com "claude -p". Se não funcionar, a tarefa usa -Interativo
# (veja robo-vagas/INSTALAR.md).
param([switch]$Interativo)

$ErrorActionPreference = "Stop"
$Repo = Split-Path -Parent $PSScriptRoot
Set-Location $Repo
$env:PYTHONIOENCODING = "utf-8"
$hoje = Get-Date -Format "yyyy-MM-dd"
$log = Join-Path $PSScriptRoot "relatorios\$hoje-linkedin.log"

function Write-Log([string]$msg) {
    $linha = "$(Get-Date -Format 'HH:mm:ss') $msg"
    Write-Host $linha
    Add-Content -Path $log -Value $linha -Encoding utf8
}

# Acha o Claude Code: primeiro no PATH; se não estiver, usa o que vem dentro da extensão do VS Code (a pasta muda a cada versão, então pega a mais nova).
$claude = (Get-Command claude -ErrorAction SilentlyContinue).Source
if (-not $claude) {
    $claude = Get-ChildItem "$env:USERPROFILE\.vscode\extensions" -Directory -Filter "anthropic.claude-code*" -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending |
        ForEach-Object { Join-Path $_.FullName "resources\native-binary\claude.exe" } |
        Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $claude) { Write-Log "Não achei o Claude Code (nem no PATH, nem na extensão do VS Code). Instale com robo-vagas\instalar.ps1."; exit 1 }
Write-Log "Claude Code: $claude"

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

# Permissões só do que o comando precisa: o atalho do robô, o Chrome e o conector do Indeed.
# (uma por argumento: a primeira tem espaço dentro dos parênteses)
$ferramentas = @("Bash(python robo-vagas/fila.py:*)", "mcp__claude-in-chrome__*", "mcp__claude_ai_Indeed__search_jobs", "mcp__claude_ai_Indeed__get_job_details", "ToolSearch")

if ($Interativo) {
    Write-Log "Abrindo o Claude Code com /buscar-linkedin-indeed (modo interativo)."
    & $claude --chrome --allowedTools $ferramentas "/buscar-linkedin-indeed"
} else {
    Write-Log "Rodando /buscar-linkedin-indeed sem janela."
    & $claude -p "/buscar-linkedin-indeed" --chrome --allowedTools $ferramentas 2>&1 | ForEach-Object { Write-Log "$_" }
    if ($LASTEXITCODE -ne 0) { Write-Log "O Claude terminou com erro ($LASTEXITCODE). Veja o log acima." }
}

Write-Log "Publicando as vagas no GitHub..."
python robo-vagas/fila.py exportar 2>&1 | ForEach-Object { Write-Log "$_" }
git add dados/vagas-robo.json robo-vagas/vagas robo-vagas/dados robo-vagas/relatorios
git diff --cached --quiet
if ($LASTEXITCODE -ne 0) {
    git commit -m "Robô de vagas: LinkedIn e Indeed ($hoje)" 2>&1 | ForEach-Object { Write-Log "$_" }
    git pull --rebase origin main 2>&1 | ForEach-Object { Write-Log "$_" }
    git push origin HEAD:main 2>&1 | ForEach-Object { Write-Log "$_" }
} else {
    Write-Log "Nada novo para publicar."
}
Write-Log "Fim."
