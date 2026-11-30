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

async function dump(page, label) {
  return page.evaluate((label) => {
    const isVisible = (el) => {
      const s = window.getComputedStyle(el);
      return s.display !== 'none' && s.visibility !== 'hidden' && el.offsetParent !== null;
    };
    const inputs = Array.from(document.querySelectorAll('input, select, button, a'))
      .filter(isVisible)
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        id: el.id,
        name: el.name || '',
        type: el.type || '',
        text: (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 80),
        placeholder: el.placeholder || '',
        value: String(el.value || '').slice(0, 80),
        href: el.getAttribute('href') || '',
      }))
      .filter((x) =>
        /lead|date|range|fresh|repeat|apply|assign|time|filter/i.test(
          `${x.id} ${x.name} ${x.text} ${x.placeholder} ${x.href}`
        )
      );
    const countLines = (document.body.innerText || '')
      .split(/\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter((l) => /total lead count|fresh|repeat|select date|leadsrange/i.test(l))
      .slice(0, 30);
    return {
      label,
      url: location.href,
      title: document.title,
      hasLeadsrange: !!document.querySelector('#leadsrange'),
      leadsrangeDisplay: document.querySelector('#leadsrange')
        ? window.getComputedStyle(document.querySelector('#leadsrange')).display
        : null,
      assigntype: document.querySelector('#assigntype')
        ? document.querySelector('#assigntype').value
        : null,
      inputs,
      countLines,
    };
  }, label);
}

async function main() {
  const config = loadConfig();
  const dir = path.join(config.artifactDir, `repeat-probe-${istDateKey()}-${Date.now()}`);
  ensureDir(dir);
  const browser = await chromium.launch({
    headless: false,
    channel: 'chrome',
    slowMo: 150,
    args: ['--start-maximized'],
  });
  const page = await (await browser.newContext({ viewport: null, ignoreHTTPSErrors: true })).newPage();

  await login(page, config);

  // Fresh baseline
  await page.goto('https://newcrm.classmonitor.com/admin/lead/distribution?assigntype=fresh', {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await sleep(2000);
  await page.screenshot({ path: path.join(dir, 'fresh.png'), fullPage: true });
  const freshDump = await dump(page, 'fresh');

  // Switch via select
  await page.locator('#assigntype').selectOption('repeat');
  await page.locator('#assigntype').evaluate((el) => {
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.blur();
  });
  await sleep(5000);
  await page.screenshot({ path: path.join(dir, 'after-select-repeat.png'), fullPage: true });
  const afterSelect = await dump(page, 'after-select-repeat');

  // Direct URL
  await page.goto('https://newcrm.classmonitor.com/admin/lead/distribution?assigntype=repeat', {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForLoadState('networkidle', { timeout: 90000 }).catch(() => {});
  await sleep(5000);
  await page.screenshot({ path: path.join(dir, 'repeat-url.png'), fullPage: true });
  const repeatUrl = await dump(page, 'repeat-url');

  // Also try waiting longer
  await sleep(10000);
  await page.screenshot({ path: path.join(dir, 'repeat-url-wait.png'), fullPage: true });
  const repeatWait = await dump(page, 'repeat-url-wait');

  const out = { freshDump, afterSelect, repeatUrl, repeatWait };
  fs.writeFileSync(path.join(dir, 'probe.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  console.log('DIR', dir);
  await sleep(8000);
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
