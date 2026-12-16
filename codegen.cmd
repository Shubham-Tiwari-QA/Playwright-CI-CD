@echo off
REM Always use installed Google Chrome so missing Playwright Chromium never blocks codegen.
set NODE_OPTIONS=--use-system-ca
node "%~dp0node_modules\@playwright\test\cli.js" codegen --channel=chrome %*
