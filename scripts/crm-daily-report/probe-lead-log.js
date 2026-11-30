#!/usr/bin/env node
/**
 * Headed deep probe of Lead Log — Fresh/Repeated count section.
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
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true });
}

async function login(page, config) {
  await page.goto(config.crm.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('input[type="email"], input[name="email"], input[name="username"], input[type="text"]').first().fill(config.crm.username);
  await page.locator('input[type="password"]').first().fill(config.crm.password);
  await page.locator('button[type="submit"], input[type="submit"], button:has-text("Login"), button:has-text("Log In")').first().click();
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await sleep(1500);
}

async function main() {
  const config = loadConfig();
  const artifactDir = path.join(config.artifactDir, `leadlog-${istDateKey()}-${Date.now()}`);
  ensureDir(artifactDir);
  const logger = createLogger(config.logDir);

  const browser = await chromium.launch({
    headless: false,
    channel: 'chrome',
    slowMo: 200,
    args: ['--start-maximized'],
  });
  const context = await browser.newContext({ viewport: null, ignoreHTTPSErrors: true });
  const page = await context.newPage();

  try {
    await login(page, config);
    await page.goto('https://newcrm.classmonitor.com/admin/lead/log', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await sleep(2000);
    await shot(page, artifactDir, '01-lead-log');

    const detail = await page.evaluate(() => {
      const isVisible = (el) => {
        const s = window.getComputedStyle(el);
        return s.display !== 'none' && s.visibility !== 'hidden';
      };

      const allInputs = Array.from(document.querySelectorAll('input, select, button, a, label, textarea'))
        .filter(isVisible)
        .map((el) => ({
          tag: el.tagName.toLowerCase(),
          type: el.type || '',
          name: el.name || '',
          id: el.id || '',
          className: String(el.className || '').slice(0, 120),
          placeholder: el.placeholder || '',
          value: (el.value || '').slice(0, 80),
          text: (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 100),
        }));

      const freshIdx = allInputs.findIndex((x) => /fresh|repeated|lead count/i.test(JSON.stringify(x)));

      // Grab HTML around "Lead Count (Fresh/Repeated)"
      const walkerText = document.body.innerText;
      const idx = walkerText.indexOf('Lead Count');
      const snippet = idx >= 0 ? walkerText.slice(Math.max(0, idx - 200), idx + 800) : '';

      // Find container near that heading
      let heading = null;
      for (const el of Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,div,span,label,strong,b,p'))) {
        const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
        if (/Lead Count\s*\(Fresh\s*\/\s*Repeated\)/i.test(t) || /Lead Count \(Fresh\/Repeated\)/i.test(t)) {
          heading = el;
          break;
        }
      }

      let sectionHtml = '';
      let sectionText = '';
      if (heading) {
        const root = heading.closest('.card, .box, .panel, .row, form, section, .content') || heading.parentElement;
        sectionHtml = (root && root.outerHTML || '').slice(0, 15000);
        sectionText = (root && root.innerText || '').replace(/\s+/g, '\n').slice(0, 3000);
      }

      // DataTables info / totals
      const infos = Array.from(document.querySelectorAll('.dataTables_info, #fresh_count, #repeat_count, #repeated_count, [id*="fresh" i], [id*="repeat" i], [id*="count" i]'))
        .map((el) => ({
          id: el.id,
          className: String(el.className || '').slice(0, 80),
          text: (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200),
        }))
        .slice(0, 50);

      return {
        title: document.title,
        url: location.href,
        snippet,
        inputCount: allInputs.length,
        relevantInputs: allInputs.filter((x) =>
          /date|from|to|fresh|repeat|count|search|filter|source|show/i.test(
            `${x.name} ${x.id} ${x.placeholder} ${x.text} ${x.className}`
          )
        ),
        infos,
        sectionText,
        sectionHtmlPreview: sectionHtml.slice(0, 8000),
        freshIdx,
      };
    });

    fs.writeFileSync(path.join(artifactDir, 'leadlog-detail.json'), JSON.stringify(detail, null, 2));
    logger.info('Lead log detail captured', {
      url: detail.url,
      snippet: detail.snippet,
      relevantInputs: detail.relevantInputs,
      infos: detail.infos,
      sectionText: detail.sectionText,
    });

    // Try clicking / focusing elements labeled for count search
    const countButtons = page.locator('button, input[type="submit"], a').filter({ hasText: /search|count|filter|go|submit/i });
    const btnCount = await countButtons.count();
    logger.info('Potential action buttons', { btnCount });

    // Dump all date inputs specifically
    const dateFields = page.locator('input[type="date"], input[name*="date" i], input[id*="date" i], input[placeholder*="date" i], input.datepicker, input.hasDatepicker, input[name*="from" i], input[name*="to" i]');
    const dateCount = await dateFields.count();
    const dateMeta = [];
    for (let i = 0; i < dateCount; i++) {
      const el = dateFields.nth(i);
      dateMeta.push({
        i,
        name: await el.getAttribute('name'),
        id: await el.getAttribute('id'),
        placeholder: await el.getAttribute('placeholder'),
        value: await el.inputValue().catch(() => ''),
        visible: await el.isVisible().catch(() => false),
      });
    }
    logger.info('Date-like fields', { dateMeta });

    // Scroll to Lead Count section if present
    await page.getByText(/Lead Count\s*\(Fresh\s*\/\s*Repeated\)/i).first().scrollIntoViewIfNeeded().catch(() => {});
    await shot(page, artifactDir, '02-lead-count-section');

    // Capture options near that section
    const htmlPath = path.join(artifactDir, 'leadlog.html');
    fs.writeFileSync(htmlPath, await page.content(), 'utf8');

    console.log('LEADLOG_PROBE_COMPLETE', artifactDir);
    console.log('SNIPPET:\n', detail.snippet);
    console.log('SECTION TEXT:\n', detail.sectionText);
    await sleep(5000);
  } catch (e) {
    console.error('FAILED', e.message);
    await shot(page, artifactDir, 'error').catch(() => {});
    process.exitCode = 1;
    await sleep(5000);
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

main();
