/**
 * Deterministic resume parser and weighted job-matching engine.
 * Extracts normalized skills, seniority, and domain experience from resume text
 * and scores job listings with transparent breakdowns and tailored pitch angles.
 */

const SKILL_CATALOG = [
  // Core Backend & PHP Ecosystem
  { canonical: 'Laravel', category: 'Backend', weight: 1.5, patterns: ['\\blaravel\\b'] },
  { canonical: 'PHP', category: 'Language', weight: 1.35, patterns: ['\\bphp\\b', '\\bphp8\\b', '\\bphp 8\\b'] },
  { canonical: 'Filament', category: 'Tools', weight: 1.25, patterns: ['\\bfilament\\b', 'filamentphp'] },
  { canonical: 'Livewire', category: 'Frontend', weight: 1.15, patterns: ['\\blivewire\\b'] },
  { canonical: 'Inertia.js', category: 'Frontend', weight: 1.35, patterns: ['\\binertia\\.?js\\b', '\\binertia\\b'] },
  { canonical: 'Eloquent ORM', category: 'Backend', weight: 1.0, patterns: ['\\beloquent\\b'] },
  { canonical: 'Queues & Jobs', category: 'Backend', weight: 1.0, patterns: ['\\bqueues?\\b', '\\bhorizon\\b', '\\bbackground jobs?\\b'] },

  // Frontend & JS Ecosystem
  { canonical: 'React.js', category: 'Frontend', weight: 1.4, patterns: ['\\breact\\.?js\\b', '\\breactjs\\b', '\\breact\\b'] },
  { canonical: 'Vue.js', category: 'Frontend', weight: 1.25, patterns: ['\\bvue\\.?js\\b', '\\bvuejs\\b', '\\bvue\\b'] },
  { canonical: 'JavaScript', category: 'Language', weight: 1.2, patterns: ['\\bjavascript\\b', '\\bes6\\b', '\\bjs\\b'] },
  { canonical: 'TypeScript', category: 'Language', weight: 1.15, patterns: ['\\btypescript\\b', '\\bts\\b'] },
  { canonical: 'Next.js', category: 'Frontend', weight: 1.1, patterns: ['\\bnext\\.?js\\b', '\\bnextjs\\b'] },
  { canonical: 'Node.js', category: 'Backend', weight: 1.2, patterns: ['\\bnode\\.?js\\b', '\\bnodejs\\b'] },
  { canonical: 'Express.js', category: 'Backend', weight: 1.15, patterns: ['\\bexpress\\.?js\\b', '\\bexpressjs\\b', '\\bexpress\\b'] },
  { canonical: 'Tailwind CSS', category: 'Frontend', weight: 0.9, patterns: ['\\btailwind\\b'] },
  { canonical: 'Bootstrap', category: 'Frontend', weight: 0.8, patterns: ['\\bbootstrap\\b'] },

  // APIs & Databases
  { canonical: 'REST APIs', category: 'Backend', weight: 1.2, patterns: ['\\brest\\s*apis?\\b', '\\brestful\\b', '\\bapi development\\b'] },
  { canonical: 'GraphQL', category: 'Backend', weight: 1.0, patterns: ['\\bgraphql\\b'] },
  { canonical: 'MySQL', category: 'Database', weight: 1.2, patterns: ['\\bmysql\\b'] },
  { canonical: 'PostgreSQL', category: 'Database', weight: 1.15, patterns: ['\\bpostgres(?:ql)?\\b'] },
  { canonical: 'Redis', category: 'Database', weight: 1.0, patterns: ['\\bredis\\b'] },
  { canonical: 'MongoDB', category: 'Database', weight: 0.95, patterns: ['\\bmongodb\\b', '\\bmongo\\b'] },

  // AI & LLM
  { canonical: 'OpenAI API', category: 'AI & LLM', weight: 1.3, patterns: ['\\bopenai\\b', '\\bgpt-?4\\b', '\\bchatgpt\\b'] },
  { canonical: 'AI / LLM Integration', category: 'AI & LLM', weight: 1.25, patterns: ['\\bllm\\b', '\\bconversational ai\\b', '\\bai[- ]powered\\b', '\\bprompt engineering\\b', '\\bnatural[- ]language search\\b', '\\brag\\b'] },

  // Payments & Cloud & DevOps
  { canonical: 'Stripe API', category: 'Payments', weight: 1.3, patterns: ['\\bstripe\\b', 'payment integration', 'payment gateway'] },
  { canonical: 'AWS (EC2 / S3)', category: 'Cloud', weight: 1.15, patterns: ['\\baws\\b', '\\bec2\\b', '\\bs3\\b'] },
  { canonical: 'Docker', category: 'Cloud', weight: 1.0, patterns: ['\\bdocker\\b', '\\bcontainers?\\b'] },
  { canonical: 'Git / GitHub', category: 'Tools', weight: 0.75, patterns: ['\\bgit\\b', '\\bgithub\\b'] },
  { canonical: 'RBAC & Auth', category: 'Backend', weight: 1.0, patterns: ['\\brbac\\b', 'role-based access', '\\boauth\\b', '\\bjwt\\b', '\\bsanctum\\b'] },
  { canonical: 'E-Commerce / SaaS', category: 'Domain', weight: 1.0, patterns: ['\\be-?commerce\\b', '\\bmulti-vendor\\b', '\\bsaas\\b', '\\bfintech\\b', '\\bfundraising\\b'] },

  // Non-resume common tech (for detecting skill gaps cleanly)
  { canonical: 'Python', category: 'Language', weight: 1.1, patterns: ['\\bpython\\b', '\\bdjango\\b', '\\bfastapi\\b'] },
  { canonical: 'Symfony', category: 'Backend', weight: 1.1, patterns: ['\\bsymfony\\b'] },
  { canonical: 'WordPress', category: 'Backend', weight: 1.0, patterns: ['\\bwordpress\\b', '\\bwoocommerce\\b'] },
  { canonical: 'Angular', category: 'Frontend', weight: 1.0, patterns: ['\\bangular\\b'] },
  { canonical: 'Kubernetes', category: 'Cloud', weight: 1.0, patterns: ['\\bkubernetes\\b', '\\bk8s\\b'] },
  { canonical: 'Automated Testing', category: 'Tools', weight: 0.95, patterns: ['\\bpest\\b', '\\bphpunit\\b', '\\bjest\\b', '\\bcypress\\b', '\\bplaywright\\b'] },
];

const COMPILED_SKILLS = SKILL_CATALOG.map((item) => ({
  ...item,
  regexes: item.patterns.map((p) => new RegExp(p, 'i')),
}));

export function extractSkills(text = '') {
  if (!text) return [];
  const normalized = text.normalize('NFKD');
  const found = [];
  for (const skill of COMPILED_SKILLS) {
    if (skill.regexes.some((rx) => rx.test(normalized))) {
      found.push({
        name: skill.canonical,
        category: skill.category,
        weight: skill.weight,
      });
    }
  }
  return found;
}

export function parseResumeText(text = '') {
  const skills = extractSkills(text);
  const expMatch = text.match(/(\d+(?:\.\d+)?)\+?\s*(?:years?|yrs?)\s+(?:of\s+)?experience/i);
  const experienceYears = expMatch ? parseFloat(expMatch[1]) : 2.5;

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const name = lines[0] && lines[0].length < 50 ? lines[0] : 'Candidate';
  const headline = lines[1] && lines[1].length < 80 ? lines[1] : 'Full Stack Developer';

  const hasFintech = /stripe|payment|escrow|fintech|fundraising|donor/i.test(text);
  const hasEcommerce = /e-?commerce|bookstore|vendor|checkout|catalog|order/i.test(text);
  const hasAi = /openai|llm|conversational ai|natural-language|recommendation/i.test(text);
  const hasAdmin = /filament|admin panel|rbac|role-based|dashboard/i.test(text);

  return {
    name,
    headline,
    experienceYears,
    skills,
    skillNames: skills.map((s) => s.name),
    domains: {
      fintech: hasFintech,
      ecommerce: hasEcommerce,
      ai: hasAi,
      admin: hasAdmin,
    },
    rawText: text,
  };
}

function estimateJobSeniority(job) {
  const combined = `${job.title} ${job.description || ''}`;
  if (/\b(intern|internship|trainee|fresher)\b/i.test(job.title)) {
    return { label: 'Intern / Entry', minYears: 0, maxYears: 1 };
  }
  if (/\b(principal|staff|architect|director|vp|head of)\b/i.test(job.title)) {
    return { label: 'Staff / Principal', minYears: 7, maxYears: 15 };
  }
  if (/\b(senior|sr\.?|lead|team lead)\b/i.test(job.title)) {
    return { label: 'Senior', minYears: 4.5, maxYears: 10 };
  }
  const yrMatch = combined.match(/(\d+)\s*\+?\s*(?:to\s*\d+\s*)?(?:years?|yrs?)/i);
  if (yrMatch) {
    const yrs = parseInt(yrMatch[1], 10);
    if (yrs >= 6) return { label: `Senior (${yrs}+ yrs)`, minYears: yrs, maxYears: 12 };
    if (yrs >= 2) return { label: `Mid-Level (${yrs}+ yrs)`, minYears: yrs, maxYears: yrs + 3 };
    return { label: `Junior (${yrs}+ yrs)`, minYears: yrs, maxYears: 3 };
  }
  if (/\b(junior|jr\.?|associate)\b/i.test(job.title)) {
    return { label: 'Junior', minYears: 0.5, maxYears: 2.5 };
  }
  return { label: 'Mid / Full Stack', minYears: 1.5, maxYears: 5 };
}

function scoreLocationFit(job) {
  const loc = `${job.location || ''} ${job.remoteType || ''}`.toLowerCase();
  if (/ahmedabad|gujarat|india|apac|worldwide|anywhere|global/i.test(loc)) {
    return { score: 95, note: 'Matches India / Worldwide Remote' };
  }
  if (job.remote) {
    if (/us[- ]only|usa only|united states only|eu only|uk only|germany only|canada only/i.test(loc)) {
      return { score: 45, note: 'Remote with regional restriction' };
    }
    return { score: 85, note: 'Remote role (check timezone overlap)' };
  }
  if (/visa|relocat/i.test(`${job.description || ''} ${loc}`)) {
    return { score: 70, note: 'Onsite/Hybrid with relocation support' };
  }
  return { score: 50, note: `Location: ${job.location || 'Unspecified'}` };
}

function buildPitchAngles(job, matchedNames, profile) {
  const angles = [];
  const lowerAll = `${job.title} ${job.description || ''} ${(job.tags || []).join(' ')}`.toLowerCase();

  if (matchedNames.includes('Laravel') || matchedNames.includes('PHP')) {
    angles.push(
      'Highlight 2.5 years of production Laravel & PHP experience (REST APIs, Eloquent ORM, Queues/Jobs/Events, and RBAC) at ArsenalTech.'
    );
  }
  if (matchedNames.includes('React.js') || matchedNames.includes('Inertia.js') || matchedNames.includes('Vue.js')) {
    angles.push(
      'Emphasize seamless Laravel + React.js + Inertia.js SPA architecture built across CataCap and Novela.'
    );
  }
  if (matchedNames.includes('Stripe API') || /payment|fintech|billing|checkout|subscription/i.test(lowerAll)) {
    angles.push(
      'Lead with CataCap & Novela Stripe API integrations—handling multi-method checkout, escrow/fee calculation, and transaction validation.'
    );
  }
  if (matchedNames.includes('OpenAI API') || matchedNames.includes('AI / LLM Integration') || /\bai\b|llm|chatbot|search/i.test(lowerAll)) {
    angles.push(
      'Showcase production OpenAI API experience: investment recommendation engine, conversational chatbot, and natural-language search.'
    );
  }
  if (matchedNames.includes('Filament') || /admin|cms|dashboard|multi-vendor/i.test(lowerAll)) {
    angles.push(
      'Mention custom React & Filament admin panels with multi-vendor workflows, approvals, and RBAC built for Novela & CataCap.'
    );
  }
  if (angles.length === 0) {
    angles.push(
      `Position ${profile.experienceYears} years of full-stack delivery (Laravel, React, MySQL/PostgreSQL, AWS EC2/S3) as fast ramp-up for this team.`
    );
  }
  return angles.slice(0, 3);
}

export function scoreJobAgainstProfile(job, profile) {
  const resumeSkillSet = new Set(profile.skillNames);
  const titleAndTags = `${job.title} ${(job.tags || []).join(' ')}`;
  const fullJobText = `${titleAndTags} ${job.description || ''}`;

  const jobSkills = extractSkills(fullJobText);
  const titleSkills = new Set(extractSkills(titleAndTags).map((s) => s.name));

  const matchedSkills = [];
  const missingSkills = [];

  let weightedMatched = 0;
  let weightedTotal = 0;

  for (const js of jobSkills) {
    const titleBoost = titleSkills.has(js.name) ? 1.5 : 1.0;
    const effectiveWeight = js.weight * titleBoost;
    weightedTotal += effectiveWeight;

    if (resumeSkillSet.has(js.name)) {
      weightedMatched += effectiveWeight;
      matchedSkills.push({
        name: js.name,
        category: js.category,
        inTitle: titleSkills.has(js.name),
      });
    } else {
      missingSkills.push({
        name: js.name,
        category: js.category,
        inTitle: titleSkills.has(js.name),
      });
    }
  }

  // Separate core technical skills from broad domain tags so non-coding jobs don't get 100% stack ratio
  const coreMatched = matchedSkills.filter((s) => s.category !== 'Domain' && s.name !== 'Git / GitHub');

  // Stack score: blend weighted ratio + absolute matched count so rich matches rank higher
  let stackScore = 18;
  if (weightedTotal > 0) {
    // Dampen ratio when only 1-2 technical skills are present in the whole JD
    const confidence = Math.min(1, coreMatched.length / 3);
    const ratio = weightedMatched / weightedTotal;
    const depthBonus = Math.min(30, coreMatched.length * 6);
    stackScore = Math.round(Math.min(100, ratio * 62 * (0.45 + 0.55 * confidence) + depthBonus));
  } else if (/\bfull[- ]?stack|software engineer|web developer|backend|frontend\b/i.test(job.title)) {
    stackScore = 48;
  }

  // Boost when exact primary resume skills appear directly in job title
  const coreMatchesInTitle = ['Laravel', 'PHP', 'React.js', 'Inertia.js', 'Filament', 'Vue.js'].filter((s) =>
    titleSkills.has(s)
  );
  if (coreMatchesInTitle.length > 0 && coreMatched.length > 0) {
    stackScore = Math.min(100, stackScore + coreMatchesInTitle.length * 11);
  }

  // Role-family alignment check against resume headline (Web / Full Stack / Backend / Laravel / React)
  const isWebOrSoftwareTitle = /\b(full[- ]?stack|laravel|php|react|vue|web|backend|software\s+engineer|software\s+developer)\b/i.test(
    job.title
  );
  const isMismatchedRoleTitle =
    /\b(mobile|ios|android|flutter|react native|presales|account executive|sales|embedded|firmware|game|unity|blockchain|rust|c\+\+|ruby|salesforce|sap)\b/i.test(
      job.title
    ) && !/\b(laravel|php|react\.?js|inertia|vue)\b/i.test(job.title);

  if (isWebOrSoftwareTitle && coreMatched.length >= 2) {
    stackScore = Math.min(100, stackScore + 8);
  }

  // Domain & Architecture score
  let domainScore = 45;
  const domainHits = [];
  if (profile.domains.fintech && /stripe|payment|fintech|billing|checkout|fundrais|donor/i.test(fullJobText)) {
    domainScore += 18;
    domainHits.push('Payments / Fintech');
  }
  if (profile.domains.ai && /openai|llm|\bai\b|chatbot|search|recommend/i.test(fullJobText)) {
    domainScore += 18;
    domainHits.push('AI / OpenAI');
  }
  if (profile.domains.ecommerce && /e-?commerce|store|catalog|vendor|order|saas/i.test(fullJobText)) {
    domainScore += 14;
    domainHits.push('E-Commerce / SaaS');
  }
  if (profile.domains.admin && /admin|dashboard|rbac|workflow|api|aws|mysql|postgres/i.test(fullJobText)) {
    domainScore += 12;
    domainHits.push('APIs & Admin Workflows');
  }
  domainScore = Math.min(100, domainScore);

  // Seniority fit
  const seniority = estimateJobSeniority(job);
  const exp = profile.experienceYears || 2.5;
  let seniorityScore = 85;
  if (exp >= seniority.minYears && exp <= seniority.maxYears) {
    seniorityScore = 96;
  } else if (exp < seniority.minYears) {
    const gap = seniority.minYears - exp;
    seniorityScore = Math.max(35, Math.round(90 - gap * 14));
  } else {
    seniorityScore = 78;
  }

  // Location fit
  const locFit = scoreLocationFit(job);

  // Overall weighted score
  let overall = Math.round(
    stackScore * 0.56 + domainScore * 0.18 + seniorityScore * 0.14 + locFit.score * 0.12
  );

  // Guardrails: cap score if core tech overlap is weak or role family differs
  if (coreMatched.length === 0) {
    overall = Math.min(overall, 32);
  } else if (coreMatched.length === 1 && !coreMatchesInTitle.length) {
    overall = Math.min(overall, 52);
  } else if (coreMatched.length === 2 && !coreMatchesInTitle.length) {
    overall = Math.min(overall, 66);
  }

  if (isMismatchedRoleTitle) {
    overall = Math.min(overall, 62);
  }

  overall = Math.max(12, Math.min(99, overall));

  let tier = 'Adjacent';
  if (overall >= 80) tier = 'Strong Match';
  else if (overall >= 64) tier = 'Good Fit';
  else if (overall < 45) tier = 'Stretch';

  const matchedNames = matchedSkills.map((m) => m.name);
  const reasons = [];
  if (coreMatchesInTitle.length > 0) {
    reasons.push(`Title targets your core stack: ${coreMatchesInTitle.join(', ')}`);
  } else if (matchedNames.length > 0) {
    reasons.push(`Matches ${matchedNames.length} resume skills (${matchedNames.slice(0, 4).join(', ')})`);
  }
  if (domainHits.length > 0) {
    reasons.push(`Domain overlap: ${domainHits.join(' · ')}`);
  }
  reasons.push(`${seniority.label} · ${locFit.note}`);

  return {
    ...job,
    match: {
      score: overall,
      tier,
      seniorityLabel: seniority.label,
      locationNote: locFit.note,
      breakdown: {
        stack: stackScore,
        domain: domainScore,
        seniority: seniorityScore,
        location: locFit.score,
      },
      matchedSkills,
      missingSkills,
      reasons,
      pitchAngles: buildPitchAngles(job, matchedNames, profile),
    },
  };
}

export function generateApplicationNote(job, profile) {
  const matched = (job.match?.matchedSkills || []).map((s) => s.name).slice(0, 5);
  const stackLine =
    matched.length > 0
      ? matched.join(', ')
      : 'Laravel, PHP, React.js, Inertia.js, and MySQL';

  return `Hi ${job.company} team,

I'm ${profile.name}, a ${profile.headline} with ${profile.experienceYears} years of production experience building full-stack web applications, REST APIs, and AI-enabled products.

Your ${job.title} role stood out immediately because of its alignment with ${stackLine}. Recently at ArsenalTech Pvt. Ltd., I've delivered:
• CataCap (Investment Platform): Laravel + React + Inertia.js + MySQL platform with RBAC, Stripe & bank transfer escrow workflows, plus an OpenAI recommendation engine and natural-language search chatbot.
• Novela (Multi-Vendor Bookstore): Dual-language print-on-demand storefront with Inertia.js SPA navigation, dynamic pricing, Stripe checkout, and a Filament admin panel.

I'd love to share how I can contribute quickly to ${job.company}'s engineering goals. Happy to connect for a quick technical chat.

Best regards,
${profile.name}
GitHub: github.com/neel002b | LinkedIn: linkedin.com/in/neel-bhalodiya`;
}
