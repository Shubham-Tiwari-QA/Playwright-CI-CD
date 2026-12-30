# Adds a Windows Startup shortcut so all local control panels start after sign-in.
$root = Split-Path -Parent $PSScriptRoot
$launcher = Join-Path $root 'Start-All-Local-Servers.bat'
if (-not (Test-Path -LiteralPath $launcher)) {
  throw "Launcher not found: $launcher"
}

$startup = [Environment]::GetFolderPath('Startup')
$shortcutPath = Join-Path $startup 'ClassMonitor-All-Local-Servers.lnk'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $launcher
$shortcut.Arguments = '--start-all'
$shortcut.WorkingDirectory = $root
$shortcut.WindowStyle = 7
$shortcut.Description = 'Start all ClassMonitor local control panels'
$ErrorActionPreference = 'Stop'
$shortcut.Save()

Write-Output "Startup shortcut created: $shortcutPath"
