@echo off
setlocal EnableExtensions
cd /d "%~dp0..\.."
set PORT=5059
set ROOT=%cd%
set SERVER=%ROOT%\scripts\user-preference\button-server.js
set LOGDIR=%ROOT%\logs\user-preference-button
if not exist "%LOGDIR%" mkdir "%LOGDIR%" >nul 2>&1
set LOG=%LOGDIR%\watchdog.log

echo [%DATE% %TIME%] Watchdog start >> "%LOG%"

:loop
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "try { $r=Invoke-WebRequest -Uri 'http://127.0.0.1:%PORT%/api/health' -UseBasicParsing -TimeoutSec 3; if($r.StatusCode -eq 200){ exit 0 } else { exit 1 } } catch { exit 1 }"
if not errorlevel 1 (
  timeout /t 15 /nobreak >nul
  goto :loop
)

echo [%DATE% %TIME%] Health failed - restarting >> "%LOG%"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$conns=Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue; foreach($c in $conns){ try{ Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue } catch {} }" >nul 2>&1
timeout /t 1 /nobreak >nul
start "CM-UserPref-Server" /MIN cmd /c "cd /d \"%ROOT%\" && node \"%SERVER%\" >> \"%LOGDIR%\server.out.log\" 2>> \"%LOGDIR%\server.err.log\""
timeout /t 3 /nobreak >nul
goto :loop
