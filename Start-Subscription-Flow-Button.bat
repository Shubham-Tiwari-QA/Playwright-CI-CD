@echo off
setlocal EnableExtensions
cd /d "%~dp0"

set "PORT=5056"
set "PAGE=http://127.0.0.1:%PORT%"
set "HEALTH=%PAGE%/api/health"
set "SERVERJS=%~dp0scripts\subscription-flow\button-server.js"
set "WATCHDOG=%~dp0scripts\subscription-flow\keep-button-alive.ps1"
set "NODE=%ProgramFiles%\nodejs\node.exe"
if not exist "%NODE%" if exist "%LocalAppData%\Programs\node\node.exe" set "NODE=%LocalAppData%\Programs\node\node.exe"
if not exist "%NODE%" (
  for /f "delims=" %%i in ('where.exe node 2^>nul') do (
    set "NODE=%%i"
    goto :got_node
  )
)
:got_node

echo.
echo === Subscription Flow Button ===
echo.

if not exist "%NODE%" (
  echo ERROR: Node.js not found.
  pause
  exit /b 1
)
if not exist "%SERVERJS%" (
  echo ERROR: Missing %SERVERJS%
  pause
  exit /b 1
)

REM Best-effort desktop shortcuts (never fail the bat)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install-subscription-flow-startup.ps1" >nul 2>&1

call :is_up
if not errorlevel 1 goto :open

echo Starting server on port %PORT%...
REM Do not kill processes (Access denied on this PC). Just start; if already up, health wins.
start "ClassMonitor-SubFlow-Button" /MIN "%NODE%" "%SERVERJS%"
start "ClassMonitor-SubFlow-Watchdog" /MIN powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%WATCHDOG%"

set /a _n=0
:wait
call :is_up
if not errorlevel 1 (
  echo Server healthy.
  goto :open
)
set /a _n+=1
if %_n% GEQ 30 goto :fail
ping -n 2 127.0.0.1 >nul 2>&1
goto :wait

:fail
echo.
echo Server start failed. Port %PORT% / Node:
echo   %NODE%
echo Log: logs\subscription-flow-button\watchdog.log
pause
exit /b 1

:open
echo Opening %PAGE%
start "" "%PAGE%"
echo Ready — Create / Run Flow dabao.
ping -n 3 127.0.0.1 >nul 2>&1
exit /b 0

REM curl only — no PowerShell web calls (Access denied on some PCs)
:is_up
curl.exe -fsS --max-time 3 "%HEALTH%" >nul 2>&1
if not errorlevel 1 exit /b 0
exit /b 1
