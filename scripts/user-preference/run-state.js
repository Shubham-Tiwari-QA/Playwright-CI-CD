const fs = require('fs');
const path = require('path');

function resolveTarget(raw) {
  const t = String(raw || process.env.USER_PREF_TARGET || 'stage')
    .toLowerCase()
    .trim();
  if (t === 'prod' || t === 'live' || t === 'production') return 'prod';
  return 'stage';
}

function statePathFor(target) {
  const t = resolveTarget(target);
  return path.join(__dirname, `last-run.${t}.json`);
}

function readRunState(target) {
  const STATE_PATH = statePathFor(target);
  try {
    if (!fs.existsSync(STATE_PATH)) {
      // migrate old single last-run.json once for stage
      const legacy = path.join(__dirname, 'last-run.json');
      if (resolveTarget(target) === 'stage' && fs.existsSync(legacy)) {
        return JSON.parse(fs.readFileSync(legacy, 'utf8') || '{}');
      }
      return {};
    }
    return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8') || '{}');
  } catch (_) {
    return {};
  }
}

function writeRunState(patch = {}, target) {
  const STATE_PATH = statePathFor(target || patch.target);
  const prev = readRunState(target || patch.target);
  const next = {
    ...prev,
    ...patch,
    target: resolveTarget(target || patch.target || prev.target),
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(STATE_PATH, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

/**
 * USER_PREF_STEPS examples:
 *  all | preference | demo | assign | complete
 *  preference,demo
 *  assign,complete
 */
function parseSteps(raw) {
  const text = String(raw || process.env.USER_PREF_STEPS || 'all')
    .toLowerCase()
    .trim();
  if (!text || text === 'all' || text === 'full') {
    return ['preference', 'demo', 'assign', 'complete'];
  }
  const allowed = new Set(['preference', 'demo', 'assign', 'complete']);
  const steps = text
    .split(/[,+\s|]+/)
    .map((s) => s.trim())
    .filter((s) => allowed.has(s));
  return steps.length ? [...new Set(steps)] : ['preference', 'demo', 'assign', 'complete'];
}

function wantsStep(steps, name) {
  return (steps || parseSteps()).includes(name);
}

module.exports = {
  resolveTarget,
  statePathFor,
  readRunState,
  writeRunState,
  parseSteps,
  wantsStep,
};
