#Requires -Version 5.1
<#
.SYNOPSIS
  Registers a permanent Windows Scheduled Task so the CRM Order Button
  stays up at logon and auto-restarts if it dies.

.NOTES
  Run once:
    powershell -ExecutionPolicy Bypass -File .\scripts\setup-crm-order-button-task.ps1
  Or:
    npm run crm-order:button:install
#>
$ErrorActionPreference = 'Stop'

$TaskName = 'ClassMonitor CRM Order Button'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$Watchdog = Join-Path $ProjectRoot 'scripts\crm-order\keep-button-alive.ps1'
$Port = 5057

if (-not (Test-Path $Watchdog)) {
  throw "Watchdog not found: $Watchdog"
}

$PsExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$Argument = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Watchdog`""

$Action = New-ScheduledTaskAction -Execute $PsExe -Argument $Argument -WorkingDirectory $ProjectRoot
$TriggerLogon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME

$Settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 999 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew `
  -Priority 7

$Principal = New-ScheduledTaskPrincipal `
  -UserId $env:USERNAME `
  -LogonType Interactive `
  -RunLevel Limited

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $Action `
  -Trigger $TriggerLogon `
  -Settings $Settings `
  -Principal $Principal `
  -Description "Keeps http://127.0.0.1:$Port CRM→Stagelearn Order Button alive (watchdog + auto-restart)." `
  -Force | Out-Null

Enable-ScheduledTask -TaskName $TaskName | Out-Null

try {
  $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  foreach ($c in $conns) {
    Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue
  }
} catch {}

Start-Sleep -Seconds 1
Start-ScheduledTask -TaskName $TaskName

$ok = $false
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 500
  try {
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/api/health" -UseBasicParsing -TimeoutSec 2
    if ($r.StatusCode -eq 200) { $ok = $true; break }
  } catch {}
}

$Info = Get-ScheduledTask -TaskName $TaskName | Get-ScheduledTaskInfo
Write-Host "Scheduled task registered: $TaskName"
Write-Host "Trigger: At logon ($env:USERNAME)"
Write-Host "Watchdog: $Watchdog"
Write-Host "Panel: http://127.0.0.1:$Port"
Write-Host "RestartCount: 999 every 1 minute"
Write-Host "Task state: $((Get-ScheduledTask -TaskName $TaskName).State)  LastResult: $($Info.LastTaskResult)"
if ($ok) {
  Write-Host 'Health: OK — button is up now'
} else {
  Write-Host 'Health: still starting — check logs\crm-order-button\watchdog.log'
  exit 1
}
