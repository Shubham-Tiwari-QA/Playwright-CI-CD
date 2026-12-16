/**
 * Thin Playwright wrapper that documents how to run the website-wide ALT audit.
 * The full crawl lives in scripts/run-alt-audit.js so existing portal tests stay intact.
 *
 * Prefer: npm run audit:alt
 */
const { test, expect } = require('@playwright/test');
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

test.describe.configure({ mode: 'serial' });

test('website-wide ALT attribute audit (delegates to crawler script)', async () => {
  test.setTimeout(60 * 60 * 1000);

  const script = path.join(__dirname, '..', '..', 'scripts', 'run-alt-audit.js');
  const maxPages = process.env.ALT_AUDIT_MAX_PAGES || '';
  const args = [script];
  if (maxPages) args.push(`--max-pages=${maxPages}`);

  const result = spawnSync(process.execPath, args, {
    cwd: path.join(__dirname, '..', '..'),
    encoding: 'utf8',
    stdio: 'inherit',
  });

  expect(result.status, 'ALT audit script should exit successfully').toBe(0);

  const report = path.join(__dirname, '..', '..', 'reports', 'alt-audit', 'summary.json');
  expect(fs.existsSync(report), 'summary.json should be generated').toBeTruthy();
});
