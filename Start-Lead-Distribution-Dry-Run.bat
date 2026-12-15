@echo off
setlocal EnableExtensions
cd /d "%~dp0"

set "SCRIPT=%~dp0scripts\devcrm-leads\inspect-navigation.js"
set "NODE=%ProgramFiles%\nodejs\node.exe"

if not exist "%NODE%" (
  for /f "delims=" %%i in ('where.exe node 2^>nul') do (
    set "NODE=%%i"
    goto :node_found
  )
)
:node_found

if not exist "%NODE%" (
  echo ERROR: Node.js not found.
  pause
  exit /b 1
)
if not exist "%SCRIPT%" (
  echo ERROR: Lead Distribution script is missing.
  pause
  exit /b 1
)

echo.
echo === DEVCRM Lead Distribution - Dry Run ===
echo Fresh: rolling 15 days
echo Repeat: Last Call Before = 7 days ago
echo Assignment: disabled
echo.

"%NODE%" "%SCRIPT%"
set "RESULT=%ERRORLEVEL%"
echo.
if not "%RESULT%"=="0" (
  echo Dry-run failed. Check the message above.
) else (
  echo Dry-run completed. No leads were assigned.
)
pause
exit /b %RESULT%
