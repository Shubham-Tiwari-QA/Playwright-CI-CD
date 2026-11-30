const fs = require('fs');
const path = require('path');
const { ensureDir, istDateKey } = require('./logger');

function markerPath(stateDir, dateKey = istDateKey()) {
  return path.join(stateDir, `sent-${dateKey}.json`);
}

function alreadySentToday(stateDir, dateKey = istDateKey()) {
  return fs.existsSync(markerPath(stateDir, dateKey));
}

function markSent(stateDir, payload, dateKey = istDateKey()) {
  ensureDir(stateDir);
  const target = markerPath(stateDir, dateKey);
  fs.writeFileSync(
    target,
    JSON.stringify(
      {
        dateKey,
        sentAtIst: new Date().toISOString(),
        ...payload,
      },
      null,
      2
    ),
    'utf8'
  );
  return target;
}

function readSentMarker(stateDir, dateKey = istDateKey()) {
  const target = markerPath(stateDir, dateKey);
  if (!fs.existsSync(target)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(target, 'utf8'));
}

module.exports = {
  markerPath,
  alreadySentToday,
  markSent,
  readSentMarker,
};
