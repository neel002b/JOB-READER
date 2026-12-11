/**
 * Shared pure utilities for background.js, content.js, popup.js, dashboard.js, and tests.
 * No chrome.* API calls in top-level helpers so this runs cleanly in Node tests too.
 */

export const DEFAULT_FALLBACK_PROFILE = {
  name: 'Default Profile',
  totalYearsExp: 2.5,
  skills: ['PHP', 'Laravel', 'React.js', 'Inertia.js', 'Node.js', 'Express.js', 'MySQL'],
  primaryStack: ['PHP', 'Laravel', 'React.js'],
  secondaryStack: ['Node.js', 'Express.js', 'Inertia.js'],
  roleTitles: ['PHP Developer', 'Laravel Developer', 'Full Stack Developer', 'React Developer'],
  preferredCities: ['Ahmedabad', 'Surat', 'Gandhinagar', 'Vadodara'],
  remoteOk: true,
  minSalary: null,
  phone: '',
  noticePeriod: '',
  avoidKeywords: ['intern', 'internship', 'trainee'],
};

export const JOB_SEEKER_RX =
  /\b(?:i\s+am\s+(?:currently\s+)?(?:actively\s+)?(?:looking|searching|seeking)\s+for\s+(?:a\s+)?(?:job|opportunity|opportunities|role|position)|i['’]?m\s+(?:currently\s+)?(?:actively\s+)?(?:looking|searching|seeking)\s+for\s+(?:a\s+)?(?:job|opportunity|role)|i\s+have\s+\d+(?:\.\d+)?\+?\s*years?\s+of\s+experience|available\s+to\s+join\s+(?:within|immediately)|immediately\s+available\s+for|open\s+to\s+work|currently\s+unemployed|laid\s+off|lost\s+my\s+job|please\s+(?:help\s+me\s+find|refer\s+me)|if\s+(?:anyone|you)\s+(?:is|are)\s+hiring|seeking\s+(?:my\s+)?next\s+(?:opportunity|role))\b|#(?:opentowork|jobseeker|lookingforjob|openforwork|needajob)\b/i;

export const HIRING_SIGNAL_RX =
  /\b(?:hiring|we['’]?re\s+hiring|we\s+are\s+hiring|vacanc(?:y|ies)|openings?|job\s+opening|requirements?|looking\s+for|recruiting|recruitment|walk[- ]?in|urgent|send\s+(?:your\s+)?(?:updated\s+)?(?:cv|resume)|share\s+(?:your\s+)?(?:cv|resume)|apply(?:\s+now|\s+here)?)\b|#(?:hiring|techhiring|contracthiring|hiringnow|wearehiring|nowhiring)\b/i;

export const UNRELATED_ROLE_RX =
  /\b(python|django|flask|java\s+developer|spring\s*boot|\.net|c#|asp\.net|flutter|react\s+native|ios\s+developer|android\s+developer|devops|sre|qa\s+engineer|data\s+analyst|angular|bde|business\s+development|digital\s+marketing|seo\s+executive|hr\s+executive|telecaller|accountant|graphic\s+designer|ui\/ux)\b/i;

export const BASE_TECH_RX =
  /\b(php|laravel|core\s*php|php\s*[78](?:\.\d)?|react(?:\.?js)?|reactjs|inertia(?:\.?js)?|node\.?js|nodejs|express(?:\.?js)?|full[- ]?stack(?:\s+developer)?|web\s+developer)\b|#(?:phpdeveloper|phpdevloper|laraveldeveloper|laraveldevloper|phpjobs|phplaravel|phplaraveldeveloper|phplaraveldevlopwer|nodejs|expressjs|nodedeveloper|reactjs|fullstackdeveloper|webdeveloper|php|laravel)\b/i;

export const HASHTAG_RX =
  /#(?:suratjobs|suratjob|ahmedabadjobs|ahmemdabadjobs|gandhinagarjobs|gujaratjobs|vadodarajobs|remotejobs|contracthiring|laraveldeveloper|laraveldevloper|phpdeveloper|phpdevloper|phpjobs|itjobs|hiring|hiringnow|wearehiring|fullstackdeveloper|techhiring|webdeveloper|nodejs|expressjs|nodedeveloper|reactjs|inertiajs|phplaravel|phplaraveldeveloper)\b/gi;

function escapeRegex(str = '') {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildPastWeekSearchUrl(query, datePosted = 'past-24h') {
  const safePeriod = datePosted === 'past-week' ? 'past-week' : 'past-24h';
  return `https://www.linkedin.com/search/results/content/?keywords=${encodeURIComponent(
    query
  )}&origin=CLUSTER_EXPANSION&datePosted=%5B%22${safePeriod}%22%5D&sortBy=%5B%22date_posted%22%5D`;
}

export const buildLinkedInSearchUrl = buildPastWeekSearchUrl;

export function buildSearchTasksFromProfile(profile, datePosted = 'past-24h') {
  const p = profile && Array.isArray(profile.roleTitles) && profile.roleTitles.length
    ? profile
    : DEFAULT_FALLBACK_PROFILE;

  const cities = (p.preferredCities?.length ? p.preferredCities : DEFAULT_FALLBACK_PROFILE.preferredCities)
    .slice(0, 5);
  const roles = (p.roleTitles?.length ? p.roleTitles : DEFAULT_FALLBACK_PROFILE.roleTitles)
    .slice(0, 5);

  const primaryPhrase = roles
    .slice(0, 3)
    .map((r) => `"${r}"`)
    .join(' OR ');

  const skills = (p.skills || []).map((s) => s.toLowerCase());
  const hasReactOrInertia = skills.some((s) => /react|inertia/.test(s));
  const hasLaravel = skills.some((s) => /laravel/.test(s));

  const tasks = [];
  for (const city of cities) {
    tasks.push({
      id: city.toLowerCase().replace(/[^a-z0-9]/g, ''),
      city,
      query: `(hiring OR vacancy OR opening) AND ${city} AND (${primaryPhrase}) NOT intern`,
    });
    if (hasLaravel && hasReactOrInertia) {
      tasks.push({
        id: city.toLowerCase().replace(/[^a-z0-9]/g, ''),
        city,
        query: `(hiring OR opening) AND ${city} AND (Laravel AND (React OR Inertia)) NOT intern`,
      });
    } else {
      tasks.push({
        id: city.toLowerCase().replace(/[^a-z0-9]/g, ''),
        city,
        query: `(hiring OR vacancy) AND (${city} OR #${city.replace(/\s+/g, '')}Jobs) AND ("Full Stack" OR Laravel OR PHP) NOT intern`,
      });
    }
  }

  if (p.remoteOk !== false) {
    tasks.push({
      id: 'remote',
      city: 'Remote',
      query: `(hiring OR opening) AND remote AND India AND (${primaryPhrase}) NOT intern`,
    });
    if (hasLaravel && hasReactOrInertia) {
      tasks.push({
        id: 'remote',
        city: 'Remote',
        query: `(hiring OR opening) AND remote AND India AND (Laravel AND React) NOT intern`,
      });
    }
  }

  return tasks.map((t) => ({ ...t, url: buildPastWeekSearchUrl(t.query, datePosted) }));
}

export function matchesProfileTech(flatText = '', profile = null) {
  if (BASE_TECH_RX.test(flatText)) return true;
  const skills = [
    ...(profile?.skills || []),
    ...(profile?.primaryStack || []),
    ...(profile?.secondaryStack || []),
    ...(profile?.roleTitles || []),
  ]
    .map((s) => String(s || '').trim())
    .filter((s) => s.length >= 2);

  for (const skill of skills) {
    const rx = new RegExp(`\\b${escapeRegex(skill)}\\b`, 'i');
    if (rx.test(flatText)) return true;
  }
  return false;
}

export function evaluatePostMatch(flatText = '', hasImage = false, profile = null) {
  const clean = String(flatText || '').trim();
  if (!clean && !hasImage) {
    return { matched: false, reasonKey: 'noImageOrText', reason: 'Skipped (empty card)' };
  }

  if (JOB_SEEKER_RX.test(clean)) {
    return { matched: false, reasonKey: 'jobSeeker', reason: 'Skipped (job seeker)' };
  }

  if (
    /\b\d+(?:\.\d+)?\s+years?\s+of\s+(?:[\w/+.-]+\s+){0,2}experience\b/i.test(clean) &&
    !HIRING_SIGNAL_RX.test(clean)
  ) {
    return { matched: false, reasonKey: 'jobSeeker', reason: 'Skipped (job seeker)' };
  }

  const avoid = Array.isArray(profile?.avoidKeywords) ? profile.avoidKeywords : [];
  const firstLine = clean.split(/\r?\n/)[0].slice(0, 160);
  const IGNORED_LANG_RX = /^(?:python|java|\.net)$/i;
  for (const kw of avoid) {
    const term = String(kw || '').trim();
    if (!term || IGNORED_LANG_RX.test(term)) continue;
    if (new RegExp(`\\b${escapeRegex(term)}\\b`, 'i').test(firstLine) && !/\bexperienced\b/i.test(firstLine)) {
      return { matched: false, reasonKey: 'avoidKeyword', reason: `Skipped (avoid: ${term})` };
    }
  }

  const hasTech = matchesProfileTech(clean, profile);
  const isUnrelated = UNRELATED_ROLE_RX.test(clean) && !hasTech;

  // Flyer-image posts: allow ANY caption length as long as it is not clearly an unrelated role
  if (hasImage) {
    if (isUnrelated) {
      return { matched: false, reasonKey: 'noTech', reason: 'Skipped (unrelated role)' };
    }
    return { matched: true, reasonKey: 'matched', reason: 'Image post (Gemini verifies)' };
  }

  if (isUnrelated || !hasTech) {
    return { matched: false, reasonKey: 'noTech', reason: 'Skipped (no matching tech)' };
  }

  if (!HIRING_SIGNAL_RX.test(clean)) {
    return { matched: false, reasonKey: 'noHiringSignal', reason: 'Skipped (no hiring signal)' };
  }

  return { matched: true, reasonKey: 'matched', reason: 'Matched hiring + skills' };
}

export function parseExperienceRange(text = '') {
  const s = String(text || '');
  const range = s.match(/(\d+(?:\.\d+)?)\s*(?:-|–|—|\bto\b)\s*(\d+(?:\.\d+)?)\s*\+?\s*(?:yrs?|years?)/i);
  if (range) {
    return { experienceMin: Number(range[1]), experienceMax: Number(range[2]) };
  }
  const single = s.match(/(\d+(?:\.\d+)?)\s*\+?\s*(?:yrs?|years?)/i);
  if (single) {
    const val = Number(single[1]);
    return { experienceMin: val, experienceMax: /\+/.test(single[0]) ? null : val };
  }
  return { experienceMin: null, experienceMax: null };
}

export function cardMatchesExpRange(card, targetMin = 2, targetMax = 4, includeUnspecified = true) {
  let min = typeof card.experienceMin === 'number' ? card.experienceMin : null;
  let max = typeof card.experienceMax === 'number' ? card.experienceMax : null;

  if (min === null && max === null) {
    const parsed = parseExperienceRange(
      card.experience || `${card.title || ''} ${card.summary || ''} ${card.extractedText || ''}`
    );
    min = parsed.experienceMin;
    max = parsed.experienceMax;
  }

  if (min === null && max === null) {
    return includeUnspecified;
  }

  const effectiveMax = max === null ? min + 2 : max;
  return min <= targetMax && effectiveMax >= targetMin;
}

export function computePostedAtFromAge(postedAge = '', nowMs = Date.now()) {
  const s = String(postedAge || '').trim().toLowerCase();
  if (!s) return new Date(nowMs).toISOString();
  if (s.includes('just') || s.includes('now')) return new Date(nowMs).toISOString();

  const m = s.match(/(\d+)\s*(mo|w|d|h|m)\b/);
  if (!m) return new Date(nowMs).toISOString();

  const val = Number(m[1]);
  const unit = m[2];
  let msOffset = 0;
  if (unit === 'm') msOffset = val * 60 * 1000;
  else if (unit === 'h') msOffset = val * 60 * 60 * 1000;
  else if (unit === 'd') msOffset = val * 24 * 60 * 60 * 1000;
  else if (unit === 'w') msOffset = val * 7 * 24 * 60 * 60 * 1000;
  else if (unit === 'mo') msOffset = val * 30 * 24 * 60 * 60 * 1000;

  return new Date(nowMs - msOffset).toISOString();
}

export function extractCompanyDomainSlug(company = '', rawBody = '', emails = []) {
  for (const em of emails || []) {
    const lower = String(em).toLowerCase();
    const domain = lower.split('@')[1] || '';
    const domainName = domain.split('.')[0] || '';
    if (domainName && !/^(gmail|yahoo|outlook|hotmail|proton|icloud|zoho|live)$/i.test(domainName)) {
      return domainName.replace(/[^a-z0-9]/g, '');
    }
    const localPrefix = lower.split('@')[0] || '';
    const parts = localPrefix
      .split(/[._-]/)
      .filter((p) => p.length >= 4 && !/^(hr|jobs|career|careers|info|admin|talent)$/i.test(p));
    if (parts.length > 1) return parts[parts.length - 1].replace(/[^a-z0-9]/g, '');
  }
  const atMatch = String(rawBody || '').match(/\b(?:at|join)\s+([A-Z][A-Za-z0-9]{2,24})\b/);
  if (atMatch) return atMatch[1].toLowerCase();
  return String(company || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 20);
}

export function buildJobDedupeKeys({
  author = '',
  company = '',
  title = '',
  rawBody = '',
  emails = [],
  city = '',
  experienceMin = null,
  experienceMax = null,
}) {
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

  // orgrole MUST include normalized title + experience so two different openings at one company never merge
  const orgSlug = extractCompanyDomainSlug(company || author, rawBody, emails);
  const titleSlug = String(title || '')
    .toLowerCase()
    .replace(/\b(?:we['’]?re|are|hiring|urgent|opening|for|at|join)\b/g, ' ')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 36);
  const expKey =
    experienceMin !== null || experienceMax !== null
      ? `${experienceMin ?? ''}to${experienceMax ?? ''}`
      : '';
  const cityKey = String(city || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  if (orgSlug.length >= 3 && titleSlug.length >= 4 && cityKey) {
    keys.push(`orgrole:${orgSlug}|${titleSlug}|${expKey}|${cityKey}`);
  }

  return [...new Set(keys)];
}

export function buildPostFingerprint(author = '', rawBody = '', emails = []) {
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

export function inferStacks(text = '') {
  const out = [];
  if (/\bphp\b|#phpdevl?oper|#phpjobs|#phplaravel/i.test(text)) out.push('PHP');
  if (/\blaravel\b|#laraveldevl?oper|#phplaravel/i.test(text)) out.push('PHP Laravel');
  if (/\bphp\b/i.test(text) && /\b(ai|openai|llm|chatgpt)\b/i.test(text)) out.push('PHP AI');
  if (/\blaravel\b/i.test(text) && /\b(ai|openai|llm|chatgpt)\b/i.test(text)) out.push('Laravel AI');
  if (/\blaravel\b/i.test(text) && /\breact(?:\.?js)?\b/i.test(text)) out.push('Laravel React');
  if (/\breact(?:\.?js)?\b|\binertia(?:\.?js)?\b/i.test(text) && !out.includes('Laravel React')) {
    out.push('React / Inertia');
  }
  if (/\b(?:node\.?js|nodejs|express(?:\.?js)?)\b|#(?:nodejs|expressjs|nodedeveloper)\b/i.test(text)) {
    out.push('Node + Express');
  }
  return out.length ? out : ['Full Stack'];
}

export function hasJobDetailsInText(text = '') {
  const clean = String(text || '').trim();
  if (clean.length < 120) return false;
  return (
    HIRING_SIGNAL_RX.test(clean) &&
    (BASE_TECH_RX.test(clean) || /@/.test(clean) || /\b\d+\s*[-–to]+\s*\d+\s*yrs?\b/i.test(clean))
  );
}

export function buildProfilePromptContext(profile) {
  if (!profile || !profile.name) {
    return 'Candidate profile not configured yet; prioritize PHP, Laravel, React, Inertia.js, Node.js, Express.js full-stack roles with 2-4 years experience.';
  }
  const parts = [
    `Candidate: ${profile.name} (${profile.totalYearsExp ?? 2.5} years experience)`,
    profile.primaryStack?.length ? `Primary Stack: ${profile.primaryStack.join(', ')}` : null,
    profile.secondaryStack?.length ? `Secondary Stack: ${profile.secondaryStack.join(', ')}` : null,
    profile.skills?.length ? `All Skills: ${profile.skills.slice(0, 18).join(', ')}` : null,
    profile.roleTitles?.length ? `Target Roles: ${profile.roleTitles.join(', ')}` : null,
    profile.preferredCities?.length
      ? `Preferred Cities: ${profile.preferredCities.join(', ')}${profile.remoteOk ? ' + Remote' : ''}`
      : null,
    profile.minSalary ? `Min Salary: ${profile.minSalary}` : null,
    profile.avoidKeywords?.length ? `Avoid: ${profile.avoidKeywords.join(', ')}` : null,
  ].filter(Boolean);
  return parts.join('\n');
}

export function scoreCardLocally(card, promptText = '', profile = null) {
  const hay = `${card.title || ''} ${card.company || ''} ${card.city || ''} ${card.experience || ''} ${(card.requiredSkills || card.skills || []).join(' ')} ${(card.targetStacks || []).join(' ')} ${card.summary || ''} ${card.extractedText || ''}`.toLowerCase();

  let score = 35;
  const profileSkills = [
    ...(profile?.primaryStack || ['PHP', 'Laravel', 'React']),
    ...(profile?.secondaryStack || ['Node.js', 'Express']),
    ...(profile?.skills || []),
  ];
  const matched = [];
  for (const sk of [...new Set(profileSkills)]) {
    const clean = String(sk || '').trim();
    if (clean.length < 2) continue;
    if (new RegExp(`\\b${escapeRegex(clean)}\\b`, 'i').test(hay)) {
      score += 9;
      if (matched.length < 4) matched.push(clean);
    }
  }

  const targetExp = Number(profile?.totalYearsExp ?? 2.5);
  if (cardMatchesExpRange(card, Math.max(0, targetExp - 1), targetExp + 1.5, false)) {
    score += 12;
  } else if (
    typeof card.experienceMin === 'number' &&
    card.experienceMin > targetExp + 2.5
  ) {
    score -= 20;
  }

  if (HIRING_SIGNAL_RX.test(hay)) score += 5;

  const queryTerms = String(promptText || '')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 2 && !/^(find|jobs|for|with|and|the|best|top)$/i.test(w));
  let matchedTerms = 0;
  for (const t of queryTerms) {
    if (hay.includes(t)) matchedTerms += 1;
  }
  score += Math.min(20, matchedTerms * 5);

  const bounded = Math.max(10, Math.min(99, Math.round(score)));
  const reasons = [
    matched.length ? matched.join(', ') : null,
    card.experienceMin !== null && card.experienceMin !== undefined
      ? `${card.experienceMin}${card.experienceMax ? `-${card.experienceMax}` : '+'} yrs`
      : card.experience || null,
    card.city && card.city !== 'LinkedIn Post' ? card.city : null,
  ].filter(Boolean);

  return {
    id: card.id,
    score: bounded,
    reason: reasons.join(' · ') || 'Matches resume skills',
  };
}

export function resetStuckProcessingItems(queue = []) {
  let changed = false;
  const nextQueue = (queue || []).map((q) => {
    if (q.status === 'processing') {
      changed = true;
      return { ...q, status: 'pending', error: null };
    }
    return q;
  });
  return { nextQueue, changed };
}

export function applyQueueItemRetry(item, errorMsg = 'Gemini error', maxRetries = 3) {
  const nextCount = (Number(item?.retryCount) || 0) + 1;
  if (nextCount < maxRetries) {
    return {
      ...item,
      status: 'pending',
      retryCount: nextCount,
      error: `${errorMsg} (retry ${nextCount}/${maxRetries})`,
    };
  }
  return {
    ...item,
    status: 'failed',
    retryCount: nextCount,
    imageBase64: '',
    error: errorMsg,
  };
}

export function extractContactInfo(rawBody = '', externalLinks = [], author = '', authorUrl = '') {
  const text = String(rawBody || '');
  const emails = [
    ...new Set((text.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || []).map((e) => e.toLowerCase())),
  ];

  const phoneMatches = text.match(/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/g) || [];
  const phones = [...new Set(phoneMatches.map((p) => p.replace(/\s+/g, '').trim()))];

  const whatsappLinks = (text.match(/https?:\/\/(?:wa\.me|api\.whatsapp\.com)\/[^\s)>]+/gi) || []);
  const whatsappNearMatches =
    text.match(/(?:whatsapp|wa\.me|ping\s+on\s+wa)[:\s-]*(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/gi) || [];
  const whatsappNums = whatsappNearMatches
    .map((m) => (m.match(/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/) || [''])[0].replace(/\s+/g, ''))
    .filter(Boolean);
  const whatsapp = [...new Set([...whatsappNums, ...whatsappLinks])];

  const cleanLinks = [...new Set((externalLinks || []).filter((u) => /^https?:\/\//i.test(String(u || ''))))];
  const formsLinks = cleanLinks.filter((u) =>
    /(?:forms\.gle|docs\.google\.com\/forms|typeform\.com|airtable\.com|tally\.so|notion\.site)/i.test(u)
  );

  const dmRequested = /\b(?:dm\s+me|send\s+(?:me\s+)?(?:a\s+)?dm|drop\s+(?:a\s+)?dm|dm\s+(?:your\s+)?(?:cv|resume)|inbox\s+me)\b/i.test(
    text
  );
  const commentEmailRequested =
    /\b(?:comment\s+(?:your\s+)?email|drop\s+(?:your\s+)?email\s+(?:in\s+)?(?:the\s+)?comments?|comment\s+"?interested"?)\b/i.test(
      text
    );

  return {
    emails,
    phones,
    whatsapp,
    formsLinks,
    applyLinks: cleanLinks,
    dmRequested,
    commentEmailRequested,
    authorName: String(author || '').trim(),
    authorUrl: String(authorUrl || '').trim(),
  };
}

function getProfileSummaryFields(profile = {}) {
  const p = profile && typeof profile === 'object' ? profile : {};
  const name = String(p.name || 'Neel').trim() || 'Neel';
  const years = p.totalYearsExp ?? DEFAULT_FALLBACK_PROFILE.totalYearsExp;
  const primary = (Array.isArray(p.primaryStack) && p.primaryStack.length
    ? p.primaryStack
    : DEFAULT_FALLBACK_PROFILE.primaryStack
  ).slice(0, 3);
  const phone = String(p.phone || '').trim();
  const noticePeriod = String(p.noticePeriod || '').trim();
  return { name, years, primary, phone, noticePeriod };
}

export function buildApplyEmailDraft(card = {}, profile = {}) {
  const { name, years, primary, phone, noticePeriod } = getProfileSummaryFields(profile);
  const title = String(card.title || 'Developer').trim();
  const company = card.company && card.company !== 'Hiring Company' ? String(card.company).trim() : '';
  const authorFirst = String(card.author || '').trim().split(/\s+/)[0];
  const greeting = authorFirst && !/^(linkedin|hiring)$/i.test(authorFirst) ? `Hi ${authorFirst},` : 'Hi Team,';
  const stackSlash = primary.join('/');
  const subject = `Application for ${title} - ${name} (${years} yrs ${stackSlash})`;

  const roleLine = company
    ? `I am writing to apply for the ${title} opening at ${company}.`
    : `I am writing to apply for the ${title} opening you shared on LinkedIn.`;
  const expLine = `I bring ${years} years of hands-on experience building production apps with ${primary.join(', ')}.${
    noticePeriod ? ` Notice period: ${noticePeriod}.` : ''
  }`;
  const closingLines = ['Resume attached.', '', 'Thanks,', name, phone || null].filter((l) => l !== null);
  const body = [greeting, '', roleLine, expLine, '', ...closingLines].join('\n');

  const toList = card.contact?.emails?.length ? card.contact.emails : card.emails || [];
  const to = String(toList[0] || '').trim();

  return { to, subject, body };
}

export function buildGmailComposeUrl(card = {}, profile = {}, overrideDraft = null) {
  const draft = overrideDraft || buildApplyEmailDraft(card, profile);
  const params = new URLSearchParams({
    view: 'cm',
    to: draft.to || '',
    su: draft.subject || '',
    body: draft.body || '',
  });
  return `https://mail.google.com/mail/?${params.toString()}`;
}

export function buildMailtoUrl(card = {}, profile = {}, overrideDraft = null) {
  const draft = overrideDraft || buildApplyEmailDraft(card, profile);
  const to = encodeURIComponent(draft.to || '');
  const su = encodeURIComponent(draft.subject || '');
  const body = encodeURIComponent(draft.body || '');
  return `mailto:${to}?subject=${su}&body=${body}`;
}

export function buildLinkedInDmTemplate(card = {}, profile = {}) {
  const { name, years, primary } = getProfileSummaryFields(profile);
  const authorFirst = String(card.author || '').trim().split(/\s+/)[0];
  const greeting = authorFirst && !/^(linkedin|hiring)$/i.test(authorFirst) ? `Hi ${authorFirst},` : 'Hi,';
  const title = String(card.title || 'Developer').trim();
  const company = card.company && card.company !== 'Hiring Company' ? ` at ${card.company}` : '';
  return `${greeting} I saw your post about the ${title} role${company}. I have ${years} years of experience with ${primary.join(
    ', '
  )} and would love to be considered. Happy to share my resume! — ${name}`;
}

export function matchesCardStatusFilter(card, statusFilter = 'active', hideApplied = true, isApplied = false, isSkipped = false) {
  if (statusFilter === 'follow-up') return card?.status === 'follow-up';
  if (statusFilter === 'applied') return Boolean(isApplied);
  if (statusFilter === 'skipped') return Boolean(isSkipped);
  if (hideApplied && (isApplied || isSkipped)) return false;
  return true;
}

export function canRunScheduledAutoScan(autoScanConfig = {}, autoScanUsage = {}, todayStr = '') {
  if (!autoScanConfig?.enabled) return { allowed: false, used: 0, max: 4 };
  const max = Math.max(1, Math.min(20, Number(autoScanConfig.maxScansPerDay) || 4));
  const used = autoScanUsage?.date === todayStr ? Number(autoScanUsage.count) || 0 : 0;
  return { allowed: used < max, used, max };
}
