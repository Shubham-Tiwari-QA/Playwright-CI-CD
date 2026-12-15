$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$linkPath = Get-ChildItem (Join-Path $root 'artifacts\crm2-link-audit\*.json') | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$callPath = Get-ChildItem (Join-Path $root 'artifacts\crm2-call-panel-test\*.json') | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$link = Get-Content -Raw $linkPath.FullName | ConvertFrom-Json
$call = Get-Content -Raw $callPath.FullName | ConvertFrom-Json
$outDir = Join-Path $root 'artifacts\crm2-qa-excel'; New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$out = Join-Path $outDir ('CRM2-QA-Report-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.xlsx')
$excel = New-Object -ComObject Excel.Application; $excel.Visible = $false; $excel.DisplayAlerts = $false
try {
  $book = $excel.Workbooks.Add(); $summary = $book.Worksheets.Item(1); $summary.Name = 'QA Summary'
  $summary.Cells.Item(1,1) = 'CRM2 QA Report'; $summary.Cells.Item(1,1).Font.Bold = $true; $summary.Cells.Item(1,1).Font.Size = 16
  @(@('Dashboard Link Audit','Passed',"$($link.passed) / $($link.total)"), @('Call Lead Status Test','Lead', $call.phone), @('Call Lead Status Test','Confirmed saved',"$($call.passed) / $($call.entries.Count)"), @('Call Lead Status Test','Final status',$call.finalState), @('Call Lead Status Test','Requires verification',($call.entries | Where-Object { -not $_.saved } | ForEach-Object status) -join ', ') ) | ForEach-Object -Begin {$r=3} -Process { $summary.Cells.Item($r,1)=$_[0];$summary.Cells.Item($r,2)=$_[1];$summary.Cells.Item($r,3)=$_[2];$r++ }
  $dash = $book.Worksheets.Add(); $dash.Name='Dashboard Audit'; @('Tab','Result','HTTP','Detail','URL') | ForEach-Object -Begin {$c=1} -Process {$dash.Cells.Item(1,$c)=$_;$dash.Cells.Item(1,$c).Font.Bold=$true;$c++}; $r=2; foreach($x in $link.rows){$dash.Cells.Item($r,1)=$x.label;$dash.Cells.Item($r,2)=$x.result;$dash.Cells.Item($r,3)=$x.status;$dash.Cells.Item($r,4)=$x.detail;$dash.Cells.Item($r,5)=$x.href;$r++}
  $lead = $book.Worksheets.Add(); $lead.Name='Call Lead QA'; @('Lead','Status','Saved','Note','Error') | ForEach-Object -Begin {$c=1} -Process {$lead.Cells.Item(1,$c)=$_;$lead.Cells.Item(1,$c).Font.Bold=$true;$c++}; $r=2; foreach($x in $call.entries){$lead.Cells.Item($r,1)=$call.phone;$lead.Cells.Item($r,2)=$x.status;$lead.Cells.Item($r,3)=$x.saved;$lead.Cells.Item($r,4)=$x.note;$lead.Cells.Item($r,5)=$x.error;$r++}
  foreach($s in @($summary,$dash,$lead)){$s.UsedRange.EntireColumn.AutoFit() | Out-Null;$s.Rows.Item(1).Interior.ColorIndex=15}
  $book.SaveAs($out,51); $book.Close($true); Write-Output $out
} finally { $excel.Quit() | Out-Null; [Runtime.InteropServices.Marshal]::ReleaseComObject($excel) | Out-Null }
