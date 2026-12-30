/**
 * Parse WhatsApp assignment chats into phone → executive rows.
 * Works on pasted conversations like:
 *   [9:20 AM, 12/28/2026] Name: 9876543210 please assign to Shalini Gupta
 */

const ASSIGN_VERB_RE = /\b(?:re-?)?(?:a+s+[aei]?g+n\w*|a+s+[ie]ng(?:e?d)?|a+s+g+i+n\w*|a+ss+i+n(?:e?d)?|a+s+a?g[ae]in\w*|allot(?:ted)?|allocat(?:e|ed)|transfer(?:red)?)\b/i;
const ASSIGN_TARGET_RE = /(?:\b(?:into|onto|in to|on to|to|too)\b|\b(?:name|account|id)\s+of\b|->|=>|→)\s*[:-]?\s*(.+)$/i;
const ASSIGN_LOOSE_TARGET_RE = /(?:\b(?:for|under|with|in)\b|:)\s*[:-]?\s*(.+)$/i;
const FILLER = new Set(['this', 'these', 'those', 'that', 'the', 'it', 'them', 'all', 'both', 'above', 'below', 'following',
  'lead', 'leads', 'number', 'numbers', 'num', 'no', 'nos', 'phone', 'mobile', 'contact', 'contacts', 'customer', 'client',
  'data', 'user', 'now', 'again', 'urgently', 'urgent', 'asap', 'please', 'pls', 'plz', 'kindly', 'also', 'quickly', 'immediately',
  'back', 'kar', 'karo', 'kardo', 'do', 'kr', 'kro', 'krdo', 'dijiye', 'dedo', 'de', 'dena', 'a', 'an', 'one', 'two', 'three',
  'my', 'new', 'old', 'given', 'mentioned', 'same', 'here', 'there', 'sir', 'mam', 'maam', 'madam', 'bhai', 'bhaiya', 'ji',
  'ye', 'yeh', 'ise', 'isko', 'is', 'in', 'inke', 'inko', 'sab', 'ko', 'ki', 'ke', 'ka', 'hai', 'h', 'na', 'fast', 'soon', 'today']);
const STOP_RE = /\s+(?:please|pls|plz|kindly|thanks|thank|thx|asap|urgently|urgent|immediately|quickly|fast|soon|now|today|as|so|because|since|for|from|and|or|to|in|on|at|with|by|want|wants|need|needs|customer|client|parent|mother|father|is|was|has|have|will|can|he|she|we|kar|karo|kardo|kr|kro|krdo|ko|ki|ke|ka|account|bucket|team|id|name|crm|panel|dashboard|profile|login|lead|leads|this|these)\b.*$/i;
const TITLE_RE = /^(?:(?:mr|mrs|ms|miss|sir|mam|maam|ma'am|madam|team|executive|exec|agent|counsellor|counselor|the|name|account|id)\b[.\s:]*)+/i;
const NOT_A_NAME_RE = /^(?:me|myself|us|you|him|her|someone|anyone|anybody|somebody|other|another|crm|sales|sale|call|follow|demo|check|request|requests|karna|krna|karni|krni|nahi|nhi|not|done|ho|hua|hoga|already|by|from|of|or|and|is|was|be|been|pending|status|list|process|details|to|for|with|under|into|onto)$/i;

const TIME = '\\d{1,2}:\\d{2}(?::\\d{2})?\\s*(?:[AP]\\.?M\\.?)?';
const DATE = '\\d{1,2}[/.\\-]\\d{1,2}[/.\\-]\\d{2,4}';
const HEADER_RE = new RegExp(
  `^\\s*(?:\\[(?:${TIME},?\\s*${DATE}|${DATE},?\\s*${TIME}|${DATE})\\]|(?:${DATE},?\\s*${TIME})\\s+-)\\s*([^:]{1,80}?):\\s*`,
  'i'
);

function nfkc(text) {
  return String(text || '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '');
}

function stripMentions(text) {
  return nfkc(text)
    // "assign to @Abhay Singh" names the executive.
    .replace(/(\b(?:into|onto|to|for)\s*:?\s*)@~?\s*/gi, '$1')
    .replace(/@~?[\w .'-]+/g, (mention) => {
      const stop = mention.search(/\b(?:please|pls|plz|kindly|can|could)\b/i);
      const verb = mention.search(ASSIGN_VERB_RE);
      const cut = [stop, verb].filter((i) => i >= 0).sort((a, b) => a - b)[0];
      return cut === undefined ? ' ' : ` ${mention.slice(cut)}`;
    })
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
  let name = stripMentions(raw)
    .replace(/[*_~`"]/g, ' ')
    .replace(/^[^A-Za-z]+/, '')
    .replace(TITLE_RE, '');
  name = name.split(/[,;!?()\[\]/|:+]|\s[-–—]+\s|(?<=[A-Za-z]{2})\.(?:\s|$)|\s\d{4,}/)[0];
  name = name.replace(/[^A-Za-z0-9 .'-]/g, ' ').replace(/\s+/g, ' ').trim();
  name = name.replace(STOP_RE, '');
  name = name.replace(/\s+(?:ji|sir|mam|maam|ma'am|madam|bhaiya|didi)$/i, '');
  name = name.replace(/\b(please|kindly|assign|this|lead|leads|to)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  return name.replace(/[.'\s-]+$/, '').slice(0, 60).trim();
}

function usableName(name) {
  const first = String(name || '').split(' ')[0].toLowerCase();
  return !!first && !FILLER.has(first) && !NOT_A_NAME_RE.test(first);
}

function extractExecutive(text) {
  const cleaned = stripMentions(text).replace(/[*_~`]/g, ' ').replace(/\s+/g, ' ').trim();
  const verbs = [...cleaned.matchAll(new RegExp(ASSIGN_VERB_RE.source, 'gi'))];
  if (!verbs.length) return '';

  // "already assigned to A, please reassign to B": the last explicit request wins.
  let found = '';
  for (const verb of verbs) {
    const after = cleaned.slice(verb.index + verb[0].length).replace(/(?:\+?91[\s-]*)?\d(?:[\s-]*\d){7,}/g, ' ');
    const target = after.match(ASSIGN_TARGET_RE);
    const name = target ? cleanExecutiveName(target[1]) : '';
    if (usableName(name)) {
      if (!found || !/(?:ed|ing)$/i.test(verb[0])) found = name;
    }
  }
  if (found) return found;

  const verb = verbs[0];
  const after = cleaned.slice(verb.index + verb[0].length).replace(/(?:\+?91[\s-]*)?\d(?:[\s-]*\d){7,}/g, ' ');

  // "Prince Gupta ko assign kar do"
  const before = cleaned.slice(0, verb.index).match(/([A-Za-z][A-Za-z .'-]{1,60}?)\s+(?:ko|k|ke|ki|me|mein|mai|par|pe)(?:\s+(?:naam|name|account|id|bucket)(?:\s+(?:se|me|mein|par|pe))?)?\s*$/i);
  if (before) {
    const words = before[1].trim().split(/\s+/);
    const kept = [];
    for (let i = words.length - 1; i >= 0 && kept.length < 3; i -= 1) {
      if (FILLER.has(words[i].toLowerCase()) || NOT_A_NAME_RE.test(words[i])) break;
      kept.unshift(words[i]);
    }
    if (kept.length) return cleanExecutiveName(kept.join(' '));
  }

  const loose = after.match(ASSIGN_LOOSE_TARGET_RE);
  if (loose) {
    const name = cleanExecutiveName(loose[1]);
    if (usableName(name)) return name;
  }

  // "assign Prince Gupta" without a preposition.
  if (!loose && !ASSIGN_TARGET_RE.test(after) && /^(?:re-?)?a+s/i.test(verb[0]) && !/(?:ed|ing|ment|ments)$/i.test(verb[0])) {
    const words = after.replace(/^[\s\-:]+/, '').split(/\s+/).filter(Boolean);
    while (words.length && FILLER.has(words[0].toLowerCase())) words.shift();
    const name = cleanExecutiveName(words.slice(0, 4).join(' '));
    if (name.length > 2 && usableName(name)) return name;
  }
  return '';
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
  const us = text.match(/(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})/);
  if (!us) return null;
  const dayFirst = Number(us[1]) > 12;
  const month = Number(us[dayFirst ? 2 : 1]);
  const day = Number(us[dayFirst ? 1 : 2]);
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
  const match = String(header || '').match(HEADER_RE);
  if (!match) return null;
  const normalized = normalizePhone(match[1]);
  return normalized.valid ? { raw: match[1].trim(), phone: normalized.phone, valid: true } : null;
}

function lineExecutive(lines, index) {
  const line = lines[index];
  if (!ASSIGN_VERB_RE.test(stripMentions(line))) return { executive: '', used: 0 };
  const executive = extractExecutive(line);
  if (executive) return { executive, used: 0 };
  // The name can wrap onto the next line: "please assign to\nAbhay Singh".
  const next = lines[index + 1];
  if (next && next.trim() && !extractPhones(next).length && /\b(?:to|into|onto|for)\s*:?\s*$/i.test(line.trim())) {
    return { executive: extractExecutive(`${line} ${next}`), used: 1 };
  }
  return { executive: '', used: 0 };
}

// Pair each phone with its own assignment line, so one WhatsApp message can
// request different executives for different leads.
function assignmentGroups(message) {
  const groups = [];
  let pending = [];
  let lines = [];
  let leading = '';

  const flush = (executive) => {
    groups.push({ phones: pending, executive, source: lines.join('\n').trim() });
    pending = [];
    lines = [];
  };

  const sender = senderPhone(message.header);
  const body = String(message.body || '').split('\n');
  const laterPhones = extractPhones(body.slice(1).join('\n')).length > 0;
  const laterRequest = body.slice(1).some((l) => extractExecutive(l));
  const senderIsLead = sender && !(laterPhones && (!laterRequest || /\b(?:these|below|following|all)\b/i.test(body[0])));
  for (let index = 0; index < body.length; index += 1) {
    const line = body[index];
    const found = extractPhones(line);
    const { executive, used } = lineExecutive(body, index);
    if (executive && leading && pending.length) flush(leading);
    if (index === 0 && !found.length && senderIsLead && executive) {
      pending.push(sender);
      lines.push(`${sender.raw}: ${line}`.trim());
    } else {
      pending.push(...found.filter((p) => !pending.some((x) => x.phone === p.phone)));
      lines.push(line);
    }
    if (used) {
      lines.push(body[index + 1]);
      index += 1;
    }
    if (!executive) continue;
    if (pending.length) {
      leading = '';
      flush(executive);
    } else {
      leading = executive;
    }
  }
  if (pending.length || lines.some((l) => l.trim())) flush(leading);
  return groups;
}

function senderName(header) {
  const match = String(header || '').match(HEADER_RE);
  return match ? match[1].trim().toLowerCase() : '';
}

// WhatsApp users often send the numbers and the request as consecutive messages.
function groupedMessages(messages) {
  const all = messages.map(assignmentGroups);
  const onlyPhones = (g) => g && g.phones.length && !g.executive;
  const onlyExecutive = (g) => g && !g.phones.length && g.executive;
  const join = (phones, request) => {
    phones.executive = request.executive;
    phones.source = `${phones.source}\n${request.source}`;
    request.executive = '';
  };
  for (let i = 1; i < messages.length; i += 1) {
    const who = senderName(messages[i].header);
    if (!who || who !== senderName(messages[i - 1].header)) continue;
    const prev = all[i - 1][all[i - 1].length - 1];
    const next = all[i][0];
    if (onlyPhones(prev) && onlyExecutive(next)) join(prev, next);
    else if (onlyExecutive(prev) && onlyPhones(next)) join(next, prev);
  }
  return all;
}

// WhatsApp puts the sender's number before the colon when the contact is not saved.
// It is reported separately and only becomes a lead when the user includes it.
function senderTarget(groups) {
  return groups.find((g) => g.executive && g.phones.length) || groups.find((g) => g.executive) || null;
}

function parseWhatsAppPaste(text, options = {}) {
  const dateFilter = normalizeDateFilter(options);
  const window = dateFilterWindow(dateFilter, options.now || new Date());
  const messages = splitMessages(text);
  const rows = [];
  const warnings = [];
  let skippedOld = 0;
  const grouped = groupedMessages(messages);
  const includeSenders = new Set((Array.isArray(options.includeSenders) ? options.includeSenders : [])
    .map((p) => normalizePhone(p).phone));
  const senders = new Map();
  const inWindow = (message) => !(window && message.date && (message.date < window.start || message.date > window.end));
  const leadPhones = new Set(grouped.flatMap((groups, i) => (inWindow(messages[i])
    ? groups.flatMap((g) => g.phones.map((p) => p.phone)) : [])));

  messages.forEach((message, index) => {
    if (!inWindow(message)) {
      skippedOld += 1;
      return;
    }
    const sender = senderPhone(message.header);
    const senderLabel = sender ? sender.raw : (message.header.match(HEADER_RE) || [])[1] || '';
    if (sender && !leadPhones.has(sender.phone)) {
      const target = senderTarget(grouped[index]);
      const included = includeSenders.has(sender.phone);
      if (target) {
        senders.set(sender.phone, { phone: sender.phone, rawPhone: sender.raw, executive: target.executive, included });
        if (included) target.phones = [{ ...sender, isSender: true }, ...target.phones];
      }
    }
    grouped[index].forEach(({ phones, executive, source }) => {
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
          sender: senderLabel.trim(),
          isSender: !!item.isSender,
          source: source.slice(0, 240),
          request: source.split('\n').filter((l) => ASSIGN_VERB_RE.test(l) || /\b(?:give|send|move|shift|forward|put|add)\b.*\b(?:to|into)\b/i.test(l)).join('\n').slice(0, 400),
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
    if (prev && prev.executive && !row.executive) return;
    byPhone.set(row.phone, row);
  });

  return {
    rows: [...byPhone.values()],
    senders: [...senders.values()],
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

function nameKey(value) {
  return nfkc(value).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Collapses common spelling variants: Agrawal/Agarwal, Chouhan/Chauhan, Vaishnavi/Vaaishnavi.
function soundKey(word) {
  return word
    .replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/w/g, 'v').replace(/z/g, 'j').replace(/q/g, 'k')
    .replace(/ee|ie|y/g, 'i').replace(/oo|ou|au/g, 'u')
    .replace(/([bcdgjklmnprstv])h/g, '$1')
    .replace(/(.)\1+/g, '$1');
}

function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j += 1) d[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

function wordDistance(a, b, strict = false) {
  if (a === b) return 0;
  const x = soundKey(a);
  const y = soundKey(b);
  if (x === y) return 0.5;
  if (x[0] !== y[0] && a[0] !== b[0]) return Infinity;
  const len = Math.min(x.length, y.length);
  const dist = editDistance(x, y);
  if (strict) return len >= 6 && dist <= 1 ? 1 : Infinity;
  if (len >= 3 && dist <= 1 && Math.max(a.length, b.length) >= 4) return 1;
  if (len >= 7 && dist <= 2) return 2;
  return Infinity;
}

function pick(query, candidates, extra = {}) {
  if (candidates.length === 1) return { status: 'matched', query, match: candidates[0], candidates, ...extra };
  if (candidates.length > 1) return { status: 'ambiguous', query, match: null, candidates };
  return null;
}

function executiveList(executives) {
  const seen = new Set();
  return (executives || [])
    .map((item) => {
      const text = String(item.text || item.label || '').replace(/\s+/g, ' ').trim();
      const norm = normalizeName(text);
      return { value: String(item.value || ''), text, norm, key: nameKey(text), words: norm.split(' ') };
    })
    .filter((item) => {
      if (!item.text || !item.norm || /^select\b/i.test(item.text)) return false;
      if (item.value && seen.has(item.value)) return false;
      seen.add(item.value);
      return true;
    });
}

const isLeft = (item) => /^left employee/i.test(item.text);

function matchExecutive(query, executives) {
  const q = normalizeName(query);
  if (!q) {
    return { status: 'missing', query, match: null, candidates: [] };
  }

  const everyone = executiveList(executives);
  const list = everyone.filter((item) => !isLeft(item));
  const key = nameKey(query);
  const tokens = q.split(' ');
  const find = (fn, extra) => pick(query, list.filter(fn), extra);

  // Exact name, keeping suffixes such as "Chandan Jha 1".
  const exact = find((item) => item.key === key) || find((item) => item.norm === q)
    || find((item) => item.norm.replace(/ /g, '') === q.replace(/ /g, ''));
  if (exact) return exact;

  const starts = find((item) => item.norm.startsWith(`${q} `) || (q.length >= 3 && item.norm.startsWith(q)));
  if (starts) return starts;

  // Full CRM name followed by extra words: "Abhishek Kumar sale". Prefer the longest name.
  const prefix = list.filter((item) => item.words.length > 1 && q.startsWith(`${item.norm} `));
  if (prefix.length) {
    const longest = Math.max(...prefix.map((item) => item.norm.length));
    const best = prefix.filter((item) => item.norm.length === longest);
    const extra = tokens[best[0].words.length];
    const longer = list.filter((item) => item.norm.startsWith(`${best[0].norm} `)
      && wordDistance(extra, item.words[best[0].words.length]) !== Infinity);
    return pick(query, longer.length ? longer : best);
  }

  const allTokens = find((item) => tokens.every((t) => item.words.includes(t)));
  if (allTokens) return allTokens;

  // Initials or partial surname: "Abhay S".
  if (tokens.length > 1) {
    const partial = find((item) => item.words[0] === tokens[0]
      && tokens.slice(1).every((t) => item.words.slice(1).some((w) => w.startsWith(t))));
    if (partial) return partial;
  }

  // Spelling variants.
  const scored = list.map((item) => {
    let score = wordDistance(tokens[0], item.words[0], tokens.length === 1);
    for (const t of tokens.slice(1)) {
      if (score === Infinity) break;
      score += Math.min(...item.words.slice(1).map((w) => wordDistance(t, w)), Infinity);
    }
    return { item, score };
  }).filter((s) => s.score !== Infinity && s.score <= 2.5);
  if (scored.length) {
    const best = Math.min(...scored.map((s) => s.score));
    return pick(query, scored.filter((s) => s.score === best).map((s) => s.item), { fuzzy: true });
  }

  const contains = tokens.length === 1 && q.length >= 4 ? find((item) => item.words.some((w) => w.startsWith(q))) : null;
  if (contains) return contains;

  const left = tokens.length > 1
    ? everyone.filter((item) => isLeft(item) && ` ${item.norm} `.includes(` ${q} `))
    : [];
  const similar = list.filter((item) => item.words[0] === tokens[0] || wordDistance(tokens[0], item.words[0]) !== Infinity)
    .slice(0, 5);
  return {
    status: 'unmatched',
    query,
    match: null,
    candidates: [],
    suggestions: similar.map((item) => item.text),
    leftEmployee: left.length ? left[0].text : '',
  };
}

function findFullNames(text, executives) {
  const haystack = ` ${normalizeName(text)} `;
  const names = [...new Set(executiveList(executives)
    .filter((item) => !isLeft(item) && item.words.length > 1 && haystack.includes(` ${item.norm} `))
    .map((item) => item.norm))];
  return names.filter((n) => !names.some((o) => o !== n && o.includes(n)));
}

// Match a parsed row, falling back to a CRM executive's full name written on the request line.
function matchRow(row, executives) {
  const match = matchExecutive(row.executive, executives);
  if (match.status === 'matched' || match.status === 'ambiguous' || match.leftEmployee) return match;
  const lines = stripMentions(row.request || row.source || '').split('\n');
  const verbLines = lines.filter((l) => ASSIGN_VERB_RE.test(l) || /\b(?:give|send|move|shift|forward|put|add)\b.*\b(?:to|into)\b/i.test(l));
  let scope = '';
  if (row.executive) {
    scope = row.executive;
  } else if (verbLines.length) {
    scope = verbLines.map((l) => l.replace(/\bfrom\s+[A-Za-z .]+?(?=\bto\b|$)/gi, ' ')).join('\n');
  } else {
    // "9876543210 - Abhay Singh" with no other wording.
    const rest = normalizeName(lines.join(' ')).split(' ').filter((w) => w && !FILLER.has(w) && !/^(?:to|for)$/.test(w)).join(' ');
    if (findFullNames(rest, executives).includes(rest)) scope = rest;
  }
  const names = scope ? findFullNames(scope, executives) : [];
  if (names.length !== 1) return match;
  return { ...matchExecutive(names[0], executives), query: row.executive || names[0] };
}

module.exports = {
  parseWhatsAppPaste,
  matchExecutive,
  matchRow,
  extractPhones,
  extractExecutive,
  normalizePhone,
  normalizeName,
  last7DaysWindow,
  dateFilterWindow,
  normalizeDateFilter,
  parseHeaderDate,
};
