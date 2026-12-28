const { test, expect } = require('@playwright/test');
const {
  loadUserPreferenceConfig,
  assertRequired,
  kitModesFor,
  formTypesFor,
} = require('../../test-data/userPreference');
const { UserPreferencePage } = require('../../pages/UserPreferencePage');
const { DemoPage } = require('../../pages/DemoPage');
const { DemoAssignPage } = require('../../pages/DemoAssignPage');
const { TeacherDemoPage } = require('../../pages/TeacherDemoPage');
const { EnrollmentPage } = require('../../pages/EnrollmentPage');
const {
  readRunState,
  writeRunState,
  parseSteps,
  wantsStep,
  resolveTarget,
} = require('../../scripts/user-preference/run-state');

const bootConfig = loadUserPreferenceConfig();

test.describe('User Preference enrollment @stagelearn @user-preference', () => {
  /** @type {ReturnType<typeof loadUserPreferenceConfig>} */
  let config;
  /** @type {string[]} */
  let steps;

  test.use({
    ...(bootConfig.httpCredentials
      ? { httpCredentials: bootConfig.httpCredentials }
      : {}),
  });

  test.beforeAll(() => {
    config = loadUserPreferenceConfig();
    assertRequired(config);
    steps = parseSteps(process.env.USER_PREF_STEPS);
    console.log(
      `Target → ${config.target} (${config.baseUrl})` +
        (config.forceTestTeacher ? ' · Test Teacher only' : '')
    );
    console.log(`Steps → ${steps.join(' → ')}`);
  });

  test.describe.configure({ mode: 'serial', timeout: 420000 });

  /**
   * Har step = alag browser context (cookies/login share nahi).
   * Separated ya full chain — kisi step ka session doosre pe asar nahi karega.
   */
  async function withFreshPage(browser, fn, label) {
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      ...(config.httpCredentials ? { httpCredentials: config.httpCredentials } : {}),
    });
    const page = await context.newPage();
    console.log(`Open individual → ${label}`);
    try {
      return await fn(page);
    } finally {
      await context.close().catch(() => {});
    }
  }

  test('URLs open — /one and /group forms load', async ({ browser }) => {
    test.skip(!wantsStep(steps, 'preference'), 'USER_PREF_STEPS skips preference/URL check');
    await withFreshPage(browser, async (page) => {
      const form = new UserPreferencePage(page, config);
      await form.goto('one');
      await expect(page.getByRole('heading', { name: /Batch Enrollment Form/i })).toBeVisible();
      await expect(page.locator('#kit_option')).toBeVisible();
      await expect(page.locator('#StartDate')).toBeVisible();
      await expect(page.locator('#submitBtn')).toBeVisible();

      await form.goto('group');
      await expect(page.getByRole('heading', { name: /Batch Enrollment Form/i })).toBeVisible();
      await expect(page.locator('#kit_option')).toBeVisible();
      await expect(page.locator('#otherSchedule')).toBeAttached();
      await expect(page.locator('#submitBtn')).toBeVisible();
    }, 'preference URLs');
  });

  for (const formType of ['one', 'group']) {
    for (const kit of ['withoutkit', 'withkit']) {
      test(`${formType} + ${kit} — selected steps only`, async ({ browser }) => {
        const forms = formTypesFor(config);
        const kits = kitModesFor(config);
        test.skip(!forms.includes(formType), `USER_PREF_FORM_TYPE=${config.formType}`);
        test.skip(!kits.includes(kit), `USER_PREF_KIT_MODE=${config.kitMode}`);

        const doPref = wantsStep(steps, 'preference');
        const doDemo = wantsStep(steps, 'demo');
        const doAssign = wantsStep(steps, 'assign');
        const doComplete = wantsStep(steps, 'complete');
        test.skip(
          !doPref && !doDemo && !doAssign && !doComplete,
          'No steps selected in USER_PREF_STEPS'
        );

        let filled = null;
        let demoPkg = null;
        const target = config.target || resolveTarget();
        let state = readRunState(target);
        const selectedCount = [doPref, doDemo, doAssign, doComplete].filter(Boolean).length;
        const separated = selectedCount === 1;
        if (separated) {
          console.log(`Separated mode → sirf 1 step, individual browser (no session share)`);
        }

        // Alag steps: sirf last-run wala formType+kit chalao (4 baar repeat mat karo)
        if (!doPref && (doDemo || doAssign || doComplete)) {
          const wantType = state.formType || formType;
          const wantKit = state.kit || kit;
          test.skip(
            formType !== wantType || kit !== wantKit,
            `last-run was ${wantType}+${wantKit}`
          );
        }

        // Data-only load (no browser). Later steps need phone/pkg ids — session share nahi.
        if (!doPref && (doDemo || doAssign || doComplete)) {
          if (!state.packageId) {
            throw new Error(
              `No last-run data for ${target}. Pehle Preference step alag chalao, phir ye step.`
            );
          }
          // UI / env phone override (Enter number) — warna last-run phone
          const overridePhone = String(process.env.USER_PREF_PHONE || '')
            .replace(/\D/g, '')
            .slice(-10);
          const useOverride =
            process.env.USER_PREF_OVERRIDE_PHONE === '1' ||
            (/^[6-9]\d{9}$/.test(overridePhone) && overridePhone !== state.phone10);
          config.phone10 = useOverride && /^[6-9]\d{9}$/.test(overridePhone)
            ? overridePhone
            : state.phone10 || config.phone10;
          config.altPhone =
            (useOverride && process.env.USER_PREF_ALT_PHONE) ||
            state.altPhone ||
            config.altPhone;
          config.parentName = state.parentName || config.parentName;
          config.email = state.email || config.email;
          config.childName = state.childName || config.childName;
          config.childAge = state.childAge || config.childAge;
          if (useOverride && config.phone10) {
            state = writeRunState(
              { target, phone10: config.phone10, altPhone: config.altPhone },
              target
            );
          }
          filled = {
            type: state.formType || formType,
            kit: state.kit || kit,
            packageId: state.packageId,
            packageLabel: state.packageLabel || '',
            track: { trackId: '', trackLabel: '' },
          };
          console.log(
            `Data only phone=${config.phone10} pkg=${state.packageId}` +
              (useOverride ? ' (entered number)' : ' (last-run)')
          );
        }

        if (doPref) {
          await withFreshPage(browser, async (page) => {
            const form = new UserPreferencePage(page, config);
            filled = await form.fillComplete(formType, kit);
            expect(filled.type).toBe(formType);
            expect(filled.kit).toBe(kit);
            expect(filled.packageId).toBeTruthy();
            await expect(page.locator('#altPhoneNumber')).toHaveValue(config.altPhone);
            if (formType === 'one') expect(filled.track.trackId).toBeTruthy();
            if (kit === 'withkit') {
              await expect(page.locator('#shipping_name')).toHaveValue(/.+/);
              await expect(page.locator('#shipping_address_1')).toHaveValue(/.+/);
              await expect(page.locator('#shipping_country')).not.toHaveValue('');
              await expect(page.locator('#shipping_state')).not.toHaveValue('');
              await expect(page.locator('#shipping_city')).not.toHaveValue('');
              await expect(page.locator('#shipping_pincode')).toHaveValue(/.+/);
            }
            await form.submitAndExpectSuccess();
            state = writeRunState(
              {
                target,
                phone10: config.phone10,
                altPhone: config.altPhone,
                formType,
                kit,
                packageId: String(filled.packageId),
                packageLabel: filled.packageLabel || '',
                parentName: config.parentName,
                email: config.email,
                childName: config.childName,
                childAge: config.childAge,
                preferredTime: '',
                lastStep: 'preference',
              },
              target
            );
            console.log(
              `Saved state after preference phone=${state.phone10} pkg=${state.packageId}`
            );
          }, `${config.baseUrl}/user-preference/${formType}`);
        }

        if (doDemo) {
          await withFreshPage(browser, async (page) => {
            const demo = new DemoPage(page);
            const enrollment = new EnrollmentPage(page);
            await demo.goto(`${config.baseUrl}/demo`);
            demoPkg = await demo.fillFromUserPreference(config, filled);
            expect(demoPkg.value).toBe(String(filled.packageId));
            const created = await demo.submitRegistration();
            expect(created.status()).toBe(302);
            await enrollment.expectRegistered();
            state = writeRunState(
              {
                target,
                phone10: config.phone10,
                packageId: String(filled.packageId),
                packageLabel: filled.packageLabel || state.packageLabel || '',
                preferredDate: demoPkg.preferredDate || '',
                preferredTime: demoPkg.preferredTime || '',
                lastStep: 'demo',
              },
              target
            );
          }, `${config.baseUrl}/demo`);
        }

        if (doAssign) {
          await withFreshPage(browser, async (page) => {
            const assign = new DemoAssignPage(page, {
              baseUrl: config.baseUrl,
              adminEmail: config.adminEmail,
              adminPassword: config.adminPassword,
              demoTeacherId: config.demoTeacherId || '',
              forceTestTeacher: config.forceTestTeacher,
              testTeacherNamePattern: config.testTeacherNamePattern,
            });
            await assign.login();
            const assigned = await assign.assignForPhone(config.phone10, filled.packageId, {
              preferredDateIso: new Date().toISOString().slice(0, 10),
              preferredTime:
                (demoPkg && demoPkg.preferredTime) || state.preferredTime || '14:00:00',
            });
            expect(assigned.teacherId).toBeTruthy();
            if (config.forceTestTeacher) {
              expect(
                String(assigned.teacherName || ''),
                'Live pe sirf Test Teacher assign hona chahiye'
              ).toMatch(/test/i);
            }
            state = writeRunState(
              {
                target,
                teacherId: assigned.teacherId,
                teacherName: assigned.teacherName || '',
                demoId: assigned.demoId || '',
                slotTime: assigned.time || '',
                lastStep: 'assign',
              },
              target
            );
          }, `${config.baseUrl}/learn/admin/live_class/demos`);
        }

        if (doComplete) {
          await withFreshPage(browser, async (page) => {
            process.env.TEACHER_BASE_URL = config.teacherBaseUrl;
            process.env.TEACHER_LOGIN_URL = config.teacherLoginUrl;
            const teacherDemo = new TeacherDemoPage(page, {
              teacherBaseUrl: config.teacherBaseUrl,
              teacherPhone: config.teacherPhone,
              teacherOtp: config.teacherOtp,
            });
            await teacherDemo.login();
            const completed = await teacherDemo.completeDemo({
              packageId: filled.packageId,
              packageLabel: filled.packageLabel,
              parentPhone: config.phone10,
              demoId: state.demoId,
            });
            expect(completed.success).toBe(true);
            writeRunState(
              { target, lastStep: 'complete', completedSlotId: completed.slotId || '' },
              target
            );
          }, `${config.teacherBaseUrl}/mydemos`);
        }
      });
    }
  }
});
