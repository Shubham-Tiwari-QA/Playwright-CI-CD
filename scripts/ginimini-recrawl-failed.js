const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'reports', 'ginimini-full-qa');
const CRAWL = path.join(ROOT, 'crawl');

function slug(url) {
  return url.replace('https://ginimini.com', '').replace(/^\//, '').replace(/[^\w.-]+/g, '_').slice(0, 120) || 'home';
}

async function httpCheck(url) {
  try {
    const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36' } });
    return { status: res.status, finalUrl: res.url };
  } catch (err) {
    return { status: null, error: String(err).slice(0, 180) };
  }
}

(async () => {
  const pages = JSON.parse(fs.readFileSync(path.join(ROOT, 'crawl-pages.json'), 'utf8'));
  const failed = pages.filter((p) => p.status == null || p.error);
  console.log('RECRAWL', failed.length);

  const http = [];
  for (const row of pages) {
    const checked = await httpCheck(row.url);
    http.push({ url: row.url, ...checked });
  }
  fs.writeFileSync(path.join(ROOT, 'http-status.json'), JSON.stringify(http, null, 2));
  console.log('HTTP', http.filter((x) => x.status !== 200).length, 'non-200 of', http.length);

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  let context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-IN' });
  let page = await context.newPage();
  let sinceRestart = 0;
  const recovered = [];

  for (const row of failed) {
    if (sinceRestart >= 12) {
      await context.close();
      context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-IN' });
      page = await context.newPage();
      sinceRestart = 0;
    }
    let status = null;
    let error = '';
    let title = '';
    let h1 = '';
    let finalUrl = row.url;
    try {
      const resp = await page.goto(row.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      status = resp ? resp.status() : null;
      await page.waitForTimeout(900);
      finalUrl = page.url();
      title = await page.title();
      h1 = await page.evaluate(() => document.querySelector('h1')?.innerText?.slice(0, 180) || '');
      const file = `${slug(row.url)}.jpg`;
      await page.screenshot({ path: path.join(CRAWL, file), fullPage: false, type: 'jpeg', quality: 45 });
      row.screenshot = file;
    } catch (err) {
      error = String(err).slice(0, 220);
      try {
        await context.close();
      } catch (_) {}
      context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-IN' });
      page = await context.newPage();
      sinceRestart = 0;
    }
    row.status = status;
    row.error = error;
    row.title = title || row.title;
    row.h1 = h1 || row.h1;
    row.finalUrl = finalUrl;
    recovered.push({ url: row.url, status, error, title });
    sinceRestart += 1;
    console.log('RE', recovered.length, status, row.url);
  }

  fs.writeFileSync(path.join(ROOT, 'crawl-pages.json'), JSON.stringify(pages, null, 2));
  fs.writeFileSync(path.join(ROOT, 'recrawl.json'), JSON.stringify(recovered, null, 2));
  await browser.close();
  console.log('RECRAWL DONE', recovered.filter((x) => x.status === 200).length, '/', recovered.length);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
