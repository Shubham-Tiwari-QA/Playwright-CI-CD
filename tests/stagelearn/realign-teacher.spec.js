const { test, expect } = require('@playwright/test');
const {
  loadRealignTeacherConfig,
  assertRequired,
} = require('../../test-data/realignTeacher');
const { RealignTeacherPage } = require('../../pages/RealignTeacherPage');

const config = loadRealignTeacherConfig();

test.use({
  channel: config.browserChannel || 'chrome',
  video: 'off',
});

/**
 * Change only in .env:
 *   REALIGN_BATCH_ID=761
 *
 * Run:
 *   npm run test:realign-teacher:headed
 *
 * Auto: open batch → find any other free teacher → realign
 */
test.describe('Realign batch to another teacher @stagelearn @realign-teacher', () => {
  test.describe.configure({ timeout: 420000 });

  test(`Realign batch ${config.batchId || '(set REALIGN_BATCH_ID)'}`, async ({ page }) => {
    assertRequired(config);
    const realign = new RealignTeacherPage(page, config);

    await test.step('Login', async () => {
      await realign.login();
    });

    let ctx;
    await test.step('Read batch package + current teacher', async () => {
      ctx = await realign.readBatchContext();
      console.log(
        `Batch ${ctx.batchId} | ${ctx.packageText} | current teacher ${ctx.currentTeacherId} ${ctx.currentTeacherName}`
      );
      expect(ctx.currentTeacherId).toBeTruthy();
    });

    let replacement;
    await test.step('Find another free teacher', async () => {
      replacement = await realign.findReplacementTeacher(ctx.currentTeacherId);
      expect(replacement?.teacherId, 'No alternate teacher available').toBeTruthy();
      expect(String(replacement.teacherId)).not.toBe(String(ctx.currentTeacherId));
      console.log(
        `Replacement teacher ${replacement.teacherId} ${replacement.teacherName} @ ${replacement.timeLabel || ''}`
      );
    });

    await test.step('Realign teacher on batch', async () => {
      const assigned = await realign.realignWithFallbackTeachers(
        ctx.batchId,
        ctx.currentTeacherId,
        replacement
      );
      console.log(`Assigned via realign: ${assigned.teacherId} ${assigned.teacherName}`);
      const hint = assigned.teacherName?.split(/\s+/)[0];
      const row = await realign.assertRealigned(ctx.batchId, hint);
      console.log('Realigned:', row);
    });
  });
});
