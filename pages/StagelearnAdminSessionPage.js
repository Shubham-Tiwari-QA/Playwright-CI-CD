const fs = require('fs');
const { expect } = require('@playwright/test');

/**
 * Stagelearn admin: pick any batch → edit a session → set today's running datetime.
 */
class StagelearnAdminSessionPage {
  constructor(page, config) {
    this.page = page;
    this.config = config;
    this.resolvedBatchId = config.batchId || '';
    this.resolvedSessionId = config.sessionId || '';
    this.resolvedBatchName = config.batchName || '';
    this.resolvedTeacherPhone = '';
  }

  batchesUrl() {
    return (
      this.config.batchesUrl ||
      'https://stagelearn.classmonitor.com/learn/admin/live_class/batches'
    );
  }

  async login() {
    await this.page.goto(this.config.loginUrl, { waitUntil: 'domcontentloaded' });
    await this.page.getByRole('textbox', { name: 'E-Mail Address' }).fill(this.config.email);
    await this.page.getByRole('textbox', { name: 'Password' }).fill(this.config.password);
    if (this.config.rememberMe) {
      await this.page.getByRole('checkbox', { name: 'Remember Me' }).check().catch(() => {});
    }
    await this.page.getByRole('button', { name: 'Login' }).click();
    await this.page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await expect(
      this.page
        .getByRole('link', { name: /Extras/i })
        .or(this.page.getByRole('heading', { name: /User Dashboard/i }))
        .first(),
      'Admin login failed — dashboard not visible'
    ).toBeVisible({ timeout: 45000 });
  }

  async openBatches() {
    const liveClass = this.page.getByRole('link', { name: /Live Class/i }).first();
    if (await liveClass.isVisible().catch(() => false)) {
      await liveClass.click();
      const batchesNav = this.page.getByRole('link', { name: /Batches/i }).first();
      if (await batchesNav.isVisible().catch(() => false)) {
        await batchesNav.click();
        await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
        await this.page.waitForTimeout(1500);
        return;
      }
    }

    await this.page.goto(this.batchesUrl(), { waitUntil: 'domcontentloaded' });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await this.page.waitForTimeout(1500);
    await expect(this.page, 'Live Class batches page did not load').toHaveURL(
      /live_class\/batches/i,
      { timeout: 30000 }
    );
  }

  async openBatch() {
    if (this.config.batchName) {
      const byName = this.page.getByRole('link', { name: this.config.batchName }).first();
      if (await byName.isVisible().catch(() => false)) {
        this.resolvedBatchName = this.config.batchName;
        await byName.click();
        await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
        await this.page.waitForTimeout(1000);
        console.log(`Opened configured batch: ${this.config.batchName}`);
        return;
      }
    }

    if (this.config.batchId) {
      // A configured ID is authoritative. Live batch lists can be paginated or
      // filtered, while the direct batch URL is stable on both Stage and Live.
      const directBatchUrl = `${new URL(this.batchesUrl()).origin}/learn/admin/live_class/batch/${this.config.batchId}`;
      await this.page.goto(directBatchUrl, { waitUntil: 'domcontentloaded' });
      await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
      if (new RegExp(`/live_class/batch/${this.config.batchId}(?:[/?#]|$)`).test(this.page.url())) {
        this.resolvedBatchId = String(this.config.batchId);
        console.log(`Opened configured batch directly: ${this.config.batchId}`);
        return;
      }

      const byId = this.page
        .locator(`a[href*="/live_class/"][href*="${this.config.batchId}"]`)
        .first();
      await expect(byId, `Batch id ${this.config.batchId} not found`).toBeVisible({
        timeout: 20000,
      });
      await byId.click();
      await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
      console.log(`Opened configured batch id: ${this.config.batchId}`);
      return;
    }

    if (!this.config.autoPickBatch) {
      throw new Error(
        'No batch selected. Set SESSION_FLOW_BATCH_NAME / BATCH_ID or SESSION_FLOW_AUTO_BATCH=1.'
      );
    }

    await this.openFirstAvailableBatch();
  }

  async openFirstAvailableBatch() {
    // Prefer a real batch name link inside the list/table, skip action links.
    const skip = /^(manage|edit|view|delete|sessions?|teachers?|students?)$/i;
    const forceTest = !!this.config.forceTestTeacher;
    const testPhone = String(this.config.teacherPhone || '').replace(/\D/g, '').slice(-10);
    const testPattern = new RegExp(
      this.config.testTeacherNamePattern || 'test',
      'i'
    );

    // On Live: prefer rows that mention Test Teacher / configured test phone.
    if (forceTest) {
      const rows = this.page.locator('table tbody tr, .table tbody tr, tbody tr');
      const rowCount = await rows.count();
      for (let r = 0; r < rowCount; r += 1) {
        const row = rows.nth(r);
        const rowText = ((await row.innerText().catch(() => '')) || '')
          .replace(/\s+/g, ' ')
          .trim();
        if (!rowText) continue;
        const hasTestName = /test\s*teacher/i.test(rowText) || testPattern.test(rowText);
        const hasTestPhone = testPhone && rowText.includes(testPhone);
        if (!hasTestName && !hasTestPhone) continue;

        const link = row
          .locator(
            'a[href*="live_class"], a[href*="batch"], a[href*="/batches/"]'
          )
          .filter({ hasNotText: skip })
          .first();
        if (!(await link.isVisible().catch(() => false))) continue;
        const text = ((await link.innerText().catch(() => '')) || '')
          .replace(/\s+/g, ' ')
          .trim();
        const href = (await link.getAttribute('href').catch(() => '')) || '';
        if (!text || skip.test(text)) continue;

        this.resolvedBatchName = text;
        const idMatch = href.match(/\/(?:batch|batches)\/(\d+)/i);
        if (idMatch) this.resolvedBatchId = idMatch[1];
        console.log(
          `Auto-picked TEST-TEACHER batch: ${text}${
            this.resolvedBatchId ? ` (#${this.resolvedBatchId})` : ''
          }`
        );
        await link.click();
        await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
        await this.page.waitForTimeout(1000);
        return;
      }
      console.log(
        'No Test Teacher batch row found — falling back to first available batch (teacher login still forced to test teacher).'
      );
    }

    const candidates = this.page.locator(
      'table tbody tr a[href*="live_class"], table tbody tr a[href*="batch"], .table tbody tr a, tbody tr td a'
    );
    const count = await candidates.count();

    for (let i = 0; i < count; i += 1) {
      const link = candidates.nth(i);
      if (!(await link.isVisible().catch(() => false))) continue;

      const text = ((await link.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
      const href = (await link.getAttribute('href').catch(() => '')) || '';
      if (!text || skip.test(text)) continue;
      if (/manage|edit|delete/i.test(href) && !/batch/i.test(href)) continue;

      this.resolvedBatchName = text;
      const idMatch = href.match(/\/(?:batch|batches)\/(\d+)/i);
      if (idMatch) this.resolvedBatchId = idMatch[1];

      console.log(`Auto-picked batch: ${text}${this.resolvedBatchId ? ` (#${this.resolvedBatchId})` : ''}`);
      await link.click();
      await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
      await this.page.waitForTimeout(1000);
      return;
    }

    // Fallback: first Manage on the list page
    const manage = this.page.getByRole('link', { name: /Manage/i }).first();
    if (await manage.isVisible().catch(() => false)) {
      console.log('Auto-picked first Manage link from batches list.');
      await manage.click();
      await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
      await this.page.waitForTimeout(1000);
      const urlBatch = this.page.url().match(/\/(?:batch|batches)\/(\d+)/i);
      if (urlBatch) this.resolvedBatchId = urlBatch[1];
      return;
    }

    throw new Error('No available batch found on Live Class batches page.');
  }

  async openManage() {
    // Already on manage when auto-pick used Manage from list
    if (/\/manage|\/sessions/i.test(this.page.url()) && !/\/batches\/?$/i.test(this.page.url())) {
      const urlBatch = this.page.url().match(/\/(?:batch|batches)\/(\d+)/i);
      if (urlBatch) this.resolvedBatchId = urlBatch[1];
      await this.captureTeacherPhoneFromPage();
      return;
    }

    const manage = this.page.getByRole('link', { name: /Manage/i }).first();
    await expect(manage, 'Manage link missing on batch').toBeVisible({ timeout: 20000 });

    const href = (await manage.getAttribute('href')) || '';
    const batchMatch = href.match(/\/(?:batch|batches)\/(\d+)/i);
    if (batchMatch) {
      this.resolvedBatchId = batchMatch[1];
    }

    await manage.click();
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await this.page.waitForTimeout(1000);

    const urlBatch = this.page.url().match(/\/(?:batch|batches)\/(\d+)/i);
    if (urlBatch) {
      this.resolvedBatchId = urlBatch[1];
    }

    await this.captureTeacherPhoneFromPage();
  }

  async captureTeacherPhoneFromPage() {
    const body = ((await this.page.locator('body').innerText().catch(() => '')) || '').replace(
      /\s+/g,
      ' '
    );
    const match =
      body.match(/(?:\+91[-\s]?)?([6-9]\d{9})/) ||
      body.match(/teacher[^0-9]{0,40}([6-9]\d{9})/i);
    if (match) {
      this.resolvedTeacherPhone = match[1];
      console.log(`Batch page shows teacher phone: ${this.resolvedTeacherPhone}`);
    }
  }

  async activateSessionsTab() {
    const candidates = [
      this.page.getByRole('tab', { name: /Sessions/i }).first(),
      this.page.locator('a[data-toggle="tab"][href*="session" i]').first(),
      this.page.locator('a[href="#sessions"], a[href*="sessions"]').first(),
      this.page.getByRole('link', { name: /^Sessions$/i }).first(),
      this.page.locator('li a').filter({ hasText: /^Sessions$/i }).first(),
    ];

    for (const tab of candidates) {
      if (await tab.isVisible().catch(() => false)) {
        await tab.click().catch(() => {});
        await this.page.waitForTimeout(800);
        return true;
      }
    }
    return false;
  }

  async openSessionEdit() {
    await this.activateSessionsTab();

    // Only session edit URLs — never batch/{id}/edit.
    const sessionEditLinks = this.page.locator(
      'a[href*="/live_class/session/"][href*="/edit"], a[href*="/session/"][href*="/edit"]'
    );

    let editLink = sessionEditLinks.first();
    if (this.config.sessionId) {
      const bySession = this.page
        .locator(`a[href*="/session/${this.config.sessionId}/edit"]`)
        .first();
      if (await bySession.count()) {
        editLink = bySession;
      }
    }

    await expect(
      editLink,
      'Session Edit link not found (expected /live_class/session/{id}/edit)'
    ).toBeAttached({ timeout: 20000 });

    const href = (await editLink.getAttribute('href')) || '';
    if (!/session\/\d+\/edit/i.test(href)) {
      throw new Error(`Unexpected session edit href: ${href}`);
    }

    const sessionMatch = href.match(/session\/(\d+)/i);
    if (sessionMatch) {
      this.resolvedSessionId = sessionMatch[1];
    }

    // Tab content can stay CSS-hidden; open the edit URL directly.
    const absolute = href.startsWith('http')
      ? href
      : new URL(href, this.page.url()).toString();
    await this.page.goto(absolute, { waitUntil: 'domcontentloaded' });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await expect(this.page).toHaveURL(/\/session\/\d+\/edit/i, { timeout: 30000 });

    const urlMatch = this.page.url().match(/session\/(\d+)/i);
    if (urlMatch) {
      this.resolvedSessionId = urlMatch[1];
    }

    console.log(`Editing session ${this.resolvedSessionId}`);
  }

  async maybeSelectTopic() {
    const topic = (this.config.sessionTopic || '').trim();
    if (!topic) return;

    const topicEl = this.page.getByText(topic, { exact: false }).first();
    if (await topicEl.isVisible().catch(() => false)) {
      await topicEl.click().catch(() => {});
    }
  }

  async setSessionDateTime() {
    const dateTime = this.page.getByRole('textbox', { name: /Session Date Time/i }).first();
    await expect(dateTime, 'Session Date Time field missing').toBeVisible({ timeout: 20000 });
    const target = new Date(this.config.sessionDateTime || Date.now() - 30 * 60 * 1000);
    const value = [
      target.getFullYear(),
      String(target.getMonth() + 1).padStart(2, '0'),
      String(target.getDate()).padStart(2, '0'),
    ].join('-') + ` ${String(target.getHours()).padStart(2, '0')}:${String(target.getMinutes()).padStart(2, '0')}`;
    await dateTime.fill(value);
    await dateTime.evaluate((field) => {
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    });
    if ((await dateTime.inputValue()) !== value) {
      throw new Error(`Could not set session date/time to ${value}.`);
    }
    console.log(`Session datetime set directly to current time minus 30 minutes: ${value}.`);
  }

  async maybeUploadMasterImage() {
    if (this.config.skipMasterImage) {
      console.log('Skipping master image upload (SESSION_FLOW_SKIP_MASTER_IMAGE=1).');
      return false;
    }

    const imagePath = this.config.masterImage;
    if (!imagePath) {
      console.log('No SESSION_FLOW_MASTER_IMAGE set — leaving existing image.');
      return false;
    }
    if (!fs.existsSync(imagePath)) {
      console.log(`Master image not found at ${imagePath} — skipping upload.`);
      return false;
    }

    const browse = this.page.getByRole('button', { name: /Browse Master Image/i }).first();
    await expect(browse, 'Browse Master Image control missing').toBeVisible({ timeout: 15000 });
    await browse.setInputFiles(imagePath);
    await this.page.waitForTimeout(1000);
    console.log(`Uploaded master image: ${imagePath}`);
    return true;
  }

  async updateSession() {
    const dateField = this.page.locator('#txtSessionDateTime');
    const expected = await dateField.inputValue();
    const id = this.resolvedSessionId || this.config.sessionId || '';
    const updatePath = id
      ? new RegExp(`/live_class/session/${id}$`)
      : /\/live_class\/session\/\d+$/;

    // The page's visual Update Session button is intercepted by legacy
    // JavaScript in headed Chrome, so Playwright reports a click but no POST is
    // sent. Submit the same valid form natively and require its POST response.
    const responsePromise = this.page.waitForResponse(
      (response) => response.request().method() === 'POST' && updatePath.test(response.url()),
      { timeout: 30000 }
    );
    await dateField.evaluate((field) => {
      HTMLFormElement.prototype.submit.call(field.closest('form'));
    });
    const response = await responsePromise;
    if (!response.ok() && response.status() !== 302) {
      throw new Error(`Session update failed with HTTP ${response.status()}.`);
    }
    await this.page.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => {});
    await this.page.waitForTimeout(1000);
    const saved = await this.page.locator('#txtSessionDateTime').inputValue();
    if (saved !== expected) {
      throw new Error(`Session update did not persist. Expected ${expected}, got ${saved}.`);
    }
    console.log(`Session update confirmed by Stagelearn: ${saved}.`);
  }

  sessionEditUrl(sessionId) {
    const id = sessionId || this.resolvedSessionId || this.config.sessionId;
    const base = String(this.config.adminBase || '').replace(/\/$/, '');
    if (!id) throw new Error('sessionEditUrl requires a session id');
    if (base) return `${base}/learn/admin/live_class/session/${id}/edit`;
    return `https://stagelearn.classmonitor.com/learn/admin/live_class/session/${id}/edit`;
  }

  /**
   * When teacher portal has no Create Meeting, admin enables the meeting path:
   * keep session Published + running datetime, and set Live Class Link if empty
   * so teacher can Create Meeting / Join Class after refresh.
   */
  async ensureTeacherMeetingEnabled(sessionId, meetLink) {
    const id = sessionId || this.resolvedSessionId || this.config.sessionId;
    if (!id) throw new Error('ensureTeacherMeetingEnabled requires sessionId');

    this.resolvedSessionId = id;
    await this.page.goto(this.sessionEditUrl(id), { waitUntil: 'domcontentloaded' });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await expect(this.page).toHaveURL(/\/session\/\d+\/edit/i, { timeout: 30000 });

    const published = this.page.getByRole('radio', { name: /Published/i }).first();
    if (await published.isVisible().catch(() => false)) {
      await published.check({ force: true }).catch(() => {});
    }

    // Re-assert today's running slot so Create Meeting unlocks on teacher.
    await this.setSessionDateTime().catch((err) => {
      console.log(
        `Admin meeting enable: datetime re-set skipped (${String(
          err && err.message ? err.message : err
        ).slice(0, 120)})`
      );
    });

    const liveLink = this.page
      .getByRole('textbox', { name: /Live Class Video Link|Live Class Link/i })
      .first()
      .or(this.page.locator('input[name*="live" i][name*="link" i], input[placeholder*="Live Class" i]').first());

    let filledLink = false;
    if (await liveLink.isVisible().catch(() => false)) {
      const current = ((await liveLink.inputValue().catch(() => '')) || '').trim();
      if (!current) {
        const link =
          meetLink ||
          this.config.meetLink ||
          `https://meet.google.com/lookup/cm-session-${id}`;
        await liveLink.fill(link);
        filledLink = true;
        console.log(`Admin set Live Class Link for session ${id}: ${link}`);
      } else {
        console.log(`Admin Live Class Link already set for session ${id}.`);
      }
    } else {
      console.log('Admin Live Class Link field not found on session edit.');
    }

    await this.updateSession();
    console.log(
      `Admin ensured meeting path for session ${id}${
        filledLink ? ' (Live Class Link filled)' : ''
      }.`
    );
    return { sessionId: id, filledLink };
  }

  async editSessionFlow() {
    await this.openBatches();
    await this.openBatch();
    await this.openManage();
    await this.openSessionEdit();
    await this.maybeSelectTopic();
    await this.setSessionDateTime();
    await this.maybeUploadMasterImage();
    await this.updateSession();

    return {
      batchId: this.resolvedBatchId || this.config.batchId || '',
      sessionId: this.resolvedSessionId || this.config.sessionId || '',
      batchName: this.resolvedBatchName || this.config.batchName || '',
      teacherPhone: this.resolvedTeacherPhone || '',
    };
  }
}

module.exports = {
  StagelearnAdminSessionPage,
};
