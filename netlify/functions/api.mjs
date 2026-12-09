import { createRequire } from 'module';
import { GUJARAT_CITIES, TARGET_QUERIES } from '../../server/linkedinFetcher.js';
import { LINKEDIN_POST_SEARCH_LINKS, parseLinkedInPostsInput } from '../../server/postsParser.js';
import {
  generateApplicationNote,
  parseResumeText,
  scoreJobAgainstProfile,
} from '../../server/matcher.js';
import {
  BLOB_KEYS,
  getBlobScheduleState,
  getBlobStoredJobs,
  runBlobCrawlAndTrack,
} from '../../server/netlifyCrawl.js';
import { readBlobJson, writeBlobJson } from '../../server/netlifyStore.js';
import {
  enqueuePostsPayload,
  importSummarizedCards,
  processNextQueueItem,
  sanitizeQueueForClient,
  scoreStoredPosts,
} from '../../server/postQueue.js';
import { DEFAULT_RESUME_TEXT } from '../../src/data/defaultResume.js';

const require = createRequire(import.meta.url);
let cachedPdfParse = null;
function getPdfParser() {
  if (!cachedPdfParse) {
    cachedPdfParse = require('pdf-parse/lib/pdf-parse.js');
  }
  return cachedPdfParse;
}

export default async (req) => {
  const url = new URL(req.url);
  const path = url.pathname;
  const method = req.method.toUpperCase();

  try {
    if (path === '/api/health' && method === 'GET') {
      return Response.json({ ok: true, runtime: 'netlify', timestamp: new Date().toISOString() });
    }

    if (path === '/api/resume/parse' && method === 'POST') {
      let text = '';
      const contentType = req.headers.get('content-type') || '';
      if (contentType.includes('multipart/form-data')) {
        const form = await req.formData();
        const file = form.get('file');
        const resumeField = form.get('resumeText');
        if (typeof resumeField === 'string') text = resumeField;
        if (file && typeof file.arrayBuffer === 'function') {
          const buf = Buffer.from(await file.arrayBuffer());
          const name = (file.name || '').toLowerCase();
          if (file.type === 'application/pdf' || name.endsWith('.pdf')) {
            const parsedPdf = await getPdfParser()(buf);
            text = parsedPdf.text || '';
          } else {
            text = buf.toString('utf8');
          }
        }
      } else {
        const body = await req.json();
        text = body?.resumeText || '';
      }

      if (!text.trim()) {
        return Response.json({ error: 'Resume text or PDF file is required.' }, { status: 400 });
      }
      return Response.json({ profile: parseResumeText(text) });
    }

    if (path === '/api/jobs/match' && method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const resumeText = (body?.resumeText || DEFAULT_RESUME_TEXT).trim();
      const forceRefresh = Boolean(body?.forceRefresh);
      const includeRemoteIndia = Boolean(body?.includeRemoteIndia);
      const experienceOverride = body?.experienceYears;

      const profile = parseResumeText(resumeText);
      if (typeof experienceOverride === 'number' && !Number.isNaN(experienceOverride)) {
        profile.experienceYears = experienceOverride;
      }

      const feed = await runBlobCrawlAndTrack({
        trigger: forceRefresh ? 'Manual Re-Crawl' : 'Initial Load',
        includeRemoteIndia,
        forceRefresh,
      });

      const scoredJobs = feed.jobs
        .map((job) => scoreJobAgainstProfile(job, profile))
        .sort((a, b) => {
          if (Boolean(a.isNew) !== Boolean(b.isNew)) return a.isNew ? -1 : 1;
          return b.match.score - a.match.score;
        });

      return Response.json({
        profile,
        jobs: scoredJobs,
        sources: feed.sources,
        newlyDiscoveredCount: feed.newlyDiscoveredCount || 0,
        schedule: await getBlobScheduleState(),
        cityLinks: GUJARAT_CITIES,
        targetQueries: TARGET_QUERIES,
        postSearchLinks: LINKEDIN_POST_SEARCH_LINKS,
        fetchedAt: feed.fetchedAt,
        fromCache: feed.fromCache,
        summary: {
          totalMatched: scoredJobs.length,
          newCount: scoredJobs.filter((j) => j.isNew).length,
          strongMatches: scoredJobs.filter((j) => j.match.score >= 80).length,
          laravelCount: scoredJobs.filter((j) => (j.targetStacks || []).includes('PHP Laravel'))
            .length,
          aiCount: scoredJobs.filter(
            (j) =>
              (j.targetStacks || []).includes('PHP AI') ||
              (j.targetStacks || []).includes('Laravel AI')
          ).length,
          reactCount: scoredJobs.filter((j) => (j.targetStacks || []).includes('Laravel React'))
            .length,
        },
      });
    }

    if (path === '/api/schedule' && method === 'GET') {
      return Response.json({ schedule: await getBlobScheduleState() });
    }

    if (path === '/api/schedule/toggle' && method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const history = await readBlobJson(BLOB_KEYS.HISTORY, {
        enabled: true,
        lastRunAt: null,
        lastTrigger: null,
        lastNewCount: 0,
        runs: [],
      });
      history.enabled = Boolean(body?.enabled);
      await writeBlobJson(BLOB_KEYS.HISTORY, history);
      return Response.json({ schedule: await getBlobScheduleState() });
    }

    if (path === '/api/jobs/mark-seen' && method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const store = await readBlobJson(BLOB_KEYS.CRAWLED, { jobsById: {} });
      if (body?.jobId && store.jobsById?.[body.jobId]) {
        store.jobsById[body.jobId].dismissedNew = true;
      } else {
        for (const id of Object.keys(store.jobsById || {})) {
          store.jobsById[id].dismissedNew = true;
        }
      }
      await writeBlobJson(BLOB_KEYS.CRAWLED, store);
      return Response.json({ ok: true, jobs: await getBlobStoredJobs() });
    }

    if (path === '/api/jobs/cover-note' && method === 'POST') {
      const { job, resumeText } = await req.json();
      if (!job) return Response.json({ error: 'Job object is required.' }, { status: 400 });
      const profile = parseResumeText((resumeText || DEFAULT_RESUME_TEXT).trim());
      return Response.json({ note: generateApplicationNote(job, profile) });
    }

    if (path === '/api/linkedin/posts' && method === 'GET') {
      const posts = scoreStoredPosts(await readBlobJson(BLOB_KEYS.POSTS, []));
      const queue = sanitizeQueueForClient(await readBlobJson(BLOB_KEYS.QUEUE, []));
      return Response.json({ posts, queue, searchLinks: LINKEDIN_POST_SEARCH_LINKS });
    }

    if (path === '/api/posts/queue' && method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const resData = await enqueuePostsPayload({
        items: Array.isArray(body?.items) ? body.items : [],
        rawInput: body?.rawInput || '',
        readQueue: () => readBlobJson(BLOB_KEYS.QUEUE, []),
        writeQueue: (q) => writeBlobJson(BLOB_KEYS.QUEUE, q),
        readPosts: () => readBlobJson(BLOB_KEYS.POSTS, []),
      });
      const posts = scoreStoredPosts(await readBlobJson(BLOB_KEYS.POSTS, []), body?.resumeText);
      return Response.json({ ...resData, posts });
    }

    if (path === '/api/posts/import-cards' && method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const resData = await importSummarizedCards({
        cards: Array.isArray(body?.cards) ? body.cards : [],
        readPosts: () => readBlobJson(BLOB_KEYS.POSTS, []),
        writePosts: (p) => writeBlobJson(BLOB_KEYS.POSTS, p),
      });
      return Response.json({
        addedCount: resData.addedCount,
        totalPosts: resData.totalPosts,
        posts: scoreStoredPosts(resData.posts, body?.resumeText),
      });
    }

    if (path === '/api/posts/queue/next' && method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const result = await processNextQueueItem({
        readQueue: () => readBlobJson(BLOB_KEYS.QUEUE, []),
        writeQueue: (q) => writeBlobJson(BLOB_KEYS.QUEUE, q),
        readPosts: () => readBlobJson(BLOB_KEYS.POSTS, []),
        writePosts: (p) => writeBlobJson(BLOB_KEYS.POSTS, p),
      });
      const posts = scoreStoredPosts(await readBlobJson(BLOB_KEYS.POSTS, []), body?.resumeText);
      const queue = sanitizeQueueForClient(await readBlobJson(BLOB_KEYS.QUEUE, []));
      return Response.json({ ...result, posts, queue });
    }

    if (path === '/api/posts/queue' && method === 'DELETE') {
      const clearAll = url.searchParams.get('all') === '1';
      const existing = await readBlobJson(BLOB_KEYS.QUEUE, []);
      const next = clearAll ? [] : existing.filter((q) => q.status === 'pending' || q.status === 'processing');
      await writeBlobJson(BLOB_KEYS.QUEUE, next);
      return Response.json({ queue: sanitizeQueueForClient(next) });
    }

    if (path === '/api/linkedin/posts/parse' && method === 'POST') {
      let raw = '';
      const contentType = req.headers.get('content-type') || '';
      if (contentType.includes('multipart/form-data')) {
        const form = await req.formData();
        const file = form.get('file');
        const rawField = form.get('rawInput');
        if (typeof rawField === 'string') raw = rawField;
        if (file && typeof file.text === 'function') raw = await file.text();
      } else {
        const body = await req.json().catch(() => ({}));
        raw = body?.rawInput || '';
      }
      if (!raw.trim()) {
        return Response.json(
          { error: 'Paste LinkedIn posts HTML/text or upload a saved HTML file.' },
          { status: 400 }
        );
      }

      const extracted = parseLinkedInPostsInput(raw);
      const existing = await readBlobJson(BLOB_KEYS.POSTS, []);
      const seen = new Set(existing.map((p) => p.postUrl || p.id));
      const merged = [...existing];
      let addedCount = 0;

      for (const post of extracted) {
        const key = post.postUrl || post.id;
        if (!seen.has(key)) {
          seen.add(key);
          merged.unshift(post);
          addedCount += 1;
        }
      }
      await writeBlobJson(BLOB_KEYS.POSTS, merged);
      return Response.json({ posts: merged, extractedCount: extracted.length, addedCount });
    }

    if (path === '/api/linkedin/posts' && method === 'DELETE') {
      await writeBlobJson(BLOB_KEYS.POSTS, []);
      return Response.json({ posts: [] });
    }

    if (path.startsWith('/api/linkedin/posts/') && method === 'DELETE') {
      const id = decodeURIComponent(path.slice('/api/linkedin/posts/'.length));
      const posts = (await readBlobJson(BLOB_KEYS.POSTS, [])).filter((p) => p.id !== id);
      await writeBlobJson(BLOB_KEYS.POSTS, posts);
      return Response.json({ posts });
    }

    if (path === '/api/applications' && method === 'GET') {
      const applications = await readBlobJson(BLOB_KEYS.APPLICATIONS, []);
      return Response.json({ applications });
    }

    if (path === '/api/applications' && method === 'POST') {
      const { job, status = 'Saved', notes = '' } = await req.json();
      if (!job?.id || !job?.title) {
        return Response.json({ error: 'Valid job payload is required.' }, { status: 400 });
      }
      const apps = await readBlobJson(BLOB_KEYS.APPLICATIONS, []);
      const existingIdx = apps.findIndex((a) => a.id === job.id);
      const record = {
        id: job.id,
        title: job.title,
        company: job.company,
        location: job.location,
        salary: job.salary || null,
        source: job.source,
        applyUrl: job.applyUrl,
        score: job.match?.score ?? null,
        status,
        notes,
        updatedAt: new Date().toISOString(),
      };
      if (existingIdx >= 0) {
        apps[existingIdx] = { ...apps[existingIdx], ...record };
      } else {
        apps.unshift({ ...record, savedAt: new Date().toISOString() });
      }
      await writeBlobJson(BLOB_KEYS.APPLICATIONS, apps);
      return Response.json({ applications: apps });
    }

    if (path.startsWith('/api/applications/')) {
      const id = decodeURIComponent(path.slice('/api/applications/'.length));
      const apps = await readBlobJson(BLOB_KEYS.APPLICATIONS, []);
      if (method === 'PATCH') {
        const idx = apps.findIndex((a) => a.id === id);
        if (idx < 0) return Response.json({ error: 'Application not found.' }, { status: 404 });
        const { status, notes } = await req.json();
        apps[idx] = {
          ...apps[idx],
          ...(status !== undefined ? { status } : {}),
          ...(notes !== undefined ? { notes } : {}),
          updatedAt: new Date().toISOString(),
        };
        await writeBlobJson(BLOB_KEYS.APPLICATIONS, apps);
        return Response.json({ applications: apps });
      }
      if (method === 'DELETE') {
        const nextApps = apps.filter((a) => a.id !== id);
        await writeBlobJson(BLOB_KEYS.APPLICATIONS, nextApps);
        return Response.json({ applications: nextApps });
      }
    }

    return Response.json({ error: 'Not found' }, { status: 404 });
  } catch (err) {
    return Response.json({ error: err.message || 'Internal error' }, { status: 500 });
  }
};

export const config = {
  path: '/api/*',
};
