@echo off
setlocal
cd /d "%~dp0"

set PORT=5056
set PAGE=http://127.0.0.1:%PORT%

echo.
echo === Subscription Flow Button ===
echo Freeing port %PORT% if old server is stuck...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$conns = Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue; foreach ($c in $conns) { try { Stop-Process -Id $c.OwningProcess -Force -ErrorAction Stop; Write-Host ('Stopped PID ' + $c.OwningProcess) } catch {} }"

timeout /t 1 /nobreak >nul

echo Starting server...
start "ClassMonitor-Subscription-Flow-Button" /MIN cmd /c "cd /d %~dp0 && node scripts\subscription-flow\button-server.js"

echo Waiting for health...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ok=$false; for ($i=0; $i -lt 40; $i++) { try { $r = Invoke-WebRequest -Uri '%PAGE%/api/health' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { $ok=$true; break } } catch {} ; Start-Sleep -Milliseconds 400 }; if (-not $ok) { Write-Host 'ERROR: server did not become healthy'; exit 1 }; Write-Host 'Server healthy.'"

if errorlevel 1 (
  echo.
  echo Server start failed. Check Node.js / port %PORT%.
  pause
  exit /b 1
)

echo Opening Chrome...
start "" chrome %PAGE%
echo.
echo Panel: %PAGE%
echo Minimized window "ClassMonitor-Subscription-Flow-Button" open rakho.
echo.
pause
