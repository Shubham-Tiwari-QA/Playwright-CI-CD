# Subscription E2E flow (Buy → Batch → Teacher)

Automates the Stagelearn admin path for a **new offline 1-1 subscription**: buy the package, create a live-class batch, then assign a free teacher.

You normally change only **phone** and **package** in `.env`. Everything else is editable too.

## What it does (step by step)

```text
1. Login          Stagelearn admin (STAGELEARN_ADMIN_*)
2. Buy Offline    Extras → Buy Offline W/O OTP
                  validate mobile → parent/student → pick package → ship → pay
3. Create Batch   Live Class → Subscriptions → Create Batch for that phone+package
                  pick first track → set start date + time slot → save without teacher
4. Assign Teacher Available Teachers → pick a free slot/teacher → teacherUpdate API
                  assert batch shows the teacher (ACTIVE, no “Assign Teacher”)
```

| Step | Page object | Spec |
| --- | --- | --- |
| Buy Offline | `pages/BuyOfflinePage.js` | also `tests/stagelearn/buy-offline.spec.js` |
| Create Batch | `pages/CreateBatchPage.js` | part of full flow |
| Assign Teacher | `pages/AssignTeacherPage.js` | also `tests/stagelearn/assign-teacher.spec.js` |
| Full chain | config `test-data/subscriptionFlow.js` | `tests/stagelearn/subscription-flow.spec.js` |

## How to run

```powershell
copy .env.example .env   # first time only
# edit FLOW_PHONE + FLOW_PACKAGE (and any other fields)
npm run test:subscription-flow:headed
```

Headless:

```powershell
npm run test:subscription-flow
```

Standalone pieces:

```powershell
npm run test:buy-offline:headed
npm run test:assign-teacher:headed
```

## Editable `.env` knobs

### Required each run

| Key | Example | Used for |
| --- | --- | --- |
| `FLOW_PHONE` | `8556007799` | Buy Offline mobile + subscription search |
| `FLOW_PACKAGE` | `Public Speaking - 30 Sessions` | Package card + batch row match |

Use a package that has **tracks** on Create Batch (Public Speaking works; Mental Math often has empty tracks).

### Buy Offline form

| Key | Meaning |
| --- | --- |
| `BUY_OFFLINE_USER_NAME` | Parent name |
| `BUY_OFFLINE_USER_EMAIL` | Parent email |
| `BUY_OFFLINE_LOCATION` | Location |
| `BUY_OFFLINE_REFERRED_BY` | Referred by |
| `BUY_OFFLINE_STUDENT_NAME` | Child name |
| `BUY_OFFLINE_STUDENT_CLASS` | Class chip (e.g. `Class 1`) |
| `BUY_OFFLINE_PACKAGE_FILTER` | Package tab filter (`Live Classes`) |
| `BUY_OFFLINE_AMOUNT` | Offline payment amount |
| `BUY_OFFLINE_AGENT_VALUE` | CRM agent select value |

Login uses `STAGELEARN_ADMIN_EMAIL` / `STAGELEARN_ADMIN_PASSWORD`.

### Create Batch

| Key | Meaning |
| --- | --- |
| `FLOW_START_DATE` | Batch start date (`YYYY-MM-DD`) |
| `FLOW_BATCH_REMARK` | Remark on the batch |
| `FLOW_TRACK_ID` | Optional fixed track id (otherwise first track) |
| `FLOW_PACKAGE_ID` | Optional package id (otherwise resolved from name) |
| `FLOW_SKIP_BUY` | `1` = skip buy; only create batch + assign |

### Teacher slot preference

| Key | Meaning |
| --- | --- |
| `ASSIGN_TEACHER_DAY_INDEX` | Preferred day (`0` = Monday … `6` = Sunday) |
| `ASSIGN_TEACHER_TIME` | Preferred 24h time (`15:30`) |
| `ASSIGN_TEACHER_TIME_LABEL` | Label form (`3:30 PM`) |
| `ASSIGN_TEACHER_FALLBACK_ID` | Teacher id if Available Teachers is empty |
| `ASSIGN_TEACHER_FALLBACK_NAME` | Name hint for assert |

If a free teacher exists on another day/time, the flow **uses that slot** for Create Batch so assign succeeds.

## Behaviour notes

- **Save without teacher** is always checked on Create Batch; assignment is a separate API call (`/learn/admin/live_class/teacherUpdate`), same as admin Save.
- Create Batch slot selects use **24h values** (`15:30`), not only AM/PM labels.
- If the subscription already has a batch, Create Batch is skipped and assign runs on the pending row.
- `.env` is gitignored — never commit real passwords.

## Jenkins (status email)

New job: **ClassMonitor-Subscription-Flow-CI**

- Script path: `Jenkinsfile.subscription-flow`
- Setup steps: `docs/qa/JENKINS-SUBSCRIPTION-FLOW.md`
- After every build: email with **SUCCESS/FAILURE**, phone, package, pass counts, HTML report ZIP
- Recipient parameter: `SUB_FLOW_EMAIL_TO` (default `shubham@classmonitor.com`)

## File map

```text
test-data/subscriptionFlow.js          # loads all FLOW_* / BUY_OFFLINE_* knobs
pages/BuyOfflinePage.js                # Buy Offline W/O OTP UI
pages/CreateBatchPage.js               # Subscriptions → Create Batch
pages/AssignTeacherPage.js             # Available Teachers + teacherUpdate
tests/stagelearn/subscription-flow.spec.js
Jenkinsfile.subscription-flow          # Jenkins CI + status email
scripts/subscription-flow/send-report-email.js
docs/qa/JENKINS-SUBSCRIPTION-FLOW.md
.env.example                           # copy → .env and edit
```
