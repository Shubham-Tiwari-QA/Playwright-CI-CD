const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { loadStagelearnOrderConfig } = require('../../test-data/stagelearnOrder');

const OUT = path.join(__dirname, '..', '..', 'artifacts', 'demo-conversion');
const BASE = 'https://stagelearn.classmonitor.com';
fs.mkdirSync(OUT, { recursive: true });

async function openAdmin() {
  const c = loadStagelearnOrderConfig();
  const browser = await chromium.launch({ channel: c.browserChannel, headless: true });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await context.newPage();
  await page.goto(c.loginUrl, { waitUntil: 'domcontentloaded' });
  await page.getByRole('textbox', { name: 'E-Mail Address' }).fill(c.email);
  await page.getByRole('textbox', { name: 'Password' }).fill(c.password);
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  return { browser, context, page };
}

async function go(page, url) {
  await page.goto(url.startsWith('http') ? url : BASE + url, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
}

const RANGE = encodeURIComponent(process.env.DEMO_RANGE || 'September 1, 2026 - December 31, 2026');
async function readDemos(page, query = 'status=all&show=500') {
  await go(page, `/learn/admin/live_class/demos?${query}&filter=${RANGE}`);
  return page.evaluate(() => {
    const table = document.querySelector('table');
    const heads = [...table.querySelectorAll('thead th')].map((h) => h.innerText.replace(/\s+/g, ' ').trim());
    return [...table.querySelectorAll('tbody tr')].filter((r) => r.children.length > 5).map((r) => {
      const row = { trId: r.id };
      [...r.children].forEach((td, i) => { row[heads[i] || i] = td.innerText.replace(/\s+/g, ' ').trim(); });
      const el = r.querySelector('.open-demo-details');
      if (el) {
        try {
          const d = JSON.parse(el.getAttribute('data-demo'));
          const keep = {};
          for (const [k, v] of Object.entries(d)) if (v === null || typeof v !== 'object') keep[k] = v;
          keep.pkg = d.package ? { id: d.package.id, name: d.package.package_name } : null;
          keep.slot = d.demo_slot ? { id: d.demo_slot.id, package_id: d.demo_slot.package_id, start: d.demo_slot.start_time || d.demo_slot.slot_datetime } : null;
          row.demo = keep;
        } catch (e) { row.demoErr = e.message; }
      }
      row.actions = [...r.querySelectorAll('a,button,select')].map((a) => `${a.className}|${a.innerText.trim().slice(0, 20)}|${a.getAttribute('href') || ''}`).filter((x) => x.length > 3).slice(0, 15);
      return row;
    });
  });
}

async function readRequests(page, start = '2026-11-01', end = '2026-12-28', search = '') {
  const all = [];
  let url = `/learn/admin/subscriptionsRequests?startDate=${start}&endDate=${end}&search=${encodeURIComponent(search)}`;
  for (let i = 0; i < 30 && url; i += 1) {
    await go(page, url);
    const res = await page.evaluate(() => {
      const table = document.querySelector('table');
      const heads = [...table.querySelectorAll('thead th')].map((h) => h.innerText.replace(/\s+/g, ' ').trim());
      const rows = [...table.tBodies[0].children].filter((r) => r.children.length > 10).map((r) => {
        const row = {};
        [...r.children].forEach((td, j) => { row[heads[j] || j] = td.innerText.replace(/\s+/g, ' ').trim(); });
        const pk = r.children[0];
        const target = pk.querySelector('[data-target]')?.getAttribute('data-target');
        const box = target ? document.querySelector(target) : null;
        row.packages = box ? [...box.querySelectorAll('tr')].map((x) => [...x.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim())).filter((c) => /^\d+$/.test(c[0] || '') || /^\d+$/.test(c[1] || '')).map((c) => c.filter(Boolean)[1]) : [];
        const sub = r.querySelector('[data-subid],[data-sub-id]');
        row.subId = sub ? (sub.getAttribute('data-subid') || sub.getAttribute('data-sub-id')) : '';
        const det = r.querySelector('.see-details-btn');
        row.pNumber = det ? det.getAttribute('data-pnumber') : '';
        return row;
      });
      const next = document.querySelector('a[rel=next]');
      return { rows, next: next ? next.href : '' };
    });
    all.push(...res.rows);
    url = res.next;
  }
  return all;
}

function devCrmConfig(overrides = {}) {
  const { loadDevCrmSaleConfig } = require('../../test-data/devcrmSale');
  return {
    ...loadDevCrmSaleConfig(),
    baseUrl: 'https://devcrm.classmonitor.com',
    password: process.env.LEAD_DIST_PASSWORD || process.env.DEVCRM_LOGIN_PASSWORD,
    ...overrides,
  };
}

function save(name, data) { fs.writeFileSync(path.join(OUT, name), typeof data === 'string' ? data : JSON.stringify(data, null, 1)); }

module.exports = { OUT, BASE, openAdmin, go, readDemos, readRequests, devCrmConfig, save };
