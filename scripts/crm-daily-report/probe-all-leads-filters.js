#!/usr/bin/env node
/**
 * Probe every Leads submenu page on CRM2: inventory filters + apply 1–2 filters each.
 * Usage: node scripts/crm-daily-report/probe-all-leads-filters.js
 * Override: CRM_PROBE_BASE=https://crm2.classmonitor.com
 */
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('./config');
const { launchCrmBrowser, newCrmContext } = require('./browser');
const { ensureDir, createLogger } = require('./logger');

const BASE = (process.env.CRM_PROBE_BASE || 'https://crm2.classmonitor.com').replace(/\/$/, '');

const PAGES = [
  { name: 'Data Bank', path: '/admin/lead/leadbank?show=20' },
  { name: 'My Leads', path: '/admin/lead?show=20' },
  { name: 'Team Leads', path: '/admin/lead/assigned?show=20' },
  { name: 'Recent Visitors', path: '/admin/lead/leadVisits?visit=true&show=20' },
  { name: 'Followup', path: '/admin/lead/followup?show=20' },
  { name: 'Call History', path: '/admin/lead/callhistory' },
  { name: 'Add Lead', path: '/admin/lead/create' },
  { name: 'DND', path: '/admin/dnd' },
  { name: 'Lead Log', path: '/admin/lead/log' },
  { name: 'Repitch Leads', path: '/admin/lead/repitch/nextkit' },
  { name: 'Source Report', path: '/admin/reports/lead-source' },
  { name: 'Source Status(N)', path: '/admin/reports/lead-source-bydate' },
  { name: 'Partial Sales', path: '/admin/sales/partialSales' },
  { name: 'Lead Dispositions', path: '/admin/reports/lead-disposition' },
  { name: 'Call Logs', path: '/admin/dashboard/agent-calls' },
];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function login(page, config) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.getByLabel(/email/i).fill(config.crm.username);
  await page.getByLabel(/password/i).fill(config.crm.password);
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 60000 });
}

function showingText(body) {
  const m = body.match(/Showing[^\n]+/i) || body.match(/No leads found|No .*found|0 results/i);
  return m ? m[0].trim() : null;
}

async function inventoryFilters(page) {
  return page.evaluate(() => {
    const selects = [...document.querySelectorAll('select')].filter((s) => s.offsetParent).map((s) => ({
      id: s.id || null,
      wire: s.getAttribute('wire:model.lazy') || s.getAttribute('wire:model') || null,
      label: (s.getAttribute('aria-label') || s.options[0]?.textContent || s.id || '').trim().slice(0, 60),
      optionCount: s.options.length,
      value: s.value,
    }));
    const inputs = [...document.querySelectorAll('input')].filter((i) => i.offsetParent && i.type !== 'hidden').map((i) => ({
      id: i.id || null,
      type: i.type,
      placeholder: i.placeholder || '',
      wire: i.getAttribute('wire:model.lazy') || i.getAttribute('wire:model.debounce.700ms') || i.getAttribute('wire:model') || null,
    }));
    return { selects, inputs, title: document.title, url: location.href };
  });
}

async function applySelectFilter(page, selectIdOrIndex, value, waitMs = 4000) {
  const before = showingText(await page.locator('body').innerText());
  const sel = typeof selectIdOrIndex === 'string'
    ? page.locator(`#${selectIdOrIndex}`)
    : page.locator('select').nth(selectIdOrIndex);
  if (!(await sel.count())) return { ok: false, reason: 'select missing', before };
  try {
    await sel.selectOption(value, { timeout: 5000 });
    await sel.blur().catch(() => {});
    await sleep(waitMs);
    const after = showingText(await page.locator('body').innerText());
    const err = await page.locator('.sf-exception, .alert-danger').count();
    return {
      ok: err === 0,
      before,
      after,
      changed: before !== after,
      value,
    };
  } catch (e) {
    return { ok: false, reason: String(e.message || e).slice(0, 120), before };
  }
}

async function probePage(page, entry, logger) {
  const url = `${BASE}${entry.path}`;
  logger.info('Visiting', { name: entry.name, url });
  const result = {
    name: entry.name,
    path: entry.path,
    url,
    loadOk: false,
    title: '',
    filters: [],
    tested: [],
    notes: [],
  };

  try {
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await sleep(2500);
    result.title = await page.title();
    const status = resp ? resp.status() : 0;
    if (status >= 500 || /504|503|500|NOT FOUND|Gateway Time-out/i.test(result.title)) {
      result.loadOk = false;
      result.notes.push(`HTTP/title fail: status=${status} title=${result.title}`);
      return result;
    }
    result.loadOk = true;

    const inv = await inventoryFilters(page);
    result.filters = inv.selects.map((s) => s.label || s.id || s.wire).concat(
      inv.inputs.filter((i) => i.placeholder || i.wire).map((i) => i.placeholder || i.id || i.wire)
    );
    result.filterDetail = inv;

    // Skip form-only pages (Add Lead) — just confirm load + fields
    if (/create|add lead/i.test(entry.name) || /\/create/.test(entry.path)) {
      result.notes.push('Form page — load + fields only (no list filter)');
      result.tested.push({ filter: 'page-load', ok: true });
      return result;
    }

    // Prefer common filters by id
    const tryFilters = [
      { id: 'leadphase', value: 'buy_attempt', label: 'Phase=Buy Attempt' },
      { id: 'leadstage', value: 'open', label: 'Status=open' },
      { id: 'leadbucket', value: '1', label: 'Buckets=Domestic' },
      { id: 'leadmove', value: 'unassigned', label: 'Moved=Not Moved' },
      { id: 'demoalign', value: 'yes', label: 'DemoAligned=Yes' },
      { id: 'leadfrequency', value: '1', label: 'Frequency=1' },
      { id: 'followuptype', value: 'today', label: 'Followups=Today' },
    ];

    // Followup page uses a select with All Followups options
    if (/followup/i.test(entry.name)) {
      const fu = page.locator('select').filter({ hasText: /All Followups|Todays Followup/i }).first();
      if (await fu.count()) {
        const before = showingText(await page.locator('body').innerText());
        await fu.selectOption({ label: /Todays Followup|Today/i }).catch(async () => {
          await fu.selectOption('today').catch(() => {});
        });
        await sleep(4000);
        const after = showingText(await page.locator('body').innerText());
        result.tested.push({
          filter: 'Followup type=Today',
          ok: true,
          before,
          after,
          changed: before !== after,
        });
      }
    }

    let testedCount = result.tested.length;
    for (const tf of tryFilters) {
      if (testedCount >= 2) break;
      const el = page.locator(`#${tf.id}`);
      if (!(await el.count())) continue;
      const r = await applySelectFilter(page, tf.id, tf.value);
      result.tested.push({ filter: tf.label, ...r });
      testedCount += 1;
      // reset soft: reload page for clean next filter if needed
      if (testedCount < 2) {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await sleep(2000);
      }
    }

    // If no known ids matched, try first meaningful select (skip show/page-size)
    if (result.tested.length === 0 && inv.selects.length) {
      const candidate = inv.selects.find((s) => s.id !== 'show' && s.optionCount > 1);
      if (candidate) {
        const optValue = await page.evaluate((id) => {
          const s = id ? document.getElementById(id) : null;
          if (!s) return null;
          const opt = [...s.options].find((o) => o.value && o.value !== 'all' && o.value !== '');
          return opt ? opt.value : null;
        }, candidate.id);
        if (optValue) {
          const r = candidate.id
            ? await applySelectFilter(page, candidate.id, optValue)
            : { ok: false, reason: 'no id' };
          result.tested.push({
            filter: `${candidate.label || candidate.id}=${optValue}`,
            ...r,
          });
        }
      }
    }

    if (result.tested.length === 0) {
      result.notes.push('Loaded OK but no applicable list filter found to apply');
      result.tested.push({ filter: 'page-load', ok: true });
    }
  } catch (e) {
    result.loadOk = false;
    result.notes.push(String(e.message || e).slice(0, 200));
  }
  return result;
}

async function main() {
  const config = loadConfig();
  const outDir = path.join(config.artifactDir, 'leads-filter-probe');
  ensureDir(outDir);
  const logger = createLogger(outDir);

  const browser = await launchCrmBrowser({ headed: false });
  const context = await newCrmContext(browser);
  const page = await context.newPage();
  page.setDefaultTimeout(30000);

  await login(page, config);
  logger.info('Logged in', { base: BASE });

  const report = [];
  for (const entry of PAGES) {
    const r = await probePage(page, entry, logger);
    report.push(r);
    logger.info('Page done', {
      name: r.name,
      loadOk: r.loadOk,
      tested: r.tested.length,
      notes: r.notes,
    });
  }

  const outFile = path.join(outDir, `report-${Date.now()}.json`);
  fs.writeFileSync(outFile, JSON.stringify({ base: BASE, at: new Date().toISOString(), report }, null, 2));
  console.log(JSON.stringify({ outFile, summary: report.map((r) => ({
    name: r.name,
    loadOk: r.loadOk,
    filters: r.filters,
    tested: r.tested,
    notes: r.notes,
  })) }, null, 2));

  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
