# Jenkins: CRM Sale → Stagelearn Order CI (new job)

Separate pipeline that runs the end-to-end flow:

1. DEVCRM Call Lead → SALE → packages → shipping  
2. Stagelearn Subscription Requests → Create Order  
3. Publishes Playwright HTML + JUnit report  
4. Emails the report ZIP after every build completes  

## Create the job (new)

1. Jenkins → **New Item**
2. Name: `ClassMonitor-CRM-Order-CI`
3. Type: **Pipeline** → OK
4. Pipeline section:
   - Definition: **Pipeline script from SCM**
   - SCM: **Git**
   - Repository URL: `https://github.com/Shubham-Tiwari-QA/Playwright-CI-CD.git`
   - Branch Specifier: `*/feature/crm-sale-to-stagelearn-order`  
     (switch to `*/main` after this branch is merged)
   - **Script Path:** `Jenkinsfile.crm-order`
5. Save

Optional: under **Build with Parameters** after first load you can change:

| Parameter | Default | Purpose |
| --- | --- | --- |
| `CRM_ORDER_EMAIL_TO` | `shubham@classmonitor.com` | Report inbox |
| `CRM_ORDER_GIT_BRANCH` | `feature/crm-sale-to-stagelearn-order` | Branch to checkout |

## Secrets / .env

Jenkins copies secrets from the local machine file (not from Git):

```text
E:\ClassMonitor-Automation\.env
```

Required keys (same as local run):

- `DEVCRM_LOGIN_EMAIL` / `DEVCRM_LOGIN_PASSWORD`
- `DEVCRM_LEAD_PHONE` (must exist in CRM My Leads)
- `STAGELEARN_ADMIN_EMAIL` / `STAGELEARN_ADMIN_PASSWORD`
- `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `EMAIL_FROM` (for mail)

Chrome channel is forced (`PLAYWRIGHT_CHANNEL=chrome`) so missing Playwright Chromium does not break the job.

## First run

1. Open `ClassMonitor-CRM-Order-CI`
2. **Build with Parameters** → confirm email → **Build**
3. After finish check:

| Where | What |
| --- | --- |
| Console | Total / Passed / Failed block |
| **Test Result** | JUnit case |
| **CRM Order Playwright HTML Report** | Screenshots / steps |
| Artifacts | `playwright-report-crm-order.zip`, `crm-order-verified-links.xls` (Excel), CSV, summary |
| Inbox | Status + **verified links table** + Excel sheet + HTML ZIP |

### Excel verification sheet

After every build, `reports/crm-order-verified-links.xls` lists:

| Column | Meaning |
| --- | --- |
| LinkOrPage | What was checked (login, My Leads, Create Order, …) |
| URL | Link / path |
| Status | PASS / FAIL / SKIP / NOT RUN |
| TestCase | Matching Playwright test title |

Open the `.xls` in Excel. Same file is emailed as attachment.

## What the report counts

`npm run test:crm-order` runs `tests/crm-order/`:

| Suite | Cases (approx.) |
| --- | --- |
| Env / config smoke | 7 |
| CRM → Stagelearn serial flow | 10 |
| **Total on green run** | **~17** |

## Local equivalent

```powershell
cd E:\ClassMonitor-Automation
npm run test:crm-order:headed
npm run crm-order:email
```
