@echo off
cd /d "%~dp0"
set URL=http://127.0.0.1:5059/
set CHROME=C:\Program Files\Google\Chrome\Application\chrome.exe
set SERVER=%~dp0scripts\user-preference\button-server.js
set LOGDIR=%~dp0logs\user-preference-button
if not exist "%LOGDIR%" mkdir "%LOGDIR%"

powershell -NoProfile -Command "try{(Invoke-WebRequest '%URL%api/health' -UseBasicParsing -TimeoutSec 2)|Out-Null;exit 0}catch{exit 1}" >nul 2>&1
if errorlevel 1 (
  start "UserPrefServer" /MIN cmd /c "cd /d \"%~dp0\" && node \"%SERVER%\" >> \"%LOGDIR%\server.out.log\" 2>> \"%LOGDIR%\server.err.log\""
  timeout /t 3 /nobreak >nul
)

if exist "%CHROME%" (
  start "" "%CHROME%" --new-window "%URL%"
) else (
  start "" "%URL%"
)
exit /b 0
