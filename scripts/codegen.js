#!/usr/bin/env node
/**
 * Permanent codegen wrapper.
 * Uses system Google Chrome (--channel=chrome) so missing Playwright Chromium
 * (chromium-1255) never breaks local codegen.
 *
 * Usage:
 *   npm run codegen -- https://example.com/login
 *   node scripts/codegen.js https://example.com/login
 */
const { spawnSync } = require('child_process');
const path = require('path');

const cli = path.join(
  __dirname,
  '..',
  'node_modules',
  '@playwright',
  'test',
  'cli.js'
);

const userArgs = process.argv.slice(2);
const args = [cli, 'codegen', '--channel=chrome', ...userArgs];

const result = spawnSync(process.execPath, args, {
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_OPTIONS: [process.env.NODE_OPTIONS, '--use-system-ca']
      .filter(Boolean)
      .join(' '),
  },
});

process.exit(result.status == null ? 1 : result.status);
