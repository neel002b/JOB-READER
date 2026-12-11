# JOB-READER (Chrome Extension)

**Job Reader via LinkedIn using resume-driven search** — a Manifest V3 Chrome Extension that builds a structured profile from your resume, scans LinkedIn past-week posts across your preferred cities and remote India, batches AI summarization with Gemini Flash, scores cards against your profile, and prevents duplicate or applied jobs from repeating.

## Features
- **Resume Profile Builder (`popup.html`):** Paste your resume once and click **Build Profile with Gemini** to store structured `{ name, totalYearsExp, skills, primaryStack, secondaryStack, roleTitles, preferredCities, remoteOk, minSalary, avoidKeywords }` locally in `chrome.storage.local`. Search queries are generated dynamically from your profile (including Full Stack, React, Inertia, and Laravel + React variants), with clean fallback defaults if no profile is set.
- **Low-False-Negative Crawler (`content.js` + `shared.js`):** Uses regex only to reject job seekers (`#OpenToWork`, `"looking for a job"`), avoided keywords, and clearly unrelated roles. Accepts `hiring`, `vacancy`, `opening`, `requirement`, `looking for`, `recruiting`, `walk-in`, `urgent`, `send cv/resume`, and `apply`, plus flyer-image posts of any caption length. Reports skip diagnostics (`Checked X: Y matched, ...`) and flags layout changes.
- **Cost-Saving Batch AI & `chrome.alarms` (`background.js`):** Only downloads flyer images when text is short (`< 120` chars) or lacks job details, batches up to `5` text-only posts per Gemini call (keeping images as single calls), resets stuck `processing` items on worker startup, and uses `chrome.alarms` instead of long `sleep()` loops.
- **Match Scoring & Local Dashboard (`dashboard.html`):** Gemini scores every summarized card (`0–100` `matchScore`, `matchReasons`, `missingSkills`, `experienceMin`/`experienceMax`, `workMode`) and computes real `postedAt` from `postedAge` (`3d`, `5h`) separately from `fetchedAt`. Sorts by `matchScore` by default, keeps unspecified experience visible, deduplicates by email/description/`orgrole` (including title+exp so different openings at one company stay separate), and persists `appliedKeys` + JSON Export/Import backup.
- **Safer Scraping:** Random delays (`1.5–4s`), configurable daily query cap (default `25`/day), and automatic stop on LinkedIn login/checkpoint pages.

## Load in Chrome
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select `E:\JOB-READER\chrome-extension`.
3. Paste your Gemini API key and resume in the extension popup, click **Build Profile with Gemini**, sign into LinkedIn in Chrome, and run a scan.

## Run Tests
```powershell
npm.cmd test
```
