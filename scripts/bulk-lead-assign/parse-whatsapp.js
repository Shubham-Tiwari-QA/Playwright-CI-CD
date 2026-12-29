/**
 * Parse WhatsApp assignment chats into phone → executive rows.
 * Works on pasted conversations like:
 *   [9:20 AM, 12/28/2026] Name: 9876543210 please assign to Shalini Gupta
 */

const ASSIGN_VERB_RE = /\b(?:please|pls|plz|kindly\s+)?(?:re)?(?:as+ig+n\w*|asign\w*)\b/i;
const ASSIGN_TARGET_RE = /\b(?:into|to|for)\s+([A-Za-z][A-Za-z .'-]{0,60})/i;

const HEADER_RE =
  /^\[(?:\d{1,2}:\d{2}(?::\d{2})?\s*[AP]M,\s*)?\d{1,2}\/\d{1,2}\/\d{2,4}(?:,\s*\d{1,2}:\d{2}(?::\d{2})?\s*[AP]M)?\]\s+[^:]+:\s*/i;

function nfkc(text) {
  return String(text || '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '');
}

function stripMentions(text) {
  return nfkc(text)
    .replace(/@[\w .'-]+/g, ' ')
    .replace(/[ \t]+/g, ' ');
}

function digitsOnly(value) {
  return String(value || '').replace(/\D/g, '');
}

function normalizePhone(raw) {
  let digits = digitsOnly(raw);
  if (digits.startsWith('91') && digits.length === 12) digits = digits.slice(2);
  if (digits.startsWith('0') && digits.length === 11) digits = digits.slice(1);
  if (digits.length === 10) {
    return { phone: digits, valid: true };
  }
  return { phone: digits, valid: false };
}

function extractPhones(text) {
  const found = [];
  const seen = new Set();
  const lines = nfkc(text).split('\n');

  for (const line of lines) {
    const source = line.trim();
    if (!source) continue;

    const validRe = /(?:\+?91[\s-]*)?\d(?:[\s-]*\d){9}/g;
    let match;
    let matchedValid = false;
    while ((match = validRe.exec(source))) {
      const raw = match[0];
      const normalized = normalizePhone(raw);
      if (!normalized.valid || seen.has(normalized.phone)) continue;
      seen.add(normalized.phone);
      matchedValid = true;
      found.push({ raw: raw.trim(), phone: normalized.phone, valid: true });
    }
    if (matchedValid) continue;

    // Keep incomplete numbers such as 960686008 for review.
    const loose = source.match(/(?:\+?91[\s-]*)?\d[\d\s-]{7,14}\d/);
    if (!loose) continue;
    const normalized = normalizePhone(loose[0]);
    if (!normalized.phone || normalized.phone.length < 9 || seen.has(normalized.phone)) continue;
    seen.add(normalized.phone);
    found.push({
      raw: loose[0].trim(),
      phone: normalized.phone,
      valid: normalized.valid,
    });
  }

  return found;
}

function cleanExecutiveName(raw) {
  return stripMentions(raw)
    .replace(/\b(please|kindly|assign|this|lead|leads|to)\b/gi, ' ')
    .replace(/[^A-Za-z .'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractExecutive(text) {
  const cleaned = stripMentions(text).replace(/\s+/g, ' ').trim();
  const verb = cleaned.match(ASSIGN_VERB_RE);
  if (!verb) return '';
  const after = cleaned.slice(verb.index + verb[0].length);
  const target = after.match(ASSIGN_TARGET_RE);
  if (!target) return '';
  return cleanExecutiveName(target[1].replace(/\b(please|kindly|pls|thanks|thank you)\b.*$/i, ''));
}

const DATE_FILTERS = {
  today: { name: 'Today', from: 0, to: 0 },
  yesterday: { name: 'Yesterday', from: -1, to: -1 },
  tomorrow: { name: 'Tomorrow', from: 1, to: 1 },
  last7: { name: 'Last 7 days', from: -7, to: 0 },
};

function normalizeDateFilter(options = {}) {
  const value = String(options.dateFilter || '').trim().toLowerCase();
  if (DATE_FILTERS[value]) return value;
  if (!value && options.last7Days) return 'last7';
  return 'all';
}

function dateFilterWindow(filter, now = new Date()) {
  const spec = DATE_FILTERS[filter];
  if (!spec) return null;
  const start = new Date(now);
  start.setDate(start.getDate() + spec.from);
  start.setHours(0, 0, 0, 0);
  const end = new Date(now);
  end.setDate(end.getDate() + spec.to);
  end.setHours(23, 59, 59, 999);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmt = (d) => `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  return {
    filter,
    name: spec.name,
    start,
    end,
    startLabel: fmt(start),
    endLabel: fmt(end),
    label: `${fmt(start)} - ${fmt(end)}`,
  };
}

function last7DaysWindow(now = new Date()) {
  return dateFilterWindow('last7', now);
}

function parseHeaderDate(header) {
  const text = String(header || '');
  const us = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (!us) return null;
  const month = Number(us[1]);
  const day = Number(us[2]);
  let year = Number(us[3]);
  if (year < 100) year += 2000;
  const date = new Date(year, month - 1, day);
  return Number.isNaN(date.getTime()) ? null : date;
}

function splitMessages(text) {
  const lines = nfkc(text).replace(/\r\n/g, '\n').split('\n');
  const messages = [];
  let current = null;

  for (const line of lines) {
    if (HEADER_RE.test(line)) {
      if (current) messages.push(current);
      const header = line.match(HEADER_RE)[0].trim();
      current = {
        header,
        date: parseHeaderDate(header),
        body: line.replace(HEADER_RE, ''),
      };
    } else if (current) {
      current.body += `\n${line}`;
    } else if (line.trim()) {
      current = { header: '', date: null, body: line };
    }
  }
  if (current) messages.push(current);
  return messages;
}

function senderPhone(header) {
  const match = String(header || '').match(/\]\s+([^:]+):/);
  if (!match) return null;
  const normalized = normalizePhone(match[1]);
  return normalized.valid ? { raw: match[1].trim(), phone: normalized.phone, valid: true } : null;
}

// Pair each phone with the assignment line that follows it, so one WhatsApp
// message can request different executives for different leads.
function assignmentGroups(message) {
  const groups = [];
  let pending = [];
  let lines = [];

  const flush = (executive) => {
    groups.push({ phones: pending, executive, source: lines.join('\n').trim() });
    pending = [];
    lines = [];
  };

  const sender = senderPhone(message.header);
  String(message.body || '').split('\n').forEach((line, index) => {
    const found = extractPhones(line);
    if (index === 0 && !found.length && sender && extractExecutive(line)) {
      pending.push(sender);
      lines.push(`${sender.raw}: ${line}`.trim());
    } else {
      pending.push(...found.filter((p) => !pending.some((x) => x.phone === p.phone)));
      lines.push(line);
    }
    const executive = extractExecutive(line);
    if (executive && pending.length) flush(executive);
  });
  if (pending.length || lines.some((l) => l.trim())) flush('');
  return groups;
}

function parseWhatsAppPaste(text, options = {}) {
  const dateFilter = normalizeDateFilter(options);
  const window = dateFilterWindow(dateFilter, options.now || new Date());
  const messages = splitMessages(text);
  const rows = [];
  const warnings = [];
  let skippedOld = 0;

  messages.forEach((message, index) => {
    if (window && message.date && (message.date < window.start || message.date > window.end)) {
      skippedOld += 1;
      return;
    }
    assignmentGroups(message).forEach(({ phones, executive, source }) => {
      if (!phones.length && !executive) return;

      if (phones.length && !executive) {
        warnings.push({
          type: 'missing-executive',
          messageIndex: index + 1,
          text: source.slice(0, 180),
          phones: phones.map((p) => p.phone),
        });
      }
      if (!phones.length && executive) {
        warnings.push({
          type: 'missing-phone',
          messageIndex: index + 1,
          text: source.slice(0, 180),
          executive,
        });
      }

      phones.forEach((item) => {
        rows.push({
          phone: item.phone,
          rawPhone: item.raw,
          validPhone: item.valid,
          executive,
          source: source.slice(0, 240),
          messageIndex: index + 1,
          messageDate: message.date ? message.date.toISOString() : '',
        });
      });
    });
  });

  // Last mention wins when the same phone is repeated.
  const byPhone = new Map();
  rows.forEach((row) => {
    const prev = byPhone.get(row.phone);
    if (prev && prev.executive && row.executive && prev.executive.toLowerCase() !== row.executive.toLowerCase()) {
      warnings.push({
        type: 'duplicate-phone',
        phone: row.phone,
        previous: prev.executive,
        next: row.executive,
      });
    }
    byPhone.set(row.phone, row);
  });

  return {
    rows: [...byPhone.values()],
    warnings,
    messageCount: messages.length,
    skippedOld,
    dateFilter,
    dateRange: window
      ? { filter: dateFilter, name: window.name, start: window.startLabel, end: window.endLabel, label: window.label }
      : null,
    last7Days: dateFilter === 'last7'
      ? { start: window.startLabel, end: window.endLabel, label: window.label }
      : null,
  };
}

function normalizeName(value) {
  return nfkc(value)
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchExecutive(query, executives) {
  const q = normalizeName(query);
  if (!q) {
    return { status: 'missing', query, match: null, candidates: [] };
  }

  const list = (executives || [])
    .map((item) => ({
      value: String(item.value || ''),
      text: String(item.text || item.label || '').trim(),
      norm: normalizeName(item.text || item.label || ''),
    }))
    .filter((item) => item.text && item.norm && !/^select executive$/i.test(item.text) && !/^left employee/i.test(item.text));

  const exact = list.filter((item) => item.norm === q);
  if (exact.length === 1) return { status: 'matched', query, match: exact[0], candidates: exact };
  if (exact.length > 1) return { status: 'ambiguous', query, match: null, candidates: exact };

  const starts = list.filter((item) => item.norm.startsWith(q) || q.startsWith(item.norm));
  if (starts.length === 1) return { status: 'matched', query, match: starts[0], candidates: starts };
  if (starts.length > 1) return { status: 'ambiguous', query, match: null, candidates: starts };

  const tokens = q.split(' ').filter(Boolean);
  if (tokens.length === 1) {
    const first = list.filter((item) => item.norm.split(' ')[0] === tokens[0]);
    if (first.length === 1) return { status: 'matched', query, match: first[0], candidates: first };
    if (first.length > 1) return { status: 'ambiguous', query, match: null, candidates: first };
  } else {
    const allTokens = list.filter((item) => tokens.every((token) => item.norm.split(' ').includes(token)));
    if (allTokens.length === 1) return { status: 'matched', query, match: allTokens[0], candidates: allTokens };
    if (allTokens.length > 1) return { status: 'ambiguous', query, match: null, candidates: allTokens };
  }

  const contains = list.filter((item) => item.norm.includes(q) || q.includes(item.norm));
  if (contains.length === 1) return { status: 'matched', query, match: contains[0], candidates: contains };
  if (contains.length > 1) return { status: 'ambiguous', query, match: null, candidates: contains };

  return { status: 'unmatched', query, match: null, candidates: [] };
}

module.exports = {
  parseWhatsAppPaste,
  matchExecutive,
  extractPhones,
  extractExecutive,
  normalizePhone,
  normalizeName,
  last7DaysWindow,
  dateFilterWindow,
  normalizeDateFilter,
  parseHeaderDate,
};
