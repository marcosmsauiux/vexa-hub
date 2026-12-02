$ErrorActionPreference='Stop'
$AppRoot=$PSScriptRoot
$DataRoot=Join-Path $env:LOCALAPPDATA 'VexaHub'
$env:DB_FILE=Join-Path $DataRoot 'vexa.db'
$env:VEXA_SECRETS_FILE=Join-Path $DataRoot 'secrets.env'
Set-Location $AppRoot
$HealthUrl='http://127.0.0.1:3000/api/health'
$OpenUrl='http://localhost:3000/?build=vexa-fase2'
$listener=Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if($listener){
  $h=$null;try{$h=Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 2}catch{}
  if($h -and @('vexa-local','vexa-hub') -contains [string]$h.service){Start-Process $OpenUrl;exit 0}
  Add-Type -AssemblyName PresentationFramework
  [System.Windows.MessageBox]::Show("A porta 3000 esta sendo usada por outro programa. Feche-o e abra a Vexa novamente.",'VEXA HUB','OK','Error')|Out-Null
  exit 1
}
$logRoot=Join-Path $env:LOCALAPPDATA 'VexaHub\logs'
New-Item -ItemType Directory -Path $logRoot -Force|Out-Null
$out=Join-Path $logRoot 'server-out.log';$err=Join-Path $logRoot 'server-error.log'
$p=Start-Process -FilePath 'node' -ArgumentList 'src/main.js' -WorkingDirectory $AppRoot -WindowStyle Hidden -RedirectStandardOutput $out -RedirectStandardError $err -PassThru
for($i=0;$i -lt 40;$i++){
  Start-Sleep -Milliseconds 500
  try{$h=Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 1;if($h -and @('vexa-local','vexa-hub') -contains [string]$h.service){Start-Process $OpenUrl;exit 0}}catch{}
  if($p.HasExited){break}
}
Add-Type -AssemblyName PresentationFramework
[System.Windows.MessageBox]::Show("A Vexa nao iniciou corretamente. Consulte: $err",'VEXA HUB','OK','Error')|Out-Null
exit 1
