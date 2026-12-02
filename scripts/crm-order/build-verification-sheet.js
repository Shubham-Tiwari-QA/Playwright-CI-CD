/**
 * Builds an Excel-friendly verification sheet after CRM-order CI.
 * Lists which links / steps were verified and their pass/fail status.
 *
 * Outputs (under reports/):
 *   crm-order-verified-links.csv
 *   crm-order-verified-links.xls   (opens directly in Excel)
 *   crm-order-verified-links.json
 */
const fs = require('fs');
const path = require('path');
const { loadEnvFile } = require('../../utils/helpers');

loadEnvFile(path.join(__dirname, '..', '..', '.env'));
loadEnvFile('E:\\ClassMonitor-Automation\\.env');

const ROOT = path.join(__dirname, '..', '..');
const REPORT_DIR = path.join(ROOT, 'playwright-report-crm-order');
const OUT_DIR = path.join(ROOT, 'reports');

/** Known flow links / pages verified by the CRM-order suite */
const VERIFICATION_CATALOG = [
  {
    id: 'env-devcrm-keys',
    linkOrPage: 'ENV — DEVCRM required keys',
    url: '.env (DEVCRM_LOGIN_*, DEVCRM_LEAD_PHONE)',
    match: /DEVCRM required|\.env keys are present|env\/ config smoke/i,
  },
  {
    id: 'env-stagelearn-keys',
    linkOrPage: 'ENV — Stagelearn required keys',
    url: '.env (STAGELEARN_ADMIN_*)',
    match: /Stagelearn required/i,
  },
  {
    id: 'env-phone',
    linkOrPage: 'ENV — Lead phone (10 digits)',
    url: 'DEVCRM_LEAD_PHONE / STAGELEARN_ORDER_PHONE',
    match: /Lead phone|phone has at least|phone is ready|matches CRM lead/i,
  },
  {
    id: 'env-packages',
    linkOrPage: 'ENV — Package qty/price',
    url: 'DEVCRM_PKG*_QTY / DEVCRM_PKG*_PRICE',
    match: /Package qty|numeric/i,
  },
  {
    id: 'env-shipping',
    linkOrPage: 'ENV — Shipping fields',
    url: 'DEVCRM_SHIP_*',
    match: /Shipping fields/i,
  },
  {
    id: 'env-chrome',
    linkOrPage: 'ENV — Browser channel chrome',
    url: 'PLAYWRIGHT_CHANNEL / DEVCRM_BROWSER_CHANNEL',
    match: /Browser channel|chrome/i,
  },
  {
    id: 'devcrm-login',
    linkOrPage: 'DEVCRM Login',
    url: 'https://devcrm.classmonitor.com/login',
    match: /DEVCRM login/i,
  },
  {
    id: 'devcrm-lead',
    linkOrPage: 'DEVCRM My Leads → open phone',
    url: 'https://devcrm.classmonitor.com/admin/lead',
    match: /Open My Leads|lead from DEVCRM_LEAD_PHONE/i,
  },
  {
    id: 'devcrm-sale',
    linkOrPage: 'DEVCRM Call Lead → SALE (packages)',
    url: 'DEVCRM lead detail / Call Lead dialog',
    match: /Call Lead|SALE opens package|Fill packages/i,
  },
  {
    id: 'devcrm-shipping',
    linkOrPage: 'DEVCRM Shipping → Proceed',
    url: 'DEVCRM shipping dialog',
    match: /Shipping → Proceed|completes CRM sale/i,
  },
  {
    id: 'stagelearn-login',
    linkOrPage: 'Stagelearn Admin Login',
    url: 'https://stagelearn.classmonitor.com/learn/admin/login',
    match: /Stagelearn admin login/i,
  },
  {
    id: 'stagelearn-requests',
    linkOrPage: 'Stagelearn Subscriptions Requests',
    url: 'Extras → Subscriptions Requests',
    match: /Open Subscriptions Requests|Subscriptions Requests/i,
  },
  {
    id: 'stagelearn-create-order',
    linkOrPage: 'Stagelearn Create Order',
    url: '/learn/admin/offline/buy/createOrderBySub → confirmation',
    match: /Create Order for CRM sale phone/i,
  },
  {
    id: 'stagelearn-verify',
    linkOrPage: 'Stagelearn order verify / Batch Assignment',
    url: 'confirmation / Orders page',
    match: /Batch Assignment|verify phone|verify order/i,
  },
];

function istStamp() {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date());
}

function csvEscape(value) {
  const text = String(value ?? '');
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function xmlEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function collectSpecsFromSuites(suites, out = []) {
  for (const suite of suites || []) {
    for (const spec of suite.specs || []) {
      const title = spec.title || '';
      const file = spec.file || suite.file || '';
      let status = 'unknown';
      const tests = spec.tests || [];
      for (const t of tests) {
        for (const r of t.results || []) {
          if (r.status === 'passed' || r.status === 'expected') status = 'PASS';
          else if (r.status === 'skipped') status = status === 'PASS' ? status : 'SKIP';
          else if (r.status === 'failed' || r.status === 'unexpected' || r.status === 'timedOut') {
            status = 'FAIL';
          }
        }
      }
      if (spec.ok === true && status === 'unknown') status = 'PASS';
      if (spec.ok === false) status = 'FAIL';
      out.push({ title, file, status });
    }
    if (suite.suites) collectSpecsFromSuites(suite.suites, out);
  }
  return out;
}

function loadPlaywrightSpecs() {
  const jsonPath = path.join(REPORT_DIR, 'results.json');
  if (!fs.existsSync(jsonPath)) return [];
  try {
    const json = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    return collectSpecsFromSuites(json.suites || []);
  } catch {
    return [];
  }
}

function loadJunitFallback() {
  const junitPath = path.join(REPORT_DIR, 'junit.xml');
  if (!fs.existsSync(junitPath)) return [];
  const text = fs.readFileSync(junitPath, 'utf8');
  const rows = [];
  const re = /<testcase\b([^>]*)\/?>/g;
  let m;
  while ((m = re.exec(text))) {
    const attrs = m[1];
    const name = ((attrs.match(/\bname="([^"]*)"/) || [])[1] || '').trim();
    const classname = ((attrs.match(/\bclassname="([^"]*)"/) || [])[1] || '').trim();
    const sliceEnd = text.indexOf('</testcase>', m.index);
    const block =
      sliceEnd > m.index ? text.slice(m.index, sliceEnd) : attrs;
    let status = 'PASS';
    if (/<failure\b/i.test(block) || /<error\b/i.test(block)) status = 'FAIL';
    if (/<skipped\b/i.test(block)) status = 'SKIP';
    rows.push({ title: name, file: classname, status });
  }
  return rows;
}

function matchStatus(catalogItem, specs) {
  const hits = specs.filter((s) => catalogItem.match.test(s.title));
  if (!hits.length) {
    return { status: 'NOT RUN', testName: '', detail: 'No matching test in this build' };
  }
  if (hits.some((h) => h.status === 'FAIL')) {
    const fail = hits.find((h) => h.status === 'FAIL');
    return { status: 'FAIL', testName: fail.title, detail: 'Failed in this build' };
  }
  if (hits.every((h) => h.status === 'SKIP')) {
    return { status: 'SKIP', testName: hits[0].title, detail: 'Skipped' };
  }
  const pass = hits.find((h) => h.status === 'PASS') || hits[0];
  return { status: 'PASS', testName: pass.title, detail: 'Verified' };
}

function buildRows(specs) {
  const when = istStamp();
  const phone = (process.env.DEVCRM_LEAD_PHONE || process.env.CRM_ORDER_LEAD_PHONE || '').trim();
  const build = process.env.BUILD_NUMBER || '';
  const buildUrl = process.env.BUILD_URL || '';

  return VERIFICATION_CATALOG.map((item, index) => {
    const hit = matchStatus(item, specs);
    return {
      SNo: index + 1,
      LinkOrPage: item.linkOrPage,
      URL: item.url,
      Status: hit.status,
      TestCase: hit.testName,
      Detail: hit.detail,
      LeadPhone: phone,
      Build: build,
      BuildURL: buildUrl,
      WhenIST: when,
    };
  });
}

function writeCsv(rows, filePath) {
  const headers = Object.keys(rows[0] || {
    SNo: 1,
    LinkOrPage: '',
    URL: '',
    Status: '',
    TestCase: '',
    Detail: '',
    LeadPhone: '',
    Build: '',
    BuildURL: '',
    WhenIST: '',
  });
  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => csvEscape(row[h])).join(','));
  }
  fs.writeFileSync(filePath, `\uFEFF${lines.join('\n')}`, 'utf8');
}

function writeExcelXml(rows, filePath) {
  const headers = Object.keys(rows[0] || {});
  const headerCells = headers
    .map((h) => `<Cell><Data ss:Type="String">${xmlEscape(h)}</Data></Cell>`)
    .join('');
  const body = rows
    .map((row) => {
      const cells = headers
        .map((h) => {
          const value = row[h];
          const isNum = typeof value === 'number' || (h === 'SNo' && String(value).match(/^\d+$/));
          const type = isNum ? 'Number' : 'String';
          return `<Cell><Data ss:Type="${type}">${xmlEscape(value)}</Data></Cell>`;
        })
        .join('');
      return `<Row>${cells}</Row>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="Verified Links">
  <Table>
   <Row>${headerCells}</Row>
   ${body}
  </Table>
 </Worksheet>
</Workbook>
`;
  fs.writeFileSync(filePath, xml, 'utf8');
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let specs = loadPlaywrightSpecs();
  if (!specs.length) specs = loadJunitFallback();

  const rows = buildRows(specs);
  const csvPath = path.join(OUT_DIR, 'crm-order-verified-links.csv');
  const xlsPath = path.join(OUT_DIR, 'crm-order-verified-links.xls');
  const jsonPath = path.join(OUT_DIR, 'crm-order-verified-links.json');

  writeCsv(rows, csvPath);
  writeExcelXml(rows, xlsPath);
  fs.writeFileSync(
    jsonPath,
    JSON.stringify(
      {
        generatedAtIST: istStamp(),
        leadPhone: process.env.DEVCRM_LEAD_PHONE || '',
        build: process.env.BUILD_NUMBER || '',
        buildUrl: process.env.BUILD_URL || '',
        totalChecks: rows.length,
        passed: rows.filter((r) => r.Status === 'PASS').length,
        failed: rows.filter((r) => r.Status === 'FAIL').length,
        skipped: rows.filter((r) => r.Status === 'SKIP').length,
        notRun: rows.filter((r) => r.Status === 'NOT RUN').length,
        rows,
      },
      null,
      2
    ),
    'utf8'
  );

  console.log(`Verification sheet: ${xlsPath}`);
  console.log(`CSV: ${csvPath}`);
  console.log(
    `Checks: ${rows.length} | PASS ${rows.filter((r) => r.Status === 'PASS').length} | FAIL ${rows.filter((r) => r.Status === 'FAIL').length}`
  );
  return { csvPath, xlsPath, jsonPath, rows };
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(err.message || err);
    process.exit(1);
  }
}

module.exports = { main, buildRows, VERIFICATION_CATALOG };
