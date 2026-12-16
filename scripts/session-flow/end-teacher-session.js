const { chromium } = require('playwright');
const { loadSessionFlowConfig } = require('../../test-data/sessionFlow');
const { loginAsTeacher } = require('../../tests/helpers/auth');
const { openBatches, dismissSweetOverlay } = require('../../tests/helpers/portal');

async function endClassOnSessionPage(page, sessionId, teacherBaseUrl) {
  await page.goto(`${teacherBaseUrl}/session/${sessionId}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForTimeout(3000);
  await dismissSweetOverlay(page);

  const endBtn = page.locator('#btnEndClasswithAttendance').first();
  await endBtn.waitFor({ state: 'visible', timeout: 20000 });
  console.log(`Clicking End Class on session ${sessionId}`);
  await endBtn.click();

  const attendanceModal = page.locator('#modalAddStudentAttendance');
  await attendanceModal.waitFor({ state: 'visible', timeout: 15000 });
  console.log('Students Attendance modal open');

  await page.evaluate(() => {
    document
      .querySelectorAll('#modalAddStudentAttendance input[type="radio"][value="present"]')
      .forEach((input) => {
        input.checked = true;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
  });

  await attendanceModal.locator('button.submitAtt').click();
  console.log('Saved student attendance');

  // Wait for End Session feedback modal (opens after successful attendance save)
  await page.waitForFunction(
    () => {
      const end = document.querySelector('#sessionEndWithFeedback');
      return end && getComputedStyle(end).display !== 'none';
    },
    { timeout: 20000 }
  );
  console.log('End Session modal open — marking completed');

  await page.evaluate(() => {
    const end = document.querySelector('#sessionEndWithFeedback');
    const remark = end.querySelector('#endRemarkToEnd, input[name="remark"], textarea');
    if (remark && !String(remark.value || '').trim()) {
      remark.value = 'Automation end session';
      remark.dispatchEvent(new Event('input', { bubbles: true }));
      remark.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const completed = end.querySelector('#statusComplete, input[name="teacher_feedback_status"][value="completed"]');
    if (completed) {
      completed.checked = true;
      completed.dispatchEvent(new Event('change', { bubbles: true }));
      completed.dispatchEvent(new Event('click', { bubbles: true }));
    }
  });

  await page.locator('#endSessionBtn').click({ force: true });
  await page.waitForTimeout(3000);

  // Visible sweet success only (ignore hidden template)
  await page
    .evaluate(() => {
      const el = [...document.querySelectorAll('.sweet-alert')].find(
        (node) => getComputedStyle(node).display !== 'none'
      );
      const btn = el && el.querySelector('button.confirm');
      if (btn) btn.click();
    })
    .catch(() => {});
  await page.waitForTimeout(1000);
}

async function readSessionCardText(page, batchId, sessionId, teacherBaseUrl) {
  await page.goto(`${teacherBaseUrl}/batch/${batchId}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForTimeout(3000);
  await dismissSweetOverlay(page);

  // Default teacher view is Upcoming — ended sessions sit under Done / All.
  for (const name of ['Done', 'All', 'Upcoming']) {
    const tab = page.getByText(name, { exact: false }).first();
    if (await tab.isVisible().catch(() => false)) {
      await tab.click({ force: true }).catch(() => {});
      await page.waitForTimeout(700);
      await dismissSweetOverlay(page);
    }
    const card = page
      .locator('.card-box')
      .filter({ hasText: new RegExp(`Session Id:\\s*${sessionId}\\b`, 'i') })
      .first();
    if (await card.isVisible().catch(() => false)) {
      return ((await card.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    }
  }
  return 'card not listed';
}

async function main() {
  const config = loadSessionFlowConfig();
  const batchId = process.env.SESSION_FLOW_END_BATCH_ID || config.batchId;
  const sessionId = process.env.SESSION_FLOW_END_SESSION_ID || config.sessionId;
  if (!batchId || !sessionId) {
    throw new Error('Choose both Batch ID and Session ID before ending a session.');
  }

  process.env.TEACHER_BASE_URL = config.teacherBaseUrl;
  process.env.TEACHER_LOGIN_URL = config.teacherLoginUrl;

  const browser = await chromium.launch({
    channel: config.browserChannel || 'chrome',
    headless: false,
  });
  try {
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      ...(config.httpCredentials ? { httpCredentials: config.httpCredentials } : {}),
    });
    const page = await context.newPage();
    const batchesLink = await loginAsTeacher(page, {
      phone: config.teacherPhone,
      otp: config.teacherOtp,
    });
    await openBatches(page, batchesLink);

    const before = await readSessionCardText(
      page,
      batchId,
      sessionId,
      config.teacherBaseUrl
    );
    console.log(`Batch card before: ${before.slice(0, 160)}`);
    if (/\bdone\b/i.test(before) && !/\bongoing\b/i.test(before)) {
      console.log(
        `SUCCESS: Session already ended · batch ${batchId} · session ${sessionId}`
      );
      await context.close();
      return;
    }

    console.log(`Ending session ${sessionId} on batch ${batchId}…`);
    try {
      await endClassOnSessionPage(page, sessionId, config.teacherBaseUrl);
    } catch (err) {
      const maybeDone = await readSessionCardText(
        page,
        batchId,
        sessionId,
        config.teacherBaseUrl
      );
      if (/\bdone\b/i.test(maybeDone) && !/\bongoing\b/i.test(maybeDone)) {
        console.log(
          `SUCCESS: Session already ended · batch ${batchId} · session ${sessionId} · ${maybeDone.slice(0, 120)}`
        );
        await context.close();
        return;
      }
      throw err;
    }

    const after = await readSessionCardText(
      page,
      batchId,
      sessionId,
      config.teacherBaseUrl
    );
    const stillOngoing = /\bongoing\b/i.test(after) || /End\s*Class/i.test(after);
    if (stillOngoing) {
      throw new Error(
        `Session ${sessionId} is still ongoing after End Class. Card: ${after.slice(0, 180)}`
      );
    }

    console.log(
      `SUCCESS: Teacher session ended and verified · batch ${batchId} · session ${sessionId} · ${after.slice(0, 120)}`
    );
    await context.close();
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(`ERROR: ${error.message}`);
  process.exitCode = 1;
});
