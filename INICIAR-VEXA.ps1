$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$TargetVersion = '0.17.0'
$Port = 3000
$HealthUrl = "http://127.0.0.1:$Port/api/health"
$OpenUrl = "http://localhost:$Port/?build=0170"

Write-Host ""
Write-Host "============================================" -ForegroundColor DarkCyan
Write-Host "  VEXA HUB - v$TargetVersion" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor DarkCyan
Write-Host ""

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js nao encontrado. Instale o Node.js LTS.' }
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { throw 'npm nao encontrado.' }

# Banco persistente fora da pasta da versao. Isso evita perder configuracao,
# memoria e Change Sets ao atualizar/extrair uma novo VEXA.
$StableRoot = Join-Path $env:LOCALAPPDATA 'VexaHub'
$StableDb = Join-Path $StableRoot 'vexa.db'
$StableSecrets = Join-Path $StableRoot 'secrets.env'
if (-not (Test-Path $StableRoot)) { New-Item -ItemType Directory -Path $StableRoot -Force | Out-Null }

if (-not (Test-Path $StableDb)) {
  $migrationCandidates = @()

  # 1) Banco local desta pasta, caso exista por algum motivo.
  $localDb = Join-Path $PSScriptRoot 'data\vexa.db'
  if (Test-Path $localDb) { $migrationCandidates += Get-Item $localDb }

  # 2) Bancos de versoes anteriores extraidas ao lado desta pasta.
  $parentDir = Split-Path $PSScriptRoot -Parent
  Get-ChildItem -Path $parentDir -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like 'vexa-hub-v*' -and $_.FullName -ne $PSScriptRoot } |
    ForEach-Object {
      $candidate = Join-Path $_.FullName 'data\vexa.db'
      if (Test-Path $candidate) { $migrationCandidates += Get-Item $candidate }
    }

  # Usa o banco mais recentemente alterado; e o que melhor representa o trabalho atual.
  $sourceDb = $migrationCandidates | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($sourceDb) {
    Copy-Item $sourceDb.FullName $StableDb -Force
    Write-Host "Banco anterior migrado para local persistente: $($sourceDb.FullName)" -ForegroundColor Green
  } else {
    Write-Host "Nenhum banco anterior foi encontrado. Um banco persistente novo sera criado." -ForegroundColor Yellow
  }
}

$env:DB_FILE = $StableDb
$env:VEXA_SECRETS_FILE = $StableSecrets
Write-Host "Banco persistente: $StableDb" -ForegroundColor DarkGray
Write-Host "Segredos fora do codigo: $StableSecrets" -ForegroundColor DarkGray

if (-not (Test-Path '.env')) { Copy-Item '.env.example' '.env'; Write-Host '.env criado.' }
if (-not (Test-Path 'node_modules')) {
  Write-Host 'Instalando dependencias pela primeira vez...'
  & npm install --ignore-scripts --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw 'Falha ao instalar dependencias.' }
}

& node 'scripts/setup-local.mjs'
if ($LASTEXITCODE -ne 0) { throw 'Falha na configuracao segura local.' }

# Restringe banco e segredos ao usuario atual. Nenhuma credencial fica no ZIP/codigo.
# A ACL só é aplicada depois de a regra completa ser montada em memória.
$CurrentIdentity = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
foreach ($SensitivePath in @($StableSecrets,$StableDb)) {
  if (Test-Path $SensitivePath) {
    try {
      $acl = Get-Acl $SensitivePath
      $acl.SetAccessRuleProtection($true,$false)
      $rule = New-Object System.Security.AccessControl.FileSystemAccessRule($CurrentIdentity,'FullControl','Allow')
      $acl.SetAccessRule($rule)
      Set-Acl -Path $SensitivePath -AclObject $acl
    } catch {
      Write-Host "Aviso: nao foi possivel endurecer ACL de $SensitivePath automaticamente." -ForegroundColor Yellow
    }
  }
}

# Se a porta 3000 estiver ocupada, só encerramos automaticamente se for uma versão antiga da próprio VEXA.
$listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($listener) {
  $existing = $null
  try { $existing = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 2 } catch {}
  if ($existing -and @('vexa-local','vexa-hub') -contains [string]$existing.service) {
    if ([string]$existing.version -eq $TargetVersion) {
      Write-Host "O VEXA v$TargetVersion ja esta rodando. Abrindo no navegador..." -ForegroundColor Green
      Start-Process $OpenUrl
      exit 0
    }
    Write-Host "VEXA antiga detectada na porta ${Port}: v$($existing.version). Encerrando PID $($listener.OwningProcess)..." -ForegroundColor Yellow
    Stop-Process -Id $listener.OwningProcess -Force
    Start-Sleep -Milliseconds 900
  } else {
    Write-Host "ERRO: a porta $Port esta sendo usada por outro programa. Nao vou encerrar esse processo automaticamente." -ForegroundColor Red
    Write-Host "PID: $($listener.OwningProcess)"
    Read-Host 'Pressione Enter para fechar'
    exit 1
  }
}

Write-Host "Iniciando o VEXA v$TargetVersion em http://localhost:$Port" -ForegroundColor Cyan
# O navegador abre somente depois de consultar /api/health e confirmar a versão correta.
$browserJob = Start-Job -ScriptBlock {
  param($HealthUrl,$OpenUrl,$TargetVersion)
  for ($i=0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 500
    try {
      $h = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 1
      if (@('vexa-local','vexa-hub') -contains [string]$h.service -and [string]$h.version -eq $TargetVersion) {
        Start-Process $OpenUrl
        return
      }
    } catch {}
  }
} -ArgumentList $HealthUrl,$OpenUrl,$TargetVersion

try {
  & node 'src/main.js'
} finally {
  Remove-Job $browserJob -Force -ErrorAction SilentlyContinue
}
