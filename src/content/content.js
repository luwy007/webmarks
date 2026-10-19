// Content script injected into every page. Responsible for:
//   • Watching pages matching the configured site patterns for token stats
//     lines like "20.5k prefill · 23.6k cached · 163 decode"
//   • Injecting an inline badge showing the computed total cost (¥) based on
//     the user-configured prefill / cache / decode prices per 1M tokens

// ─── Constants & defaults ────────────────────────────────────────────────────

const DEFAULT_SETTINGS = {
  tokenStatsSitePatternsText: [
    "*.kimi.com",
    "*.kimi.team"
  ].join("\n"),
  tokenStatsPrefillPrice: 0,
  tokenStatsCachePrice: 0,
  tokenStatsDecodePrice: 0
};

// ─── Mutable state ───────────────────────────────────────────────────────────

let currentSettings = { ...DEFAULT_SETTINGS };

// ─── Initialization ──────────────────────────────────────────────────────────

initialize().catch((error) => {
  console.error("[cost-calculator] initialization failed", error);
});

async function initialize() {
  currentSettings = await loadSettings();
  chrome.storage.onChanged.addListener(handleStorageChange);
  syncTokenStatsWatcher();
}

// ─── Settings ────────────────────────────────────────────────────────────────

function handleStorageChange(changes, areaName) {
  if (areaName !== "sync") {
    return;
  }

  if (changes.tokenStatsSitePatternsText) {
    currentSettings.tokenStatsSitePatternsText = String(changes.tokenStatsSitePatternsText.newValue || "");
    syncTokenStatsWatcher();
  }

  if (
    changes.tokenStatsPrefillPrice || changes.tokenStatsCachePrice || changes.tokenStatsDecodePrice
  ) {
    if (changes.tokenStatsPrefillPrice) {
      currentSettings.tokenStatsPrefillPrice = normalizeTokenStatsPrice(changes.tokenStatsPrefillPrice.newValue);
    }
    if (changes.tokenStatsCachePrice) {
      currentSettings.tokenStatsCachePrice = normalizeTokenStatsPrice(changes.tokenStatsCachePrice.newValue);
    }
    if (changes.tokenStatsDecodePrice) {
      currentSettings.tokenStatsDecodePrice = normalizeTokenStatsPrice(changes.tokenStatsDecodePrice.newValue);
    }
    refreshTokenStatsBadges();
  }
}

async function loadSettings() {
  const storedSync = await chrome.storage.sync.get([
    "tokenStatsSitePatternsText",
    "tokenStatsPrefillPrice",
    "tokenStatsCachePrice",
    "tokenStatsDecodePrice"
  ]);
  const hasTokenStatsSitePatterns = Object.prototype.hasOwnProperty.call(storedSync, "tokenStatsSitePatternsText");
  const tokenStatsSitePatternsText = hasTokenStatsSitePatterns
    ? String(storedSync.tokenStatsSitePatternsText || "")
    : DEFAULT_SETTINGS.tokenStatsSitePatternsText;

  return {
    tokenStatsSitePatternsText,
    tokenStatsPrefillPrice: normalizeTokenStatsPrice(storedSync.tokenStatsPrefillPrice),
    tokenStatsCachePrice: normalizeTokenStatsPrice(storedSync.tokenStatsCachePrice),
    tokenStatsDecodePrice: normalizeTokenStatsPrice(storedSync.tokenStatsDecodePrice)
  };
}

// ─── Token stats watcher ─────────────────────────────────────────────────────

const TOKEN_STATS_INLINE_CLASS = "cost-calculator-badge";
const TOKEN_STATS_MAX_ENTRIES = 200;
const TOKEN_STATS_PRUNE_INTERVAL_MS = 30000;

let tokenStatsObserver = null;
let tokenStatsPruneTimer = 0;
const tokenStatsEntries = new Map();

function usesTokenStatsWatcher(settings) {
  return parseSitePatternLines(settings && settings.tokenStatsSitePatternsText).some((pattern) => {
    return doesHostnameMatchSitePattern(location.hostname, pattern);
  });
}

function parseTokenCount(rawValue, kiloSuffix) {
  const value = parseFloat(rawValue);
  if (!Number.isFinite(value)) {
    return null;
  }
  return Math.round(kiloSuffix ? value * 1000 : value);
}

function extractTokenStats(text) {
  const content = String(text || "");
  const prefillMatch = content.match(/(\d+(?:\.\d+)?)\s*(k)?\s*prefill/i);
  const cachedMatch = content.match(/(\d+(?:\.\d+)?)\s*(k)?\s*cach(?:ed|e)/i);
  const decodeMatch = content.match(/(\d+(?:\.\d+)?)\s*(k)?\s*decode/i);
  if (!prefillMatch || !decodeMatch) {
    return null;
  }
  const durationMatch = content.match(/(\d+(?:\.\d+)?)\s*s\b/i);
  return {
    prefill: parseTokenCount(prefillMatch[1], prefillMatch[2]),
    cached: cachedMatch ? parseTokenCount(cachedMatch[1], cachedMatch[2]) : null,
    decode: parseTokenCount(decodeMatch[1], decodeMatch[2]),
    duration: durationMatch ? parseFloat(durationMatch[1]) : null
  };
}

function isTokenStatsUiNode(node) {
  return node instanceof HTMLElement && Boolean(node.closest("." + TOKEN_STATS_INLINE_CLASS));
}

function findTokenStatsHostElement(textNode) {
  let element = textNode.parentElement;
  let depth = 0;
  while (element && depth < 8) {
    if (element.classList && element.classList.contains(TOKEN_STATS_INLINE_CLASS)) {
      return null;
    }
    const text = element.textContent || "";
    if (/prefill/i.test(text) && /decode/i.test(text)) {
      return element;
    }
    element = element.parentElement;
    depth += 1;
  }
  return null;
}

function recordTokenStatsTextNode(textNode) {
  const content = String(textNode.nodeValue || "");
  if (!/prefill/i.test(content)) {
    return false;
  }
  if (textNode.parentElement && textNode.parentElement.closest("." + TOKEN_STATS_INLINE_CLASS)) {
    return false;
  }

  const hostElement = findTokenStatsHostElement(textNode);
  if (!hostElement) {
    return false;
  }

  const stats = extractTokenStats(hostElement.textContent);
  if (!stats) {
    return false;
  }

  const existing = tokenStatsEntries.get(hostElement);
  if (
    existing &&
    existing.stats.prefill === stats.prefill &&
    existing.stats.cached === stats.cached &&
    existing.stats.decode === stats.decode &&
    existing.stats.duration === stats.duration
  ) {
    return false;
  }

  const badge = existing ? existing.badge : createTokenStatsBadge(hostElement);
  if (!badge) {
    return false;
  }
  badge.textContent = formatTokenStatsBadgeText(stats);
  tokenStatsEntries.set(hostElement, { stats, badge });

  while (tokenStatsEntries.size > TOKEN_STATS_MAX_ENTRIES) {
    const oldestKey = tokenStatsEntries.keys().next().value;
    const oldest = tokenStatsEntries.get(oldestKey);
    if (oldest && oldest.badge) {
      oldest.badge.remove();
    }
    tokenStatsEntries.delete(oldestKey);
  }
  return true;
}

function createTokenStatsBadge(hostElement) {
  if (!hostElement.parentElement) {
    return null;
  }
  const badge = document.createElement("span");
  badge.className = TOKEN_STATS_INLINE_CLASS;
  hostElement.insertAdjacentElement("afterend", badge);
  return badge;
}

function formatTokenStatsBadgeText(stats) {
  return "¥ " + formatTokenStatsCost(computeTokenStatsCost(stats));
}

function normalizeTokenStatsPrice(value) {
  const price = typeof value === "number" ? value : parseFloat(value);
  if (!Number.isFinite(price) || price < 0) {
    return 0;
  }
  return price;
}

function computeTokenStatsCost(stats) {
  return (
    (currentSettings.tokenStatsPrefillPrice * (stats.prefill || 0) +
      currentSettings.tokenStatsCachePrice * (stats.cached || 0) +
      currentSettings.tokenStatsDecodePrice * (stats.decode || 0)) /
    1000000
  );
}

function formatTokenStatsCost(cost) {
  if (!Number.isFinite(cost) || cost === 0) {
    return "0";
  }
  return String(Number(cost.toPrecision(3)));
}

function refreshTokenStatsBadges() {
  for (const entry of tokenStatsEntries.values()) {
    if (entry.badge && entry.stats) {
      entry.badge.textContent = formatTokenStatsBadgeText(entry.stats);
    }
  }
}

function scanForTokenStats(root) {
  if (!root) {
    return false;
  }

  if (root instanceof Text) {
    return recordTokenStatsTextNode(root);
  }

  if (!(root instanceof HTMLElement) && !(root instanceof Document)) {
    return false;
  }
  if (isTokenStatsUiNode(root)) {
    return false;
  }

  let changed = false;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    if (recordTokenStatsTextNode(node)) {
      changed = true;
    }
    node = walker.nextNode();
  }
  return changed;
}

function removeTokenStatsEntry(hostElement) {
  const entry = tokenStatsEntries.get(hostElement);
  if (entry && entry.badge) {
    entry.badge.remove();
  }
  tokenStatsEntries.delete(hostElement);
}

function pruneTokenStatsEntries() {
  for (const element of Array.from(tokenStatsEntries.keys())) {
    if (!element.isConnected) {
      removeTokenStatsEntry(element);
    }
  }
}

function syncTokenStatsWatcher() {
  if (usesTokenStatsWatcher(currentSettings)) {
    startTokenStatsObserver();
    if (document.body) {
      scanForTokenStats(document.body);
    }
    return;
  }

  if (tokenStatsObserver) {
    tokenStatsObserver.disconnect();
    tokenStatsObserver = null;
  }
  if (tokenStatsPruneTimer) {
    window.clearInterval(tokenStatsPruneTimer);
    tokenStatsPruneTimer = 0;
  }
  for (const element of Array.from(tokenStatsEntries.keys())) {
    removeTokenStatsEntry(element);
  }
}

function startTokenStatsObserver() {
  if (tokenStatsObserver || !document.body) {
    return;
  }

  tokenStatsObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === "characterData") {
        if (mutation.target instanceof Text && !isTokenStatsUiNode(mutation.target.parentElement)) {
          scanForTokenStats(mutation.target);
        }
        continue;
      }

      for (const node of mutation.addedNodes) {
        if (node instanceof Text) {
          if (!isTokenStatsUiNode(node.parentElement)) {
            scanForTokenStats(node);
          }
          continue;
        }
        if (!(node instanceof HTMLElement) || isTokenStatsUiNode(node)) {
          continue;
        }
        scanForTokenStats(node);
      }
    }
  });

  tokenStatsObserver.observe(document.body, {
    childList: true,
    characterData: true,
    subtree: true
  });

  if (!tokenStatsPruneTimer) {
    tokenStatsPruneTimer = window.setInterval(pruneTokenStatsEntries, TOKEN_STATS_PRUNE_INTERVAL_MS);
  }
}

// ─── Site pattern helpers ────────────────────────────────────────────────────

function parseSitePatternLines(text) {
  return String(text || "")
    .split("\n")
    .map(normalizeSitePattern)
    .filter(Boolean);
}

function normalizeSitePattern(pattern) {
  let normalized = String(pattern || "").trim().toLowerCase();
  if (!normalized) {
    return "";
  }

  normalized = normalized.replace(/^https?:\/\//, "");
  normalized = normalized.split("/")[0] || "";
  normalized = normalized.split(":")[0] || "";
  return normalized;
}

function doesHostnameMatchSitePattern(rawHostname, pattern) {
  const hostname = normalizeSitePattern(rawHostname);
  const normalizedPattern = normalizeSitePattern(pattern);
  if (!hostname || !normalizedPattern) {
    return false;
  }

  if (normalizedPattern === "*") {
    return true;
  }

  if (normalizedPattern.startsWith("*.")) {
    const suffix = normalizedPattern.slice(2);
    return hostname === suffix || hostname.endsWith("." + suffix);
  }

  const escaped = normalizedPattern.replace(/[|\\{}()[\]^$+?.]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp("^" + escaped + "$", "i").test(hostname);
}
