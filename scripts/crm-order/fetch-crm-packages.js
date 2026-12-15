/**
 * Scrape DEVCRM SALE form package (+ track) options into a local cache.
 *
 * Usage:
 *   node scripts/crm-order/fetch-crm-packages.js
 *
 * Cache:
 *   scripts/crm-order/crm-packages-cache.json
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { loadEnvFile } = require('../../utils/helpers');

const root = path.join(__dirname, '..', '..');
loadEnvFile(path.join(root, '.env'));

const CACHE_PATH = path.join(__dirname, 'crm-packages-cache.json');

function cachePath() {
  return CACHE_PATH;
}

function readPackagesCache() {
  if (!fs.existsSync(CACHE_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
  } catch (_) {
    return null;
  }
}

async function findLeadAcrossTabs(page, base, phone) {
  const digits = String(phone || '').replace(/\D/g, '').slice(-10);
  const tabs = String(process.env.DEVCRM_LEAD_SEARCH_TABS || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const paths = [
    ...tabs,
    '/admin/lead?show=20',
    '/admin/lead/leadbank?show=20',
    '/admin/lead/assigned?show=20',
    '/admin/lead/followup?show=20',
    '/admin/lead/leadVisits?visit=true&show=20',
    '/admin/lead/callhistory',
    '/admin/lead',
  ];
  const seen = new Set();
  const queries = digits
    ? [...new Set([digits, `91${digits}`, String(phone).replace(/\D/g, '')])]
    : [];

  for (const tabPath of paths) {
    const key = tabPath.replace(/\/$/, '') || '/admin/lead';
    if (seen.has(key)) continue;
    seen.add(key);

    await page.goto(`${base}${key}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(900);

    const search = page
      .getByPlaceholder(/Search name or phone/i)
      .or(page.getByRole('textbox', { name: /Search name or phone/i }))
      .or(page.locator('#search:visible'))
      .first();

    if (digits && (await search.isVisible().catch(() => false))) {
      for (const q of queries) {
        await search.fill('');
        await search.fill(q);
        await search.press('Enter');
        await page.waitForTimeout(1500);
        const hit = page
          .locator('table tbody tr')
          .filter({ hasText: new RegExp(digits) })
          .first();
        if (await hit.isVisible().catch(() => false)) {
          const phoneCell = hit
            .locator('td,a,button')
            .filter({ hasText: new RegExp(digits) })
            .first();
          if (await phoneCell.count()) {
            await phoneCell.click({ timeout: 10000 });
          } else {
            await hit.click();
          }
          await page.waitForTimeout(1000);
          return true;
        }
      }
    }

    // Fallback only when no phone configured: first row with a phone.
    if (!digits) {
      const row = page.locator('table tbody tr').first();
      if (await row.isVisible().catch(() => false)) {
        const phoneCell = row.locator('td,a,button').filter({ hasText: /\d{10}/ }).first();
        if (await phoneCell.count()) await phoneCell.click({ timeout: 10000 });
        else await row.click();
        await page.waitForTimeout(1000);
        return true;
      }
    }
  }
  return false;
}

async function openSaleForm(page, base) {
  const phoneRaw = process.env.DEVCRM_LEAD_PHONE || '';
  const opened = await findLeadAcrossTabs(page, base, phoneRaw);
  if (!opened) {
    throw new Error(
      `Lead not found across CRM tabs for DEVCRM_LEAD_PHONE="${phoneRaw}"`
    );
  }

  const callLead = page.getByRole('button', { name: /Call Lead/i });
  await callLead.waitFor({ state: 'visible', timeout: 20000 });
  await callLead.click();
  await page.waitForTimeout(1000);

  const dialog = page
    .locator('.modal.show, .modal[style*="display"], [role="dialog"], .fixed.inset-0, div')
    .filter({ hasText: /Call Duration/i })
    .filter({ hasText: /Lead Status/i })
    .last();
  await dialog.waitFor({ state: 'visible', timeout: 20000 });

  const statusChip = dialog.locator('label').filter({ hasText: /^\s*Sale\s*$/i });
  await statusChip.first().click({ timeout: 15000 });
  await page.waitForTimeout(2000);

  // Confirm package form appeared.
  const pkgSelect = page.locator('select[wire\\:model="packageRows.0.package_id"]');
  await pkgSelect.waitFor({ state: 'visible', timeout: 30000 });
}

async function readSelectOptions(select) {
  return select.locator('option').evaluateAll((os) =>
    os
      .map((o) => ({
        value: String(o.value || '').trim(),
        text: String(o.textContent || '').replace(/\s+/g, ' ').trim(),
      }))
      .filter((o) => o.value !== '')
  );
}

async function readTrackOptions(page) {
  const selects = page.locator('select');
  const count = await selects.count();
  for (let i = 0; i < count; i += 1) {
    const sel = selects.nth(i);
    if (!(await sel.isVisible().catch(() => false))) continue;
    const model = (await sel.getAttribute('wire:model').catch(() => '')) || '';
    const labelHint = await sel.evaluate((el) => {
      const t = (el.textContent || '').toLowerCase();
      return t.includes('track') || t.includes('select track');
    }).catch(() => false);
    if (
      (model.includes('packageRows.0') && model.toLowerCase().includes('track')) ||
      labelHint
    ) {
      return readSelectOptions(sel);
    }
  }
  return [];
}

async function fetchCrmPackages(opts = {}) {
  const base = (
    opts.baseUrl ||
    process.env.DEVCRM_BASE_URL ||
    'https://devcrm.classmonitor.com'
  ).replace(/\/$/, '');
  const email = opts.email || process.env.DEVCRM_LOGIN_EMAIL || process.env.CRM_USERNAME;
  const password =
    opts.password || process.env.DEVCRM_LOGIN_PASSWORD || process.env.CRM_PASSWORD;
  const channel = opts.channel || process.env.DEVCRM_BROWSER_CHANNEL || 'chrome';

  if (!email || !password) {
    throw new Error('DEVCRM_LOGIN_EMAIL / DEVCRM_LOGIN_PASSWORD required to refresh packages');
  }

  const browser = await chromium.launch({
    channel,
    headless: opts.headless !== false,
  });
  const page = await browser.newPage();

  try {
    await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(password);
    await page.getByRole('button', { name: /^Sign in$/i }).click();
    await page.waitForURL(/admin/, { timeout: 30000 });

    await openSaleForm(page, base);

    const pkgSelect = page.locator('select[wire\\:model="packageRows.0.package_id"]');
    await pkgSelect.waitFor({ state: 'visible', timeout: 20000 });
    const packages = await readSelectOptions(pkgSelect);

    const withTracks = [];
    // Cap track scrape so refresh stays usable (all packages still listed).
    const trackLimit = Number(opts.trackLimit || process.env.CRM_PKG_TRACK_LIMIT || 40);
    const toProbe = packages.slice(0, Math.max(trackLimit, 0));

    for (const pkg of packages) {
      const entry = { ...pkg, tracks: [] };
      if (toProbe.some((p) => p.value === pkg.value)) {
        await pkgSelect.selectOption(pkg.value).catch(() => {});
        await page.waitForTimeout(900);
        entry.tracks = await readTrackOptions(page);
      }
      withTracks.push(entry);
    }

    const data = {
      ok: true,
      baseUrl: base,
      packageCount: withTracks.length,
      withTracksCount: withTracks.filter((p) => p.tracks && p.tracks.length).length,
      packages: withTracks,
      fetchedAt: new Date().toISOString(),
    };

    fs.writeFileSync(CACHE_PATH, JSON.stringify(data, null, 2), 'utf8');
    return data;
  } finally {
    await browser.close().catch(() => {});
  }
}

async function main() {
  const data = await fetchCrmPackages();
  console.log(
    `CRM packages: ${data.packageCount} (with tracks scraped: ${data.withTracksCount}) → ${CACHE_PATH}`
  );
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err && err.message ? err.message : err);
    process.exit(1);
  });
}

module.exports = {
  fetchCrmPackages,
  readPackagesCache,
  cachePath,
};
