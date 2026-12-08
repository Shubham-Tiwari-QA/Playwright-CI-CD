const fs = require('fs');
const path = require('path');
const { expect } = require('@playwright/test');

/**
 * Public Batch Enrollment forms:
 *   /user-preference/one
 *   /user-preference/group
 *
 * Permanent fixes baked in:
 *  - Select2 package/executive via jQuery trigger (native selectOption alone is flaky)
 *  - Course tracks: wait for page AJAX → CSRF-aware page.request fallback → inject known track
 *  - Payment screenshot via Playwright setInputFiles
 *  - Group: no-batch path uses #otherSchedule + #preference_remark
 */
class UserPreferencePage {
  constructor(page, config) {
    this.page = page;
    this.config = config;
    this.baseUrl = String(config.baseUrl || 'https://stagelearn.classmonitor.com').replace(
      /\/$/,
      ''
    );
  }

  urlFor(type) {
    const t = String(type || 'one').toLowerCase() === 'group' ? 'group' : 'one';
    return `${this.baseUrl}/user-preference/${t}`;
  }

  async goto(type) {
    await this.page.goto(this.urlFor(type), { waitUntil: 'domcontentloaded' });
    await expect(this.page.locator('#phoneNumber')).toBeVisible({ timeout: 30000 });
    await expect(this.page.getByRole('button', { name: /Submit Enrollment/i })).toBeVisible();
  }

  async fillContactAndParticipant() {
    const c = this.config;
    await this.page.fill('#phoneNumber', c.phone10);
    await this.page.fill('#parent_name', c.parentName);
    await this.page.fill('#email', c.email);
    await this.page.fill('#child_name', c.childName);
    await this.page.fill('#child_age', String(c.childAge));
  }

  async selectExecutive(label) {
    const wanted = String(label || this.config.executiveLabel || '').trim();
    await this.page.evaluate((name) => {
      const $ = window.jQuery;
      const select = document.querySelector('#helping_person');
      if (!select || !$) throw new Error('#helping_person missing');
      const opt = [...select.options].find((o) =>
        o.textContent.trim().toLowerCase().includes(name.toLowerCase())
      );
      if (!opt) throw new Error(`Executive not found: ${name}`);
      $('#helping_person').val(opt.value).trigger('change');
    }, wanted);
  }

  async selectPackage(packageId) {
    const id = String(packageId);
    await this.page.evaluate((pkgId) => {
      const $ = window.jQuery;
      const select = document.querySelector('#selPackage');
      if (!select || !$) throw new Error('#selPackage missing');
      const exists = [...select.options].some((o) => o.value === String(pkgId));
      if (!exists) throw new Error(`Package id not in dropdown: ${pkgId}`);
      $('#selPackage').val(String(pkgId)).trigger('change');
    }, id);
  }

  async setKit(option) {
    const value = option || this.config.kitOption || 'withoutkit';
    await this.page.evaluate((kit) => {
      const $ = window.jQuery;
      const el = document.querySelector('#kit_option');
      if (!el) return;
      // With-kit may be disabled for some packages — force withoutkit when needed
      if (kit === 'withoutkit' || ![...el.options].some((o) => o.value === kit && !o.disabled)) {
        $('#kit_option').val('withoutkit').trigger('change');
      } else {
        $('#kit_option').val(kit).trigger('change');
      }
    }, value);
  }

  /**
   * Load 1-1 tracks for the selected package.
   * 1) Wait for the page's own packageTracks AJAX
   * 2) CSRF-aware page.request retry (permanent fix for stage CSRF mismatch)
   * 3) Inject configured track id/label as last resort
   */
  async ensureTrackSelected(trackId, trackLabel) {
    const tid = String(trackId || this.config.oneTrackId || '');
    const tlabel = String(trackLabel || this.config.oneTrackLabel || 'Session Program');

    const loaded = await this.waitForTrackOptions(8000);
    if (loaded) {
      const current = await this.page.locator('#track').inputValue();
      if (current) return { source: 'ajax-auto', trackId: current };
      if (tid) {
        await this.page.selectOption('#track', tid).catch(async () => {
          await this.injectTrack(tid, tlabel);
        });
        return { source: 'ajax-select', trackId: tid };
      }
      // pick first real option
      const first = await this.page.evaluate(() => {
        const opts = [...document.querySelector('#track').options].filter((o) => o.value);
        if (!opts.length) return '';
        const $ = window.jQuery;
        $('#track').val(opts[0].value).trigger('change');
        return opts[0].value;
      });
      return { source: 'ajax-first', trackId: first };
    }

    const viaRequest = await this.fetchTracksViaRequest();
    if (viaRequest.length) {
      await this.populateTrackSelect(viaRequest);
      const pick = viaRequest.find((t) => String(t.id) === tid) || viaRequest[0];
      await this.page.evaluate((id) => {
        window.jQuery('#track').val(String(id)).trigger('change');
      }, pick.id);
      return { source: 'csrf-request', trackId: String(pick.id), tracks: viaRequest.length };
    }

    if (!tid) {
      throw new Error('No tracks loaded and USER_PREF_ONE_TRACK_ID is empty');
    }
    await this.injectTrack(tid, tlabel);
    return { source: 'injected', trackId: tid };
  }

  async waitForTrackOptions(timeoutMs = 8000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const count = await this.page.evaluate(() => {
        const el = document.querySelector('#track');
        if (!el) return 0;
        return [...el.options].filter((o) => o.value).length;
      });
      if (count > 0) return true;
      await this.page.waitForTimeout(250);
    }
    return false;
  }

  async fetchTracksViaRequest() {
    const packageId = await this.page.locator('#selPackage').inputValue();
    if (!packageId) return [];

    const meta = await this.page.evaluate(() => {
      const token =
        document.querySelector('meta[name="csrf-token"]')?.content ||
        document.querySelector('input[name="_token"]')?.value ||
        '';
      const match = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/);
      const xsrf = match ? decodeURIComponent(match[1]) : '';
      return { token, xsrf };
    });

    try {
      const res = await this.page.request.post(
        `${this.baseUrl}/user_preference/packageTracks`,
        {
          form: {
            packageId,
            _token: meta.token,
          },
          headers: {
            'X-CSRF-TOKEN': meta.token,
            'X-XSRF-TOKEN': meta.xsrf || meta.token,
            'X-Requested-With': 'XMLHttpRequest',
            Accept: 'application/json, text/javascript, */*; q=0.01',
            Referer: this.page.url(),
          },
        }
      );
      if (!res.ok()) {
        console.log(`packageTracks HTTP ${res.status()} — falling back`);
        return [];
      }
      const body = await res.json();
      const rows = Array.isArray(body?.data) ? body.data : [];
      return rows
        .map((t) => ({ id: String(t.id), name: String(t.name || t.track_name || t.id) }))
        .filter((t) => t.id);
    } catch (err) {
      console.log(`packageTracks request failed: ${err.message || err}`);
      return [];
    }
  }

  async populateTrackSelect(tracks) {
    await this.page.evaluate((rows) => {
      const $ = window.jQuery;
      const trackSelect = $('#track');
      trackSelect.empty();
      trackSelect.append('<option value="">Choose a track/program</option>');
      rows.forEach((t) => {
        trackSelect.append(`<option value="${t.id}">${t.name}</option>`);
      });
      if (rows.length === 1) trackSelect.val(rows[0].id).trigger('change');
    }, tracks);
  }

  async injectTrack(trackId, trackLabel) {
    await this.page.evaluate(
      ({ id, name }) => {
        const $ = window.jQuery;
        const trackSelect = $('#track');
        trackSelect.empty();
        trackSelect.append('<option value="">Choose a track/program</option>');
        trackSelect.append(`<option value="${id}">${name}</option>`);
        trackSelect.val(String(id)).trigger('change');
      },
      { id: String(trackId), name: String(trackLabel) }
    );
  }

  async fillPayment() {
    const c = this.config;
    const type = String(c.paymentType || 'full').toLowerCase() === 'partial' ? 'partial' : 'full';
    await this.page.evaluate((paymentType) => {
      const $ = window.jQuery;
      const radio = document.querySelector(`input[name="paymentType"][value="${paymentType}"]`);
      if (radio) {
        radio.checked = true;
        $(radio).trigger('change');
      }
      if (paymentType === 'full' && document.querySelector('#full')) {
        $('#full').prop('checked', true).trigger('change');
      }
    }, type);
    await this.page.fill('#paid_amt', String(c.paidAmount || '1000'));
    await this.page.fill('#remain_amt', String(c.remainAmount || '0'));
  }

  async attachScreenshot() {
    const filePath = this.config.screenshotPath;
    if (!filePath || !fs.existsSync(filePath)) {
      throw new Error(`Payment screenshot missing: ${filePath}`);
    }
    await this.page.setInputFiles('#attachment', path.resolve(filePath));
  }

  async fillOneSchedule() {
    const c = this.config;
    const daysAhead = Number(c.startDaysAhead) || 1;
    const time = c.dayTime || '15:00';
    const days = (c.dayChecks && c.dayChecks.length ? c.dayChecks : ['Mon', 'Wed']).map((d) =>
      d.replace(/^./, (ch) => ch.toUpperCase()).slice(0, 3)
    );

    await this.page.evaluate(
      ({ daysAhead: ahead, timeVal, dayList }) => {
        const $ = window.jQuery;
        const d = new Date();
        d.setDate(d.getDate() + ahead);
        const iso = d.toISOString().slice(0, 10);
        $('#StartDate').val(iso);

        const map = {
          Mon: 'chkMon',
          Tue: 'chkTue',
          Wed: 'chkWed',
          Thu: 'chkThu',
          Fri: 'chkFri',
          Sat: 'chkSat',
          Sun: 'chkSun',
        };
        dayList.forEach((day) => {
          const id = map[day];
          if (!id) return;
          const chk = document.getElementById(id);
          if (!chk) return;
          chk.checked = true;
          const timeId = id.replace('chk', 'time');
          if (typeof toggleTime === 'function') toggleTime(chk, timeId);
          const sel = document.getElementById(timeId);
          if (sel) {
            if (![...sel.options].some((o) => o.value === timeVal) && sel.options.length > 1) {
              sel.value = sel.options[1].value;
            } else {
              sel.value = timeVal;
            }
          }
        });
      },
      { daysAhead, timeVal: time, dayList: days }
    );
  }

  /**
   * Group form: pick first batch radio/card if present, else otherSchedule + remark.
   */
  async fillGroupSchedule() {
    await this.page.waitForTimeout(1500);
    const result = await this.page.evaluate((remark) => {
      const $ = window.jQuery;
      const radio =
        document.querySelector('#batch-grid input[type="radio"]') ||
        document.querySelector('input[name="batch_id"]') ||
        document.querySelector('input[name="selected_batch_id"][type="radio"]');
      if (radio) {
        radio.checked = true;
        radio.click();
        $(radio).trigger('change');
        return { mode: 'batch' };
      }

      const card = document.querySelector('#batch-grid .batch-card, #batch-grid .batch-item');
      if (card) {
        card.click();
        return { mode: 'batch-card' };
      }

      const other = document.getElementById('otherSchedule');
      if (other) {
        other.checked = true;
        $(other).trigger('change');
        const wrap = document.getElementById('otherRemark');
        if (wrap) wrap.style.display = 'block';
        const pref = document.getElementById('preference_remark');
        if (pref) {
          pref.value = remark;
          $(pref).val(remark).trigger('input').trigger('change');
        }
        return { mode: 'otherSchedule' };
      }
      return { mode: 'none' };
    }, this.config.preferenceRemark || 'Prefer weekday evenings. Automation.');

    if (result.mode === 'none') {
      throw new Error('Group form: no batches and no otherSchedule checkbox');
    }
    return result;
  }

  async acceptTerms() {
    await this.page.evaluate(() => {
      const $ = window.jQuery;
      $('#terms').prop('checked', true);
      if (typeof toggleSubmit === 'function') toggleSubmit();
    });
  }

  async submitAndExpectSuccess() {
    await this.page.locator('#submitBtn').click();
    // Success flash stays on the form URL after store redirect-back
    await expect(
      this.page.locator('text=/submitted successfully/i').first()
    ).toBeVisible({ timeout: 45000 });
  }

  async fillOneForm() {
    await this.goto('one');
    await this.fillContactAndParticipant();
    await this.selectExecutive();
    await this.selectPackage(this.config.onePackageId);
    await this.page.waitForTimeout(800);
    await this.setKit();
    const trackInfo = await this.ensureTrackSelected();
    console.log(`Track source: ${trackInfo.source} → ${trackInfo.trackId}`);
    await this.fillPayment();
    await this.attachScreenshot();
    await this.fillOneSchedule();
    await this.acceptTerms();
    return trackInfo;
  }

  async fillGroupForm() {
    await this.goto('group');
    await this.fillContactAndParticipant();
    await this.selectExecutive();
    await this.selectPackage(this.config.groupPackageId);
    await this.page.waitForTimeout(2000);
    await this.setKit();
    const schedule = await this.fillGroupSchedule();
    console.log(`Group schedule: ${schedule.mode}`);
    await this.fillPayment();
    await this.attachScreenshot();
    await this.acceptTerms();
    return schedule;
  }
}

module.exports = { UserPreferencePage };
