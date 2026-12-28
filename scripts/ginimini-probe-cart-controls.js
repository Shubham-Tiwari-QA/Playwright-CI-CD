const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'reports', 'ginimini-full-qa', 'probe');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-IN' });
  const page = await context.newPage();
  await page.goto('https://ginimini.com/products/the-unspeakable-a-taboo-charade-game', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button[name="add"]')].find((el) => el.getBoundingClientRect().width > 0);
    if (btn) btn.click();
  });
  await page.waitForTimeout(2500);
  await page.goto('https://ginimini.com/cart', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(3000);
  const info = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('button, a, quantity-input, input')].map((el) => ({
      tag: el.tagName,
      name: el.getAttribute('name'),
      aria: el.getAttribute('aria-label'),
      cls: String(el.className || '').slice(0, 100),
      text: (el.innerText || el.value || '').trim().slice(0, 80),
      type: el.getAttribute('type'),
    }));
    return buttons.filter((b) => /quant|plus|minus|coupon|discount|increase|decrease|\+|−|-/i.test(JSON.stringify(b)));
  });
  fs.writeFileSync(path.join(OUT, 'cart-controls.json'), JSON.stringify(info, null, 2));
  console.log(JSON.stringify(info, null, 2));
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
