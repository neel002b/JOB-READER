import {
  JOB_SEEKER_RX,
  buildJobDedupeKeys,
  buildProfilePromptContext,
  cardMatchesExpRange,
  scoreCardLocally,
} from './shared.js';

const cardsGrid = document.getElementById('cardsGrid');
const summaryBar = document.getElementById('summaryBar');
const searchInput = document.getElementById('searchInput');
const summarizeMoreBtn = document.getElementById('summarizeMoreBtn');
const exportBackupBtn = document.getElementById('exportBackupBtn');
const importBackupBtn = document.getElementById('importBackupBtn');
const importBackupInput = document.getElementById('importBackupInput');
const clearAllBtn = document.getElementById('clearAllBtn');
const expFilterSelect = document.getElementById('expFilterSelect');
const sortSelect = document.getElementById('sortSelect');
const toggleAppliedBtn = document.getElementById('toggleAppliedBtn');
const aiPromptInput = document.getElementById('aiPromptInput');
const aiPickCount = document.getElementById('aiPickCount');
const aiFilterBtn = document.getElementById('aiFilterBtn');
const aiResetBtn = document.getElementById('aiResetBtn');
const aiFilterStatus = document.getElementById('aiFilterStatus');

const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent';

let activeCity = 'All';
let hideApplied = true;
let aiPicksMap = null; // Map<cardId, { score, reason, rank }>

function hasUnspecifiedExperience(card) {
  return (
    (card.experienceMin === null || card.experienceMin === undefined) &&
    (card.experienceMax === null || card.experienceMax === undefined) &&
    !card.experience
  );
}

function matchesExpFilter(card, mode) {
  if (mode === 'all') return true;
  if (mode === 'unspecified') return hasUnspecifiedExperience(card);
  if (mode === '2to4_inc') return cardMatchesExpRange(card, 2, 4, true);
  if (mode === '2to4_strict') return cardMatchesExpRange(card, 2, 4, false);
  return true;
}

function isJobSeekerCard(card) {
  const hay = `${card.title || ''} ${card.summary || ''} ${card.extractedText || ''}`;
  if (JOB_SEEKER_RX.test(hay)) return true;
  if (/\b\d+(?:\.\d+)?\s+years?\s+of\s+(?:[\w/+.-]+\s+){0,2}experience\b/i.test(hay) && !/\bhiring\b/i.test(hay)) {
    return true;
  }
  return false;
}

function getCardContentKeys(card) {
  return [
    ...new Set([
      ...(card.contentKeys || []),
      ...buildJobDedupeKeys({
        author: card.company,
        company: card.company,
        title: card.title,
        rawBody: card.extractedText || card.summary || '',
        emails: card.emails || [],
        city: card.city,
        experienceMin: card.experienceMin ?? null,
        experienceMax: card.experienceMax ?? null,
      }),
    ]),
  ];
}

function isCardApplied(card, appliedSet) {
  return (
    card.status === 'Applied' ||
    appliedSet.has(card.id) ||
    (card.dedupKey && appliedSet.has(card.dedupKey)) ||
    (card.fingerprint && appliedSet.has(card.fingerprint)) ||
    getCardContentKeys(card).some((k) => appliedSet.has(k))
  );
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

function getEffectiveMatchScore(card, profile) {
  if (typeof card.matchScore === 'number' && card.matchScore > 0) return card.matchScore;
  return scoreCardLocally(card, '', profile).score;
}

async function render() {
  const { localCards = [], localQueue = [], appliedKeys = [], profile = null } =
    await chrome.storage.local.get(['localCards', 'localQueue', 'appliedKeys', 'profile']);
  const appliedSet = new Set(appliedKeys);
  const appliedCount = localCards.filter((c) => isCardApplied(c, appliedSet)).length;
  toggleAppliedBtn.textContent = `Hide Applied: ${hideApplied ? 'ON' : 'OFF'} (${appliedCount})`;

  const pending = localQueue.filter((q) => q.status === 'pending').length;
  const profileLabel = profile?.name ? `${profile.name} (${profile.totalYearsExp ?? 2.5} yrs)` : 'Default profile';
  summaryBar.textContent = `${localCards.length} card(s) · ${pending} pending · ${appliedCount} applied · ${profileLabel}`;

  const q = searchInput.value.trim().toLowerCase();
  const expMode = expFilterSelect.value;
  let visible = localCards.filter((c) => {
    if (isJobSeekerCard(c)) return false;
    if (hideApplied && isCardApplied(c, appliedSet)) return false;
    if (aiPicksMap && !aiPicksMap.has(c.id)) return false;
    if (activeCity !== 'All' && c.city !== activeCity) return false;
    if (!matchesExpFilter(c, expMode)) return false;
    if (q) {
      const hay = `${c.title} ${c.company} ${c.city} ${c.summary} ${c.extractedText} ${(
        c.requiredSkills ||
        c.skills ||
        []
      ).join(' ')} ${(c.emails || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (aiPicksMap) {
    visible = [...visible].sort(
      (a, b) => (aiPicksMap.get(a.id)?.rank ?? 99) - (aiPicksMap.get(b.id)?.rank ?? 99)
    );
  } else {
    const sortMode = sortSelect.value;
    visible = [...visible].sort((a, b) => {
      if (sortMode === 'fetched') {
        return (Date.parse(b.fetchedAt || b.postedAt || 0) || 0) - (Date.parse(a.fetchedAt || a.postedAt || 0) || 0);
      }
      if (sortMode === 'posted') {
        return (Date.parse(b.postedAt || b.fetchedAt || 0) || 0) - (Date.parse(a.postedAt || a.fetchedAt || 0) || 0);
      }
      const scoreDiff = getEffectiveMatchScore(b, profile) - getEffectiveMatchScore(a, profile);
      if (scoreDiff !== 0) return scoreDiff;
      return (Date.parse(b.fetchedAt || b.postedAt || 0) || 0) - (Date.parse(a.fetchedAt || a.postedAt || 0) || 0);
    });
  }

  const seenContent = new Set();
  visible = visible.filter((c) => {
    const keys = getCardContentKeys(c);
    if (keys.some((k) => seenContent.has(k))) return false;
    keys.forEach((k) => seenContent.add(k));
    return true;
  });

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
      const score = getEffectiveMatchScore(c, profile);
      const expText = c.experience || 'Unspecified Exp';

      return `
      <div class="card" style="${aiPick ? 'border-color:#10b981;box-shadow:0 0 0 1px #10b981' : ''}">
        <div>
          ${
            aiPick
              ? `<div class="tags" style="margin-bottom:6px"><span class="tag" style="background:#dcfce7;color:#166534">#${aiPick.rank} AI Pick · ${aiPick.score}% — ${escapeHtml(aiPick.reason)}</span></div>`
              : ''
          }
          <div class="meta">${escapeHtml(c.company)} · ${escapeHtml(c.location)}${c.postedAge ? ` · ${escapeHtml(c.postedAge)}` : ''} · ${escapeHtml(expText)}</div>
          <a class="title" href="${escapeHtml(postHref)}" target="_blank" rel="noreferrer">${escapeHtml(c.title)}</a>
          <div class="tags" style="margin-bottom:8px">
            <span class="tag" style="background:#dbeafe;color:#1e40af">Match ${score}%</span>
            <span class="tag city">${escapeHtml(c.city)}</span>
            ${c.workMode && c.workMode !== 'Unspecified' ? `<span class="tag">${escapeHtml(c.workMode)}</span>` : ''}
            ${(c.targetStacks || []).map((s) => `<span class="tag">${escapeHtml(s)}</span>`).join('')}
            ${c.hasImage ? '<span class="tag" style="background:#fef3c7;color:#92400e">Flyer OCR</span>' : ''}
            <span class="tag" style="background:${direct ? '#dcfce7' : '#f1f5f9'};color:${direct ? '#166534' : '#475569'}">${direct ? 'Direct Post URL' : 'Search Lookup'}</span>
          </div>
          ${
            c.matchReasons?.length
              ? `<div class="meta" style="color:#047857;margin-bottom:6px">Why: ${escapeHtml(c.matchReasons.slice(0, 3).join(' · '))}</div>`
              : ''
          }
          <div class="summary">${escapeHtml(c.summary || c.extractedText || '')}</div>
          ${
            c.missingSkills?.length
              ? `<div class="meta" style="margin-top:6px;color:#b45309">Missing: ${escapeHtml(c.missingSkills.slice(0, 4).join(', '))}</div>`
              : ''
          }
          ${
            c.emails?.length
              ? `<div class="meta" style="margin-top:6px">Email: ${escapeHtml(c.emails.join(', '))}</div>`
              : ''
          }
        </div>
        <div class="footer">
          <span class="meta">${isCardApplied(c, appliedSet) ? 'Applied (hidden on next scan)' : c.aiSummarized ? 'AI Summarized' : 'Preliminary'}</span>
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
            ...(card ? getCardContentKeys(card) : []),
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
expFilterSelect.addEventListener('change', render);
sortSelect.addEventListener('change', render);

toggleAppliedBtn.addEventListener('click', () => {
  hideApplied = !hideApplied;
  toggleAppliedBtn.classList.toggle('active', hideApplied);
  render();
});

async function runAiFilter() {
  aiFilterBtn.disabled = true;
  aiFilterBtn.textContent = 'Filtering...';
  aiFilterStatus.textContent = 'Filtering all matching cards (top by matchScore)...';

  try {
    const { localCards = [], geminiApiKey = '', appliedKeys = [], profile = null } =
      await chrome.storage.local.get(['localCards', 'geminiApiKey', 'appliedKeys', 'profile']);
    const appliedSet = new Set(appliedKeys);

    if (!localCards.length) {
      aiFilterStatus.textContent = 'No local cards saved yet. Scan LinkedIn from the extension icon first.';
      return;
    }

    const q = searchInput.value.trim().toLowerCase();
    const expMode = expFilterSelect.value;
    const filteredPool = localCards
      .filter((c) => {
        if (isJobSeekerCard(c)) return false;
        if (hideApplied && isCardApplied(c, appliedSet)) return false;
        if (activeCity !== 'All' && c.city !== activeCity) return false;
        if (!matchesExpFilter(c, expMode)) return false;
        if (q) {
          const hay = `${c.title} ${c.company} ${c.city} ${c.summary} ${c.extractedText}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => getEffectiveMatchScore(b, profile) - getEffectiveMatchScore(a, profile));

    if (!filteredPool.length) {
      aiFilterStatus.textContent =
        '0 cards match your current city/search filter. Switch to "All Cities" or clear search.';
      return;
    }

    const targetCount = Math.max(2, Math.min(4, Number(aiPickCount.value || 4)));
    // Consider ALL cards sorted by matchScore (cap prompt payload to top 50 by matchScore, not 35 newest)
    const candidates = filteredPool.slice(0, 50).map((c) => ({
      id: c.id,
      title: c.title,
      company: c.company,
      city: c.city,
      experience: c.experience || 'Unspecified',
      matchScore: getEffectiveMatchScore(c, profile),
      stacks: c.targetStacks || [],
      summary: (c.summary || c.extractedText || '').slice(0, 260),
    }));

    let picks = [];
    let modeLabel = 'Local score';

    if (geminiApiKey) {
      try {
        const filterPrompt =
          aiPromptInput.value.trim() || 'Best matching roles for my resume profile';
        const profileContext = buildProfilePromptContext(profile);
        const systemText = `You are filtering LinkedIn job cards for this candidate:
${profileContext}
DEFAULT CHECKLIST:
- REJECT any job-seeker / #OpenToWork post where a candidate is looking for a job.
- ONLY pick companies/HRs actively hiring.
Filter request: "${filterPrompt}"
Select STRICTLY 2 to ${targetCount} BEST matching hiring jobs (or fewer only if fewer candidates exist).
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
              maxOutputTokens: 500,
              responseMimeType: 'application/json',
            },
          }),
        });

        if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
        const json = await res.json();
        const rawReply = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const cleaned = rawReply.replace(/^```json\s*|^```\s*|```\s*$/gi, '').trim();
        const parsed = JSON.parse(cleaned);
        const validIds = new Set(filteredPool.map((c) => c.id));
        picks = (Array.isArray(parsed.picks) ? parsed.picks : [])
          .filter((p) => p?.id && validIds.has(p.id))
          .slice(0, targetCount);

        if (!picks.length) throw new Error('Gemini returned 0 matching IDs');
        modeLabel = 'Gemini AI';
      } catch (gemErr) {
        picks = candidates
          .map((c) => scoreCardLocally(c, aiPromptInput.value.trim(), profile))
          .sort((a, b) => b.score - a.score)
          .slice(0, Math.min(targetCount, candidates.length));
        modeLabel = `Local score fallback (${gemErr.message})`;
      }
    } else {
      picks = candidates
        .map((c) => scoreCardLocally(c, aiPromptInput.value.trim(), profile))
        .sort((a, b) => b.score - a.score)
        .slice(0, Math.min(targetCount, candidates.length));
      modeLabel = 'Local score (save Gemini key in popup for AI ranking)';
    }

    const map = new Map();
    picks.forEach((p, idx) => map.set(p.id, { ...p, rank: idx + 1 }));
    aiPicksMap = map;
    aiResetBtn.style.display = 'inline-block';
    aiFilterStatus.textContent = `Showing top ${picks.length} picked job(s) from ${filteredPool.length} candidates via ${modeLabel}.`;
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

exportBackupBtn.addEventListener('click', async () => {
  const { localCards = [], appliedKeys = [] } = await chrome.storage.local.get([
    'localCards',
    'appliedKeys',
  ]);
  const payload = {
    exportedAt: new Date().toISOString(),
    appliedKeys,
    localCards,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `job-reader-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  aiFilterStatus.textContent = `Exported ${localCards.length} card(s) and ${appliedKeys.length} applied key(s).`;
});

importBackupBtn.addEventListener('click', () => importBackupInput.click());

importBackupInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const incomingCards = Array.isArray(parsed.localCards) ? parsed.localCards : [];
    const incomingApplied = Array.isArray(parsed.appliedKeys) ? parsed.appliedKeys : [];
    const { localCards = [], appliedKeys = [] } = await chrome.storage.local.get([
      'localCards',
      'appliedKeys',
    ]);

    const mergedApplied = [...new Set([...appliedKeys, ...incomingApplied].filter(Boolean))];
    const seen = new Set(
      localCards.flatMap((c) => [c.id, c.dedupKey, c.fingerprint].filter(Boolean))
    );
    const addedCards = [];
    for (const c of incomingCards) {
      if (!c?.id) continue;
      const keys = [c.id, c.dedupKey, c.fingerprint].filter(Boolean);
      if (keys.some((k) => seen.has(k))) continue;
      keys.forEach((k) => seen.add(k));
      addedCards.push(c);
    }

    await chrome.storage.local.set({
      localCards: [...addedCards, ...localCards],
      appliedKeys: mergedApplied,
    });
    aiFilterStatus.textContent = `Imported ${addedCards.length} new card(s) and ${mergedApplied.length} total applied key(s).`;
    render();
  } catch (err) {
    aiFilterStatus.textContent = `Import failed: ${err.message}`;
  } finally {
    e.target.value = '';
  }
});

clearAllBtn.addEventListener('click', async () => {
  await chrome.storage.local.set({ localCards: [], localQueue: [] });
  render();
});

render();
setInterval(render, 3000);
