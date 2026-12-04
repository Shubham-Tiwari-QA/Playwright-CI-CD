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
 * Tick-driven steps from form/.env:
 *   FLOW_DO_BUY / FLOW_DO_BATCH / FLOW_DO_ASSIGN = 1|0
 * Jo tick hai wahi chalta hai.
 */
test.describe('Subscription flow: buy → batch → teacher @stagelearn @subscription-flow', () => {
  test.describe.configure({ timeout: 600000 });

  test(`Phone ${config.phone10} / ${config.packageText}`, async ({ page }) => {
    assertRequired(config);

    const doBuy = config.doBuy && !config.skipBuy;
    const doBatch = !!config.doBatch;
    const doAssign = !!config.doAssign;

    expect(
      doBuy || doBatch || doAssign,
      'Koi step tick nahi — Subscription / Batch / Assign Teacher mein se kam se kam ek tick karo'
    ).toBeTruthy();

    const buy = new BuyOfflinePage(page, config);
    const batch = new CreateBatchPage(page, config);
    const assign = new AssignTeacherPage(page, config);

    const wantedPhone = config.phone10;
    const wantedPackage = config.packageText;
    const wantedPackageId = config.packageId;

    console.log(
      `Steps: buy=${doBuy} batch=${doBatch} assign=${doAssign} | phone=${wantedPhone} package="${wantedPackage}" id=${wantedPackageId || '-'}`
    );

    await test.step('Login', async () => {
      await buy.login();
    });

    let didBuy = false;

    if (doBuy) {
      await test.step(`Subscription (Buy Offline): ${wantedPhone} / ${wantedPackage}`, async () => {
        await buy.openBuyOffline();
        await buy.validateMobile();
        expect(config.phone10, 'Phone changed before buy').toBe(wantedPhone);
        await buy.fillParentProfileIfAsked();
        await buy.fillStudentAndPackage();
        expect(config.phone10, 'Phone changed during package select').toBe(wantedPhone);
        if (wantedPackageId) {
          expect(String(config.packageId || ''), 'Package id drifted from form').toBe(
            String(wantedPackageId)
          );
        }
        await buy.markShippedLocally();
        await buy.payOffline();
        await buy.assertPaymentSaved();
        didBuy = true;
        console.log(
          `Subscription done: phone=${config.phone10} package="${config.packageText}" id=${config.packageId || '-'}`
        );
      });
    } else {
      console.log('Subscription (Buy) skipped — tick off');
    }

    let chosenTeacher = null;
    if (doBatch || doAssign) {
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
    }

    let batchId = null;
    if (doBatch) {
      await test.step('Create Batch for subscription', async () => {
        expect(config.phone10, 'Phone changed before Create Batch').toBe(wantedPhone);
        const opened = await batch.openSubscriptionCreateBatch();
        if (opened.alreadyBatched) {
          batchId = opened.batchId;
          console.log(`Batch already exists: ${batchId}`);
          return;
        }

        await batch.selectFirstTrack();
        const timeLabel =
          chosenTeacher?.timeLabel || config.preferTimeLabel;
        const dayName =
          DAYS[chosenTeacher?.dayIndex ?? config.preferDayIndex] || 'Monday';
        await batch.setSchedule(config.startDate, timeLabel, dayName);
        const submitted = await batch.submitAddBatch();
        batchId = submitted.batchId;
        console.log(
          `Batch done: phone=${config.phone10} package="${config.packageText}" batchId=${batchId || '?'} bought=${didBuy}`
        );
      });
    } else {
      console.log('Batch skipped — tick off');
    }

    if (doAssign) {
      await test.step('Assign teacher to batch', async () => {
        await assign.openBatches();
        const info = await assign.readBatchInfo();
        batchId = info.batchId || batchId;
        expect(batchId, 'Batch id required for teacher assign').toBeTruthy();

        if (!info.needsAssign) {
          console.log('Teacher already assigned:', info.text);
          return;
        }

        expect(chosenTeacher?.teacherId, 'Teacher required for assign').toBeTruthy();
        await assign.assignTeacherToBatch(batchId, chosenTeacher.teacherId);
        const hint = chosenTeacher.teacherName?.split(/\s+/)[0];
        const row = await assign.assertTeacherAssigned(hint);
        console.log('Assigned:', row);
      });
    } else {
      console.log('Assign Teacher skipped — tick off');
    }
  });
});
