@echo off
setlocal EnableExtensions
cd /d "%~dp0"

set "PORT=5062"
set "PAGE=http://127.0.0.1:%PORT%"
set "HEALTH=%PAGE%/api/health"
set "SERVERJS=%~dp0scripts\bulk-lead-assign\button-server.js"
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
echo === Bulk Lead Assign ===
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

echo Starting the lead assignment panel...
start "ClassMonitor Bulk Lead Assign" /MIN "%NODE%" "%SERVERJS%"

set /a _n=0
:wait
call :is_up
if not errorlevel 1 goto :open
set /a _n+=1
if %_n% GEQ 30 goto :fail
ping -n 2 127.0.0.1 >nul 2>&1
goto :wait

:fail
echo.
echo The panel did not start. Check Node.js and that port %PORT% is free.
pause
exit /b 1

:open
echo Opening %PAGE%
start "" "%PAGE%"
ping -n 2 127.0.0.1 >nul 2>&1
exit /b 0

:is_up
curl.exe -fsS --max-time 3 "%HEALTH%" >nul 2>&1
if not errorlevel 1 exit /b 0
exit /b 1
