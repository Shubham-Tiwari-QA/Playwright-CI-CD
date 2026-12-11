const { expect } = require('@playwright/test');

/**
 * Admin LiveClass Demos → Assign Teacher (+ slot) for a pending demo.
 * Teachers come from /live_class/slotTeacher?package_id=… (subject-matched).
 */
class DemoAssignPage {
  constructor(page, config = {}) {
    this.page = page;
    this.config = config;
    this.baseUrl = String(
      config.adminBaseUrl || config.baseUrl || 'https://stagelearn.classmonitor.com'
    ).replace(/\/$/, '');
    this.loginUrl =
      config.loginUrl || `${this.baseUrl}/learn/admin/login`;
    this.demosUrl =
      config.demosUrl || `${this.baseUrl}/learn/admin/live_class/demos`;
    this.email = config.adminEmail || process.env.STAGELEARN_ADMIN_EMAIL || '';
    this.password =
      config.adminPassword || process.env.STAGELEARN_ADMIN_PASSWORD || '';
    // Stage default: Test Teacher (117). Live: match by name pattern only.
    this.preferredTeacherId = String(
      config.demoTeacherId || process.env.DEMO_TEACHER_ID || '117'
    );
    this.forceTestTeacher = Boolean(
      config.forceTestTeacher ||
        process.env.USER_PREF_FORCE_TEST_TEACHER === '1' ||
        process.env.FLOW_FORCE_TEST_TEACHER === '1'
    );
    this.testTeacherNamePattern = String(
      config.testTeacherNamePattern ||
        process.env.LIVE_TEST_TEACHER_PATTERN ||
        'test'
    );
  }

  pickTeacher(teachers) {
    const list = teachers || [];
    const pat = this.testTeacherNamePattern;
    const re = new RegExp(pat, 'i');
    const isTest = (t) =>
      re.test(String(t.name || '')) ||
      re.test(String(t.display_name || '')) ||
      /test\s*teacher/i.test(String(t.name || t.display_name || ''));

    if (this.forceTestTeacher) {
      const hit =
        (this.preferredTeacherId &&
          list.find((t) => String(t.id) === this.preferredTeacherId && isTest(t))) ||
        list.find((t) => isTest(t));
      if (!hit) {
        throw new Error(
          `Live/Test-Teacher-only: slotTeacher list me Test Teacher nahi mila (pattern=${pat}).`
        );
      }
      return hit;
    }
    return (
      list.find((t) => String(t.id) === this.preferredTeacherId) || list[0]
    );
  }

  async login() {
    await this.page.goto(this.loginUrl, { waitUntil: 'domcontentloaded' });
    await this.page.getByRole('textbox', { name: 'E-Mail Address' }).fill(this.email);
    await this.page.getByRole('textbox', { name: 'Password' }).fill(this.password);
    await this.page.getByRole('button', { name: 'Login' }).click();
    await this.page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await expect(
      this.page.getByRole('link', { name: /Demos|Teachers|Batches/i }).first()
    ).toBeVisible({ timeout: 45000 });
  }

  async listTeachersForPackage(packageId) {
    return this.page.evaluate(async (pkgId) => {
      const res = await fetch(`/learn/admin/live_class/slotTeacher?package_id=${pkgId}`, {
        credentials: 'same-origin',
      });
      const json = await res.json().catch(() => ({ teachers: [] }));
      return json.teachers || [];
    }, String(packageId));
  }

  static toSlotTime(preferredTime) {
    const m = String(preferredTime || '14:00:00').trim();
    let hours = 14;
    let minutes = 0;
    if (/^\d{1,2}:\d{2}/.test(m) && !/am|pm/i.test(m)) {
      const [h, min] = m.split(':').map(Number);
      hours = h;
      minutes = min;
    } else {
      const ampm = /pm/i.test(m);
      const nums = m.match(/(\d{1,2}):(\d{2})/);
      hours = nums ? Number(nums[1]) % 12 : 14;
      minutes = nums ? Number(nums[2]) : 0;
      if (ampm) hours += 12;
    }
    if (minutes >= 15 && minutes < 45) minutes = 30;
    else if (minutes >= 45) {
      minutes = 0;
      hours = (hours + 1) % 24;
    } else minutes = 0;
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  }

  /**
   * Assign teacher to the pending demo matching phone10 (and optional packageId).
   */
  async assignForPhone(phone10, packageId, schedule = {}) {
    const phone = String(phone10 || '').replace(/\D/g, '').slice(-10);
    await this.page.goto(`${this.demosUrl}?status=pending`, {
      waitUntil: 'domcontentloaded',
    });
    await this.page.waitForTimeout(1500);

    const match = await this.page.evaluate(
      ({ phone, packageId }) => {
        const links = [...document.querySelectorAll('a.open-demo-details')];
        for (const a of links) {
          let demo;
          try {
            demo = JSON.parse(a.getAttribute('data-demo') || '{}');
          } catch (_) {
            continue;
          }
          const mobile = String(demo.user_mobile || '').replace(/\D/g, '').slice(-10);
          if (mobile !== phone) continue;
          if (packageId && String(demo.package_id) !== String(packageId)) continue;
          const btn = a
            .closest('tr')
            ?.querySelector(`.openAssignModal[data-demoid="${demo.id}"]`);
          if (!btn) continue;
          return {
            demoId: String(demo.id),
            packageId: String(demo.package_id || packageId || ''),
            preferredDate: demo.preferred_date || '',
            preferredTime: demo.preferred_time || '',
          };
        }
        return null;
      },
      { phone, packageId: packageId ? String(packageId) : '' }
    );

    if (!match) {
      throw new Error(
        `Pending demo not found for phone ${phone}` +
          (packageId ? ` package ${packageId}` : '')
      );
    }

    const teachers = await this.listTeachersForPackage(match.packageId);
    if (!teachers.length) {
      throw new Error(
        `No teachers enrolled for package ${match.packageId}. ` +
          `Set package subject + teacher subjects/demo_expert tag.`
      );
    }
    const teacher = this.pickTeacher(teachers);

    await this.page.locator(`.openAssignModal[data-demoid="${match.demoId}"]`).click();
    await this.page.waitForTimeout(600);
    await this.page.evaluate((pkgId) => {
      const $ = window.jQuery;
      $('#package_id').val(String(pkgId)).trigger('change');
    }, match.packageId);
    await this.page.waitForTimeout(1200);

    await this.page.evaluate((t) => {
      const sel = document.querySelector('#teacher_id');
      if (![...sel.options].some((o) => o.value === String(t.id))) {
        const opt = document.createElement('option');
        opt.value = String(t.id);
        opt.textContent = t.display_name || t.name;
        sel.appendChild(opt);
      }
    }, teacher);
    await this.page.locator('#teacher_id').selectOption(String(teacher.id));

    const date =
      schedule.preferredDateIso ||
      match.preferredDate ||
      new Date().toISOString().slice(0, 10);
    const time = DemoAssignPage.toSlotTime(
      schedule.preferredTime || match.preferredTime || '14:00:00'
    );
    await this.page.locator('#slot_date').fill(date);
    await this.page.locator('#slot_time').selectOption(time).catch(async () => {
      await this.page.locator('#slot_time').selectOption('14:00');
    });
    await this.page.evaluate((demoId) => {
      document.querySelector('#demo_id').value = String(demoId);
    }, match.demoId);

    const respPromise = this.page.waitForResponse(
      (r) =>
        r.url().includes('/live_class/storeSlotsAndAssign') &&
        r.request().method() === 'POST',
      { timeout: 30000 }
    );
    await this.page.locator('#submitSlotBtn').click();
    const resp = await respPromise;
    if (!resp.ok()) {
      throw new Error(`storeSlotsAndAssign failed: ${resp.status()}`);
    }

    console.log(
      `Demo ${match.demoId} → teacher ${teacher.name} (${teacher.id}) @ ${date} ${time}`
    );
    return {
      demoId: match.demoId,
      packageId: match.packageId,
      teacherId: String(teacher.id),
      teacherName: teacher.name,
      date,
      time,
    };
  }
}

module.exports = { DemoAssignPage };
