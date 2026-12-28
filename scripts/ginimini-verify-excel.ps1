$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false
$wb = $excel.Workbooks.Open('E:\ClassMonitor-Automation\reports\ginimini-full-qa\GiniMini_Mobile_QA_Report_22-Dec-2026.xlsx')
foreach ($ws in $wb.Worksheets) {
  Write-Output ($ws.Name + ' rows=' + $ws.UsedRange.Rows.Count + ' shapes=' + $ws.Shapes.Count)
}
$wb.Close($false)
$excel.Quit()
