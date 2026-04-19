// Popup script - settings persistence

const $ = (sel) => document.querySelector(sel);

const enabledEl = $('#enabled');
const channelsEl = $('#channels');
const keywordsEl = $('#keywords');
const saveBtn = $('#save');
const savedEl = $('#saved');

// Load
chrome.storage.sync.get(
  { enabled: true, autoHideChannels: [], autoHideKeywords: [] },
  (cfg) => {
    enabledEl.checked = cfg.enabled;
    channelsEl.value = cfg.autoHideChannels.join('\n');
    keywordsEl.value = cfg.autoHideKeywords.join('\n');
  }
);

// Live-toggle enabled state
enabledEl.addEventListener('change', () => {
  chrome.storage.sync.set({ enabled: enabledEl.checked });
});

// Save rules
saveBtn.addEventListener('click', () => {
  const channels = channelsEl.value.split('\n').map(s => s.trim()).filter(Boolean);
  const keywords = keywordsEl.value.split('\n').map(s => s.trim()).filter(Boolean);
  chrome.storage.sync.set(
    { autoHideChannels: channels, autoHideKeywords: keywords },
    () => {
      savedEl.classList.add('show');
      setTimeout(() => savedEl.classList.remove('show'), 1400);
    }
  );
});
