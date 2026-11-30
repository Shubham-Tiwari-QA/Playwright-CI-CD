const fs = require('fs');
const path = require('path');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function istStamp(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
    .format(date)
    .replace(', ', 'T')
    .replace(/\//g, '-');
}

function istDateKey(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function createLogger(logDir) {
  ensureDir(logDir);
  const filePath = path.join(logDir, `crm-report-${istDateKey()}.log`);

  function write(level, message, meta) {
    const line = `[${istStamp()}] [${level}] ${message}${
      meta ? ` ${JSON.stringify(meta)}` : ''
    }`;
    fs.appendFileSync(filePath, `${line}\n`, 'utf8');
    const printer = level === 'ERROR' ? console.error : console.log;
    printer(line);
  }

  return {
    filePath,
    info: (message, meta) => write('INFO', message, meta),
    warn: (message, meta) => write('WARN', message, meta),
    error: (message, meta) => write('ERROR', message, meta),
  };
}

module.exports = {
  ensureDir,
  istStamp,
  istDateKey,
  createLogger,
};
