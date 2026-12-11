@echo off
cd /d "%~dp0"
set URL=http://127.0.0.1:5059/
set CHROME=C:\Program Files\Google\Chrome\Application\chrome.exe
set WATCH=%~dp0scripts\user-preference\keep-button-alive.ps1
set LOGDIR=%~dp0logs\user-preference-button
if not exist "%LOGDIR%" mkdir "%LOGDIR%"

REM The watchdog loops forever, so it must run independently of this launcher.
REM It is the only process allowed to start/restart the Node server.
start "" /b powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "%WATCH%"

REM Wait for the server to be ready before opening Chrome.
powershell -NoProfile -Command "$ok=$false; 1..20 | %% { try { $r=Invoke-WebRequest '%URL%api/health' -UseBasicParsing -TimeoutSec 2; if($r.StatusCode -eq 200){$ok=$true;break} } catch {}; Start-Sleep -Milliseconds 500 }; if($ok){exit 0}else{exit 1}" >nul 2>&1
if errorlevel 1 (
  echo User Preference panel could not start. Check "%LOGDIR%\watchdog.log".
  exit /b 1
)

if exist "%CHROME%" (
  start "" "%CHROME%" --new-window "%URL%"
) else (
  start "" "%URL%"
)
exit /b 0
