@echo off
setlocal EnableExtensions
cd /d "%~dp0"

set "PORT=5055"
set "PAGE=http://127.0.0.1:%PORT%"
set "SERVER=%~dp0scripts\storefront-daily\button-server.js"

powershell -NoProfile -Command "try { $r=Invoke-WebRequest '%PAGE%/api/health' -UseBasicParsing -TimeoutSec 2; if($r.StatusCode -eq 200){exit 0} } catch {}; exit 1" >nul 2>&1
if errorlevel 1 start "ClassMonitor-Storefront-Daily" /min node "%SERVER%"

timeout /t 2 /nobreak >nul
start "" "%PAGE%"
exit /b 0
