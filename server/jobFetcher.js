import { FALLBACK_JOBS } from './fallbackJobs.js';

const CACHE_TTL_MS = 5 * 60 * 1000;
let cachedResult = null;

function decodeEntities(str = '') {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

export function stripHtml(html = '') {
  if (!html) return '';
  const withBreaks = html
    .replace(/<\/(p|div|li|h[1-6]|br)\s*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(withBreaks)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatSalary(min, max, currency = 'USD', period = 'year') {
  const nMin = Number(min);
  const nMax = Number(max);
  if (!nMin && !nMax) return null;
  const fmt = (n) => (n >= 1000 ? `${Math.round(n / 1000)}k` : `${n}`);
  const sym = currency === 'EUR' ? '€' : currency === 'INR' ? '₹' : '$';
  const suffix = period ? ` / ${period}` : '';
  if (nMin && nMax && nMin !== nMax) return `${sym}${fmt(nMin)} – ${sym}${fmt(nMax)}${suffix}`;
  return `${sym}${fmt(nMax || nMin)}${suffix}`;
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'RoleRadar-ResumeJobFinder/1.0',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return res.json();
}

async function fetchRemoteOK() {
  const data = await fetchJson('https://remoteok.com/api');
  if (!Array.isArray(data)) return [];
  return data
    .slice(1, 70)
    .filter((j) => j && j.position && j.company)
    .map((j) => {
      const description = stripHtml(j.description || '');
      return {
        id: `remoteok-${j.id || j.slug}`,
        title: decodeEntities(j.position),
        company: decodeEntities(j.company),
        location: decodeEntities(j.location || 'Worldwide Remote'),
        remote: true,
        remoteType: 'Remote',
        salary: formatSalary(j.salary_min, j.salary_max, 'USD', 'yr'),
        tags: Array.isArray(j.tags) ? j.tags.slice(0, 8) : [],
        postedAt: j.date || new Date().toISOString(),
        source: 'RemoteOK',
        sourceType: 'live',
        applyUrl: j.apply_url || j.url,
        excerpt: description.slice(0, 220),
        description,
      };
    });
}

async function fetchJobicy(params, label) {
  const data = await fetchJson(`https://jobicy.com/api/v2/remote-jobs?${params}`);
  const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
  return jobs.map((j) => {
    const description = stripHtml(j.jobDescription || j.jobExcerpt || '');
    return {
      id: `jobicy-${j.id}`,
      title: decodeEntities(j.jobTitle || ''),
      company: decodeEntities(j.companyName || ''),
      location: decodeEntities(j.jobGeo || 'Worldwide Remote'),
      remote: true,
      remoteType: 'Remote',
      salary: formatSalary(j.salaryMin, j.salaryMax, j.salaryCurrency || 'USD', j.salaryPeriod || 'yr'),
      tags: [...(j.jobIndustry || []), ...(j.jobType || []), j.jobLevel].filter(Boolean),
      postedAt: j.pubDate ? new Date(j.pubDate).toISOString() : new Date().toISOString(),
      source: label,
      sourceType: 'live',
      applyUrl: j.url,
      excerpt: stripHtml(j.jobExcerpt || description).slice(0, 220),
      description,
    };
  });
}

async function fetchHimalayas() {
  const data = await fetchJson('https://himalayas.app/jobs/api?limit=50');
  const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
  return jobs.map((j, idx) => {
    const description = stripHtml(j.description || j.excerpt || '');
    const restrictions = Array.isArray(j.locationRestrictions) && j.locationRestrictions.length > 0
      ? j.locationRestrictions.join(', ')
      : 'Worldwide Remote';
    return {
      id: `himalayas-${idx}-${(j.companyName || '').toLowerCase().replace(/\W+/g, '')}`,
      title: decodeEntities(j.title || ''),
      company: decodeEntities(j.companyName || ''),
      location: restrictions,
      remote: true,
      remoteType: 'Remote',
      salary: formatSalary(j.minSalary, j.maxSalary, j.currency || 'USD', 'yr'),
      tags: Array.isArray(j.categories) ? j.categories.slice(0, 8) : [],
      postedAt: j.pubDate ? new Date(j.pubDate * 1000).toISOString() : new Date().toISOString(),
      source: 'Himalayas',
      sourceType: 'live',
      applyUrl: j.applicationLink || j.guid,
      excerpt: stripHtml(j.excerpt || description).slice(0, 220),
      description,
    };
  });
}

async function fetchArbeitnow() {
  const data = await fetchJson('https://www.arbeitnow.com/api/job-board-api');
  const jobs = Array.isArray(data?.data) ? data.data : [];
  return jobs.slice(0, 60).map((j) => {
    const description = stripHtml(j.description || '');
    return {
      id: `arbeitnow-${j.slug}`,
      title: decodeEntities(j.title || ''),
      company: decodeEntities(j.company_name || ''),
      location: decodeEntities(j.location || (j.remote ? 'Remote' : 'Europe / Relocation')),
      remote: Boolean(j.remote),
      remoteType: j.remote ? 'Remote' : 'Onsite / Hybrid',
      salary: null,
      tags: Array.isArray(j.tags) ? j.tags.slice(0, 8) : [],
      postedAt: j.created_at ? new Date(j.created_at * 1000).toISOString() : new Date().toISOString(),
      source: 'Arbeitnow',
      sourceType: 'live',
      applyUrl: j.url || `https://www.arbeitnow.com/view/${j.slug}`,
      excerpt: description.slice(0, 220),
      description,
    };
  });
}

const TECH_TITLE_RX =
  /\b(developer|engineer|software|full[- ]?stack|backend|front[- ]?end|laravel|php|react|vue|javascript|typescript|node|python|web|devops|cloud|api|sql|database|ai|llm|programmer|sre|architect|coder)\b/i;

const NON_DEV_TITLE_RX =
  /\b(account executive|sales|presales|pre-sales|business development|bdr|sdr|recruiter|talent|marketing|seo|copywriter|content writer|customer support|customer success|account manager|finance|legal|counsel|payroll|hr|human resources)\b/i;

export async function fetchAllJobs({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedResult && now - cachedResult.timestamp < CACHE_TTL_MS) {
    return { ...cachedResult.payload, fromCache: true };
  }

  const adapters = [
    { name: 'RemoteOK', fn: fetchRemoteOK },
    { name: 'Jobicy (Dev)', fn: () => fetchJobicy('count=45&industry=dev', 'Jobicy') },
    { name: 'Jobicy (PHP/Laravel)', fn: () => fetchJobicy('count=25&tag=php', 'Jobicy') },
    { name: 'Jobicy (React)', fn: () => fetchJobicy('count=25&tag=react', 'Jobicy') },
    { name: 'Himalayas', fn: fetchHimalayas },
    { name: 'Arbeitnow', fn: fetchArbeitnow },
  ];

  const settled = await Promise.allSettled(adapters.map((a) => a.fn()));

  const sourceStats = [];
  const rawJobs = [];

  settled.forEach((res, i) => {
    const name = adapters[i].name;
    if (res.status === 'fulfilled') {
      sourceStats.push({ name, ok: true, count: res.value.length });
      rawJobs.push(...res.value);
    } else {
      sourceStats.push({ name, ok: false, count: 0, error: res.reason?.message || 'Unavailable' });
    }
  });

  // Deduplicate and keep engineering/tech roles
  const seen = new Set();
  const deduped = [];
  for (const job of rawJobs) {
    if (!job.title || !job.company || !job.applyUrl) continue;
    const key = `${job.title.toLowerCase().trim()}::${job.company.toLowerCase().trim()}`;
    if (seen.has(key)) continue;

    const titleAndTags = `${job.title} ${(job.tags || []).join(' ')}`;
    if (!TECH_TITLE_RX.test(job.title) && !TECH_TITLE_RX.test(titleAndTags)) continue;
    if (NON_DEV_TITLE_RX.test(job.title) && !/\b(software|full[- ]?stack|backend|front[- ]?end|laravel|php|react|web)\s+(developer|engineer)\b/i.test(job.title)) {
      continue;
    }

    seen.add(key);
    deduped.push(job);
  }

  const usingFallback = deduped.length === 0;
  const jobs = usingFallback ? FALLBACK_JOBS : deduped;

  const payload = {
    jobs,
    sources: sourceStats,
    fetchedAt: new Date().toISOString(),
    fromCache: false,
    usingFallback,
  };

  cachedResult = { timestamp: now, payload };
  return payload;
}
