$ErrorActionPreference = 'Stop'
$root = 'E:\ClassMonitor-Automation\reports\ginimini-full-qa'
$src = Join-Path $root 'GiniMini_Mobile_QA_Report_22-Dec-2026.xlsx'
$out = Join-Path $root 'GiniMini_Mobile_QA_Report_22-Dec-2026.xlsx'

function Add-Link($ws, $cell, $address, $text) {
  if (-not $address) { return }
  try {
    if ($cell.Hyperlinks.Count -gt 0) { $cell.Hyperlinks.Delete() }
  } catch {}
  $ws.Hyperlinks.Add($cell, $address, '', $text, $text) | Out-Null
  $cell.Font.Color = 0xC16305
  $cell.Font.Underline = 2
}

$excel = $null
$openedHere = $false
try {
  $excel = [Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application')
} catch {
  $excel = New-Object -ComObject Excel.Application
  $openedHere = $true
}
$excel.Visible = $true
$excel.DisplayAlerts = $false

$wb = $null
foreach ($book in @($excel.Workbooks)) {
  if ($book.FullName -eq $src -or $book.Name -eq 'GiniMini_Mobile_QA_Report_22-Dec-2026.xlsx') { $wb = $book }
}
if (-not $wb) {
  $wb = $excel.Workbooks.Open($src)
}

# Executive summary site link
$summary = $wb.Worksheets.Item('Executive Summary')
$summary.Cells.Item(3, 1).Value2 = 'Site: https://ginimini.com/'
Add-Link $summary $summary.Cells.Item(3, 1) 'https://ginimini.com/' 'https://ginimini.com/'
$htmlPath = Join-Path $root 'GiniMini_Mobile_QA_Report_22-Dec-2026.html'
$summary.Cells.Item(19, 1).Value2 = 'Open clickable HTML report'
Add-Link $summary $summary.Cells.Item(19, 1) $htmlPath 'Open clickable HTML report'

# Test cases: screenshot path and matching page
$cases = $wb.Worksheets.Item('Test Cases')
$cases.Cells.Item(1, 6).Value2 = 'Open page'
$cases.Cells.Item(1, 6).Font.Bold = $true
$cases.Cells.Item(1, 6).Interior.Color = 0x4A1D3B
$cases.Cells.Item(1, 6).Font.Color = 0xFFFFFF
$pageByCase = @{
  'TC-01' = 'https://ginimini.com/'
  'TC-02' = 'https://ginimini.com/'
  'TC-03' = 'https://ginimini.com/'
  'TC-04' = 'https://ginimini.com/products/the-unspeakable-a-taboo-charade-game'
  'TC-05' = 'https://ginimini.com/products/the-unspeakable-a-taboo-charade-game'
  'TC-06' = 'https://ginimini.com/cart'
  'TC-07' = 'https://ginimini.com/cart'
  'TC-08' = 'https://ginimini.com/cart'
  'TC-09' = 'https://ginimini.com/cart'
  'TC-10' = 'https://ginimini.com/cart'
  'TC-11' = 'https://ginimini.com/cart'
  'TC-12' = 'https://ginimini.com/cart'
  'TC-13' = 'https://ginimini.com/cart'
  'TC-14' = 'https://ginimini.com/cart'
  'TC-15' = 'https://ginimini.com/cart'
  'TC-16' = 'https://ginimini.com/cart'
  'TC-17' = 'https://ginimini.com/policies/shipping-policy'
  'TC-27' = 'https://ginimini.com/policies/shipping-policy'
  'TC-28' = 'https://ginimini.com/products/the-unspeakable'
  'TC-29' = 'https://ginimini.com/collections/all-product'
  'TC-30' = 'https://ginimini.com/'
}
$lastCase = $cases.UsedRange.Rows.Count
for ($r = 2; $r -le $lastCase; $r++) {
  $id = [string]$cases.Cells.Item($r, 1).Text
  $shot = [string]$cases.Cells.Item($r, 5).Text
  if ($shot) {
    $full = Join-Path $root ($shot -replace '/', '\')
    if (Test-Path $full) {
      Add-Link $cases $cases.Cells.Item($r, 5) $full 'Open screenshot'
    }
  }
  if ($pageByCase.ContainsKey($id)) {
    $cases.Cells.Item($r, 6).Value2 = $pageByCase[$id]
    Add-Link $cases $cases.Cells.Item($r, 6) $pageByCase[$id] $pageByCase[$id]
  }
}
$cases.Columns.Item(6).AutoFit() | Out-Null

# Pages: URL and screenshot
$pages = $wb.Worksheets.Item('Pages Tested')
$lastPage = $pages.UsedRange.Rows.Count
for ($r = 2; $r -le $lastPage; $r++) {
  $url = [string]$pages.Cells.Item($r, 2).Text
  if ($url -match '^https?://') {
    Add-Link $pages $pages.Cells.Item($r, 2) $url $url
  }
  $shot = [string]$pages.Cells.Item($r, 4).Text
  if ($shot -and $shot -notmatch '^Open ') {
    $full = Join-Path $root ('crawl\' + $shot)
    if (Test-Path $full) {
      $pages.Cells.Item($r, 4).Value2 = 'Open screenshot'
      Add-Link $pages $pages.Cells.Item($r, 4) $full 'Open screenshot'
    }
  }
}

# Broken links
$links = $wb.Worksheets.Item('Broken Links')
$lastLink = $links.UsedRange.Rows.Count
for ($r = 2; $r -le $lastLink; $r++) {
  $url = [string]$links.Cells.Item($r, 2).Text
  if ($url -match '^https?://') {
    Add-Link $links $links.Cells.Item($r, 2) $url $url
  }
  $from = [string]$links.Cells.Item($r, 3).Text
  if ($from -match '^https?://') {
    Add-Link $links $links.Cells.Item($r, 3) $from $from
  }
}

# Screenshots sheet: clickable image, page link, screenshot link
$shots = $wb.Worksheets.Item('Screenshots')
$shots.Cells.Item(2, 1).Value2 = 'Screenshot'
$shots.Cells.Item(2, 2).Value2 = 'Open screenshot'
$shots.Cells.Item(2, 3).Value2 = 'Open page'
$shots.Columns.Item(2).ColumnWidth = 22
$shots.Columns.Item(3).ColumnWidth = 70

$shotPages = @{
  'Android homepage' = @('screenshots\android-01-home.png', 'https://ginimini.com/')
  'iOS homepage' = @('screenshots\ios-01-home.png', 'https://ginimini.com/')
  'Instagram profile homepage' = @('screenshots\instagram-01-home.png', 'https://ginimini.com/')
  'Cart quantity 1 and SHOP10' = @('screenshots\android-04-cart.png', 'https://ginimini.com/cart')
  'Quantity plus split the line' = @('screenshots\android-05-qty-plus.png', 'https://ginimini.com/cart')
  'Cart update error' = @('screenshots\android-07-coupon-unavailable.png', 'https://ginimini.com/cart')
  'WOW200 applied' = @('screenshots\android-wow200-total.png', 'https://ginimini.com/cart')
  'Checkout default state Goa' = @('screenshots\android-08-checkout.png', 'https://ginimini.com/cart')
  'Invalid PIN' = @('screenshots\android-09-invalid-pin.png', 'https://ginimini.com/cart')
  'Free shipping and Razorpay' = @('screenshots\android-10-valid-address-shipping.png', 'https://ginimini.com/cart')
  'Invalid discount rejected' = @('screenshots\android-checkout-invalid-discount.png', 'https://ginimini.com/cart')
  'Shipping policy 404' = @('screenshots\android-404-shipping-policy.png', 'https://ginimini.com/policies/shipping-policy')
  'Quantity 3 split into two lines' = @('screenshots\android-qty3-before-coupon.png', 'https://ginimini.com/cart')
  'Collection count shows 0' = @('crawl\collections_all-product.jpg', 'https://ginimini.com/collections/all-product')
}

$used = $shots.UsedRange.Rows.Count
for ($r = 3; $r -le $used; $r++) {
  $caption = [string]$shots.Cells.Item($r, 1).Text
  if (-not $shotPages.ContainsKey($caption)) { continue }
  $pair = $shotPages[$caption]
  $full = Join-Path $root $pair[0]
  $page = $pair[1]
  if (Test-Path $full) {
    Add-Link $shots $shots.Cells.Item($r, 2) $full 'Open screenshot'
  }
  Add-Link $shots $shots.Cells.Item($r, 3) $page $page
}

foreach ($shape in @($shots.Shapes)) {
  $caption = ''
  # Match shape to the caption row just above the image by vertical position.
  $top = [double]$shape.Top
  $bestRow = 0
  $bestDist = 1e9
  for ($r = 3; $r -le $used; $r++) {
    $caption = [string]$shots.Cells.Item($r, 1).Text
    if (-not $shotPages.ContainsKey($caption)) { continue }
    $cellTop = [double]$shots.Cells.Item($r, 1).Top
    $dist = [math]::Abs($top - $cellTop)
    if ($dist -lt $bestDist) { $bestDist = $dist; $bestRow = $r }
  }
  if ($bestRow -gt 0) {
    $caption = [string]$shots.Cells.Item($bestRow, 1).Text
    $full = Join-Path $root $shotPages[$caption][0]
    if (Test-Path $full) {
      try { $shots.Hyperlinks.Add($shape, $full, '', 'Open screenshot', 'Open screenshot') | Out-Null } catch {}
    }
  }
}

try {
  $wb.Save()
  Write-Output 'SAVED existing workbook'
} catch {
  $copy = Join-Path $root 'GiniMini_Mobile_QA_Report_22-Dec-2026_Clickable.xlsx'
  $wb.SaveAs($copy)
  Write-Output "SAVED COPY $copy"
}

if ($openedHere) {
  $excel.Visible = $true
}
Write-Output 'DONE'
