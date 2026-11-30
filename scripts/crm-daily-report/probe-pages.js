#!/usr/bin/env node
/**
 * Headed probe: after login, visit lead-related pages and dump Fresh/Repeat clues.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { loadConfig } = require('./config');
const { ensureDir, istDateKey, createLogger } = require('./logger');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function shot(page, dir, name) {
  const file = path.join(dir, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  return file;
}

async function login(page, config) {
  await page.goto(config.crm.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('input[type="email"], input[name="email"], input[name="username"], input[type="text"]').first().fill(config.crm.username);
  await page.locator('input[type="password"]').first().fill(config.crm.password);
  await page.locator('button[type="submit"], input[type="submit"], button:has-text("Login"), button:has-text("Log In")').first().click();
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await sleep(1500);
  if (await page.locator('input[type="password"]').isVisible().catch(() => false)) {
    throw new Error('Login failed');
  }
}

async function analyzePage(page) {
  return page.evaluate(() => {
    const bodyText = (document.body && document.body.innerText) || '';
    const lines = bodyText
      .split(/\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    const freshRepeatLines = lines.filter((l) => /fresh|repeat/i.test(l)).slice(0, 60);

    const controls = Array.from(
      document.querySelectorAll('a, button, option, label, [role="tab"], select, input, span, div')
    )
      .map((el) => {
        const text = (el.innerText || el.textContent || el.value || el.placeholder || '')
          .replace(/\s+/g, ' ')
          .trim();
        if (!text || text.length > 80) return null;
        if (!/fresh|repeat|lead type|enquiry type|new lead|old lead/i.test(text)) return null;
        return {
          tag: el.tagName.toLowerCase(),
          text,
          href: el.getAttribute('href') || '',
          name: el.getAttribute('name') || '',
          id: el.id || '',
          type: el.getAttribute('type') || '',
        };
      })
      .filter(Boolean)
      .slice(0, 80);

    const selects = Array.from(document.querySelectorAll('select')).map((sel) => ({
      name: sel.name,
      id: sel.id,
      options: Array.from(sel.options)
        .map((o) => o.textContent.replace(/\s+/g, ' ').trim())
        .filter((t) => /fresh|repeat|all|lead/i.test(t))
        .slice(0, 20),
    })).filter((s) => s.options.length);

    const tables = Array.from(document.querySelectorAll('table')).slice(0, 5).map((t, idx) => ({
      index: idx,
      headers: Array.from(t.querySelectorAll('thead th, tr th'))
        .map((th) => th.innerText.replace(/\s+/g, ' ').trim())
        .slice(0, 20),
      rowCount: t.querySelectorAll('tbody tr').length,
      infoNearby: '',
    }));

    const infoNodes = Array.from(
      document.querySelectorAll('.dataTables_info, .pagination, .card-header, .page-title, h1, h2, h3, .badge')
    )
      .map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 40);

    return {
      title: document.title,
      url: location.href,
      freshRepeatLines,
      controls,
      selects,
      tables,
      infoNodes,
      sampleLines: lines.slice(0, 80),
    };
  });
}

async function main() {
  const config = loadConfig();
  const artifactDir = path.join(config.artifactDir, `probe-${istDateKey()}-${Date.now()}`);
  ensureDir(artifactDir);
  const logger = createLogger(config.logDir);

  const pagesToVisit = [
    { name: 'dashboard', url: 'https://newcrm.classmonitor.com/admin/dashboard' },
    { name: 'my-leads', url: 'https://newcrm.classmonitor.com/admin/lead' },
    { name: 'team-leads', url: 'https://newcrm.classmonitor.com/admin/lead/assigned' },
    { name: 'data-bank', url: 'https://newcrm.classmonitor.com/admin/lead/leadbank' },
    { name: 'followup', url: 'https://newcrm.classmonitor.com/admin/lead/followup' },
    { name: 'lead-log', url: 'https://newcrm.classmonitor.com/admin/lead/log' },
    { name: 'repitch', url: 'https://newcrm.classmonitor.com/admin/lead/repitch/nextkit' },
    { name: 'source-report', url: 'https://newcrm.classmonitor.com/admin/reports/lead-source' },
    { name: 'source-status', url: 'https://newcrm.classmonitor.com/admin/reports/lead-source-bydate' },
    { name: 'lead-disposition', url: 'https://newcrm.classmonitor.com/admin/reports/lead-disposition' },
  ];

  const browser = await chromium.launch({
    headless: false,
    channel: 'chrome',
    slowMo: 150,
    args: ['--start-maximized'],
  });
  const context = await browser.newContext({ viewport: null, ignoreHTTPSErrors: true });
  const page = await context.newPage();

  const report = [];

  try {
    await login(page, config);
    await shot(page, artifactDir, '00-dashboard');

    for (const item of pagesToVisit) {
      logger.info(`Visiting ${item.name}`, { url: item.url });
      await page.goto(item.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
      await sleep(1200);
      await shot(page, artifactDir, item.name);
      const analysis = await analyzePage(page);
      report.push({ name: item.name, ...analysis });
      logger.info(`Analysis ${item.name}`, {
        url: analysis.url,
        freshRepeatLines: analysis.freshRepeatLines,
        controls: analysis.controls,
        selects: analysis.selects,
        infoNodes: analysis.infoNodes.slice(0, 15),
      });
    }

    // Also search page HTML/JS for fresh/repeat route hints from dashboard DOM
    await page.goto('https://newcrm.classmonitor.com/admin/dashboard', { waitUntil: 'domcontentloaded' });
    const hrefHits = await page.evaluate(() =>
      Array.from(document.querySelectorAll('a[href]'))
        .map((a) => ({ text: (a.innerText || '').replace(/\s+/g, ' ').trim(), href: a.href }))
        .filter((x) => /fresh|repeat|leadbank|lead/i.test(x.href + ' ' + x.text))
        .slice(0, 100)
    );
    report.push({ name: 'href-scan', hrefHits });

    const out = path.join(artifactDir, 'probe-report.json');
    fs.writeFileSync(out, JSON.stringify(report, null, 2));
    console.log('PROBE_COMPLETE', out);
    await sleep(3000);
  } catch (e) {
    console.error('PROBE_FAILED', e.message);
    process.exitCode = 1;
    await sleep(5000);
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

main();
