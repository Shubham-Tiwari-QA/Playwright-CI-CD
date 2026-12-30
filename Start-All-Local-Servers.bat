@echo off
setlocal EnableExtensions
cd /d "%~dp0"

set "SERVERJS=%~dp0scripts\all-local-servers\button-server.js"
set "NODE=%ProgramFiles%\nodejs\node.exe"
if not exist "%NODE%" if exist "%LocalAppData%\Programs\node\node.exe" set "NODE=%LocalAppData%\Programs\node\node.exe"
if not exist "%NODE%" (
  for /f "delims=" %%i in ('where.exe node 2^>nul') do (
    set "NODE=%%i"
    goto :got_node
  )
)
:got_node
if not exist "%NODE%" (
  echo ERROR: Node.js not found.
  pause
  exit /b 1
)

echo Opening the ClassMonitor All Services panel...
"%NODE%" "%SERVERJS%" --check >nul 2>&1
if errorlevel 1 start "ClassMonitor All Services" /MIN "%NODE%" "%SERVERJS%"

set "PAGE="
set "URLFILE=%TEMP%\cm-all-services-url.txt"
"%NODE%" "%SERVERJS%" --wait %* > "%URLFILE%"
if not errorlevel 1 set /p PAGE=<"%URLFILE%"
del "%URLFILE%" >nul 2>&1
if not defined PAGE (
  echo ERROR: The All Services panel did not start. Check that port 5053 is free.
  pause
  exit /b 1
)

echo Ready: %PAGE%
if not "%ALL_LOCAL_SERVERS_OPEN_BROWSER%"=="0" start "" "%PAGE%"
exit /b 0
