# Jenkins: ClassMonitor Subscription Flow CI (new job)

Separate pipeline for **Buy Offline → Create Batch → Assign Teacher**.

After every build, status email goes out (Passed/Failed + phone/package + HTML report ZIP).

## Create the job

1. Jenkins → **New Item**
2. Name: `ClassMonitor-Subscription-Flow-CI`
3. Type: **Pipeline** → OK
4. Pipeline section:
   - Definition: **Pipeline script from SCM**
   - SCM: **Git**
   - Repository URL: `https://github.com/Shubham-Tiwari-QA/Playwright-CI-CD.git`
   - Branch: `*/feature/subscription-flow-e2e` (or `*/main` after merge)
   - **Script Path:** `Jenkinsfile.subscription-flow`
5. Save

Optional: import `jenkins-job-configs/ClassMonitor-Subscription-Flow-CI.config.xml` via Jenkins job config if you use XML restore.

## Parameters (Build with Parameters)

| Parameter | Default | Meaning |
| --- | --- | --- |
| `SUB_FLOW_EMAIL_TO` | `shubham@classmonitor.com` | Status email recipient |
| `SUB_FLOW_GIT_BRANCH` | `feature/subscription-flow-e2e` | Branch to build |
| `FLOW_PHONE` | empty | Override phone for this run (else `.env`) |
| `FLOW_PACKAGE` | empty | Override package for this run (else `.env`) |

## Secrets

Jenkins copies `E:\ClassMonitor-Automation\.env` into the job workspace (same pattern as CRM-order). Keep Stagelearn login + SMTP there. Do not commit `.env`.

## What the email contains

- **Status** (SUCCESS / FAILURE)
- Phone + Package
- Total / Passed / Failed
- Build time (IST)
- Attachment: `playwright-report-subscription-flow.zip`
- Attachment: `subscription-flow-execution-summary.txt`

Nodemailer is preferred; if it fails, Jenkins `emailext` is the fallback.

## First run

1. Open `ClassMonitor-Subscription-Flow-CI`
2. **Build with Parameters** → set phone/package if needed → Build
3. Check console summary block + inbox for status mail
4. Build → **Subscription Flow Playwright HTML Report**

## Local check

```powershell
cd E:\ClassMonitor-Automation
npm run test:subscription-flow
# after a Jenkins-like report folder exists:
$env:PLAYWRIGHT_HTML_REPORT='playwright-report-subscription-flow'
npm run subscription-flow:email
```

Readable flow docs: `docs/SUBSCRIPTION_FLOW.md`
