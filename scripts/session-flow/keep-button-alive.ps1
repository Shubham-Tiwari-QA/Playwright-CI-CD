#Requires -Version 5.1
<#
.SYNOPSIS
  Keeps the Session Flow Button (port 5058) running forever.
  Restarts node if the process exits or /api/health fails.
#>
$ErrorActionPreference = 'Continue'

# this file → scripts/session-flow → project root
$ProjectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$Port = 5058
$Node = (Get-Command node -ErrorAction Stop).Source
$ServerJs = Join-Path $ProjectRoot 'scripts\session-flow\button-server.js'
$LogDir = Join-Path $ProjectRoot 'logs\session-flow-button'
$LogFile = Join-Path $LogDir 'watchdog.log'
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

# Only one watchdog may manage port 5058. Without this lock, launching the
# desktop button twice creates competing watchdogs that stop each other's node
# process while trying to free the same port.
$LockPath = Join-Path $LogDir 'watchdog.lock'
try {
  $WatchdogLock = [System.IO.File]::Open(
    $LockPath,
    [System.IO.FileMode]::OpenOrCreate,
    [System.IO.FileAccess]::ReadWrite,
    [System.IO.FileShare]::None
  )
} catch {
  exit 0
}

if (-not (Test-Path $ServerJs)) {
  throw "button-server.js not found: $ServerJs"
}

function Write-Log([string]$msg) {
  $line = '[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
  Add-Content -Path $LogFile -Value $line -Encoding UTF8
}

function Test-ButtonHealth {
  try {
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/api/health" -UseBasicParsing -TimeoutSec 3
    return ($r.StatusCode -eq 200)
  } catch {
    return $false
  }
}

function Stop-PortListeners {
  try {
    $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    foreach ($c in $conns) {
      try {
        Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue
        Write-Log "Stopped PID $($c.OwningProcess) on port $Port"
      } catch {}
    }
  } catch {}
}

Write-Log "Watchdog start · root=$ProjectRoot · node=$Node"
Set-Location $ProjectRoot

while ($true) {
  if (Test-ButtonHealth) {
    Start-Sleep -Seconds 15
    continue
  }

  Write-Log 'Health failed — restarting button server'
  Stop-PortListeners
  Start-Sleep -Seconds 1

  $env:SESSION_FLOW_OPEN_BROWSER = '0'
  $env:CI = 'false'

  $proc = Start-Process -FilePath $Node `
    -ArgumentList @($ServerJs) `
    -WorkingDirectory $ProjectRoot `
    -WindowStyle Hidden `
    -PassThru

  Write-Log "Started button PID $($proc.Id)"

  $ok = $false
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 1
    if ($proc.HasExited) {
      Write-Log "Button exited early code=$($proc.ExitCode)"
      break
    }
    if (Test-ButtonHealth) {
      $ok = $true
      Write-Log 'Button healthy'
      break
    }
  }

  if (-not $ok) {
    Write-Log 'Restart did not become healthy — retry in 8s'
    try { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } catch {}
    Start-Sleep -Seconds 8
    continue
  }

  try {
    Wait-Process -Id $proc.Id -ErrorAction SilentlyContinue
  } catch {}
  Write-Log 'Button process ended — will restart'
  Start-Sleep -Seconds 3
}
