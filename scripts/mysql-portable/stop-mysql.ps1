# Stop portable MySQL started by start-mysql.ps1
$ErrorActionPreference = 'Continue'
$root = Join-Path $env:LOCALAPPDATA 'ClassMonitor-MySQL'
$pidFile = Join-Path $root 'mysqld.pid'
$port = if ($env:MYSQL_PORT) { [int]$env:MYSQL_PORT } else { 3306 }

if (Test-Path $pidFile) {
  $procId = [int](Get-Content $pidFile | Select-Object -First 1)
  $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
  if ($proc -and $proc.ProcessName -match 'mysqld') {
    Write-Host "[mysql] Stopping PID $procId ..."
    Stop-Process -Id $procId -Force
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
    Write-Host '[mysql] Stopped.'
    exit 0
  }
}

$listeners = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
  Where-Object { (Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).ProcessName -match 'mysqld' }

foreach ($l in $listeners) {
  Write-Host "[mysql] Stopping listener PID $($l.OwningProcess) on port $port ..."
  Stop-Process -Id $l.OwningProcess -Force -ErrorAction SilentlyContinue
}

Write-Host '[mysql] No portable mysqld process found (or already stopped).'
