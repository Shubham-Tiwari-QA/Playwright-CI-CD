@echo off
setlocal
cd /d "%~dp0"

set PORT=5058
set PAGE=http://127.0.0.1:%PORT%

echo.
echo === Stagelearn Session Flow Button ===
echo.

echo Freeing port %PORT% if needed...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$conns=Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue; foreach($c in $conns){ try{ Stop-Process -Id $c.OwningProcess -Force -ErrorAction Stop } catch {} }"
timeout /t 1 /nobreak >nul

start "ClassMonitor-Session-Flow-Watchdog" /MIN powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0scripts\session-flow\keep-button-alive.ps1"
timeout /t 3 /nobreak >nul

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ok=$false; for ($i=0; $i -lt 40; $i++) { try { $r=Invoke-WebRequest -Uri '%PAGE%/api/health' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { $ok=$true; break } } catch {}; Start-Sleep -Milliseconds 400 }; if (-not $ok) { Write-Host 'ERROR: server did not become healthy'; exit 1 }; Write-Host 'Server healthy.'"
if errorlevel 1 (
  echo.
  echo Server start failed. Check Node.js / port %PORT%.
  echo Log: logs\session-flow-button\watchdog.log
  pause
  exit /b 1
)

echo Opening browser...
start "" "%PAGE%"
echo.
echo Panel: %PAGE%
echo Big button: Run Full Flow + Mail
echo.
timeout /t 3 /nobreak >nul
exit /b 0
