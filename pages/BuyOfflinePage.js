const { expect } = require('@playwright/test');
const { escapeRegExp } = require('../utils/helpers');

/**
 * Stagelearn admin: Buy Offline W/O OTP.
 * Flow: login → validate mobile → Parents Profile → student/package → ship → offline pay.
 */
class BuyOfflinePage {
  constructor(page, config) {
    this.page = page;
    this.config = config;
  }

  async login() {
    await this.page.goto(this.config.loginUrl, { waitUntil: 'domcontentloaded' });
    await this.page.getByRole('textbox', { name: 'E-Mail Address' }).fill(this.config.email);
    await this.page.getByRole('textbox', { name: 'Password' }).fill(this.config.password);
    await this.page.getByRole('button', { name: 'Login' }).click();
    await this.page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await expect(
      this.page.getByRole('link', { name: /Extras/i }),
      'Login failed — Extras menu not visible'
    ).toBeVisible({ timeout: 45000 });
  }

  adminBase() {
    if (this.config.adminBase) return String(this.config.adminBase).replace(/\/$/, '');
    try {
      return new URL(this.config.loginUrl || this.config.subscriptionsUrl).origin;
    } catch (_) {
      return 'https://stagelearn.classmonitor.com';
    }
  }

  async openBuyOffline() {
    // Live Extras menu often hides Buy Offline — go direct (works stage + prod).
    const buyUrl =
      this.config.buyOfflineUrl ||
      `${this.adminBase()}/learn/admin/offline/buy/withoutOTP`;
    await this.page.goto(buyUrl, { waitUntil: 'domcontentloaded' });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});

    const mobile = this.page.getByRole('textbox', { name: /Registered mobile number/i });
    if (await mobile.isVisible({ timeout: 8000 }).catch(() => false)) {
      return;
    }

    // Fallback: Extras dropdown (stage).
    await this.page.getByRole('link', { name: /Extras/i }).click().catch(() => {});
    const buyLink = this.page.getByRole('link', { name: /Buy Offline W\/O OTP/i });
    if (await buyLink.isVisible({ timeout: 5000 }).catch(() => false)) {
      await buyLink.click();
      await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    }
    await expect(
      mobile,
      `Buy Offline page not open (${buyUrl})`
    ).toBeVisible({ timeout: 20000 });
  }

  async nextBuyStep() {
    if (/\/user_profile/i.test(this.page.url())) return 'profile';
    if (
      await this.page
        .getByRole('heading', { name: /Parents Profile/i })
        .isVisible()
        .catch(() => false)
    ) {
      return 'profile';
    }
    if (
      await this.page
        .getByRole('textbox', { name: /Student Name|Child Name/i })
        .or(this.page.locator('#txtChildName'))
        .first()
        .isVisible()
        .catch(() => false)
    ) {
      return 'student';
    }
    if (
      await this.page
        .getByRole('link', { name: /Select Packages/i })
        .isVisible()
        .catch(() => false)
    ) {
      return 'packages';
    }
    if (/\/offline\/buy\/(login|student|package|payment)/i.test(this.page.url())) {
      return 'flow';
    }
    return '';
  }

  async validateMobile() {
    const mobile = this.page.getByRole('textbox', { name: /Registered mobile number/i });
    await expect(mobile).toBeVisible({ timeout: 20000 });
    await mobile.click();
    await mobile.fill('');
    await mobile.fill(this.config.phone10);
    // intl-tel-input: blur so CountryCode/iso bind before submit
    await mobile.press('Tab').catch(() => {});
    await this.page.waitForTimeout(400);

    const validateBtn = this.page.getByRole('button', {
      name: /Validate Mobile Number/i,
    });
    const proceedBtn = this.page.getByRole('button', { name: /^Proceed$/i });

    if (await validateBtn.isVisible().catch(() => false)) {
      await validateBtn.click();
      await this.page.waitForLoadState('domcontentloaded').catch(() => {});
      await this.page.waitForTimeout(1200);
    }

    // Live sometimes lands on profile right after Validate.
    // Else click Proceed while still on mobile entry.
    if (!(await this.nextBuyStep()) && (await proceedBtn.isVisible().catch(() => false))) {
      await proceedBtn.click();
      await this.page.waitForLoadState('domcontentloaded').catch(() => {});
      await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    }

    await expect
      .poll(async () => this.nextBuyStep(), {
        timeout: 45000,
        message: 'Buy Offline did not open profile/student/packages after mobile Proceed',
      })
      .not.toEqual('');
  }

  /**
   * Parents Profile (user_profile) — name + email + location are required.
   * Skips only when the flow already moved past this screen.
   */
  async fillParentProfileIfAsked() {
    const profileHeading = this.page.getByRole('heading', { name: /Parents Profile/i });
    const onProfile =
      /\/user_profile/i.test(this.page.url()) ||
      (await profileHeading.isVisible({ timeout: 10000 }).catch(() => false));

    if (!onProfile) {
      return false;
    }

    await expect(profileHeading).toBeVisible({ timeout: 15000 });

    const userName = this.page
      .getByRole('textbox', { name: /^User Name$/i })
      .or(this.page.getByPlaceholder(/User Name/i))
      .first();
    await userName.fill('');
    await userName.fill(this.config.userName);

    const email = this.page
      .getByRole('textbox', { name: /User E-Mail/i })
      .or(this.page.getByPlaceholder(/User E-Mail/i))
      .first();
    await expect(email, 'Parents E-Mail field missing').toBeVisible({ timeout: 10000 });
    await email.fill('');
    await email.fill(this.config.userEmail);
    await expect(email).toHaveValue(this.config.userEmail);

    const location = this.page
      .getByRole('textbox', { name: /^Location$/i })
      .or(this.page.getByPlaceholder(/^Location$/i))
      .first();
    await expect(location, 'Location field missing').toBeVisible({ timeout: 10000 });
    await location.fill('');
    await location.fill(this.config.location);
    await expect(location).toHaveValue(this.config.location);

    const referred = this.page.getByRole('combobox').first();
    if (await referred.isVisible().catch(() => false)) {
      await referred.selectOption({ label: this.config.referredBy }).catch(async () => {
        await referred.selectOption({ label: 'School' });
      });
    }

    await this.page.getByRole('button', { name: /^Proceed$/i }).click();
    await this.page.waitForURL((url) => !/\/user_profile/i.test(url.href), { timeout: 45000 });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await expect(profileHeading, 'Still on Parents Profile after Proceed').toBeHidden({ timeout: 10000 });
    return true;
  }

  /**
   * Stagelearn rejects blank or literal "Child" on Select Packages
   * (toastr: Please enter student name Or Select existing student).
   */
  studentNameSafe() {
    const raw = String(this.config.studentName || '').trim();
    if (!raw || /^child$/i.test(raw)) return 'Child automation';
    return raw;
  }

  async ensureStudentNameFilled() {
    const name = this.studentNameSafe();
    const input = this.page.locator('#txtChildName');
    await input.fill('');
    await input.fill(name);
    await expect(input).toHaveValue(name);
    // Guard against UI defaulting back to literal "Child".
    const current = String(await input.inputValue()).trim();
    if (!current || /^child$/i.test(current)) {
      await input.fill('Child automation');
    }
  }

  async openPackageTab() {
    await this.ensureStudentNameFilled();

    const dob = this.page.locator('#txtChildDob');
    if (await dob.isVisible().catch(() => false)) {
      const dobVal = String(this.config.studentDob || '').trim();
      if (dobVal && !(await dob.inputValue()).trim()) {
        await dob.fill(dobVal);
      }
    }

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await this.ensureStudentNameFilled();

      // Prefer real link click (same as user), then jQuery handler.
      const link = this.page.getByRole('link', { name: /Select Packages/i });
      if (await link.isVisible().catch(() => false)) {
        await link.click();
      } else {
        await this.page.evaluate(() => {
          const $ = window.jQuery || window.$;
          if ($) $('#selectPackageTrigger').trigger('click');
          else document.querySelector('#selectPackageTrigger')?.click();
        });
      }

      const opened = await this.page
        .locator('#second')
        .evaluate((el) => /active/i.test(el.className))
        .catch(() => false);
      if (opened) return;

      await this.page.waitForTimeout(1200 * attempt);

      if (
        await this.page
          .locator('#second')
          .evaluate((el) => /active/i.test(el.className))
          .catch(() => false)
      ) {
        return;
      }

      // Last resort: activate Bootstrap tab directly after child save path failed.
      if (attempt === 3) {
        await this.page.evaluate(() => {
          const $ = window.jQuery || window.$;
          if ($ && $.fn && $.fn.tab) {
            $('a[href="#second"]').tab('show');
          } else {
            document.querySelector('#first')?.classList.remove('active', 'in', 'show');
            const second = document.querySelector('#second');
            if (second) {
              second.classList.add('active', 'in', 'show');
              second.classList.remove('fade');
            }
          }
        });
        await this.page.waitForTimeout(500);
      }
    }

    await expect(this.page.locator('#second'), 'Package tab did not open').toHaveClass(/active/, {
      timeout: 5000,
    });
  }

  async fillStudentAndPackage() {
    if (
      /\/user_profile/i.test(this.page.url()) ||
      (await this.page.getByRole('heading', { name: /Parents Profile/i }).isVisible().catch(() => false))
    ) {
      await this.fillParentProfileIfAsked();
    }

    // Intermediate User/Parents Details on withoutOTP still needs Proceed.
    for (let i = 0; i < 3; i += 1) {
      if (await this.page.locator('#txtChildName').isVisible().catch(() => false)) break;
      const proceed = this.page.getByRole('button', { name: /^Proceed$/i });
      if (await proceed.isVisible().catch(() => false)) {
        await proceed.click();
        await this.page.waitForTimeout(1000);
      } else {
        break;
      }
    }

    await expect(this.page.locator('#txtChildName'), 'Student Details missing').toBeVisible({
      timeout: 20000,
    });

    const studentName = this.studentNameSafe();

    // Only bind an existing child on exact name match. Soft regex was selecting
    // kids named "Child" and the UI then blocked Select Packages.
    const childSelect = this.page.locator('#selChildName');
    if (await childSelect.isVisible().catch(() => false)) {
      const childValue = await childSelect.locator('option').evaluateAll((opts, name) => {
        const want = String(name || '')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase();
        const hit = opts.find((o) => {
          if (!o.value || o.value === '0') return false;
          const text = (o.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
          return text === want;
        });
        return hit ? hit.value : '';
      }, studentName);
      if (childValue) {
        await childSelect.selectOption(childValue);
        await this.page.waitForTimeout(400);
      }
    }

    await this.ensureStudentNameFilled();

    // Class chip sets #txtChildClass (data-class-id) + alert-success.
    const className = this.config.studentClass || 'Class 1';
    const classChip = this.page.locator(`div.class-div[data-class="${className}"]`).first();
    await expect(classChip, `Class chip missing: ${className}`).toBeVisible({ timeout: 10000 });
    await classChip.click();
    await expect(classChip).toHaveClass(/alert-success/);
    await expect(this.page.locator('#txtChildClass')).not.toHaveValue('');

    // Class click can reset name back to default "Child" — set again then open tab.
    await this.openPackageTab();
    await expect(this.page.locator('#search-input')).toBeVisible({ timeout: 15000 });

    const liveFilter = this.page.getByRole('button', {
      name: new RegExp(`^${this.config.packageFilter || 'Live Classes'}$`, 'i'),
    });
    if (await liveFilter.isVisible().catch(() => false)) {
      await liveFilter.click();
      await this.page.waitForTimeout(400);
    }

    const wantId = String(this.config.packageId || '').trim();
    const wantName = String(this.config.packageText || '').trim();
    const search = this.page.locator('#search-input');
    if (await search.isVisible().catch(() => false)) {
      await search.fill(wantName);
      await this.page.waitForTimeout(900);
    }

    // DOM keeps hidden kit cards; never use .first() on all panels.
    // Prefer #package-all-{id}, else visible Live Class / (1-1) card by name.
    let packageCard;
    if (wantId) {
      packageCard = this.page.locator(`#package-all-${wantId}`);
      await expect(
        packageCard,
        `Package id ${wantId} (#package-all-${wantId}) not in Buy Offline list`
      ).toBeAttached({ timeout: 20000 });
    } else {
      const nameRe = new RegExp(escapeRegExp(wantName), 'i');
      const visibleLive = this.page
        .locator('#second .eq-panel.package')
        .filter({ hasText: nameRe })
        .filter({ hasText: /Live Class|\(1-1\)/i });
      packageCard = visibleLive.first();
      // Pick first truly visible match.
      const count = await visibleLive.count();
      for (let i = 0; i < count; i += 1) {
        const candidate = visibleLive.nth(i);
        if (await candidate.isVisible().catch(() => false)) {
          packageCard = candidate;
          break;
        }
      }
      await expect(packageCard, `Package not listed: ${wantName}`).toBeVisible({
        timeout: 20000,
      });
    }

    await packageCard.scrollIntoViewIfNeeded().catch(() => {});
    const trigger = packageCard.locator('.select-package-trigger').first();
    if (await trigger.count()) {
      await trigger.click({ force: true });
    } else {
      await packageCard.click({ force: true });
    }

    await expect(
      this.page.locator('#txtSelectedPackageId'),
      'Package click did not bind txtSelectedPackageId'
    ).not.toHaveValue('', { timeout: 10000 });

    const selectedId = String(
      await this.page.locator('#txtSelectedPackageId').inputValue()
    ).trim();
    const selectedName = String(
      await this.page.locator('#txtSelectedPackageName').inputValue().catch(() => '')
    ).trim();

    if (wantId && selectedId && wantId !== selectedId) {
      throw new Error(
        `Wrong package selected: wanted id ${wantId} (${wantName}), got id ${selectedId} (${selectedName || 'unknown'})`
      );
    }
    if (
      wantName &&
      selectedName &&
      !selectedName.toLowerCase().includes(wantName.toLowerCase()) &&
      !wantName.toLowerCase().includes(selectedName.toLowerCase())
    ) {
      throw new Error(
        `Wrong package selected: wanted "${wantName}", got "${selectedName}" (id ${selectedId})`
      );
    }

    // Keep form package name; only sync id (and name if form name was blank).
    if (selectedId) this.config.packageId = selectedId;
    if (!wantName && selectedName) this.config.packageText = selectedName;
    console.log(
      `Buy Offline selected package id=${selectedId} name=${selectedName || wantName} (form kept="${this.config.packageText}")`
    );

    await this.page.getByRole('link', { name: /Proceed to Payment/i }).click();
    await this.page.waitForTimeout(800);

    // Shipping Address modal often opens here — payment tab is blocked until it is saved.
    await expect(
      this.page.locator('#shippingAddressModal.in, #shippingAddressModal.show').first(),
      'Shipping Address modal did not open after Proceed to Payment'
    ).toBeVisible({ timeout: 25000 });
  }

  async markShippedLocally() {
    const modal = this.page.locator('#shippingAddressModal');
    const modalOpen = await modal.evaluate((el) => el.classList.contains('in') || el.classList.contains('show')).catch(() => false);

    if (modalOpen || (await modal.locator('#chkLocallyShipped').isVisible().catch(() => false))) {
      await modal.locator('#chkLocallyShipped').check({ force: true });
      const saveBtn = modal
        .locator('button, a.btn, input[type="submit"]')
        .filter({ hasText: /Save changes/i })
        .first();
      await expect(saveBtn, 'Save changes missing on Shipping Address modal').toBeVisible({
        timeout: 10000,
      });
      await saveBtn.click();
      await expect(modal).not.toHaveClass(/in|show/, { timeout: 20000 });
    } else {
      const shipped = this.page.locator('#chkLocallyShipped').or(this.page.getByLabel(/Shipped Locally/i));
      await expect(shipped.first()).toBeVisible({ timeout: 20000 });
      await shipped.first().check({ force: true });
      const saveChanges = this.page.getByRole('button', { name: /Save changes/i });
      if (await saveChanges.isVisible().catch(() => false)) {
        await saveChanges.click();
      }
    }

    // Move to Payment tab after shipping is saved.
    const paymentTab = this.page.getByRole('link', { name: /^Payment$/i });
    if (await paymentTab.isVisible().catch(() => false)) {
      await paymentTab.click({ force: true });
      await this.page.waitForTimeout(500);
    }

    await this.page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  }

  async selectCrmAgent() {
    const native = this.page.locator('#txtcrmagentphone');
    await expect(native, 'CRM Agent Phone select missing').toBeAttached({ timeout: 20000 });

    const wantValue = String(this.config.agentValue || '').trim();
    const wantName = String(this.config.agentName || 'Shubham Tiwari').trim();
    const needles = [wantName, wantValue].filter(Boolean);

    const pickValue = await native.locator('option').evaluateAll((os, preferreds) => {
      const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const real = os.filter((o) => o.value && !/select/i.test(o.textContent || ''));
      if (!real.length) return '';
      for (const pref of preferreds) {
        const p = norm(pref);
        if (!p) continue;
        const hit =
          real.find((o) => o.value === pref) ||
          real.find((o) => norm(o.textContent).includes(p)) ||
          real.find((o) => p.includes(norm(o.textContent)));
        if (hit?.value) return hit.value;
      }
      return '';
    }, needles);

    expect(pickValue, `CRM agent not found for "${wantName}" / "${wantValue}"`).toBeTruthy();

    const forced = await native
      .selectOption(pickValue, { force: true })
      .then(() => true)
      .catch(() => false);
    if (forced) {
      await this.page.evaluate(() => {
        const el = document.querySelector('#txtcrmagentphone');
        if (el) el.dispatchEvent(new Event('change', { bubbles: true }));
      });
      return;
    }

    // Fallback: Select2 UI — search by name first.
    const container = this.page
      .locator(
        '#select2-txtcrmagentphone-container, [aria-labelledby*="txtcrmagentphone"]'
      )
      .first();
    await container.click();
    const search = this.page
      .locator(
        '.select2-container--open input.select2-search__field, input[type="search"]'
      )
      .last();
    const searchText = wantName || wantValue;
    if (searchText && (await search.isVisible({ timeout: 3000 }).catch(() => false))) {
      await search.fill(searchText);
    }
    const options = this.page.locator(
      '.select2-results__option:not(.select2-results__option--disabled)'
    );
    const byName = options.filter({ hasText: new RegExp(wantName.replace(/\s+/g, '\\s+'), 'i') }).first();
    if (await byName.isVisible().catch(() => false)) {
      await byName.click();
      return;
    }
    const byValue = options.filter({ hasText: new RegExp(wantValue, 'i') }).first();
    await expect(
      byValue,
      `CRM agent "${wantName}" not in Select2 list`
    ).toBeVisible({ timeout: 10000 });
    await byValue.click();
  }

  /** LiveClass payment requires start date + preferred day/time. */
  async fillLiveClassPreferenceIfAsked() {
    const heading = this.page.getByRole('heading', {
      name: /preference date and time.*LiveClass/i,
    });
    if (!(await heading.isVisible().catch(() => false))) return false;

    const start =
      this.config.startDate ||
      (() => {
        const d = new Date();
        d.setDate(d.getDate() + 4);
        return d.toISOString().slice(0, 10);
      })();

    const dateInput = this.page
      .locator('input[type="date"]')
      .or(this.page.getByLabel(/Start Date/i))
      .first();
    if (await dateInput.isVisible().catch(() => false)) {
      await dateInput.fill(start).catch(async () => {
        await dateInput.evaluate((el, v) => {
          el.value = v;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }, start);
      });
    }

    const dayName = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][
      Number(this.config.preferDayIndex ?? 0)
    ];
    const dayCb = this.page.getByRole('checkbox', { name: new RegExp(`^${dayName}$`, 'i') });
    if (await dayCb.isVisible().catch(() => false)) {
      await dayCb.check({ force: true }).catch(() => dayCb.click({ force: true }));
    }

    const timeLabel = this.config.preferTimeLabel || '3:30 PM';
    const timeSelect = this.page
      .locator('select')
      .filter({ has: this.page.locator(`option:text-matches("${timeLabel.replace(/\s+/g, '\\\\s*')}", "i")`) })
      .first()
      .or(
        this.page
          .locator('select')
          .filter({ hasText: /Time/i })
          .nth(Number(this.config.preferDayIndex ?? 0))
      );
    // Prefer the select next to the checked day.
    const dayBlock = dayCb.locator('xpath=ancestor::div[contains(@class,"row") or contains(@class,"form")][1]');
    const scoped = dayBlock.locator('select').first();
    const target = (await scoped.isVisible().catch(() => false)) ? scoped : timeSelect;
    if (await target.isVisible().catch(() => false)) {
      await target
        .selectOption({ label: timeLabel })
        .catch(() => target.selectOption({ label: /3:30\s*PM/i }))
        .catch(async () => {
          const val = await target.locator('option').evaluateAll((os, want) => {
            const hit = os.find((o) => new RegExp(want, 'i').test(o.textContent || ''));
            return hit?.value || '';
          }, '3:30\\s*PM');
          if (val) await target.selectOption(val);
        });
    }
    return true;
  }

  async payOffline() {
    const paymentTab = this.page.getByRole('link', { name: /^Payment$/i });
    if (await paymentTab.isVisible().catch(() => false)) {
      await paymentTab.click().catch(() => {});
    }

    await this.selectCrmAgent();
    await this.fillLiveClassPreferenceIfAsked();

    // Skip hidden template rows like orderitems[undefined]['price'].
    const amount = this.page
      .locator('input.itemprice[placeholder="0.00"]:visible')
      .or(this.page.locator('input[placeholder="0.00"]:visible'))
      .or(this.page.getByRole('textbox', { name: '0.00' }))
      .first();
    await expect(
      amount,
      'Visible payment amount missing — package may not be selected (order item undefined)'
    ).toBeVisible({ timeout: 20000 });
    await amount.scrollIntoViewIfNeeded();
    await amount.click();
    await amount.fill(this.config.amount);

    await this.page.getByRole('button', { name: /Offline Payment/i }).click();
    await this.page.getByRole('button', { name: /^Save$/i }).click();
    await this.page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  }

  async assertPaymentSaved() {
    await expect(this.page).not.toHaveURL(/\/login/i);
    const errorPopup = this.page.locator('.swal2-popup.swal2-icon-error, .alert-danger').filter({
      hasText: /error|failed|required/i,
    });
    await expect(errorPopup).toHaveCount(0);

    // Do NOT treat still-on /offline/buy as success (false pass on live).
    const urlOk = /confirmation|thank|success|order\/\d+|orders\//i.test(this.page.url());
    const confirmed = this.page
      .getByText(/payment\s*(saved|successful)|order\s*(created|placed|saved)|successfully/i)
      .or(this.page.locator('.swal2-success, .alert-success'))
      .first();
    if (urlOk) return;
    await expect(
      confirmed,
      'Offline payment did not show a success / order confirmation'
    ).toBeVisible({ timeout: 25000 });
  }
}

module.exports = { BuyOfflinePage };
