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
| `SUB_FLOW_SEND_EMAIL` | **false** | Mail ON only when true. Auto poll/cron stays silent. Local button already mails on Run. |

## Secrets

Jenkins copies `E:\ClassMonitor-Automation\.env` into the job workspace (same pattern as CRM-order). Keep Stagelearn login + SMTP there. Do not commit `.env`.

## What the email contains

- **Default: no Jenkins email** on auto SUCCESS/FAILURE (`SUB_FLOW_SEND_EMAIL=false`)
- Mail only when you Run the local button (subject: `Subscription Flow (Local Button) - …`) or manually build with `SUB_FLOW_SEND_EMAIL=true`
- **ABORTED / NOT_BUILT** pe mail nahi jati
- Phone + Package, Total / Passed / Failed, IST time, HTML ZIP + summary attachments

Nodemailer is preferred; if it fails, Jenkins `emailext` is the fallback.

## Auto-run when new code is pushed (required setup)

`Jenkinsfile.subscription-flow` already polls Git every ~5 minutes (`pollSCM`). Jab branch pe naya commit aata hai, job khud start hoti hai.

### Tumhe yeh zaroori hai

| Cheez | Status / kya karna |
| --- | --- |
| GitHub pe code push | Branch: `feature/subscription-flow-e2e` (ya job me jo branch set hai) |
| Jenkins job | `ClassMonitor-Subscription-Flow-CI` exist + Script Path = `Jenkinsfile.subscription-flow` |
| Job branch match | Configure → Branch Specifier = `*/feature/subscription-flow-e2e` (same as push) |
| Local secrets | `E:\ClassMonitor-Automation\.env` me Stagelearn + SMTP (Jenkins copy karta hai) |
| Jenkins running | Windows service `Jenkins` ON (`http://localhost:8080`) |
| Email | Parameter `SUB_FLOW_EMAIL_TO` (default already set) |

### Job UI me ek baar check

1. Jenkins → `ClassMonitor-Subscription-Flow-CI` → **Configure**
2. **Build Triggers** → **Poll SCM** checked (Jenkinsfile se bhi aata hai)
3. Branch = wohi jahan tum push karte ho
4. Save

### Important on this PC (why push sometimes does not auto-start)

Jenkins controller Git **Poll SCM** often fails with Java SSL (`PKIX path building failed`) when talking to GitHub. Build checkout still works (pipeline uses system Git + `schannel`).

So after a push, if the job does not start by itself within ~5–10 min:

1. Open `ClassMonitor-Subscription-Flow-CI` → **Build with Parameters** → **Build**
2. Or wait for the **cron backup** (`H/30`) — every ~30 min Jenkins still runs the job

Instant GitHub webhook needs a public Jenkins URL (localhost pe possible nahi).

### Har push pe kya automatic hota hai

1. Naya commit detect  
2. Checkout → `npm ci` → `.env` copy  
3. Buy Offline → Create Batch → Assign Teacher  
4. Status email + HTML report ZIP  

Phone/package change: pehle `.env` me `FLOW_PHONE` / `FLOW_PACKAGE` edit karo (ya Build with Parameters).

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
