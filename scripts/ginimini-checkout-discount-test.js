const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'reports', 'ginimini-full-qa');
const SHOTS = path.join(ROOT, 'screenshots');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-IN' });
  const page = await context.newPage();
  await page.goto('https://ginimini.com/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.evaluate(async () => {
    await fetch('/cart/clear.js', { method: 'POST', credentials: 'same-origin' });
  });
  await page.goto('https://ginimini.com/products/the-unspeakable-a-taboo-charade-game', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(3000);
  await page.evaluate(() => window.scrollTo(0, 900));
  const buttons = page.locator('button[name="add"]');
  const count = await buttons.count();
  for (let i = 0; i < count; i += 1) {
    const btn = buttons.nth(i);
    if (await btn.isVisible()) {
      const label = ((await btn.getAttribute('aria-label')) || (await btn.innerText()) || '').toLowerCase();
      if (label.includes('add to cart')) {
        await btn.scrollIntoViewIfNeeded();
        await btn.click({ timeout: 5000 });
        break;
      }
    }
  }
  await page.waitForTimeout(2000);
  const cart = await page.evaluate(async () => (await fetch('/cart.js', { credentials: 'same-origin' })).json());
  await page.goto('https://ginimini.com/cart', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(2000);
  await page.locator('button[name="checkout"]').click();
  await page.waitForTimeout(4500);
  const add = page.getByText(/add discount/i).first();
  if (await add.count()) await add.click();
  await page.waitForTimeout(800);
  const inputs = page.locator('input:visible');
  let filled = false;
  for (let i = 0; i < (await inputs.count()); i += 1) {
    const input = inputs.nth(i);
    const ph = ((await input.getAttribute('placeholder')) || '') + ' ' + ((await input.getAttribute('aria-label')) || '') + ' ' + ((await input.getAttribute('name')) || '');
    if (/discount|reduction|coupon/i.test(ph)) {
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
  const text = (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 1200);
  const out = {
    cartTitles: cart.items.map((i) => i.product_title),
    cartTotal: cart.total_price,
    filled,
    checkoutText: text,
  };
  fs.writeFileSync(path.join(ROOT, 'checkout-discount-test.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  await browser.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
