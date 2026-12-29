#!/usr/bin/env node
/**
 * Unit tests for WhatsApp paste parsing and executive-name matching.
 * No CRM login, no browser, no lead assignment.
 */
const assert = require('assert');
const {
  parseWhatsAppPaste,
  matchExecutive,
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

const failed = results.filter((r) => !r.ok);
console.log(JSON.stringify({
  ok: failed.length === 0,
  passed: results.filter((r) => r.ok).length,
  failed: failed.length,
  results,
}, null, 2));

if (failed.length) process.exit(1);
