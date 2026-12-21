const { expect } = require('@playwright/test');
const { loginAsTeacher } = require('../tests/helpers/auth');

/**
 * Teacher portal → My Demos → Share Your Feedback → Demo Status Complete.
 */
class TeacherDemoPage {
  constructor(page, config = {}) {
    this.page = page;
    this.config = config;
    this.baseUrl = String(
      config.teacherBaseUrl ||
        process.env.TEACHER_BASE_URL ||
        'https://stagelearn.classmonitor.com/teacher'
    ).replace(/\/$/, '');
    this.phone = String(
      config.teacherPhone || process.env.TEACHER_PHONE || '8817001132'
    ).replace(/\D/g, '');
    this.otp = String(config.teacherOtp || process.env.TEACHER_OTP || '1111');
  }

  async login() {
    await loginAsTeacher(this.page, { phone: this.phone, otp: this.otp });
  }

  async openMyDemos() {
    await this.page.goto(`${this.baseUrl}/mydemos`, { waitUntil: 'domcontentloaded' });
    await this.page.waitForTimeout(1500);
    await expect(this.page.getByRole('heading', { name: /Demo Scheduled/i })).toBeVisible({
      timeout: 30000,
    });
  }

  /**
   * Each student tab has its own observation + star ratings.
   * Stars stay locked until that student's comment ≥ 30 chars.
   * Progress = students × questions (e.g. 2×5 → 10/10).
   */
  async fillAllStudentFeedback(modal, observationText) {
    const tabLinks = modal.locator('#studentTabs a.nav-link');
    const tabCount = await tabLinks.count();
    const tabs = Math.max(tabCount, 1);

    for (let i = 0; i < tabs; i += 1) {
      let pane = modal;
      if (tabCount > 0) {
        const href = (await tabLinks.nth(i).getAttribute('href')) || '';
        await tabLinks.nth(i).click({ force: true });
        await this.page.waitForTimeout(500);
        if (href.startsWith('#')) {
          pane = modal.locator(href);
          await expect(pane).toBeVisible({ timeout: 10000 });
        } else {
          pane = modal.locator('.tab-pane.active').first();
        }
      }

      const obs = pane.locator('textarea.observation-input').first();
      if (await obs.count()) {
        const obsId = await obs.getAttribute('id');
        if (obsId) {
          await this.page.evaluate(
            ({ id, text }) => {
              const el = document.getElementById(id);
              if (!el) return;
              el.readOnly = false;
              el.removeAttribute('readonly');
              el.disabled = false;
              el.value = text;
              el.dispatchEvent(new Event('input', { bubbles: true }));
              el.dispatchEvent(new Event('keyup', { bubbles: true }));
              el.dispatchEvent(new Event('change', { bubbles: true }));
              if (window.jQuery) {
                window.jQuery(el).val(text).trigger('input').trigger('keyup').trigger('change');
              }
            },
            { id: obsId, text: observationText }
          );
        } else {
          await obs.evaluate((el) => {
            el.readOnly = false;
            el.removeAttribute('readonly');
          });
          await obs.fill(observationText);
        }
      }

      await this.page.waitForTimeout(400);
      await pane.evaluate((el) => {
        el.querySelectorAll('.ratings-wrap').forEach((wrap) => {
          wrap.classList.remove('is-locked');
          wrap.style.pointerEvents = 'auto';
          wrap.style.opacity = '1';
        });
        const present = el.querySelector('input[name^="student_present_"][value="yes"]');
        if (present) {
          present.checked = true;
          present.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });

      const stars = pane.locator('.star-group span.star[data-val="4"]');
      const starCount = await stars.count();
      for (let s = 0; s < starCount; s += 1) {
        await stars.nth(s).click({ force: true });
        await this.page.waitForTimeout(80);
      }
      console.log(`Demo feedback student tab ${i + 1}/${tabs} → obs + ${starCount} stars`);
      await this.page.waitForTimeout(300);
    }

    await this.page.evaluate(() => {
      if (typeof window.updateProgress === 'function') window.updateProgress();
    });
    await this.page.waitForTimeout(300);

    const progress = await modal.evaluate(() => {
      const t = document.querySelector('#demoFeedback')?.textContent || '';
      const m = t.match(/(\d+)\s*\/\s*(\d+)\s*ratings/i);
      return m ? { filled: Number(m[1]), total: Number(m[2]), label: m[0] } : null;
    });
    console.log(`Demo ratings progress → ${progress ? progress.label : 'n/a'}`);
    if (progress && progress.filled < progress.total) {
      const retryStars = modal.locator('.star-group span.star[data-val="4"]');
      for (let pass = 0; pass < 2 && progress.filled < progress.total; pass += 1) {
        for (let i = 0; i < await retryStars.count(); i += 1) {
          await retryStars.nth(i).evaluate((el) => el.click());
        }
        await this.page.waitForTimeout(500);
        const retry = await modal.evaluate(() => {
          const text = document.querySelector('#demoFeedback')?.textContent || '';
          const match = text.match(/(\d+)\s*\/\s*(\d+)\s*ratings/i);
          return match ? { filled: Number(match[1]), total: Number(match[2]), label: match[0] } : null;
        });
        if (!retry) break;
        progress.filled = retry.filled;
        progress.total = retry.total;
        progress.label = retry.label;
      }
    }
    return progress;
  }

  /**
   * Mark matching upcoming demo as Complete via Share Your Feedback.
   */
  async completeDemo({ packageId, packageLabel, parentPhone, demoId } = {}) {
    await this.openMyDemos();

    // The live portal may show a pending-session SweetAlert over the cards.
    // Dismiss it before selecting the explicitly assigned demo.
    const pendingAlert = this.page.locator('.sweet-alert:visible');
    if (await pendingAlert.count()) {
      const ok = pendingAlert.getByRole('button', { name: /^OK$/i });
      if (await ok.count()) await ok.click({ force: true });
      await this.page.waitForTimeout(300);
    }

    let btn = this.page.locator('a.btnCompleteDemo');
    if (demoId) {
      const byDemo = this.page.locator(`a.btnCompleteDemo[data-demoid="${demoId}"]`);
      if (await byDemo.count()) btn = byDemo;
    }
    if (packageId) {
      const byPkg = this.page.locator(`a.btnCompleteDemo[data-package_id="${packageId}"]`);
      if (!demoId && await byPkg.count()) btn = byPkg;
    }
    if (packageLabel) {
      const card = this.page.locator('.cm-session-card').filter({
        hasText: new RegExp(
          String(packageLabel).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
          'i'
        ),
      });
      const inCard = card.locator('a.btnCompleteDemo');
      if (!demoId && await inCard.count()) btn = inCard;
    }

    await expect(
      btn.first(),
      'Share Your Feedback not found — demo assign / teacher mismatch?'
    ).toBeVisible({ timeout: 25000 });

    const slotId = await btn.first().getAttribute('data-demoid');
    const pkg = (await btn.first().getAttribute('data-package_id')) || packageId || '';

    this.page.once('dialog', async (d) => {
      await d.accept().catch(() => {});
    });

    await btn.first().click();
    const modal = this.page.locator('#demoFeedback');
    await expect(modal).toBeVisible({ timeout: 20000 });

    await this.page
      .waitForResponse(
        (r) => r.url().includes('/teacher/demoStudents/') && r.ok(),
        { timeout: 20000 }
      )
      .catch(() => {});
    await this.page.waitForTimeout(1000);

    await modal.locator('input[name="demo_status"][value="complete"]').check({ force: true });

    const text =
      'Child showed good engagement and curiosity during the demo session. ' +
      'Speaking focus and confidence will improve with regular practice at home.';
    await expect(modal.locator('textarea.observation-input').first()).toBeVisible({
      timeout: 20000,
    });

    const progress = await this.fillAllStudentFeedback(modal, text);
    if (progress && progress.total > 0 && progress.filled < progress.total) {
      throw new Error(
        `Demo ratings incomplete: ${progress.filled}/${progress.total}. Cannot mark complete.`
      );
    }

    const respPromise = this.page.waitForResponse(
      (r) =>
        r.url().includes('/teacher/teacherFeedbackStore') &&
        r.request().method() === 'POST',
      { timeout: 60000 }
    );
    const submit = modal.locator('#submitBtn');
    await expect(submit).toBeVisible({ timeout: 10000 });
    await submit.click();
    const resp = await respPromise;
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok() || body.success === false) {
      throw new Error(
        `Demo complete failed: HTTP ${resp.status()} ${JSON.stringify(body).slice(0, 250)}`
      );
    }

    console.log(
      `Demo COMPLETE ✓ slot=${slotId} package=${pkg} teacherPhone=${this.phone}` +
        (parentPhone ? ` parent=${parentPhone}` : '')
    );
    await this.page.waitForTimeout(800);

    return {
      slotId,
      packageId: pkg || null,
      success: true,
      message: body.message || 'Feedback saved successfully.',
      data: body.data || null,
    };
  }
}

module.exports = { TeacherDemoPage };
