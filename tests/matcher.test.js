import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseResumeText,
  scoreJobAgainstProfile,
  generateApplicationNote,
} from '../server/matcher.js';
import { classifyTargetStacks, GUJARAT_CITIES } from '../server/linkedinFetcher.js';
import { parseLinkedInPostsInput, LINKEDIN_POST_SEARCH_LINKS } from '../server/postsParser.js';
import { getNextScheduledRun, mergeCrawledJobs, computeIsNew } from '../server/scheduler.js';
import {
  enqueuePostsIntoList,
  convertSummaryToPostCard,
  processNextQueueItem,
  importSummarizedCards,
} from '../server/postQueue.js';
import { DEFAULT_RESUME_TEXT } from '../src/data/defaultResume.js';

test('parseResumeText extracts Neel Bhalodiya skills and experience', () => {
  const profile = parseResumeText(DEFAULT_RESUME_TEXT);
  assert.equal(profile.name, 'Neel Bhalodiya');
  assert.equal(profile.experienceYears, 2.5);

  for (const expected of [
    'Laravel',
    'PHP',
    'React.js',
    'Inertia.js',
    'Vue.js',
    'MySQL',
    'PostgreSQL',
    'Stripe API',
    'OpenAI API',
    'Filament',
    'AWS (EC2 / S3)',
  ]) {
    assert.ok(profile.skillNames.includes(expected), `Expected skill: ${expected}`);
  }
  assert.equal(profile.domains.fintech, true);
  assert.equal(profile.domains.ai, true);
  assert.equal(profile.domains.ecommerce, true);
});

test('scoreJobAgainstProfile ranks Laravel + React + AI role above unrelated role', () => {
  const profile = parseResumeText(DEFAULT_RESUME_TEXT);

  const idealJob = {
    id: 'job-1',
    title: 'Full Stack Developer (Laravel, React.js, Inertia.js)',
    company: 'PayFlow',
    location: 'Worldwide Remote',
    remote: true,
    tags: ['laravel', 'react', 'stripe', 'openai'],
    description:
      'Looking for 2+ years experience with Laravel, PHP, React.js, Inertia.js, MySQL, Stripe payment integration, OpenAI API, and Docker.',
  };

  const unrelatedJob = {
    id: 'job-2',
    title: 'Staff iOS Mobile Architect',
    company: 'MobileCorp',
    location: 'United States Only',
    remote: true,
    tags: ['swift', 'ios', 'xcode'],
    description: 'Requires 8+ years building native SwiftUI iOS apps.',
  };

  const scoredIdeal = scoreJobAgainstProfile(idealJob, profile);
  const scoredUnrelated = scoreJobAgainstProfile(unrelatedJob, profile);

  assert.ok(scoredIdeal.match.score >= 80, `Expected >= 80, got ${scoredIdeal.match.score}`);
  assert.equal(scoredIdeal.match.tier, 'Strong Match');
  assert.ok(
    scoredIdeal.match.missingSkills.some((s) => s.name === 'Docker'),
    'Expected Docker flagged as missing skill'
  );
  assert.ok(
    scoredUnrelated.match.score < 45,
    `Expected unrelated < 45, got ${scoredUnrelated.match.score}`
  );
});

test('Laravel/PHP full stack role outranks generic sales/mobile roles with broad AI/SaaS tags', () => {
  const profile = parseResumeText(DEFAULT_RESUME_TEXT);

  const laravelRole = scoreJobAgainstProfile(
    {
      id: 'laravel-1',
      title: 'Senior Laravel & PHP Full Stack Developer',
      company: 'GiveDirectly',
      location: 'Worldwide Remote',
      remote: true,
      tags: ['laravel', 'php', 'react', 'mysql'],
      description:
        'Build fundraising & donor workflows using Laravel, PHP, React.js, MySQL, REST APIs, Stripe, Docker, and Redis.',
    },
    profile
  );

  const mobileRole = scoreJobAgainstProfile(
    {
      id: 'mobile-1',
      title: 'Mobile Developer - AI Finance Agent',
      company: 'BJAK',
      location: 'Remote',
      remote: true,
      tags: ['mobile', 'ai', 'fintech'],
      description: 'Build iOS and Android mobile apps with AI finance features and REST APIs.',
    },
    profile
  );

  assert.ok(
    laravelRole.match.score > mobileRole.match.score,
    `Expected Laravel role (${laravelRole.match.score}) > Mobile role (${mobileRole.match.score})`
  );
  assert.ok(laravelRole.match.score >= 80, `Expected Laravel role >= 80, got ${laravelRole.match.score}`);
});

test('generateApplicationNote references CataCap and Novela for matched job', () => {
  const profile = parseResumeText(DEFAULT_RESUME_TEXT);
  const scored = scoreJobAgainstProfile(
    {
      id: 'job-3',
      title: 'Laravel + React Engineer',
      company: 'AcmeTech',
      location: 'Remote',
      remote: true,
      tags: ['laravel', 'react'],
      description: 'Laravel, React.js, Stripe API, MySQL.',
    },
    profile
  );

  const note = generateApplicationNote(scored, profile);
  assert.match(note, /AcmeTech/);
  assert.match(note, /CataCap/);
  assert.match(note, /Novela/);
});

test('classifyTargetStacks identifies PHP, PHP Laravel, PHP AI, Laravel AI, Laravel React', () => {
  const result = classifyTargetStacks({
    title: 'Laravel & React Full Stack Developer (AI)',
    description: 'Build PHP / Laravel APIs, React.js SPA, and OpenAI LLM chatbots.',
    matchedQueries: ['PHP Laravel'],
  });
  assert.equal(result.isRelevantTarget, true);
  assert.deepEqual(result.stacks, ['PHP', 'PHP Laravel', 'PHP AI', 'Laravel AI', 'Laravel React']);

  const nonPhp = classifyTargetStacks({
    title: 'SAP Business Analyst (MM/PP)',
    description: 'Manage SAP workflows in Ahmedabad.',
    matchedQueries: ['PHP'],
  });
  assert.equal(nonPhp.isRelevantTarget, false);

  const pythonIntern = classifyTargetStacks({
    title: 'Python Developer Internship in Ahmedabad',
    description: 'Contribute to Python and Django projects. About Company: corporate training in PHP/MySQL and Java.',
    matchedQueries: ['PHP'],
  });
  assert.equal(pythonIntern.isRelevantTarget, false);
});

test('parseLinkedInPostsInput extracts direct post link and email for PHP Laravel hiring posts', () => {
  const sampleHtml = `
    <div data-urn="urn:li:activity:7265432109876543210">
      <a href="https://www.linkedin.com/feed/update/urn:li:activity:7265432109876543210/">View post</a>
      <p>We are hiring a PHP Laravel Developer with React and OpenAI experience in Ahmedabad! Send resume to hr@exampledev.in #phpdeveloper</p>
    </div>
  `;
  const posts = parseLinkedInPostsInput(sampleHtml);
  assert.equal(posts.length, 1);
  assert.equal(
    posts[0].postUrl,
    'https://www.linkedin.com/feed/update/urn:li:activity:7265432109876543210/'
  );
  assert.equal(posts[0].isHiring, true);
  assert.ok(posts[0].stacks.includes('PHP Laravel'));
  assert.ok(posts[0].stacks.includes('Laravel React'));
  assert.deepEqual(posts[0].emails, ['hr@exampledev.in']);
});

test('getNextScheduledRun selects upcoming 10:00 AM, 7:00 PM, or 9:00 PM slot', () => {
  const morning = new Date(2026, 10, 25, 9, 15, 0);
  assert.equal(getNextScheduledRun(morning).label, '10:00 AM');

  const afternoon = new Date(2026, 10, 25, 14, 0, 0);
  assert.equal(getNextScheduledRun(afternoon).label, '7:00 PM');

  const evening = new Date(2026, 10, 25, 20, 0, 0);
  assert.equal(getNextScheduledRun(evening).label, '9:00 PM');

  const lateNight = new Date(2026, 10, 25, 22, 0, 0);
  const nextMorning = getNextScheduledRun(lateNight);
  assert.equal(nextMorning.label, '10:00 AM');
  assert.equal(nextMorning.date.getDate(), 26);
});

test('mergeCrawledJobs flags brand-new jobs and preserves firstSeenAt on existing jobs', () => {
  const t1 = '2026-11-25T04:30:00.000Z';
  const t2 = '2026-11-25T13:30:00.000Z';
  const first = mergeCrawledJobs(
    {},
    [{ id: 'li-1', title: 'Laravel Dev', company: 'Alpha' }],
    'Scheduled 10:00 AM',
    t1
  );
  assert.equal(first.newlyDiscovered.length, 1);
  assert.equal(computeIsNew(first.nextMap['li-1'], Date.parse(t2)), true);

  const second = mergeCrawledJobs(
    first.nextMap,
    [
      { id: 'li-1', title: 'Laravel Dev', company: 'Alpha' },
      { id: 'li-2', title: 'PHP AI Engineer', company: 'Beta' },
    ],
    'Scheduled 7:00 PM',
    t2
  );
  assert.equal(second.newlyDiscovered.length, 1);
  assert.equal(second.newlyDiscovered[0].id, 'li-2');
  assert.equal(second.nextMap['li-1'].firstSeenAt, t1);
});

test('parseLinkedInPostsInput handles Gujarat & typo hashtags (#phpdevloper, #laraveldevloper, #suratjobs, #ahmemdabadjobs, #gandhinagarjobs, #vadodarajobs)', () => {
  const sampleHtml = `
    <div data-urn="urn:li:activity:7265432109876543299">
      <a href="https://www.linkedin.com/feed/update/urn:li:activity:7265432109876543299/">Post</a>
      <p>Urgent hiring! Looking for #laraveldevloper / #phplaraveldevlopwer in #gandhinagarjobs and #suratjobs. Apply now!</p>
    </div>
  `;
  const posts = parseLinkedInPostsInput(sampleHtml);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].isHiring, true);
  assert.ok(['Gandhinagar', 'Surat'].includes(posts[0].locationHint));
  assert.ok(posts[0].hashtags.includes('#laraveldevloper'));
  assert.ok(posts[0].hashtags.includes('#phplaraveldevlopwer'));
  assert.ok(posts[0].hashtags.includes('#gandhinagarjobs'));
  assert.ok(posts[0].hashtags.includes('#suratjobs'));
});

test('postQueue deduplicates items and converts Gemini summary into a job card', async () => {
  const { nextQueue, addedCount } = enqueuePostsIntoList([], [], [
    { postUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:111/', text: 'Hiring Laravel React' },
    { postUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:111/', text: 'Duplicate' },
    { postUrl: '', text: 'PHP AI opening in Surat, apply hr@suratdev.in' },
  ]);
  assert.equal(addedCount, 2);
  assert.equal(nextQueue[0].status, 'pending');

  const card = convertSummaryToPostCard(nextQueue[0], {
    isHiring: true,
    title: 'Laravel + React Full Stack Developer',
    company: 'TechSurat',
    location: 'Surat, Gujarat',
    experience: '2+ years',
    salary: null,
    skills: ['PHP', 'Laravel', 'React.js', 'MySQL'],
    emails: ['jobs@techsurat.in'],
    phones: [],
    summary: 'TechSurat is hiring a Laravel + React developer in Surat.',
    extractedText: '2+ yrs PHP, Laravel, React.js',
  });
  assert.equal(card.city, 'Surat');
  assert.ok(card.targetStacks.includes('PHP Laravel'));
  assert.ok(card.targetStacks.includes('Laravel React'));

  // Verify sequential text fallback runs cleanly when GEMINI_API_KEY is unset in test env
  let queueState = [nextQueue[1]];
  let postsState = [];
  const res = await processNextQueueItem({
    readQueue: async () => queueState,
    writeQueue: async (q) => { queueState = q; },
    readPosts: async () => postsState,
    writePosts: async (p) => { postsState = p; },
  });
  assert.equal(res.processed, true);
  assert.equal(postsState.length, 1);
  assert.equal(queueState[0].status, 'done');

  const imp = await importSummarizedCards({
    cards: [card, card],
    readPosts: async () => postsState,
    writePosts: async (p) => { postsState = p; },
  });
  assert.equal(imp.addedCount, 1);
  assert.equal(imp.totalPosts, 2);
});

test('parseLinkedInPostsInput handles Unicode bold LinkedIn text (IIH Global example)', () => {
  const unicodePost = `🚀 𝐖𝐄’𝐑𝐄 𝐇𝐈𝐑𝐈𝐍𝐆: 𝐏𝐇𝐏 / 𝐋𝐀𝐑𝐀𝐕𝐄𝐋 𝐃𝐄𝐕𝐄𝐋𝐎𝐏𝐄𝐑
IIH Global · 📌 𝐄𝐱𝐩𝐞𝐫𝐢𝐞𝐧𝐜𝐞: 3–4 Years · 📍 𝐋𝐨𝐜𝐚𝐭𝐢𝐨𝐧: Ahmedabad, Gujarat
Send resume to hr@iihglobal.com #Hiring #PHPDeveloper #LaravelDeveloper #AhmedabadJobs #HiringNow`;
  const parsed = parseLinkedInPostsInput(unicodePost);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].isHiring, true);
  assert.equal(parsed[0].locationHint, 'Ahmedabad');
  assert.deepEqual(parsed[0].emails, ['hr@iihglobal.com']);
  assert.ok(parsed[0].stacks.includes('PHP Laravel'));
  assert.ok(parsed[0].hashtags.includes('#hiringnow'));
});

test('parseLinkedInPostsInput supports updated Gujarat/TechHiring hashtags and enforces Hiring keyword', () => {
  const hiringPost = `Hiring PHP / Laravel Full Stack Developer!
Apply now: #SuratJob #SuratJobs #GujaratJobs #PHPJobs #LaravelDeveloper #FullStackDeveloper #TechHiring #WebDeveloper #Hiring #ITJobs #RemoteJobs #ContractHiring`;
  const nonHiringTutorial = `How to build authentication in Laravel 11 - step by step guide! #LaravelDeveloper #PHPJobs #WebDeveloper`;

  const parsedHiring = parseLinkedInPostsInput(hiringPost);
  assert.equal(parsedHiring.length, 1);
  assert.equal(parsedHiring[0].isHiring, true);
  assert.equal(parsedHiring[0].locationHint, 'Surat');
  for (const tag of [
    '#suratjob',
    '#suratjobs',
    '#gujaratjobs',
    '#phpjobs',
    '#laraveldeveloper',
    '#fullstackdeveloper',
    '#techhiring',
    '#webdeveloper',
    '#hiring',
    '#itjobs',
    '#remotejobs',
    '#contracthiring',
  ]) {
    assert.ok(parsedHiring[0].hashtags.includes(tag), `Expected tag ${tag}`);
  }

  const parsedTutorial = parseLinkedInPostsInput(nonHiringTutorial);
  assert.equal(parsedTutorial.length, 1);
  assert.equal(parsedTutorial[0].isHiring, false);
});

test('newest-first sort parameters and multi-key post deduplication prevent repeats', async () => {
  for (const c of GUJARAT_CITIES) {
    assert.ok(c.userSearchUrl.includes('sortBy=DD'), `Expected sortBy=DD on ${c.id}`);
  }
  for (const link of LINKEDIN_POST_SEARCH_LINKS) {
    assert.ok(link.url.includes('date_posted'), `Expected date_posted sort on ${link.id}`);
  }

  let stored = [
    {
      id: 'post-101',
      dedupKey: 'https://www.linkedin.com/feed/update/urn:li:activity:101/',
      postUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:101/',
      fingerprint: 'fp-hr1|hr@a.com|hiringphp',
      title: 'Hiring PHP Dev',
    },
  ];
  const res = await importSummarizedCards({
    cards: [
      {
        id: 'post-dom-999',
        dedupKey: 'text-dom-999',
        postUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:101/?utm_source=share',
        fingerprint: 'fp-hr1|hr@a.com|hiringphp',
        title: 'Hiring PHP Dev',
      },
      {
        id: 'post-102',
        dedupKey: 'https://www.linkedin.com/feed/update/urn:li:activity:102/',
        postUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:102/',
        fingerprint: 'fp-hr2|hr@b.com|hiringlaravel',
        title: 'Hiring Laravel Dev',
      },
    ],
    readPosts: async () => stored,
    writePosts: async (next) => {
      stored = next;
    },
  });
  assert.equal(res.addedCount, 1);
  assert.equal(res.totalPosts, 2);
});

test('Node.js + Express stack is classified and parsed as a target job stack', () => {
  const jobCheck = classifyTargetStacks({
    title: 'Backend Developer (Node.js + Express)',
    description: 'Build scalable REST APIs with Node.js, Express.js, MongoDB, and React.js in Ahmedabad.',
    matchedQueries: ['Node + Express'],
  });
  assert.equal(jobCheck.isRelevantTarget, true);
  assert.ok(jobCheck.stacks.includes('Node + Express'));

  const post = parseLinkedInPostsInput(
    'Hiring Node.js & Express.js Developer in Surat! #Hiring #NodeJS #ExpressJS #SuratJobs'
  );
  assert.equal(post.length, 1);
  assert.equal(post[0].isHiring, true);
  assert.ok(post[0].stacks.includes('Node + Express'));
  assert.ok(post[0].hashtags.includes('#nodejs'));
  assert.ok(post[0].hashtags.includes('#expressjs'));
});
