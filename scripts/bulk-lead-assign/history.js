/**
 * Persistent log of successful lead assignments made from the panel.
 */
const fs = require('fs');
const path = require('path');
const { dateFilterWindow, normalizeDateFilter } = require('./parse-whatsapp');

const defaultFile = path.join(__dirname, '..', '..', 'reports', 'bulk-lead-assign', 'history.json');

function readHistory(file = defaultFile) {
  if (!fs.existsSync(file)) return [];
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(data) ? data : [];
}

function recordAssignment(entry, file = defaultFile) {
  const history = readHistory(file);
  const item = {
    assignedAt: entry.assignedAt || new Date().toISOString(),
    target: entry.target,
    phone: entry.phone,
    executive: entry.executive,
    previous: entry.previous || '',
  };
  history.push(item);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(history, null, 2));
  fs.renameSync(tmp, file);
  return item;
}

function listHistory({ target, dateFilter, now = new Date() } = {}, file = defaultFile) {
  const window = dateFilterWindow(normalizeDateFilter({ dateFilter }), now);
  return readHistory(file)
    .filter((item) => !target || item.target === target)
    .filter((item) => {
      if (!window) return true;
      const at = new Date(item.assignedAt);
      return at >= window.start && at <= window.end;
    })
    .sort((a, b) => new Date(b.assignedAt) - new Date(a.assignedAt));
}

const skippedFile = path.join(path.dirname(defaultFile), 'skipped.json');
const runsFile = path.join(path.dirname(defaultFile), 'runs.jsonl');

function writeList(file, list) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
  fs.renameSync(tmp, file);
}

function skipCategory(reason) {
  const text = String(reason || '');
  if (/invalid phone/i.test(text)) return 'invalid-phone';
  if (/no lead with this phone|lead exists but/i.test(text)) return 'lead-not-found';
  if (/multiple crm executives/i.test(text)) return 'multiple-matches';
  if (/no executive name/i.test(text)) return 'executive-missing';
  if (/no crm executive|left employee/i.test(text)) return 'executive-not-found';
  return 'error';
}

function skippedEntry(entry) {
  const category = skipCategory(entry.reason);
  return {
    skippedAt: entry.skippedAt || new Date().toISOString(),
    target: entry.target,
    phone: entry.phone,
    executive: entry.executive || '',
    sender: entry.sender || '',
    status: entry.status || (category === 'error' ? 'failed' : 'skipped'),
    category,
    reason: entry.reason || '',
  };
}

// Carry over leads skipped before this log existed.
function skippedFromRuns(file) {
  if (!file || !fs.existsSync(file)) return [];
  const list = [];
  fs.readFileSync(file, 'utf8').split('\n').forEach((line) => {
    let run;
    try { run = JSON.parse(line); } catch { return; }
    if (!run || run.mode !== 'assign' || !Array.isArray(run.rows)) return;
    run.rows.filter((row) => !row.ok).forEach((row) => list.push(skippedEntry({
      skippedAt: run.at, target: run.target, phone: row.phone, executive: row.matched || row.executive, reason: row.error,
    })));
  });
  return list;
}

function readSkipped(file = skippedFile, seed = file === skippedFile ? runsFile : '') {
  if (fs.existsSync(file)) return readHistory(file);
  const list = skippedFromRuns(seed);
  if (seed) writeList(file, list);
  return list;
}

function recordSkipped(entry, file = skippedFile) {
  const list = readSkipped(file);
  const item = skippedEntry(entry);
  list.push(item);
  writeList(file, list);
  return item;
}

function dayKey(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function customWindow(date) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
  if (!match) return null;
  const start = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (dayKey(start) !== match[0]) return null;
  const end = new Date(start);
  end.setHours(23, 59, 59, 999);
  return { name: 'Custom date', start, end };
}

// One entry per phone per day, newest first. A later successful assignment is noted.
function listSkipped({ target, dateFilter, date, now = new Date() } = {}, file = skippedFile, historyFile = defaultFile) {
  const window = dateFilter === 'custom' ? customWindow(date) : dateFilterWindow(normalizeDateFilter({ dateFilter }), now);
  const assigned = readHistory(historyFile).filter((item) => !target || item.target === target);
  const byDay = new Map();
  readSkipped(file)
    .filter((item) => !target || item.target === target)
    .filter((item) => {
      const at = new Date(item.skippedAt);
      return !window || (at >= window.start && at <= window.end);
    })
    .sort((a, b) => new Date(b.skippedAt) - new Date(a.skippedAt))
    .forEach((item) => {
      const day = dayKey(new Date(item.skippedAt));
      const key = `${day}|${item.target}|${item.phone}`;
      const seen = byDay.get(key);
      if (seen) { seen.attempts += 1; return; }
      const later = assigned
        .filter((a) => a.phone === item.phone && a.target === item.target && new Date(a.assignedAt) > new Date(item.skippedAt))
        .sort((a, b) => new Date(b.assignedAt) - new Date(a.assignedAt))[0];
      byDay.set(key, {
        ...item,
        day,
        attempts: 1,
        resolvedTo: later ? later.executive : '',
        resolvedAt: later ? later.assignedAt : '',
      });
    });
  return [...byDay.values()];
}

module.exports = { readHistory, recordAssignment, listHistory, readSkipped, recordSkipped, listSkipped, customWindow };
