const { expect } = require('@playwright/test');
const { escapeRegExp } = require('../utils/helpers');

/**
 * Live Class Subscriptions → Create Batch for phone + package.
 * Creates batch with Save without teacher; teacher is assigned in a later step.
 */
class CreateBatchPage {
  constructor(page, config) {
    this.page = page;
    this.config = config;
  }

  async searchSubscriptionsByPhone(phone) {
    const url = `${this.config.subscriptionsUrl}?search=${phone}`;
    await this.page.goto(url, { waitUntil: 'domcontentloaded' });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await this.page.waitForTimeout(800);

    const searchBox = this.page
      .locator(
        'input[type="search"], input[placeholder*="Search" i], input[name*="search" i]'
      )
      .first();
    if (await searchBox.isVisible().catch(() => false)) {
      await searchBox.fill(String(phone));
      await searchBox.press('Enter').catch(() => {});
      const searchBtn = this.page
        .locator('button[type="submit"], a, button')
        .filter({ has: this.page.locator('.fa-search, .glyphicon-search') })
        .first();
      if (await searchBtn.isVisible().catch(() => false)) {
        await searchBtn.click().catch(() => {});
      }
      await this.page.waitForTimeout(1000);
    }
  }

  async findSubscriptionRow(options = {}) {
    const timeoutMs = Number(options.timeoutMs || 45000);
    const phone = String(this.config.phone10 || '');
    const packageText = String(this.config.packageText || '').trim();
    const packageId = String(this.config.packageId || '').trim();

    const phoneRows = this.page.locator('table tbody tr').filter({
      hasText: new RegExp(phone),
    });

    const visible = await phoneRows
      .first()
      .isVisible({ timeout: timeoutMs })
      .catch(() => false);
    if (!visible) {
      throw new Error(`Subscription not found for phone ${phone}`);
    }

    // Prefer exact package name match, then package-id in Create Batch href, else phone-only.
    if (packageText) {
      const byName = phoneRows
        .filter({ hasText: new RegExp(escapeRegExp(packageText), 'i') })
        .first();
      if (await byName.isVisible().catch(() => false)) return byName;
    }

    if (packageId) {
      const count = await phoneRows.count();
      for (let i = 0; i < count; i += 1) {
        const row = phoneRows.nth(i);
        const href = await row
          .locator('a[href*="/live_class/batch/"]')
          .first()
          .getAttribute('href')
          .catch(() => '');
        // create URLs look like .../batch/automation/{packageId}/{subscriptionId}/create
        if (href && new RegExp(`/${escapeRegExp(packageId)}/\\d+/(create)?`, 'i').test(href)) {
          return row;
        }
      }
    }

    // If user set a package, do not silently pick another package's row.
    if (packageText || packageId) {
      const texts = [];
      const count = await phoneRows.count();
      for (let i = 0; i < Math.min(count, 8); i += 1) {
        texts.push((await phoneRows.nth(i).innerText()).replace(/\s+/g, ' ').trim().slice(0, 100));
      }
      throw new Error(
        `Subscription row not found for phone ${phone} / package "${packageText}"` +
          (packageId ? ` (id ${packageId})` : '') +
          (texts.length ? `. Rows: ${texts.join(' | ')}` : '')
      );
    }

    return phoneRows.first();
  }

  /** Soft search only — does not click Create Batch (safe before teacher pick). */
  async lookupSubscription(options = {}) {
    const timeoutMs = Number(options.timeoutMs || 12000);
    const phone = this.config.phone10;
    try {
      await this.searchSubscriptionsByPhone(phone);
      const row = await this.findSubscriptionRow({ timeoutMs });
      const create = row.getByRole('link', { name: /Create Batch/i });
      const existingBatch = row
        .locator('a[href*="/live_class/batch/"]')
        .filter({ hasText: /.+/ })
        .first();
      const hasCreate = await create.isVisible().catch(() => false);
      let batchId = null;
      let packageId = '';
      if (hasCreate) {
        const href = await create.getAttribute('href');
        const pkgFromUrl = String(href || '').match(
          /\/batch\/(?:automation\/)?(\d+)\/(\d+)\/create/i
        );
        if (pkgFromUrl?.[1]) {
          packageId = pkgFromUrl[1];
          this.config.packageId = packageId;
        }
      } else if (await existingBatch.isVisible().catch(() => false)) {
        const href = await existingBatch.getAttribute('href');
        batchId = String(href || '').match(/\/batch\/(\d+)/)?.[1] || null;
      }
      const text = (await row.innerText()).replace(/\s+/g, ' ').trim();
      return {
        found: true,
        hasCreate,
        alreadyBatched: !hasCreate && !!batchId,
        batchId,
        packageId,
        rowText: text.slice(0, 180),
      };
    } catch (_) {
      return { found: false, hasCreate: false, alreadyBatched: false, batchId: null };
    }
  }

  /**
   * @param {{ soft?: boolean, attempts?: number, timeoutMs?: number }} options
   * soft=true → return { found:false } instead of throwing when phone missing
   */
  async openSubscriptionCreateBatch(options = {}) {
    const soft = options.soft === true;
    const attempts = Number(options.attempts || (soft ? 2 : 4));
    const timeoutMs = Number(options.timeoutMs || (soft ? 12000 : 45000));
    const phone = this.config.phone10;
    let lastError = null;

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      await this.searchSubscriptionsByPhone(phone);
      await this.page.waitForTimeout(400 * attempt);

      try {
        const row = await this.findSubscriptionRow({ timeoutMs });
        const create = row.getByRole('link', { name: /Create Batch/i });
        const existingBatch = row
          .locator('a[href*="/live_class/batch/"]')
          .filter({ hasText: /.+/ })
          .first();

        if (await create.isVisible().catch(() => false)) {
          const href = await create.getAttribute('href');
          const pkgFromUrl = String(href || '').match(
            /\/batch\/(?:automation\/)?(\d+)\/(\d+)\/create/i
          );
          if (pkgFromUrl?.[1]) this.config.packageId = pkgFromUrl[1];

          await create.click();
          await this.page.waitForURL(/\/batch\/.*\/create/i, { timeout: 30000 });
          await this.page.waitForTimeout(1500);
          return { found: true, created: false, alreadyBatched: false };
        }

        if (await existingBatch.isVisible().catch(() => false)) {
          const href = await existingBatch.getAttribute('href');
          const batchId = String(href || '').match(/\/batch\/(\d+)/)?.[1] || null;
          return { found: true, created: false, alreadyBatched: true, batchId };
        }

        lastError = new Error(
          `No Create Batch link (and no existing batch) for ${phone} / ${this.config.packageText}`
        );
      } catch (err) {
        lastError = err;
      }
    }

    if (soft) {
      return {
        found: false,
        created: false,
        alreadyBatched: false,
        error: String(lastError && lastError.message ? lastError.message : lastError || ''),
      };
    }

    throw lastError || new Error(`Subscription not found for ${phone}`);
  }

  async selectFirstTrack() {
    await this.page.waitForTimeout(1000);
    const track = this.page.locator('#selectTrack');
    await expect(track).toBeVisible({ timeout: 15000 });

    await this.page
      .waitForFunction(() => document.querySelectorAll('#selectTrack option').length > 1, null, {
        timeout: 10000,
      })
      .catch(() => {});

    // Prefer configured track if present in dropdown; else first real option.
    const wantedTrack = String(this.config.trackId || '').trim();
    let value = await track.locator('option').evaluateAll((os, prefer) => {
      const real = os.filter((o) => o.value);
      if (prefer) {
        const hit = real.find((o) => String(o.value) === String(prefer));
        if (hit) return hit.value;
      }
      return real[0] ? real[0].value : '';
    }, wantedTrack);

    if (!value) {
      // One Livewire refresh sometimes populates tracks late.
      await this.page.waitForTimeout(1500);
      value = await track.locator('option').evaluateAll((os) => {
        const hit = os.find((o) => o.value);
        return hit ? hit.value : '';
      });
    }

    if (!value) {
      throw new Error(
        `Package "${this.config.packageText}" (id ${this.config.packageId || '?'}) has no tracks on Create Batch. ` +
          `Pick a package with Published tracks (example: Public Speaking - 30 Sessions).`
      );
    }
    this.config.trackId = value;

    await this.page.evaluate(async (trackValue) => {
      const id = document.querySelector('[wire\\:id]')?.getAttribute('wire:id');
      const comp = window.Livewire.find(id);
      await comp.set('selecttrack', trackValue);
      try {
        await comp.call('getTrackDetails', trackValue);
      } catch (_) {}
    }, value);

    await track.selectOption(value);
    await this.page.waitForTimeout(800);
    return value;
  }

  /** "3:30 PM" / "03:30 PM" / "15:30" → option value "15:30" */
  toSlotValue(time) {
    const raw = String(time || '').trim();
    if (/^\d{1,2}:\d{2}$/.test(raw) && !/[ap]m/i.test(raw)) {
      const [h, m] = raw.split(':');
      return `${String(Number(h)).padStart(2, '0')}:${m}`;
    }
    const ampm = raw.match(/^0?(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (!ampm) return raw;
    let h = Number(ampm[1]);
    const min = ampm[2];
    const isPm = /pm/i.test(ampm[3]);
    if (isPm && h < 12) h += 12;
    if (!isPm && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${min}`;
  }

  async setSchedule(startDate, timeLabel, dayName = 'Monday') {
    const day = dayName || 'Monday';
    const slotValue = this.toSlotValue(timeLabel);
    this._schedule = { startDate, day, slotValue };

    const dateInput = this.page.locator('input[name="startDate"]');
    await dateInput.fill(startDate);
    await dateInput.dispatchEvent('change');
    await dateInput.blur();

    // DOM-first: form POST reads selects. Avoid Livewire .set() here — it re-renders and clears slots.
    const slotSelect = this.page.locator(`select[name="slots[${day}][startTime]"]`);
    await expect(slotSelect).toBeVisible({ timeout: 10000 });
    await slotSelect.selectOption(slotValue);
    await slotSelect.dispatchEvent('change');
    await expect(slotSelect).toHaveValue(slotValue);

    await this.page.locator('#chkSaveWithoutTeacher').check({ force: true });
    await this.page.getByRole('radio', { name: /^Published$/i }).check({ force: true });

    const remark = this.page.locator(
      'input[name="txtRemark"], textarea[name="txtRemark"], #txtRemark, input[placeholder*="Remark" i]'
    );
    if (await remark.count()) {
      await remark.first().fill(this.config.batchRemark || 'automation');
    }

    // Re-apply slot after checkbox/radio (Livewire may remount selects)
    await slotSelect.selectOption(slotValue).catch(() => {});
    await expect(slotSelect).toHaveValue(slotValue);
    await this.page.waitForTimeout(300);
  }

  async submitAddBatch() {
    if (this._schedule) {
      const { day, slotValue, startDate } = this._schedule;
      await this.page.locator('input[name="startDate"]').fill(startDate).catch(() => {});
      const slotSelect = this.page.locator(`select[name="slots[${day}][startTime]"]`);
      await slotSelect.selectOption(slotValue);
      await expect(slotSelect, 'Time slot must be selected before Add Batch').toHaveValue(slotValue);
    }

    await this.page.locator('#batchAdd').click();
    await this.page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await this.page.waitForTimeout(2000);

    const url = this.page.url();
    if (/\/create/i.test(url)) {
      const toasts = await this.page
        .locator('.toast-message, .toast-error, .alert-danger')
        .allInnerTexts()
        .catch(() => []);
      throw new Error(
        `Create Batch did not leave the create page. url=${url}` +
          (toasts.length ? ` errors=${toasts.join(' | ')}` : '')
      );
    }

    const fromUrl = url.match(/\/batch\/(\d+)/)?.[1];
    let batchId = fromUrl && fromUrl !== '0' ? fromUrl : null;
    if (!batchId) {
      const hrefs = await this.page
        .locator('a[href*="/live_class/batch/"]')
        .evaluateAll((as) => as.map((a) => a.getAttribute('href') || ''));
      for (const href of hrefs) {
        const id = href.match(/\/batch\/(\d+)/)?.[1];
        if (id && id !== '0') {
          batchId = id;
          break;
        }
      }
    }

    return { url, batchId };
  }
}

module.exports = { CreateBatchPage };
