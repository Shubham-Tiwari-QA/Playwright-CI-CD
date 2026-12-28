#Requires -Version 5.1
<#
.SYNOPSIS
  Registers a Windows Scheduled Task that runs the CRM daily lead report
  every day at 6:00 PM India Standard Time, with retries and missed-task catch-up.

.NOTES
  Run once after .env is configured:
    powershell -ExecutionPolicy Bypass -File .\scripts\setup-crm-daily-task.ps1
#>

$ErrorActionPreference = 'Stop'

$TaskName = 'ClassMonitor CRM Daily Lead Report'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$NodeCmd = (Get-Command node -ErrorAction Stop).Source
$Runner = Join-Path $ProjectRoot 'scripts\crm-daily-report\send-corrected-report.js'
$EnvFile = Join-Path $ProjectRoot '.env'
$LogDir = Join-Path $ProjectRoot 'logs\crm-daily-report'

if (-not (Test-Path $Runner)) {
  throw "Runner not found: $Runner"
}

if (-not (Test-Path $EnvFile)) {
  throw ".env not found at $EnvFile - configure credentials before scheduling."
}

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

$Argument = "`"$Runner`""
$Action = New-ScheduledTaskAction -Execute $NodeCmd -Argument $Argument -WorkingDirectory $ProjectRoot

# 18:00 local. Machines set to India Standard Time fire at 6:00 PM IST.
$Trigger = New-ScheduledTaskTrigger -Daily -At '18:00'

$Settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Hours 1) `
  -RestartCount 3 `
  -RestartInterval (New-TimeSpan -Minutes 5) `
  -MultipleInstances IgnoreNew

# Run whether user is logged on or not requires a password prompt interactively.
# Interactive token is enough for local Node + headless Chromium on this workstation.
# Highest needs elevation; Limited works for interactive user daily runs.
$Principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $Action `
  -Trigger $Trigger `
  -Settings $Settings `
  -Principal $Principal `
  -Description 'Daily CRM lead report via npm crm:report path (Chrome + detailed HTML email) at 6:00 PM IST. Retries on failure; StartWhenAvailable catches missed runs.' `
  -Force | Out-Null

# Explicitly enable missed-task catch-up via schtasks XML-compatible settings already set
# (StartWhenAvailable). Also ensure the task is enabled.
Enable-ScheduledTask -TaskName $TaskName | Out-Null

$Info = Get-ScheduledTask -TaskName $TaskName | Get-ScheduledTaskInfo

Write-Host "Scheduled task registered: $TaskName"
Write-Host "Runs daily at 18:00 (local / IST if Windows timezone is India Standard Time)"
Write-Host "Command: $NodeCmd $Argument"
Write-Host "WorkingDirectory: $ProjectRoot"
Write-Host "StartWhenAvailable: yes (missed run catch-up)"
Write-Host "RestartCount: 3 every 5 minutes"
Write-Host "Last task result: $($Info.LastTaskResult)"
Write-Host "Next run time: $($Info.NextRunTime)"
