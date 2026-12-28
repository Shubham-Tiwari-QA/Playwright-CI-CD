const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'reports', 'ginimini-full-qa');
const SHOTS = path.join(ROOT, 'screenshots');
const VARIANT_ID = 47631559131376;

(async () => {
  const out = { startedAt: new Date().toISOString() };
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-IN' });
  const page = await context.newPage();

  await page.goto('https://ginimini.com/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  out.header = await page.evaluate(async () => {
    await fetch('/cart/clear.js', { method: 'POST', credentials: 'same-origin' });
    const cart = await (await fetch('/cart.js', { credentials: 'same-origin' })).json();
    const nodes = [...document.querySelectorAll('header a, header button, .header__icons a, .header__icon')].map((el) => ({
      tag: el.tagName,
      href: el.getAttribute('href'),
      aria: el.getAttribute('aria-label'),
      text: (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 60),
      html: el.outerHTML.slice(0, 220),
    }));
    return { cartItemCount: cart.item_count, nodes };
  });

  await page.evaluate(async (id) => {
    await fetch('/cart/clear.js', { method: 'POST', credentials: 'same-origin' });
    await fetch('/cart/add.js', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, quantity: 3 }),
    });
  }, VARIANT_ID);

  await page.goto('https://ginimini.com/cart', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(2000);
  const open = page.getByText(/there are \d+ coupons? here/i).first();
  if (await open.count()) {
    await open.click();
    await page.waitForTimeout(700);
  }
  const apply = page.locator('button:has-text("Apply"):visible').first();
  if (await apply.count()) await apply.click();
  await page.waitForTimeout(2500);
  const close = page.locator('#scpCart__popupModal button, button[aria-label="Close"]').first();
  try { await page.keyboard.press('Escape'); } catch (_) {}
  await page.evaluate(() => {
    const modal = document.querySelector('#scpCart__popupModal');
    if (modal) modal.remove();
    document.querySelectorAll('.shopify-app-block video, .popup, [class*="video"]').forEach(() => {});
  });
  await page.waitForTimeout(500);
  const cart = await page.evaluate(async () => (await fetch('/cart.js', { credentials: 'same-origin' })).json());
  out.wow200 = {
    itemCount: cart.item_count,
    lines: cart.items.map((i) => ({ title: i.product_title, qty: i.quantity, price: i.price, line: i.final_line_price })),
    total: cart.total_price,
    original: cart.original_total_price,
    discounts: (cart.cart_level_discount_applications || []).map((d) => ({ title: d.title, amount: d.total_allocated_amount })),
    text: await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 800)),
  };
  await page.screenshot({ path: path.join(SHOTS, 'android-wow200-total.png') });

  await page.goto('https://ginimini.com/checkout', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(4500);
  const addDiscount = page.getByText(/add discount/i).first();
  if (await addDiscount.count()) {
    await addDiscount.click();
    await page.waitForTimeout(1000);
  }
  const inputs = page.locator('input:visible');
  const inputMeta = [];
  let filled = false;
  for (let i = 0; i < (await inputs.count()); i += 1) {
    const input = inputs.nth(i);
    const meta = `${(await input.getAttribute('placeholder')) || ''} | ${(await input.getAttribute('aria-label')) || ''} | ${(await input.getAttribute('name')) || ''} | ${(await input.getAttribute('id')) || ''}`;
    inputMeta.push(meta);
    if (/discount|reduction|coupon|gift card/i.test(meta)) {
      await input.fill('INVALIDCODE');
      filled = true;
      break;
    }
  }
  if (filled) {
    const applyBtn = page.getByRole('button', { name: /apply/i }).first();
    if (await applyBtn.count()) await applyBtn.click();
    await page.waitForTimeout(2500);
  }
  await page.screenshot({ path: path.join(SHOTS, 'android-checkout-invalid-discount.png') });
  const checkoutText = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  out.checkoutDiscount = {
    url: page.url(),
    filled,
    inputMeta,
    rejected: /valid discount|invalid|isn.t valid|not valid|enter a valid/i.test(checkoutText),
    hasDeliveryEta: /business days|estimated delivery|delivery by|arrives/i.test(checkoutText),
    snippet: checkoutText.slice(0, 1200),
  };

  out.broken = [];
  for (const [name, url] of [
    ['android-404-shipping-policy.png', 'https://ginimini.com/policies/shipping-policy'],
    ['android-404-the-unspeakable.png', 'https://ginimini.com/products/the-unspeakable'],
    ['android-404-jungle-jumble.png', 'https://ginimini.com/products/jungle-jumble'],
  ]) {
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(SHOTS, name) });
    out.broken.push({ url, status: resp ? resp.status() : null, title: await page.title() });
  }

  await page.goto('https://ginimini.com/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  out.policyLinks = await page.evaluate(() =>
    [...document.querySelectorAll('a')]
      .map((a) => ({ text: (a.innerText || '').replace(/\s+/g, ' ').trim(), href: a.href }))
      .filter((a) => /policy|terms|shipping|refund|privacy/i.test(`${a.text} ${a.href}`))
  );

  fs.writeFileSync(path.join(ROOT, 'followup-coupon.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  await browser.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
