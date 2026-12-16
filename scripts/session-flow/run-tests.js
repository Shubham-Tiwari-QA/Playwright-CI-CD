#!/usr/bin/env node
/**
 * Runs session-flow Playwright tests with dedicated report folders.
 */
const { spawnSync } = require('child_process');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const headed = process.argv.includes('--headed');
const cli = path.join(root, 'node_modules', '@playwright', 'test', 'cli.js');

const args = [
  cli,
  'test',
  'tests/stagelearn/session-flow.spec.js',
  '--project=chromium',
  '--reporter=line,junit',
];
if (headed) args.push('--headed');

const env = {
  ...process.env,
  NODE_OPTIONS: [process.env.NODE_OPTIONS, '--use-system-ca'].filter(Boolean).join(' '),
  PLAYWRIGHT_CHANNEL: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
  PLAYWRIGHT_HTML_REPORT: process.env.PLAYWRIGHT_HTML_REPORT || 'playwright-report-session-flow',
  PLAYWRIGHT_JSON_OUTPUT:
    process.env.PLAYWRIGHT_JSON_OUTPUT || 'playwright-report-session-flow\\results.json',
  PLAYWRIGHT_JUNIT_OUTPUT:
    process.env.PLAYWRIGHT_JUNIT_OUTPUT || 'playwright-report-session-flow\\junit.xml',
  PLAYWRIGHT_OUTPUT_DIR: process.env.PLAYWRIGHT_OUTPUT_DIR || 'test-results-session-flow',
};

const result = spawnSync(process.execPath, args, {
  cwd: root,
  env,
  stdio: 'inherit',
});

process.exit(result.status == null ? 1 : result.status);
