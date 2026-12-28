# IRCTC Seat Availability Finder

Local Windows app that takes a From and To station, then checks each of the next 30 calendar days through a visible IRCTC session and displays available train classes.

## Run

From the repository root:

```powershell
npm run irctc:finder
```

Or double-click `Start-IRCTC-Seat-Finder.bat` in File Explorer.

Open `http://127.0.0.1:3030`. A Chrome window opens for the IRCTC search. If IRCTC displays a CAPTCHA or other verification, complete it in that window. The tool deliberately does not attempt to defeat it.

## Notes

- Uses the official `https://www.irctc.co.in/nget/train-search` page; it does not log in, book tickets, or handle payment.
- Search availability is live and can change at any time.
- IRCTC can change its UI or rate-limit automated search. In that case the app shows the affected date and continues to the next one.
- The app is single-search at a time to avoid generating concurrent load against IRCTC.

## Optional headless mode

Only use this where no manual verification is required:

```powershell
$env:IRCTC_HEADLESS='true'; npm run irctc:finder
```
