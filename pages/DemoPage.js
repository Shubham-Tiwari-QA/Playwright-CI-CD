const { expect } = require('@playwright/test');
const {
  currentPreferredDate,
  currentPreferredTime,
  preferredScheduleNow,
} = require('../utils/helpers');
const { resolveDemoSubjectPackage } = require('../test-data/userPreference');

class DemoPage {
  /**
   * Live Class demo form at /demo.
   * Locators are scoped to #demo-form-enquiry because the page repeats ids
   * such as phone_number-err in a second form group.
   */
  constructor(page) {
    this.page = page;
    this.form = page.locator('#demo-form-enquiry');
    this.heading = page.getByRole('heading', { name: 'Demo Form - Live Class' });
    this.phone = this.form.locator('#customer_phone');
    this.dialCode = this.form.locator('.selected-dial-code');
    this.name = this.form.locator('#customer_name');
    this.email = this.form.locator('#email');
    this.childAge = this.form.locator('#selChildAge');
    this.painPoints = this.form.locator('#parent_pain_points');
    this.aspirations = this.form.locator('#parent_aspirations');
    this.packageSelect = this.form.locator('#selPackage');
    this.packageChoice = page.locator('#select2-selPackage-container');
    this.executive = this.form.locator('#selExecutive');
    this.executiveChoice = page.locator('#select2-selExecutive-container');
    this.groupDemo = this.form.locator('#slotOption1');
    this.oneToOneDemo = this.form.locator('#slotOption2');
    this.scheduleForm = this.form.locator('#scheduleForm');
    this.preferredDate = this.form.locator('#preferred_date');
    this.preferredTime = this.form.locator('#preferred_time');
    this.slot = this.form.locator('#SelectedSlot');
    this.slotSection = this.form.locator('#noteDiv');
    this.remarks = this.form.locator('#remarks');
    this.submitButton = this.form.locator('#sendNow');
    this.phoneError = this.form.locator('#phone_number-err').first();
    this.phoneInfo = this.form.locator('#phone_info');
    this.duplicateWarning = this.phoneInfo.getByText(
      'User is already registered for demo in the last 10 days'
    );
  }

  async goto(url) {
    const target = url || process.env.DEMO_BASE_URL || 'https://stagelearn.classmonitor.com/demo';
    await this.page.goto(target, { waitUntil: 'domcontentloaded' });
    await expect(this.heading).toBeVisible();
    await expect(this.submitButton).toBeVisible();
  }

  async selectPackage(packageValue) {
    const slotsResponse = this.page.waitForResponse(
      (response) => response.url().includes('/demo/availableSlots') && response.ok()
    );

    await this.packageSelect.selectOption(packageValue);

    const response = await slotsResponse;
    return response.json();
  }

  async listPackageOptions() {
    return this.packageSelect.evaluate((sel) =>
      [...sel.options]
        .filter((o) => o.value)
        .map((o) => ({ value: o.value, text: String(o.textContent || '').trim() }))
    );
  }

  async selectExecutiveByLabel(label) {
    const wanted = String(label || '').trim();
    const value = await this.executive.evaluate((sel, name) => {
      const opts = [...sel.options].filter((o) => o.value);
      const lower = (t) => String(t || '').trim().toLowerCase();
      const want = lower(name);
      // Live: always prefer Shubham QA agent when present
      const shubhamQa = opts.find(
        (o) => /shubham/i.test(o.textContent) && /\bqa\b/i.test(o.textContent)
      );
      if (shubhamQa && (/shubham/i.test(name) || /qa/i.test(name))) return shubhamQa.value;
      const exact = opts.find((o) => lower(o.textContent) === want);
      if (exact) return exact.value;
      const partial = opts.find((o) => lower(o.textContent).includes(want));
      if (partial) return partial.value;
      if (shubhamQa) return shubhamQa.value;
      const testOpt = opts.find((o) => /test\s*1/i.test(o.textContent));
      return testOpt ? testOpt.value : opts[0] ? opts[0].value : '';
    }, wanted);
    if (!value) throw new Error('Demo executive not found for: ' + wanted);
    await this.executive.selectOption(value);
    return value;
  }

  /**
   * Ensure demo Subject/Package has the user-preference package (inject if missing).
   */
  async ensurePackageOption(packageId, packageLabel) {
    const id = String(packageId || '').trim();
    const label = String(packageLabel || `Package ${id}`).trim();
    if (!id) throw new Error('Missing package id for demo Subject/Package');
    await this.packageSelect.evaluate(
      (sel, { id: value, label: text }) => {
        const exists = [...sel.options].some((o) => o.value === String(value));
        if (exists) return;
        const opt = document.createElement('option');
        opt.value = String(value);
        opt.textContent = text;
        sel.appendChild(opt);
        if (window.jQuery && window.jQuery(sel).data('select2')) {
          window.jQuery(sel).trigger('change.select2');
        }
      },
      { id, label }
    );
    return { value: id, label, match: 'preference' };
  }

  /**
   * Fill /demo using the package/subject chosen on user-preference one|group.
   * one → 1-1 demo schedule; group → group slot demo.
   */
  async fillFromUserPreference(config, filled) {
    const options = await this.listPackageOptions();
    const resolved = resolveDemoSubjectPackage(
      {
        packageId: filled.packageId,
        packageLabel: filled.packageLabel,
        track: filled.track,
      },
      options
    );

    // Only select packages that exist on /demo (Allow Demo=Yes in admin).
    // Injecting other ids shows "Unknown Package" in admin demos list.
    if (String(resolved.value) !== String(filled.packageId)) {
      throw new Error(
        `Demo form me package missing: "${filled.packageLabel || filled.packageId}". ` +
          `Admin → Packages → edit → Allow Demo = Yes. Demo options: ` +
          options.map((o) => `${o.value}:${o.text}`).join(', ')
      );
    }

    console.log(
      `Demo Subject/Package → ${resolved.label} (${resolved.value}) via ${resolved.match}` +
        ` | from user-preference/${filled.type}`
    );

    await this.phone.fill(config.phone10);
    await this.name.fill(config.parentName);
    if (config.email) await this.email.fill(config.email);
    await this.childAge.selectOption(String(config.childAge || '6'));
    await this.painPoints.fill(
      'Child needs help with focus confidence and speaking practice daily'
    );
    await this.aspirations.fill(
      'Child should build strong speaking reading writing and confidence'
    );

    let slots = { DemoSlots: [] };
    try {
      slots = await this.selectPackage(resolved.value);
    } catch (_) {
      // Injected / non-demo packages may not return availableSlots — use 1-1 schedule
      await this.packageSelect.selectOption(resolved.value);
      slots = { DemoSlots: [] };
    }
    await this.selectExecutiveByLabel(config.executiveLabel || 'Shubham Tiwari QA');
    await this.remarks.fill(
      `From user-preference/${filled.type} package="${filled.packageLabel || filled.packageId}"`
    );

    // Live: current time se 15 min peeche. Stage: abhi ka time.
    const minutesBehind = Number(
      config.demoMinutesBehind != null
        ? config.demoMinutesBehind
        : process.env.DEMO_TIME_OFFSET_MINUTES ||
            (config.isProd || process.env.USER_PREF_TARGET === 'prod' ? 15 : 0)
    );
    const schedule = preferredScheduleNow({ minutesBehind });
    const preferredDate = schedule.preferredDate;
    const manualTime = String(config.demoPreferredTime || '').trim();
    const preferredTime = /^\d{2}:\d{2}$/.test(manualTime)
      ? manualTime
      : schedule.preferredTime;
    console.log(
      `Demo schedule → ${preferredDate} ${preferredTime}` +
        (minutesBehind ? ` (${minutesBehind} min behind)` : '')
    );

    await this.chooseOneToOneDemo();
    await this.preferredDate.fill(preferredDate);
    await this.preferredTime.fill(preferredTime);
    return {
      ...resolved,
      demoMode: 'one-to-one',
      slotId: '',
      preferredDate,
      preferredTime,
      slotsAvailable: (slots.DemoSlots && slots.DemoSlots.length) || 0,
    };
  }

  async chooseGroupDemo() {
    await this.groupDemo.check();
    await expect(this.scheduleForm).toBeHidden();
    await expect(this.slot).toBeEnabled();
  }

  async chooseOneToOneDemo() {
    await this.oneToOneDemo.check();
    await expect(this.scheduleForm).toBeVisible();
    await expect(this.preferredDate).toBeEnabled();
    await expect(this.preferredTime).toBeEnabled();
    await expect(this.slot).toBeDisabled();
  }

  async selectCountry(countryCode) {
    await this.form.locator('.selected-flag').click();
    await this.page.locator(`li.country[data-country-code="${countryCode}"]`).first().click();
  }

  /**
   * The duplicate lookup listens to keyup, not the input event fired by fill().
   */
  async enterPhoneForLookup(phone) {
    const detailsResponse = this.page.waitForResponse(
      (response) => response.url().includes('/demo/check_details') && response.ok()
    );

    await this.phone.fill(phone);
    await this.phone.dispatchEvent('keyup');

    await detailsResponse;
  }

  async fillLead(data, { mode = 'one-to-one', slotValue } = {}) {
    await this.phone.fill(data.phone);
    await this.name.fill(data.name);

    if (data.email) {
      await this.email.fill(data.email);
    }

    await this.childAge.selectOption(data.childAge);
    await this.painPoints.fill(data.painPoints);
    await this.aspirations.fill(data.aspirations);
    await this.selectPackage(data.packageValue);
    await this.executive.selectOption(data.executiveValue);
    await this.remarks.fill(data.remarks || '');

    if (mode === 'group') {
      await this.chooseGroupDemo();
      await this.slot.selectOption(slotValue);
      return;
    }

    await this.chooseOneToOneDemo();
    await this.preferredDate.fill(data.preferredDate);
    await this.preferredTime.fill(data.preferredTime);
  }

  async submit() {
    await this.submitButton.click();
  }

  async submitRegistration() {
    const storeResponse = this.page.waitForResponse(
      (response) =>
        response.url().includes('/demo/store') && response.request().method() === 'POST'
    );

    await this.submitButton.click();

    const response = await storeResponse;
    await this.page.waitForLoadState('domcontentloaded');

    return response;
  }
}

module.exports = { DemoPage };
