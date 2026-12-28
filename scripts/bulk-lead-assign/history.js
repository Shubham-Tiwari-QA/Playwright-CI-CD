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

module.exports = { readHistory, recordAssignment, listHistory };
