# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

A Chrome extension (Manifest V3) that watches configured websites for token stats lines like `20.5k prefill · 23.6k cached · 163 decode` and injects an inline badge showing the computed total cost (¥) based on user-configured prefill / cache / decode prices per 1M tokens.

## Development Setup

No build process — this is vanilla JavaScript with no bundler, TypeScript, or npm.

**To load the extension:**
1. Open `chrome://extensions/` in Chrome
2. Enable "Developer mode"
3. Click "Load unpacked" and select this directory

**To reload after changes:** Click the refresh icon on the extension card in `chrome://extensions/`.

## Architecture

### Entry Points

- **[src/content/content.js](src/content/content.js)** — Content script injected into every page. Self-contained: reads settings from `chrome.storage.sync`, watches the DOM with a `MutationObserver`, extracts token stats, and inserts cost badges. No background service worker, no messaging.
- **[src/pages/settings.html/js](src/pages/settings.html)** — Options page for site patterns and the three prices.
- **[src/popup/popup.html/js](src/popup/popup.html)** — Minimal popup with a button that opens the options page.

### Token Stats Watcher (content.js)

- Active only on hostnames matching `tokenStatsSitePatternsText` (one pattern per line, `*` wildcard supported; see `doesHostnameMatchSitePattern`)
- `extractTokenStats()` parses `prefill` / `cached|cache` / `decode` counts (with optional `k` suffix) plus an optional duration in seconds
- Badge text: `¥ total_cost` where `total_cost = (prefillPrice·prefill + cachePrice·cached + decodePrice·decode) / 1e6`
- Badge element uses class `cost-calculator-badge` (styled in `content.css`); the observer skips its own badges
- Entries are pruned periodically (30s) and capped at 200

### Storage Layout

| Store | Keys | Purpose |
|---|---|---|
| `chrome.storage.sync` | `tokenStatsSitePatternsText`, `tokenStatsPrefillPrice`, `tokenStatsCachePrice`, `tokenStatsDecodePrice` | Cloud-synced settings |

Settings changes are picked up live via `chrome.storage.onChanged` in the content script.
