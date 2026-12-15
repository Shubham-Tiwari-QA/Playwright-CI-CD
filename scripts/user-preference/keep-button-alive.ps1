#Requires -Version 5.1
<#
.SYNOPSIS
  Keeps User Preference Button (port 5059) alive.
  No admin. Restarts node server if health check fails.
#>
$ErrorActionPreference = 'Continue'

$ProjectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$Port = 5059
$HealthUrl = "http://127.0.0.1:$Port/api/health"
$Node = Join-Path ${env:ProgramFiles} 'nodejs\node.exe'
if (-not (Test-Path $Node)) {
  try { $Node = (Get-Command node -ErrorAction Stop).Source } catch { $Node = 'node' }
}
$ServerJs = Join-Path $ProjectRoot 'scripts\user-preference\button-server.js'
$LogDir = Join-Path $ProjectRoot 'logs\user-preference-button'
$LogFile = Join-Path $LogDir 'watchdog.log'
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

if (-not (Test-Path $ServerJs)) {
  throw "button-server.js not found: $ServerJs"
}

function Write-Log([string]$msg) {
  $line = '[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
  Add-Content -Path $LogFile -Value $line -Encoding UTF8 -ErrorAction SilentlyContinue
}

function Test-ButtonHealth {
  try {
    $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
    if ($curl) {
      & curl.exe -fsS --max-time 3 $HealthUrl 1>$null 2>$null
      return ($LASTEXITCODE -eq 0)
    }
  } catch {}
  try {
    $r = Invoke-WebRequest -Uri $HealthUrl -UseBasicParsing -TimeoutSec 3
    return ($r.StatusCode -eq 200)
  } catch {
    return $false
  }
}

Write-Log "Watchdog start · root=$ProjectRoot · node=$Node"
Set-Location $ProjectRoot

while ($true) {
  if (Test-ButtonHealth) {
    Start-Sleep -Seconds 15
    continue
  }

  Write-Log 'Health FAIL — starting button-server.js'
  try {
    $out = Join-Path $LogDir 'server.out.log'
    $err = Join-Path $LogDir 'server.err.log'
    # Minimized (not Hidden) so headed Playwright Chrome reliably shows on desktop
    $proc = Start-Process -FilePath $Node -ArgumentList @($ServerJs) -WorkingDirectory $ProjectRoot `
      -WindowStyle Minimized -RedirectStandardOutput $out -RedirectStandardError $err -PassThru -ErrorAction Stop
    Write-Log "Started button PID $($proc.Id)"
  } catch {
    Write-Log ("Start failed: " + $_.Exception.Message)
    Start-Sleep -Seconds 8
    continue
  }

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
    Write-Log 'Not healthy yet; retrying in 8 seconds (port may be busy)'
    Start-Sleep -Seconds 8
    continue
  }

  try { Wait-Process -Id $proc.Id -ErrorAction SilentlyContinue } catch {}
  Write-Log 'Button process ended; restarting'
  Start-Sleep -Seconds 3
}
