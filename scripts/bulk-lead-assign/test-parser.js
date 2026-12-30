#!/usr/bin/env node
/**
 * Unit tests for WhatsApp paste parsing and executive-name matching.
 * No CRM login, no browser, no lead assignment.
 */
const assert = require('assert');
const {
  parseWhatsAppPaste,
  matchExecutive,
  matchRow,
  normalizePhone,
  extractExecutive,
  extractPhones,
  last7DaysWindow,
} = require('./parse-whatsapp');

const SAMPLE = `[9:20 AM, 12/28/2026] +91 90000 00001: +91 6000000005 please assign to Shalini gupta
[9:27 AM, 12/28/2026] Sagar Cls Monitor: 8000000006 please assign to Sandeep tawar
[10:25 AM, 12/28/2026] +91 90000 00001: 70000 00002 please assign to Shalini Gupta
[10:26 AM, 12/28/2026] Sagar Cls Monitor: 9000000007
900000008
9000000009

Please assign this leads to swati Tanwar 
@𝗦𝗵𝘂𝗯𝗵𝗮𝗺 𝗧𝗶𝘄𝗮𝗿𝗶
[10:29 AM, 12/28/2026] Sagar Cls Monitor: 9000000010
9000000011
8000000012
8000000013
9000000010
7000000014
8000000015
6000000016

assign this leads to Sagar davande @𝗦𝗵𝘂𝗯𝗵𝗮𝗺 𝗧𝗶𝘄𝗮𝗿𝗶
[10:33 AM, 12/28/2026] Aparna CM: 7000000017 kindly assign this lead to nandini gupta
[10:36 AM, 12/28/2026] Dipendr Classmonitor: 7000000018 Please assign to Varun sharma @𝗦𝗵𝘂𝗯𝗵𝗮𝗺 𝗧𝗶𝘄𝗮𝗿𝗶
[10:59 AM, 12/28/2026] Sagar Cls Monitor: 8000000019

Kindly assign this lead to shivam gupta
[11:31 AM, 12/28/2026] Sagar Cls Monitor: 8000000020
Please assign this lead to Swati tanwar
[11:36 AM, 12/28/2026] Dipendr Classmonitor: 80000 00003 please assign to Himanshu @𝗦𝗵𝘂𝗯𝗵𝗮𝗺 𝗧𝗶𝘄𝗮𝗿𝗶
[11:49 AM, 12/28/2026] +91 90000 00001: +91 90000 00004
Please assign to Shivi
[12:35 PM, 12/28/2026] Dipendr Classmonitor: 9000000021 please assign to Dipendra @𝗦𝗵𝘂𝗯𝗵𝗮𝗺 𝗧𝗶𝘄𝗮𝗿𝗶`;

const executives = [
  { value: '305', text: 'Shalini Gupta' },
  { value: '516', text: 'Sandeep Tawar' },
  { value: '879', text: 'Swati Tanwar' },
  { value: '147', text: 'Swati Jain' },
  { value: '546', text: 'Sagar Davande' },
  { value: '611', text: 'Shivam Gupta' },
  { value: '1009', text: 'HImanshu Pandey' },
  { value: '416', text: 'shivi s' },
  { value: '663', text: 'Dipendra Sharma' },
  { value: '1021', text: 'Dipendra sharma' },
  { value: '959', text: 'Nandini thakur' },
];

const results = [];

function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, error: err.message });
  }
}

test('normalizePhone strips +91 and spaces', () => {
  assert.deepStrictEqual(normalizePhone('+91 6000000005'), { phone: '6000000005', valid: true });
  assert.deepStrictEqual(normalizePhone('70000 00002'), { phone: '7000000002', valid: true });
  assert.deepStrictEqual(normalizePhone('+91 90000 00004'), { phone: '9000000004', valid: true });
  assert.deepStrictEqual(normalizePhone('4000000022'), { phone: '4000000022', valid: true });
});

test('normalizePhone flags 9-digit numbers as invalid', () => {
  const out = normalizePhone('900000008');
  assert.strictEqual(out.valid, false);
  assert.strictEqual(out.phone, '900000008');
});

test('extractExecutive reads please/kindly assign lines', () => {
  assert.strictEqual(extractExecutive('8000000006 please assign to Sandeep tawar').toLowerCase(), 'sandeep tawar');
  assert.strictEqual(extractExecutive('Please assign this leads to swati Tanwar').toLowerCase(), 'swati tanwar');
  assert.strictEqual(extractExecutive('kindly assign this lead to nandini gupta').toLowerCase(), 'nandini gupta');
  assert.strictEqual(extractExecutive('assign this leads to Sagar davande @Shubham Tiwari').toLowerCase(), 'sagar davande');
});

test('extractPhones does not join numbers across lines', () => {
  const phones = extractPhones('9000000007\n900000008\n9000000009');
  assert.deepStrictEqual(phones.map((p) => p.phone), ['9000000007', '900000008', '9000000009']);
  assert.strictEqual(phones[1].valid, false);
});

test('sample WhatsApp paste maps every lead to the requested executive', () => {
  const parsed = parseWhatsAppPaste(SAMPLE);
  const byPhone = Object.fromEntries(parsed.rows.map((row) => [row.phone, row]));

  const expected = {
    '6000000005': 'shalini gupta',
    '8000000006': 'sandeep tawar',
    '7000000002': 'shalini gupta',
    '9000000007': 'swati tanwar',
    '9000000009': 'swati tanwar',
    '9000000010': 'sagar davande',
    '9000000011': 'sagar davande',
    '8000000012': 'sagar davande',
    '8000000013': 'sagar davande',
    '7000000014': 'sagar davande',
    '8000000015': 'sagar davande',
    '6000000016': 'sagar davande',
    '7000000017': 'nandini gupta',
    '7000000018': 'varun sharma',
    '8000000019': 'shivam gupta',
    '8000000020': 'swati tanwar',
    '8000000003': 'himanshu',
    '9000000004': 'shivi',
    '9000000021': 'dipendra',
  };

  for (const [phone, executive] of Object.entries(expected)) {
    assert.ok(byPhone[phone], `missing phone ${phone}`);
    assert.strictEqual(byPhone[phone].executive.toLowerCase(), executive);
    assert.strictEqual(byPhone[phone].validPhone, true);
  }

  assert.strictEqual(parsed.rows.length, 20);
  assert.ok(byPhone['900000008']);
  assert.strictEqual(byPhone['900000008'].validPhone, false);
  assert.ok(!byPhone['9000000001'], 'sender phone must not become a lead');
});

test('duplicate phone in same chat is kept once', () => {
  const parsed = parseWhatsAppPaste(SAMPLE);
  assert.strictEqual(parsed.rows.filter((row) => row.phone === '9000000010').length, 1);
});

test('last 7 days filter keeps today and drops older WhatsApp messages', () => {
  const now = new Date(2026, 11, 28);
  const window = last7DaysWindow(now);
  assert.strictEqual(window.label, 'Dec 21, 2026 - Dec 28, 2026');
  const chat = `9000000023 please assign to Aarti Harpal
[9:20 AM, 12/28/2026] Sagar: 8000000006 please assign to Sandeep tawar
[9:20 AM, 12/10/2026] Sagar: 9000000010 please assign to Sagar davande`;
  const parsed = parseWhatsAppPaste(chat, { last7Days: true, now });
  const phones = parsed.rows.map((row) => row.phone).sort();
  assert.deepStrictEqual(phones, ['8000000006', '9000000023']);
  assert.strictEqual(parsed.skippedOld, 1);
});

test('today, yesterday and tomorrow filters keep only that day', () => {
  const now = new Date(2026, 11, 28);
  const chat = `[9:20 AM, 12/27/2026] Sagar: 9000000001 please assign to Aarti Harpal
[9:20 AM, 12/28/2026] Sagar: 9000000002 please assign to Aarti Harpal
[9:20 AM, 12/29/2026] Sagar: 9000000003 please assign to Aarti Harpal`;
  const phones = (dateFilter) => parseWhatsAppPaste(chat, { dateFilter, now }).rows.map((row) => row.phone);
  assert.deepStrictEqual(phones('yesterday'), ['9000000001']);
  assert.deepStrictEqual(phones('today'), ['9000000002']);
  assert.deepStrictEqual(phones('tomorrow'), ['9000000003']);
  assert.strictEqual(phones('all').length, 3);
  assert.strictEqual(parseWhatsAppPaste(chat, { dateFilter: 'tomorrow', now }).dateRange.start, 'Dec 29, 2026');
});

test('assignment history is saved and filtered by target and date', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { recordAssignment, listHistory } = require('./history');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bulk-history-'));
  const file = path.join(dir, 'history.json');
  const now = new Date(2026, 11, 28, 15);
  const add = (day, phone, target = 'stage') => recordAssignment({
    assignedAt: new Date(2026, 11, day, 10).toISOString(), target, phone, executive: 'Aarti Harpal',
  }, file);
  add(28, '9000000001');
  add(27, '9000000002');
  add(10, '9000000003');
  add(28, '9000000004', 'live');
  const phones = (dateFilter) => listHistory({ target: 'stage', dateFilter, now }, file).map((h) => h.phone);
  assert.deepStrictEqual(phones('today'), ['9000000001']);
  assert.deepStrictEqual(phones('yesterday'), ['9000000002']);
  assert.deepStrictEqual(phones('tomorrow'), []);
  assert.deepStrictEqual(phones('last7'), ['9000000001', '9000000002']);
  assert.strictEqual(phones('all').length, 3);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('lead phone used as WhatsApp sender and follow-up requests are paired with their own executive', () => {
  const chat = `[7:08 PM, 12/28/2026] Aparna CM:
6000000101
Kindly assign this to Abhay Singh
[7:37 PM, 12/28/2026] 6000000102: please assign to Abhishek Chouhan
+91 6000000103
please assign to Abhishek Khandal`;
  const parsed = parseWhatsAppPaste(chat);
  const byPhone = Object.fromEntries(parsed.rows.map((row) => [row.phone, row.executive.toLowerCase()]));
  assert.deepStrictEqual(byPhone, {
    6000000101: 'abhay singh',
    6000000102: 'abhishek chouhan',
    6000000103: 'abhishek khandal',
  });
});

test('assignment lines tolerate typos, into, and extra words', () => {
  assert.strictEqual(extractExecutive('6000000104 please asign to ABHAY').toLowerCase(), 'abhay');
  assert.strictEqual(extractExecutive('6000000105 - pls assign to tanya saini').toLowerCase(), 'tanya saini');
  assert.strictEqual(extractExecutive('Please assign this number to Abhishek thakur').toLowerCase(), 'abhishek thakur');
  assert.strictEqual(extractExecutive('Please assign these leads into Prince Gupta').toLowerCase(), 'prince gupta');
  assert.strictEqual(extractExecutive('please assign this lead to shreya agrawal').toLowerCase(), 'shreya agrawal');
  const chat = `[11:10 AM, 12/29/2026] Iti Jaagi: 6000000106
6000000107
Please assign these leads into Prince Gupta`;
  const parsed = parseWhatsAppPaste(chat);
  assert.deepStrictEqual(parsed.rows.map((row) => row.phone).sort(), ['6000000106', '6000000107']);
  assert.ok(parsed.rows.every((row) => row.executive.toLowerCase() === 'prince gupta'));
});

test('executive matcher handles case, first name, and ambiguity', () => {
  assert.strictEqual(matchExecutive('Shalini gupta', executives).match.value, '305');
  assert.strictEqual(matchExecutive('Sandeep tawar', executives).match.value, '516');
  assert.strictEqual(matchExecutive('swati Tanwar', executives).match.value, '879');
  assert.strictEqual(matchExecutive('Sagar davande', executives).match.value, '546');
  assert.strictEqual(matchExecutive('shivam gupta', executives).match.value, '611');
  assert.strictEqual(matchExecutive('Himanshu', executives).match.value, '1009');
  assert.strictEqual(matchExecutive('Shivi', executives).match.value, '416');
  assert.strictEqual(matchExecutive('Dipendra', executives).status, 'ambiguous');
  assert.strictEqual(matchExecutive('nandini gupta', executives).status, 'unmatched');
  assert.strictEqual(matchExecutive('Varun sharma', executives).status, 'unmatched');
  assert.strictEqual(matchExecutive('Swati', executives).status, 'ambiguous');
});

const crmNames = ['Chandan Jha', 'Chandan Jha 1', 'Abhishek Kumar', 'Abhishek Kumar Mishra', 'Iti Jaggi',
  'Abhishek Chouhan', 'HR', 'ravi', 'Abhay Singh', 'Left Employee - Team_Priyesh-shrivastava']
  .map((text, i) => ({ value: String(i + 1), text }));
const matched = (text) => {
  const row = parseWhatsAppPaste(text).rows[0];
  const m = matchRow(row, crmNames);
  return m.match ? m.match.text : m.status;
};

test('executive matcher keeps number suffixes and ignores trailing words', () => {
  assert.strictEqual(matched('6000000201 assign to Chandan Jha 1'), 'Chandan Jha 1');
  assert.strictEqual(matched('6000000202 assign to Chandan Jha'), 'Chandan Jha');
  assert.strictEqual(matched('6000000203 assign to Abhishek Kumar sale done'), 'Abhishek Kumar');
  assert.strictEqual(matched('6000000204 assign to Abhishek Kumar Mishr'), 'Abhishek Kumar Mishra');
  assert.strictEqual(matched('6000000205 assign to Shreya Verma'), 'unmatched');
  assert.strictEqual(matched('6000000206 assign to Ravindra Kumar'), 'unmatched');
  assert.ok(matchExecutive('Priyesh Shrivastava', crmNames).leftEmployee);
});

test('executive matcher accepts common spelling variants and request wording', () => {
  assert.strictEqual(matched('6000000211 assign to Iti Jaagi'), 'Iti Jaggi');
  assert.strictEqual(matched('6000000212 assign to Abhishek Chauhan'), 'Abhishek Chouhan');
  assert.strictEqual(matched('6000000213 assign to @Abhay Singh'), 'Abhay Singh');
  assert.strictEqual(matched('6000000214 @Someone Else please assign to Abhay Singh'), 'Abhay Singh');
  assert.strictEqual(matched('6000000215 Abhay Singh ko assign kar do'), 'Abhay Singh');
  assert.strictEqual(matched('6000000216 reassign from Iti Jaggi to Abhay Singh'), 'Abhay Singh');
  assert.strictEqual(matched('6000000217 please assign to\nAbhay Singh'), 'Abhay Singh');
  assert.strictEqual(matched('6000000218 assign to Mr. Abhay Singh asap'), 'Abhay Singh');
});

test('executive written before the numbers or in the next message is used', () => {
  const pairs = (chat) => parseWhatsAppPaste(chat).rows.map((r) => `${r.phone}:${r.executive}`);
  assert.deepStrictEqual(pairs('Assign to Abhay Singh\n6000000221\n6000000222\nAssign to Iti Jaggi\n6000000223'),
    ['6000000221:Abhay Singh', '6000000222:Abhay Singh', '6000000223:Iti Jaggi']);
  assert.deepStrictEqual(pairs('[10:00 AM, 12/30/2026] +91 90000 00001: assign these leads to Abhay Singh\n6000000224'),
    ['6000000224:Abhay Singh']);
  assert.deepStrictEqual(pairs('[10:00 AM, 12/30/2026] Sagar: 6000000225\n[10:01 AM, 12/30/2026] Sagar: assign to Abhay Singh'),
    ['6000000225:Abhay Singh']);
  assert.deepStrictEqual(pairs('30/12/2026, 14:05 - Sagar: 6000000226 assign to Abhay Singh'), ['6000000226:Abhay Singh']);
});

test('sender numbers are reported and assigned only when included', () => {
  const chat = `[10:47 AM, 12/30/2026] +91 90000 00401: 6000000402 assign this lead to Iti Jaggi
[10:47 AM, 12/30/2026] +91 90000 00403: 60000 00404
6000000405
60000 00406

Please assign these leads to Abhay Singh`;
  const parsed = parseWhatsAppPaste(chat);
  assert.strictEqual(parsed.rows.length, 4);
  assert.deepStrictEqual(parsed.senders.map((s) => [s.phone, s.executive, s.included]),
    [['9000000401', 'Iti Jaggi', false], ['9000000403', 'Abhay Singh', false]]);
  assert.strictEqual(parsed.rows[1].sender, '+91 90000 00403');

  const all = parseWhatsAppPaste(chat, { includeSenders: ['9000000401', '9000000403'] });
  assert.strictEqual(all.rows.length, 6);
  assert.deepStrictEqual(all.rows.filter((r) => r.isSender).map((r) => `${r.phone}:${r.executive}`),
    ['9000000401:Iti Jaggi', '9000000403:Abhay Singh']);
  assert.deepStrictEqual(parseWhatsAppPaste('[10:00 AM, 12/30/2026] 6000000407: please assign to Abhay Singh').senders, []);
});

test('skipped leads are saved, grouped by day, and filtered by date', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { recordAssignment, recordSkipped, listSkipped, readSkipped } = require('./history');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bulk-skipped-'));
  const file = path.join(dir, 'skipped.json');
  const hist = path.join(dir, 'history.json');
  const now = new Date(2026, 11, 28, 15);
  const at = (day, hour = 10) => new Date(2026, 11, day, hour).toISOString();
  const add = (day, phone, extra = {}) => recordSkipped({
    skippedAt: at(day), target: 'stage', phone, executive: 'Aarti Harpal',
    reason: 'No lead with this phone number exists in the Staging Lead Bank.', ...extra,
  }, file);
  add(28, '9000000001');
  add(28, '9000000001', { skippedAt: at(28, 12) });
  add(27, '9000000002', { reason: 'No CRM executive matches "X".' });
  add(10, '9000000003', { reason: 'timeout' });
  add(28, '9000000004', { target: 'live' });
  recordAssignment({ assignedAt: at(28, 13), target: 'stage', phone: '9000000001', executive: 'Aarti Harpal' }, hist);
  const list = (dateFilter, date) => listSkipped({ target: 'stage', dateFilter, date, now }, file, hist);
  const phones = (f, d) => list(f, d).map((x) => x.phone);
  assert.deepStrictEqual(phones('today'), ['9000000001']);
  assert.deepStrictEqual(phones('yesterday'), ['9000000002']);
  assert.deepStrictEqual(phones('last7'), ['9000000001', '9000000002']);
  assert.deepStrictEqual(phones('custom', '2026-12-10'), ['9000000003']);
  assert.strictEqual(phones('all').length, 3);
  const [first, second, third] = list('all');
  assert.deepStrictEqual([first.day, first.attempts, first.category, first.resolvedTo], ['2026-12-28', 2, 'lead-not-found', 'Aarti Harpal']);
  assert.strictEqual(second.category, 'executive-not-found');
  assert.strictEqual(third.status, 'failed');

  const runs = path.join(dir, 'runs.jsonl');
  fs.writeFileSync(runs, [
    JSON.stringify({ at: at(28), mode: 'assign', target: 'live', rows: [{ phone: '1', ok: true }, { phone: '2', ok: false, error: 'x' }] }),
    JSON.stringify({ at: at(28), mode: 'preview', target: 'live', rows: [{ phone: '3', ok: false }] }),
    'broken',
  ].join('\n'));
  assert.deepStrictEqual(readSkipped(path.join(dir, 'seeded.json'), runs).map((x) => x.phone), ['2']);
  fs.rmSync(dir, { recursive: true, force: true });
});

async function testContinuation() {
  const { processRows } = require('./assign-leads');
  const chat = [
    '6000000301 assign to Abhay Singh',
    '6000000302 assign to Nobody Here',
    '6000000303 assign to Iti Jaggi',
    '600000030',
    '6000000304 assign to Iti Jaggi',
    '6000000305 assign to Iti Jaggi',
  ].join('\n');
  const ops = {
    openLead: async (page, config, phone) => {
      if (phone === '6000000304') throw new Error('timeout');
      return { found: phone !== '6000000303', assignedTo: '' };
    },
    leadExecutives: async () => [],
    assignLead: async (page, config, phone, executive, lead) => (lead.found
      ? { ok: true, phone, executive: executive.text }
      : { ok: false, skipped: true, phone, error: 'not found' }),
  };
  const out = await processRows(parseWhatsAppPaste(chat).rows, crmNames, { page: {}, config: { label: 'Staging' }, assign: true, ops });
  assert.deepStrictEqual(out.results.map((r) => (r.ok ? 'ok' : r.skipped ? 'skip' : 'fail')),
    ['ok', 'skip', 'skip', 'skip', 'fail', 'ok']);
}

test('saved CRM session is reused only for the same account and environment', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const session = require('./session');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bulk-session-'));
  const config = { target: 'stage', label: 'Staging', baseUrl: 'https://crm.test', email: 'a@test' };
  const state = { cookies: [], origins: [] };
  assert.strictEqual(session.readSession(config, dir), null);
  session.saveSession(config, state, dir);
  assert.deepStrictEqual(session.readSession(config, dir), state);
  assert.strictEqual(session.readSession({ ...config, email: 'b@test' }, dir), null);
  assert.strictEqual(session.readSession({ ...config, target: 'live' }, dir), null);
  session.clearSession(config, dir);
  assert.strictEqual(session.readSession(config, dir), null);
  session.cacheExecutives(config, crmNames, dir);
  assert.deepStrictEqual(session.readCachedExecutives(config, dir), crmNames);
  fs.rmSync(dir, { recursive: true, force: true });
});

async function testRefresh() {
  const { processRows } = require('./assign-leads');
  const rows = parseWhatsAppPaste('6000000501 assign to Abhay Singh\n6000000502 assign to Abhay Singh').rows;
  let refreshes = 0;
  const out = await processRows(rows, [{ value: 'old', text: 'Abhay Singh' }], {
    page: {}, config: { label: 'Staging' }, assign: true,
    refreshExecutives: async () => { refreshes += 1; return [{ value: 'new', text: 'Abhay Singh' }]; },
    ops: {
      openLead: async () => ({ found: true, assignedTo: '' }),
      leadExecutives: async () => [],
      assignLead: async (p, c, phone, e) => ({ ok: true, phone, value: e.value }),
    },
  });
  assert.strictEqual(refreshes, 1);
  assert.deepStrictEqual(out.results.map((r) => r.value), ['new', 'new']);
}

const asyncTest = (name, fn) => fn()
  .then(() => results.push({ name, ok: true }))
  .catch((err) => results.push({ name, ok: false, error: err.message }));

Promise.all([
  asyncTest('missing executives and leads are skipped and the rest continue', testContinuation),
  asyncTest('saved executive list is refreshed from CRM before assigning', testRefresh),
]).then(report);

function report() {
  const failed = results.filter((r) => !r.ok);
  console.log(JSON.stringify({
    ok: failed.length === 0,
    passed: results.filter((r) => r.ok).length,
    failed: failed.length,
    results,
  }, null, 2));

  if (failed.length) process.exit(1);
}
