const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'reports', 'ginimini-full-qa');
const SHOTS = path.join(ROOT, 'screenshots');

async function cart(page) {
  return page.evaluate(async () => {
    const res = await fetch('/cart.js', { credentials: 'same-origin' });
    return res.json();
  });
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-IN' });
  const page = await context.newPage();
  const result = { steps: [] };

  await page.goto('https://ginimini.com/cart', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.evaluate(async () => {
    await fetch('/cart/clear.js', { method: 'POST', credentials: 'same-origin' });
  });
  await page.goto('https://ginimini.com/products/the-unspeakable-a-taboo-charade-game', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button[name="add"]')].find((el) => /add to cart/i.test(el.getAttribute('aria-label') || el.innerText || ''));
    if (btn) {
      btn.scrollIntoView({ block: 'center' });
      btn.click();
    }
  });
  await page.waitForTimeout(2500);
  await page.goto('https://ginimini.com/cart', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(2500);

  const qty = page.locator('input.quantity__input, input[name="updates[]"]').first();
  await qty.fill('2');
  await qty.press('Enter');
  await page.waitForTimeout(3000);
  await page.screenshot({ path: path.join(SHOTS, 'android-qty-input-2.png') });
  let state = await cart(page);
  result.steps.push({
    id: 'qty-input',
    itemCount: state.item_count,
    total: state.total_price,
    items: state.items.map((i) => ({ qty: i.quantity, line: i.final_line_price, discounts: i.discounts })),
  });

  const couponOpen = page.getByText(/there are \d+ coupons? here/i).first();
  if (await couponOpen.count()) await couponOpen.click();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(SHOTS, 'android-coupon-modal.png') });

  const codeInput = page.locator('input[type="text"]').filter({ hasNot: page.locator('#Search-In-Modal') });
  const visibleInputs = [];
  const count = await page.locator('input').count();
  for (let i = 0; i < count; i += 1) {
    const input = page.locator('input').nth(i);
    if (await input.isVisible()) {
      visibleInputs.push({
        i,
        type: await input.getAttribute('type'),
        placeholder: await input.getAttribute('placeholder'),
        id: await input.getAttribute('id'),
      });
    }
  }
  result.visibleInputs = visibleInputs;

  const modalInputs = page.locator('input:visible');
  let filled = false;
  for (let i = 0; i < (await modalInputs.count()); i += 1) {
    const input = modalInputs.nth(i);
    const type = (await input.getAttribute('type')) || 'text';
    const id = (await input.getAttribute('id')) || '';
    if ((type === 'text' || type === 'search') && id !== 'Search-In-Modal') {
      await input.fill('INVALIDCODE');
      filled = true;
      break;
    }
  }
  if (filled) {
    const apply = page.locator('button:has-text("Apply"):visible').last();
    if (await apply.count()) await apply.click();
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(SHOTS, 'android-invalid-coupon-result.png') });
    state = await cart(page);
    result.invalidCoupon = {
      filled,
      total: state.total_price,
      discounts: state.cart_level_discount_applications,
      text: await page.evaluate(() => document.body.innerText.slice(0, 1500)),
    };
  } else {
    result.invalidCoupon = { filled: false, text: await page.evaluate(() => document.body.innerText.slice(0, 1500)) };
  }

  const wowApply = page.locator('button.coupon__btn:visible, button:has-text("Apply"):visible').first();
  if (await wowApply.count()) {
    await wowApply.click();
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(SHOTS, 'android-wow200-result.png') });
    state = await cart(page);
    result.wow200 = {
      total: state.total_price,
      discounts: state.cart_level_discount_applications,
      text: (await page.evaluate(() => document.body.innerText)).slice(0, 1500),
    };
  }

  fs.writeFileSync(path.join(ROOT, 'coupon-qty-followup.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
