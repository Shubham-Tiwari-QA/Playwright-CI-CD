/**
 * Converts the subscription-flow test report into one Excel-compatible
 * workbook. Excel opens the generated .xls directly (SpreadsheetML 2003).
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const source = path.join(root, 'docs', 'qa', 'SUBSCRIPTION-FLOW-TEST-REPORT.md');
const outputDir = path.join(root, 'reports');
const output = path.join(
  outputDir,
  process.env.SUB_FLOW_WORKBOOK_NAME || 'subscription-flow-test-cases.xls'
);

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cells(values, style = '') {
  return `<Row>${values
    .map((value) => `<Cell${style ? ` ss:StyleID="${style}"` : ''}><Data ss:Type="String">${escapeXml(value)}</Data></Cell>`)
    .join('')}</Row>`;
}

function parseTable(lines, index) {
  const rows = [];
  let i = index;
  while (i < lines.length && lines[i].startsWith('|')) {
    const fields = lines[i]
      .split('|')
      .slice(1, -1)
      .map((v) => v.trim());
    if (!fields.every((v) => /^:?-{3,}:?$/.test(v))) rows.push(fields);
    i += 1;
  }
  return { rows, next: i };
}

function parseSections(markdown) {
  const lines = markdown.split(/\r?\n/);
  const sections = [];
  let heading = 'Overview';
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].startsWith('## ')) heading = lines[i].slice(3).trim();
    if (lines[i].startsWith('|')) {
      const parsed = parseTable(lines, i);
      if (parsed.rows.length > 1) sections.push({ heading, header: parsed.rows[0], rows: parsed.rows.slice(1) });
      i = parsed.next - 1;
    }
  }
  return sections;
}

function safeSheetName(name) {
  return name.replace(/[\\/*?:\[\]]/g, '').slice(0, 31) || 'Sheet';
}

function worksheet(name, header, rows) {
  const widths = header.map((_, index) => (index === 0 ? 80 : index === 1 ? 230 : 470));
  return `<Worksheet ss:Name="${escapeXml(safeSheetName(name))}"><Table>${widths
    .map((width) => `<Column ss:Width="${width}"/>`)
    .join('')}${cells(header, 'Header')}${rows.map((row) => cells(row)).join('')}</Table><WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><FrozenNoSplit/><SplitHorizontal>1</SplitHorizontal><TopRowBottomPane>1</TopRowBottomPane><ProtectObjects>False</ProtectObjects><ProtectScenarios>False</ProtectScenarios></WorksheetOptions></Worksheet>`;
}

const sections = parseSections(fs.readFileSync(source, 'utf8'));
const wanted = new Map([
  ['Positive test cases', 'Positive'],
  ['Negative and validation test cases', 'Negative'],
  ['Out-of-the-box / resilience cases', 'Resilience'],
  ['User QA / UAT coverage', 'UAT'],
  ['Business Analyst / requirements coverage', 'BA'],
  ['Developer / technical QA coverage', 'Developer'],
  ['Non-functional and release coverage', 'NonFunctional'],
]);
const selected = sections.filter((section) => wanted.has(section.heading));
const allRows = selected.flatMap((section) =>
  section.rows.map((row) => [wanted.get(section.heading), ...row])
);
const executed = new Map([
  ['POS-01', ['PASS', 'Local health endpoint returned OK on port 5056.']],
  ['POS-04', ['PASS', 'Stage package refresh succeeded: 72 packages, 61 published tracks.']],
  ['POS-06', ['PASS', 'Stage teacher refresh succeeded: 9 active Test teachers of 37 teachers.']],
  ['POS-09', ['PASS', 'Stage full-flow run: offline payment success for generated test phone 9261219135.']],
  ['POS-12', ['PASS', 'Stage full-flow run created batch 777.']],
  ['POS-14', ['PASS', 'Stage full-flow run assigned teacher 157 to batch 777.']],
  ['POS-19', ['PASS', 'Detail email sent after the Stage full-flow run.']],
  ['NEG-04', ['PASS', 'Run with all workflow steps off was rejected before browser/admin automation.']],
  ['NEG-20', ['PASS', 'Jenkins HTTP 403 crumb failure was logged separately; completed subscription flow remained PASS.']],
  ['OOB-07', ['NOT EXECUTED', 'Requires controlled forced batch failure after a saved payment.']],
  ['OOB-08', ['NOT EXECUTED', 'Requires controlled forced assignment failure after a created batch.']],
]);
const executionRows = selected.flatMap((section) =>
  section.rows.map((row) => {
    const id = row[0];
    const result = executed.get(id) || ['NOT EXECUTED', 'Requires dedicated fixture, manual UAT, or fault injection.'];
    return [wanted.get(section.heading), id, result[0], result[1], row.slice(1).join(' | ')];
  })
);
const summaryRows = [
  ['Source report', path.relative(root, source)],
  ['Generated', new Date().toISOString()],
  ['Total test cases/checks', String(allRows.length)],
  ['Executed / passed', String(executionRows.filter((r) => r[2] === 'PASS').length)],
  ['Executed / failed', String(executionRows.filter((r) => r[2] === 'FAIL').length)],
  ['Not executed', String(executionRows.filter((r) => r[2] === 'NOT EXECUTED').length)],
  ...selected.map((section) => [wanted.get(section.heading), String(section.rows.length)]),
];

const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles><Style ss:ID="Header"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#115E59" ss:Pattern="Solid"/><Alignment ss:WrapText="1"/></Style><Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Top" ss:WrapText="1"/></Style></Styles>
${worksheet('Summary', ['Metric', 'Value'], summaryRows)}
${worksheet('Execution Results', ['Category', 'ID', 'Status', 'Evidence / reason', 'Test case'], executionRows)}
${worksheet('All Test Cases', ['Category', 'ID / Area', 'Scenario / Rule', 'Expected Result / Criteria'], allRows)}
${selected.map((section) => worksheet(wanted.get(section.heading), section.header, section.rows)).join('\n')}
</Workbook>`;

fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(output, xml, 'utf8');
console.log(output);
console.log(`Sheets: ${selected.length + 2}; rows: ${allRows.length}`);
