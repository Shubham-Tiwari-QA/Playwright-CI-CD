const { test, expect } = require('@playwright/test');
const {
  loadSubscriptionFlowConfig,
  assertRequired,
} = require('../../test-data/subscriptionFlow');
const { BuyOfflinePage } = require('../../pages/BuyOfflinePage');
const { CreateBatchPage } = require('../../pages/CreateBatchPage');
const { AssignTeacherPage, DAYS } = require('../../pages/AssignTeacherPage');
const {
  nextChildAutomationName,
} = require('../../scripts/subscription-flow/child-automation-seq');

const config = loadSubscriptionFlowConfig();

test.use({
  channel: config.browserChannel || 'chrome',
  video: 'off',
  ignoreHTTPSErrors: true,
  ...(config.httpCredentials ? { httpCredentials: config.httpCredentials } : {}),
});

/**
 * Tick-driven steps + smart phone check:
 *   - Number daalo → subscription check
 *   - Batch nahi hai → Create Batch
 *   - Teacher assign (prod pe hamesha Test teacher)
 */
test.describe('Subscription flow: buy → batch → teacher @stagelearn @subscription-flow', () => {
  test.describe.configure({ timeout: 600000 });

  test(`Phone ${config.phone10} / ${config.packageText}`, async ({ page }) => {
    assertRequired(config);

    // Button ticks are the only source of truth — never force extra steps.
    let doBuy = config.doBuy && !config.skipBuy;
    let doBatch = !!config.doBatch;
    let doAssign = !!config.doAssign;
    const tickBuy = doBuy;
    const tickBatch = doBatch;
    const tickAssign = doAssign;
    // Always check first so existing numbers never hit payment by mistake.
    const autoCheck = config.autoCheckBatchAssign !== false;

    const buy = new BuyOfflinePage(page, config);
    const batch = new CreateBatchPage(page, config);
    const assign = new AssignTeacherPage(page, config);

    const wantedPhone = config.phone10;
    const wantedPackage = config.packageText;
    const wantedPackageId = config.packageId;

    console.log(
      `Ticks: buy=${tickBuy} batch=${tickBatch} assign=${tickAssign} | autoCheck=${autoCheck} pasted=${!!config.pastedPhone} | target=${config.target || 'stage'} forceTestTeacher=${!!config.forceTestTeacher} | phone=${wantedPhone} package="${wantedPackage}" id=${wantedPackageId || '-'}`
    );
    console.log(`Admin: ${config.adminBase || config.loginUrl}`);

    await test.step('Login', async () => {
      await buy.login();
    });

    let lookup = null;
    if (autoCheck) {
      await test.step(`Check subscription for ${wantedPhone}`, async () => {
        lookup = await batch.lookupSubscription({ timeoutMs: 15000 });
        if (lookup.found) {
          console.log(
            `Found: ${lookup.rowText || ''}` +
              (lookup.alreadyBatched
                ? ` | batch already ${lookup.batchId}`
                : ' | Create Batch pending')
          );
          // Existing sub → NEVER payment/buy (flow mistake guard).
          // Batch/Assign sirf tabhi jab user ne tick kiya ho.
          if (doBuy) {
            console.log('Payment/Buy SKIP — subscription already exists');
          }
          doBuy = false;
          doBatch = tickBatch;
          doAssign = tickAssign;
          if (lookup.packageId && !config.packageId) {
            config.packageId = lookup.packageId;
          }
        } else {
          console.log(
            `No subscription for ${wantedPhone}` +
              (doBuy ? ' — Buy/Payment chalega (naya number)' : ' — Payment tick OFF hai')
          );
          if (!doBuy) {
            throw new Error(
              `Phone ${wantedPhone} pe subscription nahi mili. Pehle Generate+Payment tick se buy karo, ya sahi number daalo.`
            );
          }
          // Naya number: buy chalega; batch/assign sirf ticks ke hisaab se.
          doBatch = tickBatch;
          doAssign = tickAssign;
        }
      });
    }

    console.log(
      `Will run: buy=${doBuy} batch=${doBatch} assign=${doAssign} (only ticked steps)`
    );

    if (!doBuy && !doBatch && !doAssign) {
      console.log(
        'Koi runnable step nahi — ticks off / subscription already exists. PASS (nothing to do).'
      );
      return;
    }

    let didBuy = false;

    if (doBuy) {
      await test.step(`Subscription (Buy Offline): ${wantedPhone} / ${wantedPackage}`, async () => {
        // Batch list shows student name — Child automation One, Two… (alpha-only safe).
        const seq = nextChildAutomationName(config.target);
        config.studentName = seq.name;
        console.log(`Student/batch name (series): ${seq.name}`);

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
          `Subscription/order done: phone=${config.phone10} student="${config.studentName}" package="${config.packageText}" id=${config.packageId || '-'}`
        );

        // Physical / Annual kits are NOT live-class subscriptions — batch/assign would break.
        const kitLike = /kit|skill\s*booster|annual\s*kit|physical\s*kit|learning\s*kit/i.test(
          String(config.packageText || '')
        ) || /kits/i.test(String(config.packageFilter || ''));
        if (kitLike && (doBatch || doAssign)) {
          console.log(
            'Kit package detected — skipping Create Batch / Assign Teacher (no live_class subscription)'
          );
          doBatch = false;
          doAssign = false;
        }
      });
    } else {
      console.log('Subscription (Buy) skipped — already exists / tick off');
    }

    let batchId = lookup?.batchId || null;
    let needsTeacherPick = !!(doBatch || doAssign);

    // If batch already exists, peek assign status first — skip teacher slot work when done.
    if (doAssign && lookup?.alreadyBatched && batchId) {
      await test.step('Check if teacher already assigned', async () => {
        await assign.openBatches();
        const info = await assign.readBatchInfo();
        batchId = info.batchId || batchId;
        if (!info.needsAssign) {
          console.log('FULL FLOW already complete — teacher assigned:', info.text);
          needsTeacherPick = false;
          doAssign = false;
          doBatch = false;
        } else {
          console.log('Batch exists, teacher pending assign');
        }
      });
    }

    let chosenTeacher = null;
    if (needsTeacherPick && (doBatch || doAssign)) {
      await test.step(
        config.forceTestTeacher
          ? `Test teacher only (${config.fallbackTeacherName || config.fallbackTeacherId}) — create slot if missing`
          : 'Pick free teacher slot for package',
        async () => {
          if (config.forceTestTeacher) {
            chosenTeacher = await assign.ensureTestTeacherOnly();
          } else {
            chosenTeacher = await assign.findAvailableTeacher();
            if (!chosenTeacher) {
              chosenTeacher = await assign.ensureFallbackTeacherSlot();
              chosenTeacher.timeLabel = config.preferTimeLabel;
              chosenTeacher.dayIndex = config.preferDayIndex;
            }
          }
          expect(chosenTeacher?.teacherId, 'No teacher available').toBeTruthy();
          console.log(
            `Teacher ${chosenTeacher.teacherId} ${chosenTeacher.teacherName || ''} @ ${chosenTeacher.timeLabel || config.preferTimeLabel}` +
              (chosenTeacher.created ? ' (slot created)' : '')
          );
        }
      );
    }

    if (doBatch) {
      await test.step('Create Batch for subscription (if missing)', async () => {
        expect(config.phone10, 'Phone changed before Create Batch').toBe(wantedPhone);
        if (lookup?.alreadyBatched && batchId) {
          console.log(`Batch already exists: ${batchId} — create skip`);
          return;
        }

        const opened = await batch.openSubscriptionCreateBatch();
        if (opened.alreadyBatched) {
          batchId = opened.batchId;
          console.log(`Batch already exists: ${batchId}`);
          return;
        }

        expect(chosenTeacher?.teacherId, 'Teacher required before create batch').toBeTruthy();
        await batch.selectFirstTrack();
        const timeLabel = chosenTeacher?.timeLabel || config.preferTimeLabel;
        const dayName =
          DAYS[chosenTeacher?.dayIndex ?? config.preferDayIndex] || 'Monday';
        await batch.setSchedule(config.startDate, timeLabel, dayName);
        const submitted = await batch.submitAddBatch();
        batchId = submitted.batchId;
        console.log(
          `Batch done: phone=${config.phone10} name="${config.studentName}" package="${config.packageText}" batchId=${batchId || '?'} bought=${didBuy}`
        );
      });
    } else {
      console.log('Batch skipped — already done / tick off');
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
      console.log('Assign Teacher skipped — already done / tick off');
    }
  });
});
