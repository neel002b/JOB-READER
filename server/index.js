import os from 'os';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

import { GUJARAT_CITIES, TARGET_QUERIES } from './linkedinFetcher.js';
import {
  getScheduleState,
  markAllJobsSeen,
  markJobSeen,
  runCrawlAndTrack,
  setScheduleEnabled,
  startDailyScheduler,
} from './scheduler.js';
import { LINKEDIN_POST_SEARCH_LINKS, parseLinkedInPostsInput } from './postsParser.js';
import {
  enqueuePostsPayload,
  importSummarizedCards,
  processNextQueueItem,
  processQueueSequentially,
  sanitizeQueueForClient,
  scoreStoredPosts,
} from './postQueue.js';
import { parseResumeText, scoreJobAgainstProfile, generateApplicationNote } from './matcher.js';
import { DEFAULT_RESUME_TEXT } from '../src/data/defaultResume.js';

const require = createRequire(import.meta.url);
const pdfParse = require('pdf-parse/lib/pdf-parse.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const APPS_FILE = path.join(DATA_DIR, 'applications.json');
const POSTS_FILE = path.join(DATA_DIR, 'linkedin-posts.json');
const QUEUE_FILE = path.join(DATA_DIR, 'post-queue.json');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const PORT = Number(process.env.PORT || 3456);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

function readJsonFile(filePath, fallback = []) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(filePath)) fs.writeFileSync(filePath, JSON.stringify(fallback), 'utf8');
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath, data) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});

app.post('/api/resume/parse', upload.single('file'), async (req, res) => {
  try {
    let text = req.body?.resumeText || '';
    if (req.file) {
      if (req.file.mimetype === 'application/pdf' || req.file.originalname.toLowerCase().endsWith('.pdf')) {
        const parsedPdf = await pdfParse(req.file.buffer);
        text = parsedPdf.text || '';
      } else {
        text = req.file.buffer.toString('utf8');
      }
    }
    if (!text.trim()) {
      return res.status(400).json({ error: 'Resume text or PDF file is required.' });
    }
    const profile = parseResumeText(text);
    res.json({ profile });
  } catch (err) {
    res.status(500).json({ error: `Failed to parse resume: ${err.message}` });
  }
});

app.post('/api/jobs/match', async (req, res) => {
  try {
    const resumeText = (req.body?.resumeText || DEFAULT_RESUME_TEXT).trim();
    const forceRefresh = Boolean(req.body?.forceRefresh);
    const includeRemoteIndia = Boolean(req.body?.includeRemoteIndia);
    const experienceOverride = req.body?.experienceYears;

    const profile = parseResumeText(resumeText);
    if (typeof experienceOverride === 'number' && !Number.isNaN(experienceOverride)) {
      profile.experienceYears = experienceOverride;
    }

    const feed = await runCrawlAndTrack({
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

    res.json({
      profile,
      jobs: scoredJobs,
      sources: feed.sources,
      newlyDiscoveredCount: feed.newlyDiscoveredCount || 0,
      schedule: getScheduleState(),
      cityLinks: GUJARAT_CITIES,
      targetQueries: TARGET_QUERIES,
      postSearchLinks: LINKEDIN_POST_SEARCH_LINKS,
      fetchedAt: feed.fetchedAt,
      fromCache: feed.fromCache,
      summary: {
        totalMatched: scoredJobs.length,
        newCount: scoredJobs.filter((j) => j.isNew).length,
        strongMatches: scoredJobs.filter((j) => j.match.score >= 80).length,
        laravelCount: scoredJobs.filter((j) => (j.targetStacks || []).includes('PHP Laravel')).length,
        aiCount: scoredJobs.filter(
          (j) =>
            (j.targetStacks || []).includes('PHP AI') ||
            (j.targetStacks || []).includes('Laravel AI')
        ).length,
        reactCount: scoredJobs.filter((j) => (j.targetStacks || []).includes('Laravel React')).length,
      },
    });
  } catch (err) {
    res.status(500).json({ error: `Failed to crawl LinkedIn jobs: ${err.message}` });
  }
});

// Schedule & New-Job Tracking endpoints
app.get('/api/schedule', (_req, res) => {
  res.json({ schedule: getScheduleState() });
});

app.post('/api/schedule/toggle', (req, res) => {
  const schedule = setScheduleEnabled(Boolean(req.body?.enabled));
  res.json({ schedule });
});

app.post('/api/jobs/mark-seen', (req, res) => {
  const { jobId } = req.body || {};
  if (jobId) {
    markJobSeen(jobId);
  } else {
    markAllJobsSeen();
  }
  res.json({ ok: true });
});

app.post('/api/jobs/cover-note', (req, res) => {
  try {
    const { job, resumeText } = req.body || {};
    if (!job) return res.status(400).json({ error: 'Job object is required.' });
    const profile = parseResumeText((resumeText || DEFAULT_RESUME_TEXT).trim());
    const note = generateApplicationNote(job, profile);
    res.json({ note });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// LinkedIn Hiring Posts & Sequential Gemini Queue endpoints
const localQueueIo = {
  readQueue: async () => readJsonFile(QUEUE_FILE, []),
  writeQueue: async (q) => writeJsonFile(QUEUE_FILE, q),
  readPosts: async () => readJsonFile(POSTS_FILE, []),
  writePosts: async (p) => writeJsonFile(POSTS_FILE, p),
};

let localQueueRunning = false;

app.get('/api/linkedin/posts', (_req, res) => {
  res.json({
    posts: scoreStoredPosts(readJsonFile(POSTS_FILE, [])),
    queue: sanitizeQueueForClient(readJsonFile(QUEUE_FILE, [])),
    searchLinks: LINKEDIN_POST_SEARCH_LINKS,
  });
});

app.post('/api/posts/queue', async (req, res) => {
  try {
    const body = req.body || {};
    const resData = await enqueuePostsPayload({
      items: Array.isArray(body.items) ? body.items : [],
      rawInput: body.rawInput || '',
      ...localQueueIo,
    });
    const posts = scoreStoredPosts(readJsonFile(POSTS_FILE, []), body.resumeText);
    res.json({ ...resData, posts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/posts/import-cards', async (req, res) => {
  try {
    const body = req.body || {};
    const resData = await importSummarizedCards({
      cards: Array.isArray(body.cards) ? body.cards : [],
      readPosts: localQueueIo.readPosts,
      writePosts: localQueueIo.writePosts,
    });
    res.json({
      addedCount: resData.addedCount,
      totalPosts: resData.totalPosts,
      posts: scoreStoredPosts(resData.posts, body.resumeText),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/posts/queue/next', async (req, res) => {
  try {
    const result = await processNextQueueItem(localQueueIo);
    const posts = scoreStoredPosts(readJsonFile(POSTS_FILE, []), req.body?.resumeText);
    const queue = sanitizeQueueForClient(readJsonFile(QUEUE_FILE, []));
    res.json({ ...result, posts, queue });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/posts/queue/process-background', (_req, res) => {
  res.status(202).json({ started: true });
  if (!localQueueRunning) {
    localQueueRunning = true;
    processQueueSequentially({ ...localQueueIo, paceMs: 8000, maxItems: 25 })
      .catch((e) => console.error('[Local Queue Worker]', e.message))
      .finally(() => {
        localQueueRunning = false;
      });
  }
});

app.delete('/api/posts/queue', (req, res) => {
  const clearAll = req.query.all === '1';
  const existing = readJsonFile(QUEUE_FILE, []);
  const next = clearAll
    ? []
    : existing.filter((q) => q.status === 'pending' || q.status === 'processing');
  writeJsonFile(QUEUE_FILE, next);
  res.json({ queue: sanitizeQueueForClient(next) });
});

app.post('/api/linkedin/posts/parse', upload.single('file'), (req, res) => {
  try {
    let raw = req.body?.rawInput || '';
    if (req.file) {
      raw = req.file.buffer.toString('utf8');
    }
    if (!raw.trim()) {
      return res.status(400).json({ error: 'Paste LinkedIn posts HTML/text or upload a saved HTML file.' });
    }
    const extracted = parseLinkedInPostsInput(raw);
    const existing = readJsonFile(POSTS_FILE, []);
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
    writeJsonFile(POSTS_FILE, merged);
    res.json({ posts: merged, extractedCount: extracted.length, addedCount });
  } catch (err) {
    res.status(500).json({ error: `Failed to parse posts: ${err.message}` });
  }
});

app.delete('/api/linkedin/posts/:id', (req, res) => {
  const posts = readJsonFile(POSTS_FILE, []).filter((p) => p.id !== req.params.id);
  writeJsonFile(POSTS_FILE, posts);
  res.json({ posts });
});

app.delete('/api/linkedin/posts', (_req, res) => {
  writeJsonFile(POSTS_FILE, []);
  res.json({ posts: [] });
});

// Application Tracker endpoints
app.get('/api/applications', (_req, res) => {
  res.json({ applications: readJsonFile(APPS_FILE, []) });
});

app.post('/api/applications', (req, res) => {
  const { job, status = 'Saved', notes = '' } = req.body || {};
  if (!job?.id || !job?.title) {
    return res.status(400).json({ error: 'Valid job payload is required.' });
  }
  const apps = readJsonFile(APPS_FILE, []);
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
  writeJsonFile(APPS_FILE, apps);
  res.json({ applications: apps });
});

app.patch('/api/applications/:id', (req, res) => {
  const { id } = req.params;
  const apps = readJsonFile(APPS_FILE, []);
  const idx = apps.findIndex((a) => a.id === id);
  if (idx < 0) return res.status(404).json({ error: 'Application not found.' });

  const { status, notes } = req.body || {};
  apps[idx] = {
    ...apps[idx],
    ...(status !== undefined ? { status } : {}),
    ...(notes !== undefined ? { notes } : {}),
    updatedAt: new Date().toISOString(),
  };
  writeJsonFile(APPS_FILE, apps);
  res.json({ applications: apps });
});

app.delete('/api/applications/:id', (req, res) => {
  const apps = readJsonFile(APPS_FILE, []).filter((a) => a.id !== req.params.id);
  writeJsonFile(APPS_FILE, apps);
  res.json({ applications: apps });
});

const INDEX_HTML = path.join(DIST_DIR, 'index.html');
if (fs.existsSync(DIST_DIR) && fs.existsSync(INDEX_HTML)) {
  app.use(express.static(DIST_DIR));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    if (req.path === '/favicon.ico') return res.status(204).end();
    res.sendFile(INDEX_HTML, (err) => {
      if (err && !res.headersSent) next(err);
    });
  });
}

const HOST = process.env.HOST || '0.0.0.0';
app.listen(PORT, HOST, () => {
  console.log(`RoleRadar server listening on http://localhost:${PORT}`);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`LAN access URL: http://${net.address}:${PORT}`);
      }
    }
  }
  startDailyScheduler();
});
