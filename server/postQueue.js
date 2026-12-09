import { summarizePostWithGemini } from './geminiSummarizer.js';
import { parseLinkedInPostsInput } from './postsParser.js';
import { parseResumeText, scoreJobAgainstProfile } from './matcher.js';
import { DEFAULT_RESUME_TEXT } from '../src/data/defaultResume.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const TARGET_STACK_MATCHERS = [
  { label: 'PHP', rx: /\bphp\b|#phpdevl?oper|#phpjobs|#phplaraveldevlopw?er/i },
  { label: 'PHP Laravel', rx: /\blaravel\b|#laraveldevl?oper|#phplaraveldevlopw?er/i },
  {
    label: 'PHP AI',
    rx: /(?=.*\bphp\b)(?=.*\b(ai|openai|llm|chatgpt|chatbot)\b)/is,
  },
  {
    label: 'Laravel AI',
    rx: /(?=.*\blaravel\b)(?=.*\b(ai|openai|llm|chatgpt|chatbot)\b)/is,
  },
  {
    label: 'Laravel React',
    rx: /(?=.*\blaravel\b)(?=.*\breact(?:\.?js)?\b)/is,
  },
  {
    label: 'Node + Express',
    rx: /\b(node\.?js|nodejs|express(?:\.?js)?)\b|#(?:nodejs|expressjs|nodedeveloper)\b/i,
  },
];

const MANDATORY_HIRING_RX = /\bhiring\b|#(?:hiring|techhiring|contracthiring|hiringnow|wearehiring|nowhiring)\b/i;

function inferTargetStacks(text) {
  return TARGET_STACK_MATCHERS.filter((m) => m.rx.test(text)).map((m) => m.label);
}

function inferCityLabel(location = '', text = '') {
  const hay = `${location} ${text}`;
  if (/\bahmedabad|ahmemdabad|#ahmem?dabadjobs\b/i.test(hay)) return 'Ahmedabad';
  if (/\bsurat|#suratjobs?\b/i.test(hay)) return 'Surat';
  if (/\bvadodara|baroda|#vadodarajobs\b/i.test(hay)) return 'Vadodara';
  if (/\bgandhinagar|#gandhinagarjobs\b/i.test(hay)) return 'Gandhinagar';
  if (/\bgujarat|#gujaratjobs\b/i.test(hay)) return 'Gujarat';
  if (/\bremote\b/i.test(hay)) return 'Remote (India)';
  return location || 'LinkedIn Post';
}

export function buildQueueItem({
  postUrl = '',
  text = '',
  imageBase64 = '',
  imageMimeType = 'image/jpeg',
  imageUrl = '',
  hashtags = [],
  sourceName = 'Manual Upload',
}) {
  const fingerprintSource = `${postUrl || ''}|${text.slice(0, 120)}|${imageUrl || ''}|${imageBase64.slice(0, 160)}`;
  let hash = 0;
  for (let i = 0; i < fingerprintSource.length; i++) {
    hash = (hash * 31 + fingerprintSource.charCodeAt(i)) >>> 0;
  }
  const id = postUrl
    ? `post-${hash.toString(36)}`
    : `img-${Date.now().toString(36)}-${hash.toString(36)}`;

  return {
    id,
    dedupKey: postUrl || `hash-${hash.toString(36)}`,
    postUrl: postUrl || null,
    text: text.trim(),
    imageBase64,
    imageMimeType,
    imageUrl: imageUrl || null,
    hasImage: Boolean(imageBase64 || imageUrl),
    hashtags,
    sourceName,
    status: 'pending',
    error: null,
    createdAt: new Date().toISOString(),
    processedAt: null,
  };
}

export function enqueuePostsIntoList(existingQueue = [], existingPosts = [], incomingItems = []) {
  const seenKeys = new Set([
    ...existingQueue.map((q) => q.dedupKey || q.id),
    ...existingPosts.map((p) => p.dedupKey || p.postUrl || p.id),
  ]);

  const added = [];
  const nextQueue = [...existingQueue];
  for (const rawItem of incomingItems) {
    const item = buildQueueItem(rawItem);
    if (seenKeys.has(item.dedupKey)) continue;
    seenKeys.add(item.dedupKey);
    nextQueue.push(item);
    added.push(item);
  }
  return { nextQueue, addedCount: added.length, added };
}

export function extractQueueItemsFromRawInput(rawInput = '') {
  const parsed = parseLinkedInPostsInput(rawInput);
  return parsed.map((p) => ({
    postUrl: p.postUrl || '',
    text: p.snippet || '',
    imageUrl: p.imageUrl || '',
    hashtags: p.hashtags || [],
    sourceName: 'LinkedIn Posts Import',
  }));
}

export function convertSummaryToPostCard(queueItem, aiSummary) {
  const combinedText = [
    aiSummary.title,
    aiSummary.company,
    aiSummary.location,
    (aiSummary.skills || []).join(' '),
    aiSummary.summary,
    aiSummary.extractedText,
    queueItem.text,
  ]
    .filter(Boolean)
    .join('\n');

  const targetStacks = inferTargetStacks(combinedText);
  const city = inferCityLabel(aiSummary.location, combinedText);
  const emails = [...new Set([...(aiSummary.emails || [])])];
  const phones = [...new Set([...(aiSummary.phones || [])])];

  const descriptionParts = [
    aiSummary.summary,
    aiSummary.experience ? `Experience: ${aiSummary.experience}` : null,
    aiSummary.salary ? `Compensation: ${aiSummary.salary}` : null,
    emails.length ? `Contact Email: ${emails.join(', ')}` : null,
    phones.length ? `Contact Phone: ${phones.join(', ')}` : null,
    aiSummary.extractedText ? `\n--- Extracted Post / Image Details ---\n${aiSummary.extractedText}` : null,
  ].filter(Boolean);

  return {
    id: queueItem.id,
    dedupKey: queueItem.dedupKey,
    title: aiSummary.title,
    company: aiSummary.company,
    location: aiSummary.location || city,
    city,
    salary: aiSummary.salary || null,
    experience: aiSummary.experience || null,
    remote: /\bremote\b/i.test(`${aiSummary.location} ${combinedText}`),
    remoteType: /\bremote\b/i.test(`${aiSummary.location} ${combinedText}`) ? 'Remote' : 'Onsite / Check Post',
    source: queueItem.hasImage ? 'LinkedIn Post (AI Image)' : 'LinkedIn Post (AI)',
    sourceType: 'live',
    applyUrl: queueItem.postUrl || (emails[0] ? `mailto:${emails[0]}` : 'https://www.linkedin.com'),
    postUrl: queueItem.postUrl || null,
    postedAt: queueItem.createdAt,
    postedText: 'From Post Queue',
    targetStacks: targetStacks.length ? targetStacks : ['PHP'],
    tags: [...new Set([city, ...(aiSummary.skills || []).slice(0, 6)])],
    hashtags: queueItem.hashtags || [],
    emails,
    phones,
    summary: aiSummary.summary,
    isHiring: aiSummary.isHiring,
    hasImage: queueItem.hasImage,
    aiPowered: true,
    usageTokens: aiSummary.usageTokens || null,
    isNew: true,
    firstSeenAt: new Date().toISOString(),
    excerpt: aiSummary.summary || aiSummary.extractedText?.slice(0, 220) || '',
    description: descriptionParts.join('\n'),
  };
}

export function buildFallbackSummaryFromText(queueItem) {
  const txt = queueItem.text || 'LinkedIn Hiring Post';
  const emails = [...new Set(txt.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [])];
  return {
    isHiring: true,
    title: txt.split(/\r?\n/)[0]?.slice(0, 80) || 'PHP / Laravel Hiring Post',
    company: 'LinkedIn Network',
    location: inferCityLabel('', txt),
    experience: null,
    salary: null,
    skills: inferTargetStacks(txt),
    emails,
    phones: [],
    summary: txt.slice(0, 280),
    extractedText: txt.slice(0, 700),
    usageTokens: 0,
  };
}

/**
 * Processes one pending queue item (image + text -> Gemini Flash -> job card).
 * Used both by step-by-step /api/posts/queue/next and the paced sequential background worker.
 */
export async function processNextQueueItem({ readQueue, writeQueue, readPosts, writePosts }) {
  const queue = await readQueue();
  const idx = queue.findIndex((q) => q.status === 'pending');
  if (idx < 0) {
    return { processed: false, remaining: 0 };
  }

  const item = { ...queue[idx], status: 'processing', error: null };
  queue[idx] = item;
  await writeQueue(queue);

  try {
    let summary;
    let usedAi = true;
    try {
      summary = await summarizePostWithGemini({
        text: item.text,
        imageBase64: item.imageBase64,
        imageMimeType: item.imageMimeType,
        imageUrl: item.imageUrl,
      });
    } catch (err) {
      if (err.code === 'MISSING_API_KEY' && !item.hasImage && item.text) {
        usedAi = false;
        summary = buildFallbackSummaryFromText(item);
      } else {
        throw err;
      }
    }

    const aiCombined = `${summary.title || ''} ${summary.summary || ''} ${summary.extractedText || ''} ${item.text || ''}`;
    if (usedAi && (summary.isHiring === false || !MANDATORY_HIRING_RX.test(aiCombined))) {
      const latestQueue = await readQueue();
      const qIdx = latestQueue.findIndex((q) => q.id === item.id);
      if (qIdx >= 0) {
        latestQueue[qIdx] = {
          ...latestQueue[qIdx],
          status: 'skipped',
          imageBase64: '',
          processedAt: new Date().toISOString(),
          error: 'Skipped: mandatory "Hiring" keyword missing.',
        };
        await writeQueue(latestQueue);
      }
      return {
        processed: false,
        skipped: true,
        remaining: latestQueue.filter((q) => q.status === 'pending').length,
      };
    }

    if (summary.summary && !MANDATORY_HIRING_RX.test(summary.summary)) {
      summary = { ...summary, summary: `Hiring: ${summary.summary}` };
    }

    const postCard = convertSummaryToPostCard(item, summary);
    const posts = await readPosts();
    const filtered = posts.filter((p) => p.id !== postCard.id && p.dedupKey !== postCard.dedupKey);
    await writePosts([postCard, ...filtered]);

    const latestQueue = await readQueue();
    const qIdx = latestQueue.findIndex((q) => q.id === item.id);
    if (qIdx >= 0) {
      latestQueue[qIdx] = {
        ...latestQueue[qIdx],
        status: 'done',
        imageBase64: '', // Free blob space once summarized
        processedAt: new Date().toISOString(),
        summaryTitle: postCard.title,
        usageTokens: summary.usageTokens || 0,
      };
      await writeQueue(latestQueue);
    }

    const remaining = latestQueue.filter((q) => q.status === 'pending').length;
    return { processed: true, card: postCard, remaining };
  } catch (err) {
    const latestQueue = await readQueue();
    const qIdx = latestQueue.findIndex((q) => q.id === item.id);
    if (qIdx >= 0) {
      latestQueue[qIdx] = {
        ...latestQueue[qIdx],
        status: err.retryable ? 'pending' : 'failed',
        error: err.message,
      };
      await writeQueue(latestQueue);
    }
    return {
      processed: false,
      error: err.message,
      retryable: Boolean(err.retryable),
      status: err.status || 500,
      remaining: latestQueue.filter((q) => q.status === 'pending').length,
    };
  }
}

/**
 * Sequentially drains the pending queue one image/post at a time with pacing
 * between Gemini API calls to minimize RPM spikes and token waste.
 */
export async function processQueueSequentially({
  readQueue,
  writeQueue,
  readPosts,
  writePosts,
  paceMs = 6500,
  maxItems = 25,
} = {}) {
  let processedCount = 0;

  for (let i = 0; i < maxItems; i++) {
    const res = await processNextQueueItem({ readQueue, writeQueue, readPosts, writePosts });
    if (res.processed) {
      processedCount += 1;
      if (res.remaining === 0) break;
      await sleep(paceMs);
      continue;
    }

    if (res.retryable) {
      // Back off 60s on HTTP 429 / 5xx before retrying once, then stop if still blocked
      await sleep(60000);
      const retry = await processNextQueueItem({ readQueue, writeQueue, readPosts, writePosts });
      if (retry.processed) {
        processedCount += 1;
        if (retry.remaining === 0) break;
        await sleep(paceMs);
        continue;
      }
    }
    break;
  }

  return { processedCount };
}

export function sanitizeQueueForClient(queue = []) {
  return queue.map(({ imageBase64, ...rest }) => rest);
}

export function scoreStoredPosts(posts = [], resumeText = DEFAULT_RESUME_TEXT) {
  const profile = parseResumeText((resumeText || DEFAULT_RESUME_TEXT).trim());
  return posts.map((post) => {
    const normalized = {
      ...post,
      title: post.title || `LinkedIn Post (${(post.stacks || post.targetStacks || ['PHP']).join(', ')})`,
      company: post.company || post.locationHint || 'LinkedIn Post',
      location: post.location || post.locationHint || 'LinkedIn',
      city: post.city || post.locationHint || 'LinkedIn Post',
      applyUrl: post.applyUrl || post.postUrl || 'https://www.linkedin.com',
      targetStacks: post.targetStacks || post.stacks || ['PHP'],
      description: post.description || post.snippet || '',
      excerpt: post.excerpt || post.snippet || '',
      postedAt: post.postedAt || post.addedAt || new Date().toISOString(),
      source: post.source || 'LinkedIn Post',
    };
    return scoreJobAgainstProfile(normalized, profile);
  });
}

export async function enqueuePostsPayload({
  items = [],
  rawInput = '',
  readQueue,
  writeQueue,
  readPosts,
}) {
  const incoming = [...items];
  if (rawInput && rawInput.trim()) {
    incoming.push(...extractQueueItemsFromRawInput(rawInput));
  }
  const existingQueue = await readQueue();
  const existingPosts = await readPosts();
  const { nextQueue, addedCount } = enqueuePostsIntoList(existingQueue, existingPosts, incoming);
  await writeQueue(nextQueue);
  return { queue: sanitizeQueueForClient(nextQueue), addedCount };
}

function normalizePostKeys(card) {
  const keys = [];
  if (card.dedupKey) keys.push(card.dedupKey);
  if (card.id) keys.push(card.id);
  if (card.postUrl) keys.push(card.postUrl.split('?')[0]);
  if (card.fingerprint) keys.push(card.fingerprint);
  return keys;
}

export async function importSummarizedCards({ cards = [], readPosts, writePosts }) {
  const existing = await readPosts();
  const seen = new Set(existing.flatMap(normalizePostKeys));
  const merged = [...existing];
  let addedCount = 0;

  for (const card of cards) {
    if (!card?.id || !card?.title) continue;
    const keys = normalizePostKeys(card);
    if (!keys.length || keys.some((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    merged.unshift({
      ...card,
      isNew: true,
      firstSeenAt: card.firstSeenAt || new Date().toISOString(),
    });
    addedCount += 1;
  }

  await writePosts(merged);
  return { addedCount, totalPosts: merged.length, posts: merged };
}
