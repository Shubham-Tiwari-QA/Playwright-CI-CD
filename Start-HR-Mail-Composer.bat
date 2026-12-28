@echo off
cd /d "%~dp0"
start "HR Mail Composer" http://127.0.0.1:5054
node scripts\hr-mail\button-server.js
