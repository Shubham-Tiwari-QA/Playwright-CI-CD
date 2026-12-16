#Requires -RunAsAdministrator
<#
  Fixes Jenkins HTTP 403 "No valid crumb was included in the request"
  by enabling Default Crumb Issuer proxy compatibility, then restarts Jenkins.

  Run (Admin PowerShell):
    powershell -ExecutionPolicy Bypass -File scripts\fix-jenkins-crumb.ps1
#>
$ErrorActionPreference = 'Stop'
$config = 'E:\Jenkins\config.xml'
if (-not (Test-Path $config)) { throw "Missing $config" }

Write-Host 'Stopping Jenkins so in-memory config cannot overwrite disk edit...'
Stop-Service Jenkins -Force
Start-Sleep -Seconds 5

$bak = "$config.bak-crumb-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
Copy-Item $config $bak
Write-Host "Backup: $bak"

$xml = Get-Content $config -Raw
if ($xml -notmatch 'excludeClientIPFromCrumb') {
  if ($xml -notmatch '<crumbIssuer class="hudson.security.csrf.DefaultCrumbIssuer"/>') {
    throw 'Expected DefaultCrumbIssuer entry not found in config.xml'
  }
  $xml = $xml.Replace(
    '<crumbIssuer class="hudson.security.csrf.DefaultCrumbIssuer"/>',
    '<crumbIssuer class="hudson.security.csrf.DefaultCrumbIssuer"><excludeClientIPFromCrumb>true</excludeClientIPFromCrumb></crumbIssuer>'
  )
  $utf8 = New-Object System.Text.UTF8Encoding $false
  [System.IO.File]::WriteAllText($config, $xml, $utf8)
  Write-Host 'Enabled excludeClientIPFromCrumb=true'
} else {
  Write-Host 'excludeClientIPFromCrumb already enabled'
}

Write-Host 'Starting Jenkins...'
Start-Service Jenkins
$deadline = (Get-Date).AddMinutes(3)
do {
  Start-Sleep -Seconds 4
  $svc = Get-Service Jenkins
  try {
    $code = (Invoke-WebRequest -Uri 'http://localhost:8080/login' -UseBasicParsing -TimeoutSec 5).StatusCode
  } catch {
    $code = 0
  }
  Write-Host "wait svc=$($svc.Status) http=$code"
} while (($svc.Status -ne 'Running' -or $code -eq 0) -and (Get-Date) -lt $deadline)

Write-Host "SERVICE=$($svc.Status) HTTP=$code"
Write-Host 'Use Build with Parameters (not dashboard play icon):'
Write-Host 'http://localhost:8080/job/ClassMonitor-Session-Flow-CI/buildWithParameters'
Start-Process 'http://localhost:8080/job/ClassMonitor-Session-Flow-CI/buildWithParameters'
