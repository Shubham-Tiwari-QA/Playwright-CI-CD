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
} = require('../helpers/portal');
const { captureStep } = require('../helpers/evidence');
const { writeSessionFlowRunDetails } = require('../../scripts/session-flow/write-run-details');

const config = loadSessionFlowConfig();

test.use({
  channel: config.browserChannel || 'chrome',
  video: 'off',
});

async function resolveTeacherBatchId(page, sessionId, preferredBatchId) {
  if (preferredBatchId) {
    return preferredBatchId;
  }

  await page.goto(`https://stagelearn.classmonitor.com/teacher/session/${sessionId}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForTimeout(3000);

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
  const card = sessionCard(page, sessionId);
  await card.scrollIntoViewIfNeeded();

  const markPending = card.getByText('Mark Attendance', { exact: true });
  const marked = card
    .locator('button.marked, button[title="Attendance marked"], i[title="Attendance marked"]')
    .or(card.getByRole('button', { name: /^Attendance\b/ }));

  if (await markPending.isVisible().catch(() => false)) {
    await markPending.click();
    await page.waitForTimeout(3000);
    const popup = await dismissNonPendingOk(page);
    if (/late|fail|error|unable/i.test(popup)) {
      throw new Error(`Teacher attendance rejected for session ${sessionId}. ${popup}`);
    }
    console.log(`Teacher attendance marked for session ${sessionId}.`);
  } else if (await marked.first().isVisible().catch(() => false)) {
    console.log(`Teacher attendance already marked for session ${sessionId}.`);
  } else {
    // Fallback: dashboard-style button used in codegen recording
    const homeMark = page.getByRole('button', { name: 'Mark Attendance' }).first();
    if (await homeMark.isVisible().catch(() => false)) {
      await homeMark.click();
      await page.waitForTimeout(2000);
      await dismissNonPendingOk(page);
      console.log('Teacher attendance marked via dashboard button.');
    } else {
      throw new Error(`Teacher attendance control not found for session ${sessionId}.`);
    }
  }

  await captureStep(page, testInfo, `teacher-attendance-${sessionId}`);
}

async function markStudentAttendance(page, sessionId, testInfo) {
  const card = sessionCard(page, sessionId);
  const studentButton = card
    .locator('button.btnStudentAttendance')
    .or(card.getByRole('button', { name: /Student Attendance/ }));

  if (await studentButton.first().isVisible().catch(() => false)) {
    await studentButton.first().click();
  } else {
    const homeStudent = page.getByRole('button', { name: /Student Attendance/i }).first();
    await expect(
      homeStudent,
      'Student Attendance button missing on batch card and dashboard'
    ).toBeVisible({ timeout: 10000 });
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

async function ensureMeeting(page, batchId, sessionId, testInfo) {
  const card = await verifySessionOnBatch(page, sessionId);
  const createMeeting = card
    .locator('a[href*="create-meeting"], a[title="Create Google Meet Classroom"]')
    .filter({ hasText: 'Create Meeting' })
    .first();
  const joinClass = card.getByText('Join Class', { exact: true });

  if (await createMeeting.isVisible().catch(() => false)) {
    const className = (await createMeeting.getAttribute('class')) || '';
    if (className.includes('disabled')) {
      const note = (await card.locator('small').innerText().catch(() => ''))
        .replace(/\s+/g, ' ')
        .trim();
      throw new Error(`Create Meeting disabled for session ${sessionId}. ${note}`);
    }

    await createMeeting.click();
    await page.waitForTimeout(5000);
    await dismissNonPendingOk(page);

    if (!page.url().includes(`/teacher/batch/${batchId}`)) {
      await page.goto(`https://stagelearn.classmonitor.com/teacher/batch/${batchId}`, {
        waitUntil: 'domcontentloaded',
      });
      await page.waitForTimeout(3000);
    }
  } else if (await joinClass.isVisible().catch(() => false)) {
    console.log(`Meeting already exists for session ${sessionId}.`);
  } else {
    throw new Error(`Neither Create Meeting nor Join Class found for session ${sessionId}.`);
  }

  await expect(
    sessionCard(page, sessionId).getByText('Join Class', { exact: true })
  ).toBeVisible({ timeout: 15000 });

  await captureStep(page, testInfo, `meeting-${sessionId}`);
}

test.describe('Stagelearn session edit → attendance → meeting @stagelearn', () => {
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

    const noteStep = (title, status, detail = '') => {
      steps.push({ title, status, detail });
      console.log(`[${status}] ${title}${detail ? ` — ${detail}` : ''}`);
    };

    try {
      await test.step('Admin: pick available batch and set session to today/now', async () => {
        const admin = new StagelearnAdminSessionPage(page, config);
        await admin.login();
        noteStep('Admin login (Stagelearn Learn)', 'PASS', config.email);

        const resolved = await admin.editSessionFlow();
        batchId = resolved.batchId || batchId;
        sessionId = resolved.sessionId || sessionId;
        batchName = resolved.batchName || batchName;
        if (resolved.teacherPhone) {
          teacherPhone = resolved.teacherPhone;
        }

        expect(sessionId, 'Session id should resolve after edit').toBeTruthy();
        noteStep(
          'Auto-picked batch + opened Manage',
          'PASS',
          `${batchName || 'batch'} (#${batchId || '?'})`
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

      const teacherContext = await browser.newContext();
      const teacherPage = await teacherContext.newPage();

      try {
        await test.step(`Teacher login (${teacherPhone})`, async () => {
          const batchesLink = await loginAsTeacher(teacherPage, {
            phone: teacherPhone,
            otp: config.teacherOtp,
          });
          await openBatches(teacherPage, batchesLink);
          noteStep('Teacher login + open Batches', 'PASS', teacherPhone);
        });

        await test.step('Open batch / session on teacher portal', async () => {
          batchId = await resolveTeacherBatchId(teacherPage, sessionId, batchId);
          process.env.BATCH_ID = batchId;
          process.env.SESSION_ID = sessionId;

          await openBatchById(teacherPage, batchId);
          await verifySessionOnBatch(teacherPage, sessionId);
          noteStep('Teacher opened batch/session', 'PASS', `batch ${batchId} / session ${sessionId}`);
          await captureStep(teacherPage, testInfo, `teacher-batch-${batchId}`);
        });

        await test.step('Mark teacher attendance', async () => {
          await markTeacherAttendance(teacherPage, sessionId, testInfo);
          noteStep('Teacher attendance', 'PASS', `session ${sessionId}`);
        });

        await test.step('Mark student attendance', async () => {
          await markStudentAttendance(teacherPage, sessionId, testInfo);
          noteStep('Student attendance saved', 'PASS', `session ${sessionId}`);
        });

        await test.step('Create / verify meeting', async () => {
          if (!teacherPage.url().includes(`/teacher/batch/${batchId}`)) {
            await openBatchById(teacherPage, batchId);
          }
          await ensureMeeting(teacherPage, batchId, sessionId, testInfo);
          noteStep('Create Meeting / Join Class verified', 'PASS', `session ${sessionId}`);
        });

        finalStatus = 'SUCCESS';
      } finally {
        await teacherContext.close();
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
        teacherPhone,
        adminEmail: config.email,
        total: 1,
        passed: finalStatus === 'SUCCESS' ? 1 : 0,
        failed: finalStatus === 'SUCCESS' ? 0 : 1,
        skipped: 0,
        passPct: finalStatus === 'SUCCESS' ? '100.00' : '0.00',
        whatWeTested:
          'Staging Live Class path: admin sets session to today/now, teacher marks attendance, student attendance, and meeting is created/verified.',
        failedDetails: finalStatus === 'SUCCESS' ? 'None' : steps.filter((s) => s.status === 'FAIL').map((s) => s.detail).join(' | '),
        steps,
      });
    }
  });
});
