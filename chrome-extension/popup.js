const resumeInput = document.getElementById('resumeInput');
const buildProfileBtn = document.getElementById('buildProfileBtn');
const profileStatus = document.getElementById('profileStatus');
const scanAllBtn = document.getElementById('scanAllBtn');
const scanCurrentBtn = document.getElementById('scanCurrentBtn');
const scanStatus = document.getElementById('scanStatus');
const dailyUsagePill = document.getElementById('dailyUsagePill');
const dailyCapInput = document.getElementById('dailyCapInput');
const saveCapBtn = document.getElementById('saveCapBtn');
const localStats = document.getElementById('localStats');
const apiKeyInput = document.getElementById('apiKeyInput');
const saveKeyBtn = document.getElementById('saveKeyBtn');
const summarizeBtn = document.getElementById('summarizeBtn');
const openDashboardBtn = document.getElementById('openDashboardBtn');
const clearDataBtn = document.getElementById('clearDataBtn');
const aiStatus = document.getElementById('aiStatus');
const headerSub = document.getElementById('headerSub');

function getTodayStr() {
  return new Date().toISOString().slice(0, 10);
}

async function refreshStats() {
  const {
    localQueue = [],
    localCards = [],
    scanState = null,
    summarizeState = null,
    geminiApiKey = '',
    profile = null,
    dailyScanCap = 25,
    dailyScanUsage = { date: getTodayStr(), count: 0 },
  } = await chrome.storage.local.get([
    'localQueue',
    'localCards',
    'scanState',
    'summarizeState',
    'geminiApiKey',
    'profile',
    'dailyScanCap',
    'dailyScanUsage',
  ]);

  const pending = localQueue.filter((q) => q.status === 'pending').length;
  const processing = localQueue.filter((q) => q.status === 'processing').length;
  const failed = localQueue.filter((q) => q.status === 'failed').length;
  const skipped = localQueue.filter((q) => q.status === 'skipped').length;

  localStats.innerHTML = [
    `<span class="pill">Pending: ${pending}</span>`,
    processing ? `<span class="pill">Processing: ${processing}</span>` : '',
    `<span class="pill">Cards: ${localCards.length}</span>`,
    skipped ? `<span class="pill">Skipped: ${skipped}</span>` : '',
    failed ? `<span class="pill" style="color:#b91c1c">Failed: ${failed}</span>` : '',
  ]
    .filter(Boolean)
    .join('');

  if (geminiApiKey && !apiKeyInput.value) {
    apiKeyInput.value = geminiApiKey;
  }

  const usedToday = dailyScanUsage?.date === getTodayStr() ? dailyScanUsage.count || 0 : 0;
  dailyUsagePill.textContent = `Today: ${usedToday}/${dailyScanCap || 25}`;
  if (document.activeElement !== dailyCapInput) {
    dailyCapInput.value = String(dailyScanCap || 25);
  }

  if (profile && profile.name) {
    const cities = (profile.preferredCities || []).slice(0, 3).join(', ');
    const skills = (profile.primaryStack || profile.skills || []).slice(0, 4).join(', ');
    profileStatus.textContent = `Profile: ${profile.name} (${profile.totalYearsExp ?? 2.5} yrs) · ${skills} · ${cities}`;
    profileStatus.className = 'status ok';
    headerSub.textContent = `${profile.name} · ${(profile.roleTitles || []).slice(0, 2).join(', ')}`;
  } else {
    profileStatus.textContent =
      'No resume profile saved — using default search queries. Paste resume above & click Build Profile.';
    profileStatus.className = 'status err';
  }

  if (scanState?.message) {
    scanStatus.textContent = scanState.message;
    scanStatus.className = `status ${scanState.running ? '' : scanState.layoutChanged ? 'err' : 'ok'}`.trim();
  }
  if (summarizeState?.message) {
    aiStatus.textContent = summarizeState.message;
    aiStatus.className = `status ${summarizeState.running ? '' : 'ok'}`.trim();
  }
}

refreshStats();
setInterval(refreshStats, 1800);

buildProfileBtn.addEventListener('click', () => {
  const resumeText = resumeInput.value.trim();
  if (resumeText.length < 30) {
    profileStatus.textContent = 'Paste your full resume text first.';
    profileStatus.className = 'status err';
    return;
  }
  buildProfileBtn.disabled = true;
  buildProfileBtn.textContent = 'Building Profile...';
  profileStatus.textContent = 'Extracting structured profile with Gemini...';
  profileStatus.className = 'status';

  chrome.runtime.sendMessage({ type: 'BUILD_RESUME_PROFILE', resumeText }, (res) => {
    buildProfileBtn.disabled = false;
    buildProfileBtn.textContent = 'Build Profile with Gemini';
    if (!res?.ok) {
      profileStatus.textContent = res?.error || 'Failed to build profile.';
      profileStatus.className = 'status err';
    } else {
      profileStatus.textContent = `Saved profile for ${res.profile.name} (${res.profile.skills?.length || 0} skills)!`;
      profileStatus.className = 'status ok';
    }
    refreshStats();
  });
});

saveKeyBtn.addEventListener('click', async () => {
  const val = apiKeyInput.value.trim();
  await chrome.storage.local.set({ geminiApiKey: val });
  aiStatus.textContent = val ? 'Gemini API key saved locally in Chrome.' : 'API key cleared.';
  aiStatus.className = 'status ok';
});

saveCapBtn.addEventListener('click', async () => {
  const cap = Math.max(1, Math.min(100, Number(dailyCapInput.value) || 25));
  await chrome.storage.local.set({ dailyScanCap: cap });
  scanStatus.textContent = `Daily scan cap set to ${cap} queries/day.`;
  scanStatus.className = 'status ok';
  refreshStats();
});

scanAllBtn.addEventListener('click', () => {
  scanStatus.textContent = 'Starting profile-driven LinkedIn scan...';
  scanStatus.className = 'status';
  chrome.runtime.sendMessage({ type: 'START_CITY_SCAN', cityIds: null, scrollSteps: 3 }, (res) => {
    if (res?.needsLinkedInLogin) {
      scanStatus.textContent = 'Sign into LinkedIn in the opened Chrome tab, then click Scan again.';
      scanStatus.className = 'status err';
    } else if (res && !res.ok && res.error) {
      scanStatus.textContent = res.error;
      scanStatus.className = 'status err';
    } else if (res?.ok) {
      scanStatus.textContent = res.message || `Scan complete! Saved ${res.totalAdded} new post(s).`;
      scanStatus.className = 'status ok';
    }
    refreshStats();
  });
});

for (const btn of document.querySelectorAll('.city-btn')) {
  btn.addEventListener('click', () => {
    const cityId = btn.getAttribute('data-city');
    scanStatus.textContent = `Scanning ${btn.textContent}...`;
    scanStatus.className = 'status';
    chrome.runtime.sendMessage(
      { type: 'START_CITY_SCAN', cityIds: [cityId], scrollSteps: 4 },
      (res) => {
        if (res && !res.ok && res.error) {
          scanStatus.textContent = res.error;
          scanStatus.className = 'status err';
        }
        refreshStats();
      }
    );
  });
}

scanCurrentBtn.addEventListener('click', () => {
  scanStatus.textContent = 'Scanning current open LinkedIn tab...';
  scanStatus.className = 'status';
  chrome.runtime.sendMessage({ type: 'SCAN_CURRENT_TAB_ONLY' }, (res) => {
    if (!res?.ok) {
      scanStatus.textContent = res?.error || 'Scan failed.';
      scanStatus.className = 'status err';
    } else {
      scanStatus.textContent = res.message || `Checked ${res.checked || 0}: ${res.found || 0} matched, ${res.added || 0} saved.`;
      scanStatus.className = res.layoutChanged ? 'status err' : 'status ok';
    }
    refreshStats();
  });
});

summarizeBtn.addEventListener('click', () => {
  aiStatus.textContent = 'Starting Gemini batch/image queue...';
  aiStatus.className = 'status';
  chrome.runtime.sendMessage({ type: 'START_LOCAL_SUMMARIZE' }, (res) => {
    if (res && !res.ok && res.error) {
      aiStatus.textContent = res.error;
      aiStatus.className = 'status err';
    } else if (res?.alreadyRunning) {
      aiStatus.textContent = 'Gemini queue is already processing...';
      aiStatus.className = 'status ok';
    }
    refreshStats();
  });
});

openDashboardBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
});

clearDataBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'CLEAR_LOCAL_DATA' }, (res) => {
    if (res?.ok) {
      aiStatus.textContent = 'Local cards and queue cleared (Profile, Applied & API key kept).';
      aiStatus.className = 'status ok';
      scanStatus.textContent = 'Ready for a clean scan!';
      scanStatus.className = 'status ok';
    }
    refreshStats();
  });
});
