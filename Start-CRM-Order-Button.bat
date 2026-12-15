@echo off
setlocal EnableExtensions
cd /d "%~dp0"

set "PORT=5057"
set "PAGE=http://127.0.0.1:%PORT%"
set "HEALTH=%PAGE%/api/health"
set "SERVERJS=%~dp0scripts\crm-order\button-server.js"
set "WATCHDOG=%~dp0scripts\crm-order\keep-button-alive.ps1"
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
echo === CRM to Stagelearn Order Button ===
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

call :is_up
if not errorlevel 1 goto :open

echo Starting server on port %PORT%...
REM Do not use Task Scheduler, CIM, or Stop-Process here: they return
REM "Access is denied" on restricted Windows profiles.
start "ClassMonitor-CRM-Order-Button" /MIN "%NODE%" "%SERVERJS%"
start "ClassMonitor-CRM-Order-Watchdog" /MIN powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%WATCHDOG%"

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
echo Log: logs\crm-order-button\watchdog.log
pause
exit /b 1

:open
echo Opening %PAGE%
start "" "%PAGE%"
echo Ready - Run Full Flow dabao.
ping -n 3 127.0.0.1 >nul 2>&1
exit /b 0

:is_up
curl.exe -fsS --max-time 3 "%HEALTH%" >nul 2>&1
if not errorlevel 1 exit /b 0
exit /b 1
