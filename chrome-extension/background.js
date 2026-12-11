import {
  applyQueueItemRetry,
  buildJobDedupeKeys,
  buildPostFingerprint,
  buildProfilePromptContext,
  buildSearchTasksFromProfile,
  canRunScheduledAutoScan,
  computePostedAtFromAge,
  extractContactInfo,
  hasJobDetailsInText,
  inferStacks,
  parseExperienceRange,
  resetStuckProcessingItems,
  scoreCardLocally,
} from './shared.js';

const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent';
const QUEUE_ALARM_NAME = 'resumeGeminiQueue';
const AUTO_SCAN_ALARM_NAME = 'scheduledLinkedInScan';
const TINY_PNG_ICON =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const randomDelay = (minMs, maxMs) =>
  sleep(Math.round(minMs + Math.random() * Math.max(0, maxMs - minMs)));

let stopScanRequested = false;
let queueStepRunning = false;

async function getStore(keys) {
  return chrome.storage.local.get(keys);
}

async function setStore(obj) {
  return chrome.storage.local.set(obj);
}

async function clearScanDataOnly() {
  await chrome.alarms.clear(QUEUE_ALARM_NAME);
  await setStore({
    storageVersion: 3,
    localCards: [],
    localQueue: [],
    scanState: {
      running: false,
      currentCity: '',
      step: 0,
      totalSteps: 0,
      totalAdded: 0,
      layoutChanged: false,
      message: 'Local cards and queue cleared. Ready for scan!',
    },
    summarizeState: {
      running: false,
      message: '',
    },
  });
}

async function syncAutoScanAlarm() {
  const { autoScanConfig = { enabled: false, intervalMinutes: 480 } } = await getStore(['autoScanConfig']);
  await chrome.alarms.clear(AUTO_SCAN_ALARM_NAME);
  if (autoScanConfig?.enabled) {
    const mins = Math.max(180, Math.min(720, Number(autoScanConfig.intervalMinutes) || 480));
    chrome.alarms.create(AUTO_SCAN_ALARM_NAME, {
      delayInMinutes: mins,
      periodInMinutes: mins,
    });
  }
}

async function updateBadgeAndNotify(newHighCandidates = []) {
  try {
    const { localCards = [] } = await getStore(['localCards']);
    const activeHigh = localCards.filter(
      (c) => !['applied', 'Applied', 'skipped'].includes(c.status) && (Number(c.matchScore) || 0) >= 70
    );
    await chrome.action?.setBadgeBackgroundColor?.({ color: '#059669' });
    await chrome.action?.setBadgeText?.({ text: activeHigh.length > 0 ? String(activeHigh.length) : '' });

    const newHigh = (newHighCandidates || [])
      .filter((c) => !['applied', 'Applied', 'skipped'].includes(c.status) && (Number(c.matchScore) || 0) >= 70)
      .sort((a, b) => (Number(b.matchScore) || 0) - (Number(a.matchScore) || 0));

    if (newHigh.length > 0 && chrome.notifications?.create) {
      const top = newHigh[0];
      chrome.notifications.create(`job-radar-${Date.now()}`, {
        type: 'basic',
        iconUrl: TINY_PNG_ICON,
        title: `${newHigh.length} High-Match Job(s) Found`,
        message: `${top.title || 'Developer'} at ${top.company || 'Company'} (${top.matchScore}%)`,
        priority: 1,
      });
    }
  } catch {
    // ignore badge/notification permission errors
  }
}

async function initializeServiceWorkerState() {
  const { storageVersion = 1, localQueue = [], geminiApiKey = '' } = await getStore([
    'storageVersion',
    'localQueue',
    'geminiApiKey',
  ]);
  if (storageVersion < 2) {
    await clearScanDataOnly();
    return;
  }
  const { nextQueue, changed } = resetStuckProcessingItems(localQueue);
  if (changed) {
    await setStore({ localQueue: nextQueue });
  }
  if (geminiApiKey && nextQueue.some((q) => q.status === 'pending')) {
    chrome.alarms.create(QUEUE_ALARM_NAME, { delayInMinutes: 0.08 });
  }
  await syncAutoScanAlarm();
  await updateBadgeAndNotify([]);
}

initializeServiceWorkerState().catch(() => {});
chrome.runtime.onInstalled.addListener(() => {
  initializeServiceWorkerState().catch(() => {});
});
chrome.runtime.onStartup?.addListener(() => {
  initializeServiceWorkerState().catch(() => {});
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm?.name === QUEUE_ALARM_NAME) {
    processQueueStep().catch(() => {});
  } else if (alarm?.name === AUTO_SCAN_ALARM_NAME) {
    (async () => {
      const today = new Date().toISOString().slice(0, 10);
      const {
        autoScanConfig = { enabled: false, intervalMinutes: 480, maxScansPerDay: 4 },
        autoScanUsage = { date: today, count: 0 },
      } = await getStore(['autoScanConfig', 'autoScanUsage']);
      const check = canRunScheduledAutoScan(autoScanConfig, autoScanUsage, today);
      if (!check.allowed) {
        await setStore({
          scanState: {
            running: false,
            message: `Auto-scan limit reached (${check.used}/${check.max} scans today).`,
          },
        });
        return;
      }
      await setStore({ autoScanUsage: { date: today, count: check.used + 1 } });
      await runCityScan({ datePosted: 'past-24h', scrollSteps: 3 });
    })().catch(() => {});
  }
});

async function fetchImageBase64(imageUrl) {
  if (!imageUrl) return null;
  try {
    const res = await fetch(imageUrl);
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength > 2.5 * 1024 * 1024) return null;

    const bytes = new Uint8Array(buf);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    const base64 = btoa(binary);
    if (base64.length > 3_400_000) return null;
    return {
      imageBase64: base64,
      imageMimeType: contentType.split(';')[0],
    };
  } catch {
    return null;
  }
}

function waitForTabComplete(tabId, timeoutMs = 20000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    }, timeoutMs);

    function onUpdated(updatedId, info) {
      if (updatedId === tabId && info.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(onUpdated);
        resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

function isDirectLinkedInPostUrl(url = '') {
  return /linkedin\.com\/(?:feed\/update\/urn:li:(?:activity|ugcPost|share):\d+|posts\/)/i.test(url);
}

function buildTargetedFallbackUrl(post, cityHint) {
  const snippet = (post.flatText || post.text || '')
    .replace(/[#@]\S+/g, ' ')
    .replace(/\b(?:human resources|talent acquisition|executive|recruiter|hr manager|pvt ltd)\b/gi, ' ')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w.length > 2)
    .slice(0, 6)
    .join(' ');
  const q = [post.author ? `"${post.author}"` : '', snippet || `Hiring ${cityHint || ''}`]
    .filter(Boolean)
    .join(' ')
    .trim();
  return `https://www.linkedin.com/search/results/content/?keywords=${encodeURIComponent(q)}&datePosted=%5B%22past-week%22%5D&sortBy=%5B%22date_posted%22%5D`;
}

function buildPreliminaryCard(post, cityHint, profile = null, nowMs = Date.now()) {
  const rawBody = post.text || post.flatText || '';
  const combined = `${rawBody} ${post.author || ''} ${cityHint || ''}`;
  const emails = [
    ...new Set(rawBody.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []),
  ];
  const city =
    post.cityHint ||
    cityHint ||
    (combined.match(/\b(Ahmedabad|Surat|Gandhinagar|Vadodara|Gujarat|Remote)\b/i)?.[0] ||
      (/#remotejobs/i.test(combined) ? 'Remote' : 'LinkedIn Post'));

  const firstLine = rawBody
    .split(/\r?\n|(?:\.\s+)/)
    .map((s) => s.trim())
    .find((s) => s.length > 10 && !/^Follow$/i.test(s));
  const title = firstLine ? firstLine.slice(0, 95) : `${(post.stacks || ['Developer']).join(' / ')} Opportunity`;

  const hasDirectPostUrl = Boolean(post.hasDirectPostUrl && isDirectLinkedInPostUrl(post.postUrl));
  const postLink = hasDirectPostUrl ? post.postUrl : buildTargetedFallbackUrl(post, city);
  const applyLink =
    post.externalLinks?.[0] || postLink || (emails[0] ? `mailto:${emails[0]}` : 'https://www.linkedin.com');
  const cleanId = String(post.activityId || '').replace(/[^a-zA-Z0-9_-]/g, '');

  const { experienceMin, experienceMax } = parseExperienceRange(combined);
  const expDisplay =
    experienceMin !== null
      ? `${experienceMin}${experienceMax !== null ? `–${experienceMax}` : '+'} yrs`
      : null;

  const fingerprint = buildPostFingerprint(post.author || '', rawBody, emails);
  const targetStacks = inferStacks(combined);
  const contentKeys = buildJobDedupeKeys({
    author: post.author || '',
    company: post.sourceName || '',
    title,
    rawBody,
    emails,
    city,
    experienceMin,
    experienceMax,
  });

  const postedAt = computePostedAtFromAge(post.postedAge || '', nowMs);
  const contact = extractContactInfo(
    rawBody,
    post.externalLinks || [],
    post.author || '',
    post.authorUrl || ''
  );
  const preliminaryCard = {
    id: `post-${cleanId}`,
    dedupKey: hasDirectPostUrl ? postLink : `text-${cleanId}`,
    fingerprint,
    contentKeys,
    title,
    author: post.author || '',
    authorUrl: post.authorUrl || '',
    company: post.author || post.sourceName || `LinkedIn (${city})`,
    postedAge: post.postedAge || '',
    postedAt,
    fetchedAt: new Date(nowMs).toISOString(),
    location: city,
    city,
    workMode: /\bremote\b/i.test(combined) ? 'Remote' : /\bhybrid\b/i.test(combined) ? 'Hybrid' : 'Onsite',
    experience: expDisplay,
    experienceMin,
    experienceMax,
    requiredSkills: post.stacks || targetStacks,
    niceToHaveSkills: [],
    skills: post.stacks || targetStacks,
    targetStacks,
    hashtags: post.hashtags || [],
    emails: contact.emails.length ? contact.emails : emails,
    phones: contact.phones,
    contact,
    summary: (rawBody || 'Attached hiring image — pending Gemini summary...').slice(0, 550),
    extractedText: rawBody,
    excerpt: rawBody.slice(0, 220),
    postUrl: postLink,
    hasDirectPostUrl,
    applyUrl: applyLink,
    hasImage: Boolean(post.imageUrl),
    source: post.hasImage ? 'LinkedIn Post (Image + Text)' : 'LinkedIn Post',
    sourceType: 'live',
    status: 'new',
    followUpDate: null,
    isHiring: true,
    aiSummarized: false,
    matchScore: 0,
    matchReasons: [],
    missingSkills: [],
  };

  const localScore = scoreCardLocally(preliminaryCard, '', profile);
  preliminaryCard.matchScore = localScore.score;
  preliminaryCard.matchReasons = localScore.reason ? [localScore.reason] : [];
  return preliminaryCard;
}

async function resolveMissingPostUrlsInMainWorld(tabId, posts) {
  const missingIndices = posts
    .filter((p) => !p.hasDirectPostUrl && Number.isInteger(p.cardIdx))
    .map((p) => p.cardIdx);
  if (!missingIndices.length) return posts;

  try {
    const [execResult] = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      args: [missingIndices],
      func: async (cardIndices) => {
        const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
        const PATH_RX =
          /https?:\/\/(?:www\.)?linkedin\.com\/(?:feed\/update\/urn:li:(?:activity|ugcPost|share):(\d{15,22})[^"'\s\\<]*|posts\/[a-z0-9_-]+-activity-(\d{15,22})[^"'\s\\<]*)/i;
        const URN_RX = /(?:urn:li:(?:activity|ugcPost|share):|activity[-:])(\d{15,22})/;
        const SKIP_KEYS_RX =
          /^(?:actor|author|creator|member|profile|company|organization|miniProfile|parent|return|sibling|child|alternate|stateNode|_owner|ownerDocument|view|window)$/i;

        function collectUrnsFromValue(val, depth, visited, foundMap) {
          if (val == null || depth > 5 || foundMap.size > 3) return;
          if (typeof val === 'string') {
            if (val.length > 800) return;
            const pathHit = val.match(PATH_RX);
            if (pathHit) {
              const id = pathHit[1] || pathHit[2];
              if (id) foundMap.set(id, pathHit[0].split('?')[0]);
              return;
            }
            const urnHit = val.match(URN_RX);
            if (urnHit) {
              foundMap.set(urnHit[1], `https://www.linkedin.com/feed/update/urn:li:activity:${urnHit[1]}/`);
            }
            return;
          }
          if (typeof val !== 'object') return;
          if (val instanceof Element || val instanceof Node || val instanceof Window) return;
          if (visited.has(val)) return;
          visited.add(val);

          if (Array.isArray(val)) {
            for (let i = 0; i < Math.min(val.length, 25); i += 1) {
              collectUrnsFromValue(val[i], depth + 1, visited, foundMap);
            }
            return;
          }

          let count = 0;
          for (const key of Object.keys(val)) {
            if (count >= 35 || foundMap.size > 3) break;
            if (SKIP_KEYS_RX.test(key)) continue;
            count += 1;
            try {
              collectUrnsFromValue(val[key], depth + 1, visited, foundMap);
            } catch {
              // ignore getter errors
            }
          }
        }

        function scanCardReactTree(cardEl) {
          const found = new Map();
          const nodes = [cardEl, ...cardEl.querySelectorAll('*')].slice(0, 90);
          for (const node of nodes) {
            for (const key of Object.keys(node)) {
              if (!key.startsWith('__reactProps$') && !key.startsWith('__reactFiber$')) continue;
              const obj = key.startsWith('__reactFiber$') ? node[key]?.memoizedProps : node[key];
              collectUrnsFromValue(obj, 0, new WeakSet(), found);
              if (found.size >= 1) break;
            }
            if (found.size >= 1) break;
          }
          if (found.size >= 1) {
            const [[activityId, postUrl]] = [...found.entries()];
            return { activityId, postUrl };
          }

          const fiberKey = Object.keys(cardEl).find((k) => k.startsWith('__reactFiber$'));
          let fiber = fiberKey ? cardEl[fiberKey] : null;
          for (let step = 0; step < 5 && fiber; step += 1) {
            if (
              fiber.stateNode instanceof Element &&
              fiber.stateNode !== cardEl &&
              !cardEl.contains(fiber.stateNode) &&
              fiber.stateNode.querySelectorAll('[data-radar-card-idx]').length > 1
            ) {
              break;
            }
            const scopedMap = new Map();
            collectUrnsFromValue(fiber.memoizedProps, 0, new WeakSet(), scopedMap);
            if (scopedMap.size === 1) {
              const [[activityId, postUrl]] = [...scopedMap.entries()];
              return { activityId, postUrl };
            }
            fiber = fiber.return;
          }
          return null;
        }

        function findOverflowMenuButton(cardEl) {
          const explicit = cardEl.querySelector(
            'button[aria-label*="control menu" i], button[aria-label*="More actions" i], button[aria-label*="actions for" i], button[aria-label*="open menu" i], button[aria-label*="options" i], button[aria-label="More"]'
          );
          if (explicit) return explicit;
          const cardTop = cardEl.getBoundingClientRect().top;
          for (const btn of cardEl.querySelectorAll('button')) {
            const rect = btn.getBoundingClientRect();
            if (rect.top - cardTop > 130) continue;
            const hasOverflowSvg =
              btn.querySelector(
                'svg[id*="overflow" i], svg[data-test-icon*="overflow" i], svg[data-test-icon*="ellipsis" i]'
              ) || btn.querySelectorAll('circle').length === 3;
            const label = (btn.innerText || btn.getAttribute('aria-label') || '').trim();
            if (hasOverflowSvg || /^[•.…]{3}$/.test(label)) return btn;
          }
          return null;
        }

        async function resolveViaCopyLinkMenu(cardEl) {
          const menuBtn = findOverflowMenuButton(cardEl);
          if (!menuBtn) return null;

          try {
            menuBtn.click();
            await sleepMs(280);

            const openMenus = Array.from(
              document.querySelectorAll(
                '[role="menu"], [role="listbox"], .artdeco-dropdown__content--is-open, div[data-test-control-menu]'
              )
            );
            const menuMap = new Map();
            for (const menu of openMenus) {
              for (const a of menu.querySelectorAll('a[href]')) {
                collectUrnsFromValue(a.href, 0, new WeakSet(), menuMap);
              }
              collectUrnsFromValue(menu.outerHTML?.slice(0, 7000) || '', 0, new WeakSet(), menuMap);
              for (const node of [menu, ...menu.querySelectorAll('*')].slice(0, 40)) {
                for (const k of Object.keys(node)) {
                  if (k.startsWith('__reactProps$') || k.startsWith('__reactFiber$')) {
                    const val = k.startsWith('__reactFiber$') ? node[k]?.memoizedProps : node[k];
                    collectUrnsFromValue(val, 0, new WeakSet(), menuMap);
                  }
                }
              }
            }
            if (menuMap.size >= 1) {
              const [[activityId, postUrl]] = [...menuMap.entries()];
              return { activityId, postUrl };
            }

            // Fallback: temporarily intercept writeText and restore exact original descriptor
            const copyCandidates = Array.from(
              document.querySelectorAll(
                '[role="menuitem"], [role="option"], .artdeco-dropdown__item, li button, div[role="button"]'
              )
            ).filter((el) => /copy\s+link(?:\s+to\s+post)?/i.test((el.innerText || el.textContent || '').trim()));

            if (copyCandidates.length) {
              let capturedUrl = '';
              const origClipboard = navigator.clipboard;
              const prevOwnDescriptor = origClipboard
                ? Object.getOwnPropertyDescriptor(origClipboard, 'writeText')
                : null;
              try {
                if (origClipboard && typeof origClipboard.writeText === 'function') {
                  Object.defineProperty(origClipboard, 'writeText', {
                    configurable: true,
                    writable: true,
                    value: async (text) => {
                      capturedUrl = String(text || '');
                    },
                  });
                }
                copyCandidates[0].click();
                await sleepMs(200);
              } finally {
                if (origClipboard) {
                  try {
                    if (prevOwnDescriptor) {
                      Object.defineProperty(origClipboard, 'writeText', prevOwnDescriptor);
                    } else {
                      delete origClipboard.writeText;
                    }
                  } catch {
                    // ignore restore error
                  }
                }
              }

              if (capturedUrl) {
                const capMap = new Map();
                collectUrnsFromValue(capturedUrl, 0, new WeakSet(), capMap);
                if (capMap.size >= 1) {
                  const [[activityId, postUrl]] = [...capMap.entries()];
                  return { activityId, postUrl };
                }
              }
            }
            return null;
          } catch {
            return null;
          } finally {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await sleepMs(100);
          }
        }

        const resolvedByIdx = {};
        for (const idx of cardIndices) {
          const cardEl = document.querySelector(`[data-radar-card-idx="${idx}"]`);
          if (!cardEl) continue;

          const hit = scanCardReactTree(cardEl);
          if (hit) {
            resolvedByIdx[idx] = hit;
            continue;
          }
          const menuHit = await resolveViaCopyLinkMenu(cardEl);
          if (menuHit) {
            resolvedByIdx[idx] = menuHit;
          }
        }
        return resolvedByIdx;
      },
    });

    const resolvedMap = execResult?.result || {};
    return posts.map((p) => {
      const hit = resolvedMap[p.cardIdx];
      if (!hit?.postUrl) return p;
      return {
        ...p,
        activityId: hit.activityId || p.activityId,
        postUrl: hit.postUrl,
        hasDirectPostUrl: true,
      };
    });
  } catch {
    return posts;
  }
}

async function savePostsLocally(posts, cityHint) {
  const { localQueue = [], localCards = [], appliedKeys = [], skippedKeys = [], profile = null } = await getStore([
    'localQueue',
    'localCards',
    'appliedKeys',
    'skippedKeys',
    'profile',
  ]);
  const seen = new Set([
    ...appliedKeys,
    ...skippedKeys,
    ...localQueue.flatMap((q) => [q.dedupKey, q.activityId, q.fingerprint, ...(q.contentKeys || [])].filter(Boolean)),
    ...localCards.flatMap((c) =>
      [
        c.dedupKey,
        c.id,
        c.fingerprint,
        ...(c.contentKeys || []),
        ...buildJobDedupeKeys({
          author: c.company,
          company: c.company,
          title: c.title,
          rawBody: c.extractedText || c.summary || '',
          emails: c.emails || [],
          city: c.city,
          experienceMin: c.experienceMin ?? null,
          experienceMax: c.experienceMax ?? null,
        }),
        c.hasDirectPostUrl ? c.postUrl : null,
      ].filter(Boolean)
    ),
  ]);

  let added = 0;
  let duplicate = 0;
  const nextQueue = [...localQueue];
  const nextCards = [...localCards];
  const batchBaseMs = Date.now();
  const newlyAddedCards = [];

  for (let i = 0; i < posts.length; i += 1) {
    const post = posts[i];
    const nowMs = batchBaseMs + (posts.length - i);
    const prelimCard = buildPreliminaryCard(post, cityHint, profile, nowMs);
    const dedupKeys = [
      prelimCard.dedupKey,
      prelimCard.id,
      prelimCard.fingerprint,
      ...(prelimCard.contentKeys || []),
      prelimCard.hasDirectPostUrl ? prelimCard.postUrl : null,
    ].filter(Boolean);
    if (dedupKeys.some((k) => seen.has(k))) {
      duplicate += 1;
      continue;
    }
    dedupKeys.forEach((k) => seen.add(k));

    newlyAddedCards.push(prelimCard);

    // Download/base64 image ONLY if text is short (<120 chars) or lacks job details
    const rawText = String(post.text || '').trim();
    const needsImageOcr = Boolean(post.imageUrl) && (rawText.length < 120 || !hasJobDetailsInText(rawText));
    const img = needsImageOcr ? await fetchImageBase64(post.imageUrl) : null;

    nextQueue.push({
      id: prelimCard.id,
      activityId: post.activityId,
      dedupKey: prelimCard.dedupKey,
      fingerprint: prelimCard.fingerprint,
      contentKeys: prelimCard.contentKeys || [],
      postUrl: prelimCard.postUrl,
      hasDirectPostUrl: prelimCard.hasDirectPostUrl,
      externalLinks: post.externalLinks || [],
      cityHint: prelimCard.city,
      author: post.author || '',
      authorUrl: post.authorUrl || '',
      postedAge: post.postedAge || '',
      postedAt: prelimCard.postedAt,
      text: post.text || '',
      imageUrl: needsImageOcr ? post.imageUrl || '' : '',
      imageBase64: img?.imageBase64 || '',
      imageMimeType: img?.imageMimeType || 'image/jpeg',
      hasImage: Boolean(post.imageUrl),
      hashtags: post.hashtags || [],
      stacks: post.stacks || ['Full Stack'],
      status: 'pending',
      error: null,
      fetchedAt: prelimCard.fetchedAt,
      createdAt: prelimCard.fetchedAt,
    });
    added += 1;
  }

  const cutoffMs = Date.now() - 60 * 24 * 60 * 60 * 1000;
  const allCards = [...newlyAddedCards, ...nextCards].filter(
    (c) =>
      ['Applied', 'applied', 'follow-up'].includes(c.status) ||
      (Date.parse(c.fetchedAt || c.postedAt || '') || Date.now()) >= cutoffMs
  );
  const prunedQueue = nextQueue.filter(
    (q) => q.status === 'pending' || q.status === 'processing' || (Date.parse(q.createdAt || '') || Date.now()) >= cutoffMs
  );

  await setStore({ localQueue: prunedQueue, localCards: allCards });
  return {
    added,
    duplicate,
    totalQueued: prunedQueue.length,
    totalCards: allCards.length,
    newlyAddedCards,
  };
}

function formatDiagnosticsSummary(aggStats, added) {
  const parts = [`${aggStats.matched} matched`];
  if (aggStats.noTech) parts.push(`${aggStats.noTech} no tech`);
  if (aggStats.jobSeeker) parts.push(`${aggStats.jobSeeker} job seeker`);
  if (aggStats.noHiringSignal) parts.push(`${aggStats.noHiringSignal} no hiring`);
  if (aggStats.duplicate) parts.push(`${aggStats.duplicate} duplicate`);
  if (aggStats.avoidKeyword) parts.push(`${aggStats.avoidKeyword} avoided`);
  return `Checked ${aggStats.totalChecked}: ${parts.join(', ')} (${added} new saved)`;
}

function mergeStats(target, src = {}, extraDup = 0) {
  for (const k of [
    'totalChecked',
    'matched',
    'noContainers',
    'jobSeeker',
    'noTech',
    'noHiringSignal',
    'duplicate',
    'noImageOrText',
    'avoidKeyword',
  ]) {
    target[k] = (target[k] || 0) + (src[k] || 0);
  }
  target.duplicate += extraDup;
}

async function getDailyUsageState() {
  const today = new Date().toISOString().slice(0, 10);
  const { dailyScanCap = 25, dailyScanUsage = { date: today, count: 0 } } = await getStore([
    'dailyScanCap',
    'dailyScanUsage',
  ]);
  const count = dailyScanUsage?.date === today ? dailyScanUsage.count || 0 : 0;
  return { today, cap: Number(dailyScanCap) || 25, count };
}

async function incrementDailyUsage() {
  const { today, count } = await getDailyUsageState();
  const next = { date: today, count: count + 1 };
  await setStore({ dailyScanUsage: next });
  return next.count;
}

async function runCityScan({ cityIds = null, scrollSteps = 3, datePosted = 'past-24h' } = {}) {
  stopScanRequested = false;
  const { profile = null } = await getStore(['profile']);
  const allTasks = buildSearchTasksFromProfile(profile, datePosted);
  const tasks = Array.isArray(cityIds) && cityIds.length
    ? allTasks.filter((t) => cityIds.includes(t.id))
    : allTasks;

  if (!tasks.length) {
    return { ok: false, error: 'No search queries matched the selected city/profile.' };
  }

  const usageBefore = await getDailyUsageState();
  const effectiveCap = Math.max(usageBefore.cap, tasks.length);
  if (usageBefore.count >= effectiveCap) {
    const msg = `Daily scan cap reached (${usageBefore.count}/${effectiveCap}). Raise cap in popup to continue.`;
    await setStore({ scanState: { running: false, message: msg } });
    return { ok: false, error: msg };
  }

  const created = await chrome.tabs.create({ url: tasks[0].url, active: false });
  const tabId = created.id;
  let keepTabForLogin = false;

  let totalAdded = 0;
  let anyLayoutChanged = false;
  const allNewCards = [];
  const aggStats = {
    totalChecked: 0,
    matched: 0,
    noContainers: 0,
    jobSeeker: 0,
    noTech: 0,
    noHiringSignal: 0,
    duplicate: 0,
    noImageOrText: 0,
    avoidKeyword: 0,
  };

  try {
    for (let i = 0; i < tasks.length; i += 1) {
      if (stopScanRequested) break;
      const usage = await getDailyUsageState();
      const loopCap = Math.max(usage.cap, tasks.length);
      if (usage.count >= loopCap) {
        await setStore({
          scanState: {
            running: false,
            totalAdded,
            message: `Paused at daily cap (${usage.count}/${loopCap}). ${formatDiagnosticsSummary(aggStats, totalAdded)}`,
          },
        });
        break;
      }

      const task = tasks[i];
      await setStore({
        scanState: {
          running: true,
          currentCity: task.city,
          step: i + 1,
          totalSteps: tasks.length,
          totalAdded,
          message: `[${task.city}] (${i + 1}/${tasks.length}) Searching...`,
        },
      });

      if (i > 0) {
        await chrome.tabs.update(tabId, { url: task.url });
      }
      await waitForTabComplete(tabId, 20000);
      await randomDelay(1800, 3500);
      await incrementDailyUsage();

      const tabInfo = await chrome.tabs.get(tabId);
      if (/linkedin\.com\/(?:uas\/login|checkpoint)/i.test(tabInfo.url || '')) {
        keepTabForLogin = true;
        await chrome.tabs.update(tabId, { active: true }).catch(() => {});
        await setStore({
          scanState: {
            running: false,
            currentCity: task.city,
            step: i + 1,
            totalSteps: tasks.length,
            totalAdded,
            message: 'LinkedIn sign-in / checkpoint required. Sign in and scan again.',
          },
        });
        return { ok: false, needsLinkedInLogin: true };
      }

      await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
      const scanRes = await chrome.tabs.sendMessage(tabId, {
        type: 'SCAN_LINKEDIN_POSTS',
        scrollSteps,
        maxResults: 15,
        cityHint: task.city === 'Remote' ? 'Remote' : task.city,
        profile,
      });

      if (scanRes?.layoutChanged) anyLayoutChanged = true;
      if (scanRes?.ok && Array.isArray(scanRes.posts)) {
        const resolvedPosts = await resolveMissingPostUrlsInMainWorld(tabId, scanRes.posts);
        const saved = await savePostsLocally(resolvedPosts, task.city === 'Remote' ? 'Remote' : task.city);
        totalAdded += saved.added;
        if (saved.newlyAddedCards?.length) allNewCards.push(...saved.newlyAddedCards);
        mergeStats(aggStats, scanRes.stats, saved.duplicate);
      } else if (scanRes?.stats) {
        mergeStats(aggStats, scanRes.stats, 0);
      }

      if (i + 1 < tasks.length) await randomDelay(1500, 4000);
    }
  } finally {
    if (tabId && !keepTabForLogin) {
      await chrome.tabs.remove(tabId).catch(() => {});
    }
  }

  const finalMessage =
    aggStats.totalChecked === 0 && anyLayoutChanged
      ? 'LinkedIn layout may have changed — 0 post containers found.'
      : formatDiagnosticsSummary(aggStats, totalAdded);

  await setStore({
    scanState: {
      running: false,
      currentCity: 'Complete',
      step: tasks.length,
      totalSteps: tasks.length,
      totalAdded,
      layoutChanged: aggStats.totalChecked === 0 && anyLayoutChanged,
      message: finalMessage,
    },
  });

  const { geminiApiKey } = await getStore(['geminiApiKey']);
  if (geminiApiKey && totalAdded > 0) {
    chrome.alarms.create(QUEUE_ALARM_NAME, { delayInMinutes: 0.05 });
  }
  await updateBadgeAndNotify(allNewCards);

  return { ok: true, totalAdded, message: finalMessage };
}

function parseGeminiJsonReply(rawReply = '') {
  const cleaned = String(rawReply || '')
    .replace(/^```json\s*|^```\s*|```\s*$/gi, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const objMatch = cleaned.match(/(?:\[[\s\S]*\]|\{[\s\S]*\})/);
    if (!objMatch) throw new Error('Gemini returned invalid JSON');
    return JSON.parse(objMatch[0]);
  }
}

async function callGemini(parts, apiKey, maxOutputTokens = 1600) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetch(GEMINI_ENDPOINT, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const err = new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 140)}`);
      err.status = res.status;
      throw err;
    }
    const json = await res.json();
    const rawReply = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    return parseGeminiJsonReply(rawReply);
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('Gemini request timed out after 25s. Try again.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function buildResumeProfileWithGemini(resumeText, apiKey) {
  const prompt = `Extract a structured candidate profile from this resume or preference text.
Return ONLY valid JSON with these exact keys:
{
  "name": string (use "Candidate" if no person name is present),
  "totalYearsExp": number,
  "skills": string[],
  "primaryStack": string[],
  "secondaryStack": string[],
  "roleTitles": string[] (3-5 concise job search titles like "PHP Developer", "Laravel Developer", "Full Stack Developer", "React Developer"),
  "preferredCities": string[] (cities found in text or ["Ahmedabad", "Surat", "Gandhinagar", "Vadodara"]),
  "remoteOk": boolean,
  "minSalary": string | null,
  "phone": string | null,
  "noticePeriod": string | null,
  "avoidKeywords": string[] (e.g. ["intern", "internship", "trainee"])
}`;

  const parsed = await callGemini([{ text: prompt }, { text: `Resume:\n${resumeText.slice(0, 6000)}` }], apiKey, 1200);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Gemini could not extract a valid profile from resume text.');
  }
  const normalized = {
    name: String(parsed.name || '').trim() || 'Candidate',
    totalYearsExp: Number.isFinite(Number(parsed.totalYearsExp)) ? Number(parsed.totalYearsExp) : 2.5,
    skills: Array.isArray(parsed.skills) && parsed.skills.length ? parsed.skills : ['PHP', 'Laravel', 'React.js'],
    primaryStack: Array.isArray(parsed.primaryStack) && parsed.primaryStack.length ? parsed.primaryStack : ['PHP', 'Laravel', 'React.js'],
    secondaryStack: Array.isArray(parsed.secondaryStack) ? parsed.secondaryStack : ['Node.js', 'Express.js'],
    roleTitles: Array.isArray(parsed.roleTitles) && parsed.roleTitles.length ? parsed.roleTitles : ['PHP Developer', 'Laravel Developer', 'Full Stack Developer'],
    preferredCities: Array.isArray(parsed.preferredCities) && parsed.preferredCities.length ? parsed.preferredCities : ['Ahmedabad', 'Surat', 'Gandhinagar', 'Vadodara'],
    remoteOk: parsed.remoteOk !== false,
    minSalary: parsed.minSalary || null,
    phone: parsed.phone || null,
    noticePeriod: parsed.noticePeriod || null,
    avoidKeywords: Array.isArray(parsed.avoidKeywords) ? parsed.avoidKeywords : ['intern', 'internship', 'trainee'],
  };
  await setStore({ profile: normalized });
  return normalized;
}

const CARD_SCHEMA_DESC = `{
  "id": string,
  "isEmployerHiring": boolean (false if job-seeker/#OpenToWork or non-employer),
  "isJobPost": boolean (false if tutorial/course/event/promo),
  "title": string,
  "company": string,
  "location": string,
  "workMode": "Remote"|"Hybrid"|"Onsite"|"Unspecified",
  "experienceMin": number|null,
  "experienceMax": number|null,
  "requiredSkills": string[],
  "niceToHaveSkills": string[],
  "salary": string|null,
  "emails": string[],
  "phones": string[],
  "applyLink": string|null,
  "summary": string (concise, max 25 words),
  "matchScore": number (0-100 vs candidate profile),
  "matchReasons": string[],
  "missingSkills": string[]
}`;

async function summarizeImageItemWithGemini(item, apiKey, profile) {
  const profileContext = buildProfilePromptContext(profile);
  const parts = [
    {
      text: `Analyze this LinkedIn post text and attached flyer image against the candidate profile.
${profileContext}
Return ONLY valid JSON matching:
${CARD_SCHEMA_DESC}`,
    },
    { text: `Item id: ${item.id}\nPost Text:\n${(item.text || '').slice(0, 2200)}` },
  ];
  if (item.imageBase64) {
    parts.push({
      inlineData: {
        mimeType: item.imageMimeType || 'image/jpeg',
        data: item.imageBase64,
      },
    });
  }
  return callGemini(parts, apiKey, 1000);
}

async function summarizeTextBatchWithGemini(items, apiKey, profile) {
  const profileContext = buildProfilePromptContext(profile);
  const payload = items.map((it) => ({
    id: it.id,
    author: it.author,
    cityHint: it.cityHint,
    text: (it.text || '').slice(0, 1800),
  }));
  const prompt = `Analyze each LinkedIn post below against the candidate profile.
${profileContext}
Return ONLY a valid JSON array of objects (one per input item, preserving exact "id") matching:
${CARD_SCHEMA_DESC}`;

  const res = await callGemini(
    [{ text: prompt }, { text: `Posts JSON:\n${JSON.stringify(payload)}` }],
    apiKey,
    5000
  );
  return Array.isArray(res) ? res : [res];
}

function buildFinalCardFromGemini(item, parsed) {
  const combined = `${parsed.title || ''} ${(parsed.requiredSkills || []).join(' ')} ${parsed.location || ''} ${parsed.summary || ''} ${item.text || ''}`;
  const city =
    item.cityHint ||
    (combined.match(/\b(Ahmedabad|Surat|Gandhinagar|Vadodara|Gujarat|Remote)\b/i)?.[0] ||
      (/#remotejobs/i.test(combined) ? 'Remote' : 'LinkedIn Post'));

  const expMin = typeof parsed.experienceMin === 'number' ? parsed.experienceMin : null;
  const expMax = typeof parsed.experienceMax === 'number' ? parsed.experienceMax : null;
  const expDisplay =
    expMin !== null ? `${expMin}${expMax !== null ? `–${expMax}` : '+'} yrs` : null;

  const emails = Array.isArray(parsed.emails) ? parsed.emails : [];
  const phones = Array.isArray(parsed.phones) ? parsed.phones : [];
  const reqSkills = Array.isArray(parsed.requiredSkills) ? parsed.requiredSkills : [];
  const niceSkills = Array.isArray(parsed.niceToHaveSkills) ? parsed.niceToHaveSkills : [];
  const title = parsed.title || 'Job Opportunity';
  const contact = extractContactInfo(
    `${parsed.summary || ''}\n${item.text || ''}`,
    [...(item.externalLinks || []), parsed.applyLink].filter(Boolean),
    item.author || '',
    item.authorUrl || ''
  );
  const mergedEmails = [...new Set([...emails.map((e) => e.toLowerCase()), ...contact.emails])];
  const mergedPhones = [...new Set([...phones, ...contact.phones])];
  contact.emails = mergedEmails;
  contact.phones = mergedPhones;

  return {
    id: item.id,
    dedupKey: item.dedupKey,
    fingerprint: item.fingerprint || buildPostFingerprint(item.author, item.text, mergedEmails),
    contentKeys: buildJobDedupeKeys({
      author: item.author || parsed.company,
      company: parsed.company || item.author,
      title,
      rawBody: `${parsed.summary || ''} ${item.text || ''}`,
      emails: mergedEmails,
      city,
      experienceMin: expMin,
      experienceMax: expMax,
    }),
    title,
    author: item.author || '',
    authorUrl: item.authorUrl || '',
    company: parsed.company || item.author || 'LinkedIn Hiring Post',
    location: parsed.location || city,
    city,
    workMode: parsed.workMode || 'Unspecified',
    experience: expDisplay,
    experienceMin: expMin,
    experienceMax: expMax,
    salary: parsed.salary || null,
    requiredSkills: reqSkills,
    niceToHaveSkills: niceSkills,
    skills: [...new Set([...reqSkills, ...niceSkills])],
    targetStacks: inferStacks(combined),
    hashtags: item.hashtags || [],
    emails: mergedEmails,
    phones: mergedPhones,
    contact,
    summary: parsed.summary || '',
    extractedText: item.text || '',
    excerpt: parsed.summary || '',
    postUrl: item.postUrl,
    hasDirectPostUrl: Boolean(item.hasDirectPostUrl && isDirectLinkedInPostUrl(item.postUrl)),
    applyUrl:
      parsed.applyLink ||
      item.externalLinks?.[0] ||
      item.postUrl ||
      (mergedEmails[0] ? `mailto:${mergedEmails[0]}` : 'https://www.linkedin.com'),
    postedAge: item.postedAge || '',
    postedAt: item.postedAt || item.createdAt,
    fetchedAt: item.fetchedAt || item.createdAt,
    hasImage: item.hasImage,
    source: item.hasImage ? 'LinkedIn Post (AI Image)' : 'LinkedIn Post (AI)',
    sourceType: 'live',
    status: 'new',
    followUpDate: null,
    isHiring: true,
    aiSummarized: true,
    matchScore: Math.max(0, Math.min(100, Number(parsed.matchScore ?? 50))),
    matchReasons: Array.isArray(parsed.matchReasons) ? parsed.matchReasons : [],
    missingSkills: Array.isArray(parsed.missingSkills) ? parsed.missingSkills : [],
  };
}

async function processQueueStep() {
  if (queueStepRunning) return { alreadyRunning: true };
  queueStepRunning = true;

  try {
    const { geminiApiKey = '', localQueue = [], profile = null } = await getStore([
      'geminiApiKey',
      'localQueue',
      'profile',
    ]);
    if (!geminiApiKey) {
      return { ok: false, error: 'Add your Gemini API key in Extension Settings first.' };
    }

    const pending = localQueue.filter((q) => q.status === 'pending');
    if (!pending.length) {
      await setStore({ summarizeState: { running: false, message: 'Gemini queue complete.' } });
      return { ok: true, done: true };
    }

    // Batch up to 5 text-only items OR 1 image item
    const firstImage = pending.find((q) => Boolean(q.imageBase64));
    const batch = firstImage
      ? [firstImage]
      : pending.filter((q) => !q.imageBase64).slice(0, 5);
    const batchIds = new Set(batch.map((b) => b.id));

    const markedQueue = localQueue.map((q) =>
      batchIds.has(q.id) ? { ...q, status: 'processing', error: null } : q
    );
    await setStore({
      localQueue: markedQueue,
      summarizeState: {
        running: true,
        message: `AI summarizing ${batch.length} post(s) (${pending.length} left)...`,
      },
    });

    try {
      const results = firstImage
        ? [await summarizeImageItemWithGemini(firstImage, geminiApiKey, profile)]
        : await summarizeTextBatchWithGemini(batch, geminiApiKey, profile);

      const byId = new Map(results.filter(Boolean).map((r) => [r.id, r]));
      const latest = await getStore(['localQueue', 'localCards']);
      let nextCards = [...(latest.localCards || [])];
      const newlyFinalizedCards = [];
      const nextQueue = (latest.localQueue || []).map((q) => {
        if (!batchIds.has(q.id)) return q;
        const parsed = byId.get(q.id) || (batch.length === 1 ? results[0] : null);
        if (!parsed) {
          return applyQueueItemRetry(q, 'Missing item in Gemini batch response', 3);
        }
        // Trust Gemini's structured result directly (no second regex override!)
        if (parsed.isEmployerHiring === false || parsed.isJobPost === false) {
          nextCards = nextCards.filter((c) => c.id !== q.id);
          return {
            ...q,
            status: 'skipped',
            imageBase64: '',
            processedAt: new Date().toISOString(),
            error: 'Skipped by Gemini (not an employer job opening).',
          };
        }

        const card = buildFinalCardFromGemini(q, parsed);
        newlyFinalizedCards.push(card);
        nextCards = [card, ...nextCards.filter((c) => c.id !== card.id)];
        return {
          ...q,
          status: 'done',
          imageBase64: '',
          processedAt: new Date().toISOString(),
          summaryTitle: card.title,
        };
      });

      const morePending = nextQueue.some((q) => q.status === 'pending');
      await setStore({
        localQueue: nextQueue,
        localCards: nextCards,
        summarizeState: {
          running: morePending,
          message: morePending
            ? `Summarized ${batch.length} post(s); resuming remaining...`
            : 'Gemini queue complete.',
        },
      });
      await updateBadgeAndNotify(newlyFinalizedCards);

      if (morePending) {
        chrome.alarms.create(QUEUE_ALARM_NAME, { delayInMinutes: 0.12 });
      }
      return { ok: true, processed: batch.length, morePending };
    } catch (err) {
      const latest = await getStore(['localQueue']);
      const isRateLimit = err.status === 429;
      const nextQueue = (latest.localQueue || []).map((q) => {
        if (!batchIds.has(q.id)) return q;
        if (isRateLimit) {
          return { ...q, status: 'pending', error: err.message };
        }
        return applyQueueItemRetry(q, err.message, 3);
      });
      const morePending = nextQueue.some((q) => q.status === 'pending');
      await setStore({
        localQueue: nextQueue,
        summarizeState: {
          running: morePending,
          message: isRateLimit
            ? 'Gemini 429 rate limit — alarm retrying in 60s...'
            : `Error: ${err.message}`,
        },
      });
      if (morePending) {
        chrome.alarms.create(QUEUE_ALARM_NAME, { delayInMinutes: isRateLimit ? 1.0 : 0.1 });
      }
      return { ok: false, error: err.message };
    }
  } finally {
    queueStepRunning = false;
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'CLEAR_LOCAL_DATA') {
    clearScanDataOnly()
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
  if (msg?.type === 'BUILD_RESUME_PROFILE') {
    (async () => {
      const { geminiApiKey = '' } = await getStore(['geminiApiKey']);
      if (!geminiApiKey) return { ok: false, error: 'Save your Gemini API key first.' };
      const profile = await buildResumeProfileWithGemini(msg.resumeText || '', geminiApiKey);
      if (msg.phone || msg.noticePeriod) {
        profile.phone = msg.phone || profile.phone || null;
        profile.noticePeriod = msg.noticePeriod || profile.noticePeriod || null;
        await setStore({ profile });
      }
      return { ok: true, profile };
    })()
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
  if (msg?.type === 'SAVE_PROFILE_CONTACT') {
    (async () => {
      const { profile = null } = await getStore(['profile']);
      const next = {
        ...(profile || {
          name: 'Candidate',
          totalYearsExp: 2.5,
          skills: ['PHP', 'Laravel', 'React.js'],
          primaryStack: ['PHP', 'Laravel', 'React.js'],
          secondaryStack: ['Node.js', 'Express.js'],
          roleTitles: ['PHP Developer', 'Laravel Developer', 'Full Stack Developer'],
          preferredCities: ['Ahmedabad', 'Surat', 'Gandhinagar', 'Vadodara'],
          remoteOk: true,
          avoidKeywords: ['intern', 'internship', 'trainee'],
        }),
        phone: String(msg.phone || '').trim() || null,
        noticePeriod: String(msg.noticePeriod || '').trim() || null,
      };
      await setStore({ profile: next });
      return { ok: true, profile: next };
    })()
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
  if (msg?.type === 'RETRY_FAILED_QUEUE') {
    (async () => {
      const { localQueue = [] } = await getStore(['localQueue']);
      let resetCount = 0;
      const nextQueue = localQueue.map((q) => {
        if (q.status === 'failed') {
          resetCount += 1;
          return { ...q, status: 'pending', retryCount: 0, error: null };
        }
        return q;
      });
      await setStore({ localQueue: nextQueue });
      if (resetCount > 0) {
        chrome.alarms.create(QUEUE_ALARM_NAME, { delayInMinutes: 0.05 });
      }
      return { ok: true, resetCount };
    })()
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
  if (msg?.type === 'SCAN_CARD_PROGRESS') {
    (async () => {
      const { scanState = {} } = await getStore(['scanState']);
      const prefix = scanState.currentCity ? `[${scanState.currentCity}] ` : '';
      await setStore({
        scanState: {
          ...scanState,
          running: true,
          message: `${prefix}Result ${msg.stepIndex}/${msg.totalCards}: ${msg.statusText} (${msg.matchedCount} matched)`,
        },
      });
    })();
    return false;
  }
  if (msg?.type === 'START_CITY_SCAN') {
    runCityScan({
      cityIds: msg.cityIds || null,
      scrollSteps: msg.scrollSteps || 3,
      datePosted: msg.datePosted || 'past-24h',
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
  if (msg?.type === 'UPDATE_AUTO_SCAN_ALARM') {
    (async () => {
      const config = {
        enabled: Boolean(msg.enabled),
        intervalMinutes: Math.max(180, Math.min(720, Number(msg.intervalMinutes) || 480)),
        maxScansPerDay: Math.max(1, Math.min(20, Number(msg.maxScansPerDay) || 4)),
      };
      await setStore({ autoScanConfig: config });
      await syncAutoScanAlarm();
      return { ok: true, autoScanConfig: config };
    })()
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
  if (msg?.type === 'REFRESH_BADGE') {
    updateBadgeAndNotify([])
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (msg?.type === 'IMPROVE_APPLY_WITH_AI') {
    (async () => {
      const { geminiApiKey = '', profile = null } = await getStore(['geminiApiKey', 'profile']);
      if (!geminiApiKey) return { ok: false, error: 'Save your Gemini API key first.' };
      const card = msg.card || {};
      const profileCtx = buildProfilePromptContext(profile);
      const prompt = `Write a concise, tailored job application email and LinkedIn DM for this candidate and job.
Candidate: ${profileCtx}
${profile?.phone ? `Phone: ${profile.phone}` : ''}
${profile?.noticePeriod ? `Notice period: ${profile.noticePeriod}` : ''}
Job Title: ${card.title || 'Developer'}
Company: ${card.company || 'Hiring Team'}
Author: ${card.author || ''}
Summary/Post: ${(card.summary || card.extractedText || '').slice(0, 700)}

Rules:
- Email body MUST be <= 120 words, mention years of experience, relevant stack, notice period if provided, and include the exact line "Resume attached."
- Return ONLY JSON: { "subject": string, "body": string, "dmText": string }`;
      const parsed = await callGemini([{ text: prompt }], geminiApiKey, 500);
      return {
        ok: true,
        subject: parsed.subject || '',
        body: parsed.body || '',
        dmText: parsed.dmText || '',
      };
    })()
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
  if (msg?.type === 'STOP_CITY_SCAN') {
    stopScanRequested = true;
    sendResponse({ ok: true });
    return false;
  }
  if (msg?.type === 'SCAN_CURRENT_TAB_ONLY') {
    (async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url?.includes('linkedin.com')) {
        return { ok: false, error: 'Open a LinkedIn page first.' };
      }
      const { profile = null } = await getStore(['profile']);
      await setStore({
        scanState: {
          running: true,
          currentCity: 'Current Tab',
          step: 1,
          totalSteps: 1,
          totalAdded: 0,
          message: 'Scanning current tab result by result...',
        },
      });
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
      const res = await chrome.tabs.sendMessage(tab.id, {
        type: 'SCAN_LINKEDIN_POSTS',
        scrollSteps: 4,
        maxResults: 15,
        cityHint: '',
        profile,
      });
      if (!res?.ok) {
        await setStore({
          scanState: { running: false, currentCity: 'Current Tab', message: res?.error || 'Scan failed' },
        });
        return { ok: false, error: res?.error || 'Scan failed' };
      }

      const agg = {
        totalChecked: 0,
        matched: 0,
        noContainers: 0,
        jobSeeker: 0,
        noTech: 0,
        noHiringSignal: 0,
        duplicate: 0,
        noImageOrText: 0,
        avoidKeyword: 0,
      };
      const resolvedPosts = await resolveMissingPostUrlsInMainWorld(tab.id, res.posts || []);
      const saved = await savePostsLocally(resolvedPosts, '');
      mergeStats(agg, res.stats, saved.duplicate);

      const message =
        agg.totalChecked === 0 && res.layoutChanged
          ? 'LinkedIn layout may have changed — 0 post containers found.'
          : formatDiagnosticsSummary(agg, saved.added);

      await setStore({
        scanState: {
          running: false,
          currentCity: 'Current Tab',
          step: 1,
          totalSteps: 1,
          totalAdded: saved.added,
          layoutChanged: Boolean(res.layoutChanged && agg.totalChecked === 0),
          message,
        },
      });

      const { geminiApiKey = '' } = await getStore(['geminiApiKey']);
      if (geminiApiKey && saved.added > 0) {
        chrome.alarms.create(QUEUE_ALARM_NAME, { delayInMinutes: 0.05 });
      }
      await updateBadgeAndNotify(saved.newlyAddedCards || []);
      return {
        ok: true,
        found: resolvedPosts.length,
        checked: agg.totalChecked,
        added: saved.added,
        layoutChanged: Boolean(res.layoutChanged),
        message,
      };
    })()
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
  if (msg?.type === 'START_LOCAL_SUMMARIZE') {
    processQueueStep()
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
  return false;
});
