const scanAllBtn = document.getElementById('scanAllBtn');
const scanCurrentBtn = document.getElementById('scanCurrentBtn');
const scanStatus = document.getElementById('scanStatus');
const localStats = document.getElementById('localStats');
const apiKeyInput = document.getElementById('apiKeyInput');
const saveKeyBtn = document.getElementById('saveKeyBtn');
const summarizeBtn = document.getElementById('summarizeBtn');
const openDashboardBtn = document.getElementById('openDashboardBtn');
const clearDataBtn = document.getElementById('clearDataBtn');
const aiStatus = document.getElementById('aiStatus');
const syncTarget = document.getElementById('syncTarget');
const syncBtn = document.getElementById('syncBtn');
const syncStatus = document.getElementById('syncStatus');

async function refreshStats() {
  const {
    localQueue = [],
    localCards = [],
    scanState = null,
    geminiApiKey = '',
  } = await chrome.storage.local.get([
    'localQueue',
    'localCards',
    'scanState',
    'geminiApiKey',
  ]);

  const pending = localQueue.filter((q) => q.status === 'pending').length;
  const processing = localQueue.filter((q) => q.status === 'processing').length;
  const failed = localQueue.filter((q) => q.status === 'failed').length;

  localStats.innerHTML = [
    `<span class="pill">Pending: ${pending}</span>`,
    processing ? `<span class="pill">Processing: ${processing}</span>` : '',
    `<span class="pill">Cards: ${localCards.length}</span>`,
    failed ? `<span class="pill" style="color:#b91c1c">Failed: ${failed}</span>` : '',
  ]
    .filter(Boolean)
    .join('');

  if (geminiApiKey && !apiKeyInput.value) {
    apiKeyInput.value = geminiApiKey;
  }

  if (scanState?.message) {
    scanStatus.textContent = scanState.message;
    scanStatus.className = `status ${scanState.running ? '' : 'ok'}`.trim();
  }
}

refreshStats();
setInterval(refreshStats, 1800);

saveKeyBtn.addEventListener('click', async () => {
  const val = apiKeyInput.value.trim();
  await chrome.storage.local.set({ geminiApiKey: val });
  aiStatus.textContent = val ? 'Gemini API key saved locally in Chrome.' : 'API key cleared.';
  aiStatus.className = 'status ok';
});

scanAllBtn.addEventListener('click', () => {
  scanStatus.textContent = 'Starting 4-city + hashtag scan (Ahmedabad → Surat → Gandhinagar → Vadodara)...';
  scanStatus.className = 'status';
  chrome.runtime.sendMessage(
    {
      type: 'START_CITY_SCAN',
      cityIds: ['ahmedabad', 'surat', 'gandhinagar', 'vadodara', 'hashtags'],
      scrollSteps: 3,
    },
    (res) => {
      if (res?.needsLinkedInLogin) {
        scanStatus.textContent = 'Sign into LinkedIn in the opened Chrome tab, then click Scan again.';
        scanStatus.className = 'status err';
      } else if (res?.ok) {
        scanStatus.textContent = `4-city scan complete! Saved ${res.totalAdded} new post(s) locally.`;
        scanStatus.className = 'status ok';
      }
      refreshStats();
    }
  );
});

for (const btn of document.querySelectorAll('.city-btn')) {
  btn.addEventListener('click', () => {
    const cityId = btn.getAttribute('data-city');
    scanStatus.textContent = `Scanning ${btn.textContent}...`;
    scanStatus.className = 'status';
    chrome.runtime.sendMessage(
      { type: 'START_CITY_SCAN', cityIds: [cityId], scrollSteps: 4 },
      () => refreshStats()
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
      scanStatus.textContent = `Checked ${res.checked || res.found} result(s): ${res.found} PHP/Laravel match(es), ${res.added} new card(s) saved.`;
      scanStatus.className = 'status ok';
    }
    refreshStats();
  });
});

summarizeBtn.addEventListener('click', () => {
  aiStatus.textContent = 'Running 1-by-1 Gemini summary queue locally...';
  aiStatus.className = 'status';
  chrome.runtime.sendMessage({ type: 'START_LOCAL_SUMMARIZE' }, (res) => {
    if (res && !res.ok && res.error) {
      aiStatus.textContent = res.error;
      aiStatus.className = 'status err';
    } else if (res?.alreadyRunning) {
      aiStatus.textContent = 'Gemini queue is already processing 1-by-1...';
      aiStatus.className = 'status ok';
    } else {
      aiStatus.textContent = 'Local queue finished summarizing.';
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
      aiStatus.textContent = 'Old local cards and queue removed (Gemini API key kept).';
      aiStatus.className = 'status ok';
      scanStatus.textContent = 'Ready for a clean scan!';
      scanStatus.className = 'status ok';
    }
    refreshStats();
  });
});

syncBtn.addEventListener('click', () => {
  const baseUrl = syncTarget.value;
  syncStatus.textContent = 'Syncing summarized cards to Netlify...';
  syncStatus.className = 'status';
  chrome.runtime.sendMessage({ type: 'SYNC_TO_NETLIFY', baseUrl }, (res) => {
    if (res?.needsLogin) {
      syncStatus.textContent = 'Sign into your Netlify app in Chrome first, then click Sync Cards.';
      syncStatus.className = 'status err';
      chrome.tabs.create({ url: `${baseUrl}/?tab=posts` });
    } else if (!res?.ok) {
      syncStatus.textContent = res?.error || 'Sync failed.';
      syncStatus.className = 'status err';
    } else {
      syncStatus.textContent = `Synced ${res.addedCount} new card(s) to Netlify (${res.totalPosts} total)!`;
      syncStatus.className = 'status ok';
    }
  });
});
