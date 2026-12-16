const { test, expect } = require('@playwright/test');
const {
  loadAssignTeacherConfig,
  assertRequired,
} = require('../../test-data/assignTeacher');
const { AssignTeacherPage } = require('../../pages/AssignTeacherPage');

const config = loadAssignTeacherConfig();

test.use({
  channel: config.browserChannel || 'chrome',
  video: 'off',
});

test.describe('Stagelearn Assign Teacher to Public Speaking batch @stagelearn @assign-teacher', () => {
  test.describe.configure({ timeout: 300000 });

  test('Find free teacher (or create slot) and assign to batch', async ({ page }) => {
    assertRequired(config);
    const admin = new AssignTeacherPage(page, config);

    await test.step('Login stagelearn admin', async () => {
      await admin.login();
    });

    let batchInfo;
    await test.step('Open Live Class batches and locate Public Speaking batch', async () => {
      await admin.openBatches();
      batchInfo = await admin.readBatchInfo();
      expect(batchInfo.batchId, 'Batch id missing').toBeTruthy();
    });

    if (!batchInfo.needsAssign) {
      await test.step('Teacher already assigned — verify row', async () => {
        const text = await admin.assertTeacherAssigned();
        expect(text).toBeTruthy();
      });
      return;
    }

    let teacher = null;
    await test.step('Search Available Teachers for a free slot', async () => {
      teacher = await admin.findAvailableTeacher();
    });

    if (!teacher) {
      await test.step('No free teacher — create fallback teacher slot', async () => {
        teacher = await admin.ensureFallbackTeacherSlot();
      });
    }

    expect(teacher?.teacherId, 'No teacher id to assign').toBeTruthy();

    await test.step(`Assign teacher ${teacher.teacherId} to batch ${batchInfo.batchId}`, async () => {
      // teacherUpdate needs an authenticated page context (batches is fine)
      await admin.openBatches();
      await admin.assignTeacherToBatch(batchInfo.batchId, teacher.teacherId);
    });

    await test.step('Verify batch shows assigned teacher', async () => {
      const hint = teacher.teacherName?.split(/\s+/)[0] || teacher.rowText?.split(/\s+/)[1];
      const text = await admin.assertTeacherAssigned(hint);
      expect(text).not.toMatch(/Assign Teacher/i);
      console.log('Assigned batch row:', text);
    });
  });
});
