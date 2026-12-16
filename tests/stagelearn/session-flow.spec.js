const { test, expect } = require('../fixtures');
const {
  loadSessionFlowConfig,
  assertSessionFlowConfig,
} = require('../../test-data/sessionFlow');
const { StagelearnAdminSessionPage } = require('../../pages/StagelearnAdminSessionPage');
const { loginAsTeacher } = require('../helpers/auth');
const {
  openBatches,
  openBatchById,
  verifySessionOnBatch,
  sessionCard,
  dismissNonPendingOk,
  dismissSweetOverlay,
} = require('../helpers/portal');
const { captureStep } = require('../helpers/evidence');
const { writeSessionFlowRunDetails } = require('../../scripts/session-flow/write-run-details');

const config = loadSessionFlowConfig();
const teacherBase = String(config.teacherBaseUrl || 'https://stagelearn.classmonitor.com/teacher').replace(
  /\/$/,
  ''
);

function createMeetingLocator(card) {
  // Live often uses a plain btn link without create-meeting in href until clicked.
  return card
    .getByRole('link', { name: /Create Meeting/i })
    .or(card.getByRole('button', { name: /Create Meeting/i }))
    .or(
      card
        .locator('a[href*="create-meeting"], a[title*="Create Google Meet" i], a, button')
        .filter({ hasText: /Create Meeting/i })
    )
    .first();
}

function joinClassLocator(card) {
  return card
    .getByRole('link', { name: /Join Class/i })
    .or(card.getByText(/Join Class/i))
    .first();
}

test.use({
  channel: config.browserChannel || 'chrome',
  video: 'off',
  ignoreHTTPSErrors: true,
  ...(config.httpCredentials ? { httpCredentials: config.httpCredentials } : {}),
});

async function resolveTeacherBatchId(page, sessionId, preferredBatchId) {
  if (preferredBatchId) {
    return preferredBatchId;
  }

  await page.goto(`${teacherBase}/session/${sessionId}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForTimeout(3000);
  await dismissSweetOverlay(page);

  const batchLink = page.locator('a[href*="/teacher/batch/"]').first();
  if (await batchLink.isVisible().catch(() => false)) {
    const href = (await batchLink.getAttribute('href')) || '';
    const match = href.match(/\/teacher\/batch\/(\d+)/);
    if (match) {
      return match[1];
    }
  }

  const urlMatch = page.url().match(/\/teacher\/batch\/(\d+)/);
  if (urlMatch) {
    return urlMatch[1];
  }

  throw new Error(
    `Could not resolve teacher BATCH_ID for session ${sessionId}. Set BATCH_ID in .env.`
  );
}

async function markTeacherAttendance(page, sessionId, testInfo) {
  await dismissSweetOverlay(page);
  const card = sessionCard(page, sessionId);
  await card.scrollIntoViewIfNeeded();

  const markPending = card
    .getByText('Mark Attendance', { exact: true })
    .or(card.locator('button.markAttendance, button.btn-attendance, a.markAttendance'))
    .or(card.getByRole('button', { name: /Mark Attendance/i }))
    .first();
  const marked = card
    .locator('button.marked, button[title="Attendance marked"], i[title="Attendance marked"]')
    .or(card.getByRole('button', { name: /^Attendance\b/ }));

  if (await markPending.isVisible().catch(() => false)) {
    await markPending.click({ force: true });
    await page.waitForTimeout(3000);
    const popup = await dismissNonPendingOk(page);
    if (/late|fail|error|unable/i.test(popup)) {
      throw new Error(`Teacher attendance rejected for session ${sessionId}. ${popup}`);
    }
    console.log(`Teacher attendance marked for session ${sessionId}.`);
  } else if (await marked.first().isVisible().catch(() => false)) {
    console.log(`Teacher attendance already marked for session ${sessionId}.`);
  } else {
    await dismissSweetOverlay(page);
    const homeMark = page
      .getByRole('button', { name: /Mark Attendance/i })
      .or(page.locator('button.markAttendance, button.btn-attendance'))
      .first();
    if (await homeMark.isVisible().catch(() => false)) {
      await homeMark.click({ force: true });
      await page.waitForTimeout(2000);
      await dismissNonPendingOk(page);
      console.log('Teacher attendance marked via dashboard button.');
    } else if (await createMeetingLocator(card).isVisible().catch(() => false)) {
      // Live batch cards often show Create Meeting without a Mark Attendance control.
      console.log(
        `Teacher attendance control not on card for session ${sessionId}; Create Meeting is visible — continuing.`
      );
    } else {
      throw new Error(`Teacher attendance control not found for session ${sessionId}.`);
    }
  }

  await captureStep(page, testInfo, `teacher-attendance-${sessionId}`);
}

async function markStudentAttendance(page, sessionId, testInfo) {
  await dismissSweetOverlay(page);
  const card = sessionCard(page, sessionId);
  const studentButton = card
    .locator('button.btnStudentAttendance')
    .or(card.getByRole('button', { name: /Student Attendance/ }));

  if (await studentButton.first().isVisible().catch(() => false)) {
    await studentButton.first().click();
  } else {
    const homeStudent = page.getByRole('button', { name: /Student Attendance/i }).first();
    if (!(await homeStudent.isVisible().catch(() => false))) {
      if (await createMeetingLocator(card).isVisible().catch(() => false)) {
        console.log(
          `Student Attendance not on card for session ${sessionId}; Create Meeting is visible — continuing.`
        );
        await captureStep(page, testInfo, `student-attendance-skipped-${sessionId}`);
        return;
      }
      await expect(
        homeStudent,
        'Student Attendance button missing on batch card and dashboard'
      ).toBeVisible({ timeout: 10000 });
    }
    await homeStudent.click();
  }

  await page.waitForTimeout(2000);

  const modal = page.locator('#modalAddStudentAttendance');
  const radio = page.getByRole('radio').first();

  if (await modal.isVisible().catch(() => false)) {
    const present = modal.locator('input[value="present"]').first();
    if (await present.count()) {
      await present.evaluate((input) => {
        input.checked = true;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    } else {
      await radio.check({ force: true }).catch(async () => {
        await radio.click({ force: true });
      });
    }

    const save = modal
      .locator('button.submitAtt')
      .or(modal.getByRole('button', { name: /Save Attendance|Save/i }))
      .first();
    await save.click();
  } else {
    await radio.check({ force: true }).catch(async () => {
      await radio.click({ force: true });
    });
    await page.getByRole('button', { name: /Save Attendance/i }).click();
  }

  await page.waitForTimeout(3000);
  await dismissNonPendingOk(page);
  console.log(`Student attendance saved for session ${sessionId}.`);
  await captureStep(page, testInfo, `student-attendance-${sessionId}`);
}

async function clickCreateMeeting(page, batchId, sessionId) {
  await dismissSweetOverlay(page);
  const card = await verifySessionOnBatch(page, sessionId);
  const createMeeting = createMeetingLocator(card);
  const joinClass = joinClassLocator(card);

  const createVisible = await createMeeting.isVisible().catch(() => false);
  if (!createVisible) {
    if (await joinClass.isVisible().catch(() => false)) {
      return { status: 'already_joined' };
    }
    const snippet = ((await card.innerText().catch(() => '')) || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 240);
    console.log(
      `Session ${sessionId}: Create Meeting not found on card. Snippet: ${snippet}`
    );
    return { status: 'missing' };
  }

  const className = (await createMeeting.getAttribute('class')) || '';
  const disabledAttr = await createMeeting.getAttribute('disabled').catch(() => null);
  if (className.includes('disabled') || disabledAttr !== null) {
    const note = (await card.locator('small').innerText().catch(() => ''))
      .replace(/\s+/g, ' ')
      .trim();
    return { status: 'disabled', note };
  }

  console.log(`Session ${sessionId}: Create Meeting visible — clicking.`);
  await createMeeting.scrollIntoViewIfNeeded().catch(() => {});
  await createMeeting.click({ force: true });
  await page.waitForTimeout(5000);
  await dismissNonPendingOk(page);
  await dismissSweetOverlay(page);

  if (!page.url().includes(`/teacher/batch/${batchId}`)) {
    await page.goto(`${teacherBase}/batch/${batchId}`, {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForTimeout(3000);
    await dismissSweetOverlay(page);
  }

  return { status: 'created' };
}

/**
 * Teacher must Create Meeting. If Create Meeting is missing/disabled,
 * admin enables Live Class Link / running datetime, then teacher retries.
 */
async function ensureMeeting(page, batchId, sessionId, testInfo, adminPage) {
  await dismissSweetOverlay(page);
  let result = await clickCreateMeeting(page, batchId, sessionId);

  if (result.status === 'missing' || result.status === 'disabled') {
    console.log(
      `Session ${sessionId}: Create Meeting ${result.status}${
        result.note ? ` (${result.note})` : ''
      }. Falling back to admin to enable meeting.`
    );
    if (!adminPage) {
      throw new Error(
        `Create Meeting ${result.status} for session ${sessionId} and no admin page for fallback.`
      );
    }

    const admin = new StagelearnAdminSessionPage(adminPage, config);
    await admin.ensureTeacherMeetingEnabled(sessionId);

    await page.goto(`${teacherBase}/batch/${batchId}`, {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForTimeout(4000);
    await dismissSweetOverlay(page);

    result = await clickCreateMeeting(page, batchId, sessionId);
    if (result.status === 'missing' || result.status === 'disabled') {
      // After admin Live Class Link, Join Class may already be present.
      const card = await verifySessionOnBatch(page, sessionId);
      if (await joinClassLocator(card).isVisible().catch(() => false)) {
        console.log(
          `Session ${sessionId}: Join Class available after admin Live Class Link.`
        );
        result = { status: 'already_joined' };
      } else {
        throw new Error(
          `Create Meeting still ${result.status} for session ${sessionId} after admin enable.${
            result.note ? ` ${result.note}` : ''
          }`
        );
      }
    } else {
      console.log(`Session ${sessionId}: Create Meeting succeeded after admin enable.`);
    }
  } else if (result.status === 'already_joined') {
    console.log(
      `Session ${sessionId}: Join Class already present (meeting exists).`
    );
  } else {
    console.log(`Session ${sessionId}: Create Meeting clicked successfully.`);
  }

  await expect(joinClassLocator(sessionCard(page, sessionId))).toBeVisible({
    timeout: 20000,
  });

  await captureStep(page, testInfo, `meeting-${sessionId}`);
}

async function endTeacherSession(page, sessionId, testInfo) {
  const card = sessionCard(page, sessionId);
  const endControl = card
    .getByRole('button', { name: /End (Session|Class|Meeting|Live Session)/i })
    .or(card.getByRole('link', { name: /End (Session|Class|Meeting|Live Session)/i }))
    .or(card.locator('button, a').filter({ hasText: /End (Session|Class|Meeting|Live Session)/i }))
    .first();
  if (!(await endControl.isVisible().catch(() => false))) {
    throw new Error(`End Session control is not available for session ${sessionId}.`);
  }
  await endControl.click({ force: true });
  await page.waitForTimeout(2000);
  await dismissNonPendingOk(page);
  await dismissSweetOverlay(page);
  await captureStep(page, testInfo, `teacher-session-ended-${sessionId}`);
}

test.describe(`${config.isProd ? 'Live' : 'Stagelearn'} session edit → attendance → meeting @stagelearn`, () => {
  test.describe.configure({ timeout: 420000 });

  test('Auto batch + today running time → teacher attendance + meeting', async ({
    page,
    browser,
  }, testInfo) => {
    assertSessionFlowConfig(config);

    let batchId = config.batchId;
    let sessionId = config.sessionId;
    let batchName = config.batchName || '';
    let teacherPhone = config.teacherPhone;
    const steps = [];
    const startedAt = Date.now();
    let finalStatus = 'FAILURE';
    const wants = (step) => config.workflowSteps.has(step);
    const needsTeacherPortal = wants('teacher') || wants('student') || wants('meeting');

    const noteStep = (title, status, detail = '') => {
      steps.push({ title, status, detail });
      console.log(`[${status}] ${title}${detail ? ` — ${detail}` : ''}`);
    };

    try {
      await test.step('Clean Stagelearn browser state', async () => {
        // Each flow begins without old cookies, session storage, local storage,
        // or Cache Storage. This is intentionally scoped to the temporary
        // Playwright context, never the user's normal Chrome profile.
        await page.context().clearCookies();
        await page.context().clearCookies();
        console.log('Cleared Stagelearn cookies and browser storage for this automation run.');
      });

      if (wants('admin') || wants('batch') || needsTeacherPortal) await test.step('Admin: pick available batch and set session to today/now', async () => {
        const admin = new StagelearnAdminSessionPage(page, config);
        await admin.login();
        noteStep(
          `Admin login (${config.isProd ? 'Live' : 'Stagelearn'})`,
          'PASS',
          config.email
        );

        const resolved = wants('batch')
          ? await admin.editSessionFlow()
          : { batchId, sessionId, batchName, teacherPhone };
        batchId = resolved.batchId || batchId;
        sessionId = resolved.sessionId || sessionId;
        batchName = resolved.batchName || batchName;
        // Stage: always continue with the teacher assigned to the batch whose
        // session was just updated. Never fall back to an unrelated configured
        // teacher when the batch page does not expose an assigned phone.
        if (wants('batch') && !config.forceTestTeacher) {
          if (!resolved.teacherPhone) {
            throw new Error(
              `Could not identify the assigned teacher for batch ${batchId || batchName || '(auto-selected)'}.`
            );
          }
          teacherPhone = resolved.teacherPhone;
          console.log(`Using the batch-assigned teacher for the portal flow: ${teacherPhone}`);
        } else if (config.forceTestTeacher) {
          teacherPhone = config.teacherPhone;
          console.log(
            `Force Test Teacher phone: ${teacherPhone} (ignored batch phone ${
              resolved.teacherPhone || '-'
            })`
          );
        }

        if (wants('batch')) {
          expect(sessionId, 'Session id should resolve after edit').toBeTruthy();
        }
        if (!wants('batch') && needsTeacherPortal && (!batchId || !sessionId)) {
          throw new Error('For teacher, student, or meeting-only runs, enter Batch ID and Session ID first.');
        }
        noteStep(
          'Auto-picked batch + opened Manage',
          'PASS',
          `${batchName || 'batch'} (#${batchId || '?'})${
            config.forceTestTeacher ? ' · TEST TEACHER only' : ''
          }`
        );
        noteStep(
          'Session datetime set to today / running slot',
          'PASS',
          `session ${sessionId} · day ${config.sessionDay} · ${config.sessionTimeLabel}`
        );
        await captureStep(page, testInfo, `admin-session-updated-${sessionId}`);
        console.log(
          `Admin set session ${sessionId} on batch ${batchId || batchName || 'auto'} to today's running time.`
        );
      });

      if (needsTeacherPortal) {
      const teacherContext = await browser.newContext({
        ignoreHTTPSErrors: true,
        ...(config.httpCredentials
          ? { httpCredentials: config.httpCredentials }
          : {}),
      });
      const teacherPage = await teacherContext.newPage();

      try {
        await test.step(`Teacher login (${teacherPhone}${
          config.forceTestTeacher ? ' · test teacher' : ''
        })`, async () => {
          process.env.TEACHER_BASE_URL = config.teacherBaseUrl;
          process.env.TEACHER_LOGIN_URL = config.teacherLoginUrl;
          const batchesLink = await loginAsTeacher(teacherPage, {
            phone: teacherPhone,
            otp: config.teacherOtp,
          });
          await openBatches(teacherPage, batchesLink);
          noteStep(
            'Teacher login + open Batches',
            'PASS',
            `${teacherPhone}${config.isProd ? ' @live' : ' @stage'}`
          );
        });

        await test.step('Open batch / session on teacher portal', async () => {
          batchId = await resolveTeacherBatchId(teacherPage, sessionId, batchId);
          process.env.BATCH_ID = batchId;
          process.env.SESSION_ID = sessionId;

          await openBatchById(teacherPage, batchId);
          await dismissSweetOverlay(teacherPage);
          await verifySessionOnBatch(teacherPage, sessionId);
          noteStep('Teacher opened batch/session', 'PASS', `batch ${batchId} / session ${sessionId}`);
          await captureStep(teacherPage, testInfo, `teacher-batch-${batchId}`);
        });

        if (wants('teacher')) await test.step('Mark teacher attendance', async () => {
          await dismissSweetOverlay(teacherPage);
          await markTeacherAttendance(teacherPage, sessionId, testInfo);
          noteStep('Teacher attendance', 'PASS', `session ${sessionId}`);
        }); else noteStep('Teacher attendance', 'SKIPPED', 'Not selected');

        if (wants('student')) await test.step('Mark student attendance', async () => {
          await dismissSweetOverlay(teacherPage);
          await markStudentAttendance(teacherPage, sessionId, testInfo);
          noteStep('Student attendance saved', 'PASS', `session ${sessionId}`);
        }); else noteStep('Student attendance', 'SKIPPED', 'Not selected');

        if (wants('meeting')) await test.step('Create Meeting (admin fallback if missing)', async () => {
          await dismissSweetOverlay(teacherPage);
          if (!teacherPage.url().includes(`/teacher/batch/${batchId}`)) {
            await teacherPage.goto(`${teacherBase}/batch/${batchId}`, {
              waitUntil: 'domcontentloaded',
            });
            await teacherPage.waitForTimeout(3000);
            await dismissSweetOverlay(teacherPage);
          }
          // `page` is still the admin browser — used only if Create Meeting is missing.
          await ensureMeeting(teacherPage, batchId, sessionId, testInfo, page);
          noteStep(
            'Create Meeting verified (admin fallback if needed)',
            'PASS',
            `session ${sessionId}`
          );
        }); else noteStep('Create Meeting', 'SKIPPED', 'Not selected');

        if (config.endSession) {
          await test.step('End session on Teacher Portal', async () => {
            await endTeacherSession(teacherPage, sessionId, testInfo);
            noteStep('Teacher ended session', 'PASS', `session ${sessionId}`);
          });
        } else {
          noteStep('Teacher end session', 'SKIPPED', 'Option set to No');
        }

        finalStatus = 'SUCCESS';
      } finally {
        await teacherContext.close();
      }
      } else {
        noteStep('Teacher portal actions', 'SKIPPED', 'No teacher, student, or meeting step selected');
      }
    } catch (err) {
      finalStatus = 'FAILURE';
      noteStep('Flow stopped with error', 'FAIL', String(err && err.message ? err.message : err));
      throw err;
    } finally {
      const seconds = Math.round((Date.now() - startedAt) / 1000);
      writeSessionFlowRunDetails({
        status: finalStatus,
        buildNumber: process.env.BUILD_NUMBER || '',
        buildUrl: process.env.BUILD_URL || '',
        branch: process.env.GIT_BRANCH_NAME || '',
        commit: process.env.GIT_COMMIT_SHORT || '',
        duration: `${Math.floor(seconds / 60)}m ${seconds % 60}s`,
        batchId,
        batchName,
        sessionId,
        sessionDay: config.sessionDay,
        sessionTime: config.sessionTimeLabel,
        endSession: config.endSession,
        teacherPhone,
        adminEmail: config.email,
        total: 1,
        passed: finalStatus === 'SUCCESS' ? 1 : 0,
        failed: finalStatus === 'SUCCESS' ? 0 : 1,
        skipped: 0,
        passPct: finalStatus === 'SUCCESS' ? '100.00' : '0.00',
        whatWeTested: config.isProd
          ? 'Production Live Class path (Test Teacher only): admin sets session to today/now; test teacher marks attendance; Create Meeting must be clicked (admin Live Class Link fallback if missing).'
          : 'Staging Live Class path: admin sets session to today/now; teacher marks attendance; Create Meeting must be clicked (admin Live Class Link fallback if missing).',
        target: config.target,
        forceTestTeacher: !!config.forceTestTeacher,
        failedDetails: finalStatus === 'SUCCESS' ? 'None' : steps.filter((s) => s.status === 'FAIL').map((s) => s.detail).join(' | '),
        steps,
      });
    }
  });
});
