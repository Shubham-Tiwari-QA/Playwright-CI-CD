$ErrorActionPreference = 'Stop'
$root = 'E:\ClassMonitor-Automation\reports\ginimini-full-qa'
$out = Join-Path $root 'GiniMini_Mobile_QA_Report_22-Dec-2026.xlsx'
if (Test-Path $out) { Remove-Item $out -Force }

$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false
$excel.DisplayAlerts = $false
$wb = $excel.Workbooks.Add()

function Set-Header($ws, $headers) {
  for ($i = 0; $i -lt $headers.Count; $i++) {
    $cell = $ws.Cells.Item(1, $i + 1)
    $cell.Value2 = $headers[$i]
    $cell.Font.Bold = $true
    $cell.Interior.Color = 0x4A1D3B
    $cell.Font.Color = 0xFFFFFF
  }
}

function Write-Rows($ws, $rows) {
  $r = 2
  foreach ($row in $rows) {
    for ($c = 0; $c -lt $row.Count; $c++) {
      $ws.Cells.Item($r, $c + 1).Value2 = [string]$row[$c]
    }
    $r++
  }
  $ws.Columns.AutoFit() | Out-Null
  $ws.Rows.Item(1).AutoFilter() | Out-Null
}

# Summary
$summary = $wb.Worksheets.Item(1)
$summary.Name = 'Executive Summary'
$summary.Cells.Item(1, 1).Value2 = 'GiniMini mobile QA report'
$summary.Cells.Item(1, 1).Font.Bold = $true
$summary.Cells.Item(1, 1).Font.Size = 16
$lines = @(
  'Site: https://ginimini.com/',
  'Test date: 22 December 2026',
  'Android: Pixel 7 viewport. iOS: iPhone 14 viewport.',
  'Instagram: Instagram Android user agent on Pixel 7. Physical Instagram app was not used.',
  'Pages opened: 212. HTTP 200: 211. HTTP 404: 1 shipping policy.',
  'Links checked: 341.',
  'Add to Cart: Pass on Android, iOS and Instagram profile.',
  'Quantity plus and minus: Fail. Plus adds a second line at Rs.490 and total becomes Rs.1,039.',
  'SHOP10 on quantity 1: Pass. Subtotal Rs.543.51.',
  'WOW200: Pass. Not applied below Rs.1,500. Applied -Rs.100 on an eligible cart.',
  'Invalid checkout discount: Pass. Enter a valid discount code.',
  'Invalid PIN: Pass. Validation is shown. Valid PIN 452001: Pass.',
  'Shipping: Standard FREE for Indore PIN 452001. Delivery estimate: Fail. Shipping policy URL: 404.',
  'Razorpay, Shopify order, duplicate order, Meta Purchase: Blocked. No live payment was submitted.',
  'Meta AddToCart: Partial. InitiateCheckout: Pass.',
  'Speed: Android homepage load about 6.8 s and transfer about 7.25 MB. PageSpeed API returned 429.',
  'HTML report with screenshots: GiniMini_Mobile_QA_Report_22-Dec-2026.html'
)
for ($i = 0; $i -lt $lines.Count; $i++) {
  $summary.Cells.Item($i + 3, 1).Value2 = $lines[$i]
}
$summary.Columns.Item(1).ColumnWidth = 140

# Test cases
$cases = $wb.Worksheets.Add()
$cases.Name = 'Test Cases'
Set-Header $cases @('ID', 'Test case', 'Expected', 'Status', 'Screenshot')
$caseRows = @(
  @('TC-01', 'Open homepage on Android', 'HTTP 200 and mobile homepage renders', 'Pass', 'screenshots/android-01-home.png'),
  @('TC-02', 'Open homepage on iOS', 'HTTP 200 and mobile homepage renders', 'Pass', 'screenshots/ios-01-home.png'),
  @('TC-03', 'Open homepage on Instagram profile', 'Storefront loads in Instagram-like browser', 'Partial', 'screenshots/instagram-01-home.png'),
  @('TC-04', 'Open product and Add to Cart control', 'Product and Add to Cart available', 'Pass', 'screenshots/android-02-product.png'),
  @('TC-05', 'Add The Unspeakable to cart', 'Cart contains the product', 'Pass', 'screenshots/android-04-cart.png'),
  @('TC-06', 'Quantity 1 price and SHOP10', 'Rs.549, SHOP10 -Rs.5.49, subtotal Rs.543.51', 'Pass', 'screenshots/android-04-cart.png'),
  @('TC-07', 'Increase quantity', 'Same line becomes quantity 2', 'Fail', 'screenshots/android-05-qty-plus.png'),
  @('TC-08', 'Decrease quantity', 'Cart returns to quantity 1', 'Fail', 'screenshots/android-06-qty-minus.png'),
  @('TC-09', 'Cart coupon entry', 'Coupon list and manual code field', 'Partial', 'screenshots/android-coupon-modal-clean.png'),
  @('TC-10', 'WOW200 below Rs.1500', 'Coupon is not applied', 'Pass', 'screenshots/android-wow200-below-minimum.png'),
  @('TC-11', 'WOW200 on eligible cart', 'Rs.100 off and success message', 'Pass', 'screenshots/android-wow200-total.png'),
  @('TC-12', 'Invalid checkout discount', 'Enter a valid discount code', 'Pass', 'screenshots/android-checkout-invalid-discount.png'),
  @('TC-13', 'Open checkout', 'Contact, address, payment and Pay now', 'Pass', 'screenshots/android-08-checkout.png'),
  @('TC-14', 'Invalid PIN', 'Validation error', 'Pass', 'screenshots/android-09-invalid-pin.png'),
  @('TC-15', 'Valid address PIN 452001', 'Address accepted', 'Pass', 'screenshots/android-10-valid-address-shipping.png'),
  @('TC-16', 'Shipping charge', 'Standard FREE shown', 'Pass', 'screenshots/android-10-valid-address-shipping.png'),
  @('TC-17', 'Delivery information', 'Delivery estimate or shipping policy', 'Fail', 'screenshots/android-404-shipping-policy.png'),
  @('TC-18', 'Razorpay success', 'Paid order created once', 'Blocked', ''),
  @('TC-19', 'Razorpay failure', 'Order not marked paid', 'Blocked', ''),
  @('TC-20', 'Razorpay cancel', 'No paid order', 'Blocked', ''),
  @('TC-21', 'Razorpay pending', 'Pending status preserved', 'Blocked', ''),
  @('TC-22', 'Shopify order confirmation', 'Order matches payment', 'Blocked', ''),
  @('TC-23', 'Duplicate order check', 'No duplicate paid orders', 'Blocked', ''),
  @('TC-24', 'Meta Add to Cart', 'AddToCart fires once with added value', 'Partial', ''),
  @('TC-25', 'Meta Initiate Checkout', 'InitiateCheckout fires', 'Pass', ''),
  @('TC-26', 'Meta Purchase', 'Purchase fires after paid order', 'Blocked', ''),
  @('TC-27', 'Crawl mobile pages', 'All pages return 200', 'Fail', 'crawl/policies_shipping-policy.jpg'),
  @('TC-28', 'Internal links', 'Store links open live pages', 'Fail', 'screenshots/android-404-the-unspeakable.png'),
  @('TC-29', 'Collection product count', 'Count matches listed products', 'Fail', 'crawl/collections_all-product.jpg'),
  @('TC-30', 'Mobile speed test', 'Record load, LCP, CLS, transfer', 'Fail', 'screenshots/android-01-home.png')
)
Write-Rows $cases $caseRows

# Issues
$issues = $wb.Worksheets.Add()
$issues.Name = 'Issues and Fixes'
Set-Header $issues @('Severity', 'Issue', 'Evidence', 'Suggested fix')
$issueRows = @(
  @('High', 'Cart + adds a second line instead of quantity 2', 'Android, iOS and Instagram profile. Total became Rs.1,039.', 'Update the existing cart line quantity. Do not split one product into two lines.'),
  @('High', 'Cart update error', 'There was an error while updating your cart. Please try again.', 'Fix the cart update used after quantity and coupon actions.'),
  @('High', 'Broken internal links', 'Blog links to missing products, collections and articles return 404.', 'Update or redirect every broken URL.'),
  @('High', 'Shipping policy 404 and no delivery estimate', '/policies/shipping-policy returns 404. Checkout showed no delivery date.', 'Publish the shipping policy and show delivery timing.'),
  @('Medium', 'Product JSON price Rs.1,399 vs cart price Rs.549', 'Product .js price is 139900.', 'Align catalog price with the amount charged.'),
  @('Medium', 'Quantity 3 split into two lines', 'Quantity 2 at Rs.1,098 plus quantity 1 at Rs.490. Total Rs.1,588.', 'Keep one line per variant.'),
  @('Medium', 'Cart coupon modal has no code field', 'Only WOW200 Apply is shown on cart.', 'Add a code field or direct shoppers to checkout.'),
  @('Medium', 'Checkout default State is Goa', 'Seen before address entry on Android and Instagram profile.', 'Leave State empty until the shopper chooses it.'),
  @('Medium', 'PIN error text clipped', 'Invalid PIN message is cut off on the mobile screen.', 'Scroll the error fully into view.'),
  @('Medium', 'Collection count shows 0', 'all-product listed 94 cards and showed 0.', 'Show the real product count.'),
  @('Medium', 'Floating video covers cart', 'Video popup covers coupon text and checkout area.', 'Keep overlays away from cart actions.'),
  @('Medium', 'Add to Cart below first product screen', 'Shopper must scroll past gallery and bundle offer.', 'Add a sticky Add to Cart bar.'),
  @('Medium', 'Heavy mobile video download', 'Android homepage video transfer about 4.22 MB.', 'Compress, poster and lazy-load videos.'),
  @('Low', 'AddToCart fires again from cart', 'Second AddToCart on /cart with value 549.', 'Fire AddToCart only when an item is added.'),
  @('Low', 'Header shows 8 on fresh session', 'Cart count was 0 after clear.', 'Show the real account or wishlist count.'),
  @('Low', 'Misspelled collection handles', 'eductaional-toys and ginimini-workheets', 'Rename handles and redirect old URLs.')
)
Write-Rows $issues $issueRows

# Speed
$speed = $wb.Worksheets.Add()
$speed.Name = 'Speed Test'
Set-Header $speed @('Profile', 'Page', 'Load ms', 'FCP ms', 'LCP ms', 'CLS', 'Requests', 'Transfer bytes', 'Video bytes')
$speedRows = @()
foreach ($profile in @('android', 'ios', 'instagram')) {
  $json = Get-Content (Join-Path $root "journey-$profile.json") -Raw | ConvertFrom-Json
  foreach ($row in $json.performance) {
    $video = 0
    if ($row.byType.video) { $video = $row.byType.video.transfer }
    $speedRows += ,@($profile, $row.page, $row.loadMs, $row.fcpMs, $row.lcpMs, $row.cls, $row.resourceCount, $row.transferBytes, $video)
  }
}
Write-Rows $speed $speedRows
$speed.Cells.Item(16, 1).Value2 = 'Recommendations'
$speed.Cells.Item(17, 1).Value2 = 'Compress and lazy-load videos. Preload the product image. Reduce app scripts. Keep checkout CLS low. Move floating video away from cart buttons. PageSpeed Insights API returned 429, so these are lab measurements.'

# Pages
$pagesSheet = $wb.Worksheets.Add()
$pagesSheet.Name = 'Pages Tested'
Set-Header $pagesSheet @('Status', 'URL', 'Title', 'Screenshot')
$pages = Get-Content (Join-Path $root 'crawl-pages.json') -Raw | ConvertFrom-Json
$pageRows = @()
foreach ($page in $pages) {
  $pageRows += ,@($page.status, $page.url, $page.title, $page.screenshot)
}
Write-Rows $pagesSheet $pageRows

# Links
$linksSheet = $wb.Worksheets.Add()
$linksSheet.Name = 'Broken Links'
Set-Header $linksSheet @('Status', 'URL', 'Found on')
$links = Get-Content (Join-Path $root 'crawl-links.json') -Raw | ConvertFrom-Json
$seen = @{}
$linkRows = @()
foreach ($link in $links) {
  if ($link.status -eq 200) { continue }
  $key = "$($link.status)|$($link.href)"
  if ($seen.ContainsKey($key)) { continue }
  $seen[$key] = $true
  $linkRows += ,@($link.status, $link.href, $link.from)
}
$linkRows += ,@(404, 'https://ginimini.com/policies/shipping-policy', 'Direct policy URL check')
Write-Rows $linksSheet $linkRows

# Screenshots
$shots = $wb.Worksheets.Add()
$shots.Name = 'Screenshots'
$shots.Cells.Item(1, 1).Value2 = 'Error and journey screenshots'
$shots.Cells.Item(1, 1).Font.Bold = $true
$images = @(
  @('screenshots\android-01-home.png', 'Android homepage'),
  @('screenshots\ios-01-home.png', 'iOS homepage'),
  @('screenshots\instagram-01-home.png', 'Instagram profile homepage'),
  @('screenshots\android-04-cart.png', 'Cart quantity 1 and SHOP10'),
  @('screenshots\android-05-qty-plus.png', 'Quantity plus split the line'),
  @('screenshots\android-07-coupon-unavailable.png', 'Cart update error'),
  @('screenshots\android-wow200-total.png', 'WOW200 applied'),
  @('screenshots\android-08-checkout.png', 'Checkout default state Goa'),
  @('screenshots\android-09-invalid-pin.png', 'Invalid PIN'),
  @('screenshots\android-10-valid-address-shipping.png', 'Free shipping and Razorpay'),
  @('screenshots\android-checkout-invalid-discount.png', 'Invalid discount rejected'),
  @('screenshots\android-404-shipping-policy.png', 'Shipping policy 404'),
  @('screenshots\android-qty3-before-coupon.png', 'Quantity 3 split into two lines'),
  @('crawl\collections_all-product.jpg', 'Collection count shows 0')
)
$row = 3
foreach ($image in $images) {
  $path = Join-Path $root $image[0]
  $shots.Cells.Item($row, 1).Value2 = $image[1]
  if (Test-Path $path) {
    $shape = $shots.Shapes.AddPicture($path, $false, $true, 20, (($row - 1) * 18), 220, 400)
    $row += 24
  } else {
    $shots.Cells.Item($row, 2).Value2 = "Missing $path"
    $row += 2
  }
}

$wb.SaveAs($out)
$wb.Close($true)
$excel.Quit()
[System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel) | Out-Null
Write-Output "SAVED $out"
