const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'reports', 'ginimini-full-qa');
const SHOTS = path.join(ROOT, 'screenshots');
const VARIANT = '47631559131376';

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
  await page.goto('https://ginimini.com/products/the-unspeakable-a-taboo-charade-game', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(3000);
  const clicked = await page.evaluate((variant) => {
    const form = [...document.querySelectorAll('form[action*="/cart/add"]')].find((f) => (f.querySelector('[name="id"]') || {}).value === variant);
    const btn = form && form.querySelector('button[name="add"]');
    if (!btn) return false;
    btn.scrollIntoView({ block: 'center' });
    btn.click();
    return true;
  }, VARIANT);
  await page.waitForTimeout(2500);
  await page.goto('https://ginimini.com/cart', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(2500);
  let state = await cart(page);
  out.added = {
    clicked,
    titles: state.items.map((i) => i.product_title),
    itemCount: state.item_count,
    total: state.total_price,
    original: state.original_total_price,
    discounts: state.cart_level_discount_applications,
    lines: state.items.map((i) => ({ price: i.price, line: i.final_line_price, discounts: i.discounts })),
  };
  await page.screenshot({ path: path.join(SHOTS, 'android-clean-cart.png') });

  const qty = page.locator('input.quantity__input').first();
  await qty.fill('2');
  await qty.dispatchEvent('change');
  await page.waitForTimeout(3000);
  state = await cart(page);
  out.qty2 = {
    itemCount: state.item_count,
    total: state.total_price,
    lines: state.items.map((i) => ({ title: i.product_title, qty: i.quantity, line: i.final_line_price, discounts: i.discounts })),
  };
  await page.screenshot({ path: path.join(SHOTS, 'android-clean-qty2.png') });

  const minus = page.locator('button.quantity__button[name="minus"]').first();
  if (await minus.count()) {
    await minus.click();
    await page.waitForTimeout(2500);
  }
  state = await cart(page);
  out.qtyBack = { itemCount: state.item_count, total: state.total_price };

  const opener = page.getByText(/coupons? here/i).first();
  if (await opener.count()) await opener.click();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(SHOTS, 'android-clean-coupon-modal.png') });
  if (await page.locator('button.coupon__btn').count()) {
    await page.locator('button.coupon__btn').first().click();
    await page.waitForTimeout(2500);
  }
  state = await cart(page);
  out.wow200OnSmallCart = {
    itemCount: state.item_count,
    total: state.total_price,
    discounts: state.cart_level_discount_applications,
    body: (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 700),
  };
  await page.screenshot({ path: path.join(SHOTS, 'android-clean-wow200.png') });

  await page.goto('https://ginimini.com/checkout', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(4000);
  const addDiscount = page.getByText(/add discount/i).first();
  if (await addDiscount.count()) {
    await addDiscount.click();
    await page.waitForTimeout(800);
    const box = page.locator('input[name="reductions"], input[placeholder*="Discount" i], input[aria-label*="Discount" i]').first();
    if (await box.count()) {
      await box.fill('INVALIDCODE');
      const apply = page.getByRole('button', { name: /apply/i }).first();
      if (await apply.count()) await apply.click();
      await page.waitForTimeout(2500);
    }
  }
  await page.screenshot({ path: path.join(SHOTS, 'android-checkout-invalid-discount.png') });
  out.checkoutDiscount = (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 900);

  fs.writeFileSync(path.join(ROOT, 'clean-cart-retest.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  await browser.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
