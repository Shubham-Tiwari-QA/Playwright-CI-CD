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

  adminBase() {
    if (this.config.adminBase) return String(this.config.adminBase).replace(/\/$/, '');
    try {
      return new URL(this.config.loginUrl || this.config.batchesUrl).origin;
    } catch (_) {
      return 'https://stagelearn.classmonitor.com';
    }
  }

  async resolveTeacherIdFromDirectory(availableRowText) {
    const teachersUrl =
      this.config.teachersUrl || `${this.adminBase()}/learn/admin/expert/teachers`;
    await this.page.goto(teachersUrl, {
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
   * Ensure test teacher has preferred slot; create Mon 3:30–4:30 PM if missing.
   */
  async ensureFallbackTeacherSlot() {
    const teacherId = this.config.fallbackTeacherId;
    const preferLabel = this.config.preferTimeLabel || '3:30 PM';
    const prefer24 = this.config.preferTime || '15:30';
    const editSlots = `${this.adminBase()}/learn/admin/expert/teacher/${teacherId}/edit-slots`;
    await this.page.goto(editSlots, { waitUntil: 'domcontentloaded' });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});

    const slotInfo = await this.page.locator('input[name*="[start_date]"]').evaluateAll(
      (ins, needle) => {
        const values = ins.map((i) => String(i.value || '').trim()).filter(Boolean);
        const preferHit = values.find(
          (v) =>
            new RegExp(needle.label.replace(/\s+/g, '\\s*'), 'i').test(v) ||
            v.includes(needle.hhmm)
        );
        return { count: values.length, preferHit: preferHit || '', values };
      },
      { label: preferLabel, hhmm: prefer24 }
    );

    // Already has preferred slot, or any slots on live — reuse (don't block on add-slot UI).
    if (slotInfo.preferHit || slotInfo.count > 0) {
      return {
        teacherId,
        teacherName: this.config.fallbackTeacherName,
        dayIndex: this.config.preferDayIndex ?? 0,
        timeLabel: this.toAmPmLabel(slotInfo.preferHit) || preferLabel,
        created: false,
        existingSlots: slotInfo.count,
      };
    }

    const addBtn = this.page.locator('#btnAddSlot');
    if (!(await addBtn.isVisible().catch(() => false))) {
      console.warn('No slots and no Add Slot button — continuing with preferred time label');
      return {
        teacherId,
        teacherName: this.config.fallbackTeacherName,
        dayIndex: this.config.preferDayIndex ?? 0,
        timeLabel: preferLabel,
        created: false,
      };
    }

    const now = new Date();
    const join =
      `${String(now.getDate()).padStart(2, '0')}/` +
      `${String(now.getMonth() + 1).padStart(2, '0')}/` +
      `${now.getFullYear()}`;
    const endLabel = preferLabel.replace(
      /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i,
      (_, h, m, ap) => {
        let hour = Number(h);
        const min = m;
        const ampm = String(ap).toUpperCase();
        let next = hour + 1;
        let nextAmpm = ampm;
        if (next === 12) nextAmpm = ampm === 'AM' ? 'PM' : 'AM';
        if (next > 12) next = 1;
        return `${next}:${min} ${nextAmpm}`;
      }
    );

    await addBtn.click();
    await this.page.waitForTimeout(800);
    const key = '-10';
    const dayIndex = Number(this.config.preferDayIndex ?? 0); // 0=Mon → day_2 in UI
    const dayCheckbox = this.page.locator(`#day_${dayIndex + 2}_slot_${key}`);
    if (!(await dayCheckbox.isVisible().catch(() => false))) {
      console.warn('Add-slot day checkbox missing on live UI — using preferred time without new slot');
      return {
        teacherId,
        teacherName: this.config.fallbackTeacherName,
        dayIndex: this.config.preferDayIndex ?? 0,
        timeLabel: preferLabel,
        created: false,
      };
    }
    await dayCheckbox.check({ force: true });
    await this.page.locator(`#start_date_slot_${key}`).evaluate((el, label) => {
      el.removeAttribute('readonly');
      el.value = label;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      if (window.jQuery) window.jQuery(el).val(label).trigger('change');
    }, preferLabel);
    await this.page.locator(`#end_date_slot_${key}`).evaluate((el, label) => {
      el.removeAttribute('readonly');
      el.value = label;
    }, endLabel || '4:30 PM');
    await this.page.locator(`#joining_date_slot_${key}`).evaluate((el, joinDate) => {
      el.value = joinDate;
    }, join);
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
      dayIndex: this.config.preferDayIndex ?? 0,
      timeLabel: preferLabel,
      created: true,
    };
  }

  isTestTeacherName(name) {
    const pattern = String(this.config.testTeacherNamePattern || 'test').trim() || 'test';
    const re = new RegExp(pattern, 'i');
    const n = String(name || '');
    return re.test(n) || /test\s*teacher|avible/i.test(n);
  }

  /**
   * Teachers directory → ACTIVE teachers whose name matches Test teacher pattern.
   */
  async listActiveTestTeachers() {
    const teachersUrl =
      this.config.teachersUrl || `${this.adminBase()}/learn/admin/expert/teachers`;
    await this.page.goto(teachersUrl, { waitUntil: 'domcontentloaded' });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await this.page.waitForSelector('table tbody tr', { timeout: 30000 });

    const found = [];
    const seenPages = new Set();
    for (let guard = 0; guard < 60; guard += 1) {
      const pageKey = this.page.url();
      if (seenPages.has(pageKey) && guard > 0) break;
      seenPages.add(pageKey);

      const batch = await this.page.locator('table tbody tr').evaluateAll((trs) =>
        trs
          .map((tr) => {
            const text = (tr.textContent || '').replace(/\s+/g, ' ').trim();
            const href =
              tr
                .querySelector('a[href*="/expert/teacher/details/"]')
                ?.getAttribute('href') || '';
            const id = (href.match(/details\/(\d+)/) || [])[1] || '';
            const email = (text.match(/[\w.+-]+@[\w.-]+/i) || [])[0] || '';
            const active = /ACTIVE/i.test(text);
            let name = email ? text.split(email)[0] : text;
            name = name.replace(/^\d+\s*/, '').replace(/\s+/g, ' ').trim();
            return { id, name, email, active, raw: text.slice(0, 200) };
          })
          .filter((t) => t.id && t.name && t.active)
      );

      for (const t of batch) {
        if (this.isTestTeacherName(t.name)) found.push(t);
      }

      const next = this.page.locator('.pagination a').filter({ hasText: /^›$/ }).first();
      if (!(await next.isVisible().catch(() => false))) break;
      const parentLi = next.locator('xpath=ancestor::li[1]');
      const disabled = await parentLi.getAttribute('class').catch(() => '');
      if (disabled && /disabled|active/i.test(disabled)) break;
      await next.click();
      await this.page.waitForTimeout(800);
    }

    const byId = new Map();
    for (const t of found) byId.set(String(t.id), t);
    return [...byId.values()];
  }

  /**
   * Live/prod: only ACTIVE Test teachers. Prefer configured ID if still active,
   * else first active Test teacher. Create slot if missing.
   */
  async ensureTestTeacherOnly() {
    let chosenId = String(this.config.fallbackTeacherId || '').trim();
    let chosenName = this.config.fallbackTeacherName || 'Test Teacher';

    let activeTests = [];
    try {
      activeTests = await this.listActiveTestTeachers();
    } catch (err) {
      console.warn(
        'Could not list active test teachers:',
        err && err.message ? err.message : err
      );
    }

    if (activeTests.length) {
      const preferred = activeTests.find((t) => String(t.id) === chosenId);
      const pick = preferred || activeTests[0];
      chosenId = String(pick.id);
      chosenName = pick.name || chosenName;
      this.config.fallbackTeacherId = chosenId;
      this.config.fallbackTeacherName = chosenName;
      console.log(
        `Active Test teachers (${activeTests.length}): ` +
          activeTests.map((t) => `#${t.id} ${t.name}`).join(' | ')
      );
      console.log(`Using Test teacher #${chosenId} ${chosenName}`);
    } else if (!chosenId) {
      throw new Error(
        'Live pe koi ACTIVE Test teacher nahi mila. Teachers list check karo / LIVE_TEST_TEACHER_PATTERN.'
      );
    } else {
      console.log(
        `Active Test teacher list empty — configured fallback #${chosenId} ${chosenName} use kar rahe hain`
      );
    }

    const teacher = await this.ensureFallbackTeacherSlot();
    return {
      ...teacher,
      teacherId: chosenId,
      teacherName: chosenName,
      timeLabel: teacher.timeLabel || this.config.preferTimeLabel,
      dayIndex: teacher.dayIndex ?? this.config.preferDayIndex ?? 0,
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
