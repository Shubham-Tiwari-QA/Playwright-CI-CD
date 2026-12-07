#Requires -RunAsAdministrator
<#
  Creates / refreshes Jenkins job ClassMonitor-Session-Flow-CI from disk config,
  then restarts Jenkins so the job appears on the dashboard.

  Run once (Right-click → Run with PowerShell as Administrator):
    powershell -ExecutionPolicy Bypass -File scripts\setup-session-flow-jenkins-job.ps1
#>
$ErrorActionPreference = 'Stop'
$jobName = 'ClassMonitor-Session-Flow-CI'
$jobDir = "E:\Jenkins\jobs\$jobName"
$srcConfig = Join-Path $PSScriptRoot '..\jenkins-job-configs\ClassMonitor-Session-Flow-CI.config.xml'
$dstConfig = Join-Path $jobDir 'config.xml'

New-Item -ItemType Directory -Force -Path $jobDir | Out-Null

if (Test-Path $srcConfig) {
  Copy-Item -Force $srcConfig $dstConfig
} elseif (-not (Test-Path $dstConfig)) {
  throw "Missing job config. Expected $srcConfig or existing $dstConfig"
}

if (-not (Test-Path (Join-Path $jobDir 'nextBuildNumber'))) {
  Set-Content -Path (Join-Path $jobDir 'nextBuildNumber') -Value '1' -NoNewline
}

Write-Host "Job config ready: $dstConfig"
Write-Host 'Restarting Jenkins service...'
Restart-Service Jenkins -Force
Start-Sleep -Seconds 12
Get-Service Jenkins | Format-Table Name, Status -AutoSize
Write-Host "Open: http://localhost:8080/job/$jobName/"
Start-Process "http://localhost:8080/job/$jobName/"
