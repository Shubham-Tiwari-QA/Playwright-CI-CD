const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

function loadEnv() {
  const envPath = path.join(__dirname, '..', '.env');
  const out = {};
  if (!fs.existsSync(envPath)) return out;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m) out[m[1].trim()] = m[2].trim();
  }
  return out;
}

const results = [];
function log(tc, status, details) {
  results.push({ tc, status, details });
  console.log(`[${status}] ${tc} :: ${details}`);
}

async function inspectForm(page, formName) {
  return page.evaluate((name) => {
    const form = document.querySelector('form.your-info, form#enquiry-1, form');
    const fields = [...document.querySelectorAll('form input, form select, form textarea')]
      .filter((el) => el.type !== 'hidden' || el.name === '_token')
      .map((el) => ({
        id: el.id,
        name: el.name,
        type: el.type,
        required: el.required,
        pattern: el.pattern || null,
        className: el.className,
        placeholder: el.placeholder || '',
      }));
    return {
      name,
      title: document.title,
      h1: document.querySelector('h1')?.innerText?.trim() || '',
      action: form?.action || '',
      method: form?.method || '',
      csrf: !!document.querySelector('input[name=_token]'),
      fields,
    };
  }, formName);
}

async function testEmptySubmit(page, label) {
  await page.click('#sendNow');
  const focused = await page.evaluate(() => {
    const el = document.activeElement;
    return {
      id: el?.id || '',
      name: el?.name || '',
      validationMessage: el?.validationMessage || '',
      valueMissing: el?.validity?.valueMissing || false,
    };
  });
  log(
    `${label}-NEG-01 Empty required submit`,
    focused.valueMissing || focused.validationMessage ? 'PASS' : 'FAIL',
    `focused=${focused.id || focused.name}; msg="${focused.validationMessage}"`
  );
}

async function testInvalidPhoneAccept(page, label) {
  await page.fill('#name_referrer', 'QA Neg Tester');
  await page.fill('#phone_referrer', '12');
  await page.fill('#name_referrent_1', 'Friend Neg');
  // try alpha via evaluate to see if number_only blocks typed chars; fill may bypass
  await page.fill('#mobile_of_referrent_1', 'abcdef');
  const vals = await page.evaluate(() => ({
    phone: document.getElementById('phone_referrer')?.value,
    mobile1: document.getElementById('mobile_of_referrent_1')?.value,
    phonePattern: document.getElementById('phone_referrer')?.pattern || null,
    phoneMax: document.getElementById('phone_referrer')?.maxLength,
  }));
  const noFormatValidation = !vals.phonePattern && (vals.phoneMax < 0 || vals.phoneMax > 15);
  log(
    `${label}-NEG-02 Invalid/short phone allowed client-side`,
    noFormatValidation ? 'FAIL' : 'PASS',
    `phone="${vals.phone}" mobile1="${vals.mobile1}" pattern=${vals.phonePattern} maxLength=${vals.phoneMax}`
  );
}

async function testPositiveSubmit(page, label, data) {
  await page.reload({ waitUntil: 'networkidle' });
  await page.fill('#name_referrer', data.name);
  await page.fill('#phone_referrer', data.phone);
  await page.fill('#name_referrent_1', data.c1name);
  await page.fill('#mobile_of_referrent_1', data.c1phone);
  if (data.c2name) {
    await page.fill('#name_referrent_2', data.c2name);
    await page.fill('#mobile_of_referrent_2', data.c2phone);
  }

  let status = null;
  const respPromise = page
    .waitForResponse(
      (r) =>
        r.request().method() === 'POST' &&
        (r.url().includes('referral-form') || r.url().includes('gifting-form')),
      { timeout: 20000 }
    )
    .catch(() => null);

  await page.click('#sendNow');
  const resp = await respPromise;
  if (resp) status = resp.status();

  await page.waitForTimeout(1500);
  const after = await page.evaluate(() => ({
    title: document.title,
    body: (document.body?.innerText || '').slice(0, 200),
    url: location.href,
    sweet: !!document.querySelector('.swal2-popup'),
    sweetText:
      document.querySelector('.swal2-html-container')?.innerText ||
      document.querySelector('.swal2-title')?.innerText ||
      null,
  }));

  const expired = /page expired|419/i.test(after.title + ' ' + after.body);
  const success =
    after.sweet ||
    /thank|success|submitted|otp/i.test(after.body + ' ' + (after.sweetText || ''));

  let result = 'FAIL';
  let details = `POST status=${status}; title="${after.title}"; body="${after.body
    .replace(/\s+/g, ' ')
    .slice(0, 120)}"`;
  if (expired || status === 419) {
    result = 'FAIL';
    details = `419 Page Expired on submit. ${details}`;
  } else if (success) {
    result = 'PASS';
    details = `Success/OTP UI. ${details}; sweet="${after.sweetText || ''}"`;
  } else if (status && status >= 200 && status < 400) {
    result = 'PASS';
  }
  log(`${label}-POS-01 Valid submit with 2 contacts`, result, details);
  return { status, after, expired, success };
}

async function testMobileViewport(browser, url, label) {
  const iPhone = devices['iPhone 12'];
  const context = await browser.newContext({ ...iPhone });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(1000);
  const layout = await page.evaluate(() => {
    const form = document.querySelector('form.your-info, #enquiry-1, form');
    const submit = document.querySelector('#sendNow');
    const h1 = document.querySelector('h1');
    const inputs = [...document.querySelectorAll('form .gf-input, form input.gf-input')];
    const vw = window.innerWidth;
    const overflow = document.documentElement.scrollWidth > vw + 2;
    const formW = form?.getBoundingClientRect().width || 0;
    const submitRect = submit?.getBoundingClientRect();
    const h1Rect = h1?.getBoundingClientRect();
    const inputsFit = inputs.every((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.right <= vw + 5;
    });
    return {
      vw,
      overflow,
      formW,
      submitVisible: !!(submitRect && submitRect.width > 0 && submitRect.bottom > 0),
      h1Visible: !!(h1Rect && h1Rect.width > 0),
      inputsFit,
      inputCount: inputs.length,
      h1Text: h1?.innerText?.trim()?.slice(0, 80) || '',
    };
  });
  const pass = !layout.overflow && layout.submitVisible && layout.h1Visible && layout.inputsFit;
  log(
    `${label}-MOB-01 iPhone 12 viewport`,
    pass ? 'PASS' : 'FAIL',
    `vw=${layout.vw}; overflow=${layout.overflow}; formW=${Math.round(layout.formW)}; submit=${layout.submitVisible}; inputsFit=${layout.inputsFit}; h1="${layout.h1Text}"`
  );
  await page.screenshot({
    path: path.join(__dirname, '..', `test-results/${label.toLowerCase()}-mobile.png`),
    fullPage: false,
  });
  await context.close();
  return layout;
}

async function checkAdmin(browser, env, searchTerms) {
  const loginUrl =
    env.STAGELEARN_ADMIN_LOGIN_URL ||
    'https://stagelearn.classmonitor.com/learn/admin/login';
  const email = env.STAGELEARN_ADMIN_EMAIL;
  const password = env.STAGELEARN_ADMIN_PASSWORD;
  if (!email || !password) {
    log('ADMIN-01 Login', 'BLOCKED', 'STAGELEARN_ADMIN_EMAIL/PASSWORD missing in .env');
    return;
  }

  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.fill('input[type=email], input[name=email], #email', email);
  await page.fill('input[type=password], input[name=password], #password', password);
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => null),
    page.click('button[type=submit], input[type=submit], .btn-primary'),
  ]);
  await page.waitForTimeout(1500);
  const loggedIn = !/login/i.test(page.url()) || (await page.locator('text=Dashboard').count()) > 0;
  log('ADMIN-01 Admin login', loggedIn ? 'PASS' : 'FAIL', `url=${page.url()}`);

  // Try common referral/gift admin routes
  const candidatePaths = [
    '/learn/admin/referral',
    '/learn/admin/referrals',
    '/learn/admin/gifting',
    '/learn/admin/gifts',
    '/learn/admin/gift',
    '/learn/admin/enquiry',
    '/learn/admin/enquiries',
    '/learn/admin/leads',
    '/learn/admin/forms',
    '/learn/admin',
  ];

  const foundMenus = await page.evaluate(() => {
    const links = [...document.querySelectorAll('a')].map((a) => ({
      text: (a.innerText || '').trim(),
      href: a.getAttribute('href') || '',
    }));
    return links
      .filter((l) => /refer|gift|enquir|lead|form/i.test(l.text + ' ' + l.href))
      .slice(0, 40);
  });
  log(
    'ADMIN-02 Menu discovery for referral/gifting',
    foundMenus.length ? 'PASS' : 'FAIL',
    foundMenus.length
      ? foundMenus.map((m) => `${m.text}->${m.href}`).join(' | ').slice(0, 400)
      : 'No matching menu links'
  );

  const hits = [];
  for (const p of candidatePaths) {
    const url = 'https://stagelearn.classmonitor.com' + p;
    const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => null);
    const status = res?.status?.() || null;
    const title = await page.title().catch(() => '');
    const body = (await page.locator('body').innerText().catch(() => '')).slice(0, 300);
    if (status && status < 400 && !/404|not found|page expired/i.test(title + body)) {
      hits.push({ p, status, title: title.slice(0, 80) });
    }
  }
  log(
    'ADMIN-03 Candidate admin pages',
    hits.length ? 'PASS' : 'FAIL',
    hits.length ? JSON.stringify(hits) : 'No reachable referral/gifting admin pages found from candidates'
  );

  // Search sidebar text deeper
  const searchHitDetails = [];
  for (const term of searchTerms) {
    const found = await page.evaluate((t) => {
      return (document.body?.innerText || '').includes(t);
    }, term);
    searchHitDetails.push(`${term}=${found}`);
  }
  log(
    'ADMIN-04 Search submitted QA names on last page',
    searchHitDetails.some((x) => x.endsWith('=true')) ? 'PASS' : 'FAIL',
    searchHitDetails.join(', ')
  );

  // If menu has referral/gift, open first and search
  if (foundMenus.length) {
    for (const m of foundMenus.slice(0, 5)) {
      const href = m.href.startsWith('http')
        ? m.href
        : 'https://stagelearn.classmonitor.com' + (m.href.startsWith('/') ? m.href : '/' + m.href);
      await page.goto(href, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => null);
      const text = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 500);
      const matched = searchTerms.filter((t) => text.includes(t));
      log(
        `ADMIN-05 Open menu "${m.text}"`,
        matched.length ? 'PASS' : 'INFO',
        `url=${page.url()}; matches=${matched.join(',') || 'none'}; snippet=${text.slice(0, 180)}`
      );
    }
  }

  await context.close();
}

(async () => {
  const env = loadEnv();
  fs.mkdirSync(path.join(__dirname, '..', 'test-results'), { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await context.newPage();

  // REFERRAL
  await page.goto('https://stagelearn.classmonitor.com/referral-form', {
    waitUntil: 'networkidle',
    timeout: 60000,
  });
  const refMeta = await inspectForm(page, 'referral');
  log(
    'REF-UI-01 Page load + fields',
    refMeta.csrf && refMeta.fields.length >= 5 ? 'PASS' : 'FAIL',
    `title=${refMeta.title}; h1=${refMeta.h1}; csrf=${refMeta.csrf}; fields=${refMeta.fields
      .map((f) => f.id || f.name)
      .join(',')}`
  );
  await testEmptySubmit(page, 'REF');
  await testInvalidPhoneAccept(page, 'REF');
  await testPositiveSubmit(page, 'REF', {
    name: 'QA Referral Shubham',
    phone: '8556007755',
    c1name: 'Friend Alpha QA',
    c1phone: '9876501101',
    c2name: 'Friend Beta QA',
    c2phone: '9876501102',
  });

  // GIFTING
  await page.goto('https://stagelearn.classmonitor.com/gifting-form', {
    waitUntil: 'networkidle',
    timeout: 60000,
  });
  const giftMeta = await inspectForm(page, 'gifting');
  log(
    'GIFT-UI-01 Page load + fields',
    giftMeta.csrf && giftMeta.fields.length >= 5 ? 'PASS' : 'FAIL',
    `title=${giftMeta.title}; h1=${giftMeta.h1}; csrf=${giftMeta.csrf}; fields=${giftMeta.fields
      .map((f) => f.id || f.name)
      .join(',')}`
  );
  await testEmptySubmit(page, 'GIFT');
  await testInvalidPhoneAccept(page, 'GIFT');
  await testPositiveSubmit(page, 'GIFT', {
    name: 'QA Gifting Shubham',
    phone: '8556007755',
    c1name: 'Gift Friend One',
    c1phone: '9876502201',
    c2name: 'Gift Friend Two',
    c2phone: '9876502202',
  });

  await context.close();

  await testMobileViewport(browser, 'https://stagelearn.classmonitor.com/referral-form', 'REF');
  await testMobileViewport(browser, 'https://stagelearn.classmonitor.com/gifting-form', 'GIFT');

  await checkAdmin(browser, env, [
    'QA Referral Shubham',
    'QA Gifting Shubham',
    'Friend Alpha QA',
    'Gift Friend One',
    '9876501101',
    '9876502201',
  ]);

  await browser.close();

  const summary = {
    pass: results.filter((r) => r.status === 'PASS').length,
    fail: results.filter((r) => r.status === 'FAIL').length,
    blocked: results.filter((r) => r.status === 'BLOCKED').length,
    info: results.filter((r) => r.status === 'INFO').length,
    results,
  };
  const outPath = path.join(__dirname, '..', 'test-results', 'referral-gifting-qa-report.json');
  fs.writeFileSync(outPath, JSON.stringify(summary, null, 2));
  console.log('\n=== SUMMARY ===');
  console.log(JSON.stringify({ pass: summary.pass, fail: summary.fail, blocked: summary.blocked, info: summary.info }));
  console.log('Report: ' + outPath);
})().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
