$excel = $null
try { $excel = [Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application') } catch { $excel = New-Object -ComObject Excel.Application }
$wb = $null
foreach ($book in @($excel.Workbooks)) {
  if ($book.Name -eq 'GiniMini_Mobile_QA_Report_22-Dec-2026.xlsx') { $wb = $book }
}
if (-not $wb) { $wb = $excel.Workbooks.Open('E:\ClassMonitor-Automation\reports\ginimini-full-qa\GiniMini_Mobile_QA_Report_22-Dec-2026.xlsx') }
foreach ($name in @('Test Cases', 'Pages Tested', 'Broken Links', 'Screenshots')) {
  $ws = $wb.Worksheets.Item($name)
  Write-Output ($name + ' hyperlinks=' + $ws.Hyperlinks.Count + ' shapes=' + $ws.Shapes.Count)
}
$pages = $wb.Worksheets.Item('Pages Tested')
Write-Output ('page sample ' + $pages.Cells.Item(2, 2).Hyperlinks.Item(1).Address)
Write-Output ('shot sample ' + $pages.Cells.Item(2, 4).Hyperlinks.Item(1).Address)
$shots = $wb.Worksheets.Item('Screenshots')
$shapeLinks = 0
foreach ($shape in @($shots.Shapes)) {
  try { if ($shape.Hyperlink.Address) { $shapeLinks++ } } catch {}
}
Write-Output ('screenshot shape links=' + $shapeLinks)
