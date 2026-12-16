#!/usr/bin/env node
/**
 * Permanent Playwright CLI shim.
 * Forces --channel=chrome for codegen so missing Playwright Chromium
 * (chromium-1255 / antivirus EPERM) never breaks local work.
 *
 * Wired via postinstall into node_modules/.bin/playwright so both
 * `npx playwright codegen ...` and `npm run codegen` stay safe.
 */
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const cliCandidates = [
  path.join(__dirname, '..', 'node_modules', '@playwright', 'test', 'cli.js'),
  path.join(__dirname, '..', 'node_modules', 'playwright', 'cli.js'),
];

const cli = cliCandidates.find((p) => fs.existsSync(p));
if (!cli) {
  console.error('Playwright CLI not found. Run: npm install');
  process.exit(1);
}

const rawArgs = process.argv.slice(2);
const args = [...rawArgs];

const isCodegen = args[0] === 'codegen';
if (isCodegen) {
  const hasChannel = args.some(
    (a, i) => a === '--channel' || a.startsWith('--channel=') || (args[i - 1] === '--channel')
  );
  if (!hasChannel) {
    args.splice(1, 0, '--channel=chrome');
  }
}

const result = spawnSync(process.execPath, [cli, ...args], {
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_OPTIONS: [process.env.NODE_OPTIONS, '--use-system-ca'].filter(Boolean).join(' '),
    PLAYWRIGHT_CHANNEL: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
  },
});

process.exit(result.status == null ? 1 : result.status);
