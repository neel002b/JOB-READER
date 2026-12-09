/**
 * Curated fallback roles used ONLY when all external job APIs are unreachable/offline.
 * Marked with sourceType: 'fallback' so the UI transparently labels them.
 */
export const FALLBACK_JOBS = [
  {
    id: 'fallback-1',
    title: 'Full Stack Developer (Laravel + React + Inertia.js)',
    company: 'FinStack Labs',
    location: 'Remote (India / APAC)',
    remote: true,
    remoteType: 'Remote',
    salary: '₹12L – ₹18L / yr',
    tags: ['Laravel', 'PHP', 'React.js', 'Inertia.js', 'MySQL', 'Stripe'],
    postedAt: new Date(Date.now() - 1 * 86400000).toISOString(),
    source: 'Curated Fallback',
    sourceType: 'fallback',
    applyUrl: 'https://larajobs.com/',
    description:
      'Build customer-facing SaaS and fintech workflows using Laravel, React.js, Inertia.js, and MySQL. Experience with Stripe API integrations, REST APIs, role-based access control, and background Queues/Jobs is strongly preferred. 2+ years of full stack experience.',
  },
  {
    id: 'fallback-2',
    title: 'Laravel & Filament Backend / Full Stack Engineer',
    company: 'CommercePulse',
    location: 'Ahmedabad / Hybrid',
    remote: false,
    remoteType: 'Hybrid',
    salary: '₹9L – ₹14L / yr',
    tags: ['Laravel', 'Filament', 'Livewire', 'MySQL', 'Stripe', 'AWS'],
    postedAt: new Date(Date.now() - 2 * 86400000).toISOString(),
    source: 'Curated Fallback',
    sourceType: 'fallback',
    applyUrl: 'https://www.naukri.com/laravel-jobs-in-ahmedabad',
    description:
      'Scale our multi-vendor e-commerce platform built on Laravel, Filament admin panels, MySQL, and Stripe checkout. Deployments run on AWS EC2 and S3. Looking for 2–4 years of hands-on PHP/Laravel experience.',
  },
  {
    id: 'fallback-3',
    title: 'AI Product Engineer (Laravel / React / OpenAI)',
    company: 'MetricFlow AI',
    location: 'Worldwide Remote',
    remote: true,
    remoteType: 'Remote',
    salary: '$35k – $55k / yr',
    tags: ['OpenAI', 'Laravel', 'React.js', 'PostgreSQL', 'REST APIs', 'LLM'],
    postedAt: new Date(Date.now() - 3 * 86400000).toISOString(),
    source: 'Curated Fallback',
    sourceType: 'fallback',
    applyUrl: 'https://wellfound.com/',
    description:
      'Integrate OpenAI APIs, conversational search, and AI recommendations into our B2B analytics platform. Stack includes Laravel REST APIs, React.js frontend, PostgreSQL, and AWS.',
  },
  {
    id: 'fallback-4',
    title: 'Full Stack PHP / Vue.js Developer',
    company: 'CloudLedger',
    location: 'Bengaluru / Remote India',
    remote: true,
    remoteType: 'Remote',
    salary: '₹10L – ₹16L / yr',
    tags: ['PHP', 'Laravel', 'Vue.js', 'MySQL', 'Docker', 'Redis'],
    postedAt: new Date(Date.now() - 4 * 86400000).toISOString(),
    source: 'Curated Fallback',
    sourceType: 'fallback',
    applyUrl: 'https://www.instahyre.com/',
    description:
      'Own billing, subscription, and reporting modules in Laravel and Vue.js. Familiarity with Stripe webhooks, Redis queues, Docker, and automated testing (Pest/PHPUnit) is a plus.',
  },
];
