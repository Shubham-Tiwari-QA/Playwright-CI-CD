const { expect } = require('@playwright/test');
const { escapeRegExp } = require('../utils/helpers');

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * Live Class Batches → assign a free teacher to an existing 1-1 batch.
 * Find Teachers Livewire UI often returns 0 even when Available Teachers has hits,
 * so assignment uses /learn/admin/live_class/teacherUpdate (same as admin Save).
 */
class AssignTeacherPage {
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
      this.page.getByRole('link', { name: /Extras|Batches|Teachers/i }).first(),
      'Login failed'
    ).toBeVisible({ timeout: 45000 });
  }

  batchRow() {
    const byPackage = this.page
      .locator('table tbody tr')
      .filter({ hasText: new RegExp(escapeRegExp(this.config.packageText), 'i') });
    const byStudent = byPackage.filter({
      hasText: new RegExp(escapeRegExp(this.config.studentName), 'i'),
    });
    const needsAssign = byStudent
      .filter({ has: this.page.getByRole('link', { name: 'Assign Teacher' }) })
      .or(byPackage.filter({ has: this.page.getByRole('link', { name: 'Assign Teacher' }) }));
    // Prefer pending assign → package+student → any package row.
    return needsAssign.or(byStudent).or(byPackage.first()).first();
  }

  async openBatches() {
    await this.page.goto(this.config.batchesUrl, { waitUntil: 'domcontentloaded' });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    // Search by student name when list is long
    const search = this.page.locator('input[type="search"], input[name="search"], #search');
    if (await search.first().isVisible().catch(() => false)) {
      await search.first().fill(this.config.studentName);
      await this.page.waitForTimeout(1200);
    }
    await expect(this.batchRow(), 'Target batch row not found').toBeVisible({ timeout: 20000 });
  }

  async readBatchInfo() {
    const row = this.batchRow();
    const text = (await row.innerText()).replace(/\s+/g, ' ').trim();
    const assign = row.getByRole('link', { name: 'Assign Teacher' });
    const needsAssign = await assign.isVisible().catch(() => false);
    let batchId = null;
    if (needsAssign) {
      const onclick = await assign.getAttribute('onclick');
      const match = String(onclick || '').match(/assignTeacher\(\s*\d+\s*,\s*(\d+)\s*\)/);
      batchId = match?.[1] || null;
    }
    if (!batchId) {
      const href = await row.locator('a[href*="/live_class/batch/"]').first().getAttribute('href');
      batchId = String(href || '').match(/\/batch\/(\d+)/)?.[1] || null;
    }
    return { text, needsAssign, batchId };
  }

  /**
   * Available Teachers page → first free teacher for package + preferred slots.
   * Returns { teacherId, teacherName, dayIndex, timeValue, timeLabel } or null.
   */
  async resolvePackageId() {
    if (this.config.packageId) return String(this.config.packageId);
    await this.page.goto(this.config.availableTeachersUrl, { waitUntil: 'domcontentloaded' });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    const name = String(this.config.packageText || '').trim();
    const id = await this.page.locator('#selPackageList option').evaluateAll((os, pkg) => {
      const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const want = norm(pkg);
      const exact = os.find((o) => norm(o.textContent) === want);
      if (exact?.value) return exact.value;
      // Escape regex metacharacters so "(group demo)" matches literally.
      const escaped = pkg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(escaped, 'i');
      const soft = os.find((o) => re.test(norm(o.textContent)));
      return soft?.value || '';
    }, name);
    if (!id) {
      throw new Error(`Could not resolve package id for "${this.config.packageText}"`);
    }
    this.config.packageId = id;
    return id;
  }

  async findAvailableTeacher() {
    const packageId = await this.resolvePackageId();
    await this.page.goto(this.config.availableTeachersUrl, { waitUntil: 'domcontentloaded' });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await this.page.locator('#selPackageList').selectOption(String(packageId));
    await this.page.locator('#startDate').fill(this.config.startDate).catch(() => {});

    const tries = [
      { dayIndex: this.config.preferDayIndex, time: this.config.preferTime },
      { dayIndex: 0, time: '15:30' },
      { dayIndex: 0, time: '14:30' },
      { dayIndex: 0, time: '11:00' },
      { dayIndex: 0, time: '18:00' },
      { dayIndex: 2, time: '15:30' },
      { dayIndex: 4, time: '10:00' },
    ];

    for (const trySlot of tries) {
      const slots = this.page.locator('select.slot-select');
      const count = await slots.count();
      for (let i = 0; i < count; i += 1) {
        await slots.nth(i).selectOption('');
      }
      const sel = slots.nth(trySlot.dayIndex);
      const value = await sel.locator('option').evaluateAll((os, want) => {
        const hit = os.find(
          (o) =>
            o.value === want ||
            (o.value || '').replace(/^0/, '') === want.replace(/^0/, '') ||
            (o.textContent || '').includes(want)
        );
        return hit?.value || '';
      }, trySlot.time);
      if (!value) continue;

      await sel.selectOption(value);
      await sel.dispatchEvent('change');
      await this.page.waitForTimeout(1800);
      await this.page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});

      const body = await this.page.locator('body').innerText();
      const avail = Number(body.match(/Available Teachers\s*\((\d+)\)/i)?.[1] || '0');
      if (!avail) continue;

      const teacherRow = this.page
        .locator('table tbody tr')
        .filter({ hasText: /ACTIVE/i })
        .filter({ hasText: /@/ })
        .first();
      if (!(await teacherRow.isVisible().catch(() => false))) continue;

      const rowText = (await teacherRow.innerText()).replace(/\s+/g, ' ').trim();
      let teacherId =
        (
          await teacherRow
            .locator('a[href*="/expert/teacher/details/"], a[href*="/teacher/"]')
            .first()
            .getAttribute('href')
            .catch(() => null)
        )?.match(/(\d+)(?:\/|$)/)?.[1] || null;

      if (!teacherId) {
        teacherId = await this.resolveTeacherIdFromDirectory(rowText);
      }
      if (!teacherId) continue;

      const teacherName =
        rowText.replace(/^\d+\s+/, '').split(/\s(?=[\w.+-]+@)/)[0]?.trim() || 'Teacher';
      const optionText = await sel.locator('option:checked').innerText().catch(() => '');
      const timeLabel =
        this.toAmPmLabel(optionText.trim()) ||
        this.toAmPmLabel(value) ||
        this.config.preferTimeLabel;
      return {
        teacherId,
        teacherName,
        dayIndex: trySlot.dayIndex,
        timeValue: value,
        timeLabel,
        rowText,
      };
    }
    return null;
  }

  toAmPmLabel(hhmm) {
    const raw = String(hhmm || '').trim();
    // Already "3:30 PM" / "03:30 PM"
    const ampmMatch = raw.match(/^0?(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (ampmMatch) {
      return `${Number(ampmMatch[1])}:${ampmMatch[2]} ${ampmMatch[3].toUpperCase()}`;
    }
    const m = raw.match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return '';
    let h = Number(m[1]);
    const min = m[2];
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return `${h}:${min} ${ampm}`;
  }

  async resolveTeacherIdFromDirectory(availableRowText) {
    await this.page.goto('https://stagelearn.classmonitor.com/learn/admin/expert/teachers', {
      waitUntil: 'domcontentloaded',
    });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    // Match by email or phone fragment from available row.
    const email = availableRowText.match(/[\w.+-]+@[\w.-]+/i)?.[0];
    const phone = availableRowText.match(/\b\d{10}\b/)?.[0];
    const rows = this.page.locator('table tbody tr');
    const count = await rows.count();
    for (let i = 0; i < count; i += 1) {
      const text = await rows.nth(i).innerText();
      if ((email && text.includes(email)) || (phone && text.includes(phone))) {
        const href = await rows.nth(i).locator('a[href*="/expert/teacher/details/"]').first().getAttribute('href');
        return href?.match(/details\/(\d+)/)?.[1] || null;
      }
    }
    return null;
  }

  /**
   * Create Mon 3:30–4:30 AM/PM style availability on fallback teacher when search is empty.
   */
  async ensureFallbackTeacherSlot() {
    const teacherId = this.config.fallbackTeacherId;
    const editSlots = `https://stagelearn.classmonitor.com/learn/admin/expert/teacher/${teacherId}/edit-slots`;
    await this.page.goto(editSlots, { waitUntil: 'domcontentloaded' });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});

    const hasSlot = await this.page.locator('input[name*="[start_date]"]').evaluateAll((ins) =>
      ins.some((i) => /3:30\s*PM|15:30/i.test(i.value))
    );
    if (hasSlot) {
      return {
        teacherId,
        teacherName: this.config.fallbackTeacherName,
        created: false,
      };
    }

    await this.page.locator('#btnAddSlot').click();
    await this.page.waitForTimeout(800);
    const key = '-10';
    await this.page.locator(`#day_2_slot_${key}`).check({ force: true }); // Monday
    await this.page.locator(`#start_date_slot_${key}`).evaluate((el) => {
      el.removeAttribute('readonly');
      el.value = '3:30 PM';
      el.dispatchEvent(new Event('change', { bubbles: true }));
      if (window.jQuery) window.jQuery(el).val('3:30 PM').trigger('change');
    });
    await this.page.locator(`#end_date_slot_${key}`).evaluate((el) => {
      el.removeAttribute('readonly');
      el.value = '4:30 PM';
    });
    await this.page.locator(`#joining_date_slot_${key}`).evaluate((el) => {
      el.value = '03/12/2026';
    });
    await this.page.locator(`#slot_avaliable_slot_${key}`).fill('365').catch(() => {});

    await this.page.evaluate(() => {
      const form = document.querySelector('#updateTeacher');
      if (form) form.submit();
    });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await expect(this.page.getByText(/time slots updated successfully/i)).toBeVisible({
      timeout: 15000,
    });

    return {
      teacherId,
      teacherName: this.config.fallbackTeacherName,
      created: true,
    };
  }

  async assignTeacherToBatch(batchId, teacherId, teacherIdOld = '0') {
    const result = await this.page.evaluate(
      async ({ batchId, teacherId, teacherIdOld }) => {
        const token =
          document.querySelector('meta[name="csrf-token"]')?.content ||
          document.querySelector('input[name="_token"]')?.value ||
          '';
        const body = new URLSearchParams({
          batchID: String(batchId),
          teacherIDOld: String(teacherIdOld || '0'),
          teacherID: String(teacherId),
          _token: token,
        });
        const res = await fetch('/learn/admin/live_class/teacherUpdate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            Accept: 'application/json',
            'X-CSRF-TOKEN': token,
            'X-Requested-With': 'XMLHttpRequest',
          },
          body,
        });
        const text = await res.text();
        let json = null;
        try {
          json = JSON.parse(text);
        } catch (_) {}
        return { status: res.status, text, json };
      },
      { batchId, teacherId, teacherIdOld }
    );

    if (!(result.json?.Status == 200 || /success/i.test(result.text))) {
      throw new Error(`teacherUpdate failed: ${result.text}`);
    }
    return result;
  }

  async assertTeacherAssigned(teacherNameHint) {
    await this.openBatches();
    const row = this.batchRow();
    await expect(row.getByRole('link', { name: 'Assign Teacher' })).toHaveCount(0);
    const text = await row.innerText();
    if (teacherNameHint) {
      await expect(row).toContainText(new RegExp(teacherNameHint, 'i'));
    }
    expect(text, 'Batch should no longer be PENDING without teacher').not.toMatch(/Assign Teacher/i);
    return text.replace(/\s+/g, ' ').trim();
  }
}

module.exports = { AssignTeacherPage, DAYS };
