/**
 * ClassMonitor website-wide ALT attribute audit.
 * Standalone Playwright runner — does not modify site code or existing tests.
 *
 * Usage:
 *   node scripts/run-alt-audit.js
 *   node scripts/run-alt-audit.js --max-pages=80
 *   node scripts/run-alt-audit.js --start=https://classmonitor.com/products
 */

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { parseRobots, isAllowed } = require('../tests/helpers/alt-audit/robots');
const { forceLazyLoad, collectImages, collectInternalLinks } = require('../tests/helpers/alt-audit/collector');
const { analyzePageImages } = require('../tests/helpers/alt-audit/analyzer');
const { writeReports, ensureDir } = require('../tests/helpers/alt-audit/reporter');

const BASE = 'https://classmonitor.com';
const ORIGIN = 'https://classmonitor.com';
const OUT_DIR = path.join(__dirname, '..', 'reports', 'alt-audit');
const SCREEN_DIR = path.join(OUT_DIR, 'screenshots');

function parseArgs(argv) {
  const opts = {
    maxPages: Number(process.env.ALT_AUDIT_MAX_PAGES || 0) || 0, // 0 = no limit
    concurrency: Number(process.env.ALT_AUDIT_CONCURRENCY || 2),
    start: `${BASE}/`,
    screenshotLimit: Number(process.env.ALT_AUDIT_SCREENSHOT_LIMIT || 80),
    delayMs: Number(process.env.ALT_AUDIT_DELAY_MS || 150),
  };
  for (const arg of argv) {
    if (arg.startsWith('--max-pages=')) opts.maxPages = Number(arg.split('=')[1]);
    if (arg.startsWith('--concurrency=')) opts.concurrency = Number(arg.split('=')[1]);
    if (arg.startsWith('--start=')) opts.start = arg.split('=')[1];
    if (arg.startsWith('--screenshot-limit=')) opts.screenshotLimit = Number(arg.split('=')[1]);
  }
  return opts;
}

function normalizeUrl(raw) {
  try {
    const u = new URL(raw, ORIGIN);
    if (u.origin !== ORIGIN) return null;
    u.hash = '';
    // Drop tracking params
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'ref'].forEach((p) =>
      u.searchParams.delete(p)
    );
    // Normalize trailing slash for non-file paths
    let href = u.toString();
    if (href.endsWith('/') && u.pathname !== '/') href = href.slice(0, -1);
    // Homepage keep with trailing handling: use BASE/
    if (u.pathname === '' || u.pathname === '/') href = `${BASE}/`;
    return href;
  } catch {
    return null;
  }
}

async function fetchText(url) {
  // Corporate SSL inspection can break default Node TLS; fall back carefully.
  const https = require('https');
  const http = require('http');
  const lib = url.startsWith('https') ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.get(
      url,
      {
        headers: { 'User-Agent': 'ClassMonitor-QA-AltAudit/1.0 (+accessibility testing)' },
        rejectUnauthorized: false,
        timeout: 30000,
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 400) {
          reject(new Error(`Failed to fetch ${url}: ${res.statusCode}`));
          res.resume();
          return;
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error(`Timeout fetching ${url}`));
    });
  });
}

function extractSitemapLocs(xml) {
  const locs = [];
  const re = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;
  let m;
  while ((m = re.exec(xml))) locs.push(m[1].trim());
  return locs;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function safeShotName(pageUrl, index) {
  const slug = pageUrl
    .replace(/^https?:\/\//, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 80);
  return `${slug}__img${index}.png`;
}

async function auditPage(context, pageUrl, state, opts) {
  const page = await context.newPage();
  const result = {
    pageUrl,
    ok: false,
    status: 0,
    error: '',
    images: [],
    links: [],
  };

  try {
    const response = await page.goto(pageUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    result.status = response ? response.status() : 0;
    if (!response || result.status >= 400) {
      result.error = `HTTP ${result.status || 'no-response'}`;
      return result;
    }

    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await forceLazyLoad(page);

    const rawImages = await collectImages(page);
    const analyzed = analyzePageImages(rawImages);
    result.links = await collectInternalLinks(page, ORIGIN);

    // Screenshots for issues (capped globally)
    for (const img of analyzed) {
      img.pageUrl = pageUrl;
      img.screenshotEvidence = '';
      if (img.isIssue && state.screenshotsTaken < opts.screenshotLimit) {
        try {
          // Prefer element screenshot when locator can match by src
          const src = img.src;
          let shotPath = path.join(SCREEN_DIR, safeShotName(pageUrl, img.index));
          if (src && !src.startsWith('(') && !src.startsWith('data:')) {
            const locator = page.locator(`img[src="${src}"], img[src="${encodeURI(src)}"]`).first();
            const count = await locator.count();
            if (count > 0) {
              await locator.scrollIntoViewIfNeeded().catch(() => {});
              await locator.screenshot({ path: shotPath, timeout: 5000 }).catch(async () => {
                await page.screenshot({ path: shotPath, fullPage: false });
              });
            } else {
              await page.screenshot({ path: shotPath, fullPage: false });
            }
          } else {
            await page.screenshot({ path: shotPath, fullPage: false });
          }
          img.screenshotEvidence = path.relative(OUT_DIR, shotPath).replace(/\\/g, '/');
          state.screenshotsTaken += 1;
        } catch {
          img.screenshotEvidence = '';
        }
      }
    }

    result.images = analyzed;
    result.ok = true;
  } catch (err) {
    result.error = err && err.message ? err.message : String(err);
  } finally {
    await page.close().catch(() => {});
  }

  return result;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  ensureDir(OUT_DIR);
  ensureDir(SCREEN_DIR);

  console.log('=== ClassMonitor ALT Attribute Audit ===');
  console.log(`Start: ${opts.start}`);
  console.log(`Max pages: ${opts.maxPages || 'unlimited'}`);
  console.log(`Concurrency: ${opts.concurrency}`);

  let robotsText = '';
  try {
    robotsText = await fetchText(`${BASE}/robots.txt`);
    fs.writeFileSync(path.join(OUT_DIR, 'robots.txt.copy'), robotsText);
  } catch (e) {
    console.warn('Could not fetch robots.txt — defaulting to cautious allow-list only.', e.message);
    robotsText = 'User-agent: *\nDisallow: /admin/\nDisallow: /api/\nDisallow: /login/\n';
  }
  const robots = parseRobots(robotsText);

  /** @type {Set<string>} */
  const skippedRobots = new Set();
  /** @type {string[]} */
  const seed = [];

  const pushSeed = (url) => {
    const n = normalizeUrl(url);
    if (!n) return;
    if (!isAllowed(n, robots)) {
      skippedRobots.add(n);
      return;
    }
    seed.push(n);
  };

  pushSeed(opts.start);
  pushSeed(`${BASE}/`);
  pushSeed(`${BASE}/products`);
  pushSeed(`${BASE}/about-us`);
  pushSeed(`${BASE}/contact-us`);
  pushSeed(`${BASE}/blog`);
  pushSeed(`${BASE}/community`);
  pushSeed(`${BASE}/learning-kits`);
  pushSeed(`${BASE}/skill-booster-kits`);
  pushSeed(`${BASE}/live-classes`);
  pushSeed(`${BASE}/combos`);
  pushSeed(`${BASE}/new-launch`);
  pushSeed(`${BASE}/worksheets`);
  pushSeed(`${BASE}/howto`);
  pushSeed(`${BASE}/questions`);
  pushSeed(`${BASE}/love`);
  pushSeed(`${BASE}/buy`);

  try {
    const sm = await fetchText(`${BASE}/sitemap.xml`);
    const locs = extractSitemapLocs(sm);
    console.log(`Sitemap URLs: ${locs.length}`);
    for (const loc of locs) pushSeed(loc);
  } catch (e) {
    console.warn('Sitemap fetch failed:', e.message);
  }

  /** @type {Set<string>} */
  const queued = new Set();
  /** @type {string[]} */
  const queue = [];
  for (const u of seed) {
    if (!queued.has(u)) {
      queued.add(u);
      queue.push(u);
    }
  }

  console.log(`Seed queue after robots filter: ${queue.length} (skipped ${skippedRobots.size})`);

  // Prefer system Chrome to avoid sandbox EPERM on Playwright browser downloads.
  let browser;
  try {
    browser = await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: ['--ignore-certificate-errors'],
    });
  } catch (launchErr) {
    console.warn('System Chrome launch failed, trying bundled Chromium...', launchErr.message);
    browser = await chromium.launch({
      headless: true,
      args: ['--ignore-certificate-errors'],
    });
  }
  const context = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    ignoreHTTPSErrors: true,
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 ClassMonitor-QA-AltAudit/1.0',
  });

  const findings = [];
  const failedPages = [];
  const scannedPages = [];
  const state = { screenshotsTaken: 0 };
  let attempted = 0;
  let cursor = 0;
  let activeWorkers = 0;

  async function takeNextUrl() {
    while (true) {
      if (opts.maxPages && scannedPages.length >= opts.maxPages) return null;
      if (cursor < queue.length) {
        activeWorkers += 1; // reserve before yield so siblings wait for discovery
        attempted += 1;
        return queue[cursor++];
      }
      // Wait while sibling workers may still discover URLs
      if (activeWorkers > 0) {
        await sleep(100);
        continue;
      }
      return null;
    }
  }

  async function worker() {
    while (true) {
      const url = await takeNextUrl();
      if (!url) return;

      try {
        process.stdout.write(`[${scannedPages.length + 1}/${opts.maxPages || queue.length}] ${url}\n`);

        const pageResult = await auditPage(context, url, state, opts);
        await sleep(opts.delayMs);

        if (!pageResult.ok) {
          failedPages.push({ pageUrl: url, error: pageResult.error, status: pageResult.status });
        } else {
          scannedPages.push(url);
          for (const img of pageResult.images) findings.push(img);

          for (const link of pageResult.links) {
            const n = normalizeUrl(link);
            if (!n) continue;
            if (!isAllowed(n, robots)) {
              skippedRobots.add(n);
              continue;
            }
            if (!queued.has(n)) {
              queued.add(n);
              queue.push(n);
            }
          }
        }
      } finally {
        activeWorkers -= 1;
      }
    }
  }

  const workers = Array.from({ length: Math.max(1, opts.concurrency) }, () => worker());
  await Promise.all(workers);

  await browser.close();

  // Cap findings to pages actually scanned if maxPages cut mid-queue
  const meta = {
    website: BASE,
    pagesScanned: scannedPages.length,
    pagesAttempted: attempted,
    pagesFailed: failedPages.length,
    pagesSkippedRobots: skippedRobots.size,
    discoveredUrls: queued.size,
  };

  fs.writeFileSync(
    path.join(OUT_DIR, 'crawl-log.json'),
    JSON.stringify({ scannedPages, failedPages, skippedRobots: [...skippedRobots].slice(0, 500) }, null, 2)
  );

  const summary = writeReports(OUT_DIR, meta, findings);

  console.log('\n=== AUDIT COMPLETE ===');
  console.log(`Pages scanned: ${summary.crawl.totalPagesScanned}`);
  console.log(`Images found: ${summary.totals.totalImagesFound}`);
  console.log(`Issues: ${summary.totals.totalAccessibilityIssues}`);
  console.log(`Missing ALT: ${summary.totals.imagesWithMissingAlt}`);
  console.log(`Report: ${path.join(OUT_DIR, 'ALT-AUDIT-REPORT.md')}`);
  console.log(`CSV: ${path.join(OUT_DIR, 'alt-audit-results.csv')}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
