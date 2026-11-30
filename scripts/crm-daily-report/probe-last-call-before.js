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
  const dir = path.join(config.artifactDir, `lastcall-${istDateKey()}-${Date.now()}`);
  ensureDir(dir);
  const browser = await chromium.launch({ headless: false, channel: 'chrome', slowMo: 150, args: ['--start-maximized'] });
  const page = await (await browser.newContext({ viewport: null, ignoreHTTPSErrors: true })).newPage();
  await login(page, config);
  await page.goto('https://newcrm.classmonitor.com/admin/lead/distribution?assigntype=repeat', {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForLoadState('networkidle', { timeout: 90000 }).catch(() => {});
  await sleep(2500);
  await page.screenshot({ path: path.join(dir, '01-repeat.png'), fullPage: true });

  const detail = await page.evaluate(() => {
    const isVisible = (el) => {
      const s = window.getComputedStyle(el);
      return s.display !== 'none' && s.visibility !== 'hidden' && !!el.offsetParent;
    };
    const all = Array.from(document.querySelectorAll('input, select, button, label, a, span, div'))
      .filter(isVisible)
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        id: el.id || '',
        name: el.name || '',
        type: el.type || '',
        placeholder: el.placeholder || '',
        value: String(el.value || '').slice(0, 80),
        text: (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 100),
        className: String(el.className || '').slice(0, 80),
      }))
      .filter((x) =>
        /last call|assign before|call before|date|range|apply|clear|filter|repeat|fresh|total lead/i.test(
          `${x.id} ${x.name} ${x.placeholder} ${x.text} ${x.className}`
        )
      )
      .slice(0, 100);

    const scripts = Array.from(document.scripts)
      .map((s) => s.textContent || '')
      .filter((t) => /distLastCallBefore|Last Call|leadsrange|daterangepicker/i.test(t))
      .map((t) => t.slice(0, 6000));

    return {
      url: location.href,
      hasLastCall: !!document.querySelector('#distLastCallBefore'),
      hasAssignBefore: !!document.querySelector('#distAssignBefore'),
      all,
      scripts,
      bodySample: (document.body.innerText || '').slice(0, 2500),
    };
  });

  fs.writeFileSync(path.join(dir, 'detail.json'), JSON.stringify({
    url: detail.url,
    hasLastCall: detail.hasLastCall,
    hasAssignBefore: detail.hasAssignBefore,
    all: detail.all,
    scripts: detail.scripts,
    bodySample: detail.bodySample,
  }, null, 2));

  // Try clicking anything that looks like Last Call Before
  const lastCall = page.locator('#distLastCallBefore, input[placeholder*="Last Call" i], input[name*="LastCall" i], text=Last Call Before').first();
  if (await lastCall.count()) {
    await lastCall.click({ timeout: 10000 }).catch(() => {});
    await sleep(1000);
    await page.screenshot({ path: path.join(dir, '02-last-call-open.png'), fullPage: true });
  }

  console.log(JSON.stringify({
    url: detail.url,
    hasLastCall: detail.hasLastCall,
    hasAssignBefore: detail.hasAssignBefore,
    interesting: detail.all.slice(0, 40),
    scriptsFound: detail.scripts.length,
  }, null, 2));
  console.log('DIR', dir);
  await sleep(5000);
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
