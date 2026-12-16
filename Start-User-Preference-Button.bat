@echo off
cd /d "%~dp0"
set URL=http://127.0.0.1:5059/
set CHROME=C:\Program Files\Google\Chrome\Application\chrome.exe
set SERVER=%~dp0scripts\user-preference\button-server.js
set LOGDIR=%~dp0logs\user-preference-button
if not exist "%LOGDIR%" mkdir "%LOGDIR%"
rem Start the panel directly. A shortcut must open reliably even when the watchdog is unavailable.
powershell -NoProfile -Command "try { $r=Invoke-WebRequest '%URL%api/health' -UseBasicParsing -TimeoutSec 2; if($r.StatusCode -eq 200){exit 0} } catch {}; exit 1" >nul 2>&1
if errorlevel 1 (
  start "CM-UserPreference" /min "%ProgramFiles%\nodejs\node.exe" "%SERVER%"
)
rem Give Node a moment to bind the local port. Do not block the user on a false health-check timeout.
powershell -NoProfile -Command "Start-Sleep -Seconds 3" >nul 2>&1
if exist "%CHROME%" (
  start "" "%CHROME%" "--new-window" "%URL%"
) else (
  start "" "%URL%"
)
exit /b 0
