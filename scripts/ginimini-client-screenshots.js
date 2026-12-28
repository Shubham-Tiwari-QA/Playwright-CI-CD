const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'reports', 'ginimini-client-screenshots');
fs.mkdirSync(OUT, { recursive: true });

async function closePopups(page) {
  for (const sel of ['text=No, thanks', 'text=No thanks', 'button[aria-label="Close"]', '.klaviyo-close-form']) {
    try {
      const loc = page.locator(sel).first();
      if (await loc.isVisible({ timeout: 500 })) await loc.click({ timeout: 1000 });
    } catch (_) {}
  }
}

async function shot(page, file) {
  await closePopups(page);
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT, file), fullPage: false });
  console.log('SAVED', file, page.url());
}

async function visit(page, url) {
  const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(3500);
  await closePopups(page);
  return resp;
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-IN' });
  const page = await context.newPage();
  const log = [];

  await visit(page, 'https://ginimini.com/products/the-unspeakable-a-taboo-charade-game');
  await shot(page, '02-product.png');
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button, input[type=submit]')].find((el) =>
      /add to cart/i.test((el.innerText || el.value || '').trim())
    );
    if (btn) btn.scrollIntoView({ block: 'center' });
    else window.scrollBy(0, 800);
  });
  await page.waitForTimeout(800);
  await shot(page, '02-product-add-to-cart.png');

  let added = false;
  try {
    const addBtn = page.getByRole('button', { name: /add to cart/i }).first();
    await addBtn.click({ timeout: 8000 });
    added = true;
    await page.waitForTimeout(2500);
    await shot(page, '02b-after-add-to-cart.png');
  } catch (e) {
    console.log('ADD_CLICK_FAIL', e.message);
    added = await page.evaluate(async () => {
      const form = document.querySelector('form[action*="/cart/add"]');
      const idInput = form && form.querySelector('[name="id"]');
      if (!idInput) return false;
      const res = await fetch('/cart/add.js', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: Number(idInput.value), quantity: 1 }),
      });
      return res.ok;
    });
    console.log('AJAX_ADD', added);
  }

  await visit(page, 'https://ginimini.com/cart');
  await shot(page, '03-cart.png');
  await page.evaluate(() => window.scrollTo(0, 280));
  await shot(page, '03-cart-pricing.png');

  let checkoutOpened = false;
  try {
    const checkoutBtn = page.getByRole('button', { name: /checkout/i }).first();
    await checkoutBtn.click({ timeout: 8000 });
    await page.waitForTimeout(3000);
    checkoutOpened = /checkout/i.test(page.url());
    await shot(page, '04-checkout-early.png');
    await page.waitForTimeout(7000);
    await shot(page, '04-checkout.png');
  } catch (e) {
    console.log('CHECKOUT_FAIL', e.message);
  }

  const extra = [
    ['05-all-products.png', 'https://ginimini.com/collections/all-product'],
    ['06-new-launches.png', 'https://ginimini.com/collections/seasons-new-launches'],
    ['07-bulk-gifting.png', 'https://ginimini.com/collections/bulk-giftings'],
    ['08-about.png', 'https://ginimini.com/pages/about'],
    ['09-return-gifts.png', 'https://ginimini.com/pages/return-gifts'],
    ['10-terms.png', 'https://ginimini.com/policies/terms-of-service'],
  ];
  for (const [file, url] of extra) {
    const resp = await visit(page, url);
    await shot(page, file);
    log.push({ file, url, http: resp ? resp.status() : 0, title: await page.title() });
  }

  fs.writeFileSync(
    path.join(OUT, 'capture-log.json'),
    JSON.stringify({ added, checkoutOpened, checkoutUrl: page.url(), log }, null, 2)
  );
  console.log(JSON.stringify({ added, checkoutOpened, finalUrl: page.url() }));
  await browser.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
