const fs = require('fs');

/**
 * Load KEY=value pairs from a local env file without overriding variables
 * already present in the process environment.
 */
function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const separator = trimmed.indexOf('=');

    if (separator === -1) {
      continue;
    }

    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

/**
 * 10-digit Indian mobile starting with 9. Unique per call so staging
 * does not collide with a record created by an earlier run.
 */
function uniqueIndianMobile() {
  const tail = `${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(-9);
  return `9${tail}`;
}

/**
 * Preferred-date value accepted by the demo form datetime picker: 26-Nov-2026.
 */
function futurePreferredDate(daysAhead = 2) {
  const date = new Date();
  date.setDate(date.getDate() + daysAhead);

  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = String(date.getDate()).padStart(2, '0');

  return `${day}-${months[date.getMonth()]}-${date.getFullYear()}`;
}

/** Today's date in demo picker format (e.g. 09-Dec-2026). */
function currentPreferredDate(date = new Date()) {
  if (date instanceof Date && !Number.isNaN(date.getTime())) {
    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    const day = String(date.getDate()).padStart(2, '0');
    return `${day}-${months[date.getMonth()]}-${date.getFullYear()}`;
  }
  return futurePreferredDate(0);
}

/**
 * Current local time in demo picker format (e.g. 01:55 PM).
 * Minutes rounded to nearest 5 so timepicker accepts the value.
 * @param {Date} [date]
 * @param {{ minutesBehind?: number }} [opts] — e.g. live demo = now - 15 min
 */
function currentPreferredTime(date = new Date(), opts = {}) {
  const behind = Number(opts.minutesBehind || 0) || 0;
  const d = new Date((date instanceof Date ? date : new Date()).getTime() - behind * 60 * 1000);
  let hours = d.getHours();
  let minutes = d.getMinutes();
  minutes = Math.round(minutes / 5) * 5;
  if (minutes === 60) {
    minutes = 0;
    hours = (hours + 1) % 24;
  }
  const ampm = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 || 12;
  return `${String(hour12).padStart(2, '0')}:${String(minutes).padStart(2, '0')} ${ampm}`;
}

/** Date+time for demo: optional minutes behind "now" (live = 15). */
function preferredScheduleNow(opts = {}) {
  const behind = Number(opts.minutesBehind || 0) || 0;
  const d = new Date(Date.now() - behind * 60 * 1000);
  return {
    preferredDate: currentPreferredDate(d),
    preferredTime: currentPreferredTime(d, { minutesBehind: 0 }),
    at: d,
  };
}

async function validationMessage(locator) {
  return locator.evaluate((element) => element.validationMessage);
}

/** Escape user/package text before building a RegExp (parentheses etc.). */
function escapeRegExp(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = {
  loadEnvFile,
  uniqueIndianMobile,
  futurePreferredDate,
  currentPreferredDate,
  currentPreferredTime,
  preferredScheduleNow,
  validationMessage,
  escapeRegExp,
};
