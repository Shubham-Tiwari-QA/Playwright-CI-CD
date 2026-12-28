try {
  $excel = New-Object -ComObject Excel.Application
  Write-Output ("EXCEL " + $excel.Version)
  $excel.Quit()
} catch {
  Write-Output ("NOEXCEL " + $_.Exception.Message)
}
