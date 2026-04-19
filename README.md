# YouTube Bulk Hide

Chrome extension that lets you select and hide multiple videos from your YouTube subscriptions feed at once. Also supports auto-hide rules for channels and title keywords.

## Install (unpacked, for dev/personal use)

1. Open `chrome://extensions` in Chrome or Brave
2. Toggle **Developer mode** on (top right)
3. Click **Load unpacked** and select this folder (`yt-bulk-hide`)
4. Pin the extension to your toolbar (puzzle icon → pin)

## Use

1. Go to <https://www.youtube.com/feed/subscriptions>
2. Hover any video tile — a checkbox appears at the top-left corner
3. Check as many videos as you want to hide
4. Click **Hide selected** on the floating toolbar at the bottom, or press `Shift+Alt+H`

### Auto-hide rules

Click the extension icon to open the settings popup. Add:
- **Channels**: one per line. Case-insensitive substring match against the channel name of each tile. Example: `crazy 4 movie`
- **Title keywords**: one per line. Substring match against the video title. Example: `movie review`

Matching videos are hidden automatically on page load.

## How the hide works

Rather than reconstructing YouTube's internal `youtubei/v1/feedback` API call with all the auth headers (`SAPISIDHASH`, `X-Goog-AuthUser`, visitor data), the extension programmatically opens each tile's 3-dot menu and clicks the native **Hide** item. This is the same thing that happens when you hide manually — so it's as stable as YouTube's own UI.

Why this matters: the internal API approach would be 2-3x faster but breaks every time YouTube rotates header contracts. DOM interaction breaks only when YouTube restructures tile markup, which is rare.

## Files

```
manifest.json       MV3 manifest
background.js       Service worker — routes keyboard shortcut
content.js          Injected on subscriptions page — core logic
content.css         Checkbox + toolbar styles
popup.html/css/js   Settings popup
icons/              16/48/128 px icons
```

## Known limitations

- YouTube's DOM structure is not a public API. If they rename `ytd-rich-item-renderer` or restructure the action menu, the selectors in `content.js` will need updating.
- Hiding throttles at ~250 ms per video to avoid menu-open race conditions. Hiding 40 videos takes about 10 seconds.
- Auto-hide matches on substring only. Regex support would be a trivial addition — see `applyAutoHide()`.

## Extending

- **Keyword regex support**: swap the `includes` check in `applyAutoHide` for `new RegExp(pattern, 'i').test(...)`, wrapped in try/catch.
- **Hide by video age**: the tile exposes published-time text at `#metadata-line > span:nth-child(2)`. Parse relative time → filter tiles older than N days.
- **Undo stack**: keep a reference to hidden tiles and offer a bulk-undo button. YouTube's own Undo link stays in the placeholder for a few seconds — you could programmatically click it.
