const fs = require('fs');
const path = require('path');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function csvEscape(value) {
  const s = value == null ? '' : String(value);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/**
 * @param {object[]} rows
 * @param {string} filePath
 */
function writeCsv(rows, filePath) {
  const headers = [
    'Page URL',
    'Image URL',
    'Image ALT Text',
    'ALT Attribute Present',
    'Image Loaded Successfully',
    'ALT Status',
    'Issue Description',
    'Severity',
    'Screenshot Evidence',
    'Recommended ALT Text',
  ];

  const lines = [headers.join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.pageUrl,
        r.imageUrl,
        r.altText,
        r.altAttributePresent,
        r.imageLoadedSuccessfully,
        r.altStatus,
        r.issueDescription,
        r.severity,
        r.screenshotEvidence,
        r.recommendedAltText,
      ]
        .map(csvEscape)
        .join(',')
    );
  }
  fs.writeFileSync(filePath, lines.join('\n'), 'utf8');
}

function buildSummary(meta, rows, pageStats) {
  const issues = rows.filter((r) => r.isIssue);
  const byStatus = {};
  for (const r of rows) {
    byStatus[r.altStatus] = (byStatus[r.altStatus] || 0) + 1;
  }

  return {
    generatedAt: new Date().toISOString(),
    website: meta.website,
    crawl: {
      totalPagesScanned: meta.pagesScanned,
      totalPagesAttempted: meta.pagesAttempted,
      pagesFailed: meta.pagesFailed,
      pagesSkippedRobots: meta.pagesSkippedRobots,
      discoveredUrls: meta.discoveredUrls,
    },
    totals: {
      totalImagesFound: rows.length,
      imagesWithValidAlt: rows.filter((r) => r.altStatus === 'VALID_ALT' || r.altStatus === 'DECORATIVE_OK').length,
      imagesWithMissingAlt: rows.filter((r) => r.altStatus === 'MISSING_ALT').length,
      imagesWithEmptyAltIssue: rows.filter((r) => r.altStatus === 'EMPTY_ALT_ON_INFORMATIVE').length,
      imagesWithEmptyAltLinkHasName: rows.filter((r) => r.altStatus === 'EMPTY_ALT_LINK_HAS_NAME').length,
      imagesWithGenericAlt: rows.filter((r) => r.altStatus === 'GENERIC_ALT').length,
      imagesWithIncorrectAlt: rows.filter((r) => r.altStatus === 'INCORRECT_ALT').length,
      imagesWithDuplicateAlt: rows.filter((r) => r.altStatus === 'DUPLICATE_ALT').length,
      decorativeImagesOk: rows.filter((r) => r.altStatus === 'DECORATIVE_OK').length,
      brokenImages: rows.filter((r) => r.altStatus === 'BROKEN_IMAGE').length,
      totalAccessibilityIssues: issues.length,
    },
    byStatus,
    pageWiseIssueBreakdown: pageStats,
  };
}

function writeMarkdownReport(summary, outPath) {
  const t = summary.totals;
  const lines = [
    '# ClassMonitor Website-Wide ALT Attribute Audit Report',
    '',
    `**Generated:** ${summary.generatedAt}`,
    `**Website:** ${summary.website}`,
    '',
    '## Summary Dashboard',
    '',
    '| Metric | Count |',
    '|---|---:|',
    `| Total pages scanned | ${summary.crawl.totalPagesScanned} |`,
    `| Pages attempted | ${summary.crawl.totalPagesAttempted} |`,
    `| Pages failed / inaccessible | ${summary.crawl.pagesFailed} |`,
    `| URLs skipped (robots.txt) | ${summary.crawl.pagesSkippedRobots} |`,
    `| Total images found | ${t.totalImagesFound} |`,
    `| Images with valid ALT (incl. decorative OK) | ${t.imagesWithValidAlt} |`,
    `| Images with missing ALT | ${t.imagesWithMissingAlt} |`,
    `| Empty ALT on informative images | ${t.imagesWithEmptyAltIssue} |`,
    `| Empty ALT on linked images (link has name) | ${t.imagesWithEmptyAltLinkHasName} |`,
    `| Generic ALT | ${t.imagesWithGenericAlt} |`,
    `| Incorrect / filename-like ALT | ${t.imagesWithIncorrectAlt} |`,
    `| Duplicate ALT (distinct images) | ${t.imagesWithDuplicateAlt} |`,
    `| Decorative images (empty ALT OK) | ${t.decorativeImagesOk} |`,
    `| Broken images | ${t.brokenImages} |`,
    `| **Total accessibility issues** | **${t.totalAccessibilityIssues}** |`,
    '',
    '## Status Breakdown',
    '',
    '| ALT Status | Count |',
    '|---|---:|',
  ];

  for (const [status, count] of Object.entries(summary.byStatus).sort((a, b) => b[1] - a[1])) {
    lines.push(`| ${status} | ${count} |`);
  }

  lines.push('', '## Page-wise Issue Breakdown (top pages)', '');
  lines.push('| Page URL | Images | Issues | Missing | Empty Informative | Generic | Broken |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|');

  const pages = [...summary.pageWiseIssueBreakdown].sort((a, b) => b.issues - a.issues).slice(0, 40);
  for (const p of pages) {
    lines.push(
      `| ${p.pageUrl} | ${p.images} | ${p.issues} | ${p.missing} | ${p.emptyInformative} | ${p.generic} | ${p.broken} |`
    );
  }

  lines.push(
    '',
    '## Methodology',
    '',
    '- Crawled public pages discovered from the homepage, `/products`, sitemap.xml, and internal links.',
    '- Respected `robots.txt` Disallow/Allow rules (skipped login/admin/API and blocked query patterns).',
    '- Did not submit forms or perform destructive actions.',
    '- Forced lazy-load via scrolling before collecting `<img>` and `[role=img]` elements.',
    '- Empty ALT was **not** auto-failed; decorative heuristics (aria-hidden, role=presentation, tiny non-interactive icons) mark DECORATIVE_OK.',
    '- Recommended ALT text is only filled when nearby page context (heading/link text/figcaption) provides a name — no invented descriptions.',
    '- Screenshots captured for representative failed cases only.',
    '',
    '## Deliverables',
    '',
    '- `alt-audit-results.csv` — full finding table',
    '- `alt-audit-results.json` — machine-readable results + summary',
    '- `summary.json` — dashboard metrics',
    '- `screenshots/` — evidence for sampled failures',
    ''
  );

  fs.writeFileSync(outPath, lines.join('\n'), 'utf8');
}

/**
 * Persist full audit outputs.
 */
function writeReports(outDir, meta, findings) {
  ensureDir(outDir);
  ensureDir(path.join(outDir, 'screenshots'));

  const rows = findings.map((f) => ({
    pageUrl: f.pageUrl,
    imageUrl: f.src,
    altText: f.hasAlt ? (f.alt == null ? '' : f.alt) : '',
    altAttributePresent: f.hasAlt ? 'Yes' : 'No',
    imageLoadedSuccessfully: f.loadedSuccessfully ? 'Yes' : 'No',
    altStatus: f.altStatus,
    issueDescription: f.issueDescription,
    severity: f.severity,
    screenshotEvidence: f.screenshotEvidence || '',
    recommendedAltText: f.recommendedAlt || '',
    isIssue: f.isIssue,
  }));

  /** @type {Map<string, any>} */
  const pageMap = new Map();
  for (const f of findings) {
    if (!pageMap.has(f.pageUrl)) {
      pageMap.set(f.pageUrl, {
        pageUrl: f.pageUrl,
        images: 0,
        issues: 0,
        missing: 0,
        emptyInformative: 0,
        generic: 0,
        broken: 0,
      });
    }
    const p = pageMap.get(f.pageUrl);
    p.images += 1;
    if (f.isIssue) p.issues += 1;
    if (f.altStatus === 'MISSING_ALT') p.missing += 1;
    if (f.altStatus === 'EMPTY_ALT_ON_INFORMATIVE') p.emptyInformative += 1;
    if (f.altStatus === 'GENERIC_ALT') p.generic += 1;
    if (f.altStatus === 'BROKEN_IMAGE') p.broken += 1;
  }

  const summary = buildSummary(meta, rows, [...pageMap.values()]);

  writeCsv(rows, path.join(outDir, 'alt-audit-results.csv'));
  fs.writeFileSync(
    path.join(outDir, 'alt-audit-results.json'),
    JSON.stringify({ summary, findings: rows }, null, 2),
    'utf8'
  );
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
  writeMarkdownReport(summary, path.join(outDir, 'ALT-AUDIT-REPORT.md'));

  return summary;
}

module.exports = {
  writeReports,
  ensureDir,
};
