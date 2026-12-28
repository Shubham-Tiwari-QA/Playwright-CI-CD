const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'reports', 'ginimini-full-qa');
const SHOTS = path.join(ROOT, 'screenshots');
const VARIANT_ID = 47631559131376;

async function cartJson(page) {
  return page.evaluate(async () => (await fetch('/cart.js', { credentials: 'same-origin' })).json());
}

async function clearCart(page) {
  await page.goto('https://ginimini.com/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.evaluate(async () => {
    await fetch('/cart/clear.js', { method: 'POST', credentials: 'same-origin' });
  });
}

async function addVariant(page, quantity) {
  return page.evaluate(async ({ id, quantity }) => {
    const res = await fetch('/cart/add.js', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, quantity }),
    });
    const json = await res.json();
    return { status: res.status, title: json.product_title || json.title || json.description, message: json.message || json.description || '' };
  }, { id: VARIANT_ID, quantity });
}

async function perf(page) {
  return page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const paints = performance.getEntriesByType('paint');
    const fcp = paints.find((p) => p.name === 'first-contentful-paint');
    const resources = performance.getEntriesByType('resource');
    const transfer = resources.reduce((sum, r) => sum + (r.transferSize || 0), 0);
    const video = resources.filter((r) => r.initiatorType === 'video' || /\.mp4|\.webm|video/i.test(r.name));
    return {
      ttfbMs: nav ? Math.round(nav.responseStart) : null,
      domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      loadMs: nav ? Math.round(nav.loadEventEnd) : null,
      fcpMs: fcp ? Math.round(fcp.startTime) : null,
      lcpMs: window.__qaLcp || null,
      cls: Number((window.__qaCls || 0).toFixed(4)),
      resourceCount: resources.length,
      transferBytes: transfer,
      videoCount: video.length,
      videoBytes: video.reduce((sum, r) => sum + (r.transferSize || 0), 0),
    };
  });
}

(async () => {
  const out = { startedAt: new Date().toISOString(), notes: [], speed: [] };
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-IN' });
  await context.addInitScript(() => {
    window.__qaLcp = null;
    window.__qaCls = 0;
    try {
      new PerformanceObserver((list) => {
        const entries = list.getEntries();
        const last = entries[entries.length - 1];
        if (last) window.__qaLcp = Math.round(last.startTime);
      }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) window.__qaCls += entry.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    } catch (_) {}
  });
  const page = await context.newPage();

  const speedPages = [
    ['Homepage', 'https://ginimini.com/'],
    ['Collection', 'https://ginimini.com/collections/all-product'],
    ['Product', 'https://ginimini.com/products/the-unspeakable-a-taboo-charade-game'],
    ['Cart', 'https://ginimini.com/cart'],
    ['Blog', 'https://ginimini.com/blogs/news'],
    ['Contact', 'https://ginimini.com/pages/contact'],
  ];
  for (const [name, url] of speedPages) {
    const started = Date.now();
    const resp = await page.goto(url, { waitUntil: 'load', timeout: 60000 });
    await page.waitForTimeout(2500);
    const metrics = await perf(page);
    out.speed.push({ page: name, url, http: resp ? resp.status() : null, elapsedMs: Date.now() - started, ...metrics });
    console.log('SPEED', name, metrics.loadMs, metrics.lcpMs, metrics.transferBytes);
  }

  await clearCart(page);
  await page.goto('https://ginimini.com/', { waitUntil: 'load', timeout: 60000 });
  await page.waitForTimeout(3500);
  out.headerAfterClear = await page.evaluate(async () => {
    const cart = await (await fetch('/cart.js', { credentials: 'same-origin' })).json();
    const cartIcon = document.querySelector('#cart-icon-bubble, .header__icon--cart, a[href="/cart"]');
    const account = document.querySelector('a[href*="account"], .header__icon--account');
    return {
      cartItemCount: cart.item_count,
      cartIconText: cartIcon ? cartIcon.innerText.replace(/\s+/g, ' ').trim() : null,
      cartIconHtml: cartIcon ? cartIcon.outerHTML.slice(0, 300) : null,
      accountText: account ? account.innerText.replace(/\s+/g, ' ').trim() : null,
      accountHtml: account ? account.outerHTML.slice(0, 300) : null,
    };
  });
  await page.screenshot({ path: path.join(SHOTS, 'android-header-after-clear.png') });
  await page.screenshot({ path: path.join(SHOTS, 'android-home-hero-recheck.png') });

  out.productJson = await page.evaluate(async () => {
    const res = await fetch('/products/the-unspeakable-a-taboo-charade-game.js', { credentials: 'same-origin' });
    const json = await res.json();
    return { status: res.status, price: json.price, variantPrice: json.variants?.[0]?.price, compare: json.compare_at_price };
  });

  await clearCart(page);
  out.addOne = await addVariant(page, 1);
  let cart = await cartJson(page);
  out.afterAdd = {
    itemCount: cart.item_count,
    total: cart.total_price,
    original: cart.original_total_price,
    titles: cart.items.map((i) => i.product_title),
    prices: cart.items.map((i) => i.price),
    linePrices: cart.items.map((i) => i.final_line_price),
    discounts: cart.cart_level_discount_applications,
  };
  if (!out.afterAdd.titles.some((t) => /Unspeakable/i.test(t))) {
    throw new Error('Expected Unspeakable in cart, got ' + JSON.stringify(out.afterAdd));
  }

  await page.goto('https://ginimini.com/cart', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(2000);
  const couponOpen = page.getByText(/there are \d+ coupons? here/i).first();
  if (await couponOpen.count()) {
    await couponOpen.click();
    await page.waitForTimeout(800);
  }
  await page.screenshot({ path: path.join(SHOTS, 'android-coupon-modal-clean.png') });
  out.manualCouponField = await page.locator('input:visible').count();

  const visibleApply = page.locator('button:has-text("Apply"):visible').first();
  if (await visibleApply.count()) {
    await visibleApply.click();
    await page.waitForTimeout(2500);
  }
  cart = await cartJson(page);
  const belowText = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, 'android-wow200-below-minimum.png') });
  out.wow200BelowMin = {
    total: cart.total_price,
    discounts: (cart.cart_level_discount_applications || []).map((d) => d.title),
    message: (belowText.match(/.{0,40}(WOW200|1500|100\.00|coupon).{0,80}/i) || [''])[0],
    snippet: belowText.slice(0, 700),
  };

  // Increase quantity through cart API to test whether a second unit stays one line.
  await page.evaluate(async () => {
    const cart = await (await fetch('/cart.js', { credentials: 'same-origin' })).json();
    const key = cart.items[0].key;
    await fetch('/cart/change.js', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: key, quantity: 2 }),
    });
  });
  cart = await cartJson(page);
  out.qtyApiTwo = {
    itemCount: cart.item_count,
    lines: cart.items.length,
    quantities: cart.items.map((i) => i.quantity),
    total: cart.total_price,
    titles: cart.items.map((i) => i.product_title),
  };

  await clearCart(page);
  out.addThree = await addVariant(page, 3);
  cart = await cartJson(page);
  out.beforeWowEligible = {
    itemCount: cart.item_count,
    lines: cart.items.length,
    total: cart.total_price,
    original: cart.original_total_price,
  };
  await page.goto('https://ginimini.com/cart', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1800);
  const open2 = page.getByText(/there are \d+ coupons? here/i).first();
  if (await open2.count()) {
    await open2.click();
    await page.waitForTimeout(800);
  }
  const apply2 = page.locator('button:has-text("Apply"):visible').first();
  if (await apply2.count()) await apply2.click();
  await page.waitForTimeout(2500);
  cart = await cartJson(page);
  const afterWowText = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  await page.screenshot({ path: path.join(SHOTS, 'android-wow200-eligible.png') });
  out.wow200Eligible = {
    total: cart.total_price,
    original: cart.original_total_price,
    discounts: (cart.cart_level_discount_applications || []).map((d) => ({ title: d.title, amount: d.total_allocated_amount })),
    successText: /applied coupon successfully/i.test(afterWowText),
    snippet: afterWowText.slice(0, 700),
  };

  await page.locator('button[name="checkout"]').click({ timeout: 8000 });
  await page.waitForTimeout(4500);
  const addDiscount = page.getByText(/add discount/i).first();
  if (await addDiscount.count()) {
    await addDiscount.click();
    await page.waitForTimeout(1000);
  }
  const inputs = page.locator('input:visible');
  let filled = false;
  const inputCount = await inputs.count();
  const inputMeta = [];
  for (let i = 0; i < inputCount; i += 1) {
    const input = inputs.nth(i);
    const meta = `${(await input.getAttribute('placeholder')) || ''} ${(await input.getAttribute('aria-label')) || ''} ${(await input.getAttribute('name')) || ''} ${(await input.getAttribute('id')) || ''}`;
    inputMeta.push(meta.trim());
    if (/discount|reduction|coupon|gift card/i.test(meta)) {
      await input.fill('INVALIDCODE');
      filled = true;
      break;
    }
  }
  if (filled) {
    const apply = page.getByRole('button', { name: /apply/i }).first();
    if (await apply.count()) await apply.click();
    await page.waitForTimeout(2500);
  }
  await page.screenshot({ path: path.join(SHOTS, 'android-checkout-invalid-discount.png') });
  const checkoutText = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  out.checkoutDiscount = {
    filled,
    inputMeta,
    rejected: /enter a valid discount code|invalid discount|discount code isn’t valid|not valid/i.test(checkoutText),
    hasDeliveryEta: /business days|estimated delivery|delivery by|arrives/i.test(checkoutText),
    snippet: checkoutText.slice(0, 1000),
  };

  for (const [name, url] of [
    ['android-404-shipping-policy.png', 'https://ginimini.com/policies/shipping-policy'],
    ['android-404-the-unspeakable.png', 'https://ginimini.com/products/the-unspeakable'],
    ['android-404-jungle-jumble.png', 'https://ginimini.com/products/jungle-jumble'],
  ]) {
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(SHOTS, name) });
    out.notes.push({ url, status: resp ? resp.status() : null, title: await page.title() });
  }

  await page.goto('https://ginimini.com/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1200);
  out.footerLinks = await page.evaluate(() =>
    [...document.querySelectorAll('a')]
      .map((a) => ({ text: (a.innerText || '').replace(/\s+/g, ' ').trim(), href: a.href }))
      .filter((a) => /policy|terms|shipping|refund|privacy|contact/i.test(a.text + ' ' + a.href))
      .slice(0, 30)
  );

  fs.writeFileSync(path.join(ROOT, 'followup-coupon.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify({ add: out.afterAdd, wowBelow: out.wow200BelowMin, wowOk: out.wow200Eligible, checkout: out.checkoutDiscount, header: out.headerAfterClear, qty: out.qtyApiTwo, notes: out.notes }, null, 2));
  await browser.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
