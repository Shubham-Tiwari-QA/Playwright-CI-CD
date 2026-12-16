/**
 * Scrape ACTIVE teachers on live/stage whose name looks like a Test teacher.
 * Cache: scripts/subscription-flow/test-teachers.{stage|prod}.json
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { loadEnvFile } = require('../../utils/helpers');
const {
  resolveAdminBase,
  resolveTarget,
} = require('./fetch-packages-with-tracks');

const root = path.join(__dirname, '..', '..');
loadEnvFile(path.join(root, '.env'));

function cachePathForTarget(target) {
  const t = resolveTarget({ target });
  return path.join(__dirname, `test-teachers.${t}.json`);
}

function isTestTeacherName(name) {
  const n = String(name || '');
  return /test\s*teacher|teacher\s*test|\btest\b/i.test(n) || /avible/i.test(n);
}

function httpCredentialsFor(target) {
  if (resolveTarget({ target }) !== 'prod') return null;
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

async function login(page, adminBase, target) {
  const isProd = resolveTarget({ target }) === 'prod';
  const loginUrl = isProd
    ? process.env.LIVE_ADMIN_LOGIN_URL || `${adminBase}/learn/admin/login`
    : process.env.STAGELEARN_ADMIN_LOGIN_URL || `${adminBase}/learn/admin/login`;
  const email = isProd
    ? process.env.LIVE_ADMIN_EMAIL || process.env.STAGELEARN_ADMIN_EMAIL
    : process.env.STAGELEARN_ADMIN_EMAIL;
  const password = isProd
    ? process.env.LIVE_ADMIN_PASSWORD || process.env.STAGELEARN_ADMIN_PASSWORD
    : process.env.STAGELEARN_ADMIN_PASSWORD;

  if (!email || !password) {
    throw new Error('Admin email/password missing for teacher scrape');
  }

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

async function scrapeTeachersPage(page, adminBase) {
  const teachersUrl = `${adminBase}/learn/admin/expert/teachers`;
  await page.goto(teachersUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
  await page.waitForSelector('table tbody tr', { timeout: 30000 });

  const all = [];
  const seenPages = new Set();

  for (let guard = 0; guard < 60; guard += 1) {
    const pageKey = page.url();
    if (seenPages.has(pageKey) && guard > 0) break;
    seenPages.add(pageKey);

    const batch = await page.locator('table tbody tr').evaluateAll((trs) =>
      trs
        .map((tr) => {
          const text = (tr.textContent || '').replace(/\s+/g, ' ').trim();
          const href =
            tr
              .querySelector('a[href*="/expert/teacher/details/"]')
              ?.getAttribute('href') || '';
          const id = (href.match(/details\/(\d+)/) || [])[1] || '';
          const email = (text.match(/[\w.+-]+@[\w.-]+/i) || [])[0] || '';
          const phone = (text.match(/\b[6-9]\d{9}\b/) || [])[0] || '';
          const active = /ACTIVE/i.test(text);
          // Name is usually before email
          let name = text;
          if (email) name = text.split(email)[0];
          name = name.replace(/^\d+\s*/, '').replace(/\s+/g, ' ').trim();
          return { id, name, email, phone, active, raw: text.slice(0, 220) };
        })
        .filter((t) => t.id && t.name)
    );
    all.push(...batch);

    const next = page.locator('.pagination a').filter({ hasText: /^›$/ }).first();
    if (!(await next.isVisible().catch(() => false))) break;
    const parentLi = next.locator('xpath=ancestor::li[1]');
    const disabled = await parentLi.getAttribute('class').catch(() => '');
    if (disabled && /disabled|active/i.test(disabled)) break;
    await next.click();
    await page.waitForTimeout(900);
  }

  const byId = new Map();
  for (const t of all) byId.set(String(t.id), t);
  return [...byId.values()];
}

async function fetchLiveTestTeachers(opts = {}) {
  const target = resolveTarget(opts);
  const adminBase = resolveAdminBase({ ...opts, target });
  const cachePath = cachePathForTarget(target);

  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
    headless: true,
  });
  try {
    const creds = httpCredentialsFor(target);
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      ...(creds ? { httpCredentials: creds } : {}),
    });
    const page = await context.newPage();
    await login(page, adminBase, target);
    const teachers = await scrapeTeachersPage(page, adminBase);
    const testTeachers = teachers.filter((t) => isTestTeacherName(t.name));
    const activeTestTeachers = testTeachers.filter((t) => t.active);

    const payload = {
      fetchedAt: new Date().toISOString(),
      target,
      adminBase,
      teacherCount: teachers.length,
      testTeacherCount: testTeachers.length,
      activeTestTeacherCount: activeTestTeachers.length,
      teachers,
      testTeachers,
      activeTestTeachers,
    };
    fs.writeFileSync(cachePath, JSON.stringify(payload, null, 2), 'utf8');
    return payload;
  } finally {
    await browser.close();
  }
}

function readTestTeachersCache(target = 'prod') {
  const cachePath = cachePathForTarget(target);
  if (!fs.existsSync(cachePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  } catch (_) {
    return null;
  }
}

async function main() {
  const data = await fetchLiveTestTeachers({
    target: process.env.FLOW_TARGET || 'prod',
  });
  console.log(
    `[${data.target}] ${data.adminBase} · teachers ${data.teacherCount} · test ${data.testTeacherCount} · active test ${data.activeTestTeacherCount}`
  );
  for (const t of data.activeTestTeachers) {
    console.log(`- #${t.id} ${t.name} ${t.email || ''} ${t.phone || ''}`);
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  fetchLiveTestTeachers,
  readTestTeachersCache,
  cachePathForTarget,
  isTestTeacherName,
};
