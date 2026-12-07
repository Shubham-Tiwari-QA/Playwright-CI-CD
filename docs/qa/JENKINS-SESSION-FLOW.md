# Jenkins — Stagelearn Session Flow CI

Job: **ClassMonitor-Session-Flow-CI**  
Pipeline file: `Jenkinsfile.session-flow`

## What this job does

1. Checks out GitHub branch (default `feature/crm-sale-to-stagelearn-order`)
2. Copies secrets from `E:\ClassMonitor-Automation\.env` (not from Git)
3. Runs `npm run test:session-flow`
4. On every build (pass or fail), emails a **plain-language report** so boss / company members understand:
   - what was tested
   - which batch / session / teacher / time
   - step-by-step PASS/FAIL
   - Playwright HTML ZIP attached

## Flow under test

| Step | Action |
|------|--------|
| 1 | Admin login — Stagelearn Learn Admin |
| 2 | Auto-pick available Live Class batch (or `.env` filter) |
| 3 | Edit session → set **today + current running time** |
| 4 | Teacher login (phone from batch page or `.env`) |
| 5 | Teacher attendance |
| 6 | Student attendance |
| 7 | Create Meeting / verify Join Class |

## One-time setup

```powershell
# Admin PowerShell
powershell -ExecutionPolicy Bypass -File scripts\setup-session-flow-jenkins-job.ps1
```

Then open: http://localhost:8080/job/ClassMonitor-Session-Flow-CI/

### Job parameters

| Parameter | Default | Purpose |
|-----------|---------|---------|
| `SESSION_FLOW_EMAIL_TO` | `shubham@classmonitor.com` | Comma-separated recipients (add boss / team here) |
| `SESSION_FLOW_GIT_BRANCH` | `feature/crm-sale-to-stagelearn-order` | Branch with this Jenkinsfile |

### Required local `.env` (never commit)

- `STAGELEARN_ADMIN_EMAIL` / `STAGELEARN_ADMIN_PASSWORD`
- `SESSION_FLOW_TEACHER_PHONE` / `SESSION_FLOW_TEACHER_OTP`
- `SMTP_HOST` `SMTP_PORT` `SMTP_USER` `SMTP_PASS`
- `SESSION_FLOW_EMAIL_TO` (optional; Jenkins parameter also works)

## Local commands

```bash
npm run test:session-flow:headed
npm run session-flow:email
```

## Important

Jenkins reads code from **GitHub**, not only your local folder.  
Push `Jenkinsfile.session-flow` + `tests/stagelearn/session-flow.spec.js` + `scripts/session-flow/*` before the first Jenkins build.
