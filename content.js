// YouTube Bulk Hide - content script
// Runs on youtube.com/feed/subscriptions
//
// DOM targets (verified against YouTube's Feb 2026 "lockup" redesign):
//   - Outer tile wrapper:   ytd-rich-item-renderer
//   - Inner content:        yt-lockup-view-model
//   - Thumbnail container:  .yt-lockup-view-model__content-image
//   - 3-dot menu button:    yt-lockup-view-model button (uses yt-touch-feedback-shape)
//   - Opened popup items:   ytd-popup-container yt-list-item-view-model

(() => {
  'use strict';

  const STATE = {
    selected: new Set(),
    enabled: true,
    autoHideChannels: [],
    autoHideKeywords: [],
    autoHideCount: 0
  };

  // ---- Load settings ----
  chrome.storage.sync.get(
    { enabled: true, autoHideChannels: [], autoHideKeywords: [] },
    (cfg) => {
      STATE.enabled = cfg.enabled;
      STATE.autoHideChannels = cfg.autoHideChannels.map(s => s.toLowerCase().trim()).filter(Boolean);
      STATE.autoHideKeywords = cfg.autoHideKeywords.map(s => s.toLowerCase().trim()).filter(Boolean);
      if (STATE.enabled) init();
    }
  );

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.enabled) {
      STATE.enabled = changes.enabled.newValue;
      if (STATE.enabled) init(); else teardown();
    }
    if (changes.autoHideChannels) {
      STATE.autoHideChannels = changes.autoHideChannels.newValue.map(s => s.toLowerCase().trim()).filter(Boolean);
    }
    if (changes.autoHideKeywords) {
      STATE.autoHideKeywords = changes.autoHideKeywords.newValue.map(s => s.toLowerCase().trim()).filter(Boolean);
    }
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === 'hide-selected') {
      hideSelected().then(n => sendResponse({ hidden: n }));
      return true;
    }
  });

  // ---- Init / teardown ----

  let observer = null;
  let toolbarEl = null;

  function init() {
    console.log('[YT Bulk Hide] init on', location.pathname);
    if (!location.pathname.startsWith('/feed/subscriptions')) return;
    injectToolbar();
    processAllTiles();
    const n = document.querySelectorAll('ytd-rich-item-renderer').length;
    const injected = document.querySelectorAll('.ytbh-checkbox-wrap').length;
    console.log(`[YT Bulk Hide] tiles: ${n}, checkboxes injected: ${injected}`);
    setupObserver();
  }

  function setupObserver() {
    if (observer) observer.disconnect();
    const obs = new MutationObserver(() => {
      if (!obs._queued) {
        obs._queued = true;
        requestAnimationFrame(() => {
          obs._queued = false;
          processAllTiles();
        });
      }
    });
    observer = obs;
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function teardown() {
    if (observer) { observer.disconnect(); observer = null; }
    document.querySelectorAll('.ytbh-checkbox-wrap').forEach(el => el.remove());
    document.querySelectorAll('[data-ytbh-processed]').forEach(el => delete el.dataset.ytbhProcessed);
    if (toolbarEl) { toolbarEl.remove(); toolbarEl = null; }
    STATE.selected.clear();
  }

  // ---- Tile processing ----

  function processAllTiles() {
    const tiles = document.querySelectorAll('ytd-rich-item-renderer');
    tiles.forEach(processTile);
    updateToolbar();
  }

  function processTile(tile) {
    if (tile.dataset.ytbhProcessed) return;

    // Skip section renderers (Shorts shelves, etc.)
    if (tile.querySelector('ytd-rich-shelf-renderer')) return;

    // Must have an actual video (watch link)
    if (!tile.querySelector('a[href*="/watch?v="]')) return;

    tile.dataset.ytbhProcessed = '1';

    if (applyAutoHide(tile)) return;

    injectCheckbox(tile);
  }

  function getChannelName(tile) {
    // New lockup design uses .yt-content-metadata-view-model links
    const el = tile.querySelector(
      '.yt-content-metadata-view-model__metadata-row a, .yt-content-metadata-view-model a, yt-formatted-string.ytd-channel-name, #channel-name a, #text.ytd-channel-name'
    );
    return el ? el.textContent.trim() : '';
  }

  function getTitle(tile) {
    const el =
      tile.querySelector('.yt-lockup-metadata-view-model__title') ||
      tile.querySelector('a.yt-lockup-metadata-view-model-wiz__title') ||
      tile.querySelector('#video-title') ||
      tile.querySelector('a#video-title-link');
    return el ? (el.getAttribute('title') || el.textContent).trim() : '';
  }

  function applyAutoHide(tile) {
    if (!STATE.autoHideChannels.length && !STATE.autoHideKeywords.length) return false;
    const channel = getChannelName(tile).toLowerCase();
    const title = getTitle(tile).toLowerCase();
    const channelMatch = STATE.autoHideChannels.some(c => c && channel.includes(c));
    const keywordMatch = STATE.autoHideKeywords.some(k => k && title.includes(k));
    if (channelMatch || keywordMatch) {
      hideTile(tile, { silent: true }).then(ok => {
        if (ok) { STATE.autoHideCount++; updateToolbar(); }
      });
      return true;
    }
    return false;
  }

  function injectCheckbox(tile) {
    // Anchor to the thumbnail container so the box sits on top of the thumbnail image.
    // New lockup uses .yt-lockup-view-model__content-image; fall back to older selectors.
    const anchor =
      tile.querySelector('.yt-lockup-view-model__content-image') ||
      tile.querySelector('yt-thumbnail-view-model') ||
      tile.querySelector('ytd-thumbnail') ||
      tile.querySelector('a#thumbnail') ||
      tile.querySelector('a[href*="/watch?v="]');

    if (!anchor) return;

    const wrap = document.createElement('label');
    wrap.className = 'ytbh-checkbox-wrap';
    wrap.title = 'Select to bulk-hide';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'ytbh-checkbox';

    const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
    wrap.addEventListener('click', stop);
    wrap.addEventListener('mousedown', stop);
    wrap.addEventListener('pointerdown', stop);
    cb.addEventListener('click', (e) => e.stopPropagation());

    cb.addEventListener('change', () => {
      if (cb.checked) {
        STATE.selected.add(tile);
        tile.classList.add('ytbh-selected');
      } else {
        STATE.selected.delete(tile);
        tile.classList.remove('ytbh-selected');
      }
      updateToolbar();
    });

    wrap.appendChild(cb);

    // Ensure anchor creates a positioning context
    try {
      if (getComputedStyle(anchor).position === 'static') {
        anchor.style.position = 'relative';
      }
    } catch (_) {
      anchor.style.position = 'relative';
    }
    anchor.appendChild(wrap);
  }

  // ---- Hiding logic ----
  // Opens the tile's 3-dot menu, then clicks the "Hide" item in the popup.

  // YouTube re-uses a single popup container across tiles. If we click the next
  // tile's menu button while the previous popup is still closing, the items can
  // be in a transitional state and selectors will read stale content. So we
  // explicitly wait for the popup to close between operations.
  async function isPopupOpen() {
    const dropdown = document.querySelector('ytd-popup-container tp-yt-iron-dropdown');
    if (!dropdown) return false;
    if (dropdown.getAttribute('aria-hidden') === 'true') return false;
    try {
      const cs = getComputedStyle(dropdown);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
    } catch (_) {}
    return true;
  }

  async function waitForPopupClosed(timeoutMs = 1200) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (!(await isPopupOpen())) return true;
      await sleep(40);
    }
    return false;
  }

  async function hideTile(tile, { silent = false } = {}) {
    try {
      // Ensure any lingering popup from a previous operation is fully closed
      await waitForPopupClosed();

      // Find 3-dot menu button. In the new lockup design it's inside yt-lockup-view-model.
      const menuBtn =
        tile.querySelector('yt-lockup-view-model button[aria-label*="More"]') ||
        tile.querySelector('yt-lockup-view-model button') ||
        tile.querySelector('button[aria-label*="More actions"]') ||
        tile.querySelector('button[aria-label="Action menu"]');

      if (!menuBtn) {
        if (!silent) console.warn('[YT Bulk Hide] menu button not found on tile');
        return false;
      }

      menuBtn.click();

      // Give the popup time to populate fresh items before we query it
      await sleep(120);

      const hideItem = await waitForHideMenuItem(1500);
      if (!hideItem) {
        document.body.click();
        await waitForPopupClosed();
        if (!silent) console.warn('[YT Bulk Hide] "Hide" menu item not found in popup');
        return false;
      }
      hideItem.click();

      // Wait for popup to fully close before moving on to the next tile
      await waitForPopupClosed();
      await sleep(80);
      return true;
    } catch (err) {
      if (!silent) console.warn('[YT Bulk Hide] hideTile error:', err);
      return false;
    }
  }

  async function waitForHideMenuItem(timeoutMs) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      // New lockup popup uses yt-list-item-view-model; fall back to the older renderer for safety
      const items = document.querySelectorAll(
        'ytd-popup-container yt-list-item-view-model, ytd-popup-container ytd-menu-service-item-renderer'
      );
      for (const item of items) {
        const label = item.textContent.trim().toLowerCase();
        if (label === 'hide' || label.startsWith('hide ')) return item;
      }
      await sleep(50);
    }
    // Fallback to "Not interested" if "Hide" not present
    const items = document.querySelectorAll(
      'ytd-popup-container yt-list-item-view-model, ytd-popup-container ytd-menu-service-item-renderer'
    );
    for (const item of items) {
      const label = item.textContent.trim().toLowerCase();
      if (label.startsWith('not interested')) return item;
    }
    return null;
  }

  async function hideSelected() {
    const tiles = Array.from(STATE.selected);
    STATE.selected.clear();
    let hidden = 0;
    for (const tile of tiles) {
      if (!tile.isConnected) continue;
      tile.classList.remove('ytbh-selected');
      const ok = await hideTile(tile);
      if (ok) hidden++;
    }
    updateToolbar();
    flashToast(`Hidden ${hidden} of ${tiles.length}`);
    return hidden;
  }

  function selectAllVisible() {
    document.querySelectorAll('ytd-rich-item-renderer').forEach(tile => {
      const cb = tile.querySelector('.ytbh-checkbox');
      if (cb && !cb.checked) {
        cb.checked = true;
        STATE.selected.add(tile);
        tile.classList.add('ytbh-selected');
      }
    });
    updateToolbar();
  }

  function clearSelection() {
    STATE.selected.forEach(tile => {
      const cb = tile.querySelector('.ytbh-checkbox');
      if (cb) cb.checked = false;
      tile.classList.remove('ytbh-selected');
    });
    STATE.selected.clear();
    updateToolbar();
  }

  // ---- Toolbar ----

  function injectToolbar() {
    if (toolbarEl) return;
    toolbarEl = document.createElement('div');
    toolbarEl.className = 'ytbh-toolbar ytbh-toolbar--idle';
    toolbarEl.innerHTML = `
      <div class="ytbh-toolbar__count">
        <span class="ytbh-dot"></span>
        <span class="ytbh-toolbar__count-text">0 selected</span>
      </div>
      <div class="ytbh-toolbar__actions">
        <button class="ytbh-btn ytbh-btn--ghost" data-action="select-all">Select all</button>
        <button class="ytbh-btn ytbh-btn--ghost" data-action="clear">Clear</button>
        <button class="ytbh-btn ytbh-btn--primary" data-action="hide">Hide selected</button>
      </div>
      <button class="ytbh-btn ytbh-btn--off" data-action="off" title="Turn off Bulk Hide (re-enable from extension popup)">Off</button>
    `;
    toolbarEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'select-all') selectAllVisible();
      else if (action === 'clear') clearSelection();
      else if (action === 'hide') hideSelected();
      else if (action === 'off') chrome.storage.sync.set({ enabled: false });
    });
    document.body.appendChild(toolbarEl);
  }

  function updateToolbar() {
    if (!toolbarEl) return;
    const n = STATE.selected.size;
    const txt = toolbarEl.querySelector('.ytbh-toolbar__count-text');
    if (txt) txt.textContent = `${n} selected${STATE.autoHideCount ? ` · ${STATE.autoHideCount} auto-hidden` : ''}`;
    toolbarEl.classList.toggle('ytbh-toolbar--idle', n === 0);
    toolbarEl.classList.toggle('ytbh-toolbar--active', n > 0);
  }

  function flashToast(msg) {
    const t = document.createElement('div');
    t.className = 'ytbh-toast';
    t.textContent = msg;
    document.body.appendChild(t);
    requestAnimationFrame(() => t.classList.add('ytbh-toast--in'));
    setTimeout(() => {
      t.classList.remove('ytbh-toast--in');
      setTimeout(() => t.remove(), 300);
    }, 2200);
  }

  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  // Handle YouTube SPA navigation
  document.addEventListener('yt-navigate-finish', () => {
    if (!location.pathname.startsWith('/feed/subscriptions')) {
      teardown();
    } else if (STATE.enabled) {
      teardown();
      setTimeout(init, 100);
    }
  });
})();
