@echo off
cd /d "%~dp0"
echo Starting ClassMonitor Daily Button...
echo Browser will open. Click "Run Daily Check".
echo.
call npm run storefront:button
pause
