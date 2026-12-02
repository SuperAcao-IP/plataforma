# Copia de seguranca semanal do historico do portal SuperAcao SP (roda no computador da equipe, tarefa do Windows).
#   1. atualiza a copia local do repositorio (git pull);
#   2. junta os dados que importam (historicos de cursos e vagas, uso e logins, cobertura, decisoes, resumo, vagas do robo);
#   3. grava um .zip datado na pasta de destino (por padrao o OneDrive da FGV, que sincroniza com a nuvem);
#   4. confere que o zip nao esta vazio e tem os arquivos principais.
# Nunca apaga copias antigas (a equipe nao quer perder historico). Cada copia tem uns 2 MB.
#
# Uso:  powershell -ExecutionPolicy Bypass -File scripts\backup-historico.ps1
#       powershell -ExecutionPolicy Bypass -File scripts\backup-historico.ps1 -Destino "D:\minha-pasta"
#
# ATENCAO: este arquivo e de proposito so ASCII (sem acento): o PowerShell 5.1 estraga acentos de arquivo sem BOM.
param([string]$Destino = "")

$ErrorActionPreference = "Continue"
$Repo = Split-Path -Parent $PSScriptRoot
Set-Location $Repo
if (-not $Destino) {
    $od = $env:OneDriveCommercial; if (-not $od) { $od = $env:OneDrive }
    if (-not $od) { $od = $env:USERPROFILE }
    $Destino = Join-Path $od "SuperAcao-backup-historico"
}
New-Item -ItemType Directory -Force -Path $Destino | Out-Null
$hoje = Get-Date -Format "yyyy-MM-dd"
# o log fica numa pasta LOCAL: o OneDrive trava o arquivo enquanto sincroniza e o Add-Content falhava
$pastaLog = Join-Path $env:LOCALAPPDATA "SuperAcaoBackup"
New-Item -ItemType Directory -Force -Path $pastaLog | Out-Null
$log = Join-Path $pastaLog "backup.log"
function Write-Log([string]$msg) {
    $l = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $msg"
    Write-Host $l
    try { Add-Content -Path $log -Value $l -Encoding utf8 } catch { }
}

Write-Log "Backup do historico: inicio. Repositorio: $Repo | Destino: $Destino"
try {
    # 1) dados atualizados (se falhar, segue com o que ja esta aqui)
    try { git pull --rebase --autostash origin main 2>&1 | ForEach-Object { Write-Log "git: $_" } } catch { Write-Log "Aviso: git pull falhou: $($_.Exception.Message)" }

    # 2) arquivos a copiar (caminhos relativos ao repositorio)
    $itens = @(
        "dados\historico-cursos.json", "dados\historico-vagas.json", "dados\cobertura.json", "dados\uso-semanal.json", "dados\uso-diario.json",
        "dados\status-catalogos.json", "dados\status-trampolim.json", "dados\status-mapa.json",
        "dados\decisoes-catalogos.json", "dados\vagas-robo.json", "dados\unidades.js", "dados\blocos.js",
        "dados\resumo-semanal.html", "dados\resumo-semanal.xml", "dados.json",
        "robo-vagas\vagas\ativas.json", "robo-vagas\vagas\vagas.csv", "robo-vagas\dados\fontes", "robo-vagas\relatorios"
    )
    # 3) zip datado, escrito direto a partir do repositorio (sem pasta intermediaria): le cada arquivo permitindo que outro
    #    programa (antivirus, indexador) tambem o esteja lendo, o que travava a copia por pasta + Compress-Archive.
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = Join-Path $Destino "historico-$hoje.zip"
    $tmp = Join-Path $env:TEMP "historico-$hoje.zip.tmp"
    if (Test-Path $tmp) { Remove-Item -Force $tmp }
    $copiados = 0; $faltando = @()
    $arq = [System.IO.Compression.ZipFile]::Open($tmp, [System.IO.Compression.ZipArchiveMode]::Create)
    try {
        $addArq = {
            param($caminho, $nomeNoZip)
            $fs = [System.IO.File]::Open($caminho, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
            try {
                $e = $arq.CreateEntry($nomeNoZip, [System.IO.Compression.CompressionLevel]::Optimal)
                $es = $e.Open()
                try { $fs.CopyTo($es) } finally { $es.Dispose() }
            } finally { $fs.Dispose() }
        }
        foreach ($i in $itens) {
            $origem = Join-Path $Repo $i
            if (-not (Test-Path $origem)) { $faltando += $i; continue }
            if ((Get-Item $origem).PSIsContainer) {
                Get-ChildItem -Path $origem -Recurse -File | ForEach-Object {
                    $rel = $_.FullName.Substring($Repo.Length).TrimStart('\').Replace('\', '/')
                    & $addArq $_.FullName $rel; $copiados++
                }
            } else {
                & $addArq $origem ($i.Replace('\', '/')); $copiados++
            }
        }
        $versao = (git rev-parse --short HEAD 2>$null)
        $leia = @(
            "Copia de seguranca do historico do portal SuperAcao SP",
            "Data: $hoje | Versao do repositorio (git): $versao",
            "Repositorio oficial: https://github.com/SuperAcao-IP/plataforma (o GitHub guarda todas as versoes antigas de cada arquivo).",
            "Arquivos principais: dados/historico-cursos.json, dados/historico-vagas.json, dados/uso-semanal.json, dados/cobertura.json."
        ) -join "`r`n"
        $e = $arq.CreateEntry("LEIA-ME.txt"); $w = New-Object System.IO.StreamWriter($e.Open()); $w.Write($leia); $w.Dispose()
    } finally { $arq.Dispose() }
    if (Test-Path $zip) { Remove-Item -Force $zip }
    Move-Item -Path $tmp -Destination $zip -Force

    # 4) conferencia
    $tam = (Get-Item $zip).Length
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $z = [System.IO.Compression.ZipFile]::OpenRead($zip)
    $nomes = $z.Entries | ForEach-Object { $_.FullName }
    $z.Dispose()
    $temPrincipais = ($nomes -match "historico-cursos.json").Count -gt 0 -and ($nomes -match "historico-vagas.json").Count -gt 0
    if ($tam -lt 50KB -or -not $temPrincipais) { throw "O zip ficou pequeno demais ou sem os historicos principais ($tam bytes). Confira $zip" }
    Write-Log ("OK: {0} ({1:N1} MB), {2} itens copiados{3}." -f $zip, ($tam / 1MB), $copiados, $(if ($faltando.Count) { "; nao encontrados: " + ($faltando -join ", ") } else { "" }))
}
catch {
    Write-Log "ERRO: $($_.Exception.Message)"
    exit 1
}
