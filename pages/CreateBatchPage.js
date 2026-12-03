const { expect } = require('@playwright/test');

/**
 * Live Class Subscriptions → Create Batch for phone + package.
 * Creates batch with Save without teacher; teacher is assigned in a later step.
 */
class CreateBatchPage {
  constructor(page, config) {
    this.page = page;
    this.config = config;
  }

  async openSubscriptionCreateBatch() {
    const url = `${this.config.subscriptionsUrl}?search=${this.config.phone10}`;
    await this.page.goto(url, { waitUntil: 'domcontentloaded' });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await this.page.waitForTimeout(1200);

    const row = this.page
      .locator('table tbody tr')
      .filter({ hasText: new RegExp(this.config.phone10) })
      .filter({ hasText: new RegExp(this.config.packageText, 'i') })
      .first();

    await expect(row, `Subscription not found for ${this.config.phone10} / ${this.config.packageText}`).toBeVisible({
      timeout: 30000,
    });

    const create = row.getByRole('link', { name: /Create Batch/i });
    const existingBatch = row.locator('a[href*="/live_class/batch/"]').filter({ hasText: /.+/ }).first();

    if (await create.isVisible().catch(() => false)) {
      await create.click();
      await this.page.waitForURL(/\/batch\/.*\/create/i, { timeout: 30000 });
      await this.page.waitForTimeout(1500);
      return { created: false, alreadyBatched: false };
    }

    if (await existingBatch.isVisible().catch(() => false)) {
      const href = await existingBatch.getAttribute('href');
      const batchId = String(href || '').match(/\/batch\/(\d+)/)?.[1] || null;
      return { created: false, alreadyBatched: true, batchId };
    }

    throw new Error(
      `No Create Batch link (and no existing batch) for ${this.config.phone10} / ${this.config.packageText}`
    );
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

    let value = this.config.trackId;
    if (!value) {
      value = await track.locator('option').evaluateAll((os) => {
        const hit = os.find((o) => o.value);
        return hit ? hit.value : '';
      });
    }

    if (!value) {
      throw new Error(
        `Package "${this.config.packageText}" has no tracks on Create Batch. ` +
          `Choose a package that has tracks (example: Public Speaking - 30 Sessions).`
      );
    }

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
