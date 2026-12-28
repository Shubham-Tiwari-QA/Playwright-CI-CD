const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'reports', 'ginimini-full-qa');
const OUT = path.join(ROOT, 'GiniMini_Mobile_QA_Report_22-Dec-2026.html');

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function mb(bytes) {
  return (Number(bytes || 0) / 1048576).toFixed(2) + ' MB';
}

function statusClass(status) {
  return String(status || '').toLowerCase().replace(/[^a-z]/g, '');
}

const pages = JSON.parse(fs.readFileSync(path.join(ROOT, 'crawl-pages.json'), 'utf8'));
const links = JSON.parse(fs.readFileSync(path.join(ROOT, 'crawl-links.json'), 'utf8'));
const journeys = ['android', 'ios', 'instagram'].map((profile) =>
  JSON.parse(fs.readFileSync(path.join(ROOT, `journey-${profile}.json`), 'utf8'))
);
const speed2 = JSON.parse(fs.readFileSync(path.join(ROOT, 'followup-speed.json'), 'utf8'));
const coupon = JSON.parse(fs.readFileSync(path.join(ROOT, 'followup-coupon.json'), 'utf8'));

const uniqueBroken = [];
const seen = new Set();
for (const link of links) {
  if (link.status === 200) continue;
  const key = `${link.status}|${link.href}`;
  if (seen.has(key)) continue;
  seen.add(key);
  uniqueBroken.push(link);
}
uniqueBroken.push({
  status: 404,
  href: 'https://ginimini.com/policies/shipping-policy',
  from: 'Direct policy URL check',
  internal: true,
});

const cases = [
  ['TC-01', 'Open homepage on Android mobile', 'Android Chrome, Pixel 7 viewport', 'Homepage loads with HTTP 200 and sale content visible', 'Pass', 'android-01-home.png'],
  ['TC-02', 'Open homepage on iOS mobile', 'iPhone 14 viewport', 'Homepage loads with HTTP 200', 'Pass', 'ios-01-home.png'],
  ['TC-03', 'Open homepage with Instagram in-app profile', 'Pixel 7 viewport plus Instagram Android user agent', 'Storefront loads inside an Instagram-like browser profile', 'Partial', 'instagram-01-home.png'],
  ['TC-04', 'Open product and show Add to Cart', 'The Unspeakable product page', 'Product, price and Add to Cart are available', 'Pass', 'android-02-product.png'],
  ['TC-05', 'Add product to cart', 'Tap visible Add to Cart', 'Item is added and cart shows The Unspeakable', 'Pass', 'android-04-cart.png'],
  ['TC-06', 'Cart price and automatic SHOP10', 'Cart with quantity 1', 'Selling price Rs.549, SHOP10 -Rs.5.49, subtotal Rs.543.51', 'Pass', 'android-04-cart.png'],
  ['TC-07', 'Increase cart quantity', 'Tap + on the cart line', 'Quantity becomes 2 on the same line', 'Fail', 'android-05-qty-plus.png'],
  ['TC-08', 'Decrease cart quantity', 'Tap - after the failed increase', 'Cart returns to quantity 1', 'Fail', 'android-06-qty-minus.png'],
  ['TC-09', 'Cart coupon list and manual code entry', 'Open There are 1 coupons here', 'Shopper can see coupons and enter a code', 'Partial', 'android-coupon-modal-clean.png'],
  ['TC-10', 'WOW200 below Rs.1500', 'Apply WOW200 on Rs.543.51 cart', 'Coupon is not applied below the minimum', 'Pass', 'android-wow200-below-minimum.png'],
  ['TC-11', 'WOW200 on eligible cart', 'Apply WOW200 when cart is above Rs.1500', 'Rs.100 discount applies and success message is shown', 'Pass', 'android-wow200-total.png'],
  ['TC-12', 'Invalid discount code at checkout', 'Enter INVALIDCODE and Apply', 'Checkout shows Enter a valid discount code and total stays unchanged', 'Pass', 'android-checkout-invalid-discount.png'],
  ['TC-13', 'Open Shopify checkout', 'Tap Checkout', 'Contact, delivery, payment and Pay now are shown', 'Pass', 'android-08-checkout.png'],
  ['TC-14', 'Invalid PIN code', 'Enter PIN 12', 'Checkout shows a PIN validation error', 'Pass', 'android-09-invalid-pin.png'],
  ['TC-15', 'Valid address and PIN', 'Indore, Madhya Pradesh, PIN 452001', 'Address is accepted', 'Pass', 'android-10-valid-address-shipping.png'],
  ['TC-16', 'Shipping charges', 'Valid Indore PIN', 'Standard shipping is shown as FREE', 'Pass', 'android-10-valid-address-shipping.png'],
  ['TC-17', 'Delivery information', 'Checkout after valid address', 'Delivery estimate or shipping policy is available', 'Fail', 'android-10-valid-address-shipping.png'],
  ['TC-18', 'Razorpay successful payment', 'Complete a test payment', 'Payment succeeds and order is created once', 'Blocked', ''],
  ['TC-19', 'Razorpay failed payment', 'Use a failing test payment', 'Order is not marked paid', 'Blocked', ''],
  ['TC-20', 'Razorpay cancelled payment', 'Cancel Razorpay checkout', 'Shopper returns without a paid order', 'Blocked', ''],
  ['TC-21', 'Razorpay pending payment', 'Leave payment pending', 'Shopify status stays pending until confirmation', 'Blocked', ''],
  ['TC-22', 'Shopify order confirmation', 'Shopify admin or thank-you page', 'Order, amount and payment status match', 'Blocked', ''],
  ['TC-23', 'Duplicate order and payment status', 'Retry payment after cancel or pending', 'No duplicate paid orders', 'Blocked', ''],
  ['TC-24', 'Meta Pixel Add to Cart', 'Network requests to facebook.com/tr', 'AddToCart fires once with the added value', 'Partial', ''],
  ['TC-25', 'Meta Pixel Initiate Checkout', 'Open checkout', 'InitiateCheckout fires with cart value', 'Pass', ''],
  ['TC-26', 'Meta Pixel Purchase', 'Successful order', 'Purchase fires once with order value', 'Blocked', ''],
  ['TC-27', 'Mobile crawl of sitemap and key pages', '212 URLs on Pixel 7', 'Each page returns 200 and renders', 'Fail', 'crawl/policies_shipping-policy.jpg'],
  ['TC-28', 'Internal links from crawled pages', '341 discovered links', 'Internal store links open a live page', 'Fail', 'android-404-the-unspeakable.png'],
  ['TC-29', 'Mobile collection listing', 'collections/all-product', 'Product count and listing match', 'Fail', 'crawl/collections_all-product.jpg'],
  ['TC-30', 'Mobile speed test', 'Homepage, product, cart, checkout, collection, blog, contact', 'Record load, LCP, CLS, requests and transfer size', 'Fail', 'android-01-home.png'],
];

const issues = [
  ['High', 'Cart + adds a second line instead of quantity 2', 'On Android, iOS and the Instagram profile, tapping + kept the first line at quantity 1 and added a second The Unspeakable line at Rs.490. Subtotal became Rs.1,039. Tapping - on the first line did not restore quantity 1.', 'Make the quantity control call cart/change for the existing line. Keep bundle pricing on quantity, and do not split one product into two cart lines.', 'android-05-qty-plus.png'],
  ['High', 'Cart update error after quantity change', 'Android cart showed: There was an error while updating your cart. Please try again.', 'Fix the cart update request used by the quantity and coupon apps, then retest + and -.', 'android-07-coupon-unavailable.png'],
  ['High', '22 internal links return 404', 'Blog posts link to missing products, collections and articles, including /products/the-unspeakable and /products/jungle-jumble. Two blog links also point at shopifypreview.com and return 404.', 'Update or redirect every broken blog and menu URL to the live product or collection handle.', 'android-404-the-unspeakable.png'],
  ['High', 'Shipping policy URL returns 404', 'https://ginimini.com/policies/shipping-policy opens the 404 page. Checkout showed Standard FREE shipping, and no delivery estimate was shown. Footer links include privacy, refund and terms, and do not include a shipping policy.', 'Publish the Shopify shipping policy and show delivery timing on cart or checkout.', 'android-404-shipping-policy.png'],
  ['Medium', 'Product JSON price does not match the selling price', 'https://ginimini.com/products/the-unspeakable-a-taboo-charade-game.js returns price 139900, which is Rs.1,399. The mobile product page and cart charge Rs.549.', 'Align the Shopify catalog price, compare-at price and storefront discount so feeds, pixels and apps read the same amount the customer pays.', 'android-02-product.png'],
  ['Medium', 'Quantity 3 is split into two lines', 'Adding quantity 3 created one line of quantity 2 at Rs.1,098 and a second line of quantity 1 at Rs.490. Cart total before WOW200 was Rs.1,588.', 'Apply the extra-discount offer without creating a separate line for the same variant.', 'android-qty3-before-coupon.png'],
  ['Medium', 'Cart coupon box has no manual code field', 'The cart coupon modal shows only WOW200 and an Apply button. A shopper cannot type another code on the cart page. Checkout does accept a discount code.', 'Add a code field on the cart, or clearly tell the shopper to enter the code at checkout.', 'android-coupon-modal-clean.png'],
  ['Medium', 'Checkout opens with State set to Goa', 'Android and Instagram checkout showed State = Goa before the address was entered.', 'Leave State empty, or set it from the shopper PIN or location only after confirmation.', 'android-08-checkout.png'],
  ['Medium', 'PIN error text is cut off on mobile', 'PIN 12 turns the field red. The message starts with Enter a valid ZIP / postal code for India and is clipped at the bottom of the screen.', 'Scroll the invalid field into view and keep the full error visible above the keyboard area.', 'android-09-invalid-pin.png'],
  ['Medium', 'Collection page shows product count 0', 'collections/all-product rendered 94 product cards, and the mobile text beside Filter and sort showed 0.', 'Bind the collection count to the number of products actually listed.', 'crawl/collections_all-product.jpg'],
  ['Medium', 'Floating video covers cart content', 'A video popup covers the lower cart, coupon message and checkout area on mobile.', 'Keep the video clear of cart totals, coupon text and the Checkout button.', 'android-wow200-below-minimum.png'],
  ['Medium', 'Add to Cart is below the first mobile screen', 'On the product page, price is visible first. Add to Cart appears after the gallery, bundle offer and countdown.', 'Keep a sticky Add to Cart bar on mobile product pages.', 'android-02-product.png'],
  ['Medium', 'Homepage and product pages download large videos', 'Android homepage transferred about 7.25 MB, of which about 4.22 MB was video. A second product run recorded LCP 7.0 seconds.', 'Compress videos, use poster images, lazy-load offscreen video, and preload the main product image.', 'android-01-home.png'],
  ['Low', 'Meta AddToCart fires again from the cart page', 'AddToCart was seen on the product page and again on /cart after the quantity change, with value 549.', 'Send AddToCart only when a product is added, and send the quantity and value that were actually added.', ''],
  ['Low', 'Account icon shows 8 on a fresh mobile session', 'After the cart was cleared, the cart count was 0, and the header still showed 8 beside the account icon.', 'Show the account or wishlist count only when that count is real.', 'android-header-after-clear.png'],
  ['Low', 'Misspelled collection handles are live', 'collections/eductaional-toys and collections/ginimini-workheets return 200. The spelling is wrong even though the pages open.', 'Rename the handles and redirect the old URLs.', 'crawl/collections_eductaional-toys.jpg'],
];

function linkifyText(text) {
  return esc(text).replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}" target="_blank" rel="noopener">${url}</a>`);
}

function linkUrl(url) {
  const value = String(url || '');
  if (!/^https?:\/\//i.test(value)) return esc(value);
  return `<a href="${esc(value)}" target="_blank" rel="noopener">${esc(value)}</a>`;
}

function shot(file, caption, pageUrl) {
  if (!file) return '';
  const src = file.includes('/') ? file : `screenshots/${file}`;
  const pageLink = pageUrl ? `<a href="${esc(pageUrl)}" target="_blank" rel="noopener">Open page</a>` : '';
  return `<figure><a href="${esc(src)}" target="_blank" rel="noopener"><img src="${esc(src)}" alt="${esc(caption)}"></a><figcaption>${esc(caption)}<br><a href="${esc(src)}" target="_blank" rel="noopener">Open screenshot</a>${pageLink ? ' · ' + pageLink : ''}</figcaption></figure>`;
}

const journeyRows = journeys.flatMap((journey) =>
  journey.steps.map((step) => {
    let status = step.status;
    let detail = step.detail;
    if (step.id === 'pin-invalid') {
      status = 'Pass';
      detail = 'PIN 12 turned the field red. Android and Instagram screenshots show the start of: Enter a valid ZIP / postal code for India. The full message sits below the mobile fold.';
    }
    if (step.id === 'coupon-invalid') {
      status = 'Partial';
      detail = 'Cart coupon modal has no manual code field. Checkout later rejected INVALIDCODE with: Enter a valid discount code.';
    }
    if (step.id === 'shipping') {
      status = 'Partial';
      detail = `${step.detail} No delivery estimate was shown. Shipping policy URL returns 404.`;
    }
    if (step.id === 'meta-addtocart') {
      status = 'Partial';
      detail = 'AddToCart fired on the product page and again on /cart after the quantity change, with value 549.';
    }
    if (journey.profile === 'instagram' && step.id === 'home') {
      status = 'Partial';
      detail = `${step.detail}. Tested with an Instagram user agent, not the physical Instagram app.`;
    }
    return `<tr><td>${esc(journey.profile)}</td><td>${esc(step.name)}</td><td class="${statusClass(status)}">${esc(status)}</td><td>${linkifyText(detail)}</td></tr>`;
  })
).join('');

const speedRows = journeys.flatMap((journey) =>
  journey.performance.map((row) => `<tr><td>${esc(journey.profile)}</td><td>${esc(row.page)}</td><td>${esc(row.loadMs)}</td><td>${esc(row.fcpMs)}</td><td>${esc(row.lcpMs)}</td><td>${esc(Number(row.cls).toFixed(3))}</td><td>${esc(row.resourceCount)}</td><td>${esc(mb(row.transferBytes))}</td><td>${esc(mb((row.byType.video && row.byType.video.transfer) || 0))}</td></tr>`)
).join('');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>GiniMini Mobile Checkout and Storefront QA Report - 22 Dec 2026</title>
<style>
body{font-family:Segoe UI,Arial,sans-serif;margin:24px;color:#1f2933;background:#f7f5f2}
h1,h2{color:#3b1d4a}
table{border-collapse:collapse;width:100%;background:#fff;margin:12px 0 28px}
th,td{border:1px solid #e4ddeb;padding:8px;vertical-align:top;font-size:13px}
th{background:#3b1d4a;color:#fff;text-align:left}
.pass{color:#0b7a3b;font-weight:700}.fail{color:#b42318;font-weight:700}.partial{color:#b54708;font-weight:700}.blocked{color:#475467;font-weight:700}
.note{background:#fff;border-left:4px solid #7c3aed;padding:12px 16px;margin:12px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px}
figure{margin:0;background:#fff;padding:8px;border:1px solid #e4ddeb}
img{width:100%;height:auto;display:block}
figcaption{font-size:12px;margin-top:6px}
.cards{display:flex;gap:12px;flex-wrap:wrap}
.card{background:#fff;padding:14px 16px;min-width:140px;border:1px solid #e4ddeb}
</style>
</head>
<body>
<h1>GiniMini mobile QA report</h1>
<p>Site: <a href="https://ginimini.com/">https://ginimini.com/</a><br>
Test date: 22 December 2026<br>
Scope: mobile checkout journey, cart, coupons, PIN, shipping, Meta Pixel, speed, all crawled pages and links.</p>
<div class="note">
Android and iOS were tested with Playwright device profiles for Pixel 7 and iPhone 14.<br>
Instagram was tested with an Instagram Android user agent on a Pixel 7 viewport. The physical Instagram app was not available, so Instagram results are limited to that browser profile.<br>
No live payment was submitted. Razorpay success, failure, cancel, pending, Shopify order creation, duplicate-order checks and Meta Purchase are Blocked.<br>
Google PageSpeed Insights returned HTTP 429, so the speed results are laboratory measurements from the mobile browser session.
</div>
<div class="cards">
<div class="card"><b>Pages opened</b><br>212</div>
<div class="card"><b>Pages HTTP 200</b><br>211</div>
<div class="card"><b>Pages HTTP 404</b><br>1 shipping policy</div>
<div class="card"><b>Links checked</b><br>341</div>
<div class="card"><b>Checkout quantity</b><br>Fail</div>
<div class="card"><b>Payment and order</b><br>Blocked</div>
</div>

<h2>1. Journey result</h2>
<p>The store opens on mobile, The Unspeakable can be added to cart, quantity 1 pricing is Rs.543.51 after SHOP10, invalid PIN is rejected, PIN 452001 shows Standard FREE shipping, and checkout reaches Razorpay Pay now. The purchase flow is not yet smooth: quantity controls split the cart, a cart update error appeared, delivery timing is missing, and payment was not completed.</p>
<table>
<tr><th>Device</th><th>Step</th><th>Status</th><th>Evidence</th></tr>
${journeyRows}
</table>

<h2>2. Test cases</h2>
<table>
<tr><th>ID</th><th>Test case</th><th>Steps</th><th>Expected</th><th>Status</th><th>Screenshot</th></tr>
${cases.map((row) => {
    const href = row[5] ? (row[5].includes('/') ? row[5] : `screenshots/${row[5]}`) : '';
    return `<tr><td>${esc(row[0])}</td><td>${esc(row[1])}</td><td>${esc(row[2])}</td><td>${esc(row[3])}</td><td class="${statusClass(row[4])}">${esc(row[4])}</td><td>${href ? `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(href)}</a>` : ''}</td></tr>`;
  }).join('')}
</table>

<h2>3. Coupon and price checks completed after the journey</h2>
<table>
<tr><th>Check</th><th>Result</th></tr>
<tr><td>Quantity 1</td><td>The Unspeakable, Rs.549, SHOP10 -Rs.5.49, subtotal Rs.543.51</td></tr>
<tr><td>WOW200 below minimum</td><td>Cart stayed Rs.543.51. Page text asked the shopper to add more to get Rs.100 off.</td></tr>
<tr><td>Quantity 3 before coupon</td><td>Two lines, item count 3, total Rs.1,588. Lines: quantity 2 = Rs.1,098 and quantity 1 = Rs.490.</td></tr>
<tr><td>WOW200 above minimum</td><td>Applied. Discount Rs.100. Cart total Rs.1,488. Message: Applied coupon successfully.</td></tr>
<tr><td>Invalid checkout code</td><td>INVALIDCODE showed Enter a valid discount code. Total remained Rs.1,488.00.</td></tr>
<tr><td>Catalog JSON</td><td>Product JSON price is Rs.1,399. Cart selling price is Rs.549.</td></tr>
</table>

<h2>4. Issues and suggested fixes</h2>
<table>
<tr><th>Severity</th><th>Issue</th><th>What was seen</th><th>Suggested fix</th></tr>
${issues.map((row) => `<tr><td>${esc(row[0])}</td><td>${esc(row[1])}</td><td>${esc(row[2])}</td><td>${esc(row[3])}</td></tr>`).join('')}
</table>

<h2>5. Speed test</h2>
<p>Good thresholds used for reading the lab numbers: LCP within 2.5 seconds, CLS within 0.1. Homepage load time and transfer size are the main concerns. Video is the largest homepage cost on Android.</p>
<table>
<tr><th>Profile</th><th>Page</th><th>Load ms</th><th>FCP ms</th><th>LCP ms</th><th>CLS</th><th>Requests</th><th>Transfer</th><th>Video</th></tr>
${speedRows}
</table>
<h3>Second Pixel 7 sample</h3>
<table>
<tr><th>Page</th><th>Load ms</th><th>LCP ms</th><th>Transfer</th></tr>
${speed2.pages.map((row) => `<tr><td>${esc(row.page)}</td><td>${esc(row.loadMs)}</td><td>${esc(row.lcpMs)}</td><td>${esc(mb(row.transferBytes))}</td></tr>`).join('')}
</table>
<h3>Performance recommendations</h3>
<ol>
<li>Compress homepage and product videos, show a poster image first, and lazy-load videos that are not on the first screen.</li>
<li>Preload the main product image. The second product run recorded LCP of 7.0 seconds.</li>
<li>Reduce mobile requests. Journey pages loaded about 280 to 430 resources.</li>
<li>Review app scripts for coupons, video popups, chat and pixels. Load non-checkout apps after the first render.</li>
<li>Keep checkout layout stable. Android and Instagram checkout CLS was 0.093.</li>
<li>Move the floating video and chat buttons away from cart totals and the Checkout button.</li>
<li>Serve correctly sized images on collection cards. Collection transfer in the second sample was about 2.88 MB.</li>
</ol>

<h2>6. Broken and blocked links</h2>
<p>Shopify account links returned 406 to the automated checker and Facebook links returned 400. Those responses can be bot blocking, so they are listed separately from confirmed store 404s. External AAP links returned 403.</p>
<table>
<tr><th>Status</th><th>URL</th><th>Found on</th></tr>
${uniqueBroken.map((link) => `<tr><td>${esc(link.status)}</td><td>${linkUrl(link.href)}</td><td>${linkUrl(link.from)}</td></tr>`).join('')}
</table>

<h2>7. Pages tested on mobile</h2>
<table>
<tr><th>Status</th><th>URL</th><th>Title</th><th>Screenshot</th></tr>
${pages.map((page) => {
    const shotHref = page.screenshot ? `crawl/${page.screenshot}` : '';
    const shotCell = shotHref
      ? `<a href="${esc(shotHref)}" target="_blank" rel="noopener"><img src="${esc(shotHref)}" alt="${esc(page.url)}" style="width:92px;height:auto"></a><br><a href="${esc(shotHref)}" target="_blank" rel="noopener">Open screenshot</a>`
      : '';
    return `<tr><td>${esc(page.status)}</td><td>${linkUrl(page.url)}</td><td>${esc(page.title || '')}</td><td>${shotCell}</td></tr>`;
  }).join('')}
</table>

<h2>8. Screenshots of the checkout journey and errors</h2>
<div class="grid">
${[
  ['android-01-home.png', 'Android homepage', 'https://ginimini.com/'],
  ['ios-01-home.png', 'iOS homepage', 'https://ginimini.com/'],
  ['instagram-01-home.png', 'Instagram profile homepage', 'https://ginimini.com/'],
  ['android-02-product.png', 'Product page, Add to Cart below the first screen', 'https://ginimini.com/products/the-unspeakable-a-taboo-charade-game'],
  ['android-04-cart.png', 'Cart quantity 1, SHOP10, subtotal Rs.543.51', 'https://ginimini.com/cart'],
  ['android-05-qty-plus.png', 'Quantity plus created a second line', 'https://ginimini.com/cart'],
  ['ios-05-qty-plus.png', 'iOS quantity plus created a second line', 'https://ginimini.com/cart'],
  ['instagram-05-qty-plus.png', 'Instagram profile quantity plus created a second line', 'https://ginimini.com/cart'],
  ['android-06-qty-minus.png', 'Quantity minus did not restore one item', 'https://ginimini.com/cart'],
  ['android-07-coupon-unavailable.png', 'Cart update error and coupon modal', 'https://ginimini.com/cart'],
  ['android-coupon-modal-clean.png', 'Coupon modal has no manual code field', 'https://ginimini.com/cart'],
  ['android-wow200-below-minimum.png', 'WOW200 not applied below Rs.1500; video covers the message', 'https://ginimini.com/cart'],
  ['android-qty3-before-coupon.png', 'Quantity 3 split into two lines', 'https://ginimini.com/cart'],
  ['android-wow200-total.png', 'WOW200 applied, subtotal Rs.1,488', 'https://ginimini.com/cart'],
  ['android-08-checkout.png', 'Checkout default state Goa', 'https://ginimini.com/cart'],
  ['android-09-invalid-pin.png', 'Invalid PIN validation', 'https://ginimini.com/cart'],
  ['ios-09-invalid-pin.png', 'iOS invalid PIN', 'https://ginimini.com/cart'],
  ['instagram-09-invalid-pin.png', 'Instagram profile invalid PIN', 'https://ginimini.com/cart'],
  ['android-10-valid-address-shipping.png', 'Standard shipping FREE and Razorpay listed', 'https://ginimini.com/cart'],
  ['android-checkout-invalid-discount.png', 'Invalid discount code rejected', 'https://ginimini.com/cart'],
  ['android-404-shipping-policy.png', 'Shipping policy 404', 'https://ginimini.com/policies/shipping-policy'],
  ['android-404-the-unspeakable.png', 'Broken product link 404', 'https://ginimini.com/products/the-unspeakable'],
  ['crawl/collections_all-product.jpg', 'Collection page shows count 0', 'https://ginimini.com/collections/all-product'],
  ['crawl/pages_contact.jpg', 'Contact page', 'https://ginimini.com/pages/contact'],
].map((row) => shot(row[0], row[1], row[2])).join('')}
</div>

<h2>9. What still needs a payment test account</h2>
<p>To finish steps 6 to 8 and Meta Purchase, run Razorpay in test mode with success, failure, cancel and pending payments. Then compare Shopify orders for duplicate orders and payment status, and confirm that Purchase fires once with the paid amount.</p>
<p>Coupon follow-up checkout URL was captured only to read the discount error. Pay now was not clicked. WOW200 result used in this section: total ${esc(coupon.qty3AfterWow && coupon.qty3AfterWow.total)} paise.</p>
</body>
</html>`;

fs.writeFileSync(OUT, html);
console.log('HTML', OUT, 'pages', pages.length, 'broken', uniqueBroken.length);
