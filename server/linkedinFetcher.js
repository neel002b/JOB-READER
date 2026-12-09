import { stripHtml } from './jobFetcher.js';

const CACHE_TTL_MS = 15 * 60 * 1000;
const cacheByKey = new Map();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const GUJARAT_CITIES = [
  {
    id: 'ahmedabad',
    label: 'Ahmedabad',
    geoId: '104990346',
    locationParam: 'location=Ahmedabad%2C%20Gujarat%2C%20India',
    userSearchUrl:
      'https://www.linkedin.com/jobs/search/?keywords=PHP&location=Ahmedabad%2C%20Gujarat%2C%20India&f_TPR=r604800&sortBy=DD',
  },
  {
    id: 'surat',
    label: 'Surat',
    geoId: '101866859',
    locationParam: 'geoId=101866859',
    userSearchUrl:
      'https://www.linkedin.com/jobs/search-results/?keywords=PHP&origin=JOB_SEARCH_PAGE_LOCATION_AUTOCOMPLETE&geoId=101866859&f_TPR=r604800&sortBy=DD',
  },
  {
    id: 'vadodara',
    label: 'Vadodara',
    geoId: '106728703',
    locationParam: 'geoId=106728703',
    userSearchUrl:
      'https://www.linkedin.com/jobs/search-results/?keywords=PHP&origin=JOB_SEARCH_PAGE_LOCATION_AUTOCOMPLETE&geoId=106728703&f_TPR=r604800&sortBy=DD',
  },
  {
    id: 'gandhinagar',
    label: 'Gandhinagar',
    geoId: '106599422',
    locationParam: 'location=Gandhinagar%2C%20Gujarat%2C%20India',
    userSearchUrl:
      'https://www.linkedin.com/jobs/search/?keywords=PHP&location=Gandhinagar%2C%20Gujarat%2C%20India&f_TPR=r604800&sortBy=DD',
  },
];

export const TARGET_QUERIES = [
  { id: 'php', label: 'PHP', query: 'PHP' },
  { id: 'php-laravel', label: 'PHP Laravel', query: 'PHP Laravel' },
  { id: 'php-ai', label: 'PHP AI', query: 'PHP AI' },
  { id: 'laravel-ai', label: 'Laravel AI', query: 'Laravel AI' },
  { id: 'laravel-react', label: 'Laravel React', query: 'Laravel React' },
  { id: 'node-express', label: 'Node + Express', query: 'Node.js Express' },
];

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
};

function decodeEntities(str = '') {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSearchCards(html, cityLabel, queryLabel) {
  const cards = [];
  const liBlocks = html.split(/<li>\s*<div[^>]*class="[^"]*base-card/i).slice(1);

  for (const block of liBlocks) {
    const urnMatch = block.match(/data-entity-urn="urn:li:jobPosting:(\d+)"/i);
    const linkMatch = block.match(/href="(https:\/\/[^"]*linkedin\.com\/jobs\/view\/[^"?]+)/i);
    const titleMatch = block.match(/base-search-card__title[^>]*>([\s\S]*?)<\/h3>/i);
    const companyMatch = block.match(/base-search-card__subtitle[^>]*>([\s\S]*?)<\/h4>/i);
    const locMatch = block.match(/job-search-card__location[^>]*>([\s\S]*?)<\/span>/i);
    const timeMatch = block.match(/<time[^>]*datetime="([^"]+)"[^>]*>([\s\S]*?)<\/time>/i);

    const jobId = urnMatch?.[1] || linkMatch?.[1]?.match(/-(\d+)$/)?.[1];
    if (!jobId) continue;

    const title = decodeEntities(stripHtml(titleMatch?.[1] || ''));
    const company = decodeEntities(stripHtml(companyMatch?.[1] || ''));
    const location = decodeEntities(stripHtml(locMatch?.[1] || `${cityLabel}, Gujarat, India`));
    if (!title || !company) continue;

    const applyUrl = linkMatch?.[1]
      ? linkMatch[1]
      : `https://in.linkedin.com/jobs/view/${jobId}`;

    cards.push({
      id: `li-${jobId}`,
      jobId,
      title,
      company,
      location,
      city: cityLabel,
      matchedQueries: [queryLabel],
      remote: /\bremote\b/i.test(`${title} ${location}`),
      remoteType: /\bremote\b/i.test(`${title} ${location}`)
        ? 'Remote'
        : /\bhybrid\b/i.test(`${title} ${location}`)
          ? 'Hybrid'
          : 'Onsite',
      salary: null,
      tags: ['LinkedIn', cityLabel],
      postedAt: timeMatch?.[1] ? new Date(timeMatch[1]).toISOString() : new Date().toISOString(),
      postedText: decodeEntities(stripHtml(timeMatch?.[2] || 'Past week')),
      source: 'LinkedIn Jobs',
      sourceType: 'live',
      applyUrl,
      excerpt: '',
      description: '',
    });
  }
  return cards;
}

async function fetchWithBackoff(url) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(5500) });
    if (res.ok) return res.text();
    if (res.status === 429 && attempt === 0) {
      await sleep(1200);
      continue;
    }
    throw new Error(`HTTP ${res.status}`);
  }
  throw new Error('HTTP 429');
}

async function fetchJobDetail(jobId) {
  try {
    const html = await fetchWithBackoff(
      `https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${jobId}`
    );
    const descMatch = html.match(
      /class="[^"]*show-more-less-html__markup[^"]*"[^>]*>([\s\S]*?)<\/div>/i
    );
    return descMatch ? stripHtml(descMatch[1]) : '';
  } catch {
    return '';
  }
}

const NON_TARGET_TITLE_RX =
  /\b(python|django|flask|java(?!script)|\.net|asp\.net|sap|salesforce|shopify|ios|android|flutter|react native|intern(?:ship)?|trainee|technical support|customer support|hr|recruiter|sales|marketing|seo|teaching assistant)\b/i;

export function classifyTargetStacks(job) {
  const titleText = job.title || '';
  const titleHasTarget = /\b(php|laravel|node\.?js|nodejs|express(?:\.?js)?)\b/i.test(titleText);

  // Exclude unrelated roles (e.g., "Python Developer Internship", "Technical Support")
  // whose "About Company" boilerplate merely mentions PHP/Node training/services
  if (NON_TARGET_TITLE_RX.test(titleText) && !titleHasTarget) {
    return {
      stacks: [],
      hasPhp: false,
      hasLaravel: false,
      hasNodeExpress: false,
      hasReact: false,
      hasAi: false,
      isRelevantTarget: false,
    };
  }

  const text = `${titleText} ${job.description || ''}`;
  const hasPhp = /\bphp\b/i.test(text);
  const hasLaravel = /\blaravel\b/i.test(text);
  const hasNodeExpress = /\b(node\.?js|nodejs|express(?:\.?js)?)\b/i.test(text);
  const hasReact = /\breact(?:\.?js)?\b/i.test(text);
  const hasAi = /\b(ai|openai|llm|chatgpt|generative ai|machine learning|langchain|rag)\b/i.test(text);

  const stacks = [];
  if (hasPhp) stacks.push('PHP');
  if (hasLaravel) stacks.push('PHP Laravel');
  if (hasPhp && hasAi) stacks.push('PHP AI');
  if (hasLaravel && hasAi) stacks.push('Laravel AI');
  if (hasLaravel && hasReact) stacks.push('Laravel React');
  if (hasNodeExpress) stacks.push('Node + Express');

  return {
    stacks,
    hasPhp,
    hasLaravel,
    hasNodeExpress,
    hasReact,
    hasAi,
    isRelevantTarget: hasPhp || hasLaravel || hasNodeExpress,
  };
}

export async function crawlLinkedInJobs({
  includeRemoteIndia = false,
  forceRefresh = false,
} = {}) {
  const cacheKey = includeRemoteIndia ? 'gujarat+remote' : 'gujarat';
  const now = Date.now();
  const existing = cacheByKey.get(cacheKey);
  if (!forceRefresh && existing && now - existing.timestamp < CACHE_TTL_MS) {
    return { ...existing.payload, fromCache: true };
  }

  const cities = includeRemoteIndia
    ? [
        ...GUJARAT_CITIES,
        {
          id: 'remote-india',
          label: 'Remote (India)',
          locationParam: 'location=India&f_WT=2',
          userSearchUrl:
            'https://www.linkedin.com/jobs/search/?keywords=PHP%20Laravel&location=India&f_WT=2&f_TPR=r604800&sortBy=DD',
        },
      ]
    : GUJARAT_CITIES;

  // Fetch broad PHP + Laravel queries per city (4-5 sequential requests to avoid LinkedIn 429 throttling),
  // sorted most-recent first (sortBy=DD) so newest postings always crawl at the top.
  const crawlTasks = [];
  for (const city of cities) {
    if (city.id === 'ahmedabad') {
      crawlTasks.push(
        {
          city: city.label,
          query: 'PHP',
          url: `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=PHP&${city.locationParam}&f_TPR=r604800&sortBy=DD&start=0`,
        },
        {
          city: city.label,
          query: 'PHP Laravel',
          url: `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=Laravel&${city.locationParam}&f_TPR=r604800&sortBy=DD&start=0`,
        },
        {
          city: city.label,
          query: 'Node + Express',
          url: `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=${encodeURIComponent('Node.js Express')}&${city.locationParam}&f_TPR=r604800&sortBy=DD&start=0`,
        }
      );
    } else if (city.id === 'surat') {
      crawlTasks.push(
        {
          city: city.label,
          query: 'PHP',
          url: `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=PHP&${city.locationParam}&f_TPR=r604800&sortBy=DD&start=0`,
        },
        {
          city: city.label,
          query: 'Node + Express',
          url: `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=${encodeURIComponent('Node.js Express')}&${city.locationParam}&f_TPR=r604800&sortBy=DD&start=0`,
        }
      );
    } else {
      crawlTasks.push({
        city: city.label,
        query: 'PHP',
        url: `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=${encodeURIComponent(
          city.id === 'remote-india' ? 'PHP Laravel' : 'PHP'
        )}&${city.locationParam}&f_TPR=r604800&sortBy=DD&start=0`,
      });
    }
  }

  const settled = [];
  for (let i = 0; i < crawlTasks.length; i += 1) {
    const task = crawlTasks[i];
    try {
      const html = await fetchWithBackoff(task.url);
      settled.push({
        status: 'fulfilled',
        value: { task, cards: parseSearchCards(html, task.city, task.query) },
      });
    } catch (reason) {
      settled.push({ status: 'rejected', reason });
    }
    if (i + 1 < crawlTasks.length) await sleep(450);
  }

  const byJobId = new Map();
  let okRequests = 0;
  let failedRequests = 0;

  for (const item of settled) {
    if (item.status !== 'fulfilled') {
      failedRequests += 1;
      continue;
    }
    okRequests += 1;
    for (const card of item.value.cards) {
      const prev = byJobId.get(card.id);
      if (prev) {
        if (!prev.matchedQueries.includes(item.value.task.query)) {
          prev.matchedQueries.push(item.value.task.query);
        }
      } else {
        byJobId.set(card.id, card);
      }
    }
  }

  // Merge with previous good cached jobs if LinkedIn throttled any requests
  if (existing?.payload?.jobs && failedRequests > 0) {
    for (const oldJob of existing.payload.jobs) {
      if (!byJobId.has(oldJob.id)) {
        byJobId.set(oldJob.id, oldJob);
      }
    }
  }

  const uniqueJobs = [...byJobId.values()].sort(
    (a, b) => Date.parse(b.postedAt || 0) - Date.parse(a.postedAt || 0)
  );

  // Fetch full descriptions for up to 12 unique jobs in polite batches of 3 (stays well under 30s serverless limit)
  const toEnrich = uniqueJobs.slice(0, 12);
  for (let i = 0; i < toEnrich.length; i += 3) {
    const batch = toEnrich.slice(i, i + 3);
    const details = await Promise.allSettled(
      batch.map((j) => (j.description ? Promise.resolve(j.description) : fetchJobDetail(j.jobId)))
    );
    details.forEach((d, idx) => {
      if (d.status === 'fulfilled' && d.value) {
        batch[idx].description = d.value;
        batch[idx].excerpt = d.value.slice(0, 240);
      }
    });
    if (i + 3 < toEnrich.length) await sleep(150);
  }

  // Filter to jobs that actually require PHP or Laravel (removing SAP/Teaching/Support noise)
  const relevantJobs = [];
  for (const job of uniqueJobs) {
    const info = classifyTargetStacks(job);
    if (!info.isRelevantTarget) continue;
    job.targetStacks = info.stacks;
    job.tags = [...new Set([job.city, ...info.stacks])];
    relevantJobs.push(job);
  }

  const payload = {
    jobs: relevantJobs,
    totalCrawledRaw: uniqueJobs.length,
    sources: [
      {
        name: 'LinkedIn Gujarat & Target Crawl',
        ok: okRequests > 0,
        count: relevantJobs.length,
        requestsOk: okRequests,
        requestsFailed: failedRequests,
      },
    ],
    fetchedAt: new Date().toISOString(),
    fromCache: false,
    usingFallback: false,
  };

  cacheByKey.set(cacheKey, { timestamp: now, payload });
  return payload;
}
