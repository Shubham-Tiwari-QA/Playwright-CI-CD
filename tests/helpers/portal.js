const { expect } = require('../fixtures');

async function dismissSweetOverlay(page) {
  const overlay = page.locator('.sweet-overlay').first();
  const alertBox = page.locator('.sweet-alert').first();
  const confirmButton = page.getByRole('button', {
    name: /^(OK|Okay !|Yes|Confirm|Close)$/i,
  });

  // Prefer clicking the OK/confirm button if present.
  for (let i = 0; i < 3; i += 1) {
    const btnVisible = await confirmButton.first().isVisible().catch(() => false);
    const overlayVisible = await overlay.isVisible().catch(() => false);
    if (!btnVisible && !overlayVisible) return false;

    if (btnVisible) {
      const message = (
        (await alertBox.innerText().catch(() => '')) || ''
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (message) console.log(`Confirmation popup: ${message}`);
      await confirmButton.first().click({ force: true }).catch(() => {});
      await page.waitForTimeout(800);
    }

    // If overlay still blocks clicks, remove it from DOM.
    const stillThere = await overlay.isVisible().catch(() => false);
    if (stillThere) {
      await page
        .evaluate(() => {
          document.querySelectorAll('.sweet-overlay, .sweet-alert').forEach((el) => {
            el.style.display = 'none';
            el.remove();
          });
          document.body.classList.remove('stop-scrolling');
        })
        .catch(() => {});
      await page.waitForTimeout(300);
    }
  }

  return true;
}

async function dismissNonPendingOk(page) {
  const pendingSessionsMessage = page.getByText(
    /You have pending sessions remaining/i
  ).first();

  const confirmButton = page.getByRole('button', {
    name: /^(OK|Okay !)$/,
  });

  if (
    await confirmButton.isVisible().catch(() => false) &&
    !(await pendingSessionsMessage.isVisible().catch(() => false))
  ) {
    const message = (await page.locator('.sweet-alert').innerText().catch(() => ''))
      .replace(/\s+/g, ' ')
      .trim();

    console.log(`Confirmation popup: ${message}`);
    await confirmButton.click({ force: true });
    await page.waitForTimeout(2000);
    await dismissSweetOverlay(page);
    return message;
  }

  // Live often leaves a sticky sweet-overlay after login even with pending message.
  await dismissSweetOverlay(page);
  return '';
}

function sessionCard(page, sessionId) {
  // Live cards: div.card-box[data-session-bucket] with session link inside.
  return page
    .locator('.card-box')
    .filter({
      has: page.locator(`a[href*="/teacher/session/${sessionId}"]`),
    })
    .first();
}

async function openBatches(page, batchesLink) {
  await dismissNonPendingOk(page);
  await dismissSweetOverlay(page);

  // Prefer direct navigation if click is still blocked.
  const href =
    (await batchesLink.getAttribute('href').catch(() => '')) ||
    '/teacher/batch';
  try {
    await batchesLink.click({ timeout: 8000 });
  } catch (err) {
    console.log(
      `Batches click blocked (${String(err && err.message ? err.message : err).slice(
        0,
        120
      )}) — navigating directly.`
    );
    const absolute = /^https?:\/\//i.test(href)
      ? href
      : new URL(href, page.url()).toString();
    await page.goto(absolute, { waitUntil: 'domcontentloaded' });
  }
  console.log('Batches opened.');
  await page.waitForTimeout(3000);
  await dismissSweetOverlay(page);
}

async function openBatchById(page, batchId) {
  await dismissSweetOverlay(page);

  const courseLink = page.locator(
    `a[href*="/teacher/batch/${batchId}"]`
  ).first();

  await expect(courseLink).toBeVisible({
    timeout: 15000,
  });

  try {
    await courseLink.click({ timeout: 8000 });
  } catch (err) {
    console.log(
      `Batch link click blocked — dismissing overlay and navigating directly (${String(
        err && err.message ? err.message : err
      ).slice(0, 100)})`
    );
    await dismissSweetOverlay(page);
    const origin = new URL(page.url()).origin;
    await page.goto(`${origin}/teacher/batch/${batchId}`, {
      waitUntil: 'domcontentloaded',
    });
  }
  await page.waitForTimeout(5000);
  await dismissSweetOverlay(page);

  await expect(page).toHaveURL(new RegExp(`/teacher/batch/${batchId}`), {
    timeout: 15000,
  });

  // Live often re-shows "pending sessions remaining" after batch load — clear it
  // so Mark Attendance / Create Meeting are clickable.
  await dismissSweetOverlay(page);

  console.log(`Batch ${batchId} is open.`);
}

async function verifySessionOnBatch(page, sessionId) {
  await dismissSweetOverlay(page);

  const link = page.locator(
    `a[href*="/teacher/session/${sessionId}"]`
  ).first();

  await link.scrollIntoViewIfNeeded();
  await expect(link).toBeVisible({
    timeout: 15000,
  });

  const card = sessionCard(page, sessionId);
  await expect(card).toContainText(new RegExp(`Session Id:\\s*${sessionId}`), {
    timeout: 15000,
  });

  console.log(`Session ${sessionId} is visible on the batch page.`);

  return card;
}

module.exports = {
  dismissSweetOverlay,
  dismissNonPendingOk,
  sessionCard,
  openBatches,
  openBatchById,
  verifySessionOnBatch,
};
