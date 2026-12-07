const { expect } = require('@playwright/test');
const { AssignTeacherPage } = require('./AssignTeacherPage');

/**
 * Open any batch by id → read current teacher/package → pick another free teacher → realign.
 * Primary editable knob: REALIGN_BATCH_ID.
 */
class RealignTeacherPage extends AssignTeacherPage {
  batchDetailUrl(batchId = this.config.batchId) {
    return `https://stagelearn.classmonitor.com/learn/admin/live_class/batch/${batchId}`;
  }

  async openBatchDetail() {
    await this.page.goto(this.batchDetailUrl(), { waitUntil: 'domcontentloaded' });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await expect(this.page.getByText(/Published Batch|Package Name/i).first()).toBeVisible({
      timeout: 20000,
    });
  }

  /**
   * Reads package + current teacher from batch detail / batches search.
   */
  async readBatchContext() {
    await this.openBatchDetail();

    const fromDetail = await this.page.evaluate(() => {
      const body = document.body.innerText || '';
      const packageText =
        (body.match(/Package Name\s*:\s*([^\n\r]+)/i) || [])[1]?.trim() ||
        (body.match(/Dashboard\s+([^\n\r]+?)\s+-\s+1-1/i) || [])[1]?.trim() ||
        '';

      let teacherId = null;
      let teacherName = '';
      const reAssign = document.querySelector('a[onclick*="reAssignSessionTeacher"]');
      const assignSess = document.querySelector('a[onclick*="assignSessionTeacher"]');
      const onclick = reAssign?.getAttribute('onclick') || assignSess?.getAttribute('onclick') || '';
      const m = onclick.match(/(?:reAssignSessionTeacher|assignSessionTeacher)\(\s*(\d+)/);
      if (m) teacherId = m[1];
      if (reAssign || assignSess) {
        teacherName = ((reAssign || assignSess).textContent || '').replace(/\s+/g, ' ').trim();
      }

      // First session time hint e.g. "03:30 PM" / "3:30 PM"
      const timeMatch = body.match(/\b(\d{1,2}:\d{2}\s*[AP]M)\b/i);

      return { packageText, teacherId, teacherName, timeLabel: timeMatch?.[1] || '' };
    });

    // Confirm teacher via batches list assignTeacher(teacherId, batchId)
    await this.page.goto(`${this.config.batchesUrl}?search=${this.config.batchId}`, {
      waitUntil: 'domcontentloaded',
    });
    await this.page.waitForTimeout(1200);
    const fromList = await this.page.evaluate((batchId) => {
      const row = [...document.querySelectorAll('table tbody tr')].find((tr) =>
        new RegExp(`\\b${batchId}\\b`).test(tr.innerText) ||
        !!tr.querySelector(`a[href*="/live_class/batch/${batchId}"]`)
      );
      if (!row) return null;
      const a = row.querySelector('a[onclick*="assignTeacher"]');
      const onclick = a?.getAttribute('onclick') || '';
      const m = onclick.match(/assignTeacher\(\s*(\d+)\s*,\s*(\d+)\s*\)/);
      return {
        teacherId: m?.[1] || null,
        teacherName: (a?.textContent || '').replace(/\s+/g, ' ').trim(),
        rowText: row.innerText.replace(/\s+/g, ' ').trim(),
        packageFromRow: (row.innerText.match(/Public Speaking[^|]*/i) ||
          row.innerText.match(/[A-Za-z].*?Sessions?/i) ||
          [])[0] || '',
      };
    }, String(this.config.batchId));

    const packageText =
      this.config.packageText ||
      fromDetail.packageText ||
      fromList?.packageFromRow ||
      '';
    const currentTeacherId =
      this.config.excludeTeacherId || fromList?.teacherId || fromDetail.teacherId || null;
    const currentTeacherName = fromList?.teacherName || fromDetail.teacherName || '';

    if (packageText) this.config.packageText = packageText.trim();
    if (fromDetail.timeLabel) {
      this.config.preferTimeLabel = this.toAmPmLabel(fromDetail.timeLabel) || fromDetail.timeLabel;
      const m = String(this.config.preferTimeLabel).match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
      if (m) {
        let h = Number(m[1]);
        const min = m[2];
        const pm = /pm/i.test(m[3]);
        if (pm && h < 12) h += 12;
        if (!pm && h === 12) h = 0;
        this.config.preferTime = `${String(h).padStart(2, '0')}:${min}`;
      }
    }

    if (!this.config.packageText) {
      throw new Error(`Could not read package for batch ${this.config.batchId}`);
    }
    if (!currentTeacherId) {
      throw new Error(
        `Batch ${this.config.batchId} has no current teacher to realign from (Assign Teacher pending?)`
      );
    }

    return {
      batchId: String(this.config.batchId),
      packageText: this.config.packageText,
      currentTeacherId: String(currentTeacherId),
      currentTeacherName,
      rowText: fromList?.rowText || '',
    };
  }

  /**
   * Find a free teacher different from currentTeacherId.
   */
  async findReplacementTeacher(currentTeacherId) {
    const exclude = String(currentTeacherId);
    let teacher = await this.findAvailableTeacher();
    if (teacher && String(teacher.teacherId) === exclude) {
      teacher = null;
    }

    if (!teacher) {
      teacher = await this.findAvailableTeacherExcluding(exclude);
    }

    if (!teacher) {
      const candidates = [
        this.config.fallbackTeacherId,
        '139', // Taylor
        '141', // Group Teacher 11
        '142', // GM Test
        '157', // Avible Teacher
      ].filter((id) => id && String(id) !== exclude);

      const nameMap = {
        139: 'Taylor',
        141: 'Group Teacher 11',
        142: 'GM Test',
        157: 'Avible Teacher',
      };
      for (const id of candidates) {
        this.config.fallbackTeacherId = String(id);
        this.config.fallbackTeacherName = nameMap[String(id)] || `Teacher ${id}`;
        teacher = await this.ensureFallbackTeacherSlot();
        if (teacher && String(teacher.teacherId) !== exclude) break;
        teacher = null;
      }
    }

    if (!teacher || String(teacher.teacherId) === exclude) {
      throw new Error(
        `No alternate teacher found for package "${this.config.packageText}" (current ${exclude})`
      );
    }
    return teacher;
  }

  async findAvailableTeacherExcluding(excludeTeacherId) {
    const packageId = await this.resolvePackageId();
    await this.page.goto(this.config.availableTeachersUrl, { waitUntil: 'domcontentloaded' });
    await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await this.page.locator('#selPackageList').selectOption(String(packageId));
    await this.page.locator('#startDate').fill(this.config.startDate).catch(() => {});

    const tries = [
      { dayIndex: this.config.preferDayIndex, time: this.config.preferTime },
      { dayIndex: 0, time: '15:30' },
      { dayIndex: 0, time: '14:30' },
      { dayIndex: 0, time: '18:00' },
      { dayIndex: 0, time: '11:00' },
      { dayIndex: 2, time: '15:30' },
      { dayIndex: 4, time: '10:00' },
    ];

    for (const trySlot of tries) {
      const slots = this.page.locator('select.slot-select');
      const count = await slots.count();
      for (let i = 0; i < count; i += 1) await slots.nth(i).selectOption('');
      const sel = slots.nth(trySlot.dayIndex);
      const value = await sel.locator('option').evaluateAll((os, want) => {
        const hit = os.find(
          (o) =>
            o.value === want ||
            (o.value || '').replace(/^0/, '') === String(want).replace(/^0/, '') ||
            (o.textContent || '').includes(want)
        );
        return hit?.value || '';
      }, trySlot.time);
      if (!value) continue;
      await sel.selectOption(value);
      await sel.dispatchEvent('change');
      await this.page.waitForTimeout(1600);

      const rows = this.page
        .locator('table tbody tr')
        .filter({ hasText: /ACTIVE/i })
        .filter({ hasText: /@/ });
      const n = await rows.count();
      for (let i = 0; i < n; i += 1) {
        const row = rows.nth(i);
        const rowText = (await row.innerText()).replace(/\s+/g, ' ').trim();
        let teacherId =
          (
            await row
              .locator('a[href*="/expert/teacher/details/"], a[href*="/teacher/"]')
              .first()
              .getAttribute('href')
              .catch(() => null)
          )?.match(/(\d+)(?:\/|$)/)?.[1] || null;
        if (!teacherId) teacherId = await this.resolveTeacherIdFromDirectory(rowText);
        if (!teacherId || String(teacherId) === String(excludeTeacherId)) continue;
        const optionText = await sel.locator('option:checked').innerText().catch(() => '');
        return {
          teacherId,
          teacherName:
            rowText.replace(/^\d+\s+/, '').split(/\s(?=[\w.+-]+@)/)[0]?.trim() || 'Teacher',
          dayIndex: trySlot.dayIndex,
          timeValue: value,
          timeLabel: this.toAmPmLabel(optionText.trim()) || this.toAmPmLabel(value),
          rowText,
        };
      }
    }
    return null;
  }

  async realignTeacher(batchId, oldTeacherId, newTeacherId) {
    return this.assignTeacherToBatch(batchId, newTeacherId, oldTeacherId);
  }

  /**
   * Try teachers in order until teacherUpdate succeeds (skips slot conflicts).
   */
  async realignWithFallbackTeachers(batchId, oldTeacherId, preferredTeacher) {
    const tried = new Set();
    const queue = [];
    if (preferredTeacher?.teacherId) queue.push(preferredTeacher);

    const nameMap = {
      139: 'Taylor',
      141: 'Group Teacher 11',
      142: 'GM Test',
      157: 'Avible Teacher',
      161: 'ONE TEACh',
    };
    for (const id of ['141', '142', '139', '161', '157']) {
      if (String(id) === String(oldTeacherId)) continue;
      if (preferredTeacher && String(preferredTeacher.teacherId) === String(id)) continue;
      queue.push({
        teacherId: String(id),
        teacherName: nameMap[id] || `Teacher ${id}`,
      });
    }

    let lastError = null;
    for (const candidate of queue) {
      const id = String(candidate.teacherId);
      if (tried.has(id) || id === String(oldTeacherId)) continue;
      tried.add(id);
      try {
        await this.page.goto(this.batchDetailUrl(batchId), { waitUntil: 'domcontentloaded' });
        await this.page.waitForTimeout(800);
        await this.assignTeacherToBatch(batchId, id, oldTeacherId);
        return candidate;
      } catch (err) {
        lastError = err;
        const msg = String(err && err.message ? err.message : err);
        if (/Sessions List Conflict|Conflict with New Teacher/i.test(msg)) {
          console.log(`Conflict with teacher ${id}, trying next…`);
          continue;
        }
        throw err;
      }
    }
    throw lastError || new Error(`Could not realign batch ${batchId} to any alternate teacher`);
  }

  async assertRealigned(batchId, newTeacherNameHint, oldTeacherNameHint) {
    await this.page.goto(`${this.config.batchesUrl}?search=${batchId}`, {
      waitUntil: 'domcontentloaded',
    });
    await this.page.waitForTimeout(1200);
    const row = this.page
      .locator('table tbody tr')
      .filter({ has: this.page.locator(`a[href*="/live_class/batch/${batchId}"]`) })
      .or(
        this.page
          .locator('table tbody tr')
          .filter({ hasText: new RegExp(`\\b${batchId}\\b`) })
      )
      .first();
    await expect(row).toBeVisible({ timeout: 20000 });
    const text = (await row.innerText()).replace(/\s+/g, ' ').trim();
    if (newTeacherNameHint) {
      await expect(row).toContainText(new RegExp(newTeacherNameHint, 'i'));
    }
    if (oldTeacherNameHint) {
      expect(text).not.toMatch(new RegExp(`assignTeacher\\(\\s*${oldTeacherNameHint}`, 'i'));
    }
    return text;
  }
}

module.exports = { RealignTeacherPage };
