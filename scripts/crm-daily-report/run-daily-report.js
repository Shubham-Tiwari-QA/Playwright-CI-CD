#!/usr/bin/env node
/**
 * Daily CRM lead report runner.
 * Intended for Windows Task Scheduler (headless). Safe to run manually for verification.
 *
 * Flags:
 *   --force     Ignore today's "already sent" marker and send again
 *   --dry-run   Fetch counts only; do not send email or write sent marker
 */
const path = require('path');
const { loadConfig } = require('./config');
const { createLogger, ensureDir, istDateKey } = require('./logger');
const { alreadySentToday, markSent, readSentMarker } = require('./dedupe');
const { fetchLeadCounts } = require('./crm-client');
const { sendLeadReport } = require('./email');

function parseArgs(argv) {
  return {
    // Always send email unless --dry-run. --force kept for compatibility.
    force: true,
    dryRun: argv.includes('--dry-run'),
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runOnce(config, logger, options) {
  const dateKey = istDateKey();

  if (!options.force && !options.dryRun && alreadySentToday(config.stateDir, dateKey)) {
    const existing = readSentMarker(config.stateDir, dateKey);
    logger.info('Duplicate prevention: report already sent today (IST). Skipping.', {
      dateKey,
      existing,
    });
    return { skipped: true, reason: 'already-sent', existing };
  }

  logger.info('Fetching CRM lead counts');
  const counts = await fetchLeadCounts(config, logger);
  logger.info('Lead counts fetched', {
    freshCount: counts.freshCount,
    repeatCount: counts.repeatCount,
    meta: counts.meta,
  });

  if (options.dryRun) {
    logger.info('Dry run complete — email not sent');
    return { skipped: false, dryRun: true, counts };
  }

  const mail = await sendLeadReport(
    config,
    {
      freshCount: counts.freshCount,
      repeatCount: counts.repeatCount,
    },
    logger
  );

  const marker = markSent(
    config.stateDir,
    {
      freshCount: counts.freshCount,
      repeatCount: counts.repeatCount,
      subject: mail.subject,
      messageId: mail.messageId,
    },
    dateKey
  );

  logger.info('Report email sent and marker written', {
    marker,
    messageId: mail.messageId,
  });

  return { skipped: false, counts, mail };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  let config;

  try {
    config = loadConfig();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }

  ensureDir(config.logDir);
  ensureDir(config.stateDir);
  ensureDir(config.artifactDir);

  const logger = createLogger(config.logDir);
  logger.info('CRM daily report starting', {
    cwd: process.cwd(),
    node: process.version,
    options,
    logFile: logger.filePath,
  });

  const maxAttempts = Math.max(1, config.retries.maxAttempts);
  let lastError;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      logger.info(`Attempt ${attempt}/${maxAttempts}`);
      const result = await runOnce(config, logger, options);
      logger.info('CRM daily report finished successfully', {
        skipped: result.skipped,
        dryRun: Boolean(result.dryRun),
      });
      return;
    } catch (error) {
      lastError = error;
      logger.error(`Attempt ${attempt} failed`, {
        message: error.message,
        stack: error.stack,
      });
      if (attempt < maxAttempts) {
        logger.info(`Retrying after ${config.retries.delayMs}ms`);
        await sleep(config.retries.delayMs);
      }
    }
  }

  logger.error('CRM daily report failed after all retries', {
    message: lastError && lastError.message,
  });
  process.exitCode = 1;
}

main();
