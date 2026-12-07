const fs = require('fs');
const path = require('path');

function reportsDir(root = process.cwd()) {
  const dir = path.join(root, 'reports');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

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

/**
 * Persist human-readable + machine-readable details for Jenkins email.
 */
function writeSessionFlowRunDetails(details, root = process.cwd()) {
  const dir = reportsDir(root);
  const jsonPath = path.join(dir, 'session-flow-run-details.json');
  const txtPath = path.join(dir, 'session-flow-execution-summary.txt');

  const payload = {
    generatedAtIst: istStamp(),
    flowName: 'Stagelearn Session Flow (Admin edit → Teacher attendance → Meeting)',
    ...details,
  };

  fs.writeFileSync(jsonPath, JSON.stringify(payload, null, 2), 'utf8');

  const steps = Array.isArray(payload.steps) ? payload.steps : [];
  const stepLines = steps
    .map((s, i) => `${i + 1}. [${s.status || 'DONE'}] ${s.title}${s.detail ? ` — ${s.detail}` : ''}`)
    .join('\n');

  const text = `ClassMonitor Stagelearn Session Flow CI
Job: ClassMonitor-Session-Flow-CI
Flow: ${payload.flowName}
Status: ${payload.status || 'UNKNOWN'}
Build: ${payload.buildNumber || process.env.BUILD_NUMBER || '-'}
BuildURL: ${payload.buildUrl || process.env.BUILD_URL || ''}
WhenIST: ${payload.generatedAtIst}
Branch: ${payload.branch || process.env.GIT_BRANCH_NAME || ''}
Commit: ${payload.commit || process.env.GIT_COMMIT_SHORT || ''}
Duration: ${payload.duration || ''}
BatchId: ${payload.batchId || ''}
BatchName: ${payload.batchName || ''}
SessionId: ${payload.sessionId || ''}
SessionDay: ${payload.sessionDay || ''}
SessionTime: ${payload.sessionTime || ''}
TeacherPhone: ${payload.teacherPhone || ''}
AdminEmail: ${payload.adminEmail || ''}
Total: ${payload.total ?? ''}
Passed: ${payload.passed ?? ''}
Failed: ${payload.failed ?? ''}
Skipped: ${payload.skipped ?? ''}
PassPct: ${payload.passPct || ''}
WhatWeTested: ${payload.whatWeTested || ''}
FailedDetails: ${payload.failedDetails || 'None'}

=== Steps completed ===
${stepLines || '(no steps recorded)'}
`;

  fs.writeFileSync(txtPath, text, 'utf8');
  console.log(`Wrote ${jsonPath}`);
  console.log(`Wrote ${txtPath}`);
  return { jsonPath, txtPath, payload };
}

module.exports = {
  istStamp,
  writeSessionFlowRunDetails,
};
