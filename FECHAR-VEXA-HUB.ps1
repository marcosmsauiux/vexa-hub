$listener=Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if(-not $listener){exit 0}
$h=$null;try{$h=Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/health' -TimeoutSec 2}catch{}
if($h -and @('vexa-local','vexa-hub') -contains [string]$h.service){Stop-Process -Id $listener.OwningProcess -Force}
