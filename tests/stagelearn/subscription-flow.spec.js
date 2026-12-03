const { test, expect } = require('@playwright/test');
const {
  loadSubscriptionFlowConfig,
  assertRequired,
} = require('../../test-data/subscriptionFlow');
const { BuyOfflinePage } = require('../../pages/BuyOfflinePage');
const { CreateBatchPage } = require('../../pages/CreateBatchPage');
const { AssignTeacherPage, DAYS } = require('../../pages/AssignTeacherPage');

const config = loadSubscriptionFlowConfig();

test.use({
  channel: config.browserChannel || 'chrome',
  video: 'off',
});

/**
 * Only change in .env:
 *   FLOW_PHONE=98xxxxxxxx
 *   FLOW_PACKAGE=Public Speaking - 30 Sessions
 *
 * Run:
 *   npm run test:subscription-flow:headed
 *
 * Auto: Buy Offline → Create Batch → Assign teacher
 */
test.describe('Subscription flow: buy → batch → teacher @stagelearn @subscription-flow', () => {
  test.describe.configure({ timeout: 600000 });

  test(`Phone ${config.phone10} / ${config.packageText}`, async ({ page }) => {
    assertRequired(config);
    const buy = new BuyOfflinePage(page, config);
    const batch = new CreateBatchPage(page, config);
    const assign = new AssignTeacherPage(page, config);

    await test.step('Login', async () => {
      await buy.login();
    });

    if (!config.skipBuy) {
      await test.step('Buy Offline W/O OTP', async () => {
        await buy.openBuyOffline();
        await buy.validateMobile();
        await buy.fillParentProfileIfAsked();
        await buy.fillStudentAndPackage();
        await buy.markShippedLocally();
        await buy.payOffline();
        await buy.assertPaymentSaved();
      });
    }

    let chosenTeacher = null;
    await test.step('Pick free teacher slot for package', async () => {
      chosenTeacher = await assign.findAvailableTeacher();
      if (!chosenTeacher) {
        chosenTeacher = await assign.ensureFallbackTeacherSlot();
        chosenTeacher.timeLabel = config.preferTimeLabel;
        chosenTeacher.dayIndex = config.preferDayIndex;
      }
      expect(chosenTeacher?.teacherId, 'No teacher available').toBeTruthy();
      console.log(
        `Teacher ${chosenTeacher.teacherId} @ ${chosenTeacher.timeLabel || config.preferTimeLabel}`
      );
    });

    let batchId = null;
    await test.step('Create Batch for subscription', async () => {
      const opened = await batch.openSubscriptionCreateBatch();
      if (opened.alreadyBatched) {
        batchId = opened.batchId;
        console.log(`Batch already exists: ${batchId}`);
        return;
      }

      await batch.selectFirstTrack();
      const timeLabel = chosenTeacher.timeLabel || config.preferTimeLabel;
      const dayName = DAYS[chosenTeacher.dayIndex ?? config.preferDayIndex] || 'Monday';
      await batch.setSchedule(config.startDate, timeLabel, dayName);
      const submitted = await batch.submitAddBatch();
      batchId = submitted.batchId;
      console.log(`Create Batch done. batchId=${batchId || '?'} url=${submitted.url}`);
    });

    await test.step('Assign teacher to batch', async () => {
      await assign.openBatches();
      const info = await assign.readBatchInfo();
      batchId = info.batchId || batchId;
      expect(batchId, 'Batch id required for teacher assign').toBeTruthy();

      if (!info.needsAssign) {
        console.log('Teacher already assigned:', info.text);
        return;
      }

      await assign.assignTeacherToBatch(batchId, chosenTeacher.teacherId);
      const hint = chosenTeacher.teacherName?.split(/\s+/)[0];
      const row = await assign.assertTeacherAssigned(hint);
      console.log('Assigned:', row);
    });
  });
});
