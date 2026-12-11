import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  applyQueueItemRetry,
  buildApplyEmailDraft,
  buildGmailComposeUrl,
  buildJobDedupeKeys,
  buildLinkedInDmTemplate,
  buildMailtoUrl,
  buildSearchTasksFromProfile,
  canRunScheduledAutoScan,
  cardMatchesExpRange,
  computePostedAtFromAge,
  evaluatePostMatch,
  extractContactInfo,
  matchesCardStatusFilter,
  parseExperienceRange,
  resetStuckProcessingItems,
} from '../chrome-extension/shared.js';

const EXT_DIR = path.resolve('chrome-extension');
const fixtures = JSON.parse(
  fs.readFileSync(path.resolve('tests/fixtures/posts-samples.json'), 'utf8')
);

test('manifest.json is valid MV3 with alarms + unlimitedStorage and no hosting permissions', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes('unlimitedStorage'));
  assert.ok(manifest.permissions.includes('alarms'));
  assert.ok(manifest.permissions.includes('notifications'));
  assert.ok(manifest.host_permissions.includes('https://www.linkedin.com/*'));
  assert.ok(manifest.host_permissions.includes('https://generativelanguage.googleapis.com/*'));
  for (const hp of manifest.host_permissions) {
    assert.ok(!/netlify|localhost/i.test(hp), `Unexpected host permission: ${hp}`);
  }
});

test('all extension JS files pass syntax check and contain no hard-coded personal bio or hosting refs', () => {
  for (const file of ['shared.js', 'background.js', 'content.js', 'popup.js', 'dashboard.js']) {
    const fullPath = path.join(EXT_DIR, file);
    execFileSync(process.execPath, ['--check', fullPath], { stdio: 'pipe' });
    const src = fs.readFileSync(fullPath, 'utf8');
    assert.ok(!/netlify\.app|SYNC_TO_NETLIFY/i.test(src), `Unexpected Netlify ref in ${file}`);
    assert.ok(!/Neel Bhalodiya/i.test(src), `Unexpected hard-coded personal name in ${file}`);
  }
});

test('evaluatePostMatch accepts vacancy/walk-in/flyers and rejects job seekers & unrelated roles', () => {
  const profile = {
    skills: ['PHP', 'Laravel', 'React.js', 'Inertia.js'],
    roleTitles: ['Full Stack Developer', 'Laravel Developer'],
    avoidKeywords: ['intern'],
  };

  assert.equal(evaluatePostMatch(fixtures.hiringVacancy, false, profile).matched, true);
  assert.equal(evaluatePostMatch(fixtures.walkInOpening, false, profile).matched, true);

  const seeker1 = evaluatePostMatch(fixtures.jobSeeker, false, profile);
  assert.equal(seeker1.matched, false);
  assert.equal(seeker1.reasonKey, 'jobSeeker');

  const seeker2 = evaluatePostMatch(fixtures.jobSeekerAvailable, false, profile);
  assert.equal(seeker2.matched, false);
  assert.equal(seeker2.reasonKey, 'jobSeeker');

  // Flyer image with >160 char caption is allowed as long as it is not clearly an unrelated role
  assert.equal(evaluatePostMatch(fixtures.flyerLongCaption, true, profile).matched, true);

  const unrelated = evaluatePostMatch(fixtures.unrelatedRole, false, profile);
  assert.equal(unrelated.matched, false);
  assert.equal(unrelated.reasonKey, 'noTech');
});

test('buildJobDedupeKeys keeps two different roles at the same company separate while deduping identical role', () => {
  const roleA = buildJobDedupeKeys({
    author: 'HR A',
    company: 'CMARIX',
    title: 'PHP Developer (4-5 Years)',
    rawBody: 'We are hiring PHP Developer 4-5 years at CMARIX Ahmedabad',
    emails: ['nyasha@cmarix.com'],
    city: 'Ahmedabad',
    experienceMin: 4,
    experienceMax: 5,
  });

  const roleB = buildJobDedupeKeys({
    author: 'HR B',
    company: 'CMARIX',
    title: 'Laravel Team Lead (6-8 Years)',
    rawBody: 'We are hiring Laravel Team Lead 6-8 years at CMARIX Ahmedabad',
    emails: ['dhruvi@cmarix.com'],
    city: 'Ahmedabad',
    experienceMin: 6,
    experienceMax: 8,
  });

  const overlapDifferent = roleA.filter((k) => roleB.includes(k));
  assert.equal(overlapDifferent.length, 0, `Different openings should not dedupe: ${overlapDifferent}`);

  const roleASame = buildJobDedupeKeys({
    author: 'HR C',
    company: 'CMARIX',
    title: 'PHP Developer (4-5 Years)',
    rawBody: 'Different HR intro for PHP Developer 4-5 Years at CMARIX Ahmedabad',
    emails: ['praisy@cmarix.com'],
    city: 'Ahmedabad',
    experienceMin: 4,
    experienceMax: 5,
  });

  const overlapSame = roleA.filter((k) => roleASame.includes(k));
  assert.ok(overlapSame.some((k) => k.startsWith('orgrole:')), 'Identical company+title+exp+city should dedupe');
});

test('parseExperienceRange and cardMatchesExpRange handle ranges, pluses, and unspecified', () => {
  assert.deepEqual(parseExperienceRange('Looking for 2-4 years experience'), {
    experienceMin: 2,
    experienceMax: 4,
  });
  assert.deepEqual(parseExperienceRange('Minimum 3+ yrs'), {
    experienceMin: 3,
    experienceMax: null,
  });
  assert.deepEqual(parseExperienceRange('No exp mentioned'), {
    experienceMin: null,
    experienceMax: null,
  });

  // Unspecified experience must NOT be hidden when includeUnspecified is true
  const unknownCard = { title: 'Laravel Developer', summary: 'Apply now', experienceMin: null, experienceMax: null };
  assert.equal(cardMatchesExpRange(unknownCard, 2, 4, true), true);
  assert.equal(cardMatchesExpRange(unknownCard, 2, 4, false), false);
});

test('computePostedAtFromAge converts relative LinkedIn ages to accurate ISO timestamps', () => {
  const fixedNow = Date.parse('2026-12-12T10:00:00.000Z');
  assert.equal(computePostedAtFromAge('5h', fixedNow), '2026-12-12T05:00:00.000Z');
  assert.equal(computePostedAtFromAge('3d', fixedNow), '2026-12-09T10:00:00.000Z');
  assert.equal(computePostedAtFromAge('2w', fixedNow), '2026-11-28T10:00:00.000Z');
  assert.equal(computePostedAtFromAge('just now', fixedNow), '2026-12-12T10:00:00.000Z');
});

test('resetStuckProcessingItems resets processing queue items back to pending', () => {
  const res = resetStuckProcessingItems([
    { id: '1', status: 'done' },
    { id: '2', status: 'processing', error: 'stale' },
    { id: '3', status: 'pending' },
  ]);
  assert.equal(res.changed, true);
  assert.equal(res.nextQueue[1].status, 'pending');
  assert.equal(res.nextQueue[1].error, null);
});

test('buildSearchTasksFromProfile generates Full Stack, React/Inertia, and defaults to past-24h with past-week option', () => {
  const profile = {
    roleTitles: ['Laravel Developer', 'Full Stack Developer', 'React Developer'],
    preferredCities: ['Ahmedabad', 'Surat'],
    skills: ['PHP', 'Laravel', 'React.js', 'Inertia.js'],
    remoteOk: true,
  };
  const tasks24h = buildSearchTasksFromProfile(profile);
  assert.ok(tasks24h.some((t) => t.query.includes('Laravel AND (React OR Inertia)')));
  assert.ok(tasks24h.some((t) => t.query.includes('"Full Stack Developer"')));
  assert.ok(tasks24h.some((t) => t.city === 'Remote' && t.query.includes('India')));
  assert.ok(tasks24h.every((t) => t.url.includes('past-24h')));

  const tasksWeek = buildSearchTasksFromProfile(profile, 'past-week');
  assert.ok(tasksWeek.every((t) => t.url.includes('past-week')));
});

test('extractContactInfo captures emails, WhatsApp/+91, Google Forms, DM & comment cues', () => {
  const text =
    'Hiring Laravel dev! Send CV to HR@Acme.io or WhatsApp +91 98765 43210. You can also DM me or comment your email.';
  const contact = extractContactInfo(
    text,
    ['https://docs.google.com/forms/d/e/123/viewform'],
    'Priya Shah',
    'https://www.linkedin.com/in/priyashah'
  );
  assert.deepEqual(contact.emails, ['hr@acme.io']);
  assert.ok(contact.phones.includes('+919876543210'));
  assert.ok(contact.whatsapp.includes('+919876543210'));
  assert.deepEqual(contact.formsLinks, ['https://docs.google.com/forms/d/e/123/viewform']);
  assert.equal(contact.dmRequested, true);
  assert.equal(contact.commentEmailRequested, true);
  assert.equal(contact.authorName, 'Priya Shah');
  assert.equal(contact.authorUrl, 'https://www.linkedin.com/in/priyashah');
});

test('zero-AI Gmail, mailto, and LinkedIn DM template builders format drafts accurately', () => {
  const card = {
    title: 'Laravel + React Developer',
    company: 'TechNova',
    author: 'Riya Patel',
    contact: { emails: ['jobs@technova.in'] },
  };
  const profile = {
    name: 'Aarav Mehta',
    totalYearsExp: 3,
    primaryStack: ['PHP', 'Laravel', 'React.js'],
    phone: '+91 9876501234',
    noticePeriod: '15 days',
  };

  const draft = buildApplyEmailDraft(card, profile);
  assert.equal(draft.to, 'jobs@technova.in');
  assert.equal(draft.subject, 'Application for Laravel + React Developer - Aarav Mehta (3 yrs PHP/Laravel/React.js)');
  assert.ok(draft.body.includes('Hi Riya,'));
  assert.ok(draft.body.includes('Resume attached.'));
  assert.ok(draft.body.includes('Notice period: 15 days.'));
  assert.ok(draft.body.includes('+91 9876501234'));

  const gmailUrl = buildGmailComposeUrl(card, profile);
  assert.ok(gmailUrl.startsWith('https://mail.google.com/mail/?view=cm'));
  assert.ok(gmailUrl.includes('to=jobs%40technova.in'));

  const mailtoUrl = buildMailtoUrl(card, profile);
  assert.ok(mailtoUrl.startsWith('mailto:jobs%40technova.in?subject='));

  const dm = buildLinkedInDmTemplate(card, profile);
  assert.ok(dm.includes('Hi Riya,'));
  assert.ok(dm.includes('Laravel + React Developer'));
  assert.ok(dm.includes('TechNova'));
});

test('applyQueueItemRetry retries up to 3 times before marking failed', () => {
  const item0 = { id: 'q1', status: 'processing', imageBase64: 'abc' };
  const r1 = applyQueueItemRetry(item0, 'Timeout', 3);
  assert.equal(r1.status, 'pending');
  assert.equal(r1.retryCount, 1);

  const r2 = applyQueueItemRetry(r1, 'Timeout', 3);
  assert.equal(r2.status, 'pending');
  assert.equal(r2.retryCount, 2);

  const r3 = applyQueueItemRetry(r2, 'Timeout', 3);
  assert.equal(r3.status, 'failed');
  assert.equal(r3.retryCount, 3);
  assert.equal(r3.imageBase64, '');
});

test('avoidKeywords only checks first line/title and ignores python, java, .net', () => {
  const profile = {
    skills: ['PHP', 'Laravel', 'React.js'],
    avoidKeywords: ['intern', 'python', 'java', '.net'],
  };

  // Language name in first line or body is ignored
  const langPost = 'Hiring Laravel + React Developer (Python or Java bonus)\nApply now!';
  assert.equal(evaluatePostMatch(langPost, false, profile).matched, true);

  // "intern" on second line is not rejected; "intern" on first line is rejected
  const bodyIntern = 'Hiring PHP Laravel Developer\nMust mentor 1 intern on team.';
  assert.equal(evaluatePostMatch(bodyIntern, false, profile).matched, true);

  const titleIntern = 'Hiring PHP Laravel Intern\nApply now!';
  const rejected = evaluatePostMatch(titleIntern, false, profile);
  assert.equal(rejected.matched, false);
  assert.equal(rejected.reasonKey, 'avoidKeyword');
});

test('matchesCardStatusFilter handles active, follow-up, applied, and skipped states', () => {
  const newCard = { id: '1', status: 'new' };
  const followCard = { id: '2', status: 'follow-up', followUpDate: '2026-12-15' };
  const appliedCard = { id: '3', status: 'applied' };
  const skippedCard = { id: '4', status: 'skipped' };

  assert.equal(matchesCardStatusFilter(newCard, 'active', true, false, false), true);
  assert.equal(matchesCardStatusFilter(followCard, 'active', true, false, false), true);
  assert.equal(matchesCardStatusFilter(appliedCard, 'active', true, true, false), false);
  assert.equal(matchesCardStatusFilter(skippedCard, 'active', true, false, true), false);
  assert.equal(matchesCardStatusFilter(appliedCard, 'active', false, true, false), true);

  assert.equal(matchesCardStatusFilter(followCard, 'follow-up', true, false, false), true);
  assert.equal(matchesCardStatusFilter(newCard, 'follow-up', true, false, false), false);
  assert.equal(matchesCardStatusFilter(appliedCard, 'applied', true, true, false), true);
  assert.equal(matchesCardStatusFilter(skippedCard, 'skipped', true, false, true), true);
});

test('canRunScheduledAutoScan enforces maxScansPerDay per calendar day', () => {
  const cfg = { enabled: true, intervalMinutes: 480, maxScansPerDay: 3 };
  assert.deepEqual(canRunScheduledAutoScan(cfg, { date: '2026-12-12', count: 2 }, '2026-12-12'), {
    allowed: true,
    used: 2,
    max: 3,
  });
  assert.deepEqual(canRunScheduledAutoScan(cfg, { date: '2026-12-12', count: 3 }, '2026-12-12'), {
    allowed: false,
    used: 3,
    max: 3,
  });
  // Resets on new day
  assert.deepEqual(canRunScheduledAutoScan(cfg, { date: '2026-12-11', count: 3 }, '2026-12-12'), {
    allowed: true,
    used: 0,
    max: 3,
  });
});
