const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'reports', 'ginimini-full-qa');
const SHOTS = path.join(ROOT, 'screenshots');
const VARIANT_ID = 47631559131376;

(async () => {
  const out = {};
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-IN' });
  const page = await context.newPage();
  await page.goto('https://ginimini.com/', { waitUntil: 'domcontentloaded', timeout: 45000 });

  out.header = await page.evaluate(async () => {
    await fetch('/cart/clear.js', { method: 'POST', credentials: 'same-origin' });
    const cart = await (await fetch('/cart.js', { credentials: 'same-origin' })).json();
    return {
      cartItemCount: cart.item_count,
      headerText: (document.querySelector('header') || document.body).innerText.replace(/\s+/g, ' ').slice(0, 300),
      accountish: [...document.querySelectorAll('a, button')].filter((el) => /account|wishlist|8/.test((el.getAttribute('href') || '') + ' ' + (el.getAttribute('aria-label') || '') + ' ' + (el.innerText || ''))).slice(0, 8).map((el) => ({
        href: el.getAttribute('href'),
        aria: el.getAttribute('aria-label'),
        text: (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40),
      })),
    };
  });

  await page.evaluate(async (id) => {
    await fetch('/cart/add.js', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, quantity: 3 }),
    });
  }, VARIANT_ID);
  await page.goto('https://ginimini.com/cart', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1500);
  out.qty3BeforeCoupon = await page.evaluate(async () => {
    const cart = await (await fetch('/cart.js', { credentials: 'same-origin' })).json();
    return {
      itemCount: cart.item_count,
      total: cart.total_price,
      original: cart.original_total_price,
      lines: cart.items.map((i) => ({ title: i.product_title, qty: i.quantity, price: i.price, line: i.final_line_price, discounts: (i.discounts || []).map((d) => d.title) })),
      discounts: cart.cart_level_discount_applications,
    };
  });
  await page.screenshot({ path: path.join(SHOTS, 'android-qty3-before-coupon.png'), fullPage: true });

  const open = page.getByText(/there are \d+ coupons? here/i).first();
  if (await open.count()) {
    await open.click();
    await page.waitForTimeout(600);
  }
  const apply = page.locator('button:has-text("Apply"):visible').first();
  if (await apply.count()) await apply.click();
  await page.waitForTimeout(2200);
  out.qty3AfterWow = await page.evaluate(async () => {
    const cart = await (await fetch('/cart.js', { credentials: 'same-origin' })).json();
    return {
      itemCount: cart.item_count,
      total: cart.total_price,
      original: cart.original_total_price,
      lines: cart.items.map((i) => ({ qty: i.quantity, price: i.price, line: i.final_line_price, discounts: (i.discounts || []).map((d) => d.title) })),
      discounts: (cart.cart_level_discount_applications || []).map((d) => ({ title: d.title, amount: d.total_allocated_amount })),
    };
  });

  await page.goto('https://ginimini.com/checkout', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(5000);
  out.checkoutUrl = page.url();
  const visibleDiscount = page.locator('text=Add discount').locator('visible=true').first();
  const discountButtons = page.getByRole('button', { name: /add discount/i });
  out.discountButtonCount = await discountButtons.count();
  let clicked = false;
  for (let i = 0; i < (await discountButtons.count()); i += 1) {
    const btn = discountButtons.nth(i);
    if (await btn.isVisible()) {
      await btn.scrollIntoViewIfNeeded();
      await btn.click();
      clicked = true;
      break;
    }
  }
  if (!clicked) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(800);
    const again = page.getByText(/^Add discount$/i);
    for (let i = 0; i < (await again.count()); i += 1) {
      if (await again.nth(i).isVisible()) {
        await again.nth(i).click();
        clicked = true;
        break;
      }
    }
  }
  await page.waitForTimeout(800);
  const inputs = page.locator('input:visible');
  const inputMeta = [];
  let filled = false;
  for (let i = 0; i < (await inputs.count()); i += 1) {
    const input = inputs.nth(i);
    const meta = `${(await input.getAttribute('placeholder')) || ''} | ${(await input.getAttribute('name')) || ''} | ${(await input.getAttribute('aria-label')) || ''}`;
    inputMeta.push(meta);
    if (/discount|reduction|coupon|gift/i.test(meta)) {
      await input.fill('INVALIDCODE');
      filled = true;
      break;
    }
  }
  if (filled) {
    const applyBtn = page.getByRole('button', { name: /^Apply$/i }).locator('visible=true').first();
    if (await applyBtn.count()) await applyBtn.click();
    else await page.keyboard.press('Enter');
    await page.waitForTimeout(2500);
  }
  await page.screenshot({ path: path.join(SHOTS, 'android-checkout-invalid-discount.png') });
  const checkoutText = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  out.checkoutDiscount = {
    clicked,
    filled,
    inputMeta,
    rejected: /valid discount code|invalid|isn.t valid|not valid/i.test(checkoutText),
    hasDeliveryEta: /business days|estimated delivery|arrives/i.test(checkoutText),
    snippet: checkoutText.slice(0, 1400),
  };

  out.broken = [];
  for (const [name, url] of [
    ['android-404-shipping-policy.png', 'https://ginimini.com/policies/shipping-policy'],
    ['android-404-the-unspeakable.png', 'https://ginimini.com/products/the-unspeakable'],
    ['android-404-jungle-jumble.png', 'https://ginimini.com/products/jungle-jumble'],
  ]) {
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(SHOTS, name) });
    out.broken.push({ url, status: resp ? resp.status() : null, title: await page.title() });
  }

  await page.goto('https://ginimini.com/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  out.policyLinks = await page.evaluate(() =>
    [...new Map([...document.querySelectorAll('a')].map((a) => [a.href + '|' + (a.innerText || '').trim(), { text: (a.innerText || '').replace(/\s+/g, ' ').trim(), href: a.href }])).values()]
      .filter((a) => /policy|terms|shipping|refund|privacy/i.test(`${a.text} ${a.href}`))
  );

  fs.writeFileSync(path.join(ROOT, 'followup-coupon.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  await browser.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
