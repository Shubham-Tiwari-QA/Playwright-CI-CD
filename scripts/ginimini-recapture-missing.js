const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'reports', 'ginimini-client-screenshots');

async function closePopups(page) {
  for (const sel of ['text=No, thanks', 'text=No thanks', 'button[aria-label="Close"]']) {
    try {
      const loc = page.locator(sel).first();
      if (await loc.isVisible({ timeout: 400 })) await loc.click({ timeout: 800 });
    } catch (_) {}
  }
}

async function visitShot(page, url, file) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(4500);
  await closePopups(page);
  const dest = path.join(OUT, file);
  await page.screenshot({ path: dest, fullPage: false });
  const buf = fs.readFileSync(dest);
  console.log('SAVED', file, buf.length, buf[0], buf[1], page.url(), await page.title());
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-IN' });
  const page = await context.newPage();
  await visitShot(page, 'https://ginimini.com/products/the-unspeakable-a-taboo-charade-game', '02-product.png');
  await visitShot(page, 'https://ginimini.com/collections/bulk-giftings', '07-bulk-gifting.png');
  await visitShot(page, 'https://ginimini.com/pages/about', '08-about.png');
  await visitShot(page, 'https://ginimini.com/pages/return-gifts', '09-return-gifts.png');
  await visitShot(page, 'https://ginimini.com/policies/terms-of-service', '10-terms.png');
  await visitShot(page, 'https://ginimini.com/', '01-homepage.png');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
