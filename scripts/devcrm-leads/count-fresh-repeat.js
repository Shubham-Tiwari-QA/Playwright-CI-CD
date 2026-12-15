#!/usr/bin/env node
/**
 * Login to DEVCRM Lead Distribution and report Fresh + Repeat lead counts.
 */
const path = require('path');
const { chromium } = require('playwright');
const { loadEnvFile } = require('../../utils/helpers');
loadEnvFile(path.join(__dirname, '../..', '.env'));

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function parseTotalLeadCount(text) {
  const m =
    text.match(/Total Lead Count\s*\((?:fresh|repeat)\)\s*:\s*([\d,]+)/i) ||
    text.match(/Total Lead Count[^:\n]*:\s*([\d,]+)/i) ||
    text.match(/There is\s+([\d,]+)\s+leads/i) ||
    text.match(/Showing\s+\d+\s+to\s+\d+\s+of\s+([\d,]+)/i);
  if (!m) return null;
  return Number(String(m[1]).replace(/,/g, ''));
}

async function readDistribution(page, base, type) {
  const url = `${base}/admin/lead/distribution?assigntype=${type}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(3500);
  const body = await page.locator('body').innerText();
  const total = parseTotalLeadCount(body);
  const pctMatch = body.match(/\n\s*(\d+%)\s*\n/);
  const percentTotal = (body.match(/(\d+%)\s*(?:\t|\s{2,}).*(?:leads|All)/i) && null) || null;
  // Prefer footer total like "74%" near end of table
  const percents = [...body.matchAll(/\b(\d{1,3})%\b/g)].map((x) => Number(x[1]));
  const allocationPct = percents.length ? percents[percents.length - 1] : null;
  const mismatched = /mismatch/i.test(body);
  const zeroMsg = /There is 0 leads/i.test(body);
  const teams = [...body.matchAll(/^\s*\d+\s+([A-Za-z][A-Za-z .()-]+)\s+(\d+%)/gm)].slice(0, 20).map((m) => ({
    team: m[1].trim(),
    pct: m[2],
  }));

  return {
    type,
    url,
    totalLeadCount: total,
    allocationPct,
    mismatched,
    zeroMsg,
    sampleTeams: teams,
    snippet: (body.match(/Total Lead Count[^\n]*/i) || [null])[0],
  };
}

async function main() {
  const base = (process.env.LEAD_DIST_BASE || 'https://devcrm.classmonitor.com').replace(/\/$/, '');
  const email = process.env.DEVCRM_LOGIN_EMAIL || process.env.CRM_USERNAME;
  const password = process.env.LEAD_DIST_PASSWORD || process.env.DEVCRM_LOGIN_PASSWORD || process.env.CRM_PASSWORD;

  const browser = await chromium.launch({
    channel: process.env.DEVCRM_BROWSER_CHANNEL || 'chrome',
    headless: true,
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(password);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL(/\/admin\//, { timeout: 45000 });

    const fresh = await readDistribution(page, base, 'fresh');
    const repeat = await readDistribution(page, base, 'repeat');

    console.log(
      JSON.stringify(
        {
          base,
          fresh,
          repeat,
          desktopButton: {
            file: 'Start-Lead-Distribution-Dry-Run.bat',
            script: 'scripts/devcrm-leads/inspect-navigation.js',
            behavior: {
              freshFilter: 'rolling 15 days date range on #leadsrange',
              repeatFilter: 'Last Call Before = 7 days ago',
              assignsLeads: false,
              note: 'Dry-run only — opens browser, applies filters, does NOT assign',
            },
          },
        },
        null,
        2
      )
    );
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e.stack || e.message);
  process.exit(1);
});
