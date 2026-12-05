@echo off
setlocal
cd /d "%~dp0"

set PORT=5056
set PAGE=http://127.0.0.1:%PORT%
set TASK=ClassMonitor Subscription Flow Button

echo.
echo === Subscription Flow Button (permanent) ===
echo.

REM Prefer Windows Scheduled Task (survives Cursor / terminal close)
schtasks /Query /TN "%TASK%" >nul 2>&1
if errorlevel 1 (
  echo Installing permanent task ^(logon + auto-restart^)...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup-subscription-flow-button-task.ps1"
  if errorlevel 1 (
    echo Task install failed — starting watchdog directly...
    goto :direct
  )
  goto :open
)

echo Starting scheduled task "%TASK%"...
schtasks /Run /TN "%TASK%" >nul 2>&1
timeout /t 2 /nobreak >nul

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ok=$false; for ($i=0; $i -lt 40; $i++) { try { $r=Invoke-WebRequest -Uri '%PAGE%/api/health' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { $ok=$true; break } } catch {}; Start-Sleep -Milliseconds 400 }; if (-not $ok) { exit 1 }; Write-Host 'Server healthy.'"
if errorlevel 1 (
  echo Task did not become healthy — falling back to direct watchdog...
  goto :direct
)
goto :open

:direct
echo Freeing port %PORT% if needed...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$conns=Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue; foreach($c in $conns){ try{ Stop-Process -Id $c.OwningProcess -Force -ErrorAction Stop } catch {} }"
timeout /t 1 /nobreak >nul
start "ClassMonitor-Subscription-Flow-Watchdog" /MIN powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0scripts\subscription-flow\keep-button-alive.ps1"
timeout /t 3 /nobreak >nul
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ok=$false; for ($i=0; $i -lt 40; $i++) { try { $r=Invoke-WebRequest -Uri '%PAGE%/api/health' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { $ok=$true; break } } catch {}; Start-Sleep -Milliseconds 400 }; if (-not $ok) { Write-Host 'ERROR: server did not become healthy'; exit 1 }; Write-Host 'Server healthy.'"
if errorlevel 1 (
  echo.
  echo Server start failed. Check Node.js / port %PORT%.
  echo Log: logs\subscription-flow-button\watchdog.log
  pause
  exit /b 1
)

:open
echo Opening browser...
start "" "%PAGE%"
echo.
echo Panel: %PAGE%
echo Permanent: Windows task "%TASK%" ^(At logon + auto-restart^)
echo.
timeout /t 4 /nobreak >nul
exit /b 0
