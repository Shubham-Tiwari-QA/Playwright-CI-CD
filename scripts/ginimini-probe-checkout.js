const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'reports', 'ginimini-full-qa', 'probe');
fs.mkdirSync(OUT, { recursive: true });

async function closePopups(page) {
  for (const sel of ['text=No, thanks', 'text=No thanks', 'button[aria-label="Close"]', '.klaviyo-close-form', '[aria-label="Close dialog"]']) {
    try {
      const loc = page.locator(sel).first();
      if (await loc.isVisible({ timeout: 400 })) await loc.click({ timeout: 800 });
    } catch (_) {}
  }
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-IN' });
  const page = await context.newPage();
  await page.goto('https://ginimini.com/products/the-unspeakable-a-taboo-charade-game', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(4000);
  await closePopups(page);
  const product = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('button, input[type=submit], a')].slice(0, 80).map((el) => ({
      tag: el.tagName,
      type: el.getAttribute('type'),
      name: el.getAttribute('name'),
      id: el.id,
      cls: el.className && String(el.className).slice(0, 80),
      text: (el.innerText || el.value || '').trim().slice(0, 80),
    }));
    return {
      title: document.title,
      h1: document.querySelector('h1')?.innerText || '',
      price: document.body.innerText.match(/Rs\.?\s?[\d,.]+/g)?.slice(0, 8) || [],
      buttons,
    };
  });
  fs.writeFileSync(path.join(OUT, 'product-controls.json'), JSON.stringify(product, null, 2));
  await page.screenshot({ path: path.join(OUT, 'product.png') });

  const add = page.getByRole('button', { name: /add to cart/i }).first();
  if (await add.count()) {
    await add.scrollIntoViewIfNeeded();
    await add.click({ timeout: 8000 });
    await page.waitForTimeout(2500);
  }
  await page.screenshot({ path: path.join(OUT, 'after-add.png') });
  await page.goto('https://ginimini.com/cart', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(3000);
  await closePopups(page);
  const cart = await page.evaluate(() => ({
    url: location.href,
    text: document.body.innerText.slice(0, 2500),
    inputs: [...document.querySelectorAll('input')].map((el) => ({ name: el.name, id: el.id, type: el.type, placeholder: el.placeholder })),
    buttons: [...document.querySelectorAll('button, a, input[type=submit]')].map((el) => (el.innerText || el.value || '').trim()).filter(Boolean).slice(0, 40),
  }));
  fs.writeFileSync(path.join(OUT, 'cart.json'), JSON.stringify(cart, null, 2));
  await page.screenshot({ path: path.join(OUT, 'cart.png') });

  const checkoutBtn = page.getByRole('button', { name: /^checkout$/i }).first();
  if (await checkoutBtn.count()) {
    await checkoutBtn.click();
  } else {
    const link = page.locator('a[href*="checkout"], button[name="checkout"]').first();
    if (await link.count()) await link.click();
  }
  await page.waitForTimeout(6000);
  const checkout = await page.evaluate(() => ({
    url: location.href,
    title: document.title,
    text: document.body.innerText.slice(0, 3000),
    inputs: [...document.querySelectorAll('input, select')].map((el) => ({
      tag: el.tagName, name: el.name, id: el.id, type: el.type, placeholder: el.placeholder, autocomplete: el.autocomplete,
    })),
  }));
  fs.writeFileSync(path.join(OUT, 'checkout.json'), JSON.stringify(checkout, null, 2));
  await page.screenshot({ path: path.join(OUT, 'checkout.png') });
  console.log('PROBE', checkout.url);
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
