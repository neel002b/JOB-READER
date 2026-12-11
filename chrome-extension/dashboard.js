import {
  JOB_SEEKER_RX,
  buildApplyEmailDraft,
  buildGmailComposeUrl,
  buildJobDedupeKeys,
  buildLinkedInDmTemplate,
  buildMailtoUrl,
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
const statusFilterSelect = document.getElementById('statusFilterSelect');
const only24hBtn = document.getElementById('only24hBtn');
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
let onlyLast24h = false;
let aiPicksMap = null; // Map<cardId, { score, reason, rank }>
const aiDraftsMap = new Map(); // Optional per-card AI-improved apply draft (only created on click)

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
    card.status === 'applied' ||
    appliedSet.has(card.id) ||
    (card.dedupKey && appliedSet.has(card.dedupKey)) ||
    (card.fingerprint && appliedSet.has(card.fingerprint)) ||
    getCardContentKeys(card).some((k) => appliedSet.has(k))
  );
}

function isCardSkipped(card, skippedSet) {
  return (
    card.status === 'skipped' ||
    skippedSet.has(card.id) ||
    (card.dedupKey && skippedSet.has(card.dedupKey)) ||
    (card.fingerprint && skippedSet.has(card.fingerprint)) ||
    getCardContentKeys(card).some((k) => skippedSet.has(k))
  );
}

function getCardTimestampMs(card) {
  return Date.parse(card.postedAt || card.fetchedAt || 0) || 0;
}

function formatAgeBadge(card) {
  if (card.postedAge) return `${card.postedAge} ago`.replace(/ago\s+ago/i, 'ago');
  const ms = getCardTimestampMs(card);
  if (!ms) return '';
  const diffH = Math.max(0, Math.round((Date.now() - ms) / 3600000));
  if (diffH < 1) return 'Just now';
  if (diffH < 24) return `${diffH}h ago`;
  return `${Math.round(diffH / 24)}d ago`;
}

function isFreshUnder6h(card) {
  const ms = getCardTimestampMs(card);
  return ms > 0 && Date.now() - ms <= 6 * 3600 * 1000;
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
  const {
    localCards = [],
    localQueue = [],
    appliedKeys = [],
    skippedKeys = [],
    profile = null,
  } = await chrome.storage.local.get([
    'localCards',
    'localQueue',
    'appliedKeys',
    'skippedKeys',
    'profile',
  ]);
  const appliedSet = new Set(appliedKeys);
  const skippedSet = new Set(skippedKeys);
  const appliedCount = localCards.filter((c) => isCardApplied(c, appliedSet)).length;
  const skippedCount = localCards.filter((c) => isCardSkipped(c, skippedSet)).length;
  toggleAppliedBtn.textContent = `Hide Applied/Skipped: ${hideApplied ? 'ON' : 'OFF'} (${appliedCount + skippedCount})`;

  const pending = localQueue.filter((q) => q.status === 'pending').length;
  const profileLabel = profile?.name ? `${profile.name} (${profile.totalYearsExp ?? 2.5} yrs)` : 'Default profile';
  summaryBar.textContent = `${localCards.length} card(s) · ${pending} pending · ${appliedCount} applied · ${skippedCount} skipped · ${profileLabel}`;

  const q = searchInput.value.trim().toLowerCase();
  const expMode = expFilterSelect.value;
  const statusFilter = statusFilterSelect.value;
  const cutoff24hMs = Date.now() - 24 * 3600 * 1000;

  let visible = localCards.filter((c) => {
    if (isJobSeekerCard(c)) return false;
    const applied = isCardApplied(c, appliedSet);
    const skipped = isCardSkipped(c, skippedSet);
    if (statusFilter === 'active') {
      if (hideApplied && (applied || skipped)) return false;
    } else if (statusFilter === 'follow-up') {
      if (c.status !== 'follow-up') return false;
    } else if (statusFilter === 'applied') {
      if (!applied) return false;
    } else if (statusFilter === 'skipped') {
      if (!skipped) return false;
    }
    if (onlyLast24h && getCardTimestampMs(c) < cutoff24hMs) return false;
    if (aiPicksMap && !aiPicksMap.has(c.id)) return false;
    if (activeCity !== 'All' && c.city !== activeCity) return false;
    if (!matchesExpFilter(c, expMode)) return false;
    if (q) {
      const hay = `${c.title} ${c.company} ${c.author || ''} ${c.city} ${c.summary} ${c.extractedText} ${(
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
        return getCardTimestampMs(b) - getCardTimestampMs(a);
      }
      if (sortMode === 'match') {
        const scoreDiff = getEffectiveMatchScore(b, profile) - getEffectiveMatchScore(a, profile);
        if (scoreDiff !== 0) return scoreDiff;
        return getCardTimestampMs(b) - getCardTimestampMs(a);
      }
      // Default: newest first, then matchScore
      const timeDiff = getCardTimestampMs(b) - getCardTimestampMs(a);
      if (timeDiff !== 0) return timeDiff;
      return getEffectiveMatchScore(b, profile) - getEffectiveMatchScore(a, profile);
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
      const externalApplyUrl =
        c.contact?.formsLinks?.[0] ||
        c.contact?.applyLinks?.[0] ||
        (c.applyUrl && c.applyUrl !== c.postUrl && !String(c.applyUrl).startsWith('mailto:') ? c.applyUrl : '');
      const aiPick = aiPicksMap?.get(c.id);
      const score = getEffectiveMatchScore(c, profile);
      const expText = c.experience || 'Unspecified Exp';
      const fresh6h = isFreshUnder6h(c);
      const ageLabel = formatAgeBadge(c);
      const emails = c.contact?.emails?.length ? c.contact.emails : c.emails || [];
      const phones = c.contact?.phones?.length ? c.contact.phones : c.phones || [];
      const waList = c.contact?.whatsapp || [];
      const authorLabel = c.contact?.authorName || c.author || c.company || 'Hiring Team';
      const authorUrl = c.contact?.authorUrl || c.authorUrl || '';
      const aiDraft = aiDraftsMap.get(c.id) || null;
      const emailDraft = aiDraft
        ? { to: emails[0] || '', subject: aiDraft.subject, body: aiDraft.body }
        : buildApplyEmailDraft(c, profile);
      const gmailHref = buildGmailComposeUrl(c, profile, emailDraft);
      const mailtoHref = buildMailtoUrl(c, profile, emailDraft);

      const cardStyle = aiPick
        ? 'border-color:#10b981;box-shadow:0 0 0 1px #10b981'
        : fresh6h
          ? 'border-color:#f59e0b;background:linear-gradient(180deg,#fffbeb 0%,#ffffff 120px)'
          : '';

      const contactChips = [
        ...emails.slice(0, 2).map((e) => `<span class="tag" style="background:#ecfeff;color:#0e7490">✉ ${escapeHtml(e)}</span>`),
        ...phones.slice(0, 2).map((p) => {
          const digits = p.replace(/[^\d]/g, '');
          const waNum = digits.length === 10 ? `91${digits}` : digits;
          return `<a class="tag" style="background:#f0fdf4;color:#15803d;text-decoration:none" href="https://wa.me/${escapeHtml(waNum)}" target="_blank" rel="noreferrer">📱 ${escapeHtml(p)}</a>`;
        }),
        ...waList
          .filter((w) => /^https?:\/\//i.test(w))
          .slice(0, 1)
          .map((w) => `<a class="tag" style="background:#f0fdf4;color:#15803d;text-decoration:none" href="${escapeHtml(w)}" target="_blank" rel="noreferrer">💬 WhatsApp</a>`),
        externalApplyUrl
          ? `<a class="tag" style="background:#eef2ff;color:#4338ca;text-decoration:none" href="${escapeHtml(externalApplyUrl)}" target="_blank" rel="noreferrer">🔗 Form/Link</a>`
          : '',
        c.contact?.dmRequested ? `<span class="tag" style="background:#faf5ff;color:#7e22ce">DM HR</span>` : '',
        c.contact?.commentEmailRequested ? `<span class="tag" style="background:#fff7ed;color:#c2410c">Comment Email</span>` : '',
      ]
        .filter(Boolean)
        .join('');

      return `
      <div class="card" style="${cardStyle}">
        <div>
          ${
            aiPick
              ? `<div class="tags" style="margin-bottom:6px"><span class="tag" style="background:#dcfce7;color:#166534">#${aiPick.rank} AI Pick · ${aiPick.score}% — ${escapeHtml(aiPick.reason)}</span></div>`
              : ''
          }
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px">
            <div class="meta" style="margin:0">
              ${
                authorUrl
                  ? `<a href="${escapeHtml(authorUrl)}" target="_blank" rel="noreferrer" style="color:#1d4ed8;font-weight:700;text-decoration:none">${escapeHtml(authorLabel)} ↗</a>`
                  : `<strong>${escapeHtml(authorLabel)}</strong>`
              }
              ${ageLabel ? ` · <strong>${escapeHtml(ageLabel)}</strong>` : ''}
            </div>
            <div style="display:flex;gap:4px;align-items:center">
              ${fresh6h ? '<span class="tag" style="background:#fef3c7;color:#92400e">🔥 Fresh &lt;6h</span>' : ''}
              <span class="tag" style="background:#dbeafe;color:#1e40af">Match ${score}%</span>
            </div>
          </div>
          ${contactChips ? `<div class="tags" style="margin-bottom:6px">${contactChips}</div>` : ''}
          <div class="meta">${escapeHtml(c.company)} · ${escapeHtml(c.location)} · ${escapeHtml(expText)}</div>
          <a class="title" href="${escapeHtml(postHref)}" target="_blank" rel="noreferrer">${escapeHtml(c.title)}</a>
          <div class="tags" style="margin-bottom:8px">
            <span class="tag city">${escapeHtml(c.city)}</span>
            ${c.workMode && c.workMode !== 'Unspecified' ? `<span class="tag">${escapeHtml(c.workMode)}</span>` : ''}
            ${(c.targetStacks || []).map((s) => `<span class="tag">${escapeHtml(s)}</span>`).join('')}
            ${c.hasImage ? '<span class="tag" style="background:#fef3c7;color:#92400e">Flyer OCR</span>' : ''}
            <span class="tag" style="background:${direct ? '#dcfce7' : '#f1f5f9'};color:${direct ? '#166534' : '#475569'}">${direct ? 'Direct Post' : 'Search Lookup'}</span>
            ${c.status === 'follow-up' ? `<span class="tag" style="background:#fef9c3;color:#854d0e">Follow-up${c.followUpDate ? `: ${escapeHtml(c.followUpDate)}` : ''}</span>` : ''}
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
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;margin-top:12px;padding-top:10px;border-top:1px solid #f1f5f9">
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            <a class="link-btn" style="background:#2563eb" href="${escapeHtml(gmailHref)}" target="_blank" rel="noreferrer">✉ Apply by Email</a>
            <a class="pill-btn" style="text-decoration:none;padding:5px 8px" href="${escapeHtml(mailtoHref)}" title="Fallback mailto draft">mailto</a>
            ${externalApplyUrl ? `<a class="link-btn" style="background:#7c3aed" href="${escapeHtml(externalApplyUrl)}" target="_blank" rel="noreferrer">Apply Link ↗</a>` : ''}
            <button class="pill-btn copy-dm-btn" data-id="${escapeHtml(c.id)}" style="padding:5px 9px">📋 Copy DM</button>
            <button class="pill-btn improve-ai-btn" data-id="${escapeHtml(c.id)}" style="padding:5px 9px;color:#059669;border-color:#a7f3d0">${aiDraft ? '✓ AI Draft Ready' : '✨ Improve with AI'}</button>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:space-between">
            <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap">
              <button class="pill-btn applied-btn" data-id="${escapeHtml(c.id)}" style="padding:4px 8px;color:#047857;border-color:#a7f3d0">✓ Applied</button>
              <button class="pill-btn followup-btn" data-id="${escapeHtml(c.id)}" style="padding:4px 8px;color:#854d0e;border-color:#fde047">Follow-up</button>
              <input type="date" class="followup-date" data-id="${escapeHtml(c.id)}" value="${escapeHtml(c.followUpDate || '')}" style="padding:3px 6px;border-radius:6px;border:1px solid #cbd5e1;font-size:11px" />
              <button class="pill-btn skip-btn" data-id="${escapeHtml(c.id)}" style="padding:4px 8px;color:#b91c1c">Skip</button>
            </div>
            <a class="pill-btn" style="text-decoration:none;padding:4px 8px" href="${escapeHtml(postHref)}" target="_blank" rel="noreferrer">${direct ? 'Post ↗' : 'Find ↗'}</a>
          </div>
        </div>
      </div>`;
    })
    .join('');

  for (const btn of document.querySelectorAll('.copy-dm-btn')) {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-id');
      const card = localCards.find((x) => x.id === id);
      if (!card) return;
      const aiDraft = aiDraftsMap.get(id);
      const dmText = aiDraft?.dmText || buildLinkedInDmTemplate(card, profile);
      await navigator.clipboard.writeText(dmText);
      const prev = btn.textContent;
      btn.textContent = '✓ DM Copied';
      setTimeout(() => {
        btn.textContent = prev;
      }, 1500);
    });
  }

  for (const btn of document.querySelectorAll('.improve-ai-btn')) {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      const card = localCards.find((x) => x.id === id);
      if (!card) return;
      btn.disabled = true;
      btn.textContent = 'Improving...';
      chrome.runtime.sendMessage({ type: 'IMPROVE_APPLY_WITH_AI', card }, (res) => {
        btn.disabled = false;
        if (!res?.ok) {
          btn.textContent = 'AI Failed';
          alert(res?.error || 'Could not improve draft with AI.');
          return;
        }
        aiDraftsMap.set(id, {
          subject: res.subject,
          body: res.body,
          dmText: res.dmText,
        });
        render();
      });
    });
  }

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
        x.id === id ? { ...x, status: 'applied', appliedAt: new Date().toISOString() } : x
      );
      if (aiPicksMap) aiPicksMap.delete(id);
      await chrome.storage.local.set({ localCards: nextCards, appliedKeys: nextAppliedKeys });
      chrome.runtime.sendMessage({ type: 'REFRESH_BADGE' });
      render();
    });
  }

  for (const btn of document.querySelectorAll('.followup-btn')) {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-id');
      const dateInput = document.querySelector(`.followup-date[data-id="${id}"]`);
      const defaultDate = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      const followUpDate = dateInput?.value || defaultDate;
      const { localCards: cur = [] } = await chrome.storage.local.get(['localCards']);
      const nextCards = cur.map((x) =>
        x.id === id ? { ...x, status: 'follow-up', followUpDate } : x
      );
      await chrome.storage.local.set({ localCards: nextCards });
      render();
    });
  }

  for (const input of document.querySelectorAll('.followup-date')) {
    input.addEventListener('change', async () => {
      const id = input.getAttribute('data-id');
      const followUpDate = input.value || null;
      const { localCards: cur = [] } = await chrome.storage.local.get(['localCards']);
      const nextCards = cur.map((x) =>
        x.id === id ? { ...x, status: followUpDate ? 'follow-up' : x.status, followUpDate } : x
      );
      await chrome.storage.local.set({ localCards: nextCards });
      render();
    });
  }

  for (const btn of document.querySelectorAll('.skip-btn')) {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-id');
      const { localCards: cur = [], skippedKeys: prevSkipped = [] } = await chrome.storage.local.get([
        'localCards',
        'skippedKeys',
      ]);
      const card = cur.find((x) => x.id === id);
      const nextSkippedKeys = [
        ...new Set(
          [
            ...prevSkipped,
            id,
            card?.dedupKey,
            card?.fingerprint,
            ...(card ? getCardContentKeys(card) : []),
            card?.hasDirectPostUrl ? card.postUrl : null,
          ].filter(Boolean)
        ),
      ];
      const nextCards = cur.map((x) =>
        x.id === id ? { ...x, status: 'skipped', skippedAt: new Date().toISOString() } : x
      );
      if (aiPicksMap) aiPicksMap.delete(id);
      await chrome.storage.local.set({ localCards: nextCards, skippedKeys: nextSkippedKeys });
      chrome.runtime.sendMessage({ type: 'REFRESH_BADGE' });
      render();
    });
  }
}

statusFilterSelect.addEventListener('change', render);
only24hBtn.addEventListener('click', () => {
  onlyLast24h = !onlyLast24h;
  only24hBtn.classList.toggle('active', onlyLast24h);
  only24hBtn.textContent = `Only last 24h: ${onlyLast24h ? 'ON' : 'OFF'}`;
  render();
});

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
