const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'reports', 'ginimini-full-qa');
const SHOTS = path.join(ROOT, 'screenshots');
const PRODUCT = 'https://ginimini.com/products/the-unspeakable-a-taboo-charade-game';

async function cart(page) {
  return page.evaluate(async () => (await fetch('/cart.js', { credentials: 'same-origin' })).json());
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-IN' });
  const page = await context.newPage();
  const out = {};

  await page.goto('https://ginimini.com/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.evaluate(async () => {
    await fetch('/cart/clear.js', { method: 'POST', credentials: 'same-origin' });
  });
  await page.goto(PRODUCT, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(3500);
  const added = await page.evaluate(() => {
    const form = document.querySelector('form[action*="/cart/add"]');
    const btn = form && form.querySelector('button[name="add"]');
    if (!btn) return false;
    btn.scrollIntoView({ block: 'center' });
    btn.click();
    return true;
  });
  await page.waitForTimeout(2500);
  await page.goto('https://ginimini.com/cart', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(2500);
  let state = await cart(page);
  out.afterAdd = {
    added,
    itemCount: state.item_count,
    total: state.total_price,
    titles: state.items.map((i) => i.product_title),
    discounts: state.cart_level_discount_applications,
  };
  await page.screenshot({ path: path.join(SHOTS, 'android-coupon-cart-before.png') });

  const qty = page.locator('cart-items input.quantity__input, input.quantity__input').first();
  await qty.click({ clickCount: 3 });
  await qty.fill('2');
  await qty.dispatchEvent('change');
  await page.waitForTimeout(3000);
  state = await cart(page);
  out.qtyInput = {
    itemCount: state.item_count,
    total: state.total_price,
    items: state.items.map((i) => ({ title: i.product_title, qty: i.quantity, line: i.final_line_price, discounts: i.discounts })),
  };
  await page.screenshot({ path: path.join(SHOTS, 'android-qty-input-2.png') });

  // restore to 1 for coupon check on the original tested amount path if possible
  await page.goto('https://ginimini.com/cart', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1500);

  const opener = page.getByText(/coupons? here/i).first();
  if (await opener.count()) await opener.click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(SHOTS, 'android-coupon-modal.png') });

  const couponInput = page.locator('input:visible').filter({ hasNot: page.locator('#email') });
  let filled = false;
  const n = await page.locator('input:visible').count();
  for (let i = 0; i < n; i += 1) {
    const input = page.locator('input:visible').nth(i);
    const id = (await input.getAttribute('id')) || '';
    const name = (await input.getAttribute('name')) || '';
    const ph = (await input.getAttribute('placeholder')) || '';
    if (id === 'Search-In-Modal' || name === 'updates[]' || name === 'q') continue;
    if ((await input.getAttribute('type')) === 'number') continue;
    await input.fill('INVALIDCODE');
    filled = true;
    out.couponField = { id, name, ph };
    break;
  }
  if (filled) {
    const apply = page.getByRole('button', { name: /^apply$/i }).last();
    if (await apply.count()) await apply.click();
    await page.waitForTimeout(2500);
  }
  await page.screenshot({ path: path.join(SHOTS, 'android-invalid-coupon-result.png') });
  state = await cart(page);
  out.invalidCoupon = {
    filled,
    total: state.total_price,
    discounts: state.cart_level_discount_applications,
    body: (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 800),
  };

  const wow = page.getByRole('button', { name: /^apply$/i }).first();
  if (await page.getByText('WOW200').count()) {
    await page.locator('button.coupon__btn').first().click();
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(SHOTS, 'android-wow200-result.png') });
    state = await cart(page);
    out.wow200 = {
      total: state.total_price,
      discounts: state.cart_level_discount_applications,
      body: (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 800),
    };
  }

  fs.writeFileSync(path.join(ROOT, 'coupon-retest.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  await browser.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
