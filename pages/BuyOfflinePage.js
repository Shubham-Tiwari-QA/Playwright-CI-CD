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
    // alpha-only field — series names must be letters only (Child automation One…).
    const name = this.studentNameSafe();
    const input = this.page.locator('#txtChildName');
    await expect(input).toBeVisible({ timeout: 15000 });
    await input.fill('');
    await input.fill(name);
    await expect(input).toHaveValue(name);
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

  /**
   * Buy Offline filter chips: All / Live Classes / Kits / …
   * Kits Live Classes pe nahi aate — default All, then search.
   */
  async clickPackageTab(tabName) {
    const name = String(tabName || 'All').trim() || 'All';
    const btn = this.page
      .locator('#second')
      .getByRole('button', { name: new RegExp(`^${escapeRegExp(name)}$`, 'i') })
      .or(this.page.getByRole('button', { name: new RegExp(`^${escapeRegExp(name)}$`, 'i') }))
      .first();
    if (await btn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await btn.click();
      await this.page.waitForTimeout(500);
      return true;
    }
    // Some UIs use <a> / tab links instead of buttons.
    const link = this.page
      .locator('#second a, #second .nav-link, #second .btn')
      .filter({ hasText: new RegExp(`^\\s*${escapeRegExp(name)}\\s*$`, 'i') })
      .first();
    if (await link.isVisible({ timeout: 2000 }).catch(() => false)) {
      await link.click();
      await this.page.waitForTimeout(500);
      return true;
    }
    return false;
  }

  async searchPackages(wantName) {
    const search = this.page.locator('#search-input');
    await expect(search, 'Package search box missing').toBeVisible({ timeout: 10000 });
    await search.click();
    await search.fill('');
    const q = String(wantName || '').trim();
    if (q) {
      await search.fill(q);
      await search.press('Enter').catch(() => {});
    }
    await this.page.waitForTimeout(900);
  }

  async selectPackageFilterAndSearch(wantName) {
    const preferred = String(this.config.packageFilter || 'All').trim() || 'All';
    // Always prefer All for kits/addons; still honour explicit Live Classes / Kits if set.
    const order = [/^\s*all\s*$/i.test(preferred) ? 'All' : preferred, 'All', 'Kits', 'Live Classes'];
    const tried = new Set();
    for (const tab of order) {
      const key = tab.toLowerCase();
      if (tried.has(key)) continue;
      tried.add(key);
      if (await this.clickPackageTab(tab)) break;
    }
    await this.searchPackages(wantName);
  }

  async findPackageCard(wantId, wantName) {
    const nameRe = wantName ? new RegExp(escapeRegExp(wantName), 'i') : null;

    if (wantId) {
      const byId = this.page.locator(`#package-all-${wantId}`);
      if (await byId.count()) {
        // May be in DOM but hidden under wrong filter — still prefer if visible/attached.
        if (await byId.isVisible().catch(() => false)) return byId;
        // Attached but hidden: caller will switch to All and retry.
        if (await byId.isAttached().catch(() => false)) {
          // Try force-scroll; if still not visible return null so All retry runs.
          await byId.scrollIntoViewIfNeeded().catch(() => {});
          if (await byId.isVisible().catch(() => false)) return byId;
        }
      }
    }

    if (nameRe) {
      const matches = this.page.locator('#second .eq-panel.package').filter({ hasText: nameRe });
      const count = await matches.count();
      for (let i = 0; i < count; i += 1) {
        const candidate = matches.nth(i);
        if (await candidate.isVisible().catch(() => false)) return candidate;
      }
    }

    // Last resort: any visible card whose id attribute matches.
    if (wantId) {
      const byAttr = this.page
        .locator(`#second .eq-panel.package[id="package-all-${wantId}"], #second [data-package-id="${wantId}"]`)
        .first();
      if (await byAttr.isVisible().catch(() => false)) return byAttr;
    }
    return null;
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

    const wantId = String(this.config.packageId || '').trim();
    const wantName = String(this.config.packageText || '').trim();
    // Kits Live Classes tab pe nahi milte — All pe click + search.
    await this.selectPackageFilterAndSearch(wantName);

    // DOM keeps hidden/filtered cards; prefer #package-all-{id}, else any visible match.
    let packageCard = await this.findPackageCard(wantId, wantName);
    if (!packageCard) {
      // Retry: force All + search again (kit / addon path).
      console.log('Package not visible — clicking All + search (kit path)');
      await this.clickPackageTab('All');
      await this.searchPackages(wantName || wantId);
      packageCard = await this.findPackageCard(wantId, wantName);
    }
    if (!packageCard && wantId) {
      // Id exists in DOM under All but may still be CSS-hidden — force click path.
      const attached = this.page.locator(`#package-all-${wantId}`);
      if (await attached.count()) {
        packageCard = attached;
        console.log(`Using attached #package-all-${wantId} (force)`);
      }
    }
    if (!packageCard) {
      throw new Error(`Package not listed after All+search: ${wantName || wantId}`);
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

    // Kits / some packages: shipping modal OR direct Payment tab.
    // Do NOT hard-fail if modal is missing — markShippedLocally handles both.
    const shippingOrPay = await Promise.race([
      this.page
        .locator('#shippingAddressModal.in, #shippingAddressModal.show')
        .first()
        .waitFor({ state: 'visible', timeout: 12000 })
        .then(() => 'shipping')
        .catch(() => null),
      this.page
        .getByRole('link', { name: /^Payment$/i })
        .waitFor({ state: 'visible', timeout: 12000 })
        .then(() => 'payment')
        .catch(() => null),
      this.page
        .locator('input.itemprice[placeholder="0.00"]:visible, input[placeholder="0.00"]:visible')
        .first()
        .waitFor({ state: 'visible', timeout: 12000 })
        .then(() => 'amount')
        .catch(() => null),
    ]);
    console.log(`After Proceed to Payment → ${shippingOrPay || 'unknown (will try shipping/payment helpers)'}`);
  }

  async fillShippingAddressFields(scope) {
    const root = scope || this.page;
    const cfg = this.config || {};
    const fillIf = async (selector, value) => {
      if (!value) return;
      const nodes = root.locator(selector);
      const count = await nodes.count();
      for (let i = 0; i < count; i += 1) {
        const node = nodes.nth(i);
        const ok = await node
          .evaluate((el) => {
            if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
              return false;
            }
            if (el.disabled || el.readOnly) return false;
            const style = window.getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden') return false;
            return true;
          })
          .catch(() => false);
        if (!ok) continue;
        await node.fill('');
        await node.fill(String(value));
        return;
      }
    };

    // Kit shipping often requires real address fields (not only Shipped Locally).
    await fillIf(
      '#txtShippingName, #shipping_name, input[name="ShippingName"], input[placeholder*="Name" i]',
      cfg.shipName || cfg.userName || 'Test automation'
    );
    await fillIf(
      '#txtShippingPhone, #shipping_phone, input[name="ShippingPhone"], input[placeholder*="Phone" i], input[placeholder*="Mobile" i]',
      cfg.shipPhone || cfg.phone10 || ''
    );
    await fillIf(
      '#txtShippingEmail, #shipping_email, input[name="ShippingEmail"], input[placeholder*="Email" i]',
      cfg.shipEmail || cfg.userEmail || 'automation@classmonitor.com'
    );
    await fillIf(
      '#txtShippingAddress, #shipping_address, textarea[name="ShippingAddress"], textarea[placeholder*="Address" i], input[name="ShippingAddress"]',
      cfg.shipAddress || cfg.location || 'Indore'
    );
    await fillIf(
      '#txtShippingLocality, #shipping_locality, input[name="ShippingLocality"], input[placeholder*="Locality" i]',
      cfg.shipLocality || cfg.location || 'Indore'
    );
    await fillIf(
      '#txtShippingCity, #shipping_city, input[name="ShippingCity"], input[placeholder*="City" i]',
      cfg.shipCity || cfg.location || 'Indore'
    );
    await fillIf(
      '#txtShippingPincode, #shipping_pincode, #txtPincode, input[name="ShippingPincode"], input[placeholder*="Pin" i]',
      cfg.shipPincode || '452001'
    );
  }

  async markShippedLocally() {
    const modal = this.page.locator('#shippingAddressModal');
    // Kits often need the modal; live class sometimes skips it.
    const modalOpen = await modal
      .waitFor({ state: 'visible', timeout: 8000 })
      .then(() => true)
      .catch(async () =>
        modal
          .evaluate((el) => el.classList.contains('in') || el.classList.contains('show'))
          .catch(() => false)
      );

    if (modalOpen || (await modal.locator('#chkLocallyShipped').isVisible().catch(() => false))) {
      console.log('Shipping modal open — Shipped Locally + address fields (kit-safe)');
      const shipped = modal.locator('#chkLocallyShipped');
      if (await shipped.isVisible().catch(() => false)) {
        await shipped.check({ force: true });
      }
      await this.fillShippingAddressFields(modal);

      const saveBtn = modal
        .locator('button, a.btn, input[type="submit"]')
        .filter({ hasText: /Save changes|Save|Submit/i })
        .first();
      await expect(saveBtn, 'Save missing on Shipping Address modal').toBeVisible({
        timeout: 10000,
      });
      await saveBtn.click();

      // Validation may keep modal open — retry once with address fill.
      const stillOpen = await modal
        .evaluate((el) => el.classList.contains('in') || el.classList.contains('show'))
        .catch(() => false);
      if (stillOpen) {
        console.log('Shipping modal still open — refill address + save');
        await this.fillShippingAddressFields(modal);
        if (await shipped.isVisible().catch(() => false)) {
          await shipped.check({ force: true });
        }
        await saveBtn.click();
      }
      await expect(modal).not.toHaveClass(/in|show/, { timeout: 20000 }).catch(() => {});
    } else if (await this.page.locator('#chkLocallyShipped').isVisible().catch(() => false)) {
      await this.page.locator('#chkLocallyShipped').check({ force: true });
      await this.fillShippingAddressFields(this.page);
      const saveChanges = this.page.getByRole('button', { name: /Save changes/i });
      if (await saveChanges.isVisible().catch(() => false)) {
        await saveChanges.click();
      }
    } else {
      console.log('No shipping modal — continue to Payment (ok for some packages)');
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
    // Close leftover shipping modal if it blocks Payment.
    const modal = this.page.locator('#shippingAddressModal.in, #shippingAddressModal.show').first();
    if (await modal.isVisible().catch(() => false)) {
      await this.markShippedLocally();
    }

    const paymentTab = this.page.getByRole('link', { name: /^Payment$/i });
    if (await paymentTab.isVisible().catch(() => false)) {
      await paymentTab.click().catch(() => {});
      await this.page.waitForTimeout(600);
    }

    await this.selectCrmAgent();
    // Live-class schedule only when that block is present (kits skip it).
    await this.fillLiveClassPreferenceIfAsked();

    // Skip hidden template rows like orderitems[undefined]['price'].
    const amount = this.page
      .locator('input.itemprice[placeholder="0.00"]:visible')
      .or(this.page.locator('input[placeholder="0.00"]:visible'))
      .or(this.page.getByRole('textbox', { name: '0.00' }))
      .first();
    await expect(
      amount,
      'Visible payment amount missing — package may not be selected (order item undefined). Kit: ensure All+search selected the card.'
    ).toBeVisible({ timeout: 30000 });
    await amount.scrollIntoViewIfNeeded();
    await amount.click();
    await amount.fill(this.config.amount);

    await this.page.getByRole('button', { name: /Offline Payment/i }).click();
    await this.page.getByRole('button', { name: /^Save$/i }).click();
    await this.page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  }

  async assertPaymentSaved() {
    await expect(this.page).not.toHaveURL(/\/login/i);

    // Dismiss non-blocking toasts; fail only on real error popups.
    const errorPopup = this.page.locator('.swal2-popup.swal2-icon-error, .alert-danger').filter({
      hasText: /error|failed|required/i,
    });
    if (await errorPopup.count()) {
      const msg = await errorPopup.first().innerText().catch(() => 'payment error');
      throw new Error(`Offline payment error: ${String(msg).replace(/\s+/g, ' ').trim()}`);
    }

    // Kits often land on orders / invoice; live class may show success toast.
    const urlOk =
      /confirmation|thank|success|order\/\d+|orders\/|invoice|subscription/i.test(
        this.page.url()
      );
    const confirmed = this.page
      .getByText(
        /payment\s*(saved|successful)|order\s*(created|placed|saved)|successfully|subscription\s*(created|saved)/i
      )
      .or(this.page.locator('.swal2-success, .alert-success'))
      .first();
    if (urlOk) {
      console.log(`Payment saved (url): ${this.page.url()}`);
      return;
    }
    await expect(
      confirmed,
      'Offline payment did not show a success / order confirmation'
    ).toBeVisible({ timeout: 25000 });
    console.log('Payment saved (success banner)');
  }
}

module.exports = { BuyOfflinePage };
