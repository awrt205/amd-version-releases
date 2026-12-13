// Native DOM Self-Check for Antigravity UI Surfaces (AMD+ Multi-Provider AI)
// Verifies expected Antigravity DOM anchors per surface before injection so an
// upstream Antigravity UI change cleanly pauses only the affected surface
// instead of injecting broken nodes or looping MutationObserver.

const API_KEY_LABELS = new Set([
  "Gemini API Key",
  "Khóa Gemini API",
  "Gemini API key"
]);

const NATIVE_MODEL_HINTS = ["Gemini", "Claude", "Orchestrator", "Opus", "Sonnet"];

const USAGE_HEADING_HINTS = [
  "Mô hình Gemini",
  "Gemini models",
  "Mô hình Claude",
  "Claude models",
  "Claude and GPT",
  "Claude và GPT"
];

const USAGE_LIMIT_HINTS = [
  "Mức sử dụng",
  "Usage",
  "Hạn mức tuần",
  "Weekly limit",
  "Hạn mức 5 giờ",
  "5-hour limit",
  "Còn ",
  "% left"
];

const NATIVE_API_KEYS_SCREEN_HINTS = [
  "Khóa Gemini API",
  "Gemini API Key",
  "Gemini API key",
  "Khóa Google AI Studio",
  "Google AI Studio",
  "API Keys Configuration"
];

function safeText(node) {
  return String(node && node.textContent ? node.textContent : "").replace(/\s+/g, " ").trim();
}

function hasAnyHint(text, hints) {
  for (let i = 0; i < hints.length; i += 1) {
    if (text.includes(hints[i])) return true;
  }
  return false;
}

export function isUsagePopoverText(text) {
  if (!text) return false;
  return hasAnyHint(text, USAGE_HEADING_HINTS) && hasAnyHint(text, USAGE_LIMIT_HINTS);
}

function readRect(el) {
  if (!el || typeof el.getBoundingClientRect !== "function") return null;
  try {
    const r = el.getBoundingClientRect();
    if (!r || (r.width === 0 && r.height === 0)) return null;
    return r;
  } catch {
    return null;
  }
}

function pushInnermost(list, node) {
  for (let i = 0; i < list.length; i += 1) {
    const existing = list[i];
    if (existing === node) return;
    if (typeof existing.contains === "function" && existing.contains(node)) {
      list[i] = node;
      return;
    }
    if (typeof node.contains === "function" && node.contains(existing)) {
      return;
    }
  }
  list.push(node);
}

export function findApiKeysAnchor(root) {
    if (!root || typeof root.querySelectorAll !== "function") return null;
    const modal =
      typeof root.querySelector === "function"
        ? root.querySelector(".settings-modal-container") || root.body || root
        : root;
    if (!modal || typeof modal.querySelectorAll !== "function") return null;
    const nodes = modal.querySelectorAll("span, div, label, p");
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!node || (node.children && node.children.length > 0)) continue;
      const text = safeText(node);
      if (!API_KEY_LABELS.has(text)) continue;
      const container =
        typeof node.closest === "function"
          ? node.closest(".rounded-xl, [class*='rounded-xl'], [class*='border']")
          : node.parentElement;
      if (!container || !container.parentElement) continue;
      if (typeof container.closest === "function" && container.closest("[data-bettergravity-screen]")) {
        continue;
      }
      return { modal, anchorCard: container };
    }
    return null;
  }

const SLASH_MENU_COMMAND_HINTS = [
  "goal",
  "compact",
  "schedule",
  "browser",
  "plan",
  "grill-me",
  "teamwork",
  "learn",
  "teamswarm"
];

function isSlashOrMentionMenu(el, text) {
  if (!el || typeof el.matches !== "function") return false;
  if (
    el.matches('[data-mention-menu], [data-testid="slash-command-menu"], [data-testid="mention-menu"], .amd-tw-popover, [data-amd-tw-ui]') ||
    (typeof el.closest === "function" &&
      Boolean(
        el.closest(
          '[data-mention-menu], [data-testid="slash-command-menu"], [data-testid="mention-menu"], .amd-tw-popover, [data-amd-tw-ui]'
        )
      ))
  ) {
    return true;
  }
  if (
    typeof el.querySelector === "function" &&
    Boolean(el.querySelector('[data-mention-menu], [data-teamswarm-option], .amd-ts-native-slash-opt'))
  ) {
    return true;
  }
  if (el.matches('[data-testid="model-selector-panel"]')) return false;
  if (text && (text.includes("Xem mức sử dụng") || text.includes("View usage"))) return false;
  // Loại trừ menu slash command dựa theo các lệnh gốc (tránh bị nhận nhầm khi mô tả skill nhắc tên Gemini/Claude/Groq)
  if (typeof el.querySelectorAll === "function") {
    const opts = el.querySelectorAll('[role="option"], [role="menuitem"], button');
    let slashHits = 0;
    for (let i = 0; i < opts.length; i += 1) {
      const firstWord = safeText(opts[i]).split(/\s+/)[0].replace(/^\//, "").toLowerCase();
      if (SLASH_MENU_COMMAND_HINTS.includes(firstWord)) {
        slashHits += 1;
        if (slashHits >= 2) return true;
      }
    }
  }
  return false;
}

function countNativeModelItemRows(el) {
  if (!el || typeof el.querySelectorAll !== "function") return 0;
  const rows = el.querySelectorAll('[role="menuitem"], [role="option"], button');
  let count = 0;
  for (let i = 0; i < rows.length; i += 1) {
    const t = safeText(rows[i]);
    if (!t || t.length > 120) continue;
    if (
      t.startsWith("Gemini ") ||
      t.startsWith("Claude ") ||
      t.startsWith("Orchestrator") ||
      t.includes("· Active")
    ) {
      count += 1;
    }
  }
  return count;
}

export function findModelPickerPopups(root) {
    if (!root || typeof root.querySelectorAll !== "function") return [];
    const selectors = [
      '[data-testid="model-selector-panel"]',
      "[data-base-ui-popup]",
      '[role="menu"]',
      '[role="listbox"]',
      "[data-radix-popper-content-wrapper]",
      "[data-floating-ui-portal]",
      'div[class*="rounded-xl"][class*="border"]',
      'div[class*="rounded-lg"][class*="shadow"]'
    ];
    const candidates = root.querySelectorAll(selectors.join(", "));
    const out = [];
    for (let i = 0; i < candidates.length; i += 1) {
      const el = candidates[i];
      if (!el) continue;
      if (el.id === "amd-ai-providers-effort-popover") continue;
      if (
        typeof el.closest === "function" &&
        (el.closest("[data-bettergravity-screen]") || el.closest(".settings-modal-container"))
      ) {
        continue;
      }
      const text = safeText(el);
      if (!text || text.length < 15 || text.length > 12000) continue;
      if (isSlashOrMentionMenu(el, text)) continue;
      if (isUsagePopoverText(text) || hasAnyHint(text, USAGE_HEADING_HINTS)) continue;
      const rect = readRect(el);
      if (rect && (rect.width < 180 || rect.width > 560 || rect.height < 80 || rect.height > 860)) {
        continue;
      }
      const isExplicitPanel =
        typeof el.matches === "function" && el.matches('[data-testid="model-selector-panel"]');
      const hasUsageRow = text.includes("Xem mức sử dụng") || text.includes("View usage");
      const hasActiveSlot = text.includes("· Active");
      const modelRows = countNativeModelItemRows(el);
      const looksLikePicker =
        isExplicitPanel ||
        modelRows >= 2 ||
        (modelRows >= 1 && (hasUsageRow || hasActiveSlot));
      if (looksLikePicker) {
        pushInnermost(out, el);
      }
    }
    return out;
  }

export function findUsagePopovers(root) {
    if (!root || typeof root.querySelectorAll !== "function") return [];
    const selectors = [
      "[data-base-ui-popup]",
      '[role="dialog"]',
      '[role="menu"]',
      "[data-radix-popper-content-wrapper]",
      "[data-floating-ui-portal]",
      '[class*="popover"]',
      '[class*="Popover"]',
      'div[class*="rounded-xl"][class*="border"]',
      'div[class*="rounded-lg"][class*="shadow"]'
    ];
    const candidates = root.querySelectorAll(selectors.join(", "));
    const out = [];
    for (let i = 0; i < candidates.length; i += 1) {
      const el = candidates[i];
      if (!el) continue;
      if (el.id === "amd-ai-providers-effort-popover") continue;
      // NEVER inject usage popover blocks into the Settings modal or AMD+ screens!
      if (
        typeof el.closest === "function" &&
        (el.closest(".settings-modal-container") || el.closest("[data-bettergravity-screen]"))
      ) {
        continue;
      }
      // Exclude the outer Model Picker panel itself, but NEVER via closest() because
      // Base UI renders the "Mức sử dụng" submenu inside the model picker DOM subtree.
      if (
        (typeof el.matches === "function" && el.matches('[data-testid="model-selector-panel"]')) ||
        (typeof el.querySelector === "function" && el.querySelector('[data-testid="model-selector-panel"]'))
      ) {
        continue;
      }
      const text = safeText(el);
      if (!text || text.length < 30 || text.length > 4500) continue;
      if (!isUsagePopoverText(text)) continue;
      const rect = readRect(el);
      if (rect && (rect.width < 180 || rect.width > 560 || rect.height < 80 || rect.height > 820)) {
        continue;
      }
      pushInnermost(out, el);
    }
    return out;
  }

export function findSettingsModelsQuotaHost(root) {
    if (!root || typeof root.querySelector !== "function") return null;
    const modal = root.querySelector(".settings-modal-container");
    if (!modal || typeof modal.querySelectorAll !== "function") return null;
    // Skip if an AMD+ custom screen is currently visible on top
    const screens = modal.querySelectorAll("[data-bettergravity-screen]");
    for (let i = 0; i < screens.length; i += 1) {
      const sc = screens[i];
      if (sc && sc.style && sc.style.display === "block") return null;
    }
    const text = safeText(modal);
    const hasQuotaRows =
      text.includes("Hạn mức tuần còn lại") ||
      text.includes("Weekly limit remaining") ||
      text.includes("Hạn mức 5 giờ còn lại") ||
      text.includes("5-hour limit remaining");
    if (!hasQuotaRows) return null;
    return { modal };
  }

export function createNativeSelfCheck(options) {
    const opts = options || {};
    const maxFailures = typeof opts.maxFailures === "number" && opts.maxFailures > 0 ? opts.maxFailures : 3;
    const logWarn = typeof opts.warn === "function" ? opts.warn : () => {};

    const state = {
      apiKeysScreen: { ok: true, failures: 0, reason: "" },
      modelPicker: { ok: true, failures: 0, reason: "" },
      chatTrigger: { ok: true, failures: 0, reason: "" },
      usagePopover: { ok: true, failures: 0, reason: "" }
    };

    function recordFailure(surface, reason) {
      const slot = state[surface];
      if (!slot) return false;
      slot.failures += 1;
      slot.reason = String(reason || "DOM structure mismatch");
      if (slot.failures >= maxFailures && slot.ok) {
        slot.ok = false;
        logWarn(`[ai-providers] nativeSelfCheck paused surface "${surface}": ${slot.reason}`);
      }
      return slot.ok;
    }

    function recordSuccess(surface) {
      const slot = state[surface];
      if (!slot) return;
      slot.failures = 0;
      slot.reason = "";
      slot.ok = true;
    }

    function checkSurface(surface, root) {
      const slot = state[surface];
      if (!slot) return { ok: false, reason: "unknown surface" };
      if (!root || typeof root.querySelectorAll !== "function") {
        recordFailure(surface, "Document root unavailable");
        return { ok: false, reason: slot.reason };
      }

      if (surface === "apiKeysScreen") {
        const modal = typeof root.querySelector === "function" ? root.querySelector(".settings-modal-container") : null;
        if (!modal) return { ok: true, present: false };
        // Always auto-recover if the native Gemini API Key card anchor is present
        const hit = findApiKeysAnchor(root);
        if (hit) {
          recordSuccess(surface);
          return { ok: true, present: true, anchor: hit };
        }
        if (!slot.ok) return { ok: false, reason: slot.reason };
        // Do not mistake an AMD+ screen (e.g. "Nhà cung cấp AI" with a "Khóa API" tab)
        // for Antigravity's native Models -> API Keys section.
        const customScreens = modal.querySelectorAll("[data-bettergravity-screen]");
        for (let i = 0; i < customScreens.length; i += 1) {
          if (customScreens[i]?.style?.display === "block") {
            return { ok: true, present: false };
          }
        }
        const text = safeText(modal);
        const looksLikeNativeApiKeysTab = hasAnyHint(text, NATIVE_API_KEYS_SCREEN_HINTS);
        if (looksLikeNativeApiKeysTab) {
          recordFailure(surface, "Settings API Keys tab detected but native Gemini API Key card anchor not found");
          return { ok: slot.ok, present: false, reason: slot.reason };
        }
        return { ok: true, present: false };
      }

      if (!slot.ok) return { ok: false, reason: slot.reason };

      if (surface === "modelPicker") {
        const popups = findModelPickerPopups(root);
        if (popups.length > 0) recordSuccess(surface);
        return { ok: true, present: popups.length > 0, popups };
      }

      if (surface === "usagePopover") {
        const popovers = findUsagePopovers(root);
        if (popovers.length > 0) recordSuccess(surface);
        return { ok: true, present: popovers.length > 0, popovers };
      }

      if (surface === "chatTrigger") {
        const buttons = root.querySelectorAll('button, [role="button"]');
        if (!buttons) {
          recordFailure(surface, "Button query failed");
          return { ok: slot.ok, present: false, reason: slot.reason };
        }
        recordSuccess(surface);
        return { ok: true, present: buttons.length > 0 };
      }

      return { ok: true, present: false };
    }

    function reset(surface) {
      if (surface && state[surface]) {
        state[surface] = { ok: true, failures: 0, reason: "" };
        return;
      }
      for (const key of Object.keys(state)) {
        state[key] = { ok: true, failures: 0, reason: "" };
      }
    }

    function snapshot() {
      const out = {};
      for (const key of Object.keys(state)) {
        out[key] = { ...state[key] };
      }
      return out;
    }

  return {
    checkSurface,
    recordFailure,
    recordSuccess,
    reset,
    snapshot,
    findApiKeysAnchor,
    findModelPickerPopups,
    findUsagePopovers,
    findSettingsModelsQuotaHost
  };
}
