const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

process.env.USER_PREF_TARGET = 'prod';
const { loadUserPreferenceConfig } = require('../../test-data/userPreference');
const { loadDevCrmSaleConfig } = require('../../test-data/devcrmSale');

const OUT = path.join(__dirname, '..', '..', 'artifacts', 'demo-conversion-live');
const BASE = 'https://classmonitor.com';
fs.mkdirSync(OUT, { recursive: true });
const cfg = loadUserPreferenceConfig();

async function launch() { return chromium.launch({ channel: 'chrome', headless: true }); }
async function newPage(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, ignoreHTTPSErrors: true, ...(cfg.httpCredentials ? { httpCredentials: cfg.httpCredentials } : {}) });
  return ctx.newPage();
}
async function go(page, url) {
  const target = url.startsWith('http') ? url : BASE + url;
  await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 120000 }).catch(async (e) => {
    if (!/ERR_ABORTED/.test(e.message)) throw e;
    await page.waitForTimeout(3000);
    await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 120000 });
  });
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
}
async function openAdmin(browser) {
  const page = await newPage(browser);
  await page.goto(`${BASE}/learn/admin/login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.getByRole('textbox', { name: 'E-Mail Address' }).fill(cfg.adminEmail);
  await page.getByRole('textbox', { name: 'Password' }).fill(cfg.adminPassword);
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  if (/login/.test(page.url())) throw new Error('Live admin login failed');
  return page;
}

const RANGE = encodeURIComponent(process.env.DEMO_RANGE || 'September 1, 2026 - December 31, 2026');
async function readDemos(page, query = '') {
  await go(page, `/learn/admin/live_class/demos?status=all&show=500&filter=${RANGE}${query ? `&${query}` : ''}`);
  return page.evaluate(() => [...document.querySelectorAll('.open-demo-details')].map((a) => {
    const d = JSON.parse(a.getAttribute('data-demo'));
    return {
      id: d.id, cc: d.country_code, phone: String(d.user_mobile), name: d.parent_name, pkg: d.package_id, pkgName: d.resolved_package || d.package?.package_name,
      teacherId: d.teacher_id, teacher: d.teacher?.name, agent: d.executive, agentId: d.executive_id, status: d.demo_status,
      sched: d.schedule_datetime, created: d.created_at, converted: d.demo_converted, convertedAt: d.demo_converted_at,
      sub: d.subscription_id, order: d.order_id, slot: d.selected_slot, updated: d.updated_at,
    };
  }));
}

async function readRequests(page, search = '', start = '2026-12-28', end = '2026-12-28') {
  await go(page, `/learn/admin/subscriptionsRequests?startDate=${start}&endDate=${end}&search=${encodeURIComponent(search)}`);
  return page.evaluate(() => {
    const table = document.querySelector('table');
    const heads = [...table.querySelectorAll('thead th')].map((h) => h.innerText.replace(/\s+/g, ' ').trim());
    return [...table.tBodies[0].children].filter((r) => r.children.length > 10).map((r) => {
      const row = {};
      [...r.children].forEach((td, j) => { row[heads[j] || j] = td.innerText.replace(/\s+/g, ' ').trim(); });
      const target = r.children[0].querySelector('[data-target]')?.getAttribute('data-target');
      const box = target ? document.querySelector(target) : null;
      const packages = box ? [...box.querySelectorAll('tr')].map((x) => [...x.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean)).filter((c) => /^\d+$/.test(c[0] || '')).map((c) => c[1]) : [];
      const sub = r.querySelector('[data-subid],[data-sub-id]');
      return { id: sub ? (sub.getAttribute('data-subid') || sub.getAttribute('data-sub-id')) : '', phone: row['Parent Number'], name: row['Parent Name'], at: row['Requested At'], agent: row.Agent, order: row.Order, packages };
    });
  });
}

function crmConfig(base, overrides = {}) {
  return { ...loadDevCrmSaleConfig(), baseUrl: base, email: process.env.CRM_USERNAME, password: process.env.CRM_PASSWORD, ...overrides };
}
function save(name, data) { fs.writeFileSync(path.join(OUT, name), typeof data === 'string' ? data : JSON.stringify(data, null, 1)); }
function load(name, d) { try { return JSON.parse(fs.readFileSync(path.join(OUT, name), 'utf8')); } catch { return d; } }

module.exports = { OUT, BASE, cfg, launch, newPage, go, openAdmin, readDemos, readRequests, crmConfig, save, load };
