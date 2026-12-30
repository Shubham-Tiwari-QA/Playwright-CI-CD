# Opens the All Services panel (http://127.0.0.1:5053).
# The "Start All ClassMonitor Servers" desktop shortcut runs this file.
$root = Split-Path -Parent $PSScriptRoot
& (Join-Path $root 'Start-All-Local-Servers.bat')
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host 'Click "Start All Services" in the browser. You can close this window.'
