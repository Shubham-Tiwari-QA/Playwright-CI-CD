$ErrorActionPreference = 'Stop'

$src = 'E:\ClassMonitor-Automation\reports\ginimini-live\live-export.xlsx'
$out = 'E:\ClassMonitor-Automation\reports\ginimini-live\GiniMini_Mobile_Checkout_QA_Report_Full_Detailed_WITH_SCREENSHOTS.xlsx'
$shot = 'E:\ClassMonitor-Automation\reports\ginimini-client-screenshots'
$skeleton = 'E:\ClassMonitor-Automation\android-checkout.png'

Copy-Item $src $out -Force

function Img([string]$name) {
  if ($name -eq 'checkout-skeleton') { return $skeleton }
  return (Join-Path $shot $name)
}

$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false
$excel.DisplayAlerts = $false
$excel.ScreenUpdating = $false

$wb = $null
try {
  $wb = $excel.Workbooks.Open($out)

  function Add-Shot($ws, [int]$row, [int]$col, [string]$file, [double]$widthPx = 118) {
    if (-not (Test-Path $file)) { throw "Missing screenshot: $file" }
    $cell = $ws.Cells.Item($row, $col)
    $heightPx = [math]::Round($widthPx * 2202 / 1082, 0)
    if ($file -like '*android-checkout.png') {
      $heightPx = [math]::Round($widthPx * 1.9, 0)
    }
    $rowHeight = [math]::Min(409, [math]::Max([double]$ws.Rows.Item($row).RowHeight, $heightPx * 0.78))
    $ws.Rows.Item($row).RowHeight = $rowHeight
    $left = [double]$cell.Left + 3
    $top = [double]$cell.Top + 3
    $pic = $ws.Shapes.AddPicture($file, $false, $true, $left, $top, $widthPx, $heightPx)
    $pic.Placement = 1
    $pic.LockAspectRatio = -1
    return $pic
  }

  function Set-Note($ws, [int]$row, [int]$col, [string]$text) {
    $ws.Cells.Item($row, $col).Value2 = $text
    $ws.Cells.Item($row, $col).WrapText = $true
  }

  function Header($ws, [int]$row, [int]$col, [string]$text) {
    $ws.Cells.Item($row, $col).Value2 = $text
    $ws.Cells.Item($row, $col).Font.Bold = $true
    $ws.Cells.Item($row, $col).WrapText = $true
  }

  # ---------- Recommendations ----------
  $ws = $wb.Worksheets.Item('Recommendations')
  Header $ws 3 5 'Screenshot evidence'
  Header $ws 3 6 'What the screenshot shows'
  $ws.Columns.Item(5).ColumnWidth = 22
  $ws.Columns.Item(6).ColumnWidth = 55
  $rec = @(
    @{ r=4; img='04-checkout.png'; note='Checkout contact and delivery fields loaded. Razorpay payment and Shopify order were not submitted.' },
    @{ r=5; img='02-product-viewport.png'; note='Mobile product page used in the purchase journey. Page weight/performance finding remains from the 18 Dec measurement.' },
    @{ r=6; img='checkout-skeleton'; note='Original checkout capture showing skeleton/loading UI. Current 22 Dec recapture later showed the form loaded; original delay finding is retained.' },
    @{ r=7; img='02-product-add-to-cart.png'; note='Mobile product page with Add to Cart and Buy It Now. Real Instagram Android/iPhone in-app purchase flow is still pending.' },
    @{ r=8; img='03-cart.png'; note='Cart shows Rs.549 as both crossed-out and selling price, with SHOP10 applied and subtotal Rs.543.51.' },
    @{ r=9; img='03-cart-pricing.png'; note='SHOP10 (-Rs.5.49) auto-applied. Subtotal Rs.543.51. Stacking rules still need a controlled coupon test.' },
    @{ r=10; img='06-new-launches.png'; note='22 Dec recapture: New Launches collection loaded. Original 18 Dec report recorded HTTP 429 and remains marked for retest.' },
    @{ r=11; img='02-product-viewport.png'; note='Product page opened for ViewContent/AddToCart path. Meta event completion is still inconclusive without Events Manager.' }
  )
  foreach ($item in $rec) {
    Add-Shot $ws $item.r 5 (Img $item.img) | Out-Null
    Set-Note $ws $item.r 6 $item.note
  }
  Add-Shot $ws 10 7 (Img '07-bulk-gifting.png') 100 | Out-Null
  Header $ws 3 7 'Second evidence'
  Set-Note $ws 6 7 'Later loaded checkout form'
  Add-Shot $ws 6 7 (Img '04-checkout.png') 100 | Out-Null
  $ws.Columns.Item(7).ColumnWidth = 20

  # client-meeting rows
  Header $ws 14 5 'Screenshot evidence'
  $meet = @(
    @{ r=15; img='04-checkout.png'; note='Checkout reached; payment/order not completed.' },
    @{ r=16; img='01-homepage.png'; note='Mobile homepage capture from the tested storefront.' },
    @{ r=17; img='checkout-skeleton'; note='Checkout loading/skeleton capture from the original test.' },
    @{ r=18; img='02-product-add-to-cart.png'; note='Product purchase controls on mobile. Instagram app flow still pending.' },
    @{ r=19; img='03-cart.png'; note='Same Rs.549 strike and selling price in cart.' },
    @{ r=20; img='03-cart-pricing.png'; note='Automatic SHOP10 discount visible in cart.' },
    @{ r=21; img='07-bulk-gifting.png'; note='22 Dec Bulk Gifting page loaded. Original 429 status retained.' },
    @{ r=22; img='04-checkout.png'; note='Checkout reached. Purchase event not verified because no order was created.' }
  )
  foreach ($item in $meet) {
    Add-Shot $ws $item.r 5 (Img $item.img) | Out-Null
    Set-Note $ws $item.r 6 $item.note
  }

  # ---------- Need stage Env QA ----------
  $ws = $wb.Worksheets.Item('Need stage Env QA')
  Header $ws 3 4 'Current evidence screenshot'
  Header $ws 3 5 'Evidence limit'
  $ws.Columns.Item(4).ColumnWidth = 22
  $ws.Columns.Item(5).ColumnWidth = 58
  $pending = @(
    @{ r=4; img='04-checkout.png'; note='PIN and address fields are visible. No valid/invalid PIN was submitted. Status remains pending stage access.' },
    @{ r=5; img='03-cart-pricing.png'; note='Cart says shipping is calculated at checkout. Shipping charge and ETA were not validated.' },
    @{ r=6; img='04-checkout.png'; note='Checkout form opened only. Razorpay success/failure/cancel/pending were not tested.' },
    @{ r=7; img='04-checkout.png'; note='No Shopify order was created. Admin order status was not checked.' },
    @{ r=8; img='04-checkout.png'; note='Duplicate-order prevention was not tested. No payment retry was performed.' },
    @{ r=9; img='02-product-viewport.png'; note='Product/cart/checkout pages were opened. Meta event completion is still unconfirmed.' },
    @{ r=10; img='03-cart-pricing.png'; note='Facebook/Instagram icons are visible in the footer. Real app handoff was not tested.' }
  )
  foreach ($item in $pending) {
    Add-Shot $ws $item.r 4 (Img $item.img) | Out-Null
    Set-Note $ws $item.r 5 $item.note
  }

  # ---------- Issues & Risks ----------
  $ws = $wb.Worksheets.Item('Issues & Risks')
  Header $ws 3 6 'Screenshot evidence'
  Header $ws 3 7 'Evidence note'
  $ws.Columns.Item(6).ColumnWidth = 22
  $ws.Columns.Item(7).ColumnWidth = 55
  $issues = @(
    @{ r=4; img='02-product-viewport.png'; note='Product page capture. Instagram 14.42s / 349 request measurement is from the original performance run.' },
    @{ r=5; img='checkout-skeleton'; note='Original checkout skeleton/loading capture supporting the checkout UX issue.' },
    @{ r=6; img='03-cart.png'; note='Cart shows Rs.549 crossed out and Rs.549 selling price.' },
    @{ r=7; img='03-cart-pricing.png'; note='SHOP10 automatically applied: -Rs.5.49, subtotal Rs.543.51.' },
    @{ r=8; img='06-new-launches.png'; note='22 Dec recapture loaded. Original issue remains: HTTP 429 was recorded on 18 Dec and still needs retest confirmation.' },
    @{ r=9; img='02-product-add-to-cart.png'; note='Live mobile product page shows Add to Cart enabled, not a sold-out purchase block.' }
  )
  foreach ($item in $issues) {
    Add-Shot $ws $item.r 6 (Img $item.img) | Out-Null
    Set-Note $ws $item.r 7 $item.note
  }
  Add-Shot $ws 8 8 (Img '07-bulk-gifting.png') 100 | Out-Null
  Header $ws 3 8 'Bulk Gifting evidence'
  $ws.Columns.Item(8).ColumnWidth = 20
  Header $ws 12 6 'Screenshot evidence'
  $issueExplain = @(
    @{ r=13; img='01-homepage.png'; note='Mobile storefront capture. Slow Instagram measurement retained from original test.' },
    @{ r=14; img='checkout-skeleton'; note='Checkout loading screen capture.' },
    @{ r=15; img='03-cart.png'; note='Equal strike and selling price.' },
    @{ r=16; img='03-cart-pricing.png'; note='Automatic SHOP10 line.' },
    @{ r=17; img='06-new-launches.png'; note='Current New Launches page. Original 429 remains recorded.' },
    @{ r=18; img='02-product-add-to-cart.png'; note='Add to Cart available on the tested product.' }
  )
  foreach ($item in $issueExplain) {
    Add-Shot $ws $item.r 6 (Img $item.img) | Out-Null
    Set-Note $ws $item.r 7 $item.note
  }

  # ---------- Performance ----------
  $ws = $wb.Worksheets.Item('Performance')
  Header $ws 3 6 'Related screenshot'
  Header $ws 3 7 'Evidence note'
  $ws.Columns.Item(6).ColumnWidth = 22
  $ws.Columns.Item(7).ColumnWidth = 58
  Add-Shot $ws 4 6 (Img '02-product-viewport.png') | Out-Null
  Set-Note $ws 4 7 'Android mobile product-page capture. Timing figures are from the original 18 Dec measurement.'
  Set-Note $ws 5 6 'No separate iPhone screenshot file is attached. iPhone 2.70s / 335 requests remains the original recorded result.'
  Set-Note $ws 6 6 'No separate Instagram in-app screenshot file is attached. Instagram 14.42s / 349 requests remains the original recorded result.'
  Add-Shot $ws 7 6 (Img '01-homepage.png') | Out-Null
  Set-Note $ws 7 7 'Mobile homepage capture from 22 Dec storefront review.'
  Header $ws 10 6 'Related screenshot'
  Add-Shot $ws 11 6 (Img '02-product-viewport.png') | Out-Null
  Set-Note $ws 11 7 'Android product page capture.'
  Set-Note $ws 12 6 'iPhone screenshot not available in the current evidence folder.'
  Set-Note $ws 13 6 'Instagram in-app screenshot not available in the current evidence folder.'

  # ---------- Tested Links ----------
  $ws = $wb.Worksheets.Item('Tested Links')
  Header $ws 3 7 'Client screenshot'
  Header $ws 3 8 '22 Dec evidence note'
  $ws.Columns.Item(7).ColumnWidth = 22
  $ws.Columns.Item(8).ColumnWidth = 52
  $links = @(
    @{ r=4; img='01-homepage.png'; note='Homepage mobile capture, HTTP 200 on 22 Dec.' },
    @{ r=5; img='02-product-viewport.png'; note='Product page mobile capture. Add to Cart tested separately.' },
    @{ r=6; img='03-cart.png'; note='Cart with The Unspeakable, quantity 1, Rs.549 strike/sale, SHOP10, subtotal Rs.543.51.' },
    @{ r=7; img='04-checkout.png'; note='Shopify checkout opened. Contact/delivery fields visible. No payment or order submitted.' },
    @{ r=8; img='05-all-products.png'; note='All Products collection loaded. Product-count label displayed 000 during this capture.' },
    @{ r=9; img='06-new-launches.png'; note='22 Dec recapture loaded with products. Original status kept as Retest required - HTTP 429.' },
    @{ r=10; img='07-bulk-gifting.png'; note='22 Dec recapture loaded with products. Original status kept as Retest required - HTTP 429.' },
    @{ r=11; img='08-about.png'; note='About Us page mobile capture.' },
    @{ r=12; img='09-return-gifts.png'; note='Return Gifts page and enquiry form visible. Form was not submitted.' },
    @{ r=13; img='10-terms.png'; note='Terms of Service page mobile capture.' }
  )
  foreach ($item in $links) {
    Add-Shot $ws $item.r 7 (Img $item.img) | Out-Null
    Set-Note $ws $item.r 8 $item.note
    $ws.Cells.Item($item.r, 5).Value2 = 'Embedded in column G'
  }
  Header $ws 3 9 'Add to Cart / checkout extra'
  Add-Shot $ws 5 9 (Img '02b-after-add-to-cart.png') 100 | Out-Null
  Add-Shot $ws 7 9 (Img 'checkout-skeleton') 100 | Out-Null
  $ws.Columns.Item(9).ColumnWidth = 20
  Set-Note $ws 5 8 'Product page loaded. Cart badge updated to 1 after Add to Cart. Extra capture in column I.'
  Set-Note $ws 7 8 'Loaded checkout form in column G. Original skeleton/loading capture in column I. Payment was not submitted.'

  # ---------- SEO Audit ----------
  $ws = $wb.Worksheets.Item('SEO Audit')
  Header $ws 3 8 'Screenshot evidence'
  Header $ws 3 9 'Evidence note'
  $ws.Columns.Item(8).ColumnWidth = 22
  $ws.Columns.Item(9).ColumnWidth = 50
  $seo = @(
    @{ r=4; img='01-homepage.png'; note='Homepage mobile capture. Google result listing itself was not screenshotted in this pass.' },
    @{ r=5; img='01-homepage.png'; note='Homepage title recorded as Best Home Learning Kit for Kids | GiniMini.' },
    @{ r=6; img='02-product-viewport.png'; note='Tested product page title and gallery.' },
    @{ r=7; img='02-product-add-to-cart.png'; note='Product description / What is inside section visible.' },
    @{ r=8; img='05-all-products.png'; note='All Products collection capture. Count label showed 000.' },
    @{ r=10; img='01-homepage.png'; note='Homepage navigation and category discovery visible.' },
    @{ r=11; img='02-product-add-to-cart.png'; note='Live product page allowed Add to Cart.' },
    @{ r=12; img='03-cart.png'; note='Cart price display with equal strike and selling price.' },
    @{ r=13; img='02-product-viewport.png'; note='Mobile product page capture. Speed figures remain from original measurement.' },
    @{ r=14; img='03-cart.png'; note='Mobile cart journey capture.' },
    @{ r=18; img='02-product-viewport.png'; note='Product imagery is visible. Alt text was not fully crawled.' },
    @{ r=19; img='08-about.png'; note='About page shows ClassMonitor connection and brand trust content.' },
    @{ r=20; img='04-checkout.png'; note='Checkout reached, but Meta/GA4/Search Console confirmation is still pending.' }
  )
  foreach ($item in $seo) {
    Add-Shot $ws $item.r 8 (Img $item.img) | Out-Null
    Set-Note $ws $item.r 9 $item.note
  }
  Set-Note $ws 9 8 'Blog article page was not recaptured in this screenshot set.'
  Set-Note $ws 15 8 'robots.txt / sitemap screenshot was not captured.'
  Set-Note $ws 16 8 'Canonical tag screenshot was not captured.'
  Set-Note $ws 17 8 'Rich Results Test screenshot was not captured.'

  # ---------- SEO Action Plan ----------
  $ws = $wb.Worksheets.Item('SEO Action Plan')
  Header $ws 3 8 'Supporting screenshot'
  Header $ws 3 9 'Evidence note'
  $ws.Columns.Item(8).ColumnWidth = 22
  $ws.Columns.Item(9).ColumnWidth = 50
  $plan = @(
    @{ r=4; img='02-product-viewport.png'; note='Mobile product page. Speed action is based on original performance measurements.' },
    @{ r=5; img='02-product-add-to-cart.png'; note='Add to Cart available on tested product.' },
    @{ r=6; img='03-cart.png'; note='Cart strike/sale price evidence.' },
    @{ r=10; img='05-all-products.png'; note='Collection page capture for content review.' },
    @{ r=12; img='02-product-viewport.png'; note='Product images visible. Alt-text audit still recommended.' }
  )
  foreach ($item in $plan) {
    Add-Shot $ws $item.r 8 (Img $item.img) | Out-Null
    Set-Note $ws $item.r 9 $item.note
  }
  Set-Note $ws 7 8 'Search Console was not opened; no screenshot attached.'
  Set-Note $ws 8 8 'Rich Results Test was not run; no screenshot attached.'
  Set-Note $ws 9 8 'Sitemap/canonical check was not screenshotted.'
  Set-Note $ws 11 8 'Blog-to-product linking was not recaptured.'
  Set-Note $ws 13 8 'Keyword plan is a recommendation, not a tested page capture.'
  Set-Note $ws 14 8 'New parent-content publishing was not part of this test.'
  Set-Note $ws 15 8 'Monthly SEO tracking was not executed in this test.'

  # ---------- All Tested Links ----------
  $ws = $wb.Worksheets.Item('All Tested Links')
  Header $ws 3 9 'Client screenshot'
  Header $ws 3 10 'Evidence note'
  $ws.Columns.Item(9).ColumnWidth = 22
  $ws.Columns.Item(10).ColumnWidth = 50
  $all = @(
    @{ r=4; img='01-homepage.png'; note='Homepage loaded on mobile.' },
    @{ r=5; img='02-product-viewport.png'; note='Product page loaded. Add to Cart and Buy It Now were available.' },
    @{ r=6; img='03-cart.png'; note='Cart showed product, quantity, SHOP10 and checkout button.' },
    @{ r=7; img='04-checkout.png'; note='Checkout opened. No payment or order submitted.' },
    @{ r=8; img='05-all-products.png'; note='All Products collection opened.' },
    @{ r=9; img='06-new-launches.png'; note='Later capture loaded. Original 429 status retained.' },
    @{ r=10; img='07-bulk-gifting.png'; note='Later capture loaded. Original 429 status retained.' },
    @{ r=11; img='08-about.png'; note='About page loaded.' },
    @{ r=12; img='09-return-gifts.png'; note='Return Gifts page loaded. Form not submitted.' },
    @{ r=13; img='10-terms.png'; note='Terms page loaded.' }
  )
  foreach ($item in $all) {
    Add-Shot $ws $item.r 9 (Img $item.img) | Out-Null
    Set-Note $ws $item.r 10 $item.note
    $ws.Cells.Item($item.r, 7).Value2 = 'Embedded in column I'
  }

  # ---------- Full Detailed Report ----------
  $ws = $wb.Worksheets.Item('Full Detailed Report')
  Header $ws 3 4 'Screenshot evidence'
  $ws.Columns.Item(4).ColumnWidth = 22
  $ws.Columns.Item(5).ColumnWidth = 42
  $detail = @(
    @{ r=19; img='02-product-viewport.png'; note='Product browsing evidence' },
    @{ r=20; img='02-product-add-to-cart.png'; note='Add to Cart controls' },
    @{ r=21; img='02b-after-add-to-cart.png'; note='Cart count updated to 1' },
    @{ r=22; img='03-cart.png'; note='Cart pricing evidence' },
    @{ r=23; img='03-cart.png'; note='Quantity controls visible' },
    @{ r=24; img='03-cart-pricing.png'; note='SHOP10 auto-applied' },
    @{ r=25; img='04-checkout.png'; note='Checkout handoff' },
    @{ r=26; img='04-checkout.png'; note='Address/PIN fields visible; nothing submitted' },
    @{ r=34; img='02-product-viewport.png'; note='Product page tested' },
    @{ r=41; img='02b-after-add-to-cart.png'; note='After Add to Cart' },
    @{ r=48; img='03-cart.png'; note='Cart page' },
    @{ r=66; img='03-cart.png'; note='Equal strike and selling price' },
    @{ r=74; img='03-cart-pricing.png'; note='Automatic SHOP10' },
    @{ r=88; img='03-cart.png'; note='Quantity controls' },
    @{ r=102; img='04-checkout.png'; note='Loaded checkout form' },
    @{ r=122; img='checkout-skeleton'; note='Original checkout skeleton' },
    @{ r=134; img='04-checkout.png'; note='PIN/address fields present; not submitted' },
    @{ r=159; img='04-checkout.png'; note='Payment not tested on production' },
    @{ r=190; img='04-checkout.png'; note='No order created' },
    @{ r=204; img='02-product-viewport.png'; note='Pages opened; Meta confirmation pending' },
    @{ r=223; img='02-product-viewport.png'; note='Product page related to performance test' },
    @{ r=283; img='01-homepage.png'; note='Homepage' },
    @{ r=284; img='03-cart.png'; note='Android cart' },
    @{ r=285; img='checkout-skeleton'; note='Checkout loading state' },
    @{ r=286; img='02-product-add-to-cart.png'; note='Product page / Add to Cart' }
  )
  foreach ($item in $detail) {
    Add-Shot $ws $item.r 4 (Img $item.img) | Out-Null
    Set-Note $ws $item.r 5 $item.note
  }

  # ---------- Copy of Full Detailed Report ----------
  $ws = $wb.Worksheets.Item('Copy of Full Detailed Report')
  Header $ws 18 6 'Screenshot evidence'
  $ws.Columns.Item(6).ColumnWidth = 22
  $ws.Columns.Item(7).ColumnWidth = 40
  $copy = @(
    @{ r=19; img='01-homepage.png'; note='Homepage mobile view' },
    @{ r=20; img='02-product-viewport.png'; note='Product page' },
    @{ r=21; img='02-product-add-to-cart.png'; note='Add to Cart' },
    @{ r=22; img='02b-after-add-to-cart.png'; note='Cart count 0 to 1' },
    @{ r=23; img='03-cart.png'; note='Cart page' },
    @{ r=24; img='03-cart.png'; note='Product image, name and price' },
    @{ r=25; img='03-cart.png'; note='Quantity buttons' },
    @{ r=26; img='03-cart-pricing.png'; note='Price calculation' },
    @{ r=27; img='03-cart-pricing.png'; note='SHOP10 display' },
    @{ r=28; img='03-cart-pricing.png'; note='Checkout button' },
    @{ r=29; img='04-checkout.png'; note='Shopify checkout' },
    @{ r=30; img='04-checkout.png'; note='Contact field' },
    @{ r=31; img='04-checkout.png'; note='Delivery fields' },
    @{ r=32; img='checkout-skeleton'; note='Shipping section / original loading capture' },
    @{ r=33; img='04-checkout.png'; note='Android product to checkout journey' },
    @{ r=34; img='02-product-add-to-cart.png'; note='Product purchase controls. Separate iPhone screenshot file is not attached.' },
    @{ r=35; img='05-all-products.png'; note='All Products' },
    @{ r=36; img='08-about.png'; note='About Us' },
    @{ r=37; img='09-return-gifts.png'; note='Return Gifts; form not submitted' },
    @{ r=38; img='10-terms.png'; note='Terms of Service' },
    @{ r=44; img='03-cart.png'; note='Product price Rs.549' },
    @{ r=45; img='03-cart-pricing.png'; note='SHOP10' },
    @{ r=46; img='03-cart-pricing.png'; note='Discount Rs.5.49' },
    @{ r=47; img='03-cart.png'; note='Final total Rs.543.51' },
    @{ r=57; img='02-product-viewport.png'; note='Android mobile capture' },
    @{ r=66; img='checkout-skeleton'; note='Checkout loading screen' },
    @{ r=75; img='03-cart.png'; note='Confusing cart price' },
    @{ r=87; img='03-cart-pricing.png'; note='Automatic SHOP10' },
    @{ r=104; img='06-new-launches.png'; note='New Launches later capture; original 429 retained' },
    @{ r=105; img='07-bulk-gifting.png'; note='Bulk Gifting later capture; original 429 retained' },
    @{ r=112; img='02-product-add-to-cart.png'; note='Add to Cart available' },
    @{ r=126; img='04-checkout.png'; note='PIN field visible; validation pending' },
    @{ r=127; img='03-cart-pricing.png'; note='Shipping calculated at checkout; charge pending' },
    @{ r=128; img='04-checkout.png'; note='Delivery date pending address/PIN' },
    @{ r=129; img='04-checkout.png'; note='Razorpay success not tested' },
    @{ r=130; img='04-checkout.png'; note='Razorpay failure not tested' },
    @{ r=131; img='04-checkout.png'; note='Razorpay cancel not tested' },
    @{ r=132; img='04-checkout.png'; note='Razorpay pending not tested' },
    @{ r=133; img='04-checkout.png'; note='No Shopify order created' },
    @{ r=134; img='04-checkout.png'; note='Duplicate order not tested' },
    @{ r=135; img='02-product-viewport.png'; note='Meta Pixel confirmation pending' },
    @{ r=136; img='03-cart-pricing.png'; note='Social icons visible; app handoff pending' }
  )
  foreach ($item in $copy) {
    Add-Shot $ws $item.r 6 (Img $item.img) | Out-Null
    Set-Note $ws $item.r 7 $item.note
  }
  Set-Note $ws 58 6 'iPhone timing retained from original test; separate iPhone screenshot file is not attached.'
  Set-Note $ws 59 6 'Instagram timing retained from original test; separate Instagram screenshot file is not attached.'

  # ---------- Executive Summary ----------
  $ws = $wb.Worksheets.Item('Executive Summary')
  Header $ws 9 4 'Screenshot evidence'
  Header $ws 9 5 'Evidence note'
  $ws.Columns.Item(4).ColumnWidth = 22
  $ws.Columns.Item(5).ColumnWidth = 52
  $exec = @(
    @{ r=10; img='02-product-viewport.png'; note='Mobile product page capture.' },
    @{ r=11; img='02b-after-add-to-cart.png'; note='Cart badge updated to 1 after Add to Cart.' },
    @{ r=12; img='03-cart.png'; note='Cart price and SHOP10 evidence.' },
    @{ r=13; img='03-cart.png'; note='Quantity controls visible on Android cart.' },
    @{ r=14; img='04-checkout.png'; note='Checkout opened successfully.' },
    @{ r=15; img='04-checkout.png'; note='Address/PIN fields visible; no address submitted.' },
    @{ r=16; img='03-cart-pricing.png'; note='Shipping still calculated at checkout. Charge/ETA pending.' },
    @{ r=17; img='04-checkout.png'; note='Payment step not reached. Razorpay pending.' },
    @{ r=18; img='04-checkout.png'; note='No order created. Duplicate-order check pending.' },
    @{ r=19; img='02-product-viewport.png'; note='Pages opened. Meta event confirmation pending.' },
    @{ r=20; img='01-homepage.png'; note='Mobile storefront capture. Performance needs improvement.' }
  )
  foreach ($item in $exec) {
    Add-Shot $ws $item.r 4 (Img $item.img) | Out-Null
    Set-Note $ws $item.r 5 $item.note
  }

  # ---------- Screenshot Gallery ----------
  $gallery = $null
  foreach ($s in $wb.Worksheets) {
    if ($s.Name -eq 'Screenshot Gallery') { $gallery = $s }
  }
  if (-not $gallery) {
    $gallery = $wb.Worksheets.Add([Type]::Missing, $wb.Worksheets.Item($wb.Worksheets.Count))
    $gallery.Name = 'Screenshot Gallery'
  }
  $gallery.Cells.Item(1,1).Value2 = 'GiniMini Mobile Test - Client Screenshot Gallery'
  $gallery.Cells.Item(1,1).Font.Bold = $true
  $gallery.Cells.Item(2,1).Value2 = 'Captured 22 Dec 2026 on a Pixel 7 mobile viewport. Payment was not submitted and the Return Gifts form was not submitted. Original 18 Dec findings, including HTTP 429 on two collections, are retained on the other sheets.'
  $gallery.Cells.Item(2,1).WrapText = $true
  Header $gallery 4 1 'No.'
  Header $gallery 4 2 'Page / evidence'
  Header $gallery 4 3 'What was tested'
  Header $gallery 4 4 'Screenshot'
  $gallery.Columns.Item(1).ColumnWidth = 8
  $gallery.Columns.Item(2).ColumnWidth = 28
  $gallery.Columns.Item(3).ColumnWidth = 55
  $gallery.Columns.Item(4).ColumnWidth = 24
  $gal = @(
    @{ n=1; name='Homepage'; note='Opened ginimini.com on mobile.'; img='01-homepage.png' },
    @{ n=2; name='Product page'; note='Opened The Unspeakable product page.'; img='02-product-viewport.png' },
    @{ n=3; name='Add to Cart'; note='Add to Cart and Buy It Now visible.'; img='02-product-add-to-cart.png' },
    @{ n=4; name='After Add to Cart'; note='Cart badge updated to 1.'; img='02b-after-add-to-cart.png' },
    @{ n=5; name='Cart'; note='Product, Rs.549 strike/sale, quantity controls.'; img='03-cart.png' },
    @{ n=6; name='Cart pricing'; note='SHOP10 -Rs.5.49, subtotal Rs.543.51.'; img='03-cart-pricing.png' },
    @{ n=7; name='Checkout loaded'; note='Contact and delivery fields. No payment submitted.'; img='04-checkout.png' },
    @{ n=8; name='Checkout loading'; note='Original skeleton/loading capture.'; img='checkout-skeleton' },
    @{ n=9; name='All Products'; note='Collection page capture.'; img='05-all-products.png' },
    @{ n=10; name='New Launches'; note='22 Dec recapture loaded. Original 429 retained.'; img='06-new-launches.png' },
    @{ n=11; name='Bulk Gifting'; note='22 Dec recapture loaded. Original 429 retained.'; img='07-bulk-gifting.png' },
    @{ n=12; name='About Us'; note='About page capture.'; img='08-about.png' },
    @{ n=13; name='Return Gifts'; note='Page opened. Form not submitted.'; img='09-return-gifts.png' },
    @{ n=14; name='Terms of Service'; note='Policy page capture.'; img='10-terms.png' }
  )
  $row = 5
  foreach ($item in $gal) {
    $gallery.Cells.Item($row,1).Value2 = $item.n
    $gallery.Cells.Item($row,2).Value2 = $item.name
    Set-Note $gallery $row 3 $item.note
    Add-Shot $gallery $row 4 (Img $item.img) | Out-Null
    $row++
  }

  $wb.Save()
  Write-Host "Saved $out"
}
finally {
  if ($wb) { $wb.Close($true) }
  $excel.Quit()
  if ($wb) { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($wb) | Out-Null }
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel) | Out-Null
  [GC]::Collect()
  [GC]::WaitForPendingFinalizers()
}
