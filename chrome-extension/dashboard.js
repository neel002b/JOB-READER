const cardsGrid = document.getElementById('cardsGrid');
const summaryBar = document.getElementById('summaryBar');
const searchInput = document.getElementById('searchInput');
const syncNetlifyBtn = document.getElementById('syncNetlifyBtn');
const summarizeMoreBtn = document.getElementById('summarizeMoreBtn');
const clearAllBtn = document.getElementById('clearAllBtn');
const expFilterBtn = document.getElementById('expFilterBtn');
const toggleAppliedBtn = document.getElementById('toggleAppliedBtn');
const aiPromptInput = document.getElementById('aiPromptInput');
const aiPickCount = document.getElementById('aiPickCount');
const aiFilterBtn = document.getElementById('aiFilterBtn');
const aiResetBtn = document.getElementById('aiResetBtn');
const aiFilterStatus = document.getElementById('aiFilterStatus');

let activeCity = 'All';
let exp2to4Only = false;
let hideApplied = true;
let aiPicksMap = null; // Map<cardId, { score, reason, rank }>

function parsePostedAgeMinutes(ageStr = '', fallbackIso = '') {
  const s = String(ageStr || '').trim().toLowerCase();
  if (!s) return 100000;
  if (s.includes('just') || s.includes('now')) return 0;
  const m = s.match(/(\d+)\s*(m|h|d|w|mo)/);
  if (m) {
    const val = Number(m[1]);
    const unit = m[2];
    if (unit === 'm') return val;
    if (unit === 'h') return val * 60;
    if (unit === 'd') return val * 1440;
    if (unit === 'w') return val * 10080;
    if (unit === 'mo') return val * 43200;
  }
  const ts = Date.parse(fallbackIso || '');
  return Number.isNaN(ts) ? 100000 : Math.max(0, (Date.now() - ts) / 60000);
}

function isCardApplied(card, appliedSet) {
  return (
    card.status === 'Applied' ||
    appliedSet.has(card.id) ||
    (card.dedupKey && appliedSet.has(card.dedupKey)) ||
    (card.fingerprint && appliedSet.has(card.fingerprint))
  );
}

function matches2To4Years(card) {
  const hay = `${card.experience || ''} ${card.title || ''} ${card.summary || ''} ${card.extractedText || ''}`;
  // Reject explicit 5+ / 6-8 / 8+ years unless 2-4 is also mentioned
  const rangeMatch = hay.match(/(\d+)\s*[-–to]+\s*(\d+)\s*(?:yrs?|years?)/i);
  if (rangeMatch) {
    const min = Number(rangeMatch[1]);
    const max = Number(rangeMatch[2]);
    return min <= 4 && max >= 2;
  }
  const singleMatch = hay.match(/(\d+)\s*\+?\s*(?:yrs?|years?)/i);
  if (singleMatch) {
    const val = Number(singleMatch[1]);
    return val >= 2 && val <= 4;
  }
  // If experience wasn't stated, keep visible unless explicitly senior
  return !/\b(?:senior|lead|principal|architect|manager)\b/i.test(card.title || '');
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isDirectPost(c) {
  return (
    c.hasDirectPostUrl === true ||
    /linkedin\.com\/(?:feed\/update\/urn:li:(?:activity|ugcPost|share):\d+|posts\/)/i.test(
      c.postUrl || ''
    )
  );
}

async function render() {
  const { localCards = [], localQueue = [], appliedKeys = [] } = await chrome.storage.local.get([
    'localCards',
    'localQueue',
    'appliedKeys',
  ]);
  const appliedSet = new Set(appliedKeys);
  const appliedCount = localCards.filter((c) => isCardApplied(c, appliedSet)).length;
  toggleAppliedBtn.textContent = `Hide Applied: ${hideApplied ? 'ON' : 'OFF'} (${appliedCount})`;

  const pending = localQueue.filter((q) => q.status === 'pending').length;
  summaryBar.textContent = `${localCards.length} local job card(s) · ${pending} pending · ${appliedCount} applied`;

  const q = searchInput.value.trim().toLowerCase();
  let visible = localCards.filter((c) => {
    if (hideApplied && isCardApplied(c, appliedSet)) return false;
    if (aiPicksMap && !aiPicksMap.has(c.id)) return false;
    if (activeCity !== 'All' && c.city !== activeCity) return false;
    if (exp2to4Only && !matches2To4Years(c)) return false;
    if (q) {
      const hay = `${c.title} ${c.company} ${c.city} ${c.summary} ${c.extractedText} ${(
        c.emails || []
      ).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (aiPicksMap) {
    visible = [...visible].sort(
      (a, b) => (aiPicksMap.get(a.id)?.rank ?? 99) - (aiPicksMap.get(b.id)?.rank ?? 99)
    );
  } else {
    // Latest fetched result always first; within the same fetch batch, newest post age first
    visible = [...visible].sort((a, b) => {
      const fetchA = Date.parse(a.fetchedAt || a.postedAt || 0) || 0;
      const fetchB = Date.parse(b.fetchedAt || b.postedAt || 0) || 0;
      if (Math.abs(fetchB - fetchA) >= 60000) {
        return fetchB - fetchA;
      }
      const ageDiff =
        parsePostedAgeMinutes(a.postedAge, a.postedAt) -
        parsePostedAgeMinutes(b.postedAge, b.postedAt);
      if (Math.abs(ageDiff) >= 1) return ageDiff;
      return fetchB - fetchA;
    });
  }

  if (!visible.length) {
    cardsGrid.innerHTML =
      '<div class="card">No local cards match this filter yet. Run a scan from the extension icon!</div>';
    return;
  }

  cardsGrid.innerHTML = visible
    .map((c) => {
      const postHref = c.postUrl || c.applyUrl || 'https://www.linkedin.com';
      const direct = isDirectPost(c);
      const hasExternalApply = Boolean(c.applyUrl && c.applyUrl !== c.postUrl);
      const aiPick = aiPicksMap?.get(c.id);

      return `
      <div class="card" style="${aiPick ? 'border-color:#10b981;box-shadow:0 0 0 1px #10b981' : ''}">
        <div>
          ${
            aiPick
              ? `<div class="tags" style="margin-bottom:6px"><span class="tag" style="background:#dcfce7;color:#166534">#${aiPick.rank} AI Pick · ${aiPick.score}% — ${escapeHtml(aiPick.reason)}</span></div>`
              : ''
          }
          <div class="meta">${escapeHtml(c.company)} · ${escapeHtml(c.location)}${c.postedAge ? ` · ${escapeHtml(c.postedAge)}` : ''}${c.experience ? ` · ${escapeHtml(c.experience)}` : ''}</div>
          <a class="title" href="${escapeHtml(postHref)}" target="_blank" rel="noreferrer">${escapeHtml(c.title)}</a>
          <div class="tags" style="margin-bottom:8px">
            <span class="tag city">${escapeHtml(c.city)}</span>
            ${(c.targetStacks || []).map((s) => `<span class="tag">${escapeHtml(s)}</span>`).join('')}
            ${c.hasImage ? '<span class="tag" style="background:#fef3c7;color:#92400e">Flyer OCR</span>' : ''}
            <span class="tag" style="background:${direct ? '#dcfce7' : '#f1f5f9'};color:${direct ? '#166534' : '#475569'}">${direct ? 'Direct Post URL' : 'Search Lookup'}</span>
          </div>
          <div class="summary">${escapeHtml(c.summary || c.extractedText || '')}</div>
          ${
            c.emails?.length
              ? `<div class="meta" style="margin-top:8px">Email: ${escapeHtml(c.emails.join(', '))}</div>`
              : ''
          }
        </div>
        <div class="footer">
          <span class="meta">${isCardApplied(c, appliedSet) ? 'Applied (hidden on next scan)' : c.syncedToNetlify ? 'Synced to Netlify' : 'Local only'}</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button class="pill-btn del-btn" data-id="${escapeHtml(c.id)}" style="padding:4px 8px">Delete</button>
            ${
              isCardApplied(c, appliedSet)
                ? `<span class="tag" style="background:#dcfce7;color:#166534;padding:5px 8px">✓ Applied</span>`
                : `<button class="pill-btn applied-btn" data-id="${escapeHtml(c.id)}" style="padding:4px 8px;color:#047857;border-color:#a7f3d0">✓ Applied</button>`
            }
            ${hasExternalApply ? `<a class="pill-btn" style="text-decoration:none" href="${escapeHtml(c.applyUrl)}" target="_blank" rel="noreferrer">Apply ↗</a>` : ''}
            <a class="link-btn" href="${escapeHtml(postHref)}" target="_blank" rel="noreferrer">${direct ? 'Open Post ↗' : 'Find Post ↗'}</a>
          </div>
        </div>
      </div>`;
    })
    .join('');

  for (const btn of document.querySelectorAll('.applied-btn')) {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-id');
      const { localCards: cur = [], appliedKeys: prevKeys = [] } = await chrome.storage.local.get([
        'localCards',
        'appliedKeys',
      ]);
      const card = cur.find((x) => x.id === id);
      const nextAppliedKeys = [
        ...new Set(
          [
            ...prevKeys,
            id,
            card?.dedupKey,
            card?.fingerprint,
            card?.hasDirectPostUrl ? card.postUrl : null,
          ].filter(Boolean)
        ),
      ];
      const nextCards = cur.map((x) =>
        x.id === id ? { ...x, status: 'Applied', appliedAt: new Date().toISOString() } : x
      );
      if (aiPicksMap) aiPicksMap.delete(id);
      await chrome.storage.local.set({ localCards: nextCards, appliedKeys: nextAppliedKeys });
      render();
    });
  }

  for (const btn of document.querySelectorAll('.del-btn')) {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-id');
      const { localCards: cur = [] } = await chrome.storage.local.get(['localCards']);
      await chrome.storage.local.set({ localCards: cur.filter((x) => x.id !== id) });
      render();
    });
  }
}

for (const btn of document.querySelectorAll('.city-pill')) {
  btn.addEventListener('click', () => {
    for (const b of document.querySelectorAll('.city-pill')) b.classList.remove('active');
    btn.classList.add('active');
    activeCity = btn.getAttribute('data-city');
    render();
  });
}

searchInput.addEventListener('input', render);

expFilterBtn.addEventListener('click', () => {
  exp2to4Only = !exp2to4Only;
  expFilterBtn.classList.toggle('active', exp2to4Only);
  render();
});

toggleAppliedBtn.addEventListener('click', () => {
  hideApplied = !hideApplied;
  toggleAppliedBtn.classList.toggle('active', hideApplied);
  render();
});

const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent';

function scoreCardLocally(card, promptText = '') {
  const hay = `${card.title || ''} ${card.company || ''} ${card.city || ''} ${card.experience || ''} ${(card.skills || []).join(' ')} ${(card.targetStacks || []).join(' ')} ${card.summary || ''} ${card.extractedText || ''}`.toLowerCase();
  let score = 40;
  if (/\blaravel\b/i.test(hay)) score += 20;
  if (/\bphp\b/i.test(hay)) score += 15;
  if (/\bnode\.?js\b|\bnodejs\b|\bexpress\b/i.test(hay)) score += 15;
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

async function runAiFilter() {
  aiFilterBtn.disabled = true;
  aiFilterBtn.textContent = 'Filtering...';
  aiFilterStatus.textContent = 'Filtering your local cards (2–4 best matches)...';

  try {
    const { localCards = [], geminiApiKey = '', appliedKeys = [] } = await chrome.storage.local.get([
      'localCards',
      'geminiApiKey',
      'appliedKeys',
    ]);
    const appliedSet = new Set(appliedKeys);

    if (!localCards.length) {
      aiFilterStatus.textContent = 'No local cards saved yet. Scan LinkedIn from the extension icon first.';
      return;
    }

    const q = searchInput.value.trim().toLowerCase();
    const filteredPool = localCards.filter((c) => {
      if (hideApplied && isCardApplied(c, appliedSet)) return false;
      if (activeCity !== 'All' && c.city !== activeCity) return false;
      if (exp2to4Only && !matches2To4Years(c)) return false;
      if (q) {
        const hay = `${c.title} ${c.company} ${c.city} ${c.summary} ${c.extractedText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!filteredPool.length) {
      aiFilterStatus.textContent =
        '0 cards match your current city/search filter. Switch to "All Cities" or clear search.';
      return;
    }

    const targetCount = Math.max(2, Math.min(4, Number(aiPickCount.value || 4)));
    const candidates = filteredPool.slice(0, 35).map((c) => ({
      id: c.id,
      title: c.title,
      company: c.company,
      city: c.city,
      experience: c.experience || 'Unspecified',
      stacks: c.targetStacks || [],
      summary: (c.summary || c.extractedText || '').slice(0, 260),
    }));

    let picks = [];
    let modeLabel = 'Local score';

    if (geminiApiKey) {
      try {
        const filterPrompt =
          aiPromptInput.value.trim() ||
          'Best PHP/Laravel/React/AI roles for 2-4 years experience in Gujarat or Remote';
        const systemText = `You are filtering LinkedIn job cards for Neel Bhalodiya (2.5 yrs PHP, Laravel, Node.js, Express.js, React.js, Inertia.js, MySQL, PostgreSQL, Stripe, OpenAI API; target Ahmedabad, Surat, Gandhinagar, Vadodara, Remote/Contract).
Filter request: "${filterPrompt}"
Select STRICTLY 2 to ${targetCount} BEST matching hiring jobs (or fewer only if fewer candidates exist). Prefer active Hiring posts matching PHP/Laravel or Node.js/Express and 2-4 years experience.
Return ONLY valid JSON:
{"picks":[{"id":string,"score":number,"reason":string}]}`;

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
        const validIds = new Set(filteredPool.map((c) => c.id));
        picks = (Array.isArray(parsed.picks) ? parsed.picks : [])
          .filter((p) => p?.id && validIds.has(p.id))
          .slice(0, targetCount);

        if (!picks.length) {
          throw new Error('Gemini returned 0 matching IDs');
        }
        modeLabel = 'Gemini AI';
      } catch (gemErr) {
        picks = candidates
          .map((c) => scoreCardLocally(c, aiPromptInput.value.trim()))
          .sort((a, b) => b.score - a.score)
          .slice(0, Math.min(targetCount, candidates.length));
        modeLabel = `Local score fallback (${gemErr.message})`;
      }
    } else {
      picks = candidates
        .map((c) => scoreCardLocally(c, aiPromptInput.value.trim()))
        .sort((a, b) => b.score - a.score)
        .slice(0, Math.min(targetCount, candidates.length));
      modeLabel = 'Local score (save Gemini key in popup for AI ranking)';
    }

    const map = new Map();
    picks.forEach((p, idx) => map.set(p.id, { ...p, rank: idx + 1 }));
    aiPicksMap = map;
    aiResetBtn.style.display = 'inline-block';
    aiFilterStatus.textContent = `Showing top ${picks.length} picked job(s) via ${modeLabel}.`;
    render();
  } catch (err) {
    aiFilterStatus.textContent = `AI filter error: ${err.message}`;
  } finally {
    aiFilterBtn.disabled = false;
    aiFilterBtn.textContent = '✨ AI Find 2–4 Jobs';
  }
}

aiFilterBtn.addEventListener('click', runAiFilter);
aiPromptInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') runAiFilter();
});

aiResetBtn.addEventListener('click', () => {
  aiPicksMap = null;
  aiResetBtn.style.display = 'none';
  aiFilterStatus.textContent = '';
  render();
});

summarizeMoreBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'START_LOCAL_SUMMARIZE' }, () => render());
});

syncNetlifyBtn.addEventListener('click', () => {
  syncNetlifyBtn.textContent = 'Syncing...';
  chrome.runtime.sendMessage(
    { type: 'SYNC_TO_NETLIFY', baseUrl: 'https://neel002b-php-laravel-radar.netlify.app' },
    (res) => {
      syncNetlifyBtn.textContent = res?.ok
        ? `Synced ${res.addedCount} New!`
        : res?.needsLogin
          ? 'Sign Into Netlify First'
          : 'Sync Failed';
      if (res?.needsLogin) {
        chrome.tabs.create({ url: 'https://neel002b-php-laravel-radar.netlify.app/?tab=posts' });
      }
      render();
    }
  );
});

clearAllBtn.addEventListener('click', async () => {
  await chrome.storage.local.set({ localCards: [], localQueue: [] });
  render();
});

render();
setInterval(render, 3000);
