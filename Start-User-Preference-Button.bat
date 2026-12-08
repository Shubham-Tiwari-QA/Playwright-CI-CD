@echo off
cd /d "%~dp0"
set PORT=5059
set URL=http://127.0.0.1:5059/
set CHROME=C:\Program Files\Google\Chrome\Application\chrome.exe
set SERVER=%~dp0scripts\user-preference\button-server.js
set LOGDIR=%~dp0logs\user-preference-button

if not exist "%LOGDIR%" mkdir "%LOGDIR%"

REM start server if not already up
powershell -NoProfile -Command "try{(Invoke-WebRequest '%URL%api/health' -UseBasicParsing -TimeoutSec 2)|Out-Null;exit 0}catch{exit 1}" >nul 2>&1
if errorlevel 1 (
  start "UserPrefServer" /MIN cmd /c "cd /d \"%~dp0\" && node \"%SERVER%\" >> \"%LOGDIR%\server.out.log\" 2>> \"%LOGDIR%\server.err.log\""
  timeout /t 2 /nobreak >nul
)

REM open Chrome to the button panel (force)
if exist "%CHROME%" (
  start "" "%CHROME%" "%URL%"
) else (
  start "" "%URL%"
)

exit /b 0
