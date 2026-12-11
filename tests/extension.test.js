import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  buildJobDedupeKeys,
  buildSearchTasksFromProfile,
  cardMatchesExpRange,
  computePostedAtFromAge,
  evaluatePostMatch,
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

test('buildSearchTasksFromProfile generates Full Stack, React/Inertia, and city queries from profile', () => {
  const tasks = buildSearchTasksFromProfile({
    roleTitles: ['Laravel Developer', 'Full Stack Developer', 'React Developer'],
    preferredCities: ['Ahmedabad', 'Surat'],
    skills: ['PHP', 'Laravel', 'React.js', 'Inertia.js'],
    remoteOk: true,
  });
  assert.ok(tasks.some((t) => t.query.includes('Laravel AND (React OR Inertia)')));
  assert.ok(tasks.some((t) => t.query.includes('"Full Stack Developer"')));
  assert.ok(tasks.some((t) => t.city === 'Remote' && t.query.includes('India')));
});
