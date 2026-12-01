const { chromium } = require('playwright');

/**
 * Launch browser for CRM automation.
 * Prefers installed Google Chrome so runs stay reliable without Playwright browser downloads.
 * Default: headless (works for npm + Task Scheduler).
 * Debug: set CRM_HEADED=1
 */
async function launchCrmBrowser(options = {}) {
  const headed = String(process.env.CRM_HEADED || '').trim() === '1' || options.headed === true;
  const slowMo = headed ? Number(options.slowMo ?? 150) : 0;
  const launchOpts = {
    headless: !headed,
    slowMo,
    args: headed ? ['--start-maximized'] : [],
  };

  try {
    return await chromium.launch({ ...launchOpts, channel: 'chrome' });
  } catch (chromeErr) {
    try {
      return await chromium.launch(launchOpts);
    } catch (bundledErr) {
      const err = new Error(
        `Could not launch Chrome or Playwright Chromium.\n` +
          `Chrome: ${chromeErr.message}\n` +
          `Chromium: ${bundledErr.message}\n` +
          `Fix: install Google Chrome, or run: npx playwright install chromium`
      );
      err.cause = bundledErr;
      throw err;
    }
  }
}

function newCrmContext(browser, options = {}) {
  const headed = String(process.env.CRM_HEADED || '').trim() === '1' || options.headed === true;
  return browser.newContext({
    viewport: headed ? null : { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
  });
}

module.exports = {
  launchCrmBrowser,
  newCrmContext,
};
