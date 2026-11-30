#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { loadConfig } = require('./config');
const { ensureDir, istDateKey } = require('./logger');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function login(page, config) {
  await page.goto(config.crm.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('input[type="email"], input[name="email"], input[type="text"]').first().fill(config.crm.username);
  await page.locator('input[type="password"]').first().fill(config.crm.password);
  await page.locator('button[type="submit"], button:has-text("Login"), button:has-text("Log In")').first().click();
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await sleep(1500);
}

async function main() {
  const config = loadConfig();
  const dir = path.join(config.artifactDir, `dist-probe-${istDateKey()}-${Date.now()}`);
  ensureDir(dir);

  const browser = await chromium.launch({ headless: false, channel: 'chrome', slowMo: 150, args: ['--start-maximized'] });
  const context = await browser.newContext({ viewport: null, ignoreHTTPSErrors: true });
  const page = await context.newPage();

  await login(page, config);
  await page.goto('https://newcrm.classmonitor.com/admin/lead/distribution?assigntype=fresh', {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await sleep(2000);
  await page.screenshot({ path: path.join(dir, 'fresh-page.png'), fullPage: true });

  const detail = await page.evaluate(() => {
    const isVisible = (el) => {
      const s = window.getComputedStyle(el);
      return s.display !== 'none' && s.visibility !== 'hidden' && !!el.offsetParent;
    };

    const inputs = Array.from(document.querySelectorAll('input, select, button, a'))
      .filter(isVisible)
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        type: el.type || '',
        name: el.name || '',
        id: el.id || '',
        href: el.getAttribute('href') || '',
        placeholder: el.placeholder || '',
        value: (el.value || '').slice(0, 80),
        text: (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 100),
        min: el.getAttribute('min') || '',
        max: el.getAttribute('max') || '',
        className: String(el.className || '').slice(0, 100),
      }));

    const interesting = inputs.filter((x) =>
      /fresh|repeat|date|from|to|apply|clear|count|assign/i.test(
        `${x.name} ${x.id} ${x.placeholder} ${x.text} ${x.href} ${x.className}`
      )
    );

    const body = document.body.innerText;
    const countLines = body
      .split(/\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter((l) => /total lead count|fresh|repeat|showing|results/i.test(l))
      .slice(0, 40);

    return {
      url: location.href,
      title: document.title,
      interesting,
      countLines,
      htmlSnippet: document.body.innerHTML.slice(0, 50000),
    };
  });

  fs.writeFileSync(path.join(dir, 'detail.json'), JSON.stringify({
    url: detail.url,
    title: detail.title,
    interesting: detail.interesting,
    countLines: detail.countLines,
  }, null, 2));
  fs.writeFileSync(path.join(dir, 'page.html'), detail.htmlSnippet, 'utf8');
  console.log(JSON.stringify({ url: detail.url, interesting: detail.interesting, countLines: detail.countLines }, null, 2));
  console.log('DIR', dir);
  await sleep(5000);
  await context.close();
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
