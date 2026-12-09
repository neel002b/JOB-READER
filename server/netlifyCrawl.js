import { crawlLinkedInJobs } from './linkedinFetcher.js';
import {
  computeIsNew,
  DAILY_SLOTS,
  getNextScheduledRun,
  mergeCrawledJobs,
} from './scheduleHelpers.js';
import { readBlobJson, writeBlobJson } from './netlifyStore.js';

export const BLOB_KEYS = {
  CRAWLED: 'crawled-jobs',
  HISTORY: 'crawl-history',
  APPLICATIONS: 'applications',
  POSTS: 'linkedin-posts',
  QUEUE: 'post-queue',
};

const DEFAULT_HISTORY = {
  enabled: true,
  lastRunAt: null,
  lastTrigger: null,
  lastNewCount: 0,
  runs: [],
};

export async function getBlobScheduleState() {
  const history = await readBlobJson(BLOB_KEYS.HISTORY, DEFAULT_HISTORY);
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

export async function getBlobStoredJobs() {
  const store = await readBlobJson(BLOB_KEYS.CRAWLED, { jobsById: {} });
  const nowMs = Date.now();
  return Object.values(store.jobsById || {}).map((job) => ({
    ...job,
    isNew: computeIsNew(job, nowMs),
  }));
}

export async function runBlobCrawlAndTrack({
  trigger = 'Manual',
  includeRemoteIndia = false,
  forceRefresh = false,
  respectScheduleToggle = false,
} = {}) {
  const history = await readBlobJson(BLOB_KEYS.HISTORY, DEFAULT_HISTORY);
  if (respectScheduleToggle && history.enabled === false) {
    return { skipped: true, jobs: await getBlobStoredJobs(), newlyDiscoveredCount: 0 };
  }

  const existingStore = await readBlobJson(BLOB_KEYS.CRAWLED, { jobsById: {} });
  const hasStored = Object.keys(existingStore.jobsById || {}).length > 0;

  if (!forceRefresh && hasStored && !includeRemoteIndia) {
    return {
      jobs: await getBlobStoredJobs(),
      newlyDiscoveredCount: 0,
      sources: [
        {
          name: 'LinkedIn Cached + Tracked Store',
          ok: true,
          count: Object.keys(existingStore.jobsById).length,
        },
      ],
      fetchedAt: history.lastRunAt || new Date().toISOString(),
      fromCache: true,
    };
  }

  const feed = await crawlLinkedInJobs({ includeRemoteIndia, forceRefresh: true });
  const nowIso = new Date().toISOString();
  const { nextMap, newlyDiscovered } = mergeCrawledJobs(
    existingStore.jobsById || {},
    feed.jobs || [],
    trigger,
    nowIso
  );

  await writeBlobJson(BLOB_KEYS.CRAWLED, { jobsById: nextMap });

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

  const nextHistory = {
    ...history,
    lastRunAt: nowIso,
    lastTrigger: trigger,
    lastNewCount: newlyDiscovered.length,
    runs: [runEntry, ...(history.runs || [])].slice(0, 20),
  };
  await writeBlobJson(BLOB_KEYS.HISTORY, nextHistory);

  return {
    jobs: await getBlobStoredJobs(),
    newlyDiscoveredCount: newlyDiscovered.length,
    sources: feed.sources,
    fetchedAt: nowIso,
    fromCache: false,
  };
}
