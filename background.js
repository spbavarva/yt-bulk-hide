// YouTube Bulk Hide - service worker
// Forwards the keyboard shortcut to the active YouTube tab

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'hide-selected') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url || !tab.url.startsWith('https://www.youtube.com/feed/subscriptions')) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'hide-selected' });
  } catch (err) {
    // Content script may not be loaded yet — ignore
  }
});
