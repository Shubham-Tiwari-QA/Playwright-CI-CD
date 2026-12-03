const { expect } = require('@playwright/test');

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

  async openBuyOffline() {
    await this.page.getByRole('link', { name: /Extras/i }).click();
    await this.page.getByRole('link', { name: /Buy Offline W\/O OTP/i }).click();
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await expect(this.page.getByRole('textbox', { name: /Registered mobile number/i })).toBeVisible();
  }

  async validateMobile() {
    const mobile = this.page.getByRole('textbox', { name: /Registered mobile number/i });
    await mobile.fill(this.config.phone10);
    await this.page.getByRole('button', { name: /Validate Mobile Number/i }).click();
    await expect(
      this.page.getByRole('button', { name: /^Proceed$/i }),
      `Mobile ${this.config.phone10} was not accepted`
    ).toBeVisible({ timeout: 20000 });
    await this.page.getByRole('button', { name: /^Proceed$/i }).click();
    await this.page.waitForLoadState('domcontentloaded');
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});

    // Land on Parents Profile, student form, or package picker.
    await expect
      .poll(
        async () => {
          if (/\/user_profile/i.test(this.page.url())) return 'profile';
          if (await this.page.getByRole('heading', { name: /Parents Profile/i }).isVisible().catch(() => false)) {
            return 'profile';
          }
          if (await this.page.getByRole('textbox', { name: /Student Name/i }).isVisible().catch(() => false)) {
            return 'student';
          }
          if (await this.page.getByRole('link', { name: /Select Packages/i }).isVisible().catch(() => false)) {
            return 'packages';
          }
          return '';
        },
        { timeout: 30000, message: 'Buy Offline did not open profile/student/packages after mobile Proceed' }
      )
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

    // Prefer existing child (#selChildName). Always keep #txtChildName filled —
    // the jQuery handler aborts with toastr if name is empty.
    const childSelect = this.page.locator('#selChildName');
    const childValue = await childSelect.locator('option').evaluateAll((opts, name) => {
      const hit = opts.find((o) => o.value && new RegExp(name, 'i').test((o.textContent || '').trim()));
      return hit ? hit.value : '';
    }, this.config.studentName);

    if (childValue) {
      await childSelect.selectOption(childValue);
      await this.page.waitForTimeout(400);
    }
    await this.page.locator('#txtChildName').fill(this.config.studentName);
    await expect(this.page.locator('#txtChildName')).toHaveValue(/.+/);

    // Class chip sets #txtChildClass (data-class-id) + alert-success.
    const className = this.config.studentClass || 'Class 1';
    const classChip = this.page.locator(`div.class-div[data-class="${className}"]`).first();
    await expect(classChip, `Class chip missing: ${className}`).toBeVisible({ timeout: 10000 });
    await classChip.click();
    await expect(classChip).toHaveClass(/alert-success/);
    await expect(this.page.locator('#txtChildClass')).not.toHaveValue('');

    // Fire the same jQuery click handler the UI binds (avoids missed DOM clicks).
    await this.page.evaluate(() => {
      const $ = window.jQuery || window.$;
      if ($) $('#selectPackageTrigger').trigger('click');
      else document.querySelector('#selectPackageTrigger')?.click();
    });

    await expect(this.page.locator('#second'), 'Package tab did not open').toHaveClass(/active/, {
      timeout: 20000,
    });
    await expect(this.page.locator('#search-input')).toBeVisible({ timeout: 15000 });

    const liveFilter = this.page.getByRole('button', {
      name: new RegExp(`^${this.config.packageFilter || 'Live Classes'}$`, 'i'),
    });
    if (await liveFilter.isVisible().catch(() => false)) {
      await liveFilter.click();
      await this.page.waitForTimeout(400);
    }

    const search = this.page.locator('#search-input');
    if (await search.isVisible().catch(() => false)) {
      await search.fill(this.config.packageText);
      await this.page.waitForTimeout(700);
    }

    // 1-1 live-class card, e.g. #package-all-60 for Mental Math - 30 sessions.
    const packageCard = this.page
      .locator('#second .eq-panel.package')
      .filter({ hasText: new RegExp(this.config.packageText, 'i') })
      .filter({ hasText: /Live Class|\(1-1\)/i })
      .first();
    await expect(packageCard, `1-1 package not listed: ${this.config.packageText}`).toBeVisible({
      timeout: 20000,
    });
    await packageCard.scrollIntoViewIfNeeded();
    const trigger = packageCard.locator('.select-package-trigger').first();
    if (await trigger.isVisible().catch(() => false)) {
      await trigger.click();
    } else {
      await packageCard.click();
    }

    await expect(
      this.page.locator('#txtSelectedPackageId'),
      'Package click did not bind txtSelectedPackageId'
    ).not.toHaveValue('', { timeout: 10000 });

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

    // Select2 hides the native <select> (aria-hidden). Prefer setting value with force.
    const forced = await native
      .selectOption(this.config.agentValue, { force: true })
      .then(() => true)
      .catch(() => false);
    if (forced) {
      await this.page.evaluate(() => {
        const el = document.querySelector('#txtcrmagentphone');
        if (el) el.dispatchEvent(new Event('change', { bubbles: true }));
      });
      return;
    }

    // Fallback: open Select2 UI and pick by value/text.
    const container = this.page.locator(
      '#select2-txtcrmagentphone-container, [aria-labelledby*="txtcrmagentphone"]'
    ).first();
    await container.click();
    const search = this.page.locator('.select2-container--open input.select2-search__field, input[type="search"]').last();
    if (await search.isVisible({ timeout: 3000 }).catch(() => false)) {
      await search.fill(this.config.agentValue);
    }
    const option = this.page.locator('.select2-results__option').filter({
      hasText: new RegExp(this.config.agentValue),
    }).first();
    await option.click();
  }

  async payOffline() {
    const paymentTab = this.page.getByRole('link', { name: /^Payment$/i });
    if (await paymentTab.isVisible().catch(() => false)) {
      await paymentTab.click().catch(() => {});
    }

    await this.selectCrmAgent();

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
    const errorPopup = this.page.locator('.swal2-popup, .alert-danger').filter({
      hasText: /error|failed/i,
    });
    await expect(errorPopup).toHaveCount(0);

    const confirmed = this.page.getByText(/success|saved|order|confirmation/i).first();
    const urlOk = /confirmation|order|offline/i.test(this.page.url());
    if (!urlOk) {
      await expect(confirmed, 'Offline payment did not show a success or order confirmation').toBeVisible({
        timeout: 25000,
      });
    }
  }
}

module.exports = { BuyOfflinePage };
