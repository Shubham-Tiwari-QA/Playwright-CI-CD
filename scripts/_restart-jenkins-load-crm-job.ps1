$ErrorActionPreference = "Stop"
$job = "E:\Jenkins\jobs\ClassMonitor-CRM-Order-CI"
if (-not (Test-Path "$job\config.xml")) { throw "missing config.xml" }
if (-not (Test-Path "$job\nextBuildNumber")) { Set-Content "$job\nextBuildNumber" "1" -NoNewline }
Restart-Service Jenkins -Force
$deadline = (Get-Date).AddMinutes(2)
do {
  Start-Sleep -Seconds 3
  $svc = Get-Service Jenkins
  try {
    $code = (Invoke-WebRequest -Uri "http://localhost:8080/login" -UseBasicParsing -TimeoutSec 5).StatusCode
  } catch {
    $code = 0
  }
} while ($svc.Status -ne "Running" -or $code -eq 0 -and (Get-Date) -lt $deadline)
"SERVICE=$($svc.Status)"
"HTTP_LOGIN=$code"
"JOB_DIR_OK=$(Test-Path $job\config.xml)"
Get-ChildItem "E:\Jenkins\jobs" -Name
