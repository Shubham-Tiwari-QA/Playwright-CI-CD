'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { normalize, parseAvailabilityText } = require('./lib/availability');

const ROOT = __dirname;
const PORT = Number(process.env.IRCTC_FINDER_PORT || 3030);
const HEADLESS = process.env.IRCTC_HEADLESS === 'true';
let activeSearch = null;

async function launchBrowser() {
  if (HEADLESS) return chromium.launch({ headless: true, channel: 'msedge' });
  try {
    return await chromium.launch({ headless: false, channel: 'chrome' });
  } catch (chromeError) {
    console.warn(`Google Chrome could not be launched (${chromeError.message}). Falling back to Microsoft Edge.`);
    return chromium.launch({ headless: false, channel: 'msedge' });
  }
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; if (raw.length > 10_000) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch { reject(new Error('Invalid JSON request.')); } });
    req.on('error', reject);
  });
}

function datesForNext30Days() {
  return Array.from({ length: 30 }, (_, index) => {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() + index);
    return date;
  });
}

function irctcDate(date) {
  return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(date).replaceAll('/', '/');
}

async function chooseStation(page, label, value) {
  const input = page.locator(`input[placeholder*="${label}" i], input[aria-label*="${label}" i]`).first();
  await input.waitFor({ state: 'visible', timeout: 20_000 });
  await input.fill(value);
  const options = page.locator('li[role="option"], .ui-autocomplete li, .autocomplete li').filter({ hasNotText: /-----\s*Stations\s*-----/i });
  const matchingOption = options.filter({ hasText: new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }).first();
  if (await matchingOption.count()) {
    await matchingOption.click({ timeout: 12_000 });
  } else {
    await options.first().click({ timeout: 12_000 });
  }
}

async function dismissRoutineDialog(page) {
  const dialog = page.locator('[role="dialog"], .ui-dialog').last();
  if (!(await dialog.count()) || !(await dialog.isVisible().catch(() => false))) return;
  const dialogText = await dialog.innerText().catch(() => '');
  if (/captcha|verification|verify you/i.test(dialogText)) return;
  const titleClose = dialog.locator('.ui-dialog-titlebar-close, button[aria-label*="close" i]').first();
  const actionClose = dialog.getByRole('button', { name: /^(close|ok|dismiss)$/i }).first();
  if (await titleClose.count()) await titleClose.click({ timeout: 3_000 }).catch(() => {});
  else if (await actionClose.count()) await actionClose.click({ timeout: 3_000 }).catch(() => {});
}

async function searchSingleDate(browser, from, to, date, report) {
  const context = await browser.newContext({ locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
  const page = await context.newPage();
  try {
    await page.goto('https://www.irctc.co.in/nget/train-search', { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForTimeout(1_500);
    await dismissRoutineDialog(page);
    await chooseStation(page, 'From', from);
    await chooseStation(page, 'To', to);
    const dateInput = page.locator('input[placeholder*="Journey Date" i], input[placeholder*="Date" i]').first();
    await dateInput.fill(irctcDate(date));
    await dateInput.press('Enter');
    await page.getByRole('button', { name: /search/i }).first().click();
    await page.waitForLoadState('domcontentloaded');
    await page.waitForTimeout(2_500);
    const pageText = await page.locator('body').innerText();
    const rows = parseAvailabilityText(pageText, irctcDate(date));
    report({ type: 'dateComplete', date: irctcDate(date), rows });
  } finally {
    await context.close();
  }
}

async function runSearch({ from, to }, report) {
  const browser = await launchBrowser();
  try {
    const results = [];
    const dates = datesForNext30Days();
    for (let i = 0; i < dates.length; i += 1) {
      report({ type: 'progress', completed: i, total: dates.length, date: irctcDate(dates[i]) });
      try {
        await searchSingleDate(browser, from, to, dates[i], event => {
          if (event.rows) results.push(...event.rows);
          report(event);
        });
      } catch (error) {
        report({ type: 'dateError', date: irctcDate(dates[i]), message: error.message });
      }
    }
    return results;
  } finally {
    await browser.close();
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) {
    return send(res, 200, fs.readFileSync(path.join(ROOT, 'public', 'index.html')), 'text/html; charset=utf-8');
  }
  if (req.method === 'GET' && req.url === '/app.js') return send(res, 200, fs.readFileSync(path.join(ROOT, 'public', 'app.js')), 'text/javascript; charset=utf-8');
  if (req.method !== 'POST' || req.url !== '/api/search') return send(res, 404, { error: 'Not found' });
  if (activeSearch) return send(res, 409, { error: 'A search is already running. Wait for it to finish.' });
  try {
    const { from, to } = await readBody(req);
    if (!normalize(from) || !normalize(to)) return send(res, 400, { error: 'Enter both stations.' });
    if (normalize(from).toUpperCase() === normalize(to).toUpperCase()) return send(res, 400, { error: 'From and To stations must be different.' });
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
    const emit = event => res.write(`data: ${JSON.stringify(event)}\n\n`);
    activeSearch = runSearch({ from: normalize(from), to: normalize(to) }, emit);
    const results = await activeSearch;
    emit({ type: 'complete', results });
    res.end();
  } catch (error) {
    if (!res.headersSent) send(res, 500, { error: error.message });
    else { res.write(`data: ${JSON.stringify({ type: 'fatal', message: error.message })}\n\n`); res.end(); }
  } finally { activeSearch = null; }
});

server.listen(PORT, '127.0.0.1', () => console.log(`IRCTC Seat Finder: http://127.0.0.1:${PORT}`));
