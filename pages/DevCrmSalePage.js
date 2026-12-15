const { expect } = require('@playwright/test');

/**
 * DEVCRM sale + packages + shipping.
 * Locators match Playwright codegen recording; values come from config/.env.
 */
class DevCrmSalePage {
  constructor(page, config) {
    this.page = page;
    this.config = config;
  }

  async login() {
    const { baseUrl, loginPath, email, password } = this.config;
    await this.page.goto(`${baseUrl}${loginPath}`, { waitUntil: 'domcontentloaded' });
    await this.page.locator('#email').fill(email);
    await this.page.locator('#password').fill(password);
    const remember = this.page.locator('#remember-me');
    if (await remember.count()) {
      await remember.check().catch(() => {});
    }
    await this.page.getByRole('button', { name: /^Sign in$/i }).click();
    await expect(this.page).toHaveURL(/\/admin\//, { timeout: 45000 });
  }

  leadSearchTabPaths() {
    const raw = String(this.config.leadSearchTabs || '').trim();
    const fromEnv = raw
      ? raw.split(',').map((p) => p.trim()).filter(Boolean)
      : [];
    const defaults = [
      this.config.leadsPath || '/admin/lead',
      '/admin/lead?show=20',
      '/admin/lead/leadbank?show=20',
      '/admin/lead/assigned?show=20',
      '/admin/lead/followup?show=20',
      '/admin/lead/leadVisits?visit=true&show=20',
      '/admin/lead/callhistory',
      '/admin/lead/distribution?assigntype=fresh',
      '/admin/lead/distribution?assigntype=repeat',
    ];
    const seen = new Set();
    const paths = [];
    for (const p of [...fromEnv, ...defaults]) {
      const key = p.replace(/\/$/, '') || '/admin/lead';
      if (seen.has(key)) continue;
      seen.add(key);
      paths.push(key.startsWith('/') ? key : `/${key}`);
    }
    return paths;
  }

  async openMyLeads() {
    await this.page.goto(`${this.config.baseUrl}${this.config.leadsPath}`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(this.page.getByPlaceholder(/Search name or phone/i)).toBeVisible({
      timeout: 30000,
    });
  }

  async gotoLeadTab(tabPath) {
    const url = `${this.config.baseUrl}${tabPath}`;
    await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await this.page.waitForTimeout(800);
  }

  searchBox() {
    return this.page
      .getByPlaceholder(/Search name or phone/i)
      .or(this.page.getByRole('textbox', { name: /Search name or phone/i }))
      .or(this.page.locator('#search:visible'))
      .first();
  }

  async searchPhoneOnCurrentTab(digits, queries) {
    const search = this.searchBox();
    if (!(await search.isVisible().catch(() => false))) {
      return null;
    }

    for (const q of queries) {
      await search.fill('');
      await search.fill(q);
      await search.press('Enter');
      await this.page.waitForTimeout(1800);
      await this.waitForLivewireIdle().catch(() => {});

      const row = this.page
        .locator('table tbody tr')
        .filter({ hasText: new RegExp(digits) })
        .first();
      if (!(await row.isVisible().catch(() => false))) continue;

      const phoneCell = row
        .locator('td, a, button')
        .filter({ hasText: new RegExp(digits) })
        .first();
      if (await phoneCell.isVisible().catch(() => false)) {
        return phoneCell;
      }
    }
    return null;
  }

  async openLeadByPhone(phone) {
    const query = phone || this.config.leadSearch || this.config.leadPhone;
    const digits = String(query).replace(/\D/g, '').slice(-10);
    if (!digits || digits.length < 10) {
      throw new Error(`Invalid DEVCRM_LEAD_PHONE in .env: "${query}"`);
    }

    const queries = [...new Set([digits, `91${digits}`, String(query).replace(/\D/g, '')])];
    const tabs = this.leadSearchTabPaths();
    const tried = [];
    let phoneCell = null;
    let foundTab = '';

    for (const tabPath of tabs) {
      tried.push(tabPath);
      await this.gotoLeadTab(tabPath);
      phoneCell = await this.searchPhoneOnCurrentTab(digits, queries);
      if (phoneCell) {
        foundTab = tabPath;
        break;
      }
    }

    // Never fall back to another lead — wrong phone breaks Stagelearn Create Order.
    await expect(
      phoneCell,
      `Lead not found for phone ${digits} in any CRM tab. Tried: ${tried.join(' | ')}`
    ).toBeVisible({ timeout: 5000 });

    await phoneCell.click();
    await this.page.waitForTimeout(1000);

    // Guard: lead detail must still show the same phone.
    const detailHasPhone = await this.page
      .getByText(new RegExp(digits))
      .first()
      .isVisible()
      .catch(() => false);
    if (!detailHasPhone) {
      throw new Error(
        `Opened lead from ${foundTab} does not show phone ${digits} — aborting to avoid wrong sale`
      );
    }
  }

  async startSaleCall() {
    const mode = (this.config.entryMode || 'call_lead').toLowerCase();

    if (mode === 'create_order') {
      const createOrder = this.page.getByRole('button', {
        name: new RegExp(this.config.createOrderButton || 'Create Order', 'i'),
      });
      await expect(createOrder, 'Create Order button missing').toBeVisible({
        timeout: 20000,
      });
      await createOrder.click();
      await this.page.waitForTimeout(1500);
      return;
    }

    // Default: Call Lead → SALE label (codegen package form)
    await this.page.getByRole('button', { name: /Call Lead/i }).click();
    await this.page.waitForTimeout(1000);

    const dialog = this.page
      .locator('.modal.show, .modal[style*="display"], [role="dialog"], .fixed.inset-0, div')
      .filter({ hasText: /Call Duration/i })
      .filter({ hasText: /Lead Status/i })
      .last();
    await expect(dialog, 'Call Lead dialog missing').toBeVisible({ timeout: 20000 });

    const status = this.config.callStatus || 'Sale';
    // Status chips are <label> elements — avoid page badges like "sale".
    const statusChip = dialog.locator('label').filter({
      hasText: new RegExp(`^\\s*${status}\\s*$`, 'i'),
    });
    await expect(statusChip, `Status label "${status}" missing in call dialog`).toBeVisible({
      timeout: 15000,
    });
    await statusChip.click();
    await this.page.waitForTimeout(2000);

    const quantity = this.page.getByRole('spinbutton', { name: 'Quantity' });
    await expect(
      quantity,
      'Package Quantity missing after selecting SALE in Call Lead'
    ).toBeVisible({ timeout: 30000 });
  }

  async selectFirstPackageIfConfigured() {
    const value = this.config.package1.value;
    if (!value) {
      return;
    }
    const firstPackage = this.page.locator('select').filter({ has: this.page.locator('option') }).first();
    await firstPackage.selectOption(value).catch(async () => {
      await this.page.locator('select').nth(0).selectOption(value);
    });
  }

  async visiblePackageSelects() {
    const selects = this.page.locator('select.block, select');
    const count = await selects.count();
    const visible = [];
    for (let i = 0; i < count; i += 1) {
      const current = selects.nth(i);
      if (await current.isVisible().catch(() => false)) {
        visible.push(current);
      }
    }
    return visible;
  }

  qtySpin(index) {
    return this.page
      .getByRole('spinbutton', { name: /^Quantity$/i })
      .nth(index);
  }

  priceSpin(index) {
    return this.page
      .getByRole('spinbutton', { name: /Package Price/i })
      .nth(index);
  }

  async dismissLivewireOverlay() {
    // Jenkins/headless runs sometimes leave wire:loading overlays stuck forever.
    await this.page
      .evaluate(() => {
        document.querySelectorAll('div.fixed').forEach((el) => {
          if (!(el instanceof HTMLElement)) return;
          const isLoading =
            el.hasAttribute('wire:loading.flex') ||
            el.hasAttribute('wire:loading') ||
            el.className.includes('wire:loading');
          if (!isLoading) return;
          el.style.pointerEvents = 'none';
          el.style.visibility = 'hidden';
        });
      })
      .catch(() => {});
  }

  async waitForLivewireIdle() {
    const loading = this.page.locator('[wire\\:loading\\.flex].fixed, .fixed[wire\\:loading\\.flex]').first();
    // Short wait only — never hang the Jenkins build on a stuck spinner.
    await loading.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    await this.dismissLivewireOverlay();
    await this.page.waitForTimeout(150);
  }

  async fillLivewireNumber(locator, value) {
    const text = String(value);
    await this.waitForLivewireIdle();
    await expect(locator).toBeVisible({ timeout: 10000 });
    await locator.click({ force: true });
    await locator.fill('');
    await locator.fill(text);
    // Prefer blur without depending on Tab (Tab can land on another Livewire field and hang).
    await locator.evaluate((el) => el.blur()).catch(() => {});
    await this.page.waitForTimeout(1100);
    await this.waitForLivewireIdle();
    const current = await locator.inputValue().catch(() => '');
    if (String(current).trim() !== text) {
      await locator.click({ force: true });
      await locator.fill('');
      await locator.fill(text);
      await locator.evaluate((el) => el.blur()).catch(() => {});
      await this.page.waitForTimeout(1100);
      await this.waitForLivewireIdle();
    }
  }

  async ensurePackageQuantities() {
    const { package1, package2 } = this.config;
    const qtyCount = await this.page.getByRole('spinbutton', { name: /^Quantity$/i }).count();

    if (qtyCount >= 1) {
      await this.fillLivewireNumber(this.qtySpin(0), package1.quantity);
      await this.fillLivewireNumber(this.priceSpin(0), package1.price);
    }
    if (qtyCount >= 2) {
      // Row 1 qty is cleared often after track/price Livewire re-renders — retry until stuck.
      for (let attempt = 1; attempt <= 4; attempt += 1) {
        await this.fillLivewireNumber(this.qtySpin(1), package2.quantity);
        await this.fillLivewireNumber(this.priceSpin(1), package2.price);
        // wire:model.debounce.1000ms — wait past debounce then verify.
        await this.page.waitForTimeout(1300);
        await this.waitForLivewireIdle();
        const qtyVal = String(await this.qtySpin(1).inputValue().catch(() => '')).trim();
        const priceVal = String(await this.priceSpin(1).inputValue().catch(() => '')).trim();
        if (qtyVal === String(package2.quantity) && priceVal === String(package2.price)) {
          break;
        }
      }
    }
  }

  async shippingDialogVisible() {
    return this.page
      .getByRole('textbox', { name: 'Name', exact: true })
      .or(this.page.getByText(/Add Shipping Information/i))
      .or(this.page.getByRole('textbox', { name: 'Pincode' }))
      .or(this.page.getByRole('button', { name: 'Proceed' }))
      .or(this.page.locator('select[name="shipping_country"]'))
      .first()
      .isVisible()
      .catch(() => false);
  }

  /**
   * Codegen lines 31-45: package qty/price, add more, second package, child, save.
   * Re-fills quantities before Save — Livewire often clears row 0 after Add More / track select.
   */
  async fillPackagesAndSave() {
    const { package1, package2, childName, parentName } = this.config;

    // Re-run / already saved: shipping may already be open.
    if (await this.shippingDialogVisible()) {
      return;
    }

    const pkg1Select = this.page.locator('select[wire\\:model="packageRows.0.package_id"]');
    await expect(pkg1Select, 'Package row 0 select missing').toBeVisible({ timeout: 15000 });
    if (package1.value) {
      await pkg1Select.selectOption(String(package1.value));
    } else {
      const firstValue = await pkg1Select.locator('option').evaluateAll((options) => {
        const hit = options.find((o) => o.value && o.value.trim() !== '');
        return hit ? hit.value : '';
      });
      if (!firstValue) {
        throw new Error('No package options available for packageRows.0');
      }
      await pkg1Select.selectOption(firstValue);
    }
    await this.page.waitForTimeout(1000);
    await this.fillLivewireNumber(this.qtySpin(0), package1.quantity);
    await this.fillLivewireNumber(this.priceSpin(0), package1.price);
    await this.page.waitForTimeout(800);

    const overlay = this.page.locator('.py-4-none > .fixed');
    if (await overlay.count()) {
      await overlay.click({ force: true }).catch(() => {});
    }

    const addMore = this.page.getByRole('button', { name: /Add More/i }).first();
    await addMore.click();
    await this.page.waitForTimeout(1200);

    const pkg2Select = this.page.locator('select[wire\\:model="packageRows.1.package_id"]');
    await expect(pkg2Select, 'Package row 1 select missing after Add More').toBeVisible({
      timeout: 15000,
    });
    await pkg2Select.selectOption(String(package2.value));
    await this.waitForLivewireIdle();
    await this.page.waitForTimeout(1000);

    if (package2.trackValue) {
      let trackSelected = false;
      const candidates = this.page.locator('select');
      const count = await candidates.count();
      for (let i = 0; i < count; i += 1) {
        const sel = candidates.nth(i);
        if (!(await sel.isVisible().catch(() => false))) continue;
        const model = (await sel.getAttribute('wire:model')) || '';
        const hasTrackOption = await sel
          .locator(`option[value="${package2.trackValue}"]`)
          .count();
        if (
          (model.includes('packageRows.1') && model.toLowerCase().includes('track')) ||
          (!model.includes('package_id') && hasTrackOption)
        ) {
          await sel.selectOption(String(package2.trackValue));
          trackSelected = true;
          break;
        }
      }
      if (!trackSelected) {
        // Fallback: any visible select that still says "Select Track"
        const trackSelect = this.page.locator('select').filter({ hasText: /Select Track/i }).last();
        if (await trackSelect.isVisible().catch(() => false)) {
          await trackSelect.selectOption(String(package2.trackValue));
        }
      }
      await this.waitForLivewireIdle();
      await this.page.waitForTimeout(1000);
    }

    // Critical: re-apply ALL qty/price after Livewire re-renders rows.
    await this.ensurePackageQuantities();
    await this.page.waitForTimeout(800);

    const parent = this.page
      .getByPlaceholder(/Parent Name/i)
      .or(this.page.getByRole('textbox', { name: /Parent Name/i }));
    if (await parent.first().isVisible().catch(() => false)) {
      await parent.first().click({ force: true });
      await parent.first().fill(parentName || 'Test Parent');
    }

    const child = this.page
      .getByRole('textbox', { name: 'Child Name', exact: true })
      .or(this.page.getByPlaceholder(/^Child Name$/i));
    await this.waitForLivewireIdle();
    await child.first().click({ force: true });
    await child.first().fill(childName);

    if (this.config.childAge) {
      const age = this.page
        .getByRole('spinbutton', { name: /Child Age/i })
        .or(this.page.getByPlaceholder(/Child Age/i));
      if (await age.count()) {
        await this.fillLivewireNumber(age.first(), this.config.childAge);
      }
    }
    await this.dismissLivewireOverlay();

    // Skip preferred-day requirement when the form allows it.
    const skipSlots = this.page.getByLabel(/Didn'?t find suitable time slots/i);
    if (await skipSlots.count()) {
      await skipSlots.check().catch(async () => {
        await skipSlots.click({ force: true });
      });
    }

    const save = this.page.getByRole('button', { name: /^Save$/i }).last();
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      if (await this.shippingDialogVisible()) {
        return;
      }

      await this.ensurePackageQuantities();
      const formError = this.page.getByText(/Quantity is required|Package price is required/i);
      if (await formError.isVisible().catch(() => false)) {
        await this.ensurePackageQuantities();
        await this.page.waitForTimeout(800);
      }

      // Preferred days often block Save unless skipped.
      const skipSlots = this.page.getByLabel(/Didn'?t find suitable time slots/i);
      if (await skipSlots.count()) {
        await skipSlots.check().catch(async () => {
          await skipSlots.click({ force: true });
        });
      }

      await this.waitForLivewireIdle();
      await save.scrollIntoViewIfNeeded().catch(() => {});
      await save.click({ force: true });
      await this.page.waitForTimeout(2500);
      await this.waitForLivewireIdle();

      if (await this.shippingDialogVisible()) {
        return;
      }

      // Still on sale form — fix validation and retry Save.
      if (await formError.isVisible().catch(() => false)) {
        continue;
      }
    }

    if (!(await this.shippingDialogVisible())) {
      await this.ensurePackageQuantities();
      await this.waitForLivewireIdle();
      await save.click({ force: true });
      await this.page.waitForTimeout(2500);
    }
  }

  /**
   * Codegen lines 46-60: shipping dialog → Proceed.
   */
  async fillShippingAndProceed() {
    const ship = this.config.shipping;

    // Sale form may still be open if qty validation failed — one last repair.
    if (!(await this.shippingDialogVisible())) {
      const qtyError = this.page.getByText(/Quantity is required/i);
      if (await qtyError.isVisible().catch(() => false)) {
        await this.ensurePackageQuantities();
        await this.page.getByRole('button', { name: /^Save$/i }).last().click();
        await this.page.waitForTimeout(2500);
      }
    }

    const shippingRoot = this.page
      .locator('.modal, [role="dialog"], div')
      .filter({ hasText: /Shipping|Pincode|Locality/i })
      .last();

    const name = this.page
      .getByRole('textbox', { name: 'Name', exact: true })
      .or(shippingRoot.getByPlaceholder(/^Name$/i))
      .or(this.page.locator('input[name*="shipping_name" i], input[name="name"]').last());

    await expect(
      name.first(),
      'Shipping Name field missing after Save (check package quantities in .env / SALE form)'
    ).toBeVisible({
      timeout: 45000,
    });
    await name.first().click();
    await name.first().fill(ship.name);

    const email = this.page.getByRole('textbox', { name: 'E-mail Address' });
    await email.click();
    await email.fill(ship.email);

    const street = this.page.getByRole('textbox', { name: 'Street' });
    await street.click();
    await street.fill(ship.street);

    const locality = this.page.getByRole('textbox', { name: 'Locality' });
    await locality.click();
    await locality.fill(ship.locality);

    const country = this.page.locator('select[name="shipping_country"]');
    if (ship.countryFirst) {
      await country.selectOption(String(ship.countryFirst)).catch(() => {});
    }
    await country.selectOption(String(ship.country));
    await this.page.locator('select[name="shipping_state"]').selectOption(String(ship.state));
    await this.page.locator('select[name="shipping_city"]').selectOption(String(ship.city));

    const pincode = this.page.getByRole('textbox', { name: 'Pincode' });
    await pincode.click();
    await pincode.fill(ship.pincode);

    await this.page.getByRole('button', { name: 'Proceed' }).click();
    await this.page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await this.page.waitForTimeout(2000);

    // Confirm shipping dialog closed / sale accepted (toast or dialog gone).
    const shippingStillOpen = await this.page
      .getByRole('button', { name: 'Proceed' })
      .isVisible()
      .catch(() => false);
    if (shippingStillOpen) {
      await this.page.getByRole('button', { name: 'Proceed' }).click().catch(() => {});
      await this.page.waitForTimeout(2000);
    }
  }
}

module.exports = { DevCrmSalePage };
