const fs = require('fs');
const path = require('path');
const { expect } = require('@playwright/test');
const { freshPhones } = require('../test-data/userPreference');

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
    return `${this.baseUrl}/user-preference/${type === 'group' ? 'group' : 'one'}`;
  }

  async goto(type) {
    await this.page.goto(this.urlFor(type), { waitUntil: 'domcontentloaded' });
    await expect(this.page.locator('#phoneNumber')).toBeVisible({ timeout: 30000 });
    await expect(this.page.locator('#submitBtn')).toBeVisible();
  }

  async fillContactAndParticipant() {
    const c = this.config;
    await this.page.fill('#phoneNumber', c.phone10);
    const alt = String(c.altPhone || '').replace(/\D/g, '').slice(-10);
    if (alt && (await this.page.locator('#altPhoneNumber').count())) {
      await this.page.fill('#altPhoneNumber', alt);
    }
    await this.page.fill('#parent_name', c.parentName);
    await this.page.fill('#email', c.email);
    await this.page.fill('#child_name', c.childName);
    await this.page.fill('#child_age', String(c.childAge));
  }

  async selectExecutive(label) {
    const wanted = String(label || this.config.executiveLabel || '').trim();
    const picked = await this.page.evaluate((name) => {
      const $ = window.jQuery;
      const opts = [...document.querySelector('#helping_person').options].filter((o) => o.value);
      const lower = (t) => String(t || '').trim().toLowerCase();
      const want = lower(name);
      // Prefer "Shubham … QA" style matches first (live agent)
      const ranked =
        opts.find((o) => /shubham/i.test(o.textContent) && /\bqa\b/i.test(o.textContent)) ||
        opts.find((o) => lower(o.textContent) === want) ||
        opts.find((o) => lower(o.textContent).includes(want)) ||
        opts.find((o) => want.split(/\s+/).every((w) => lower(o.textContent).includes(w)));
      if (!ranked) throw new Error('Executive not found: ' + name);
      $('#helping_person').val(ranked.value).trigger('change');
      return { value: ranked.value, label: ranked.textContent.trim() };
    }, wanted);
    console.log(`Executive → ${picked.label} (${picked.value})`);
    return picked;
  }

  async selectPackage(packageId) {
    await this.page.evaluate((pkgId) => {
      const $ = window.jQuery;
      const exists = [...document.querySelector('#selPackage').options].some(
        (o) => o.value === String(pkgId)
      );
      if (!exists) throw new Error('Package id missing: ' + pkgId);
      $('#selPackage').val(String(pkgId)).trigger('change');
    }, String(packageId));
    await this.page.waitForTimeout(1000);
  }

  /**
   * @param {'withkit'|'withoutkit'} kitOption
   */
  async setKit(kitOption) {
    const kit = kitOption === 'withkit' ? 'withkit' : 'withoutkit';
    const ok = await this.page.evaluate((wanted) => {
      const $ = window.jQuery;
      const el = document.querySelector('#kit_option');
      if (!el) return false;
      const opt = [...el.options].find((o) => o.value === wanted);
      if (!opt || opt.disabled) return false;
      $('#kit_option').val(wanted).trigger('change');
      return true;
    }, kit);
    if (!ok) {
      throw new Error(
        `Kit option "${kit}" not available for selected package. Pick a kit-capable package.`
      );
    }
    await this.page.waitForTimeout(400);
  }

  async ensureTrackSelected(trackId, trackLabel) {
    const tid = String(trackId || this.config.oneTrackId || '');
    const tlabel = String(trackLabel || this.config.oneTrackLabel || 'Session Program');
    if (!tid) return { source: 'skip', trackId: '' };

    const start = Date.now();
    while (Date.now() - start < 8000) {
      const count = await this.page.evaluate(
        () => [...document.querySelector('#track').options].filter((o) => o.value).length
      );
      if (count > 0) break;
      await this.page.waitForTimeout(250);
    }

    const has = await this.page.evaluate(
      (id) => [...document.querySelector('#track').options].some((o) => o.value === String(id)),
      tid
    );
    if (!has) {
      await this.page.evaluate(
        ({ id, name }) => {
          const $ = window.jQuery;
          $('#track')
            .empty()
            .append('<option value="">Choose a track/program</option>')
            .append(`<option value="${id}">${name}</option>`)
            .val(String(id))
            .trigger('change');
        },
        { id: tid, name: tlabel }
      );
      return { source: 'injected', trackId: tid };
    }

    await this.page.evaluate((id) => {
      window.jQuery('#track').val(String(id)).trigger('change');
    }, tid);
    return { source: 'ajax', trackId: tid };
  }

  /**
   * Full shipping block for With Kit.
   * Live pe state/city selects start as disabled — disabled fields FormData me nahi jaate.
   * Native country→state→city cascade enable karke select karna zaroori hai.
   */
  async fillShipping() {
    const c = this.config;
    await this.page.evaluate(() => {
      const el = document.getElementById('shipping_section');
      if (el) el.style.display = 'block';
    });
    const shipSection = this.page.locator('#shipping_section');
    await expect(shipSection).toBeVisible({ timeout: 10000 });

    await this.page.fill('#shipping_name', c.shippingName || c.parentName);
    await this.page.fill('#shipping_email', c.shippingEmail || c.email);
    if (await this.page.locator('#phoneNumber2').count()) {
      await this.page.fill('#phoneNumber2', c.shippingPhone || c.phone10);
    }
    await this.page.fill('#shipping_address_1', c.shippingStreet || '12 MG Road');
    await this.page.fill('#shipping_address_2', c.shippingLocality || 'Vijay Nagar');

    const countryId = String(c.shippingCountryId || '101');
    const stateId = String(c.shippingStateId || '4039');
    const cityId = String(c.shippingCityId || '132166');
    const stateName = String(c.shippingStateName || 'Madhya Pradesh');
    const cityName = String(c.shippingCityName || 'Indore');

    // 1) Country — native change enables + loads states
    await this.page.selectOption('#shipping_country', countryId);
    await this.page
      .waitForFunction(
        () => {
          const el = document.querySelector('#shipping_state');
          return el && !el.disabled && el.options.length > 1;
        },
        null,
        { timeout: 20000 }
      )
      .catch(() => {});

    // Resolve state id from options (id or label)
    const statePicked = await this.page.locator('#shipping_state').evaluate(
      (sel, { sid, sName }) => {
        const norm = (v) =>
          String(v || '')
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .trim();
        const opts = [...sel.options].filter((o) => o.value);
        const hit =
          opts.find((o) => o.value === String(sid)) ||
          opts.find((o) => norm(o.textContent) === norm(sName)) ||
          opts.find((o) => norm(o.textContent).includes(norm(sName))) ||
          opts[0];
        if (!hit) throw new Error('No shipping state options');
        return { id: hit.value, name: hit.textContent.trim() };
      },
      { sid: stateId, sName: stateName }
    );

    // 2) State — native change enables + loads cities
    await this.page.selectOption('#shipping_state', statePicked.id);
    await this.page
      .waitForFunction(
        () => {
          const el = document.querySelector('#shipping_city');
          return el && !el.disabled && el.options.length > 1;
        },
        null,
        { timeout: 20000 }
      )
      .catch(() => {});

    const cityPicked = await this.page.locator('#shipping_city').evaluate(
      (sel, { cid, cName }) => {
        const norm = (v) =>
          String(v || '')
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .trim();
        const opts = [...sel.options].filter((o) => o.value);
        const hit =
          opts.find((o) => o.value === String(cid)) ||
          opts.find((o) => norm(o.textContent) === norm(cName)) ||
          opts.find((o) => norm(o.textContent).includes(norm(cName))) ||
          opts[0];
        if (!hit) throw new Error('No shipping city options');
        return { id: hit.value, name: hit.textContent.trim() };
      },
      { cid: cityId, cName: cityName }
    );

    await this.page.selectOption('#shipping_city', cityPicked.id);

    // Safety: disabled fields are omitted from POST
    await this.page.evaluate(() => {
      const stateEl = document.querySelector('#shipping_state');
      const cityEl = document.querySelector('#shipping_city');
      if (stateEl) stateEl.disabled = false;
      if (cityEl) cityEl.disabled = false;
    });

    await this.page.fill('#shipping_pincode', String(c.shippingPincode || '452001'));
    await expect(this.page.locator('#shipping_state')).not.toHaveValue('', { timeout: 10000 });
    await expect(this.page.locator('#shipping_city')).not.toHaveValue('', { timeout: 10000 });

    const fdOk = await this.page.evaluate(() => {
      const form = document.querySelector('form');
      if (!form) return false;
      const data = new FormData(form);
      return Boolean(data.get('shipping_state') && data.get('shipping_city'));
    });
    if (!fdOk) {
      throw new Error(
        'Shipping state/city FormData me nahi gaye (disabled select?). Live cascade retry needed.'
      );
    }

    console.log(
      `Shipping → ${statePicked.name}/${cityPicked.name} (${statePicked.id}/${cityPicked.id})`
    );
  }

  async fillPayment() {
    await this.page.evaluate(() => {
      const $ = window.jQuery;
      const full = document.querySelector('input[name="paymentType"][value="full"]');
      if (full) {
        full.checked = true;
        $(full).trigger('change');
      }
      if (document.querySelector('#full')) $('#full').prop('checked', true).trigger('change');
    });
    await this.page.fill('#paid_amt', String(this.config.paidAmount || '1000'));
    await this.page.fill('#remain_amt', String(this.config.remainAmount || '0'));
  }

  async attachScreenshot() {
    const filePath = this.config.screenshotPath;
    if (!filePath || !fs.existsSync(filePath)) {
      throw new Error('Payment screenshot missing: ' + filePath);
    }
    await this.page.setInputFiles('#attachment', path.resolve(filePath));
  }

  async fillOneSchedule() {
    const days = (this.config.dayChecks || ['Mon', 'Wed']).map((d) =>
      d.replace(/^./, (ch) => ch.toUpperCase()).slice(0, 3)
    );
    await this.page.evaluate(
      ({ ahead, timeVal, dayList }) => {
        const $ = window.jQuery;
        const d = new Date();
        d.setDate(d.getDate() + ahead);
        $('#StartDate').val(d.toISOString().slice(0, 10));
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
          if (!sel) return;
          sel.value = [...sel.options].some((o) => o.value === timeVal)
            ? timeVal
            : (sel.options[1] && sel.options[1].value) || '';
        });
      },
      {
        ahead: this.config.startDaysAhead || 1,
        timeVal: this.config.dayTime || '15:00',
        dayList: days,
      }
    );
  }

  async fillGroupSchedule() {
    await this.page.waitForTimeout(1500);
    return this.page.evaluate((remark) => {
      const $ = window.jQuery;
      const radio = document.querySelector('#batch-grid input[type="radio"]');
      if (radio) {
        radio.checked = true;
        radio.click();
        $(radio).trigger('change');
        return { mode: 'batch' };
      }
      const other = document.getElementById('otherSchedule');
      if (!other) return { mode: 'none' };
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
    }, this.config.preferenceRemark || 'Prefer weekday evenings.');
  }

  async acceptTerms() {
    await this.page.evaluate(() => {
      window.jQuery('#terms').prop('checked', true);
      if (typeof toggleSubmit === 'function') toggleSubmit();
    });
  }

  async ensureShippingSelected() {
    const stateVal = await this.page.locator('#shipping_state').inputValue().catch(() => '');
    const cityVal = await this.page.locator('#shipping_city').inputValue().catch(() => '');
    if (!stateVal || !cityVal) {
      await this.fillShipping();
      return;
    }
    // Disabled selects are skipped in form POST — always enable before submit
    await this.page.evaluate(() => {
      const stateEl = document.querySelector('#shipping_state');
      const cityEl = document.querySelector('#shipping_city');
      if (stateEl) {
        stateEl.disabled = false;
        [...stateEl.options].forEach((o) => {
          o.selected = o.value === stateEl.value;
        });
      }
      if (cityEl) {
        cityEl.disabled = false;
        [...cityEl.options].forEach((o) => {
          o.selected = o.value === cityEl.value;
        });
      }
    });
  }

  async submitAndExpectSuccess() {
    if (await this.page.locator('#shipping_section').isVisible().catch(() => false)) {
      await this.ensureShippingSelected();
      await expect(this.page.locator('#shipping_state')).not.toHaveValue('');
      await expect(this.page.locator('#shipping_city')).not.toHaveValue('');
      const fdOk = await this.page.evaluate(() => {
        const data = new FormData(document.querySelector('form'));
        return Boolean(data.get('shipping_state') && data.get('shipping_city'));
      });
      expect(fdOk, 'shipping_state/city must be in FormData before submit').toBe(true);
    }
    await this.page.locator('#submitBtn').click();
    await expect(this.page.locator('text=/submitted successfully/i').first()).toBeVisible({
      timeout: 45000,
    });
  }

  packageFor(type, kit) {
    const c = this.config;
    // A package chosen in the control panel overrides the legacy fixed defaults.
    // The UI limits the form type to the package category; the site still validates kit support.
    if (c.selectedPackageId) {
      return {
        packageId: c.selectedPackageId,
        packageLabel: c.selectedPackageLabel,
        trackId: c.selectedPackageTrackId,
        trackLabel: c.selectedPackageTrackLabel,
      };
    }
    if (type === 'group') {
      return kit === 'withkit'
        ? {
            packageId: c.groupWithKitPackageId,
            packageLabel: c.groupWithKitPackageLabel,
            trackId: '',
            trackLabel: '',
          }
        : {
            packageId: c.groupPackageId,
            packageLabel: c.groupPackageLabel,
            trackId: '',
            trackLabel: '',
          };
    }
    return kit === 'withkit'
      ? {
          packageId: c.oneWithKitPackageId,
          packageLabel: c.oneWithKitPackageLabel,
          trackId: c.oneWithKitTrackId,
          trackLabel: c.oneWithKitTrackLabel,
        }
      : {
          packageId: c.onePackageId,
          packageLabel: c.onePackageLabel,
          trackId: c.oneTrackId,
          trackLabel: c.oneTrackLabel,
        };
  }

  async selectedPackageMeta() {
    return this.page.evaluate(() => {
      const sel = document.querySelector('#selPackage');
      const opt = sel && sel.selectedOptions && sel.selectedOptions[0];
      const track = document.querySelector('#track');
      const trackOpt = track && track.selectedOptions && track.selectedOptions[0];
      return {
        packageId: sel ? String(sel.value || '') : '',
        packageLabel: opt ? String(opt.textContent || '').trim() : '',
        trackId: track ? String(track.value || '') : '',
        trackLabel: trackOpt ? String(trackOpt.textContent || '').trim() : '',
      };
    });
  }

  /**
   * Full enrollment fill for one/group × withkit/withoutkit.
   */
  async fillComplete(type, kit) {
    const kind = type === 'group' ? 'group' : 'one';
    const kitOption = kit === 'withkit' ? 'withkit' : 'withoutkit';
    const pkg = this.packageFor(kind, kitOption);

    // Har entry pe naya random phone + alternate number
    const phones = freshPhones();
    this.config.phone10 = phones.phone10;
    this.config.altPhone = phones.altPhone;
    this.config.shippingPhone = phones.phone10;
    console.log(`Phones → primary ${phones.phone10} | alt ${phones.altPhone}`);

    await this.goto(kind);
    await this.fillContactAndParticipant();
    await this.selectExecutive();
    await this.selectPackage(pkg.packageId);
    await this.setKit(kitOption);

    let trackInfo = { source: 'n/a', trackId: '' };
    if (kind === 'one') {
      trackInfo = await this.ensureTrackSelected(pkg.trackId, pkg.trackLabel);
    }

    if (kitOption === 'withkit') {
      await this.fillShipping();
    }

    let schedule = { mode: 'n/a' };
    if (kind === 'one') {
      await this.fillOneSchedule();
      schedule = { mode: 'days' };
    } else {
      schedule = await this.fillGroupSchedule();
      if (schedule.mode === 'none') {
        throw new Error('Group schedule could not be filled (no batch / otherSchedule)');
      }
    }

    await this.fillPayment();
    await this.attachScreenshot();
    await this.acceptTerms();

    const selected = await this.selectedPackageMeta();
    return {
      type: kind,
      kit: kitOption,
      packageId: selected.packageId || pkg.packageId,
      packageLabel: selected.packageLabel || pkg.packageLabel || '',
      track: {
        ...trackInfo,
        trackId: selected.trackId || trackInfo.trackId || '',
        trackLabel: selected.trackLabel || pkg.trackLabel || '',
      },
      schedule,
    };
  }

  async fillOneForm() {
    return this.fillComplete('one', this.config.kitMode === 'withkit' ? 'withkit' : 'withoutkit');
  }

  async fillGroupForm() {
    return this.fillComplete('group', this.config.kitMode === 'withkit' ? 'withkit' : 'withoutkit');
  }
}

module.exports = { UserPreferencePage };
