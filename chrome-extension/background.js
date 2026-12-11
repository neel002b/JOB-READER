function buildPastWeekSearchUrl(query) {
  return `https://www.linkedin.com/search/results/content/?keywords=${encodeURIComponent(
    query
  )}&origin=CLUSTER_EXPANSION&datePosted=%5B%22past-week%22%5D&sortBy=%5B%22date_posted%22%5D`;
}

// Follows LinkedIn Boolean precedence: "" -> () -> NOT -> AND -> OR (uppercase operators, <= 4 per query)
const cityQueries = (city) => [
  `hiring AND ${city} AND ("PHP developer" OR "Laravel developer" OR "Node.js developer") NOT intern`,
  `(PHP OR Laravel) AND hiring AND (${city} OR #${city}Jobs) NOT intern`,
];

export const CITY_SEARCHES = [
  {
    id: 'ahmedabad',
    city: 'Ahmedabad',
    queries: cityQueries('Ahmedabad'),
  },
  {
    id: 'surat',
    city: 'Surat',
    queries: cityQueries('Surat'),
  },
  {
    id: 'gandhinagar',
    city: 'Gandhinagar',
    queries: cityQueries('Gandhinagar'),
  },
  {
    id: 'vadodara',
    city: 'Vadodara',
    queries: cityQueries('Vadodara'),
  },
  {
    id: 'hashtags',
    city: 'Hashtags',
    queries: [
      'hiring AND remote AND India AND ("PHP developer" OR "Laravel developer") NOT intern',
      'hiring AND remote AND India AND ("Node.js developer" OR Express) NOT intern',
    ],
  },
];

const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let stopScanRequested = false;
let summarizeRunning = false;

async function getStore(keys) {
  return chrome.storage.local.get(keys);
}

async function setStore(obj) {
  return chrome.storage.local.set(obj);
}

async function clearScanDataOnly() {
  await setStore({
    storageVersion: 2,
    localCards: [],
    localQueue: [],
    scanState: {
      running: false,
      currentCity: '',
      step: 0,
      totalSteps: 0,
      totalAdded: 0,
      message: 'Old data cleared. Ready for a clean scan!',
    },
  });
}

async function ensureCleanStorageV2() {
  const { storageVersion = 1 } = await getStore(['storageVersion']);
  if (storageVersion < 2) {
    await clearScanDataOnly();
  }
}

ensureCleanStorageV2().catch(() => {});
chrome.runtime.onInstalled.addListener(() => {
  ensureCleanStorageV2().catch(() => {});
});

async function fetchImageBase64(imageUrl) {
  if (!imageUrl) return null;
  try {
    const res = await fetch(imageUrl);
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength > 3.5 * 1024 * 1024) return null;

    const bytes = new Uint8Array(buf);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return {
      imageBase64: btoa(binary),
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
  const q = [post.author ? `"${post.author}"` : '', snippet || `PHP Laravel Hiring ${cityHint || ''}`]
    .filter(Boolean)
    .join(' ')
    .trim();
  return `https://www.linkedin.com/search/results/content/?keywords=${encodeURIComponent(q)}&datePosted=%5B%22past-week%22%5D&sortBy=%5B%22date_posted%22%5D`;
}

function extractCompanyDomainSlug(company = '', rawBody = '', emails = []) {
  const emailList = emails || [];
  for (const em of emailList) {
    const domain = String(em).toLowerCase().split('@')[1] || '';
    const domainName = domain.split('.')[0] || '';
    if (domainName && !/^(gmail|yahoo|outlook|hotmail|proton|icloud|zoho|live)$/i.test(domainName)) {
      return domainName.replace(/[^a-z0-9]/g, '');
    }
    const localPrefix = String(em).toLowerCase().split('@')[0] || '';
    const parts = localPrefix.split(/[._-]/).filter((p) => p.length >= 4 && !/^(hr|jobs|career|careers|info|admin|talent)$/i.test(p));
    if (parts.length > 1) return parts[parts.length - 1].replace(/[^a-z0-9]/g, '');
  }
  const atMatch = String(rawBody || '').match(/\b(?:at|join)\s+([A-Z][A-Za-z0-9]{2,24})\b/);
  if (atMatch) return atMatch[1].toLowerCase();
  return String(company || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 20);
}

function buildJobDedupeKeys({ author = '', company = '', rawBody = '', emails = [], city = '', stacks = [] }) {
  const keys = [];
  for (const em of emails || []) {
    const clean = String(em).trim().toLowerCase();
    if (clean) keys.push(`email:${clean}`);
  }
  const cleanDesc = String(rawBody || '')
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/#\S+/g, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (cleanDesc.length >= 30) {
    keys.push(`desc:${cleanDesc.slice(0, 110)}`);
  }
  const orgSlug = extractCompanyDomainSlug(company || author, rawBody, emails);
  const stackKey = (stacks?.[0] || 'php').toLowerCase().replace(/[^a-z0-9]/g, '');
  const cityKey = String(city || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (orgSlug.length >= 3 && stackKey && cityKey) {
    keys.push(`orgrole:${orgSlug}|${stackKey}|${cityKey}`);
  }
  return [...new Set(keys)];
}

function buildPostFingerprint(author = '', rawBody = '', emails = []) {
  const normAuthor = String(author || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 32);
  const normBody = String(rawBody || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 96);
  const firstEmail = (emails?.[0] || '').toLowerCase();
  return `fp-${normAuthor}|${firstEmail}|${normBody}`;
}

function buildPreliminaryCard(post, cityHint) {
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
  const title = firstLine ? firstLine.slice(0, 95) : `${(post.stacks || ['PHP']).join(' / ')} Hiring Post`;

  const hasDirectPostUrl = Boolean(post.hasDirectPostUrl && isDirectLinkedInPostUrl(post.postUrl));
  const postLink = hasDirectPostUrl ? post.postUrl : buildTargetedFallbackUrl(post, city);
  const applyLink = post.externalLinks?.[0] || postLink || (emails[0] ? `mailto:${emails[0]}` : 'https://www.linkedin.com');
  const cleanId = String(post.activityId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const fingerprint = buildPostFingerprint(post.author || '', rawBody, emails);
  const targetStacks = inferStacks(combined);
  const contentKeys = buildJobDedupeKeys({
    author: post.author || '',
    company: post.sourceName || '',
    rawBody,
    emails,
    city,
    stacks: targetStacks,
  });

  return {
    id: `post-${cleanId}`,
    dedupKey: hasDirectPostUrl ? postLink : `text-${cleanId}`,
    fingerprint,
    contentKeys,
    title,
    company: post.author || post.sourceName || `LinkedIn (${city})`,
    postedAge: post.postedAge || '',
    location: city,
    city,
    experience: combined.match(/(\d+\s*[-–to]+\s*\d+\s*years?|\d+\+?\s*years?)/i)?.[0] || null,
    salary: null,
    skills: post.stacks || ['PHP'],
    targetStacks: inferStacks(combined),
    hashtags: post.hashtags || [],
    emails,
    phones: [],
    summary: (rawBody || 'Attached hiring image — summarizing with Gemini...').slice(0, 550),
    extractedText: rawBody,
    description: [
      rawBody || 'Attached hiring flyer image.',
      emails.length ? `\nEmail: ${emails.join(', ')}` : null,
      post.externalLinks?.length ? `\nDirect Links: ${post.externalLinks.join(', ')}` : null,
    ]
      .filter(Boolean)
      .join('\n'),
    excerpt: rawBody.slice(0, 220),
    postUrl: postLink,
    hasDirectPostUrl,
    applyUrl: applyLink,
    hasImage: Boolean(post.imageUrl),
    source: post.hasImage ? 'LinkedIn Post (Image + Text)' : 'LinkedIn Post',
    sourceType: 'live',
    postedAt: new Date().toISOString(),
    status: 'new',
    isHiring: true,
    aiSummarized: false,
  };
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

          // Walk up at most 5 React parent fibers strictly owning this single card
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
              btn.querySelector('svg[id*="overflow" i], svg[data-test-icon*="overflow" i], svg[data-test-icon*="ellipsis" i]') ||
              btn.querySelectorAll('circle').length === 3;
            const label = (btn.innerText || btn.getAttribute('aria-label') || '').trim();
            if (hasOverflowSvg || /^[•.…]{3}$/.test(label)) {
              return btn;
            }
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

            // Click "Copy link to post" while intercepting navigator.clipboard.writeText in-memory (no clipboard overwrite)
            const copyCandidates = Array.from(
              document.querySelectorAll(
                '[role="menuitem"], [role="option"], .artdeco-dropdown__item, li button, div[role="button"]'
              )
            ).filter((el) => /copy\s+link(?:\s+to\s+post)?/i.test((el.innerText || el.textContent || '').trim()));

            if (copyCandidates.length) {
              let capturedUrl = '';
              const origClipboard = navigator.clipboard;
              const origWriteText = origClipboard?.writeText;
              try {
                if (origClipboard && typeof origWriteText === 'function') {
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
                    delete origClipboard.writeText;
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

          let hit = scanCardReactTree(cardEl);
          if (hit) {
            resolvedByIdx[idx] = hit;
            continue;
          }

          // Layer 4 fallback: inspect card overflow menu ("•••") / "Copy link to post" in memory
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
  const { localQueue = [], localCards = [], appliedKeys = [] } = await getStore([
    'localQueue',
    'localCards',
    'appliedKeys',
  ]);
  const seen = new Set([
    ...appliedKeys,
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
          rawBody: c.extractedText || c.summary || '',
          emails: c.emails || [],
          city: c.city,
          stacks: c.targetStacks || [],
        }),
        c.hasDirectPostUrl ? c.postUrl : null,
      ].filter(Boolean)
    ),
  ]);

  let added = 0;
  const nextQueue = [...localQueue];
  const nextCards = [...localCards];
  const batchBaseMs = Date.now();
  const newlyAddedCards = [];

  for (let i = 0; i < posts.length; i += 1) {
    const post = posts[i];
    const prelimCard = buildPreliminaryCard(post, cityHint);
    const dedupKeys = [
      prelimCard.dedupKey,
      prelimCard.id,
      prelimCard.fingerprint,
      ...(prelimCard.contentKeys || []),
      prelimCard.hasDirectPostUrl ? prelimCard.postUrl : null,
    ].filter(Boolean);
    if (dedupKeys.some((k) => seen.has(k))) continue;
    dedupKeys.forEach((k) => seen.add(k));

    const fetchedAt = new Date(batchBaseMs + (posts.length - i)).toISOString();
    prelimCard.fetchedAt = fetchedAt;
    prelimCard.postedAt = fetchedAt;
    newlyAddedCards.push(prelimCard);

    // Queue for 1-by-1 Gemini Flash refinement (reads flyer image + full summary)
    const img = post.imageUrl ? await fetchImageBase64(post.imageUrl) : null;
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
      postedAge: post.postedAge || '',
      text: post.text || '',
      imageUrl: post.imageUrl || '',
      imageBase64: img?.imageBase64 || '',
      imageMimeType: img?.imageMimeType || 'image/jpeg',
      hasImage: Boolean(post.imageUrl),
      hashtags: post.hashtags || [],
      stacks: post.stacks || ['PHP'],
      status: 'pending',
      error: null,
      fetchedAt,
      createdAt: fetchedAt,
    });
    added += 1;
  }

  const cutoffMs = Date.now() - 60 * 24 * 60 * 60 * 1000;
  const allCards = [...newlyAddedCards, ...nextCards].filter(
    (c) => c.status === 'Applied' || (Date.parse(c.fetchedAt || c.postedAt || '') || Date.now()) >= cutoffMs
  );
  const prunedQueue = nextQueue.filter(
    (q) => q.status === 'pending' || q.status === 'processing' || (Date.parse(q.createdAt || '') || Date.now()) >= cutoffMs
  );

  await setStore({ localQueue: prunedQueue, localCards: allCards });
  return { added, totalQueued: prunedQueue.length, totalCards: allCards.length };
}

async function runCityScan({ cityIds = ['ahmedabad', 'surat', 'gandhinagar', 'vadodara', 'hashtags'], scrollSteps = 4 } = {}) {
  stopScanRequested = false;
  const selectedCities = CITY_SEARCHES.filter((c) => cityIds.includes(c.id));
  if (!selectedCities.length) return { ok: false, error: 'No valid cities selected.' };

  const tasks = [];
  for (const c of selectedCities) {
    for (const query of c.queries) {
      tasks.push({ city: c.city, query, url: buildPastWeekSearchUrl(query) });
    }
  }

  let [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let tabId = activeTab?.id;
  if (!tabId || !activeTab.url?.includes('linkedin.com')) {
    const created = await chrome.tabs.create({ url: tasks[0].url });
    tabId = created.id;
  }

  let totalAdded = 0;

  for (let i = 0; i < tasks.length; i += 1) {
    if (stopScanRequested) break;
    const task = tasks[i];

    await setStore({
      scanState: {
        running: true,
        currentCity: task.city,
        step: i + 1,
        totalSteps: tasks.length,
        totalAdded,
        message: `Searching "${task.query}" (${i + 1}/${tasks.length})...`,
      },
    });

    await chrome.tabs.update(tabId, { url: task.url });
    await waitForTabComplete(tabId, 20000);
    await sleep(2200);

    const tabInfo = await chrome.tabs.get(tabId);
    if (/linkedin\.com\/(?:uas\/login|checkpoint)/i.test(tabInfo.url || '')) {
      await setStore({
        scanState: {
          running: false,
          currentCity: task.city,
          step: i + 1,
          totalSteps: tasks.length,
          totalAdded,
          message: 'LinkedIn sign-in required in Chrome. Sign in and click Scan again.',
        },
      });
      return { ok: false, needsLinkedInLogin: true };
    }

    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    const scanRes = await chrome.tabs.sendMessage(tabId, {
      type: 'SCAN_LINKEDIN_POSTS',
      scrollSteps,
      maxResults: 10,
      cityHint: task.city === 'Hashtags' ? '' : task.city,
    });

    if (scanRes?.ok && Array.isArray(scanRes.posts)) {
      const resolvedPosts = await resolveMissingPostUrlsInMainWorld(tabId, scanRes.posts);
      const saved = await savePostsLocally(resolvedPosts, task.city === 'Hashtags' ? '' : task.city);
      totalAdded += saved.added;
    }

    if (i + 1 < tasks.length) await sleep(1200);
  }

  await setStore({
    scanState: {
      running: false,
      currentCity: 'Complete',
      step: tasks.length,
      totalSteps: tasks.length,
      totalAdded,
      message: `Done! Saved ${totalAdded} new post(s) locally in Chrome storage.`,
    },
  });

  // Start 1-by-1 local Gemini summarization automatically if API key is configured
  const { geminiApiKey } = await getStore(['geminiApiKey']);
  if (geminiApiKey && totalAdded > 0) {
    runLocalGeminiQueue().catch(() => {});
  }

  return { ok: true, totalAdded };
}

function inferStacks(text) {
  const out = [];
  if (/\bphp\b|#phpdevl?oper|#phpjobs|#phplaravel/i.test(text)) out.push('PHP');
  if (/\blaravel\b|#laraveldevl?oper|#phplaravel/i.test(text)) out.push('PHP Laravel');
  if (/\bphp\b/i.test(text) && /\b(ai|openai|llm|chatgpt)\b/i.test(text)) out.push('PHP AI');
  if (/\blaravel\b/i.test(text) && /\b(ai|openai|llm|chatgpt)\b/i.test(text)) out.push('Laravel AI');
  if (/\blaravel\b/i.test(text) && /\breact(?:\.?js)?\b/i.test(text)) out.push('Laravel React');
  if (/\b(?:node\.?js|nodejs|express(?:\.?js)?)\b|#(?:nodejs|expressjs|nodedeveloper)\b/i.test(text)) {
    out.push('Node + Express');
  }
  return out.length ? out : ['PHP'];
}

const MANDATORY_HIRING_RX = /\bhiring\b|#(?:hiring|techhiring|contracthiring|hiringnow|wearehiring|nowhiring)\b/i;
const MANDATORY_TECH_RX =
  /\b(?:php|laravel|core\s*php|php\s*[78](?:\.\d)?|node\.?js|nodejs|express(?:\.?js)?)\b|#(?:phpdeveloper|phpdevloper|laraveldeveloper|laraveldevloper|phpjobs|phplaravel|phplaraveldeveloper|phplaraveldevlopwer|nodejs|expressjs|nodedeveloper)\b/i;
const JOB_SEEKER_RX =
  /\b(?:i\s+am\s+(?:currently\s+)?(?:actively\s+)?(?:looking|searching|seeking)\s+for\s+(?:a\s+)?(?:job|opportunity|opportunities|role|position)|i['’]?m\s+(?:currently\s+)?(?:actively\s+)?(?:looking|searching|seeking)\s+for\s+(?:a\s+)?(?:job|opportunity|role)|i\s+have\s+\d+\+?\s*years?\s+of\s+experience|available\s+to\s+join\s+(?:within|immediately)|immediately\s+available\s+for|open\s+to\s+work|currently\s+unemployed|laid\s+off|lost\s+my\s+job|please\s+(?:help\s+me\s+find|refer\s+me)|if\s+(?:anyone|you)\s+(?:is|are)\s+hiring|seeking\s+(?:my\s+)?next\s+(?:opportunity|role))\b|#(?:opentowork|jobseeker|lookingforjob|openforwork|needajob)\b/i;

function parseGeminiJsonReply(rawReply = '') {
  const cleaned = String(rawReply || '')
    .replace(/^```json\s*|^```\s*|```\s*$/gi, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const objMatch = cleaned.match(/\{[\s\S]*\}/);
    if (!objMatch) throw new Error('Gemini returned invalid JSON');
    return JSON.parse(objMatch[0]);
  }
}

async function summarizeOneItemWithGemini(item, apiKey) {
  const parts = [
    {
      text: `Extract structured job hiring info from BOTH the LinkedIn post text AND any attached flyer image.
DEFAULT HIRING CHECKLIST (ALL 4 MUST PASS):
1. "isEmployerHiring": true ONLY if a company, HR, or recruiter is hiring candidates. Set false if a developer/job-seeker is asking for a job (e.g. "I am looking for a job", "I have 4+ years experience", "#OpenToWork", "refer me").
2. "isHiring": true ONLY if actively hiring (e.g. "We are hiring", "Hiring", "Vacancy", "Send CV"). Set false for tutorials, courses, or job-seeker posts.
3. "matchesTargetTech": true ONLY if hiring for PHP, Laravel, or Node.js / Express.
4. When all pass, ALWAYS include "Hiring" and the stack ("PHP" / "Laravel" / "Node.js") in "summary".
Return ONLY valid JSON:
{"isEmployerHiring":boolean,"isHiring":boolean,"matchesTargetTech":boolean,"title":string,"company":string,"location":string,"experience":string|null,"salary":string|null,"skills":string[],"emails":string[],"phones":string[],"summary":string,"extractedText":string}`,
    },
  ];
  if (item.text) parts.push({ text: `Post Text:\n${item.text.slice(0, 2200)}` });
  if (item.imageBase64) {
    parts.push({
      inlineData: {
        mimeType: item.imageMimeType || 'image/jpeg',
        data: item.imageBase64,
      },
    });
  }

  const res = await fetch(GEMINI_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 900,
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
}

async function runLocalGeminiQueue() {
  if (summarizeRunning) return { alreadyRunning: true };
  summarizeRunning = true;

  try {
    const { geminiApiKey } = await getStore(['geminiApiKey']);
    if (!geminiApiKey) {
      return { ok: false, error: 'Add your Gemini API key in Extension Settings first.' };
    }

    for (let step = 0; step < 30; step += 1) {
      const { localQueue = [], localCards = [] } = await getStore(['localQueue', 'localCards']);
      const idx = localQueue.findIndex((q) => q.status === 'pending');
      if (idx < 0) break;

      const item = { ...localQueue[idx], status: 'processing', error: null };
      localQueue[idx] = item;
      const pendingLeft = localQueue.filter((q) => q.status === 'pending' || q.status === 'processing').length;
      await setStore({
        localQueue,
        summarizeState: { running: true, message: `Summarizing (${pendingLeft} left): ${item.author || 'post'}...` },
      });

      try {
        const parsed = await summarizeOneItemWithGemini(item, geminiApiKey);
        const combined = `${parsed.title || ''} ${(parsed.skills || []).join(' ')} ${parsed.location || ''} ${parsed.summary || ''} ${parsed.extractedText || ''} ${item.text || ''}`;
        const hasHiringKeyword = MANDATORY_HIRING_RX.test(combined);
        const hasTargetTech = parsed.matchesTargetTech !== false && MANDATORY_TECH_RX.test(combined);
        const isJobSeeker = parsed.isEmployerHiring === false || JOB_SEEKER_RX.test(combined);

        if (isJobSeeker || parsed.isHiring === false || !hasHiringKeyword || !hasTargetTech) {
          const reason = isJobSeeker
            ? 'Skipped: job seeker / OpenToWork post (not hiring).'
            : !hasHiringKeyword
              ? 'Skipped: mandatory "Hiring" keyword not found.'
              : 'Skipped: mandatory PHP / Laravel / Node.js keyword not found.';
          const latest = await getStore(['localQueue', 'localCards']);
          const q2 = (latest.localQueue || []).map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: 'skipped',
                  imageBase64: '',
                  processedAt: new Date().toISOString(),
                  error: reason,
                }
              : q
          );
          const cardsNext = (latest.localCards || []).filter((c) => c.id !== item.id);
          await setStore({
            localQueue: q2,
            localCards: cardsNext,
            summarizeState: { running: true, message: reason },
          });
          const morePending = q2.some((q) => q.status === 'pending');
          if (!morePending) break;
          await sleep(2500);
          continue;
        }

        const rawSummary = parsed.summary || '';
        const guaranteedSummary = MANDATORY_HIRING_RX.test(rawSummary)
          ? rawSummary
          : `Hiring: ${rawSummary || parsed.title || 'PHP / Laravel Developer'}`;

        const city =
          item.cityHint ||
          (combined.match(/\b(Ahmedabad|Surat|Gandhinagar|Vadodara|Gujarat|Remote)\b/i)?.[0] ||
            (/#remotejobs/i.test(combined) ? 'Remote' : 'LinkedIn Post'));

        const card = {
          id: item.id,
          dedupKey: item.dedupKey,
          fingerprint: item.fingerprint || buildPostFingerprint(item.author, parsed.extractedText || item.text, parsed.emails),
          contentKeys: buildJobDedupeKeys({
            author: item.author || parsed.company,
            company: parsed.company || item.author,
            rawBody: parsed.extractedText || item.text || parsed.summary || '',
            emails: parsed.emails || [],
            city,
            stacks: inferStacks(combined),
          }),
          title: parsed.title || 'Hiring: PHP / Laravel Developer',
          company: parsed.company || 'LinkedIn Hiring Post',
          location: parsed.location || city,
          city,
          experience: parsed.experience || null,
          salary: parsed.salary || null,
          skills: Array.isArray(parsed.skills) ? parsed.skills : [],
          targetStacks: inferStacks(combined),
          hashtags: item.hashtags || [],
          emails: Array.isArray(parsed.emails) ? parsed.emails : [],
          phones: Array.isArray(parsed.phones) ? parsed.phones : [],
          summary: guaranteedSummary,
          extractedText: parsed.extractedText || item.text || '',
          description: [
            guaranteedSummary,
            parsed.experience ? `Experience: ${parsed.experience}` : null,
            parsed.emails?.length ? `Email: ${parsed.emails.join(', ')}` : null,
            parsed.phones?.length ? `Phone: ${parsed.phones.join(', ')}` : null,
            parsed.extractedText ? `\n--- Flyer / Post Text ---\n${parsed.extractedText}` : null,
          ]
            .filter(Boolean)
            .join('\n'),
          excerpt: guaranteedSummary,
          postUrl: item.postUrl,
          hasDirectPostUrl: Boolean(item.hasDirectPostUrl && isDirectLinkedInPostUrl(item.postUrl)),
          applyUrl:
            item.externalLinks?.[0] ||
            item.postUrl ||
            (parsed.emails?.[0] ? `mailto:${parsed.emails[0]}` : 'https://www.linkedin.com'),
          postedAge: item.postedAge || '',
          hasImage: item.hasImage,
          source: item.hasImage ? 'LinkedIn Post (AI Image)' : 'LinkedIn Post (AI)',
          sourceType: 'live',
          fetchedAt: item.fetchedAt || item.createdAt,
          postedAt: item.createdAt,
          isHiring: parsed.isHiring !== false,
          aiSummarized: true,
        };

        const latest = await getStore(['localQueue', 'localCards']);
        const q2 = latest.localQueue || [];
        const qIdx = q2.findIndex((q) => q.id === item.id);
        if (qIdx >= 0) {
          q2[qIdx] = {
            ...q2[qIdx],
            status: 'done',
            imageBase64: '',
            processedAt: new Date().toISOString(),
            summaryTitle: card.title,
          };
        }
        const cardsNext = [card, ...(latest.localCards || []).filter((c) => c.id !== card.id)];
        await setStore({ localQueue: q2, localCards: cardsNext });

        const morePending = q2.some((q) => q.status === 'pending');
        if (!morePending) break;
        await sleep(7500);
      } catch (err) {
        const latest = await getStore(['localQueue']);
        const q2 = latest.localQueue || [];
        const qIdx = q2.findIndex((q) => q.id === item.id);
        if (qIdx >= 0) {
          q2[qIdx] = {
            ...q2[qIdx],
            status: err.status === 429 ? 'pending' : 'failed',
            error: err.message,
          };
          await setStore({ localQueue: q2 });
        }
        if (err.status === 429) {
          await setStore({ summarizeState: { running: true, message: 'Gemini rate limit (429) — waiting 60s...' } });
          await sleep(60000);
          continue;
        }
        // Keep processing remaining queued items even if 1 item failed
        if (q2.some((q) => q.status === 'pending')) {
          await sleep(2500);
          continue;
        }
        break;
      }
    }
    await setStore({ summarizeState: { running: false, message: 'Gemini 1-by-1 summary complete.' } });
    return { ok: true };
  } finally {
    summarizeRunning = false;
  }
}

function scoreCardLocally(card, promptText = '') {
  const hay = `${card.title || ''} ${card.company || ''} ${card.city || ''} ${card.experience || ''} ${(card.skills || []).join(' ')} ${(card.targetStacks || []).join(' ')} ${card.summary || ''} ${card.extractedText || ''}`.toLowerCase();
  let score = 40;
  if (/\blaravel\b/i.test(hay)) score += 20;
  if (/\bphp\b/i.test(hay)) score += 15;
  if (/\breact\b|\binertia\b/i.test(hay)) score += 10;
  if (/\bopenai\b|\bai\b|\bllm\b/i.test(hay)) score += 8;
  if (/\b(?:2|3|4)\s*[-–to]*\s*(?:3|4|5)?\s*\+?\s*yrs?\b|\b[123]\s*[-–]\s*[345]\s*years?\b/i.test(hay)) score += 12;
  if (/\b(5|6|7|8|10)\+?\s*years?\b/i.test(hay) && !/\b[123]\s*[-–]\s*[34]\b/i.test(hay)) score -= 22;
  if (/\bhiring\b/i.test(hay)) score += 5;

  const queryTerms = promptText
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 2 && !/^(find|jobs|for|with|and|the|best|top)$/i.test(w));
  let matchedTerms = 0;
  for (const t of queryTerms) {
    if (hay.includes(t)) matchedTerms += 1;
  }
  score += Math.min(20, matchedTerms * 5);

  const bounded = Math.max(10, Math.min(99, score));
  const reasons = [
    /\blaravel\b/i.test(hay) ? 'Laravel' : /\bphp\b/i.test(hay) ? 'PHP' : null,
    card.experience || null,
    card.city && card.city !== 'LinkedIn Post' ? card.city : null,
  ].filter(Boolean);
  return { id: card.id, score: bounded, reason: reasons.join(' · ') || 'Matches PHP/Laravel profile' };
}

async function aiFilterLocalCards({ prompt = '', limit = 4, cardIds = null } = {}) {
  const { localCards = [], geminiApiKey = '' } = await getStore(['localCards', 'geminiApiKey']);
  const pool = Array.isArray(cardIds) && cardIds.length
    ? localCards.filter((c) => cardIds.includes(c.id))
    : localCards;

  if (!pool.length) {
    return { ok: false, error: 'No local cards available to filter yet.' };
  }

  const targetCount = Math.max(2, Math.min(4, Number(limit) || 4));
  const candidates = pool.slice(0, 35).map((c) => ({
    id: c.id,
    title: c.title,
    company: c.company,
    city: c.city,
    experience: c.experience || 'Unspecified',
    stacks: c.targetStacks || [],
    summary: (c.summary || c.extractedText || '').slice(0, 260),
  }));

  if (!geminiApiKey) {
    const picks = candidates
      .map((c) => scoreCardLocally(c, prompt))
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.min(targetCount, candidates.length));
    return { ok: true, mode: 'local-rank', picks };
  }

  const filterPrompt = (prompt || '').trim() || 'Best PHP/Laravel/React/AI roles for 2-4 years experience in Gujarat or Remote';
  const systemText = `You are filtering LinkedIn job cards for Neel Bhalodiya (2.5 yrs PHP, Laravel, React.js, Inertia.js, MySQL, PostgreSQL, Stripe, OpenAI API; target Ahmedabad, Surat, Gandhinagar, Vadodara, Remote/Contract).
Filter request: "${filterPrompt}"
Select STRICTLY 2 to ${targetCount} BEST matching hiring jobs (or fewer only if fewer candidates exist). Prefer active Hiring posts matching PHP/Laravel and 2-4 years experience.
Return ONLY valid JSON:
{"picks":[{"id":string,"score":number,"reason":string}]}`;

  try {
    const res = await fetch(GEMINI_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-goog-api-key': geminiApiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: systemText },
              { text: `Candidates JSON:\n${JSON.stringify(candidates)}` },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 450,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) {
      throw new Error(`Gemini HTTP ${res.status}`);
    }

    const json = await res.json();
    const rawReply = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const cleaned = rawReply.replace(/^```json\s*|^```\s*|```\s*$/gi, '').trim();
    const parsed = JSON.parse(cleaned);
    const validIds = new Set(pool.map((c) => c.id));
    const picks = (Array.isArray(parsed.picks) ? parsed.picks : [])
      .filter((p) => p?.id && validIds.has(p.id))
      .slice(0, targetCount);

    if (!picks.length) {
      throw new Error('No picks returned by Gemini');
    }

    return { ok: true, mode: 'gemini', picks };
  } catch (err) {
    const picks = candidates
      .map((c) => scoreCardLocally(c, prompt))
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.min(targetCount, candidates.length));
    return { ok: true, mode: 'local-fallback', warning: err.message, picks };
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'CLEAR_LOCAL_DATA') {
    clearScanDataOnly()
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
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
    runCityScan({ cityIds: msg.cityIds, scrollSteps: msg.scrollSteps || 4 })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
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
        maxResults: 10,
        cityHint: '',
      });
      if (!res?.ok) {
        await setStore({
          scanState: { running: false, currentCity: 'Current Tab', message: res?.error || 'Scan failed' },
        });
        return { ok: false, error: res?.error || 'Scan failed' };
      }
      const resolvedPosts = await resolveMissingPostUrlsInMainWorld(tab.id, res.posts || []);
      const saved = await savePostsLocally(resolvedPosts, '');
      const checked = res.totalChecked || resolvedPosts.length;
      await setStore({
        scanState: {
          running: false,
          currentCity: 'Current Tab',
          step: 1,
          totalSteps: 1,
          totalAdded: saved.added,
          message: `Checked ${checked} result(s): ${resolvedPosts.length} PHP/Laravel match(es), ${saved.added} new card(s) saved.`,
        },
      });
      return {
        ok: true,
        found: resolvedPosts.length,
        checked,
        added: saved.added,
      };
    })()
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
  if (msg?.type === 'START_LOCAL_SUMMARIZE') {
    runLocalGeminiQueue()
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
  if (msg?.type === 'AI_FILTER_LOCAL_CARDS') {
    aiFilterLocalCards({
      prompt: msg.prompt || '',
      limit: msg.limit || 4,
      cardIds: msg.cardIds || null,
    })
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
  return false;
});
