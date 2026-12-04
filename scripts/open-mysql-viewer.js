/**
 * Opens a browser-friendly live view of classmonitor_qa tables.
 */
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const mysql = require('mysql2/promise');
const { loadEnvFile } = require('../utils/helpers');

loadEnvFile(path.join(__dirname, '..', '.env'));

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function main() {
  const host = process.env.MYSQL_HOST || '127.0.0.1';
  const port = Number(process.env.MYSQL_PORT || 3306);
  const user = process.env.MYSQL_USER || 'root';
  const password = process.env.MYSQL_PASSWORD || '';
  const database = process.env.MYSQL_DATABASE || 'classmonitor_qa';

  const conn = await mysql.createConnection({
    host,
    port,
    user,
    password,
    database,
  });

  const tables = [
    'crm_leads',
    'subscriptions',
    'orders',
    'batches',
    'demo_enquiries',
  ];

  let sections = '';
  for (const table of tables) {
    const [rows] = await conn.query(`SELECT * FROM \`${table}\``);
    const cols = rows.length ? Object.keys(rows[0]) : [];
    const head = cols.map((c) => `<th>${esc(c)}</th>`).join('');
    const body = rows
      .map(
        (row) =>
          `<tr>${cols
            .map((c) => `<td>${esc(row[c])}</td>`)
            .join('')}</tr>`
      )
      .join('');

    sections += `
      <section>
        <h2>${esc(table)} <span>(${rows.length} rows)</span></h2>
        <div class="wrap">
          <table>
            <thead><tr>${head || '<th>(no columns)</th>'}</tr></thead>
            <tbody>${body || '<tr><td colspan="99">empty</td></tr>'}</tbody>
          </table>
        </div>
      </section>`;
  }

  await conn.end();

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(database)} — MySQL</title>
  <style>
    :root {
      --bg: #0f1419;
      --card: #1a2332;
      --line: #2d3a4d;
      --text: #e7eef8;
      --muted: #8aa0b8;
      --accent: #3dd6c6;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Segoe UI", system-ui, sans-serif;
      background: linear-gradient(160deg, #0f1419, #152033 50%, #0f1419);
      color: var(--text);
      padding: 28px;
      min-height: 100vh;
    }
    h1 { margin: 0 0 6px; font-size: 28px; }
    .meta { color: var(--muted); margin-bottom: 24px; }
    .pill {
      display: inline-block;
      background: rgba(61, 214, 198, 0.15);
      color: var(--accent);
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      margin: 0 8px 8px 0;
    }
    section {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 16px 18px;
      margin-bottom: 18px;
    }
    h2 { margin: 0 0 12px; font-size: 18px; }
    h2 span { color: var(--muted); font-weight: 500; font-size: 14px; }
    .wrap { overflow: auto; }
    table { border-collapse: collapse; width: 100%; min-width: 640px; }
    th, td {
      border-bottom: 1px solid var(--line);
      padding: 10px 12px;
      text-align: left;
      font-size: 13px;
      white-space: nowrap;
    }
    th {
      color: var(--accent);
      font-weight: 600;
      position: sticky;
      top: 0;
      background: var(--card);
    }
    tr:hover td { background: rgba(61, 214, 198, 0.06); }
  </style>
</head>
<body>
  <h1>MySQL — ${esc(database)}</h1>
  <div class="meta">
    <span class="pill">${esc(host)}:${port}</span>
    <span class="pill">user: ${esc(user)}</span>
    <span class="pill">local QA view</span>
  </div>
  ${sections}
</body>
</html>`;

  const outDir = path.join(__dirname, '..', 'reports');
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, 'mysql-viewer.html');
  fs.writeFileSync(outFile, html, 'utf8');
  console.log(outFile);

  const openCmd =
    process.platform === 'win32'
      ? `start "" "${outFile}"`
      : process.platform === 'darwin'
        ? `open "${outFile}"`
        : `xdg-open "${outFile}"`;

  exec(openCmd);
}

main().catch((err) => {
  console.error('[mysql-viewer]', err.message);
  process.exit(1);
});
