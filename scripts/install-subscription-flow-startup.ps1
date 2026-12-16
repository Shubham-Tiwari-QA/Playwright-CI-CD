#Requires -Version 5.1
# Best-effort permanent helpers. No admin.
# 1) Desktop shortcuts (usually allowed)
# 2) HKCU Run / Startup (may Access denied on locked PCs — ignore)
# Scheduled task "ClassMonitor Subscription Flow Button" if already present stays as-is.

$ErrorActionPreference = 'Continue'

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$Watchdog = Join-Path $ProjectRoot 'scripts\subscription-flow\keep-button-alive.ps1'
$Bat = Join-Path $ProjectRoot 'Start-Subscription-Flow-Button.bat'
$PsExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$Desk = [Environment]::GetFolderPath('Desktop')

if (-not (Test-Path $Watchdog)) { throw "Watchdog missing: $Watchdog" }
if (-not (Test-Path $Bat)) { throw "Bat missing: $Bat" }

# --- Desktop: open panel URL ---
try {
  $urlPath = Join-Path $Desk 'Subscription Flow Button.url'
  Set-Content -Path $urlPath -Encoding ASCII -Value @(
    '[InternetShortcut]'
    'URL=http://127.0.0.1:5056/'
  )
  Write-Host ("Desktop URL OK: " + $urlPath)
} catch {
  Write-Host 'Desktop URL skipped'
}

# --- Desktop: launcher bat ---
try {
  $launch = Join-Path $Desk 'Start Subscription Flow Button.bat'
  $lines = @(
    '@echo off'
    ('call "' + $Bat + '"')
  )
  Set-Content -Path $launch -Encoding ASCII -Value $lines
  Write-Host ("Desktop launcher OK: " + $launch)
} catch {
  Write-Host 'Desktop launcher skipped'
}

# --- HKCU Run (optional) ---
$runOk = $false
try {
  $runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
  $runName = 'ClassMonitorSubscriptionFlowButton'
  $runValue = '"' + $PsExe + '" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $Watchdog + '"'
  New-Item -Path $runKey -Force | Out-Null
  Set-ItemProperty -Path $runKey -Name $runName -Value $runValue -Force -ErrorAction Stop
  $runOk = $true
  Write-Host 'HKCU Run OK'
} catch {
  Write-Host 'HKCU Run skipped (Access denied)'
}

Write-Host ("Manual: " + $Bat)
Write-Host 'Panel: http://127.0.0.1:5056'
if (-not $runOk) {
  Write-Host 'Note: Windows task / Desktop launcher keep button usable without registry.'
}
