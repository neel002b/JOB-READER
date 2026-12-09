import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { crawlLinkedInJobs } from './linkedinFetcher.js';
import {
  computeIsNew,
  DAILY_SLOTS,
  getNextScheduledRun,
  mergeCrawledJobs,
} from './scheduleHelpers.js';

export { DAILY_SLOTS, getNextScheduledRun, computeIsNew, mergeCrawledJobs };

const DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const CRAWLED_FILE = path.join(DATA_DIR, 'crawled-jobs.json');
const HISTORY_FILE = path.join(DATA_DIR, 'crawl-history.json');

function readJson(filePath, fallback) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify(fallback, null, 2), 'utf8');
    return fallback;
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, data) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

export function getStoredJobs() {
  const store = readJson(CRAWLED_FILE, { jobsById: {} });
  const nowMs = Date.now();
  return Object.values(store.jobsById || {}).map((job) => ({
    ...job,
    isNew: computeIsNew(job, nowMs),
  }));
}

export function getScheduleState() {
  const history = readJson(HISTORY_FILE, {
    enabled: true,
    lastRunAt: null,
    lastTrigger: null,
    lastNewCount: 0,
    runs: [],
  });
  const next = getNextScheduledRun();
  return {
    enabled: history.enabled !== false,
    slots: DAILY_SLOTS.map((s) => s.label),
    nextRunAt: next.date.toISOString(),
    nextRunLabel: next.label,
    lastRunAt: history.lastRunAt,
    lastTrigger: history.lastTrigger,
    lastNewCount: history.lastNewCount || 0,
    runs: history.runs || [],
  };
}

export function setScheduleEnabled(enabled) {
  const history = readJson(HISTORY_FILE, {
    enabled: true,
    lastRunAt: null,
    lastTrigger: null,
    lastNewCount: 0,
    runs: [],
  });
  history.enabled = Boolean(enabled);
  writeJson(HISTORY_FILE, history);
  return getScheduleState();
}

export function markAllJobsSeen() {
  const store = readJson(CRAWLED_FILE, { jobsById: {} });
  for (const id of Object.keys(store.jobsById || {})) {
    store.jobsById[id].dismissedNew = true;
  }
  writeJson(CRAWLED_FILE, store);
  return getStoredJobs();
}

export function markJobSeen(jobId) {
  const store = readJson(CRAWLED_FILE, { jobsById: {} });
  if (store.jobsById?.[jobId]) {
    store.jobsById[jobId].dismissedNew = true;
    writeJson(CRAWLED_FILE, store);
  }
}

let activeCrawlPromise = null;

export async function runCrawlAndTrack({
  trigger = 'Manual',
  includeRemoteIndia = false,
  forceRefresh = false,
} = {}) {
  // If we already have stored jobs and caller didn't forceRefresh, return stored jobs quickly
  const existingStore = readJson(CRAWLED_FILE, { jobsById: {} });
  const hasStored = Object.keys(existingStore.jobsById || {}).length > 0;
  if (!forceRefresh && hasStored && !includeRemoteIndia) {
    return {
      jobs: getStoredJobs(),
      newlyDiscoveredCount: 0,
      sources: [{ name: 'LinkedIn Cached + Tracked Store', ok: true, count: Object.keys(existingStore.jobsById).length }],
      fetchedAt: readJson(HISTORY_FILE, {}).lastRunAt || new Date().toISOString(),
      fromCache: true,
    };
  }

  if (activeCrawlPromise) return activeCrawlPromise;

  activeCrawlPromise = (async () => {
    try {
      const feed = await crawlLinkedInJobs({ includeRemoteIndia, forceRefresh: true });
      const nowIso = new Date().toISOString();
      const store = readJson(CRAWLED_FILE, { jobsById: {} });
      const { nextMap, newlyDiscovered } = mergeCrawledJobs(
        store.jobsById || {},
        feed.jobs || [],
        trigger,
        nowIso
      );

      writeJson(CRAWLED_FILE, { jobsById: nextMap });

      const history = readJson(HISTORY_FILE, {
        enabled: true,
        lastRunAt: null,
        lastTrigger: null,
        lastNewCount: 0,
        runs: [],
      });

      const runEntry = {
        id: `run-${Date.now()}`,
        at: nowIso,
        trigger,
        crawledCount: feed.jobs?.length || 0,
        totalTracked: Object.keys(nextMap).length,
        newCount: newlyDiscovered.length,
        newJobTitles: newlyDiscovered.slice(0, 5).map((j) => `${j.title} (${j.company})`),
        requestsOk: feed.sources?.[0]?.requestsOk ?? 0,
        requestsFailed: feed.sources?.[0]?.requestsFailed ?? 0,
      };

      history.lastRunAt = nowIso;
      history.lastTrigger = trigger;
      history.lastNewCount = newlyDiscovered.length;
      history.runs = [runEntry, ...(history.runs || [])].slice(0, 20);
      writeJson(HISTORY_FILE, history);

      return {
        jobs: getStoredJobs(),
        newlyDiscoveredCount: newlyDiscovered.length,
        sources: feed.sources,
        fetchedAt: nowIso,
        fromCache: false,
      };
    } finally {
      activeCrawlPromise = null;
    }
  })();

  return activeCrawlPromise;
}

let timerHandle = null;

export function startDailyScheduler() {
  if (timerHandle) clearTimeout(timerHandle);

  const scheduleNext = () => {
    const next = getNextScheduledRun();
    const delayMs = Math.max(1000, next.date.getTime() - Date.now());
    // Cap timeout at 24h safely; re-arm if longer
    const waitMs = Math.min(delayMs, 24 * 60 * 60 * 1000);

    timerHandle = setTimeout(async () => {
      const state = getScheduleState();
      if (state.enabled && Math.abs(Date.now() - next.date.getTime()) < 90_000) {
        try {
          const res = await runCrawlAndTrack({
            trigger: `Scheduled ${next.label}`,
            forceRefresh: true,
          });
          console.log(
            `[Scheduler] ${next.label} crawl completed: ${res.newlyDiscoveredCount} new jobs found.`
          );
        } catch (err) {
          console.error(`[Scheduler] ${next.label} crawl failed:`, err.message);
        }
      }
      scheduleNext();
    }, waitMs);
  };

  scheduleNext();
  const next = getNextScheduledRun();
  console.log(
    `[Scheduler] Daily LinkedIn auto-crawl armed for 10:00 AM, 7:00 PM, 9:00 PM (Next: ${next.label} at ${next.date.toLocaleTimeString()})`
  );
}
