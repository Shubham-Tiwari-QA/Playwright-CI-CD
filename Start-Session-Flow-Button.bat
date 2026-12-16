@echo off
setlocal
cd /d "%~dp0"

set PORT=5058
set PAGE=http://127.0.0.1:%PORT%

echo.
echo === Stagelearn Session Flow Button ===
echo.

echo Starting the protected Session Flow service on port %PORT%...
rem The watchdog owns the port. Do not kill listeners here: a second desktop
rem click previously raced an existing watchdog and caused "Access is denied".

start "ClassMonitor-Session-Flow-Watchdog" /MIN powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0scripts\session-flow\keep-button-alive.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Sleep -Seconds 3"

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
exit /b 0
