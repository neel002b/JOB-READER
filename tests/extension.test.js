import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const EXT_DIR = path.resolve('chrome-extension');

test('manifest.json is valid MV3 with zero Netlify or localhost permissions', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes('unlimitedStorage'));
  assert.ok(manifest.host_permissions.includes('https://www.linkedin.com/*'));
  assert.ok(manifest.host_permissions.includes('https://generativelanguage.googleapis.com/*'));
  for (const hp of manifest.host_permissions) {
    assert.ok(!/netlify|localhost/i.test(hp), `Unexpected host permission: ${hp}`);
  }
});

test('all extension JS files pass syntax check and contain no Netlify/hosting references', () => {
  for (const file of ['background.js', 'content.js', 'popup.js', 'dashboard.js']) {
    const fullPath = path.join(EXT_DIR, file);
    execFileSync(process.execPath, ['--check', fullPath], { stdio: 'pipe' });
    const src = fs.readFileSync(fullPath, 'utf8');
    assert.ok(!/netlify\.app|SYNC_TO_NETLIFY/i.test(src), `Unexpected Netlify ref in ${file}`);
  }
});

test('extension HTML files contain no Netlify sync controls', () => {
  for (const file of ['popup.html', 'dashboard.html']) {
    const html = fs.readFileSync(path.join(EXT_DIR, file), 'utf8');
    assert.ok(!/netlify|syncTarget|syncBtn|syncNetlifyBtn/i.test(html), `Unexpected Netlify UI in ${file}`);
  }
});

test('background summarizer enforces mandatory Hiring + PHP/Laravel checks and safe output token limit', () => {
  const bg = fs.readFileSync(path.join(EXT_DIR, 'background.js'), 'utf8');
  assert.ok(bg.includes('MANDATORY_HIRING_RX'));
  assert.ok(bg.includes('MANDATORY_TECH_RX'));
  assert.ok(bg.includes('maxOutputTokens: 900'));
  assert.ok(bg.includes('parseGeminiJsonReply'));
  assert.ok(bg.includes('("PHP developer" OR "Laravel developer" OR "Node.js developer") NOT intern'));
  assert.ok(bg.includes('hiring AND remote AND India AND ("PHP developer" OR "Laravel developer") NOT intern'));
  assert.ok(bg.includes('isEmployerHiring'));
  assert.ok(bg.includes('JOB_SEEKER_RX'));
  assert.ok(bg.includes('buildJobDedupeKeys'));
  const content = fs.readFileSync(path.join(EXT_DIR, 'content.js'), 'utf8');
  assert.ok(content.includes('JOB_SEEKER_RX'));
});
