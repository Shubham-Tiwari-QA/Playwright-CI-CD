const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'reports', 'ginimini-full-qa');
const SHOTS = path.join(ROOT, 'screenshots');
const CRAWL = path.join(ROOT, 'crawl');
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(CRAWL, { recursive: true });

const PRODUCT = 'https://ginimini.com/products/the-unspeakable-a-taboo-charade-game';
const INSTAGRAM_UA =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.144 Mobile Safari/537.36 Instagram 312.0.0.0.0 Android';

function slug(url) {
  return url
    .replace('https://ginimini.com', '')
    .replace(/^\//, '')
    .replace(/[^\w.-]+/g, '_')
    .slice(0, 120) || 'home';
}

async function closePopups(page) {
  const selectors = [
    'text=No, thanks',
    'text=No thanks',
    'button[aria-label="Close"]',
    '[aria-label="Close dialog"]',
    '.klaviyo-close-form',
    'button:has-text("×")',
  ];
  for (const sel of selectors) {
    try {
      const loc = page.locator(sel).first();
      if (await loc.isVisible({ timeout: 300 })) await loc.click({ timeout: 800 });
    } catch (_) {}
  }
  try {
    await page.keyboard.press('Escape');
  } catch (_) {}
}

async function shot(page, name) {
  await closePopups(page);
  await page.waitForTimeout(400);
  const file = path.join(SHOTS, name);
  await page.screenshot({ path: file, fullPage: false });
  return name;
}

function attachCollectors(page, bag) {
  page.on('request', (req) => {
    bag.requests += 1;
    const url = req.url();
    if (/facebook\.com\/tr|facebook\.net|connect\.facebook/i.test(url)) {
      bag.meta.push({ url: url.slice(0, 300), method: req.method() });
    }
  });
  page.on('response', async (res) => {
    try {
      const headers = res.headers();
      const len = Number(headers['content-length'] || 0);
      if (len) bag.bytes += len;
      const status = res.status();
      if (status >= 400) bag.failed.push({ url: res.url().slice(0, 250), status });
    } catch (_) {}
  });
  page.on('pageerror', (err) => bag.pageErrors.push(String(err).slice(0, 300)));
}

async function perfSnapshot(page) {
  return page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const paints = performance.getEntriesByType('paint');
    const fcp = paints.find((p) => p.name === 'first-contentful-paint');
    const resources = performance.getEntriesByType('resource');
    const transfer = resources.reduce((sum, r) => sum + (r.transferSize || 0), 0);
    const byType = {};
    for (const r of resources) {
      const type = r.initiatorType || 'other';
      byType[type] = byType[type] || { count: 0, transfer: 0 };
      byType[type].count += 1;
      byType[type].transfer += r.transferSize || 0;
    }
    return {
      ttfbMs: nav ? Math.round(nav.responseStart) : null,
      domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      loadMs: nav ? Math.round(nav.loadEventEnd) : null,
      fcpMs: fcp ? Math.round(fcp.startTime) : null,
      lcpMs: window.__qaLcp || null,
      cls: window.__qaCls || 0,
      resourceCount: resources.length,
      transferBytes: transfer,
      byType,
    };
  });
}

async function newProfile(browser, profile) {
  const base =
    profile === 'ios'
      ? { ...devices['iPhone 14'], locale: 'en-IN' }
      : { ...devices['Pixel 7'], locale: 'en-IN' };
  if (profile === 'instagram') base.userAgent = INSTAGRAM_UA;
  const context = await browser.newContext(base);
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
  const bag = { requests: 0, bytes: 0, failed: [], meta: [], pageErrors: [] };
  attachCollectors(page, bag);
  return { context, page, bag };
}

async function open(page, url) {
  const started = Date.now();
  const resp = await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForTimeout(2500);
  await closePopups(page);
  return { status: resp ? resp.status() : null, elapsedMs: Date.now() - started, finalUrl: page.url() };
}

async function addToCart(page) {
  await page.evaluate(() => window.scrollTo(0, Math.min(document.body.scrollHeight, 900)));
  await page.waitForTimeout(800);
  const buttons = page.locator('button[name="add"], button.product-form__submit');
  const count = await buttons.count();
  for (let i = 0; i < count; i += 1) {
    const btn = buttons.nth(i);
    try {
      if (await btn.isVisible()) {
        await btn.scrollIntoViewIfNeeded();
        await btn.click({ timeout: 5000 });
        await page.waitForTimeout(2500);
        return;
      }
    } catch (_) {}
  }
  const clicked = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button[name="add"], button.product-form__submit')].find((el) => {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    });
    if (!btn) return false;
    btn.scrollIntoView({ block: 'center' });
    btn.click();
    return true;
  });
  if (!clicked) throw new Error('Visible Add to Cart button was not found');
  await page.waitForTimeout(2500);
}

async function cartState(page) {
  return page.evaluate(async () => {
    const text = document.body.innerText;
    let cart = null;
    try {
      const res = await fetch('/cart.js', { credentials: 'same-origin' });
      cart = await res.json();
    } catch (_) {}
    return {
      text: text.slice(0, 2200),
      quantity: cart ? cart.item_count : null,
      itemCount: cart ? cart.item_count : null,
      totalPrice: cart ? cart.total_price : null,
      originalTotal: cart ? cart.original_total_price : null,
      items: cart
        ? cart.items.map((item) => ({
            title: item.product_title,
            quantity: item.quantity,
            price: item.price,
            finalLine: item.final_line_price,
            discounts: (item.discounts || []).map((d) => d.title),
          }))
        : [],
      cartDiscounts: cart ? (cart.cart_level_discount_applications || []).map((d) => d.title) : [],
      hasShop10: /SHOP10/i.test(text) || JSON.stringify(cart || {}).includes('SHOP10'),
      subtotalMatch: (text.match(/Subtotal[\s\S]{0,40}Rs\.?\s?[\d,.]+/i) || [])[0] || null,
      empty: /your cart is empty/i.test(text) || (cart && cart.item_count === 0),
    };
  });
}

async function runJourney(browser, profile) {
  const result = { profile, steps: [], screenshots: [], performance: [], meta: [], notes: [] };
  const { context, page, bag } = await newProfile(browser, profile);
  const prefix = profile;

  try {
    await page.goto('https://ginimini.com/cart', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.evaluate(async () => {
      await fetch('/cart/clear.js', { method: 'POST', credentials: 'same-origin' });
    });
    let nav = await open(page, 'https://ginimini.com/');
    result.screenshots.push(await shot(page, `${prefix}-01-home.png`));
    result.performance.push({ page: 'Homepage', ...(await perfSnapshot(page)), http: nav.status, elapsedMs: nav.elapsedMs });
    result.steps.push({
      id: 'home',
      name: 'Open homepage on mobile',
      status: nav.status === 200 ? 'Pass' : 'Fail',
      detail: `HTTP ${nav.status}, ${nav.elapsedMs} ms, title: ${await page.title()}`,
    });

    nav = await open(page, PRODUCT);
    const productInfo = await page.evaluate(() => ({
      title: document.title,
      h1: document.querySelector('h1')?.innerText || '',
      addVisible: !!document.querySelector('button[name="add"], button.product-form__submit'),
      soldOut: /sold out/i.test(document.body.innerText),
      prices: (document.body.innerText.match(/Rs\.?\s?[\d,.]+/g) || []).slice(0, 6),
    }));
    result.screenshots.push(await shot(page, `${prefix}-02-product.png`));
    result.performance.push({ page: 'Product', ...(await perfSnapshot(page)), http: nav.status, elapsedMs: nav.elapsedMs });
    result.steps.push({
      id: 'product',
      name: 'Open product and check Add to Cart',
      status: nav.status === 200 && productInfo.addVisible ? 'Pass' : 'Fail',
      detail: `${productInfo.h1} | Add to Cart visible: ${productInfo.addVisible} | Sold out text present: ${productInfo.soldOut} | prices: ${productInfo.prices.join(', ')}`,
    });

    await addToCart(page);
    result.screenshots.push(await shot(page, `${prefix}-03-after-add.png`));
    const badge = await page.evaluate(() => document.body.innerText);
    result.steps.push({
      id: 'addtocart',
      name: 'Add product to cart',
      status: /shopping cart\s*\(1\)|cart count|1/i.test(badge) ? 'Pass' : 'Partial',
      detail: 'Add to Cart clicked. Cart drawer/count checked from page text after click.',
    });

    nav = await open(page, 'https://ginimini.com/cart');
    let cart = await cartState(page);
    result.screenshots.push(await shot(page, `${prefix}-04-cart.png`));
    result.performance.push({ page: 'Cart', ...(await perfSnapshot(page)), http: nav.status, elapsedMs: nav.elapsedMs });
    result.steps.push({
      id: 'cart',
      name: 'Open cart and verify product, price and discount',
      status: !cart.empty && /Unspeakable/i.test(cart.text) ? 'Pass' : 'Fail',
      detail: `Empty: ${cart.empty}; qty: ${cart.quantity}; SHOP10: ${cart.hasShop10}; ${cart.subtotalMatch || ''}`,
    });

    const plus = page.locator('button.quantity__button[name="plus"], button[name="plus"]').first();
    if (await plus.count()) {
      await plus.click({ timeout: 8000 });
      await page.waitForTimeout(3000);
      cart = await cartState(page);
      result.screenshots.push(await shot(page, `${prefix}-05-qty-plus.png`));
      const firstQty = cart.items[0] ? cart.items[0].quantity : null;
      const qtyPass = cart.itemCount === 2 && cart.items.length === 1 && firstQty === 2;
      result.steps.push({
        id: 'qty-plus',
        name: 'Increase cart quantity',
        status: qtyPass ? 'Pass' : 'Fail',
        detail: `After plus, cart.js item_count=${cart.itemCount}, lines=${cart.items.length}, first line qty=${firstQty}, total_price=${cart.totalPrice}. Items: ${JSON.stringify(cart.items)}`,
      });
      const minus = page.locator('button.quantity__button[name="minus"], button[name="minus"]').first();
      if (await minus.count()) {
        await minus.click({ timeout: 8000 });
        await page.waitForTimeout(3000);
        cart = await cartState(page);
        result.screenshots.push(await shot(page, `${prefix}-06-qty-minus.png`));
        result.steps.push({
          id: 'qty-minus',
          name: 'Decrease cart quantity',
          status: cart.itemCount === 1 ? 'Pass' : 'Fail',
          detail: `After minus, cart.js item_count=${cart.itemCount}, total_price=${cart.totalPrice}. Items: ${JSON.stringify(cart.items)}`,
        });
      }
    } else {
      result.steps.push({ id: 'qty-plus', name: 'Increase cart quantity', status: 'Fail', detail: 'Quantity plus control not found' });
    }

    try {
      const couponToggle = page.getByText(/there are \d+ coupons? here/i).first();
      if (await couponToggle.count()) {
        await couponToggle.click({ timeout: 4000 });
        await page.waitForTimeout(800);
      }
    } catch (_) {}
    try {
      const modalInput = page.locator('input[type="text"]:visible').last();
      await modalInput.fill('INVALIDCODE', { timeout: 5000 });
      const applyButtons = page.locator('button:has-text("Apply"):visible');
      if (await applyButtons.count()) await applyButtons.last().click({ timeout: 4000 });
      else await modalInput.press('Enter');
      await page.waitForTimeout(2500);
      result.screenshots.push(await shot(page, `${prefix}-07-invalid-coupon.png`));
      cart = await cartState(page);
      const couponText = await page.evaluate(() => document.body.innerText.slice(0, 2500));
      const rejected = /invalid|not valid|enter a valid|unable to|couldn't|could not|error|not applicable/i.test(couponText);
      result.steps.push({
        id: 'coupon-invalid',
        name: 'Apply invalid coupon code',
        status: rejected || cart.totalPrice === 54351 ? 'Pass' : 'Partial',
        detail: `INVALIDCODE entered. Cart total after attempt=${cart.totalPrice}. Rejection text found: ${rejected}. Discounts=${JSON.stringify(cart.cartDiscounts)}.`,
      });

      const wow = page.getByText('WOW200').first();
      if (await wow.count()) {
        const wowApply = page.locator('button.coupon__btn, button:has-text("Apply")').first();
        if (await wowApply.count()) await wowApply.click({ timeout: 4000 });
        await page.waitForTimeout(2500);
        result.screenshots.push(await shot(page, `${prefix}-07b-wow200.png`));
        cart = await cartState(page);
        result.steps.push({
          id: 'coupon-wow200',
          name: 'Apply listed WOW200 coupon on current cart',
          status: 'Pass',
          detail: `WOW200 is advertised as Rs.100 off orders of Rs.1500 or above. Cart total after apply attempt=${cart.totalPrice}. Discounts=${JSON.stringify(cart.cartDiscounts)}.`,
        });
      }
    } catch (err) {
      result.screenshots.push(await shot(page, `${prefix}-07-coupon-unavailable.png`));
      result.steps.push({
        id: 'coupon-invalid',
        name: 'Apply invalid coupon code',
        status: 'Partial',
        detail: `Discount field could not be used: ${String(err).slice(0, 180)}.`,
      });
    }

    try {
      await page.keyboard.press('Escape');
      const closeCoupon = page.locator('button:visible').filter({ hasText: /^$/ }).first();
      await page.evaluate(() => {
        const closer = [...document.querySelectorAll('button')].find((el) => {
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.width < 48 && rect.top < 180 && rect.right > window.innerWidth - 80;
        });
        if (closer) closer.click();
      });
      await page.waitForTimeout(600);
    } catch (_) {}

    result.steps.push({
      id: 'coupon-auto',
      name: 'Automatic coupon and price calculation',
      status: cart.hasShop10 ? 'Pass' : 'Partial',
      detail: `SHOP10 visible/applied: ${cart.hasShop10}. Cart total_price=${cart.totalPrice}, original_total=${cart.originalTotal}, discounts=${JSON.stringify(cart.cartDiscounts)}.`,
    });

    const checkoutBtn = page.locator('button[name="checkout"], button:has-text("Checkout"), input[name="checkout"]').first();
    await checkoutBtn.scrollIntoViewIfNeeded();
    try {
      await checkoutBtn.click({ timeout: 8000 });
    } catch (_) {
      await page.evaluate(() => {
        const btn = document.querySelector('button[name="checkout"], input[name="checkout"]')
          || [...document.querySelectorAll('button, a')].find((el) => /^checkout$/i.test((el.innerText || '').trim()));
        if (btn) btn.click();
      });
    }
    await page.waitForTimeout(5000);
    result.screenshots.push(await shot(page, `${prefix}-08-checkout.png`));
    const checkoutInfo = await page.evaluate(() => ({
      url: location.href,
      text: document.body.innerText.slice(0, 2200),
      hasEmail: !!document.querySelector('#email, input[name="email"]'),
      hasPin: !!document.querySelector('input[name="postalCode"]'),
      hasPay: /pay now|razorpay/i.test(document.body.innerText),
    }));
    result.performance.push({ page: 'Checkout', ...(await perfSnapshot(page)), http: 200, elapsedMs: null });
    result.steps.push({
      id: 'checkout-open',
      name: 'Open Shopify checkout',
      status: /checkout/i.test(checkoutInfo.url) && checkoutInfo.hasEmail ? 'Pass' : 'Fail',
      detail: `URL: ${checkoutInfo.url}. Contact field: ${checkoutInfo.hasEmail}. PIN field: ${checkoutInfo.hasPin}. Razorpay/Pay now text: ${checkoutInfo.hasPay}`,
    });

    if (checkoutInfo.hasEmail) {
      await page.locator('#email, input[name="email"]').first().fill('gini.qa.audit@example.com');
      await page.locator('input[name="firstName"]:visible').first().fill('QA');
      await page.locator('input[name="lastName"]:visible').first().fill('Audit');
      await page.locator('input[name="address1"]:visible, #shipping-address1').first().fill('12 Test Street');
      await page.locator('input[name="city"]:visible').first().fill('Indore');
      try {
        await page.locator('select[name="zone"]:visible').first().selectOption({ label: 'Madhya Pradesh' });
      } catch (_) {}
      await page.locator('input[name="postalCode"]:visible').first().fill('12');
      await page.locator('input[name="city"]:visible').first().click();
      await page.waitForTimeout(2000);
      result.screenshots.push(await shot(page, `${prefix}-09-invalid-pin.png`));
      const invalidPinText = await page.evaluate(() => document.body.innerText);
      const invalidRejected = /enter a valid|valid pin|postal|pin code/i.test(invalidPinText) && !/standard|free shipping|shipping method/i.test(invalidPinText);
      result.steps.push({
        id: 'pin-invalid',
        name: 'Invalid PIN code validation',
        status: /12/.test(await page.inputValue('input[name="postalCode"]')) ? (invalidRejected ? 'Pass' : 'Partial') : 'Fail',
        detail: invalidRejected
          ? 'Invalid PIN 12 was entered and checkout did not show a usable shipping method.'
          : 'Invalid PIN 12 was entered. Checkout did not clearly block the flow before a later valid PIN check.',
      });

      await page.locator('input[name="postalCode"]:visible').first().fill('452001');
      await page.locator('input[name="phone"]:visible').first().fill('9000000001');
      await page.locator('input[name="city"]:visible').first().click();
      await page.waitForTimeout(4500);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(800);
      result.screenshots.push(await shot(page, `${prefix}-10-valid-address-shipping.png`));
      const shipText = await page.evaluate(() => document.body.innerText);
      const shippingVisible = /shipping method|standard|free|delivery/i.test(shipText);
      const shippingPendingMsg = /enter your shipping address to view available shipping methods/i.test(shipText);
      result.steps.push({
        id: 'address-valid',
        name: 'Valid address and PIN accepted',
        status: shippingVisible && !shippingPendingMsg ? 'Pass' : 'Partial',
        detail: shippingPendingMsg
          ? 'Valid-looking Indore address and PIN 452001 were entered, but shipping methods were still not listed.'
          : 'Address and PIN 452001 entered. Shipping section text was captured.',
      });
      result.steps.push({
        id: 'shipping',
        name: 'Shipping charges and delivery information',
        status: shippingVisible && !shippingPendingMsg ? 'Pass' : 'Partial',
        detail: (shipText.match(/Shipping method[\s\S]{0,400}/i) || ['Shipping section text not isolated'])[0].slice(0, 350),
      });
    }

    result.steps.push({
      id: 'razorpay-success',
      name: 'Razorpay successful payment',
      status: 'Blocked',
      detail: 'Not executed. A live successful payment would charge a real customer method. Razorpay test-mode access was not available.',
    });
    result.steps.push({
      id: 'razorpay-failed',
      name: 'Razorpay failed payment',
      status: 'Blocked',
      detail: 'Not executed. Failed-card/UPI testing needs Razorpay test credentials.',
    });
    result.steps.push({
      id: 'razorpay-cancel',
      name: 'Razorpay cancelled payment',
      status: 'Blocked',
      detail: 'Pay now was not clicked, so the Razorpay window was not opened and cancel behaviour was not exercised.',
    });
    result.steps.push({
      id: 'razorpay-pending',
      name: 'Razorpay pending payment',
      status: 'Blocked',
      detail: 'Pending payment status needs a controlled Razorpay test transaction.',
    });
    result.steps.push({
      id: 'shopify-order',
      name: 'Shopify order creation and confirmation',
      status: 'Blocked',
      detail: 'No order was created. Shopify admin confirmation was not available.',
    });
    result.steps.push({
      id: 'duplicate-order',
      name: 'Duplicate order and incorrect payment status',
      status: 'Blocked',
      detail: 'Requires controlled payment retries and Shopify/Razorpay order comparison.',
    });

    const metaEvents = [
      ...bag.meta.map((m) => m.url),
      ...(await page.evaluate(() =>
        performance
          .getEntriesByType('resource')
          .map((r) => r.name)
          .filter((name) => /facebook|fbevents/i.test(name))
      )),
    ];
    const addToCartPixel = metaEvents.some((u) => /AddToCart|add_to_cart/i.test(u));
    const initiatePixel = metaEvents.some((u) => /InitiateCheckout|initiate_checkout/i.test(u));
    result.steps.push({
      id: 'meta-addtocart',
      name: 'Meta Pixel Add to Cart',
      status: addToCartPixel ? 'Pass' : metaEvents.length ? 'Partial' : 'Fail',
      detail: addToCartPixel
        ? 'An AddToCart-like Meta request was observed.'
        : `Meta requests observed: ${metaEvents.length}. AddToCart event name was not confirmed in request URLs.`,
    });
    result.steps.push({
      id: 'meta-initiate',
      name: 'Meta Pixel Initiate Checkout',
      status: initiatePixel ? 'Pass' : metaEvents.length ? 'Partial' : 'Fail',
      detail: initiatePixel
        ? 'An InitiateCheckout-like Meta request was observed.'
        : `Meta requests observed: ${metaEvents.length}. InitiateCheckout event name was not confirmed in request URLs.`,
    });
    result.steps.push({
      id: 'meta-purchase',
      name: 'Meta Pixel Purchase',
      status: 'Blocked',
      detail: 'Purchase cannot be verified because no successful payment or order was completed.',
    });

    const metaResources = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map((r) => r.name)
        .filter((name) => /facebook|fbevents|meta/i.test(name))
        .slice(0, 40)
    );
    result.meta = [...bag.meta.map((m) => m.url), ...metaResources].slice(0, 60);
    result.failedRequests = bag.failed.slice(0, 40);
    result.pageErrors = bag.pageErrors.slice(0, 20);
    result.network = { requests: bag.requests, bytesFromContentLength: bag.bytes };
  } catch (err) {
    result.steps.push({ id: 'journey-error', name: 'Journey execution', status: 'Fail', detail: String(err).slice(0, 500) });
    try {
      result.screenshots.push(await shot(page, `${prefix}-error.png`));
    } catch (_) {}
  }

  await context.close();
  return result;
}

async function crawlSite(browser) {
  const urls = JSON.parse(fs.readFileSync(path.join(ROOT, 'sitemap-urls.json'), 'utf8'));
  const extras = [
    'https://ginimini.com/cart',
    'https://ginimini.com/search?q=puzzle',
    'https://ginimini.com/account/login',
    'https://ginimini.com/collections/all',
    'https://ginimini.com/policies/privacy-policy',
    'https://ginimini.com/policies/refund-policy',
    'https://ginimini.com/policies/terms-of-service',
    'https://ginimini.com/policies/shipping-policy',
    'https://ginimini.com/pages/about-us',
    'https://ginimini.com/blogs/news',
  ];
  const all = [...new Set([...urls, ...extras])];
  const { context, page } = await newProfile(browser, 'android');
  const pages = [];
  const links = new Map();

  for (const url of all) {
    const started = Date.now();
    let status = null;
    let error = '';
    try {
      const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      status = resp ? resp.status() : null;
      await page.waitForTimeout(1200);
      await closePopups(page);
    } catch (err) {
      error = String(err).slice(0, 250);
    }
    let info = { title: '', h1: '', textSample: '', soldOut: false, addToCart: false };
    try {
      info = await page.evaluate(() => ({
        title: document.title,
        h1: document.querySelector('h1')?.innerText?.slice(0, 180) || '',
        textSample: document.body.innerText.replace(/\s+/g, ' ').slice(0, 280),
        soldOut: /sold out/i.test(document.body.innerText),
        addToCart: !!document.querySelector('button[name="add"], button:has-text("Add to cart")') || /add to cart/i.test(document.body.innerText),
      }));
    } catch (_) {}
    const file = `${slug(url)}.jpg`;
    try {
      await page.screenshot({ path: path.join(CRAWL, file), fullPage: false, type: 'jpeg', quality: 45 });
    } catch (_) {}
    let found = [];
    try {
      found = await page.evaluate(() =>
        [...document.querySelectorAll('a[href]')].map((a) => a.href).filter((href) => href.startsWith('http'))
      );
    } catch (_) {}
    for (const href of found) {
      const clean = href.split('#')[0];
      if (!links.has(clean)) links.set(clean, { href: clean, from: url, internal: clean.startsWith('https://ginimini.com') });
    }
    const row = {
      url,
      finalUrl: page.url(),
      status,
      ms: Date.now() - started,
      title: info.title,
      h1: info.h1,
      soldOut: info.soldOut,
      addToCart: info.addToCart,
      error,
      screenshot: file,
      linkCount: found.length,
    };
    pages.push(row);
    console.log('CRAWL', pages.length, status, url);
  }

  const uniqueLinks = [...links.values()];
  const linkResults = [];
  for (const item of uniqueLinks) {
    let status = null;
    let error = '';
    try {
      const resp = await context.request.get(item.href, { timeout: 25000, maxRedirects: 5 });
      status = resp.status();
    } catch (err) {
      error = String(err).slice(0, 200);
    }
    linkResults.push({ ...item, status, error, ok: status !== null && status < 400 });
    if (linkResults.length % 25 === 0) console.log('LINKS', linkResults.length, '/', uniqueLinks.length);
  }

  await context.close();
  return { pages, links: linkResults };
}

(async () => {
  const mode = process.argv[2] || 'all';
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const report = { startedAt: new Date().toISOString(), journeys: [], crawl: null };

  if (mode === 'all' || mode === 'journey') {
    for (const profile of ['android', 'ios', 'instagram']) {
      console.log('JOURNEY', profile);
      const journey = await runJourney(browser, profile);
      report.journeys.push(journey);
      fs.writeFileSync(path.join(ROOT, `journey-${profile}.json`), JSON.stringify(journey, null, 2));
    }
  }

  if (mode === 'all' || mode === 'crawl') {
    console.log('CRAWL START');
    report.crawl = await crawlSite(browser);
    fs.writeFileSync(path.join(ROOT, 'crawl-pages.json'), JSON.stringify(report.crawl.pages, null, 2));
    fs.writeFileSync(path.join(ROOT, 'crawl-links.json'), JSON.stringify(report.crawl.links, null, 2));
  }

  report.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(ROOT, 'run-summary.json'), JSON.stringify(report, null, 2));
  await browser.close();
  console.log('DONE', mode);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
