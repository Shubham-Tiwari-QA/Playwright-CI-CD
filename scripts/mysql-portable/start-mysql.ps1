# Start a portable MySQL under %LOCALAPPDATA%\ClassMonitor-MySQL (no Windows service).
$ErrorActionPreference = 'Stop'

$root = Join-Path $env:LOCALAPPDATA 'ClassMonitor-MySQL'
$mysqld = Get-ChildItem $root -Recurse -Filter 'mysqld.exe' -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -notmatch '\\data\\' } |
  Select-Object -First 1

if (-not $mysqld) {
  Write-Host @"
[mysql] Portable MySQL not found under $root

Install options:
  1) Approve UAC and run:
       winget install --id Oracle.MySQL --exact --source winget --accept-package-agreements --accept-source-agreements
  2) Or download ZIP and extract to $root :
       https://cdn.mysql.com/Downloads/MySQL-8.4/mysql-8.4.13.1-winx64.zip
  3) Or point .env MYSQL_* at your existing staging MySQL, then skip db:start.
"@
  exit 1
}

$base = $mysqld.Directory.Parent.FullName
$dataDir = Join-Path $root 'data'
$tmpDir = Join-Path $root 'tmp'
$port = if ($env:MYSQL_PORT) { [int]$env:MYSQL_PORT } else { 3306 }
$pidFile = Join-Path $root 'mysqld.pid'
$errLog = Join-Path $root 'mysqld.err'
$myIni = Join-Path $root 'my.ini'

New-Item -ItemType Directory -Force -Path $dataDir, $tmpDir | Out-Null

@"
[mysqld]
basedir=$($base -replace '\\','/')
datadir=$($dataDir -replace '\\','/')
tmpdir=$($tmpDir -replace '\\','/')
port=$port
bind-address=127.0.0.1
mysqlx=0
"@ | Set-Content -Path $myIni -Encoding ASCII

# Already running?
$existing = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if ($existing) {
  Write-Host "[mysql] Port $port already listening (PID $($existing.OwningProcess)). OK."
  exit 0
}

if (-not (Test-Path (Join-Path $dataDir 'mysql'))) {
  Write-Host '[mysql] Initializing data directory (insecure root, local QA only)...'
  & $mysqld.FullName --defaults-file=$myIni --initialize-insecure --console
  if ($LASTEXITCODE -ne 0) { throw "mysqld --initialize-insecure failed ($LASTEXITCODE)" }
}

Write-Host "[mysql] Starting $($mysqld.FullName) on 127.0.0.1:$port ..."
$proc = Start-Process -FilePath $mysqld.FullName -ArgumentList @(
  "--defaults-file=$myIni",
  "--standalone",
  "--console"
) -PassThru -WindowStyle Hidden -RedirectStandardError $errLog

$proc.Id | Set-Content $pidFile
$ready = $false
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Seconds 1
  if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
    $ready = $true
    break
  }
  if ($proc.HasExited) { break }
}

if (-not $ready) {
  Write-Host '[mysql] Failed to start. Last log lines:'
  if (Test-Path $errLog) { Get-Content $errLog -Tail 40 }
  exit 1
}

Write-Host "[mysql] Running (PID $($proc.Id)). Next: npm run db:setup"
