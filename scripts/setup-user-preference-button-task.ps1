#Requires -Version 5.1
<#
.SYNOPSIS
  Registers a logon task that keeps the User Preference panel running.
#>
$ErrorActionPreference = 'Stop'

$TaskName = 'ClassMonitor User Preference Button'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$Watchdog = Join-Path $ProjectRoot 'scripts\user-preference\keep-button-alive.ps1'
$Port = 5059

if (-not (Test-Path $Watchdog)) { throw "Watchdog not found: $Watchdog" }

$PsExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$Argument = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Watchdog`""
$Action = New-ScheduledTaskAction -Execute $PsExe -Argument $Argument -WorkingDirectory $ProjectRoot
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$Settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 999 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew `
  -Priority 7
$Principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings `
  -Principal $Principal -Description "Keeps http://127.0.0.1:$Port User Preference Button alive." -Force | Out-Null
Enable-ScheduledTask -TaskName $TaskName | Out-Null
Start-ScheduledTask -TaskName $TaskName

$healthy = $false
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 500
  try {
    if ((Invoke-WebRequest -Uri "http://127.0.0.1:$Port/api/health" -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200) {
      $healthy = $true
      break
    }
  } catch {}
}

if (-not $healthy) { throw "Panel did not become healthy. Check logs\\user-preference-button\\watchdog.log" }

Write-Host "Scheduled task registered: $TaskName"
Write-Host "Panel: http://127.0.0.1:$Port"
