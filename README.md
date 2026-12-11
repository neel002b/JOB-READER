# JOB-READER (Chrome Extension)

**Job Reader via LinkedIn using resume-driven search** — a Manifest V3 Chrome Extension that builds a structured profile from your resume, catches fresh LinkedIn hiring posts (default **past 24h**, plus **Deep scan (past week)**), batches AI summarization with Gemini Flash, extracts HR contact cues, and gives you **zero-AI fast-apply drafts** (Gmail, `mailto:`, external forms, and LinkedIn DM).

## Features
- **Resume Profile Builder (`popup.html`):** Paste your resume once and click **Build Profile with Gemini** to store structured `{ name, totalYearsExp, skills, primaryStack, secondaryStack, roleTitles, preferredCities, remoteOk, minSalary, phone, noticePeriod, avoidKeywords }` locally in `chrome.storage.local`.
- **Past-24h Default + Scheduled Auto-Scan (`popup.html` + `background.js`):** Choose **Past 24h** or **Past week** in the popup (or click **Deep Scan (Past week)**). Auto-scan opens a dedicated background tab (`active: false`), closes it when done, scales the daily query cap so a full scan always fits, runs on an optional `3x/day` or `4x/day` `chrome.alarms` schedule (off by default) capped by a **max-scans-per-day** limit (default `4`), updates the extension badge with new `matchScore >= 70` jobs, and fires a desktop notification for the top match.
- **Low-False-Negative Crawler & Contact Extraction (`content.js` + `shared.js`):** Rejects job seekers (`#OpenToWork`, `"looking for a job"`), `avoidKeywords` on the first line/title (ignoring `python`, `java`, `.net`), and unrelated roles while accepting `hiring`, `vacancy`, `opening`, `requirement`, `looking for`, `recruiting`, `walk-in`, `urgent`, `send cv/resume`, `apply`, and flyer-image posts. Extracts `authorUrl`, emails, `+91`/WhatsApp numbers, Google/Typeform/Airtable forms, `"DM me"`, and `"comment your email"` cues.
- **Cost-Saving Batch AI (`background.js`):** Only downloads flyer images when text is short (`< 120` chars) or lacks job details, batches up to `5` text-only posts per Gemini call (`maxOutputTokens: 5000`, `25`-word summary cap), retries non-429 errors/missing items up to `3` times (`Retry Failed` button in popup), resets stuck `processing` items on worker startup, and uses `chrome.alarms` for 429 retry/resumption.
- **Fast-Apply Dashboard (`dashboard.html`):** Sorts **newest first, then matchScore**, adds an **Only last 24h** filter, highlights `<6h` posts, and provides zero-AI **Apply by Email** (Gmail compose + `mailto:` when email exists), **Copy DM** (when no email exists), **Apply Link**, optional **Improve with AI** (1 call only when clicked), and `new` / `applied` / `follow-up` (with date) / `skipped` states so applied/skipped jobs never repeat.

## Load in Chrome
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select `E:\JOB-READER\chrome-extension`.
3. Paste your Gemini API key and resume in the extension popup, click **Build Profile with Gemini**, sign into LinkedIn in Chrome, and run a scan.

## Run Tests
```powershell
npm.cmd test
```
