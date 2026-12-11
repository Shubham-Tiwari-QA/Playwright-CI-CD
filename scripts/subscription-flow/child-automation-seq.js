/**
 * Sequential student/batch names for subscription button buys.
 * Stagelearn #txtChildName is alpha-only (digits get stripped), so series uses
 * words: Child automation One, Two, Three… (stage/prod counters separate).
 */
const fs = require('fs');
const path = require('path');

const SEQ_PATH = path.join(__dirname, 'child-automation-seq.json');
const BASE_NAME = 'Child automation';

const UNDER_20 = [
  'Zero',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function numberToWords(n) {
  const num = Math.max(1, Math.floor(Number(n) || 1));
  if (num < 20) return UNDER_20[num];
  if (num < 100) {
    const t = Math.floor(num / 10);
    const r = num % 10;
    return r ? `${TENS[t]} ${UNDER_20[r]}` : TENS[t];
  }
  if (num < 1000) {
    const h = Math.floor(num / 100);
    const r = num % 100;
    const head = `${UNDER_20[h]} Hundred`;
    return r ? `${head} ${numberToWords(r)}` : head;
  }
  return `N${num}`;
}

function normalizeTarget(target) {
  const t = String(target || 'stage').toLowerCase();
  return t === 'prod' || t === 'live' || t === 'production' ? 'prod' : 'stage';
}

function readState() {
  try {
    if (!fs.existsSync(SEQ_PATH)) return { stage: 0, prod: 0 };
    const raw = JSON.parse(fs.readFileSync(SEQ_PATH, 'utf8'));
    return {
      stage: Math.max(0, Number(raw.stage) || 0),
      prod: Math.max(0, Number(raw.prod) || 0),
    };
  } catch (_) {
    return { stage: 0, prod: 0 };
  }
}

function writeState(state) {
  fs.writeFileSync(
    SEQ_PATH,
    JSON.stringify({ stage: state.stage, prod: state.prod }, null, 2) + '\n',
    'utf8'
  );
}

function nameFor(n) {
  return `${BASE_NAME} ${numberToWords(n)}`;
}

/**
 * Bump counter and return next name for this target.
 * @param {string} [target]
 * @returns {{ name: string, n: number, target: string }}
 */
function nextChildAutomationName(target) {
  const key = normalizeTarget(target);
  const state = readState();
  state[key] = (state[key] || 0) + 1;
  writeState(state);
  const n = state[key];
  return { name: nameFor(n), n, target: key };
}

/**
 * Peek next number without consuming (for UI hints).
 * @param {string} [target]
 */
function peekNextChildAutomationName(target) {
  const key = normalizeTarget(target);
  const state = readState();
  const n = (state[key] || 0) + 1;
  return { name: nameFor(n), n, target: key };
}

module.exports = {
  BASE_NAME,
  SEQ_PATH,
  numberToWords,
  nextChildAutomationName,
  peekNextChildAutomationName,
};
