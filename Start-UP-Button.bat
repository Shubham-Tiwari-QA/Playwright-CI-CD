@echo off
cd /d "%~dp0"
set URL=http://127.0.0.1:5059/
set CHROME=C:\Program Files\Google\Chrome\Application\chrome.exe
set WATCH=%~dp0scripts\user-preference\keep-button-alive.ps1
set LOGDIR=%~dp0logs\user-preference-button
if not exist "%LOGDIR%" mkdir "%LOGDIR%"
start "" /min powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%WATCH%"
powershell -NoProfile -Command "$ok=$false; 1..30 | ForEach-Object { try { $r=Invoke-WebRequest '%URL%api/health' -UseBasicParsing -TimeoutSec 2; if($r.StatusCode -eq 200){$ok=$true; break} } catch {}; Start-Sleep -Milliseconds 400 }; if($ok){exit 0}else{exit 1}" >nul 2>&1
if errorlevel 1 (
  echo User Preference panel could not start.
  echo Check "%LOGDIR%\watchdog.log"
  pause
  exit /b 1
)
if exist "%CHROME%" (
  start "" "%CHROME%" "--new-window" "%URL%"
) else (
  start "" "%URL%"
)
exit /b 0