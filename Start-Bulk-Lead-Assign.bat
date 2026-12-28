@echo off
cd /d "%~dp0"
start "Bulk Lead Assign" http://127.0.0.1:5062
node scripts\bulk-lead-assign\button-server.js
