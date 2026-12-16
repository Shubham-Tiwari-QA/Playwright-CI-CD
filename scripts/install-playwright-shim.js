#!/usr/bin/env node
/**
 * Postinstall: replace local playwright bin stubs so `npx playwright codegen`
 * always goes through scripts/playwright-safe.js (Chrome channel).
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const binDir = path.join(root, 'node_modules', '.bin');
const safeJs = path.join(root, 'scripts', 'playwright-safe.js');

if (!fs.existsSync(safeJs)) {
  process.exit(0);
}

if (!fs.existsSync(binDir)) {
  process.exit(0);
}

const unixShim = `#!/bin/sh
basedir=$(dirname "$(echo "$0" | sed -e 's,\\\\,/,g')")
rootdir=$(cd "$basedir/../.." && pwd)
exec node "$rootdir/scripts/playwright-safe.js" "$@"
`;

const cmdShim = `@ECHO off\r
SETLOCAL\r
SET "ROOT=%~dp0..\\.."\r
node "%ROOT%\\scripts\\playwright-safe.js" %*\r
`;

const psShim = `#!/usr/bin/env pwsh
$root = Resolve-Path (Join-Path $PSScriptRoot "../..")
& node (Join-Path $root "scripts/playwright-safe.js") @args
exit $LASTEXITCODE
`;

try {
  fs.writeFileSync(path.join(binDir, 'playwright'), unixShim, { mode: 0o755 });
  fs.writeFileSync(path.join(binDir, 'playwright.cmd'), cmdShim);
  fs.writeFileSync(path.join(binDir, 'playwright.ps1'), psShim);
  // Also cover @playwright/test bin name used by some installs.
  fs.writeFileSync(path.join(binDir, 'playwright-safe'), unixShim, { mode: 0o755 });
  fs.writeFileSync(path.join(binDir, 'playwright-safe.cmd'), cmdShim);
} catch (err) {
  // Non-fatal — npm run codegen still works via scripts/codegen.js
  console.warn('[install-playwright-shim] skipped:', err.message);
}
