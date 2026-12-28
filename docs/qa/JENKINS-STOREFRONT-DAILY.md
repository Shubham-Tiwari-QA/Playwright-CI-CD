# Jenkins: ClassMonitor daily site visit (separate job)

This is a **separate pipeline** from the teacher/demo job. It only opens `https://classmonitor.com` pages once a day and publishes the Playwright HTML report.

## Pages checked

| Page | URL |
| --- | --- |
| Home | `/` |
| Login | `/login` |
| Playgroup Learning Kit | `/playgroup` |
| Nursery Learning Kit | `/nursery` |
| Grammar Live Classes | `/grammar-live-class` |
| Hindi Live Classes | `/hindi-live-class` |

No OTP submit. No purchase. Visit + page-load check only.

## Create the job

1. Jenkins → **New Item**
2. Name: `ClassMonitor-Daily-Site-Visit`
3. Type: **Pipeline** → OK
4. Pipeline section:
   - Definition: **Pipeline script from SCM**
   - SCM: **Git**
   - Repository URL: `https://github.com/Shubham-Tiwari-QA/Playwright-CI-CD.git`
   - Branch: `*/main`
   - **Script Path:** `Jenkinsfile.storefront`
5. Save

`Jenkinsfile.storefront` already has:

```text
triggers { cron('H 9 * * *') }
```

That runs once a day on the Jenkins controller clock (around 9 AM). Change the hour in the file if you need a different time.

## First run

1. Open `ClassMonitor-Daily-Site-Visit`
2. Click **Build Now**
3. After finish, check pass count in these places:

| Where | What you see |
| --- | --- |
| Build console | `Total / Passed / Failed / Skipped` block |
| Build → **Test Result** | JUnit list of each test case (pass/fail) |
| Build → **Storefront Playwright HTML Report** | Playwright HTML report with screenshots |
| Artifacts → `reports/storefront-execution-summary.txt` | Text summary: Total, Passed, Failed |

Expected daily count: **6 tests** (Home, Login, Playgroup, Nursery, Grammar live, Hindi live).

## Email on build complete

After every build, Jenkins emails:

- Status, Total / Passed / Failed / Pass %
- Links to Test Result + HTML Report
- Attachment: `playwright-report-storefront.zip` (full Playwright HTML report)
- Attachment: `storefront-execution-summary.txt`

Recipient: job parameter `SF_EMAIL_TO` (default `shubham@classmonitor.com`). Change it under **Configure** or **Build with Parameters**.

## Local run

```powershell
cd E:\ClassMonitor-Automation
npm run test:storefront
npx playwright show-report playwright-report
```

Jenkins writes reports under `playwright-report-storefront/`.
