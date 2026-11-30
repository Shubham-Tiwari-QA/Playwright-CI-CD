#!/usr/bin/env node
/**
 * Headed: Repeat Lead → Last Call Before = 23 Nov 2026 (today-7) → Apply carefully → read count.
 * Keeps browser open for verification.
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

async function waitLivewire(page) {
  await page.waitForLoadState('networkidle', { timeout: 90000 }).catch(() => {});
  await sleep(2500);
}

async function readRepeatCount(page) {
  return page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('div.inline-block, div'));
    for (const el of nodes) {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const m = text.match(/^Total Lead Count\s*\((repeat|repeated)\)\s*:\s*([\d,]+)$/i);
      if (m) return { raw: text, count: Number(m[2].replace(/,/g, '')) };
    }
    for (const el of nodes) {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const m = text.match(/Total Lead Count\s*\((repeat|repeated)\)\s*:\s*([\d,]+)/i);
      if (m && text.length < 80) return { raw: text, count: Number(m[2].replace(/,/g, '')) };
    }
    return { raw: '', count: null };
  });
}

async function main() {
  const config = loadConfig();
  const artifactDir = path.join(config.artifactDir, `repeat-23nov-${istDateKey()}-${Date.now()}`);
  ensureDir(artifactDir);
  const logger = createLogger(config.logDir);

  const targetLabel = '23 Nov 2026';

  const browser = await chromium.launch({
    headless: false,
    channel: 'chrome',
    slowMo: 300,
    args: ['--start-maximized'],
  });
  const context = await browser.newContext({ viewport: null, ignoreHTTPSErrors: true });
  const page = await context.newPage();

  try {
    await page.goto(config.crm.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.locator('input[type="email"], input[name="email"], input[type="text"]').first().fill(config.crm.username);
    await page.locator('input[type="password"]').first().fill(config.crm.password);
    await page.locator('button[type="submit"], button:has-text("Login"), button:has-text("Log In")').first().click();
    await waitLivewire(page);
    await shot(page, artifactDir, '01-login');

    await page.goto('https://newcrm.classmonitor.com/admin/lead/distribution?assigntype=repeat', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await waitLivewire(page);
    await page.locator('#distLastCallBefore').waitFor({ state: 'visible', timeout: 30000 });
    await shot(page, artifactDir, '02-repeat-default');

    const before = await readRepeatCount(page);
    logger.info('Before filter', before);

    // Clear Assign Before if it can zero-out results
    const assignBefore = page.locator('#distAssignBefore');
    if (await assignBefore.isVisible().catch(() => false)) {
      const assignVal = await assignBefore.inputValue().catch(() => '');
      logger.info('Assign Before current value', { assignVal });
      if (assignVal) {
        await assignBefore.click();
        await sleep(600);
        const clearBtn = page.locator('.daterangepicker:visible button:has-text("Clear"), .daterangepicker .cancelBtn').last();
        if (await clearBtn.isVisible().catch(() => false)) {
          await clearBtn.click();
          logger.info('Cleared Assign Before');
          await waitLivewire(page);
        } else {
          await page.evaluate(() => {
            const $ = window.jQuery || window.$;
            $('#distAssignBefore').val('');
            if (window.livewire) window.livewire.emit('distAssignBefore', '');
            const picker = $('#distAssignBefore').data('daterangepicker');
            if (picker && picker.hide) picker.hide();
          });
          await page.keyboard.press('Escape').catch(() => {});
          await waitLivewire(page);
        }
        await shot(page, artifactDir, '03-assign-before-cleared');
      }
    }

    // Open Last Call Before and pick 23 Nov 2026 via calendar day click when possible
    logger.info('Setting Last Call Before', { targetLabel });
    const input = page.locator('#distLastCallBefore');
    await input.click();
    await sleep(1000);
    await page.locator('.daterangepicker').first().waitFor({ state: 'visible', timeout: 15000 });
    await shot(page, artifactDir, '04-picker-open');

    // Navigate calendar to Nov 2026 if needed, then click day 23
    const setByCalendar = await page.evaluate((targetLabel) => {
      const $ = window.jQuery || window.$;
      const picker = $('#distLastCallBefore').data('daterangepicker');
      if (!picker || !window.moment) return { ok: false, reason: 'no picker' };
      const day = window.moment(targetLabel, 'D MMM YYYY');
      picker.setStartDate(day);
      picker.setEndDate(day);
      picker.updateView();
      picker.updateCalendars();
      return {
        ok: true,
        start: picker.startDate.format('D MMM YYYY'),
        end: picker.endDate.format('D MMM YYYY'),
        min: picker.minDate ? picker.minDate.format('D MMM YYYY') : null,
        max: picker.maxDate ? picker.maxDate.format('D MMM YYYY') : null,
      };
    }, targetLabel);
    logger.info('Picker set', setByCalendar);
    await sleep(1200);
    await shot(page, artifactDir, '05-picker-23nov-selected');

    // Must click Apply for Livewire to receive distLastCall
    let applied = false;
    const applyBtn = page.locator('.daterangepicker .applyBtn').last();
    // Bring picker to front / ensure shown
    const pickerVisible = await page.locator('.daterangepicker').last().evaluate((el) => {
      const s = window.getComputedStyle(el);
      return s.display !== 'none' && s.visibility !== 'hidden';
    }).catch(() => false);

    if (await applyBtn.count()) {
      await applyBtn.evaluate((b) => {
        b.disabled = false;
        b.removeAttribute('disabled');
        b.style.display = 'inline-block';
        b.style.visibility = 'visible';
        b.style.opacity = '1';
      });
      // Try normal click, then force, then programmatic clickApply
      try {
        await applyBtn.click({ timeout: 5000 });
        applied = true;
        logger.info('Clicked Apply (normal)');
      } catch {
        try {
          await applyBtn.click({ force: true, timeout: 5000 });
          applied = true;
          logger.info('Clicked Apply (force)');
        } catch {
          applied = false;
        }
      }
    }

    if (!applied) {
      logger.warn('UI Apply failed — using picker.clickApply + livewire.emit');
      await page.evaluate((targetLabel) => {
        const $ = window.jQuery || window.$;
        const input = $('#distLastCallBefore');
        const picker = input.data('daterangepicker');
        const day = window.moment(targetLabel, 'D MMM YYYY');
        if (picker) {
          picker.setStartDate(day);
          picker.setEndDate(day);
        }
        input.val(targetLabel);
        if (picker && typeof picker.clickApply === 'function') {
          picker.clickApply();
        } else if (window.livewire) {
          window.livewire.emit('distLastCall', targetLabel);
          if (picker && picker.hide) picker.hide();
        }
      }, targetLabel);
    }

    await page.locator('.daterangepicker:visible').waitFor({ state: 'hidden', timeout: 20000 }).catch(() => {});
    await waitLivewire(page);
    await sleep(3000);

    let value = await input.inputValue();
    logger.info('Last Call Before value', { value });

    // If value not set or count still suspicious, force emit again and wait
    if (value !== targetLabel) {
      logger.warn('Value mismatch — forcing livewire distLastCall', { value, targetLabel });
      await page.evaluate((targetLabel) => {
        const el = document.querySelector('#distLastCallBefore');
        if (el) el.value = targetLabel;
        if (window.livewire) window.livewire.emit('distLastCall', targetLabel);
      }, targetLabel);
      await waitLivewire(page);
      await sleep(3000);
      value = await input.inputValue();
    }

    await shot(page, artifactDir, '06-after-apply');
    let count = await readRepeatCount(page);
    logger.info('Count after Apply', count);

    // Extra settle + re-read
    await sleep(2000);
    count = await readRepeatCount(page);

    // Sum table counts as cross-check
    const tableTotal = await page.evaluate(() => {
      const cells = Array.from(document.querySelectorAll('table tbody tr td'));
      let sum = 0;
      let matched = 0;
      for (const td of cells) {
        const t = (td.textContent || '').trim();
        const m = t.match(/^(\d+)\s*leads?$/i);
        if (m) {
          sum += Number(m[1]);
          matched += 1;
        }
      }
      const footer = (document.body.innerText || '').match(/There is\s+(\d+)\s+leads/i);
      return { sum, matched, footerLeads: footer ? Number(footer[1]) : null };
    });
    logger.info('Table cross-check', tableTotal);

    const summary = {
      lastCallBefore: targetLabel,
      appliedValue: value,
      totalLeadCount: count.count,
      label: count.raw,
      tableTotal,
      evidenceDir: artifactDir,
      url: page.url(),
    };
    fs.writeFileSync(path.join(artifactDir, 'summary.json'), JSON.stringify(summary, null, 2));

    console.log('\n========== RESULT ==========');
    console.log(`Last Call Before: ${value || targetLabel}`);
    console.log(`Repeat Lead Count: ${count.count}`);
    console.log(`Label: ${count.raw}`);
    console.log(`Table sum: ${tableTotal.sum} (footer: ${tableTotal.footerLeads})`);
    console.log(`Evidence: ${artifactDir}`);
    console.log('Browser staying open for verification.\n');

    await new Promise(() => {});
  } catch (e) {
    logger.error('FAILED', { message: e.message, stack: e.stack });
    await shot(page, artifactDir, 'error').catch(() => {});
    console.error('FLOW_FAILED:', e.message);
    await new Promise(() => {});
  }
}

main();
