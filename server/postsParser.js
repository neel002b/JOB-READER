import { stripHtml } from './jobFetcher.js';

export const POST_HASHTAGS = [
  '#SuratJobs',
  '#SuratJob',
  '#AhmedabadJobs',
  '#GandhinagarJobs',
  '#GujaratJobs',
  '#VadodaraJobs',
  '#LaravelDeveloper',
  '#PHPDeveloper',
  '#PHPJobs',
  '#ITJobs',
  '#Hiring',
  '#FullStackDeveloper',
  '#TechHiring',
  '#WebDeveloper',
  '#RemoteJobs',
  '#ContractHiring',
  '#NodeJS',
  '#ExpressJS',
];

export const LINKEDIN_POST_SEARCH_LINKS = [
  {
    id: 'ahmedabad',
    label: '#AhmedabadJobs Hiring #PHPDeveloper (Latest)',
    query: '#AhmedabadJobs Hiring #PHPDeveloper · Latest Past Week',
    url: 'https://www.linkedin.com/search/results/content/?keywords=%23AhmedabadJobs%20Hiring%20%23PHPDeveloper&origin=CLUSTER_EXPANSION&datePosted=%5B%22past-week%22%5D&sortBy=%5B%22date_posted%22%5D',
  },
  {
    id: 'surat',
    label: '#SuratJobs Hiring #LaravelDeveloper (Latest)',
    query: '#SuratJobs Hiring #LaravelDeveloper · Latest Past Week',
    url: 'https://www.linkedin.com/search/results/content/?keywords=%23SuratJobs%20Hiring%20%23LaravelDeveloper&origin=CLUSTER_EXPANSION&datePosted=%5B%22past-week%22%5D&sortBy=%5B%22date_posted%22%5D',
  },
  {
    id: 'node-express',
    label: '#NodeJS #ExpressJS Hiring (Latest)',
    query: 'Node.js Express Hiring · Latest Past Week',
    url: 'https://www.linkedin.com/search/results/content/?keywords=Node.js%20Express%20Hiring&origin=CLUSTER_EXPANSION&datePosted=%5B%22past-week%22%5D&sortBy=%5B%22date_posted%22%5D',
  },
  {
    id: 'gandhinagar',
    label: '#GandhinagarJobs Hiring #PHPDeveloper (Latest)',
    query: '#GandhinagarJobs Hiring #PHPDeveloper · Latest Past Week',
    url: 'https://www.linkedin.com/search/results/content/?keywords=%23GandhinagarJobs%20Hiring%20%23PHPDeveloper&origin=CLUSTER_EXPANSION&datePosted=%5B%22past-week%22%5D&sortBy=%5B%22date_posted%22%5D',
  },
  {
    id: 'vadodara',
    label: '#VadodaraJobs Hiring #PHPDeveloper (Latest)',
    query: '#VadodaraJobs Hiring #PHPDeveloper · Latest Past Week',
    url: 'https://www.linkedin.com/search/results/content/?keywords=%23VadodaraJobs%20Hiring%20%23PHPDeveloper&origin=CLUSTER_EXPANSION&datePosted=%5B%22past-week%22%5D&sortBy=%5B%22date_posted%22%5D',
  },
  {
    id: 'remote-contract',
    label: '#Hiring #PHPDeveloper #PHPJobs #RemoteJobs #ContractHiring #ITJobs (Latest)',
    query: '#Hiring #PHPDeveloper #RemoteJobs #ContractHiring · Latest Past Week',
    url: 'https://www.linkedin.com/search/results/content/?keywords=%23Hiring%20%23PHPDeveloper%20%23RemoteJobs%20%23ITJobs&origin=CLUSTER_EXPANSION&datePosted=%5B%22past-week%22%5D&sortBy=%5B%22date_posted%22%5D',
  },
];

const TARGET_RX =
  /\b(php|laravel|node\.?js|nodejs|express(?:\.?js)?|react(?:\.?js)?|openai|\bai\b|llm|full[- ]?stack(?:\s*developer)?|web\s*developer|phpdevl?oper|laraveldevl?oper|phpjobs|phplaraveldevlopw?er|suratjobs?|surathiring|ahmem?dabadjobs|ahmedabadhiring|gandhinagarjobs|gandhinagarhiring|gujaratjobs|vadodarajobs|vadodarahiring|remotejobs|contracthiring)\b/i;

const HIRING_RX =
  /\bhiring\b|#(?:hiring|techhiring|contracthiring|hiringnow|wearehiring|nowhiring)\b/i;

const HASHTAG_RX =
  /#(?:suratjobs|suratjob|ahmedabadjobs|ahmemdabadjobs|gandhinagarjobs|gujaratjobs|vadodarajobs|remotejobs|contracthiring|laraveldeveloper|laraveldevloper|phpdeveloper|phpdevloper|phpjobs|itjobs|hiring|hiringnow|wearehiring|fullstackdeveloper|techhiring|webdeveloper|nodejs|expressjs|nodedeveloper|phplaravel(?:devlopw?er|developer)?|surathiring|ahmedabadhiring|gandhinagarhiring|vadodarahiring|php|laravel|reactjs)\b/gi;

function detectStacks(text) {
  const stacks = [];
  const hasPhp = /\bphp\b|#phpdevl?oper|#phpjobs|#phplaraveldevlopw?er/i.test(text);
  const hasLaravel = /\blaravel\b|#laraveldevl?oper|#phplaraveldevlopw?er/i.test(text);
  const hasNodeExpress = /\b(node\.?js|nodejs|express(?:\.?js)?)\b|#(?:nodejs|expressjs|nodedeveloper)\b/i.test(text);
  const hasReact = /\breact(?:\.?js)?\b/i.test(text);
  const hasAi = /\b(ai|openai|llm|chatgpt|chatbot)\b/i.test(text);

  if (hasPhp) stacks.push('PHP');
  if (hasLaravel) stacks.push('PHP Laravel');
  if (hasPhp && hasAi) stacks.push('PHP AI');
  if (hasLaravel && hasAi) stacks.push('Laravel AI');
  if (hasLaravel && hasReact) stacks.push('Laravel React');
  if (hasNodeExpress) stacks.push('Node + Express');
  return stacks;
}

function detectHashtags(text) {
  const found = new Set();
  for (const m of text.matchAll(HASHTAG_RX)) {
    found.add(m[0].toLowerCase());
  }
  return [...found];
}

function detectLocationHint(text) {
  const cityMatch = text.match(
    /\b(Ahmedabad|Ahmemdabad|Surat|Vadodara|Gandhinagar|Rajkot|Gujarat|Remote|India)\b/i
  );
  if (cityMatch) {
    return cityMatch[0].toLowerCase() === 'ahmemdabad' ? 'Ahmedabad' : cityMatch[0];
  }
  if (/#surat(?:jobs?|hiring)/i.test(text)) return 'Surat';
  if (/#ahmem?dabad(?:jobs|hiring)/i.test(text)) return 'Ahmedabad';
  if (/#gandhinagar(?:jobs|hiring)/i.test(text)) return 'Gandhinagar';
  if (/#vadodara(?:jobs|hiring)/i.test(text)) return 'Vadodara';
  if (/#gujaratjobs/i.test(text)) return 'Gujarat';
  if (/#remotejobs/i.test(text)) return 'Remote';
  return 'LinkedIn Post';
}

function extractPostImage(chunk) {
  for (const m of chunk.matchAll(/<img[^>]+src="(https:\/\/media\.licdn\.com\/dms\/image\/[^"]+)"/gi)) {
    const src = m[1].replace(/&amp;/g, '&');
    if (/profile-displayphoto|company-logo|shrink_100|shrink_200|ghost/i.test(src)) continue;
    return src;
  }
  return null;
}

function extractPostUrls(chunk) {
  const urls = new Set();
  const patterns = [
    /https?:\/\/(?:www\.)?linkedin\.com\/feed\/update\/urn:li:(?:activity|ugcPost|share):\d+[^\s"'<>)]*/gi,
    /https?:\/\/(?:www\.)?linkedin\.com\/posts\/[a-zA-Z0-9_%-]+-activity-\d+[^\s"'<>)]*/gi,
    /urn:li:(?:activity|share):(\d{15,22})/gi,
  ];

  for (const m of chunk.matchAll(patterns[0])) urls.add(m[0].split('?')[0]);
  for (const m of chunk.matchAll(patterns[1])) urls.add(m[0].split('?')[0]);
  for (const m of chunk.matchAll(patterns[2])) {
    urls.add(`https://www.linkedin.com/feed/update/urn:li:activity:${m[1]}/`);
  }
  return [...urls];
}

export function parseLinkedInPostsInput(rawInput = '') {
  const normalizedInput = (rawInput || '').normalize('NFKD');
  if (!normalizedInput.trim()) return [];
  const isHtml = /<(?:div|section|article|a|span|p)\b/i.test(normalizedInput);

  const urnMatches = [
    ...normalizedInput.matchAll(
      /(?:urn:li:activity:|linkedin\.com\/posts\/[a-zA-Z0-9_%-]+-activity-)(\d{15,22})/gi
    ),
  ];

  const results = [];
  const seenUrls = new Set();

  if (urnMatches.length > 0) {
    for (let i = 0; i < urnMatches.length; i++) {
      const start = Math.max(0, urnMatches[i].index - 200);
      const end =
        i + 1 < urnMatches.length
          ? urnMatches[i + 1].index
          : Math.min(normalizedInput.length, urnMatches[i].index + 3200);
      const slice = normalizedInput.slice(start, end);
      const activityId = urnMatches[i][1];
      const extractedUrls = extractPostUrls(slice);
      const postUrl =
        extractedUrls[0] ||
        `https://www.linkedin.com/feed/update/urn:li:activity:${activityId}/`;

      if (seenUrls.has(postUrl)) continue;
      const cleanText = isHtml ? stripHtml(slice) : slice.trim();
      if (!TARGET_RX.test(cleanText)) continue;

      const stacks = detectStacks(cleanText);
      const hashtags = detectHashtags(cleanText);
      seenUrls.add(postUrl);
      const emails = [
        ...new Set(cleanText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []),
      ];

      results.push({
        id: `post-${activityId}`,
        postUrl,
        imageUrl: isHtml ? extractPostImage(slice) : null,
        snippet: cleanText.slice(0, 420),
        stacks,
        hashtags,
        isHiring: HIRING_RX.test(cleanText),
        emails,
        locationHint: detectLocationHint(cleanText),
        addedAt: new Date().toISOString(),
      });
    }
  } else {
    const blocks = normalizedInput.split(/\n{2,}|(?=https?:\/\/(?:www\.)?linkedin\.com\/)/g);
    blocks.forEach((block, idx) => {
      const cleanText = block.trim();
      if (cleanText.length < 25) return;
      if (!TARGET_RX.test(cleanText)) return;

      const urls = extractPostUrls(cleanText);
      const postUrl = urls[0] || null;
      const key = postUrl || `text-${idx}-${cleanText.slice(0, 40)}`;
      if (seenUrls.has(key)) return;
      seenUrls.add(key);

      const stacks = detectStacks(cleanText);
      const hashtags = detectHashtags(cleanText);
      const emails = [
        ...new Set(cleanText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []),
      ];
      results.push({
        id: `post-txt-${Date.now()}-${idx}`,
        postUrl,
        snippet: cleanText.slice(0, 420),
        stacks,
        hashtags,
        isHiring: HIRING_RX.test(cleanText),
        emails,
        locationHint: detectLocationHint(cleanText),
        addedAt: new Date().toISOString(),
      });
    });
  }

  return results.sort((a, b) => {
    if (a.isHiring !== b.isHiring) return a.isHiring ? -1 : 1;
    return (b.postUrl ? 1 : 0) - (a.postUrl ? 1 : 0);
  });
}
