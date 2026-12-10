# JOB-READER (Chrome Extension)

**Job Reader via LinkedIn using specific hashtags** — a Manifest V3 Chrome Extension that scans LinkedIn past-week posts sequentially across Gujarat cities and Remote/Contract hashtags, stores cards locally in Chrome, summarizes with Gemini Flash 1-by-1, and filters top matching jobs.

## Features
- **Hashtags & Stacks:** `#SuratJobs`, `#SuratJob`, `#AhmedabadJobs`, `#GandhinagarJobs`, `#GujaratJobs`, `#VadodaraJobs`, `#LaravelDeveloper`, `#PHPDeveloper`, `#PHPJobs`, `#ITJobs`, `#Hiring`, `#FullStackDeveloper`, `#TechHiring`, `#WebDeveloper`, `#RemoteJobs`, `#ContractHiring`, `#NodeJS`, `#ExpressJS`.
- **1-by-1 Result Crawler:** Isolates single posts, enforces the mandatory `Hiring` keyword, and resolves direct LinkedIn post links (`/feed/update/urn:li:activity:.../`).
- **Local Dashboard (`dashboard.html`):** Latest-fetched-first sorting, **2–4 yrs Exp** filter, **✨ AI Find 2–4 Jobs**, and persistent **✓ Applied** tracking (applied jobs never repeat).

## Load in Chrome
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select `E:\JOB-READER\chrome-extension`.
3. Sign into LinkedIn in Chrome, open the extension icon, and click **Auto-Scan All 4 Cities** or **Scan Current Open LinkedIn Tab Only**.

## Run Tests
```powershell
npm.cmd test
```
