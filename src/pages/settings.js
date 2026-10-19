// Settings page (settings.html). Manages the token stats site patterns and
// the prefill / cache / decode prices used to compute total_cost badges.

// ─── Constants & defaults ────────────────────────────────────────────────────

const DEFAULT_TOKEN_STATS_SITE_PATTERNS_TEXT = [
  "*.kimi.com",
  "*.kimi.team"
].join("\n");

document.addEventListener("DOMContentLoaded", () => {
  const tokenStatsSitePatterns = document.querySelector("#tokenStatsSitePatterns");
  const tokenStatsPrefillPrice = document.querySelector("#tokenStatsPrefillPrice");
  const tokenStatsCachePrice = document.querySelector("#tokenStatsCachePrice");
  const tokenStatsDecodePrice = document.querySelector("#tokenStatsDecodePrice");
  const saveTokenStatsSitePatternsButton = document.querySelector("#saveTokenStatsSitePatterns");
  const resetTokenStatsSitePatternsButton = document.querySelector("#resetTokenStatsSitePatterns");
  const tokenStatsSitePatternsStatus = document.querySelector("#tokenStatsSitePatternsStatus");

  initializeTokenStatsSitePatternsSection();

  async function initializeTokenStatsSitePatternsSection() {
    if (!tokenStatsSitePatterns || !saveTokenStatsSitePatternsButton || !resetTokenStatsSitePatternsButton || !tokenStatsSitePatternsStatus) {
      return;
    }

    const settings = await chrome.storage.sync.get([
      "tokenStatsSitePatternsText",
      "tokenStatsPrefillPrice",
      "tokenStatsCachePrice",
      "tokenStatsDecodePrice"
    ]);
    const hasTokenStatsSitePatterns = Object.prototype.hasOwnProperty.call(settings, "tokenStatsSitePatternsText");
    tokenStatsSitePatterns.value = normalizeSitePatternsText(
      hasTokenStatsSitePatterns ? settings.tokenStatsSitePatternsText : DEFAULT_TOKEN_STATS_SITE_PATTERNS_TEXT
    );
    tokenStatsPrefillPrice.value = formatTokenStatsPriceInput(settings.tokenStatsPrefillPrice);
    tokenStatsCachePrice.value = formatTokenStatsPriceInput(settings.tokenStatsCachePrice);
    tokenStatsDecodePrice.value = formatTokenStatsPriceInput(settings.tokenStatsDecodePrice);

    saveTokenStatsSitePatternsButton.addEventListener("click", async () => {
      const normalizedText = normalizeSitePatternsText(tokenStatsSitePatterns.value);
      const prefillPrice = normalizeTokenStatsPriceInput(tokenStatsPrefillPrice.value);
      const cachePrice = normalizeTokenStatsPriceInput(tokenStatsCachePrice.value);
      const decodePrice = normalizeTokenStatsPriceInput(tokenStatsDecodePrice.value);
      await chrome.storage.sync.set({
        tokenStatsSitePatternsText: normalizedText,
        tokenStatsPrefillPrice: prefillPrice,
        tokenStatsCachePrice: cachePrice,
        tokenStatsDecodePrice: decodePrice
      });
      tokenStatsSitePatterns.value = normalizedText;
      tokenStatsPrefillPrice.value = formatTokenStatsPriceInput(prefillPrice);
      tokenStatsCachePrice.value = formatTokenStatsPriceInput(cachePrice);
      tokenStatsDecodePrice.value = formatTokenStatsPriceInput(decodePrice);
      flashTokenStatsSitePatternsStatus("已保存");
    });

    resetTokenStatsSitePatternsButton.addEventListener("click", async () => {
      await chrome.storage.sync.set({
        tokenStatsSitePatternsText: "",
        tokenStatsPrefillPrice: 0,
        tokenStatsCachePrice: 0,
        tokenStatsDecodePrice: 0
      });
      tokenStatsSitePatterns.value = "";
      tokenStatsPrefillPrice.value = "";
      tokenStatsCachePrice.value = "";
      tokenStatsDecodePrice.value = "";
      flashTokenStatsSitePatternsStatus("已清空");
    });
  }

  function flashTokenStatsSitePatternsStatus(text) {
    tokenStatsSitePatternsStatus.textContent = text;
    window.setTimeout(() => {
      if (tokenStatsSitePatternsStatus.textContent === text) {
        tokenStatsSitePatternsStatus.textContent = "";
      }
    }, 1600);
  }
});

function normalizeSitePatternsText(text) {
  return String(text || "")
    .split("\n")
    .map(normalizeSitePattern)
    .filter(Boolean)
    .filter((line, index, lines) => lines.indexOf(line) === index)
    .join("\n");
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

function formatTokenStatsPriceInput(value) {
  const price = normalizeTokenStatsPriceInput(value);
  return price > 0 ? String(price) : "";
}

function normalizeTokenStatsPriceInput(value) {
  const price = typeof value === "number" ? value : parseFloat(value);
  if (!Number.isFinite(price) || price < 0) {
    return 0;
  }
  return price;
}
