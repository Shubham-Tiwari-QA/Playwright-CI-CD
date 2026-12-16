/**
 * Login to admin and build full package list:
 *  - Live / 1-1 (Available Teachers + Buy Offline Live Class cards)
 *  - Kit / Skill Booster / Annual Kit (Buy Offline cards)
 *  - Published tracks grouped onto matching packages
 *
 * Cache:
 *  - stage → scripts/subscription-flow/packages-with-tracks.stage.json
 *  - prod  → scripts/subscription-flow/packages-with-tracks.prod.json
 * Legacy alias: packages-with-tracks.json (stage)
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { loadEnvFile, uniqueIndianMobile } = require('../../utils/helpers');

const root = path.join(__dirname, '..', '..');
loadEnvFile(path.join(root, '.env'));

const CACHE_STAGE = path.join(__dirname, 'packages-with-tracks.stage.json');
const CACHE_PROD = path.join(__dirname, 'packages-with-tracks.prod.json');
/** @deprecated prefer cachePathForTarget — kept for older callers */
const CACHE_PATH = CACHE_STAGE;

function resolveTarget(opts = {}) {
  const raw = String(
    opts.target || process.env.FLOW_TARGET || 'stage'
  ).toLowerCase();
  if (raw === 'prod' || raw === 'live' || raw === 'production') return 'prod';
  return 'stage';
}

function resolveAdminBase(opts = {}) {
  const target = resolveTarget(opts);
  const explicit = String(
    opts.adminBase || process.env.FLOW_ADMIN_BASE_URL || ''
  ).replace(/\/$/, '');
  if (explicit) return explicit;
  if (target === 'prod') return 'https://classmonitor.com';
  const login = process.env.STAGELEARN_ADMIN_LOGIN_URL || '';
  if (login) {
    try {
      return new URL(login).origin;
    } catch (_) {
      /* ignore */
    }
  }
  return 'https://stagelearn.classmonitor.com';
}

function cachePathForTarget(target) {
  return resolveTarget({ target }) === 'prod' ? CACHE_PROD : CACHE_STAGE;
}

function httpCredentialsFor(adminBase) {
  const isProd = /classmonitor\.com$/i.test(adminBase) && !/stagelearn/i.test(adminBase);
  if (!isProd) return null;
  // Live HTTP Basic = same as stage admin id/password unless LIVE_HTTP_* set.
  const username =
    process.env.LIVE_HTTP_USER ||
    process.env.LIVE_BASIC_USER ||
    process.env.LIVE_ADMIN_EMAIL ||
    process.env.STAGELEARN_ADMIN_EMAIL ||
    '';
  const password =
    process.env.LIVE_HTTP_PASSWORD ||
    process.env.LIVE_BASIC_PASSWORD ||
    process.env.LIVE_ADMIN_PASSWORD ||
    process.env.STAGELEARN_ADMIN_PASSWORD ||
    '';
  if (!username || !password) return null;
  return { username, password };
}

async function login(page, adminBase) {
  const isProd = /classmonitor\.com$/i.test(adminBase) && !/stagelearn/i.test(adminBase);
  const loginUrl = isProd
    ? process.env.LIVE_ADMIN_LOGIN_URL || `${adminBase}/learn/admin/login`
    : process.env.STAGELEARN_ADMIN_LOGIN_URL || `${adminBase}/learn/admin/login`;
  const email = isProd
    ? process.env.LIVE_ADMIN_EMAIL || process.env.STAGELEARN_ADMIN_EMAIL
    : process.env.STAGELEARN_ADMIN_EMAIL;
  const password = isProd
    ? process.env.LIVE_ADMIN_PASSWORD || process.env.STAGELEARN_ADMIN_PASSWORD
    : process.env.STAGELEARN_ADMIN_PASSWORD;

  await page.goto(loginUrl, { waitUntil: 'domcontentloaded' });
  if (/401|Unauthorized/i.test(await page.title().catch(() => ''))) {
    throw new Error(
      'Live admin HTTP Basic Auth (401). Set LIVE_HTTP_USER + LIVE_HTTP_PASSWORD in .env / button.'
    );
  }
  await page.getByRole('textbox', { name: 'E-Mail Address' }).fill(email);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
}

async function listAvailableTeacherPackages(page, adminBase) {
  await page.goto(`${adminBase}/learn/admin/live_class/availableTeacher`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForSelector('#selPackageList', { timeout: 30000 });
  return page.locator('#selPackageList option').evaluateAll((os) =>
    os
      .filter((o) => o.value)
      .map((o) => ({
        id: String(o.value),
        name: (o.textContent || '').trim(),
        source: 'availableTeacher',
        kind: '1-1',
      }))
  );
}

function classifyKind(text) {
  const t = String(text || '');
  if (/Live Class\s*\(1-1\)|\(1-1\)/i.test(t)) return '1-1';
  if (/Live Class\s*\(Group\)|group demo/i.test(t)) return 'group';
  if (/Annual Kit|Skill Booster|Physical Kit|Learning Kit/i.test(t)) return 'kit';
  if (/Recorded/i.test(t)) return 'recorded';
  return 'other';
}

async function scrapeBuyOfflinePackages(page, adminBase) {
  const phone = uniqueIndianMobile();

  await page.goto(`${adminBase}/learn/admin/offline/buy/withoutOTP`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
  await page
    .getByRole('textbox', { name: /Registered mobile number/i })
    .waitFor({ timeout: 30000 });

  await page.getByRole('textbox', { name: /Registered mobile number/i }).fill(phone);
  await page.getByRole('button', { name: /Validate Mobile Number/i }).click();
  await page.getByRole('button', { name: /^Proceed$/i }).waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: /^Proceed$/i }).click();
  await page.waitForTimeout(1500);

  if (await page.getByRole('heading', { name: /Parents Profile/i }).isVisible().catch(() => false)) {
    await page.locator('#txtUserName').fill('Pkg list automation');
    const email = page.locator('#txtUserEmail, input[name="UserEmail"]').first();
    if (await email.isVisible().catch(() => false)) {
      await email.fill('automation@classmonitor.com');
    }
    const location = page
      .getByRole('textbox', { name: /^Location$/i })
      .or(page.locator('input[name="Location"], #txtLocation'))
      .first();
    if (await location.isVisible().catch(() => false)) {
      await location.fill('Indore');
    }
    await page.getByRole('button', { name: /^Proceed$/i }).click();
    await page.waitForTimeout(1500);
  }

  for (let i = 0; i < 3; i += 1) {
    if (await page.locator('#txtChildName').isVisible().catch(() => false)) break;
    const proceed = page.getByRole('button', { name: /^Proceed$/i });
    if (await proceed.isVisible().catch(() => false)) {
      await proceed.click();
      await page.waitForTimeout(800);
    } else break;
  }

  if (await page.locator('#txtChildName').isVisible().catch(() => false)) {
    await page.locator('#txtChildName').fill('Child automation');
    const chip = page.locator('div.class-div[data-class="Class 1"]').first();
    if (await chip.isVisible().catch(() => false)) await chip.click();
  }

  // Open package tab (same guards as BuyOfflinePage).
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const link = page.getByRole('link', { name: /Select Packages/i });
    if (await link.isVisible().catch(() => false)) await link.click();
    else {
      await page.evaluate(() => {
        const $ = window.jQuery || window.$;
        if ($) $('#selectPackageTrigger').trigger('click');
      });
    }
    await page.waitForTimeout(1000);
    if (
      await page
        .locator('#second')
        .evaluate((el) => /active/i.test(el.className))
        .catch(() => false)
    ) {
      break;
    }
  }

  await page.waitForSelector('#second .eq-panel.package', { timeout: 20000 });

  // Click each filter chip so lazy UI populates; still scrape full DOM afterward.
  const filters = page.locator('#second button, #second .btn, #second a').filter({
    hasText: /^(All|Live Classes|Kits|Skill Booster|Annual|Add-?ons)$/i,
  });
  const filterCount = await filters.count().catch(() => 0);
  for (let i = 0; i < Math.min(filterCount, 8); i += 1) {
    await filters.nth(i).click().catch(() => {});
    await page.waitForTimeout(350);
  }

  const cards = await page.locator('#second .eq-panel.package').evaluateAll((els) =>
    els
      .map((el) => {
        const idMatch = String(el.id || '').match(/package-all-(\d+)/i);
        const id =
          idMatch?.[1] ||
          el.getAttribute('data-id') ||
          el.getAttribute('data-package-id') ||
          '';
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        let name = text;
        const cut = text.search(
          /Live Class|Annual Kit|Skill Booster|Physical Kit|Recorded|Group\)/i
        );
        if (cut > 0) name = text.slice(0, cut).trim();
        name = name.replace(/\s+Rs\..*$/i, '').trim();
        return { id: String(id || ''), name, text };
      })
      .filter((p) => p.id && p.name)
  );

  return cards.map((c) => ({
    id: c.id,
    name: c.name,
    source: 'buyOffline',
    kind: classifyKind(c.text),
    raw: c.text.slice(0, 160),
  }));
}

async function scrapePublishedTracks(page, adminBase) {
  await page.goto(`${adminBase}/learn/admin/live_class/tracks?status=Published`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForSelector('table tbody tr', { timeout: 30000 });

  const tracks = [];
  const seenPages = new Set();

  for (let guard = 0; guard < 40; guard += 1) {
    const pageKey = page.url();
    if (seenPages.has(pageKey) && guard > 0) break;
    seenPages.add(pageKey);

    const batch = await page.locator('table tbody tr').evaluateAll((trs) =>
      trs
        .map((tr) => {
          const tds = [...tr.querySelectorAll('td')].map((td) =>
            (td.textContent || '').replace(/\s+/g, ' ').trim()
          );
          if (tds.length < 6) return null;
          const id = tds[0];
          const trackName = tds[1];
          const packageName = tds[2];
          const sessions = tds[4];
          const status = String(tds[5] || '').toUpperCase();
          if (!id || !packageName) return null;
          if (status && !/PUBLISHED/.test(status)) return null;
          return {
            trackId: id,
            trackName,
            packageName,
            sessions: Number(sessions) || 0,
            status: status || 'PUBLISHED',
          };
        })
        .filter(Boolean)
    );
    tracks.push(...batch);

    const next = page.locator('.pagination a').filter({ hasText: /^›$/ }).first();
    if (!(await next.isVisible().catch(() => false))) break;
    const parentLi = next.locator('xpath=ancestor::li[1]');
    const disabled = await parentLi.getAttribute('class').catch(() => '');
    if (disabled && /disabled|active/i.test(disabled)) break;
    await next.click();
    await page.waitForTimeout(1200);
  }

  const byId = new Map();
  for (const t of tracks) byId.set(t.trackId, t);
  return [...byId.values()];
}

function normalize(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[°]/g, '')
    .trim();
}

function mergePackages(teacherPkgs, buyPkgs, tracks) {
  const byId = new Map();

  for (const p of teacherPkgs) {
    byId.set(String(p.id), {
      packageId: String(p.id),
      packageName: p.name,
      kind: p.kind || '1-1',
      sources: [p.source],
      tracks: [],
    });
  }

  for (const p of buyPkgs) {
    const id = String(p.id);
    if (byId.has(id)) {
      const cur = byId.get(id);
      if (!cur.sources.includes(p.source)) cur.sources.push(p.source);
      if (p.kind && p.kind !== 'other') cur.kind = p.kind;
      if (p.name && p.name.length > cur.packageName.length) cur.packageName = p.name;
    } else {
      byId.set(id, {
        packageId: id,
        packageName: p.name,
        kind: p.kind || 'other',
        sources: [p.source],
        tracks: [],
      });
    }
  }

  const list = [...byId.values()];
  for (const t of tracks) {
    const want = normalize(t.packageName);
    let pkg =
      list.find((p) => normalize(p.packageName) === want) ||
      list.find(
        (p) =>
          normalize(p.packageName).includes(want) ||
          want.includes(normalize(p.packageName))
      );
    if (!pkg) {
      pkg = {
        packageId: '',
        packageName: t.packageName,
        kind: '1-1',
        sources: ['tracks'],
        tracks: [],
      };
      list.push(pkg);
    }
    pkg.tracks.push({
      trackId: t.trackId,
      trackName: t.trackName,
      sessions: t.sessions,
      status: t.status,
    });
  }

  return list
    .map((p) => ({
      ...p,
      trackCount: p.tracks.length,
      label: `${p.packageName} [${p.kind}]${p.trackCount ? ` · ${p.trackCount} track` : ''}`,
    }))
    .sort((a, b) => {
      const kindOrder = { '1-1': 0, group: 1, recorded: 2, kit: 3, other: 4 };
      const ka = kindOrder[a.kind] ?? 9;
      const kb = kindOrder[b.kind] ?? 9;
      if (ka !== kb) return ka - kb;
      return a.packageName.localeCompare(b.packageName);
    });
}

async function fetchPackagesWithTracks(opts = {}) {
  const target = resolveTarget(opts);
  const adminBase = resolveAdminBase({ ...opts, target });
  const cachePath = cachePathForTarget(target);

  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
    headless: true,
  });
  try {
    const creds = httpCredentialsFor(adminBase);
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      ...(creds ? { httpCredentials: creds } : {}),
    });
    const page = await context.newPage();
    await login(page, adminBase);

    const teacherPkgs = await listAvailableTeacherPackages(page, adminBase);
    let buyPkgs = [];
    try {
      buyPkgs = await scrapeBuyOfflinePackages(page, adminBase);
    } catch (err) {
      console.warn('Buy Offline package scrape failed:', err && err.message ? err.message : err);
    }
    const tracks = await scrapePublishedTracks(page, adminBase);

    const allPackages = mergePackages(teacherPkgs, buyPkgs, tracks);
    const withTracks = allPackages.filter((p) => p.trackCount > 0);

    const payload = {
      fetchedAt: new Date().toISOString(),
      target,
      adminBase,
      packageCount: allPackages.length,
      liveCount: allPackages.filter((p) => p.kind === '1-1' || p.kind === 'group').length,
      kitCount: allPackages.filter((p) => p.kind === 'kit').length,
      packagesWithTracksCount: withTracks.length,
      publishedTrackCount: tracks.length,
      packages: teacherPkgs,
      buyOfflinePackages: buyPkgs,
      allPackages,
      withTracks: allPackages,
      withTracksOnly: withTracks,
    };

    fs.writeFileSync(cachePath, JSON.stringify(payload, null, 2), 'utf8');
    // Keep legacy stage cache path in sync for older readers.
    if (target === 'stage') {
      fs.writeFileSync(
        path.join(__dirname, 'packages-with-tracks.json'),
        JSON.stringify(payload, null, 2),
        'utf8'
      );
    }
    return payload;
  } finally {
    await browser.close();
  }
}

async function main() {
  const data = await fetchPackagesWithTracks({
    target: process.env.FLOW_TARGET || 'stage',
  });
  console.log(
    `[${data.target}] ${data.adminBase} · Packages: ${data.packageCount} total · 1-1/group ${data.liveCount} · kit ${data.kitCount} · with tracks ${data.packagesWithTracksCount}`
  );
  for (const p of data.allPackages) {
    console.log(
      `- [${p.packageId || '?'}][${p.kind}] ${p.packageName}` +
        (p.trackCount
          ? ` → ${p.tracks.map((t) => `${t.trackName}(#${t.trackId})`).join(', ')}`
          : '')
    );
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  fetchPackagesWithTracks,
  CACHE_PATH,
  CACHE_STAGE,
  CACHE_PROD,
  cachePathForTarget,
  resolveAdminBase,
  resolveTarget,
};
