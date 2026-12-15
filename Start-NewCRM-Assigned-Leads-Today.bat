@echo off
setlocal EnableExtensions
cd /d "%~dp0"

set "NODE=%ProgramFiles%\nodejs\node.exe"
if not exist "%NODE%" for /f "delims=" %%i in ('where.exe node 2^>nul') do set "NODE=%%i"
if not exist "%NODE%" (
  echo ERROR: Node.js was not found.
  pause
  exit /b 1
)

echo Opening NewCRM Assigned Leads - Today...
set "NEWCRM_SHOW_BROWSER=1"
"%NODE%" scripts\newcrm-assigned-today.js
if errorlevel 1 (
  echo.
  echo The workflow could not start. Check NewCRM credentials in .env.
  pause
)
