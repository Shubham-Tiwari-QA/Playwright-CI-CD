const { chromium } = require('playwright');
const fs = require('fs');

function loadEnv() {
  const o = {};
  for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m) o[m[1].trim()] = m[2].trim();
  }
  return o;
}

(async () => {
  const env = loadEnv();
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();

  await page.goto(
    env.STAGELEARN_ADMIN_LOGIN_URL ||
      'https://stagelearn.classmonitor.com/learn/admin/login',
    { waitUntil: 'domcontentloaded' }
  );
  await page.fill('input[type=email], input[name=email], #email', env.STAGELEARN_ADMIN_EMAIL);
  await page.fill(
    'input[type=password], input[name=password], #password',
    env.STAGELEARN_ADMIN_PASSWORD
  );
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => null),
    page.click('button[type=submit], input[type=submit], .btn-primary'),
  ]);

  async function dumpList(url, label) {
    await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(1500);
    const info = await page.evaluate(() => {
      const tables = [...document.querySelectorAll('table')];
      const rows = [];
      for (const t of tables) {
        for (const tr of [...t.querySelectorAll('tbody tr')].slice(0, 20)) {
          rows.push((tr.innerText || '').replace(/\s+/g, ' ').trim());
        }
      }
      const ths = [...document.querySelectorAll('table thead th, table tr th')].map((th) =>
        (th.innerText || '').trim()
      );
      const body = (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 1800);
      return {
        title: document.title,
        url: location.href,
        ths,
        rows,
        body,
        hasQA: /QA Referral|QA Gifting|Friend Alpha|Gift Friend|9876501101|9876502201/i.test(
          document.body.innerText || ''
        ),
      };
    });
    console.log('==== ' + label + ' ====');
    console.log('url=' + info.url);
    console.log('title=' + info.title);
    console.log('hasQA=' + info.hasQA);
    console.log('headers=' + JSON.stringify(info.ths));
    console.log('rows=' + JSON.stringify(info.rows, null, 2));
    console.log('body=' + info.body.slice(0, 1000));
    await page.screenshot({ path: 'test-results/' + label + '.png', fullPage: true });
    return info;
  }

  await dumpList(
    'https://stagelearn.classmonitor.com/learn/admin/referral_forms',
    'admin-referral-forms'
  );
  await dumpList(
    'https://stagelearn.classmonitor.com/learn/admin/gifting_forms',
    'admin-gifting-forms'
  );

  const stamp = Date.now().toString().slice(-6);
  const refName = 'QA Ref ' + stamp;
  const giftName = 'QA Gift ' + stamp;
  const c1phone = '9' + stamp.padStart(9, '8');
  const c1phone2 = '8' + stamp.padStart(9, '7');

  async function submitForm(url, data) {
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.fill('#name_referrer', data.name);
    await page.fill('#phone_referrer', data.phone);
    await page.fill('#name_referrent_1', data.c1name);
    await page.fill('#mobile_of_referrent_1', data.c1phone);
    const respPromise = page
      .waitForResponse(
        (r) => r.request().method() === 'POST' && r.url().includes(url.split('.com')[1]),
        { timeout: 20000 }
      )
      .catch(() => null);
    await page.click('#sendNow');
    const resp = await respPromise;
    await page.waitForTimeout(1500);
    const after = await page.evaluate(() => ({
      title: document.title,
      text: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 300),
      url: location.href,
      alerts: [...document.querySelectorAll('.alert, .toast, .swal2-popup, .invalid-feedback')]
        .map((el) => (el.innerText || '').trim())
        .filter(Boolean)
        .slice(0, 5),
    }));
    console.log(
      'SUBMIT ' +
        url +
        ' status=' +
        (resp && resp.status()) +
        ' after=' +
        JSON.stringify(after)
    );
    return { status: resp && resp.status(), after };
  }

  await submitForm('https://stagelearn.classmonitor.com/referral-form', {
    name: refName,
    phone: '8556007755',
    c1name: 'Friend ' + stamp,
    c1phone,
  });
  await submitForm('https://stagelearn.classmonitor.com/gifting-form', {
    name: giftName,
    phone: '8556007755',
    c1name: 'Giftee ' + stamp,
    c1phone: c1phone2,
  });

  const refAfter = await dumpList(
    'https://stagelearn.classmonitor.com/learn/admin/referral_forms',
    'admin-referral-after'
  );
  const giftAfter = await dumpList(
    'https://stagelearn.classmonitor.com/learn/admin/gifting_forms',
    'admin-gifting-after'
  );

  console.log('VERIFY refName in admin? ' + refAfter.body.includes(refName));
  console.log('VERIFY giftName in admin? ' + giftAfter.body.includes(giftName));
  console.log('VERIFY Friend stamp? ' + refAfter.body.includes('Friend ' + stamp));
  console.log('VERIFY Giftee stamp? ' + giftAfter.body.includes('Giftee ' + stamp));
  console.log('MARKER_REF=' + refName);
  console.log('MARKER_GIFT=' + giftName);

  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
