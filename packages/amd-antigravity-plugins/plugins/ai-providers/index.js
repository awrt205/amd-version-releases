"use strict";
(() => {
  // packages/amd-antigravity-plugins/plugins/ai-providers/native-self-check.js
  var API_KEY_LABELS = /* @__PURE__ */ new Set([
    "Gemini API Key",
    "Kh\xF3a Gemini API",
    "Gemini API key"
  ]);
  var USAGE_HEADING_HINTS = [
    "M\xF4 h\xECnh Gemini",
    "Gemini models",
    "M\xF4 h\xECnh Claude",
    "Claude models",
    "Claude and GPT",
    "Claude v\xE0 GPT"
  ];
  var USAGE_LIMIT_HINTS = [
    "M\u1EE9c s\u1EED d\u1EE5ng",
    "Usage",
    "H\u1EA1n m\u1EE9c tu\u1EA7n",
    "Weekly limit",
    "H\u1EA1n m\u1EE9c 5 gi\u1EDD",
    "5-hour limit",
    "C\xF2n ",
    "% left"
  ];
  var NATIVE_API_KEYS_SCREEN_HINTS = [
    "Kh\xF3a Gemini API",
    "Gemini API Key",
    "Gemini API key",
    "Kh\xF3a Google AI Studio",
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
  function isUsagePopoverText(text) {
    if (!text) return false;
    return hasAnyHint(text, USAGE_HEADING_HINTS) && hasAnyHint(text, USAGE_LIMIT_HINTS);
  }
  function readRect(el) {
    if (!el || typeof el.getBoundingClientRect !== "function") return null;
    try {
      const r = el.getBoundingClientRect();
      if (!r || r.width === 0 && r.height === 0) return null;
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
  function findApiKeysAnchor(root) {
    if (!root || typeof root.querySelectorAll !== "function") return null;
    const modal = typeof root.querySelector === "function" ? root.querySelector(".settings-modal-container") || root.body || root : root;
    if (!modal || typeof modal.querySelectorAll !== "function") return null;
    const nodes = modal.querySelectorAll("span, div, label, p");
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!node || node.children && node.children.length > 0) continue;
      const text = safeText(node);
      if (!API_KEY_LABELS.has(text)) continue;
      const container = typeof node.closest === "function" ? node.closest(".rounded-xl, [class*='rounded-xl'], [class*='border']") : node.parentElement;
      if (!container || !container.parentElement) continue;
      if (typeof container.closest === "function" && container.closest("[data-bettergravity-screen]")) {
        continue;
      }
      return { modal, anchorCard: container };
    }
    return null;
  }
  var SLASH_MENU_COMMAND_HINTS = [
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
    if (el.matches('[data-mention-menu], [data-testid="slash-command-menu"], [data-testid="mention-menu"], .amd-tw-popover, [data-amd-tw-ui]') || typeof el.closest === "function" && Boolean(
      el.closest(
        '[data-mention-menu], [data-testid="slash-command-menu"], [data-testid="mention-menu"], .amd-tw-popover, [data-amd-tw-ui]'
      )
    )) {
      return true;
    }
    if (typeof el.querySelector === "function" && Boolean(el.querySelector("[data-mention-menu], [data-teamswarm-option], .amd-ts-native-slash-opt"))) {
      return true;
    }
    if (el.matches('[data-testid="model-selector-panel"]')) return false;
    if (text && (text.includes("Xem m\u1EE9c s\u1EED d\u1EE5ng") || text.includes("View usage"))) return false;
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
      if (t.startsWith("Gemini ") || t.startsWith("Claude ") || t.startsWith("Orchestrator") || t.includes("\xB7 Active")) {
        count += 1;
      }
    }
    return count;
  }
  function findModelPickerPopups(root) {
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
      if (typeof el.closest === "function" && (el.closest("[data-bettergravity-screen]") || el.closest(".settings-modal-container"))) {
        continue;
      }
      const text = safeText(el);
      if (!text || text.length < 15 || text.length > 12e3) continue;
      if (isSlashOrMentionMenu(el, text)) continue;
      if (isUsagePopoverText(text) || hasAnyHint(text, USAGE_HEADING_HINTS)) continue;
      const rect = readRect(el);
      if (rect && (rect.width < 180 || rect.width > 560 || rect.height < 80 || rect.height > 860)) {
        continue;
      }
      const isExplicitPanel = typeof el.matches === "function" && el.matches('[data-testid="model-selector-panel"]');
      const hasUsageRow = text.includes("Xem m\u1EE9c s\u1EED d\u1EE5ng") || text.includes("View usage");
      const hasActiveSlot = text.includes("\xB7 Active");
      const modelRows = countNativeModelItemRows(el);
      const looksLikePicker = isExplicitPanel || modelRows >= 2 || modelRows >= 1 && (hasUsageRow || hasActiveSlot);
      if (looksLikePicker) {
        pushInnermost(out, el);
      }
    }
    return out;
  }
  function findUsagePopovers(root) {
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
      if (typeof el.closest === "function" && (el.closest(".settings-modal-container") || el.closest("[data-bettergravity-screen]"))) {
        continue;
      }
      if (typeof el.matches === "function" && el.matches('[data-testid="model-selector-panel"]') || typeof el.querySelector === "function" && el.querySelector('[data-testid="model-selector-panel"]')) {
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
  function findSettingsModelsQuotaHost(root) {
    if (!root || typeof root.querySelector !== "function") return null;
    const modal = root.querySelector(".settings-modal-container");
    if (!modal || typeof modal.querySelectorAll !== "function") return null;
    const screens = modal.querySelectorAll("[data-bettergravity-screen]");
    for (let i = 0; i < screens.length; i += 1) {
      const sc = screens[i];
      if (sc && sc.style && sc.style.display === "block") return null;
    }
    const text = safeText(modal);
    const hasQuotaRows = text.includes("H\u1EA1n m\u1EE9c tu\u1EA7n c\xF2n l\u1EA1i") || text.includes("Weekly limit remaining") || text.includes("H\u1EA1n m\u1EE9c 5 gi\u1EDD c\xF2n l\u1EA1i") || text.includes("5-hour limit remaining");
    if (!hasQuotaRows) return null;
    return { modal };
  }
  function createNativeSelfCheck(options) {
    const opts = options || {};
    const maxFailures = typeof opts.maxFailures === "number" && opts.maxFailures > 0 ? opts.maxFailures : 3;
    const logWarn = typeof opts.warn === "function" ? opts.warn : () => {
    };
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
        const hit = findApiKeysAnchor(root);
        if (hit) {
          recordSuccess(surface);
          return { ok: true, present: true, anchor: hit };
        }
        if (!slot.ok) return { ok: false, reason: slot.reason };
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

  // packages/amd-antigravity-plugins/plugins/ai-providers/providers.icons.json
  var providers_icons_default = {
    schemaVersion: 1,
    generatedAt: "2026-12-11T21:46:27.788Z",
    icons: {
      groq: {
        color64: "data:image/png;base64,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",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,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",
        source: "https://groq.com (existing verified transparent 64x64 PNG)",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "5ec1f44c03e650744cffa413fbcc3ef088185b773decaa9d1e991b675a428ca4",
        bytes64: 2754,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.938,
          ok: true
        }
      },
      openai: {
        color64: "data:image/png;base64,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",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAADs0lEQVR42u2bS2xMYRTHf1P6IFpFS1AkFggiElQEabopEalESuJRK8HOK0EECzYshIVIiAQVb8GGeqR005eNRKJ0QTyisfB+NKXa437JadLU1Nw7987MvXf6T24y6czc+c6/533OjYgI6YwM0hz9BKQ7AQOTQHApMApYDmTr3zuA68A7oAloSxUBkQQ5wcGWUDuAFcCU/2haJ/AauAgcBj4HnYAcYBlwRl87wVfgAHAC+BFEAox6nwTWubxPo5qLMYtZFikDgCzVonb9jDGbb34joAqo9OhercBvYII5Y5T3XykJp4G7rn7JEODyyhKRKkkNOkWkQUTKRCQjnvN7oQGVavOpDKnGXI5bTnVvDzNJigkUAs1AgU/C+gVgTTIToc0+Et5gNXAOyEyWBrwFinyW3HWoWV5ONAELgFoNU37DR2A68D4RJpCvGd4enwpvMMJKrLZ6rQF5wFpguxXzJwagzvmkTrrLCw2YDFy1HN6xgAhvMAwo96IaLNXKLT9gla7JIMe79QFzrGruUgCF70aFGwJygSNWhjUywP2OAjcE7APmp2tLbLTdMBJWAtb7OMY7QVM8BBjBV4XkH/wkHgKKAxTrY2EnsNApAbk9urdBh+lGnwKGOyFgXMj83CTtE9gmoDCEzr4MWGSXgPYQEhDR6tUWAc9DGvLnRnOI0Qj4pRObsMG0yUrsENCk46qwakFMAkyLuYY0QV+p8NFYnZSwE9Cs7eW0JcBgV4gjgi0CTEt5d0jzAlsEGNwANobIHzz7J0Oy0RbvnstnBlz4Lk2Ja5xogMG8kDRHHkcL73YImBGCbTKj5ofi8QFhQQNwLV4C/gRc+A/ABtWCuAioC3Bx9F2Xtp72WSfbHI62B7BNZs68NFZdY9cH3AyQ4MZkb1lnnmmnqAsbAfd0pmFmgi12vmDXBIZaSUQ9MNWngrdoktPq1Gnb1QCzxnpQu0V+xG3gTTwRy0kecB6470PhTYSqjvfLTpekhgB3fDY1rndzHqeZoNniXgw88FGBsz+R5XBfJFTofn+qEySzovvQzQ3cLkqW6CJFSQoqxjr1/G2pJKAbZilxia6qZmvYNFtaX/QyUeQKsA0Y68HvPdIR/kv3daL7dfnel1lbHyMixSJSJCKRHu9NE5FalyvyZ0Ukz6vzJoKAWNcgEdkiIj8dCN0lIi9EpFxEcrw8TySFT46aZ4o2ASt14br3WL5DJ1TN+hxRdV8lrR98gFuYBYbZUaq5Rn10JmGI9D87nOboJyDdCfgLatlAsQdwzOwAAAAASUVORK5CYII=",
        source: "https://openai.com/apple-icon.png?apple-icon.3o0tf8iy4mx7y.png",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "0886657a478d5a35f13c2468413b6de1d3903dbac230e26d8a5c6601b08cee21",
        bytes64: 3460,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.875,
          ok: true
        }
      },
      xai: {
        color64: "data:image/png;base64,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",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAD10lEQVR42u2aSYhVVxCGv3ZoxQF9OI8kCkJwArOKQQMaW3FYJKgo2AjZZBEILkQQceNWswhkIWQhwWwkQZKgBEQXCU4ogu0IibZoOzbRdBRbW4K/90A1XB7v3nvuG3s4BUWfyzunzj3/rVP1V9FNkhjMMoRBLgGAAEAAIAAQAAgABAACAAGAAEAAIAAQAAgADEyZA+wFHgOHi38cNgAPvApYAEy35/HAB8CYUpMHAgCTgCZTJ58C64D59vwW6AFeAv8VL24aAC2xR8BYYHTC7/eB36Prvs/G/doDPgS22FcfGnPx4nN0AHts7L78Q+BZf7wCBfu6BXteBmwGZsQAcNJl7t3r4n+VCnj9EYANFtS2ZcxzLn40Cn4/591gWErqOOhpo6XKh95lgczJNGBCwjx32O9jcaCznM2yPGBJygvEAXhtd+1SmYeeB7wXs7cyJeBds/EJ08rEZYEUPSE/6bC5lKn7Pfc5XMEeJTVrwhxJX3q82BtJzyW1SVrvufl2m++0M8X2WUmLTWdVG4CsK9AeBaEzwI/AbIu+c0vMG266CFhvV+sc8C/wpii2fGzjNTa/lLh1x218FWirWZjNgdYmSYc8XfWWpOWSCkU2Wj3Xt1X7SydpHiY4Ehhhf68aGUkSl4c3AneMvByJ2RiXsOZ5lM932Ne+CzytR57NwwNemzqy8R2wAvgkhcBsN/blovuUDNt/RPb+jDj8RaOrXXVjGhW4z05VT3bWy+XzZgEfXSHpSBmH/lbS2EYdvFer0RC5ZeQkT6R2ldmvVqb2+45Qj9HQuznW/ARcjxU5DZNq9AMqNdDUSADKrQYdiVmYQmTyiCtbf4tK3VNJNXtfAqBgjNAVK0tNs5jkK2CUscjmEnO2WXrtssZlR19Og605I32LpImS1kpqz5j7VtJLSVv7ahY4aLV6ljwATka1wGorjx3DuxCt7faIBY4p7s7Ri6jLFZhgdHaVFTNJ8j9wE7hhB4/X6v8Ap41FTjI7QxOy0kJrcLZYpnhqV6RhV6DF0927zH3fT7E1X9IuSS88bX4haWYjmOAISXOjw/wQ3fvbHi96XNLXksZLak7ZcKSkyZIWRCzwGw+79yTdsOpwXi0ASLoCrmLbBHyU4fa9hYzTsx7Ru7eg6rS0Nzmj4TkrNt5o+5ypBxFaDFz2tPG5UeG/60CkXGOmtdZU+ABwzGPtLxH//8xa0u0VvMNU6/d/5TF3pQXXQi2zwHnj980Za52HXKlChH5iXtBt4KdJt7XLemp9BQaNhH+QCAAEAAIAAYAAQAAgABAACAAEAAIAAYAAQABg8Mk7Jsw3lp8mB+AAAAAASUVORK5CYII=",
        source: "https://x.ai/favicon.ico",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "548249cc274e9e626c11cdbc1eb1e36177db0e78a0ed57ac1d52bb6111bbc462",
        bytes64: 2102,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.875,
          ok: true
        }
      },
      mistral: {
        color64: "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTgzIiBoZWlnaHQ9IjE4MyIgdmlld0JveD0iMCAwIDE4MyAxODMiIGZpbGw9Im5vbmUiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+CjxyZWN0IHg9IjMzIiB5PSIzMyIgd2lkdGg9IjI0IiBoZWlnaHQ9IjIzIiBmaWxsPSIjRkZBRjAxIi8+CjxyZWN0IHg9IjMzIiB5PSI1NiIgd2lkdGg9IjQ3IiBoZWlnaHQ9IjI0IiBmaWxsPSIjRkY4MjA0Ii8+CjxyZWN0IHg9IjMzIiB5PSI4MCIgd2lkdGg9IjExOCIgaGVpZ2h0PSIyMyIgZmlsbD0iI0ZBNTAwRiIvPgo8cmVjdCB4PSIxMjciIHk9IjEwMyIgd2lkdGg9IjI0IiBoZWlnaHQ9IjI0IiBmaWxsPSIjRTEwNTAwIi8+CjxyZWN0IHg9IjgwIiB5PSIxMDMiIHdpZHRoPSIyNCIgaGVpZ2h0PSIyNCIgZmlsbD0iI0UxMDUwMCIvPgo8cmVjdCB4PSIzMyIgeT0iMTAzIiB3aWR0aD0iMjQiIGhlaWdodD0iMjQiIGZpbGw9IiNFMTA1MDAiLz4KPHJlY3QgeD0iMTA0IiB5PSIxMjciIHdpZHRoPSI3MCIgaGVpZ2h0PSIyMyIgZmlsbD0iI0M0MDAxRCIvPgo8cmVjdCB4PSIxMCIgeT0iMTI3IiB3aWR0aD0iNzAiIGhlaWdodD0iMjMiIGZpbGw9IiNDNDAwMUQiLz4KPHJlY3QgeD0iMTA0IiB5PSI1NiIgd2lkdGg9IjQ3IiBoZWlnaHQ9IjI0IiBmaWxsPSIjRkY4MjA0Ii8+CjxyZWN0IHg9IjEyNyIgeT0iMzMiIHdpZHRoPSIyNCIgaGVpZ2h0PSIyMyIgZmlsbD0iI0ZGQUYwMSIvPgo8L3N2Zz4=",
        color128: "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTgzIiBoZWlnaHQ9IjE4MyIgdmlld0JveD0iMCAwIDE4MyAxODMiIGZpbGw9Im5vbmUiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+CjxyZWN0IHg9IjMzIiB5PSIzMyIgd2lkdGg9IjI0IiBoZWlnaHQ9IjIzIiBmaWxsPSIjRkZBRjAxIi8+CjxyZWN0IHg9IjMzIiB5PSI1NiIgd2lkdGg9IjQ3IiBoZWlnaHQ9IjI0IiBmaWxsPSIjRkY4MjA0Ii8+CjxyZWN0IHg9IjMzIiB5PSI4MCIgd2lkdGg9IjExOCIgaGVpZ2h0PSIyMyIgZmlsbD0iI0ZBNTAwRiIvPgo8cmVjdCB4PSIxMjciIHk9IjEwMyIgd2lkdGg9IjI0IiBoZWlnaHQ9IjI0IiBmaWxsPSIjRTEwNTAwIi8+CjxyZWN0IHg9IjgwIiB5PSIxMDMiIHdpZHRoPSIyNCIgaGVpZ2h0PSIyNCIgZmlsbD0iI0UxMDUwMCIvPgo8cmVjdCB4PSIzMyIgeT0iMTAzIiB3aWR0aD0iMjQiIGhlaWdodD0iMjQiIGZpbGw9IiNFMTA1MDAiLz4KPHJlY3QgeD0iMTA0IiB5PSIxMjciIHdpZHRoPSI3MCIgaGVpZ2h0PSIyMyIgZmlsbD0iI0M0MDAxRCIvPgo8cmVjdCB4PSIxMCIgeT0iMTI3IiB3aWR0aD0iNzAiIGhlaWdodD0iMjMiIGZpbGw9IiNDNDAwMUQiLz4KPHJlY3QgeD0iMTA0IiB5PSI1NiIgd2lkdGg9IjQ3IiBoZWlnaHQ9IjI0IiBmaWxsPSIjRkY4MjA0Ii8+CjxyZWN0IHg9IjEyNyIgeT0iMzMiIHdpZHRoPSIyNCIgaGVpZ2h0PSIyMyIgZmlsbD0iI0ZGQUYwMSIvPgo8L3N2Zz4=",
        mono64: "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTgzIiBoZWlnaHQ9IjE4MyIgdmlld0JveD0iMCAwIDE4MyAxODMiIGZpbGw9Im5vbmUiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+CjxyZWN0IHg9IjMzIiB5PSIzMyIgd2lkdGg9IjI0IiBoZWlnaHQ9IjIzIiBmaWxsPSIjRkZBRjAxIi8+CjxyZWN0IHg9IjMzIiB5PSI1NiIgd2lkdGg9IjQ3IiBoZWlnaHQ9IjI0IiBmaWxsPSIjRkY4MjA0Ii8+CjxyZWN0IHg9IjMzIiB5PSI4MCIgd2lkdGg9IjExOCIgaGVpZ2h0PSIyMyIgZmlsbD0iI0ZBNTAwRiIvPgo8cmVjdCB4PSIxMjciIHk9IjEwMyIgd2lkdGg9IjI0IiBoZWlnaHQ9IjI0IiBmaWxsPSIjRTEwNTAwIi8+CjxyZWN0IHg9IjgwIiB5PSIxMDMiIHdpZHRoPSIyNCIgaGVpZ2h0PSIyNCIgZmlsbD0iI0UxMDUwMCIvPgo8cmVjdCB4PSIzMyIgeT0iMTAzIiB3aWR0aD0iMjQiIGhlaWdodD0iMjQiIGZpbGw9IiNFMTA1MDAiLz4KPHJlY3QgeD0iMTA0IiB5PSIxMjciIHdpZHRoPSI3MCIgaGVpZ2h0PSIyMyIgZmlsbD0iI0M0MDAxRCIvPgo8cmVjdCB4PSIxMCIgeT0iMTI3IiB3aWR0aD0iNzAiIGhlaWdodD0iMjMiIGZpbGw9IiNDNDAwMUQiLz4KPHJlY3QgeD0iMTA0IiB5PSI1NiIgd2lkdGg9IjQ3IiBoZWlnaHQ9IjI0IiBmaWxsPSIjRkY4MjA0Ii8+CjxyZWN0IHg9IjEyNyIgeT0iMzMiIHdpZHRoPSIyNCIgaGVpZ2h0PSIyMyIgZmlsbD0iI0ZGQUYwMSIvPgo8L3N2Zz4=",
        source: "https://mistral.ai/favicon.svg",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "b3668909223d1593e913e3df40275dc2046f2c37843f7411f65df2decec31a9b",
        bytes64: 716,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.84,
          ok: true
        }
      },
      deepseek: {
        color64: "data:image/png;base64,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",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAF+0lEQVR42u1ba4hVVRhd99656jg+crSHUzmYZI+hFz207GUMmaM/KlF7UBGBE5URIhpYkTmEiDZYUFh/CpEwf9SIEUplaU7YKFoRCRqFNU5ZTTaj89BmVueD79Jlz3nffa/GnA8Olzlnn733Wft7rr0nRRKDWdIY5JIAkACQAJAAkACQAJAAkACQAPA/kNsBXGK709RpqAXKAUwCcBWA8QBOAmgB8KXPO+MAfAPgK+f3XgD9tiZTZhNMABWqVX0AegH8o8+yAK4HMM/5iDoAE/PGlravAdjt82FzAJynWnA+gJ/PBADOBjAdwK0AagBUARgFIAPgFIBuAIcB/ALgOgCT9Vm+iPotBdAYsKq3KMCjAbwO4BEA7RHnOxbAcV2YvBmQUa/JJN8h+RcLl1aSQwLGEzPdabx3iORCkuUh5zyNZBvJJeazKB8+guQqksdpT9pJnhUwboZki8f7cn+SB2gpBWg+yaPafqXZNqwJTACwEcBUyw5xjGMWKxzVXDxANf8T8RHHPJ6Jab0N4E41uxvVz1yqzlb8RbWaj8ifA3oIsfLVJPexeNJP8hM1La85NAa8fw/Jd0meCmg3M6oJjCbZzNKI+IM6VV1zHneR7PN5tyNE/+IDxpl9pwOSpBWqVqWQKjWz+/NUNic7AXzv8+7IEP1vimoCM0j2sPRywnFaT5BMG/OZS/JkzD4Pk7zA7Tu9Pr7cx/OWQrpIPmiYg0SDNQGm4CbH1LQQBYDZMQayLRJuHzBAkJyhIYJm/ugs5CwPv+IJgDTeyDNDBIRHdfXz57fI5x1ZuJ805o8PinJlHrF5usv9bv0d4pLSFkuktlintcNKAF2aPruNfxTAKgB7Aez3yR0Cq8HbnGu7emJJQtYA2AzgN703AsDFmoRI2yudyQ0rMhAyyR1OsrNMK8LPANxktNkF4OboPQ9UiycNB1Lpo0JlmsAsJnmgwJT4I8f37Amw715t45bwfBGjrnEFYLkRki4K2dlIkgsc730w4sdLaLtBbVsAnRIz89wQB4C0B2GRk6FaRoaRTieZeRPAFKcsfsUnt3cryZ91bPYZTYaEF5ilv1HkgC1KLD8Ly2ghFEXatbiZDaA1JJFSrUzPp8opHNG/D0bwEftsAWASE1NjOq2PlchoCdF+G4Amrd5G6T0BYWFITeoB8HU89zrQLl4wbGuHEYejXhKLd4eoCPuVZBlrxPw3Qtj/3rhzdNOAP4y/rwZwYQEhrM2Jy3c7JrEnwAxSWtRcbmhSo1JZfvKhhmwrJvCdDpxfadUVGMfblMf7NaBdJs+RZnR+w1TF4UOYvB8/w3BX2b8NFdtFMluAGeSuOSHz+G7lAT8PQcG1aPiErTxAbGm7MYgkHrUWABCbXq32bksWFDKntIdKbXGJ1Ust7COIaS2PG7JcRMLkhmJsjTVpYmNuTd1nYdKdGt66LYDZAOBEYb24q0ZaSUY33m6CJVNoKNAUttrwS34Pr1VnZMomksNDdJ4JiM3DNceIS6BWW1gIXwDSHkmIrNpaF87OXOG16sXrtVBya1ejbG1UumyGjY8PQ4tXkfzBZRISFZ7z2dYSADbnASYl7B0eoM310DSvyrHej+KyDQA0/HV6aMJ6khUe7z1m2HiXkpoVLmA9FYKDlL5eDNC8ogAgE3zah5KWJOkaDxtv9mhf40KsvBwAgoz/vO4FpksJQM6hLfHZehINeUkjRE49h5Lc4tH+d5LzDFUWEJaF4P5Fkz5Q5jpbKgByTnGR0lJ+LK6kpk1O2vttwIoKmK8aGxYyxsNKkQVJn6bLYwoBIOoRmZQSFesiMEVB0gGgWbPDVk2QhNycr4yUHwMtLPFlehCjpGeEZPv5LQDTXPbxbIiQG/WaqdYCuEJZo0o9dnNE9wrfU7bYeiYY5sqqpz9ksbDp0WKp0qant2kCXjuzDzm1/uNKZmRimsFWAKuVQivZ0TWbx+SyullRqxsmsnlyroeJdOjhqf26CbNNT36V/Mxesc4Jykef4wNApzq8XpxmSSX/NDXIJQEgASABIAEgASABIAEgAWDQyr8bkrdjH74CrQAAAABJRU5ErkJggg==",
        source: "https://www.deepseek.com/favicon.ico",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "d0d332d8f64249e0e2fbbdedf3722136e92c6fc770d43da15090a82424df56fb",
        bytes64: 2087,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.875,
          ok: true
        }
      },
      openrouter: {
        color64: "data:image/png;base64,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",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAACaklEQVR42u2bz0sVURTHP08iwgiLklwEgkbgxk2BbUohRHPhwiCEAnVR0C5alv0NbYJaBIILN/ZjE2q7ShBRq0WLt1JchItUbCUSwWsunKDFm/fmzptszp3zhQtvMTNwPvO9Z845l1eqVCoUWU0UXAbAABgAA2AADIABMAAGoKg6kuGzmoEu4ALQd8hxbAFvgTKw73NjKYNmqAcYBQYEwP+UAzAJvD4MAP3AY+BKDp3tQAwBm/8iB7QCT4CFnAaPOHENGMnaAZeA6RxY3UfdwNcsHOBovlcWvNOUuLYhAC74V8BxhV+6i8DtRrZAh+ynU4o/97vAmTQOOCHfV83BO52OaoW7aQA8VLjn4zTgC8AFfiegqrfdF8B9sU4hm6HWuD1TFAA3i94OTwQY60FSAOdlhaY3SQG0yApNc0kBXA707ZeTAugOLHg3IXqU5TxAm8bj3j4ZzwTzpl9RA/QUmK11UcgAxoCXaeqAL8oDfyeTq5momftZ7+JqDlhVGPQK8FGy/ZLPjdUA/JB1UkHgLrn1AttZlsLrsjTItezztWZ+aXuBF4rs72Z+H9JCiJsJuod9V5YHPgHXfbdDnAO25fCD0J1QayrcCSzHTVNDcUKtUtglwmcKP4leTqh3LnAM+Kx0MpzICUkORs7JwchZhRDq1glJusFvwD2lZXHdOiFpO+xKzBvAXmg5wfd4vEOOyoLJCb4DkQ3gqtQIBwqdcCvtFvhbO8CDqEYYBBYV5oSGtkDcQ90p0jX5ndchy77MCcpZA/ijowKgLaodhnMI4nm1YU/J/jNUcBkAA2AADIABMAAGwAAYgKLqNx5Jfl8YzA2NAAAAAElFTkSuQmCC",
        source: "https://openrouter.ai/apple-touch-icon.png",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "4f97f5b43026da5811d7b790b0e477271cad9622bcf43082d7b3860a071a117e",
        bytes64: 1969,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.875,
          ok: true
        }
      },
      cerebras: {
        color64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAOgUlEQVR42u1bC3QUVZq+tx5d1dVV/c47ASEgMBIiKs+AgCgDwjDAjKLMmeEI6qjDAKvLKjCi7OjI4oK7GEZlHMVFd3RwQGbQc2Z4SxRiiIiIJghJyDudTj9SXV3ve/d0SDrVwO4cZCCB5T99Tk5Xbtet/7v/4/v/ewuA63Jdrsv/Z4G94SGUlTOzVVkpBPH2PKAbWRAjF7ILLe6NB/7tcs9N9YTC4so5mai1fjowzWnYNMbFa77NgBinjEEIlQEArh0AjKV3U3EjNtOMiw8btZWTgWlSvcEMLzsA8qpZlBZo+ZkYrl8OdG3AWYUhwP/LeJyAA0KAIIGvegCii26fqNbVvIxVZWiqkmd1wwQBTNJWZQKiBFH0MZOkK4DgbhQlJSRiexiAz6/OIBh/dq5Dq6/6dyxLPwcYwXNX2KBsX5sUs0XivNtckPpWECiPIku3ATk2kNDUPEQQblPTCEjRiCKhjCDZABn2FOV0f+54fkdtrwZAXHrXYCMceB/o6k0pikMIdJrdqznca3RN2O0T4oVIjM6FunE3MrQCiMy/+ywYQkxQtnpA03/Fdn6r0+PZQ/7rdrPXACA+MuYOMx7bhg3dZb2u0+w3CssvyRhcsFc5deJeFBcfB5p6G8Do0ia0MbWQsRfT/vRXHc//WexRAMSld8022hr/AEyT6V4xwlRZ4cU2u//ZXBybgKXIOqCpQ//eI2EiEQgJ0AEQxuDcFHl+JLMFoN3xjP2G/q8zy98xrjgA0cfGTUVieAcwTVvXNZOk2mSH5yder69Ua6n/T6BIPwUYnzcfImkVEdQnBkkdQLTtS8x7aiIKbmT75BtyWyt0ASWdCLfmkkgvIJBeRJrGJNLQPBd8EMZ+iPL45gvrd397xQCILp54Mwq3fgxMU0jmfJKujglp0/wMaTPCgW1AUwecO61hY4/qNPuKJKRt7Z+TGY/WVd9CytItwNQHGrrqhjbWjXW1naLoECapU8DOH3UNHFBeV1EDoCpNYTTpEVKXpxIYEym3Jqkocvmn+Yr3H7rsaVB8arrXaKr/IFV5W1XclTPBS6gDjWDTdmAarhTFaeYbze78F7sW+4i0s3faIw2/bQ9WT4eG7uyKCB0a6VrH6iBN7ZwsAiKhQLtA0x8Bu+NNt6ffjPpYZBgjRdbSenwK6HQTRFKnoDfj+BWxgMjCW9/HsvSjbrOnW0XOPdZro/NQuOVDgEy7JR4Yqt35G+jNe94utUxBUvtzQFMKv+vciPds82061DF3w0Nj72eV9o0AEjEz84Yx6Wv/3HDZAYg+Nu5+FGn7b9BJahBB6nHeN8Vls4XMcHMJMA3BAkybynvv4QThBGhreg0o8VnggoENdnwwQSS4UiK9kTDBI84dCyEwBd99/ldL3uu6VLforn40QFxm8Z4Tl50JiqvuEcwzleuAhdCqjLDa6/Yc05pqjqQoTzENMue+iyewAJpry4Gh5Z63mjTTZELqA5NhDiCH5yucld/EI0UXSTtNNFZlkFK4AKrx8RQ25xC6mo1opgx6srda75FXvKv6iqXByMMjn8Wx9me687y9PJQ2aExG6NvNQJHmWVY+JHOecU4Hm4taGxPxwJFSINHsl4bd+WuG8++gGYPW2qOTSF0Zg0yjH6Zszb7XDj1hHR94+l5aDzTMJCmqPnPjgdIeYYLxFT90q3Wnq4BpeDp9G4vOjCI3YXhRJLizy1wTPi8706dxFIiCSHCfVXlEkIrOuVZCht3AsFwfFG55Emrq/cDQhK4HMm1smW/zFyN7XTGktbUs6FK+4zvN7siwc0fkUMNxq6+qduca3skfQ01nyq3KmyTVpDr9P/QOHXFULj/wFI4EfgVNo5s89eZyGK1dCNu/Ln/Qyu81zvOCokR/AjRlkIX6VsKM3OdQc/UWYOh53aSHatFYfoKdcjTLZXs/hIo05cJMkMCIINUrAQBxMYNjjdXDga4OSfowxRzJHTy4DMvS0hTftjuX26PBCUCJ35MEiyB1xZk2W8jNbwDtTTvPVR6RtGiwwkbdkzFFyb81wx8NTup9FiDFZmGLmesU819ideWt1nyuU8wJOj1rB6o7+anVJTSG+3XOxn2HQgtv+z1U47enkCPW8Y7qTHt8VklrLBComiaKx5aZppnL87zJsmw1z/O7RowY8cnWrVvRPxqAiwqCkQXDD2FFHt0ZyEDIn9/XH2taBOLismSDk3MvZjjuc9jWVNIFgEkx1UruwO85Ii2TQDT4URIYSABd8D21rNm5/sOS0iWiKC5XVdV73kNCCDiOO+b1en9eV1dX2iMuoK2bz2BdH24x2ZOcFKqDpj7VEt2RLKRthVL7fOvqm6xjfeY3LSqOx9Zar+t2fv2kg6H/eH/X/u3BYPDFCynf4T4YA0mSCltbW/ePHjU6p0cAUBtbhgBLtDYBPJTet58T6UayvMUkfbT/S39pBqY+3QKUIgtpW9pzqYlQl5NjTZqphBl9VzQ0NGyUJGl6SlHHMGdYlv0jy7I7KYpSOmockkSZmZlLDpcebuiZIKhKQ6xfTYI6Hgs0FEJkJN3IIKjD0eUzBwBNy7YAcOCGdTuiUI7NteY4k+HX3Pb2ZzeLorgwWciRpOb3+x+77777BiiKMldRlB/k5+cPFQShNCcn5+GamppNPZYFkK7npqQq1l5HaEp+iqlS1Akcax+WAhQkSs6ioxdZLEU1BP+fwuHwo6bZ3dHyeDxPBoPBV956661kU6OysvL0Aw88MK62tvb3PZsGVcVlbW2amt4IIMxOSX+krQ7oWq616Y1YrgoPTzR10I3dAJAnctbtEA3DmGAx+9CQwUNeudDUGzZsMMBlkovgASZntQACQRHHRXtKtFakEEbYeQ6paQOLnvBh06AtneEzncEtCSBFUV8dLDl4RcjPdyZC54fn1JZ3Yj/rbGKFFlsBEGiymcpxz3ZxIITYkup6ZJvuIgAgZKsLIIgEwAmKlVAg3uWGAEa7GT0GhIn88NHfhgmKkrvHwq4WWbKE1TStcNiwYc5eCwBmuUiKCzBMFkCo2VrE0IaaCxhbXcoEitS/s1dXkfy1oQ068/jdaTRN77EA4KitrV15oblnzJhB9zgAiRrcagGEKvcBnJC6S6OpgwiH6xi2uAAF8PjO8jipLEQmZY+Ff5qbm1tMUVQyDUSj0WUul+uloqKiZLU5dOjQ/vv27dvr8Xh+0bMuwPAVKYCYRoGNZ49i2H0LCqORzhd2VANbtxUQpj6+evHdHsLlew9YxpKKtGzP7Jta3G73byyMD0aj0aVlZWVNLMt+wbLs8YqKipOSJI2LRqMv5+XlPdhjALBZGd8AktKSCgA0pq050krQtqrkzZAxunLJTCek6A+Tq23qjF2JzHev/2s5trF7k2MNLZNqrHr9nUkDV3s8nuIE37e4A6MoSqGiKEMNwyA74ysMBALrR40ald4jAND/vFmBNH20WwH9Rpl35QGK3t292oZNiIdmYc61GVgUomTpn5pWzbMTgudJAAmj2wpic4YLxqaKZfc+kZmZOZvjuONWICwp0uB5fntWVtaI0tLSQM+lQZLelfwhNgEnBmcChktpTlK6tNCZnfsZsLGfdruL2odsOL3CvWHPEcC7nksBVhEXkCc/O/j5j4bUx+PxwsGDBxdmZWU9wvP8KpfLtTInJ2deQUFBbiwWm1NTU1PZo+Vw+5I7bjGDTeVdFZ1O28u8GX3GiIEzp4Gm9O3qEsmurCIHiVgcatndtR2GCdJQeM9kl5MpUaPxLVAMz0vJMpBAiGY/Nkl6G7RzRw1Xen328+/V9CoixGdmfwFpJhkMKUMZ0RCL3QIY28YkohgDOh5+QWqp2wdY7l1r5Gfi7duiEh7C3Tx+PuaEl61uAhNNMC0+0SZHN9ChpoO2hpN/7HVMkFj+NoKM/XdWZZl4ZDmd0edVQNEtSbPWlNuhK30B6cn4JaCYGkvg8zFicH/4y9JR3tfLFmNX2o8BbWu8sGlemfboRVNhyud/A1BUkhTZdHlWsDV0E3S4Vlt5AqOIL0VkJQ160uYAgoxaQPAzYnBv80NjVqi+nL+QffNvRLxnKWDsJ8AVOhd0yRsj0YdHrkax9lWWjZEjSt6N44SGk3uAKhd1N01tFXJG/9sFMTAIxKI7ATJTDk5orPCHjDfKkrEguGxaPzImjgaG2h8QdNTz2qfFvRIA8ZkfO43qygpg6Fld12TOvVJwud8zAvWJrTF3EgSaLZd9ud93mkofHAlsB7rWt7P6AciTMcVXvH8X6EH57pujjxbNQ9HQO9bNUcnhvdNFQSeKBj8ACJEWCzmuuvNGukidM6OtxUCR7kc27m++N8u/D3pYLnV7fBuWpdnJjgFFB2KMa6wbaHfgeOy1rnLZ5N1P+zcdTub/yOKJkxXNbMp89eDXVzUAZw9I1B0FutbH4ven486ciS4tNB1L4kZk59+2j53yALfgOQx6oVzyEZn2RROHm9GOIzJ80hJIW1WM900VWDqb8mQfdq3arIJeKsSl3sBZvP8o6fLNTSmUTK0/H2v9VIrLtt6sPPhHHpNrX3LnbDPU9K71pFjHsRhWWBvk0lYXvLxTu6YBOJsZxk5GkrgNGHpKY1SnbV/LjLCk76aS3dc0AB2WsHTyEDPc+j7Qte+dU+wkNk536ZxrTZvB7yv83U58TQLQQYqensOrjbXrsBp/CKBzOscJi6CYrwzatkV2+LdxMe101hu78TUFQNIlfjH+DiyJG7Cm3HTBRuvZ4/KnECQ/MSnqCwPQFdDla4pGYkHDmxa9+cV3Y1c1AAlRnp5Bq61t85EsPQUMPT+xE5A4A5fo/CR2fa1/O/9z9hiczf6Z/43yUVc9AMnC5/E7KUXXZqOY+CA2tMnQNMn/y+4Rw5b53rz8h6R65HUdccXsLLOt8QfAMKZi0yjCupZ+3ktTV+iUWO94be5Xs/M0SSzA8VgfYOiZAEIvZrhG98aP14Drcl2uy3W5jPI/GbPq3yU6jCIAAAAASUVORK5CYII=",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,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",
        source: "https://cdn.sanity.io/images/e4qjo92p/production/e7a55ae5ab7e2c4fdfd4e66a51f628d1f2f44207-967x967.png?w=512&amp;h=512&amp;fit=max&amp;auto=format",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "ad17b9800fd924777449cc4e9877fcbbba674d9a67c14d3deb9a84be77954750",
        bytes64: 3770,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.875,
          ok: true
        }
      },
      together: {
        color64: "data:image/png;base64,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",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAEAUlEQVR42u2bXYhVVRTHf3f8AL8yDUWsdMzRIOohxRcNsm+DyYdh5kV6qgfTt0BQ+oB66EF8ikBF8MlhUGqmHqIgMgsdZghCmJkK06lpJAc/xjEFa5px/p4D64Jc7sc+4z67M/fePxyGy72z91r/s9be/7XOPjlJ1DIaqHHUCagTUCegtjF7mv+3AFgBPA80FXw3BnwNXASue7BxLrASaAEeAR4FtgKjQI/N1w2cBq4kHj3eBhNciyW9JelHSRMqjTuSzks6IOmphHPce70k6ZSNVwkjkk5I2pRkDtcf5iS1RteApCklw6ikvZIWJjBsmaSTkiaVHLclfSRpkS8C5ks67HgXyuGMpEaH+dokDev+0eNCQiVj4gGOyx9+lrS2zHw7JI17nC9On6XTJaBB0sce7nwheksYFRNzTf5xqlwklCOgZZo56IKDRnB+rnnRfH1KD++U8jNXohiaD/wCrE5p+50EngPO2OfXgWMpbvdTwCrgL1ch9EaKzuf1x757Pr8fQPC966oEZ9kdSRvPAutM4DQFmK8ZeMiFgCeBJwIYtNCUZHMgSR4ryI0uBDSacSHwciCy82hzqQW2ALlABr0SuPZZ4ULAmoAGLchiOVxTTcJiBIzUOgHdVezvDRcChiOR8m+VEvCpCwFngd+r0PlrwIALAeORMmuvQgJ+KnZjSxVDy4BBYFGVOC+T3qddi6GrUcX2XhVtiV8Vc75cBMSYZ6nQMsOd7wOeAW65boN5/BNpgp3A9zPY+b+j6+1SzleKgDwWRxXiZ1EIvRCwRvCB+JnE9kq6psGRxdesaTE2Axz/D+gEHnMRdbmE5wMet5BqBZZWiIgJa66EfPz2HXAE+NyIwDcBmNMPWEpsAJ4GHjZHR01IXQB+BY4Dyz04tt/6iDuABwu+67d1qsv6mBOJnEnphMh64BuPfcU/rXnym29D0yAgzr2T1lnyiSGLOq8y3Xd+xg2WD1NwHhvzg/t4oh0kAlqLVVye0WbbcuYiYA6wK8BKv8dUauYiIG47/2FbX9pYY2tCpiLgzUDOYxI9cymwKqDgWZ7FFIi195JABNy0GiVTETA3YATMymIKzEj4JCBk92gqiwR0BSSgI4sEDAUk4HIWd4G1VganDdnBisGsRUB8/qY3AAE/2DHczKVA/Djtk5SdvwMccu32/B/bYGfK1WC8+H2R9YZIozUjV3oed8SO1p3LckMkvxtsAy55HPOSHac559vYtJRg3Kh81dNhixEbqz/rSrAQfRay7Uk7tYYJOz262cZKBbkA7w3Oto7ubkuNSoVM3P7+FjhqC95kmsblAr44Ocd6Bq3290UTT1in90t7CtVhImcqhFG5+puj9XK4TkCdgDoBNYy75LwOg9wqLvYAAAAASUVORK5CYII=",
        source: "https://cdn.prod.website-files.com/69654e88dce9154b5f1206dd/69a59cff65ed0f267dd2fbe8_touchicon.png",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "7f5d67869e64356047732f06c2b82f6a1eb60b946d933ddd7944b4ce4619eb34",
        bytes64: 2317,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.875,
          ok: true
        }
      },
      fireworks: {
        color64: "data:image/png;base64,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",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAD7UlEQVR42u1aW4hOURT+xi3kMsy4Dy9K1BgN5UGUkmsh8eTBLcULT3hRk/Ak5RFFJpcnxrVkXBp+l8QrJh5dQximxqQZn7Nr/bXb9j7n/P+cI8z6avfPWWettdf+/r3XXnv/U0ESvRl90MuhBCgBSoASoAQoAUqAEqAEKAFKgBKgBCgBSoAS0OvQLye/cwBs9sj3AHiZYDtJ9FwcA/Ag80jNnWAObSLJNv6OhhS2DR4746smj1jzWgKvADR75MtT2Pp0jK/X/1oOOOKRTQUwMsamSnTS+PrrCbgD4IkjGwJgdYzNatGx8UR8/XME/ARwosRl4Ht3Qnz9NQRsBFCdUvcUgA+OrA7AcI9uJYDpjuy9+EiDERJbrruAye5vSN4gOTKFfkVkc9zJ6N0kl3h0l8g7G8fER1I/w0leldgmljKmUgnYZgVXIDkmhc1skl3OwA579I46Ol1im+S/Wr6QIrblRcCg6Ft66AR5M+X+3OzYPRJ/xfeDST52dJpT+B1H8rpj99DxnRkBi+lHC8kJCbYbPHYzrfezPO/XJ/gcS/JaIKZFeRRCdQH5fACnAYyOsb0oxZGNldbfKzyF1KWEeuEMgMWB9zPySIL9Sa6N1tinAOt3ZT2G7Pd6pvgAae4S2Rvjp5LkrUAMX0hukVhzSYKm1UadvAsEcD8mJ0wh2eno10iz0Sm6oWnfEuj7g8SGPHeBYptM8kIgkDsxW9F5R9dk7O2OrClgO97J9jaulDP4nhBg2kCSjTEk+BLjMkfvLMlLjmyZx25MzOAbJRb8aQKKW+NWku2BnFDl0W91iiIbrZ4trEpqDhft0vegnowhq3P1PJIdARLGOrqbGMYmR3dUYPAd0mePY8/ycmGGTH0XBVm/dhYvBPQqnTVfCCyvuqzizvqGZWhU4Fz2BH3OmaqjncEVRGYvlSaPn8vSR2YxV8T8m9xcAOOto605l79IcTQ1J70dAHYBGGDJ90e2Dab0sIqZWnl+CuCTyCsA7AOw27L9AeAAgIMAvqY44U4R38VC7y2Aez7lEAGDAdyQy01IkN8AtFvP5orqOoA2S/ZcLi86AayKjrdNls8OAKPkMw6m74/yaV+UXJABmSpvNoCB1jHaVIQThDyDoQCGWc/3o7YQwPe0lWA9y8NPOcV1eU6ABgtSTMulHjvbZ3eZsdWnPQsY2c4yL1gM432t5uJFCh/PPDLbZ7m3WDt9tn0CNytrMr55MtP+kKzFJLwW3e8Zx7BGxpaYA8zpbl2GHX8G0AigFUB3CT/YTAOwPuEWuVScjMZ3O00S1N8GlQAlQAlQApQAJUAJUAKUACVACVAClAAlQAlQApSA/xS/AIxI62zrtlbAAAAAAElFTkSuQmCC",
        source: "https://fireworks.ai/apple-icon.png?7a21affc7a2d4744",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "af66f261d127936e38587fbbb6950128c63ef4b7d81267087c0cd2a8cd42d7bf",
        bytes64: 2224,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.875,
          ok: true
        }
      },
      deepinfra: {
        color64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAMg0lEQVR42u1bCXRV1RXd5/0EZFAErJVBu3CKVAZFpYU6rTpUW7UObZd1wFptdYmrQA3vB5IXIO8n5L841qGtsy2UYrWodaoDolZERVkMUocq2oqAM4oMCf/t/nP/DX6+f3iJEC3lrJWV/Pz78+4999yzz97nBthu2227/T+bfBkP9ZrYC8QpAAYBWA/gKXHwUF2lNG/TDpg0iRJ2w1kArgTQK+ftxQTOTriysCPn5HTkw8JuZtdvzrN4tcECPFCT5O7bpAO8gN0BBADKigzrI4Ip22oEDAewV4Rxx1UnueO25wDBNyKO3FmAntuEA6qnMrbpBfFxxI8pEmzITpxfCRTwAvYA0D/9Y0oEy+rGy4a8i26iOMQQAD8D8F0Afw9TqHZi2A3AEgA7lXjUP1ItOCJWjl0AXANgVwDTAfzVd+X9EtDal0AzQ7xRXxUNUiXCwnUikwGcDqCH2Uvg7fTErhPiqrp4xhGTGumEDk4DcDGAbwPotGnviSP8uDyZduIVAMYWAwoAx/uuPOQF1GdOynpPF3+nQqjvyj+z5qeOnQrgJDu/FIDlOi4M8dv6Kmlp9xHwAvbTHQEwGkBvm8HLAXOekxT8yWvkDmbmDn4KYCaAw7MWb0KamckjJCYCuMs6MdfUkXFdvH39Yc77+vxfAphbk+Qe+ovagJpUn7LRptAas88eAOAqx8EtNVNZ/kVywFUAKoq8fwoc4xy1vXMiSnfiER2TSsHsWH1c1oUhfgLgTACPAvgPgH9Zxx2VAi7bFArEDWnnqcNey02SEPTzkixj5ojsWWR+Z0gMo9p1BGoD7kNgcTq8Opdw0qsghlCwiwAzbJ64ncQtJF6pr5Iwb664lOKEKNcD4scLh6mXZDkExwI430bXAyDOg4OBIObbXS9mi1ItOKChWvJFXeGihMDQCIuH3YGvJVzR3TwsalKtrzQTKpmorHPu06/JaWdMts7yAh4UYfFmfk65OT7vtfUIxCKuxUlXbx3CKSZvHillbcC6gmspK3I2lhJosUmvmL0VAu/XBOwiwHkAtIqbJQ5eqavMH/5tLqOT7ALBoemEfHQaYR50UpgTCpYYfCmNZCvC5vy7X9QBKcGLDk2GPbLEA2YkXPnUCxgH0NiaQhhiThpFbgDxgB+XdZsKm6mUMIbvAAY1Btvsr0hzk+/KWzkopNle2ePZNhnrYkenHAxDiPkiJgccUmJ+tzZUS6rNKFA/3uzehekHvlvkjz8Hot7+3Dfr9wqNx6X5/h0QPD6xkV1tYo2FMUOIZgO4yOaMo22dsdALeHLW4tVJi3QqAPbL2umuEPRIZOqPi/LAZbbNCYkr2g2Dvisv20kqNm/MeutTpbUkjvPj0lriKsd/DJljk40yhzgx7GsT6yUAKgscK8Xx6V7Ag+3r02xhk20fpY/YZUIssPObb6vNOTnz0zldTeCH9VnR1+5SeOJUxmJl2AvEQBuyCo9v++7m0GLGxUxYn2PDtrcZS4wQQRcCSxUxSjzuvvTCTvACamT8zUaTltA3kpiZiMvKz0FqkmWOYB/AOHotiSWJuKz4UhWhiVPZJRbDoFQKSxomyDovoJaqd0f46Ad63n1X3qsJ2E8EO4NYmuvsLWVlW8sBumiTIz5z9S6ItoSuJLopbidcWW7r+q1mZegoI1ZGHLlGBJ/UBtQtryDQ0wHm17nFSc1WpcPVTYw5NAruvjbJLXJSWDZlQv6wtAxS9b9jTAIlboaGMvAiYGhxMZvlu3KqF/B7AO6x5OaVdEX3BxAz/Li8nvuBmoBase4vGT6yDsQSPy7LtogDagMOInAtYLC7taLS8J5FYkwiLu9lcfJh6Z1W6DzVJsAMKSKG+3F5wQv4K4sWhZ77CYiRflyWeAEvBzAu531Fnz+GIca08n0voNYB16Xzy4FZ81ur9QlCXOJXyep2w2BtwMHMYPbhOaVxF8O0BI96Sfa0EzkexNPpM/uLrMUbJ9MeNRFcbTE/HzRp1j5VF29f3w5gVc4YzQ0XSswsVp85wtYUB+fMT+sOJUz3VzeyW7scoGFP4PoSsDUEggn255E5OgAs1R0rMBUb6sYLm1PwbTRpQXSvKZaAyhA40HflkawaZB5hlCUVWBZYsURtNYhVtYHRIXTnuxeZ30jHKSrAFKXDBxJ4NkKiXJ7G54EihhXea3dfF3JjSDxcqhCJlIMaWe44UPZ3JIk5ibjM85p4GIgnInz8tXIHFbWV+cvhYnS4IiJK9HUEvepcWViT0RC61rvywZbM1FbWmme/Wic4KOLHd2umieKVbc0BUWEnFdKoP2AKG7HRJKqtozJvfp6j9hFDcLMyOdoR8AIOsLDVpcQDloIYJgJNmHdaOqzfbwLwvF8AvycGdBzBDiTCelfWFzyKSe5IwQlWEdI88xCJ08XB3shwglK6xQLflWHtgkEv4AyrBhc8KQTGJFy52gt4vUWAbIX3eaXIqRbMapWkagN2InAGgHOteNlik9xvnBSebK0tvCS7Q1Bj9cP+OcfzUMfBPIamtP5BCQec5bsyvb2i6FhLRAolihlhiN/bV89mZerWv60YPc0pxx52Ud0IzLINUoXW3a2kpszv4TAGN2trVGyN5y7e0vPX6yolRRo6/HLhNIabwhB//iJ0eBVpJqqc+i177jRcXyIwrmUjzmmwBUlzyoT8iVa/W5sjrZWpEAJBQ9pR3y8QeQqhDV7A1h3Npcz6/CYSIxNuhukl4vJvjQbQwOGKrPktRUaduqC+qrAY0iY2WNPE7kLTpQkFeLvOzd958S6ncCP2lIzio1rCX0jc7Aj6W5W5VGfoqc4ODttA9ARNw0NL5+lhiAfrq6Rge606yZ0cMd2kVBhixRbrDG0p85p4Whq67ogwVAudCj8uqzpiXh3ZHo/a8tYk2bmjJrXV6HB1EzsJMZzAi/WufAjiTZuYSkXdx2lk+dBLsjcEl7c2R4WYVReXLV5jRDoCXkCtpI63l5q0qJjLELMTVbI2Z5wmvIEW4rQlpWdyGYlviWNo6gLbQitm1/uuXOAF1JsitTl64DQS1ybi8lJO2d6Hmfl90xItVbNn+27pPOBEWPyPrTp7W5qOjgcM+blHHDxdk+TQrHF9TNsKeCG9i7+2i1cbIIID/PGyJo0Oru0ZFtTwyU0d4U9y3lM94WIRPF4TsH/Wc0cxMz9FIRVda+w85tQG3O8LOcBQXGBaHhFDI2eICO73kmxtTp5vBZDyHCxeRJoaQaHyLhsZ73yuXAWeI3Fsq+gpYqCtPo8ktqvtTuv8tKC6McvZ2TaCmUtXfdrLBjszU6ENLOHEaZ0djNoQGhX4Vvs3VTl+UsMZxP1+ztmtaWQvcUwF16oyP5MK8VhD1ecvXVhx9UTbAlfe/yiJc0VMotRSvV+UI9UeLjDCdmxKHRNVhPYh8amIKXHV4/dsTOGlqRO2TGvMdJQCOmGmT7DadyX0Ah5j+xWlbIUIBhS60VIMBfaMCJPaFu/px+Ujmye2ik1xjTOzu0AVET+6U5g5IsvbmgM+iviADSGxDh1vUTWHFAVr2l4HCF6wN7tKla4L4UCbGOWSEUOVs98nDt6pqyzczPCS7BoKdgPRIsDKRJFLErUZeN2fwFGqNvmuLIZgLmg4R9cS83u2vrKwMFqKDjdY2CtkWhP8yHflbi/gGKv4Gm3f3gXS7vA8P/4ZHtcmuSvF4PvpWeKpaodXCnFDXfbYgL21v2cRZrglVqtJHBDrhDfDFnNF5qKiok6mfzm7vXVAnZKZgkoL4DWnjHYP28Ftte62rT0bgrtrAnayC/o6xdwNGp2jHO9tmpmC302ydwu9gEOp0ZXB9xFZwkcPCPpMGSeqRVRZ9llI0RrHTMO23XR4fUjD6s6y8vMKe7FpptLk5hYkk581R66xsBTmUGFtk1d4AR3CaAeDikTjuWEMrZA1Kg/EKdW9VWiEFiRc0WLpZBshT9j64k1k7iqNZIjrEvHiPcU2scHEpYytWQ821uSHt6oGdiovMxcqfm6Vmu42vA+ywsaCPNJ5ri3eCAwrg5HBZtrxbygfIHFbIi6vFswVjYx1KkNYUxm9kbpV6PCkgLIxRF/HwVASzyXi8q7XxDNBU1WWsjUkKhzHlMWDIejNEM8k4pvzjq80G5ySaWXndnYjX7rSsdpEsRxk29ADSKPdRakM36EUvtT0P+sARwxLfCbC0Gn1rqzb5hxQN94UOqMLXVi0NpdEsiPLyQ79nyHflQVamOSR0DfYO0AnJeKypiPn9KX829zYSZTuXbG/ZO77riMwP+HKSmy37bbdtlsH238BsYmxaDaY93QAAAAASUVORK5CYII=",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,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",
        source: "https://deepinfra.com/fav-192.png",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "77f1eb84f50ba854d86516043c826b6928afcdd8051a41026afa09e8f8f46f42",
        bytes64: 3260,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.875,
          ok: true
        }
      },
      sambanova: {
        color64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAP7ElEQVR42u2aCXRcZ3XHf2+dVaN1ZMlabFmWbCuK98jZYxmSpgkJ4oSklEOwWtbWgVJoKRxIT0s49NBQCKVA2RodmkBJgZhAWEucDRPLNlmcKHHGi2TtGmlGmn3evKX6nkfGNnas2I4xre85I81b5r3v/r/73fvd/71wQS7IBbkgF+SC/L8V6XwfYGdbjwysBjYBHcAyYAGgAjFgz+z1rcAD2/q68/9nAOhs62kHuoHbgIa5845j4ziG+IYk6UiSMndpH/Bn2/q6n/yDBaA42zcBfw1cDY5UKEyRyw1iGGOY5jSqrKKrIVQlgCSpyLIPWS1D0WqQZI9A5u3b+rq/8wcFQFHxW4GPA+2mGSedfolsdj+66ifkbyLoa8DnqUGW1JM+p2DbZC3TLNh217a+7of/IADobOt5HfDPwNpc7hCp1DPImJQHl1MaaEVTg6655wvTZPMT5IwpDHMG08riOBaypKFrJfi9Cyn1NyPLOjnLTKRNs2NbX/fe8xaAzraeJuCzQFc+P0wq+TRBTxUVoXa8ehWmlSGROUgqewjsHD6tlIAnjE8vx6OF0BQfsqwKbDDtPPlCgmxhGl1fiKQEyVlWb9osXLGtr9s8rwDobOvRgA8Bd1pW0p/N9BHUyygvaRMejpn0fixrGl3WKPM3EvLVocia+1vbMcmbSQpmxlVaOERZUtAUvwuMIuvufZZjkyoYTBfyd/x0z+1fPG8A6GzrWQP8BzirLWMcryIR8jeSN2LYdhJNgnL/InQ1gGGmmckOkcyOYpgJHMdEkkBXvWiK11X8MCgWhpklV0hiOxDyNVBXvg5V8RI3ctFoLtO8ra87ebIxqedIcfGej4hZVyVJ98gW3pLFKFgo5CgLVAPVZIwpssYY6VwOTVGpDoZprlrhKjxfSedjRFOH8Oq1lOkl4bxlvhe4+/dmAZ1tPYuA+xRJvtKvqoiPR1bxKAqqLKNIDhImiizh04LkCikSuSjpvHB2GSzbwHIMLMvAsvOY4tg2KVgGBauA7dj49FJCvgVUBRexILQUtbgUsoUCk9nMwFAmufRkvkB9jZV/oyxJ9wZUrTykeQhoGl5VQ5NlPKqKJivIko3tGNh2DsuOU+rVWRhail9bgywrp3yHACOZixHLjDORHGTP4FY0tZTWmqvxaT4q8S+aymevBX5yzgAQJi/BJ4Oa/uEFvoBU6Q9Q6vcR8Op4dc39aKrYxEjux3JMMq4XT5ExEmQKI0ybOfJGloJpkC/kMYw8WSNDOpsimU5gmhZ+PUjIW0FloJba0iaaqtqRkMibWQZie3HkWvyaRoXX99aTAXBGS2D3PSlha43AkuJ/sWVdOJVIr8vljTWlAZ+rrIONYebJGVkMI+d+L5gFTMvEsi13Fo8WWZJRFRVN9eDVffi9AQK+ILqqHxlyJpdiLDbM0MQAB0deZu+h55mMR2kJr2NNw0ZKfVXYjsNkOsVYOhl/MT65YFtfd+GMLGD3Pama4lb1arFxyRu55on4qGciPsrkzDixxCTx5BQzqTiJ9DTJbMIdaN7IuYqeiQhQBBAVoTDh8hpqKxtoqF7M4tqlXLHydSiy4r5z90vbeeLZ71Iq13NZ0w2Eg0EKtlWuTssbgCdfNQC770kJF3xbLDHZvful7VfvH35J6R/bz+D4QaYSE9i2fU5CqHB2qWzS/RwaP3DMNa/Hz/LGdtYuu5QNbdfQue4G9h7aw86nn6K1/DLCgSAlur7xRACcdAlcv+J2adO6G986OjX06b6Dz9T1j+07HWUHgP3AIDAMjANRIA5MAynhrAGRxJjF8YhJEaAHgDKgCqgpLrFmYMVsVFl6sslTFY3L2jdy66ZuKkur2bd3kETUYMfIoYfvfarrDfMCoCXUEZIl+T5h7gL505DfAO+c3eY+E0n0OmfbGlpCHSXA+iJHIJbkyuN18ehe3n3zh9zlse+FEX61d//Insnx+m193c4rAtAS6pCLHvO60xzfz4E3RxK9yXO1w2wJdQjuYIvgA4TuR/yGLPPR2z/NsvpVfP9nO51dY8OV2/q648f4lhM879qjlRfO51XIt8SMnEvlhUQSvc9HEr1/IVLpWat4/IjfsG3u//lX0D0q5WUBSZXl5t9xrid43hVHH1zavnG+4/jC7Hq/PZLoNX5fGWYk0StYodfPAvHduXP9o/vc6KR73Q1Yw3wAKD36YHnjxfg8wVO9+65Zx/ZXkUSvze9ZIoleEeuFNeTmziXScQqmiYy0YD4AHGO+YvfVtviSk71POJSPzCr+96+FszsDECaBXUfCpO5jJpkVDq9sPgDsO/pAxPtL229AOrEv+LtIovfT5ymvKkIuuuahvCRMbFpEXPzzAWDH0Qd9/c+wqrmNBWXrj7/vE5FE793nMaMuQiVL61cwM5PDsCxhrp75APAScHDuQDiQsdgBrl97Gx69au70vbN//uF81bwl1CHCe5v4vn755YxPzLhsk+M4hVMCUFzL9x997pHdD7OhvZV1i9+CogSfA/7yfFrzJ5CLgHqRUF3e3snIWBzbpcosYz4WIOQrxe2pK7/a8wiOluXy1pVc2nKHvLjhjjLOb9ks/lyy4ioU2088kXJzCctx4vMCIJLoHTraCkRO/oMnvs3yZXW0VITbF/qD229ced+a89T8xTp9tyRJ3HTlnzAwEHXrBZbjYDluHjIvCxDyT8UExZVf7voRycIkLYtrWFRa3hT2Bp66adX9n+ps6wmdZxiIcYfWtl5GbdlihkYmsWwbw3ad4MC8AYgkeiOz2dd/zh0L8qLnJ1+kcUmYuvIy6kpC+gJf4KOlur7vuvZvfqyzrafyPJj9m2cj9zsEN/CWa9/BgcgwqfzhCGBYlvBZLx//m1ck3So9dU8DglV1ifnx2DANCxbR3NBKbsYQXhUFWaStmxycLQ2VNy9ZHO6aaAp3DfdHt55r5euBH4s0+tpLbmbNoqv4zfN7MCyVZMEgWcgP/uKFzZ96NUtAWMGh2a3x544+d+/DX0ANmFRXl1AdLKHC5yPsC1Ch+wLluvcdXkX9tQR9nW09d3a29Sw7R8qLCfq24A5Kg+Xccs3b6Y+MEcvMkBezb1sUHGfHiX57Stq10lO3U1RcxboSx0Yhz3B0gOuuuoGJsUm3giPoLtVleCVwLHRFrZKQOi3HvmNxuOuWpnBXbVO4K9UU7hrrj2496+Gz0lN3T7G4ynve+Ddkph0ODB3AkYJkDJOZQo6Maf57f3Rr76sGIJYfNio9dYLNefPcubGpYYL+EK3NzcSiMyiSRcE2kQXH79jYdhbbyRPQfOCYC0wrdw2S9i4xvqZw16qmcFegKdw12R/dmjwLsy+Il08eDntXsrp5A5NDOfpj/RRsmbQwf9N0TIct/dGt06fFChd3Vj8EbjyCnKJyZ/dnmIrFKEwFSGSniWVzbs1+MhVF10qZSg9hyz68WhXZQpxMIYuFhqqWziVSonr7WJGr2y52oMczNqcYl0h9RRlcLw1W8PHNd/Prp3aRzxcwnQDxbIakaTBjFB577OUPbDwjWrwl1NFQbEc5ki6XBSv45Lu/yC93/JQapZ3pTJTBmVHCJUs4OPkculrl6jmePICillLiX4xhpkjlxsmZOSQlhK6Hjx6GSGB2Fik14YDFrnNgW1+3dYLxiLaZR8V4BGnz4bd9it3P76TRv5rnR5/FMC3ytkyykMNWG2559MU///4Z1wVaQh3dxTzgiCyqaeZjm+/mmz/6KhdVbCRbSPPs0A6aq69gInmAsZkBasrWuBYwOv28W7ouD65AUXxkjSip7BA5Mw+yD49nIYpScvxrRRoXKWap/bPLaDSbPZiamvrJJ4pkKbd0bkYRVeJUNU8PPkFFcCnR1ARZyyKeGXuutOzKtScC8XQAEPf/V7Fv54isbF7Plls+ypf++27WL7wRTdF59OUHqa9YT9BTTt/Io5iOQkNFB1kjzlB8FznToCy4jKC/EQnZrQAnM/1kjRiGVUBWgmhaFZpWjqIEjgzVstJEoz9w22UOJztXsHHt9ezY+RvS+QR+Tz39U3tcUA0z69hy8I+eHvn6L06mk3QaTqesSDYcw69detE1vP2Pt/C5b3+Cjro3EA7W88S+reQsWF5zDdOZUV4YeYSAZyF1FeuwbZPRmWeJJiJoegWlgaUEvfVHmp7yhTjZ/DjZfPRwR4ioIIlSuDGJZbm5PU0LW3nnTR/gmw993a0njsyMks5Pkymk3TJbNj/xpUiid8sr6aO8WgBi+eFcpadOEI+3C+czd34oOuBWhd7T9UEeePLLKHhYv+j1bk716wMPEg42sbz2Kiw7y4sjPyZnJllYtprGyg78WpBEZj8jU0+SyPS73SGaEiDob3D9RlmwlaCvlnhiD4XizNdU1LlW97Wtn6extI1nh7bj08uYTA4wkx3GtNIPiKgTyw+/YklKOoPwI+Lud45/xoaLrqb7hvfxrw/cRYAFXLW0i1whzSN7v0Pecmivuw6vVsJQbA+Rie3Ikp+F5auoCDS7rFM6HyWe7mcmM0gqH8WRDneFiVYZ0RckJFxWw/tvu5NvPHQPNb4Wnhl6nPryizk4uUt0jTi2Y32mSNWdkqNUTheAWH64r9JTlyuysEdEbJL6RyO8/9aP8/LYMzz2wg9pqrqYVfVX49e8PHXgeySzUzRWrqal+nJCvgrGEy8QGf8lyey42xVWVdJKTdnFrg9RJZWR+E63N0BIdXkt733T3/LVh/6FEmUBe4afpCLYyGD8OdEtEndwNkcSvZ+P5YfnFU6ls7AR+Uyx5+cYqa2s54N/+o/sH97Lt372NdbUbWJt4ya3fP3i2E6eHtxG0FtDc3iD29wg+n0mUwNEUwddf2FaBddyhDkfHXHedM3b6Hn43yjRKhmZ2Y8ie9wWGXDEfuC9xVR+3nI2ABDP+DzwvuOveXUvt1+/hZVL13Pfz77Mvv4IVzTfzNLq1e71ken9vDS+i5nsNAFPNeGSJioCtcRzB9mx70HXq8/JqpZLWNbQztbH7yeglzOdnXCTMeBQcQK+dzos1VlpkSmCIGoDHzvR9fYla9l8wxa3J+CnTz3IwcH9LK1cQ0v1Wkq85Yf5daXAZL6fJ/b+kIOjv81ahV+4cuXr3JL7nv278Wh+1zKKxVVByt4TSfRmTnfsZ7VHqCXU8a5iheh32VdZoWPFlWxafyOtDRchegpE1BAtcoJ43d73P/T2PX5MH0FpoJwlda1u80Mml547PTPrB0Xr22cjid6pMx3zWW+Sagl1bCjWCJec7B5N1akMhXFwiCWirmUcOyiJUKDUBU2ANFeiKCr+lUiid/psjfc16RIrlq/vKlZsz6QPqVCsNn9jdtP3o2LZ66zKa9om1xLqWFH0C7cevWk6hWSLGeJDs7vs70cSveOv5RjPSadoS6hDFCVvKTY0iIJFuMhGiYU9Vkx0nitWpXaciVO7IBfkglyQC3JBLsi85X8BVr/MWHmc7fwAAAAASUVORK5CYII=",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAEw0lEQVR42u2baYhVZRjHf3fSsRQ3UibMmTYhKglthxbKDD+EWUQORdFEixVBn1qtiDGyhRaKECEMJCssKtQ+SH1wIKxok1tEkVFu2LRZWaljzr/zwiOEnHvue+Ys973c+8CZGc72vs9znuX9/593KpJoZemgxaVtgLYB2gZoG6ClZVSTfKRZwBzgLOBEoMvm/hvwRXT9bWA1sC/tyysBrwNmAn3AQqDb4/7NwA3A+6lGcQYI6OiQtEDSBknDSi/7JPWmGTMUD3BufhXwgH35LPIvcDnwTrOEwMXAE8BpOb7zT8sX34RcBY4D3gLey1l5JxOAlT5JvhEGGA3cC3xprlqUOA9YFFoIzAZWWFkrQ34GTgB2N9oDRlmC+7BE5Z1MBW5ttAccA7wcxfp5Dco1W6LxZ1h1KN0DFkTH5w1U/uAHuKTsEHAu/5hl+ckBrDOuKSoEOqOk1hOVnOPtt1uyTgNOt4QXiuwy/LA/qwGOAuYDF1jtdhl2TJMAv/PjcIIPGjzcAEmfKX5YkyLfC9MaoGKx8zhwdIYM/B2wDdgBDFptdi75O/AXsAcYsixdsTk5o48DJgFTzPN6zONOsqyeFsqfkwYNTpC0RiOXTyXNllQpCDWOl3SRpCWSNnkixx1x86kFSddnUH69TbBMGD1T0jJJexPm5Yw02ccA8zIov0pSZwP5hBmRZwwkzO+MQ5+JWwecO8J4fz6K9+ssnhsljhWaC7xR43q3z0Jo4ggGXhIltjuB4QCyvav1t0WIc2/MtS4fA+xOw6gZtH3I/g5FfgE+iTk/yacMbk4x0D1RuXoy0Lo/GHNurI8HfOQ5QH/AyjsZH3NujI8Bvga+r/Pyl6IfDwesvFtQnVwjP9Q1gIvlVQkvrwK3Bxbzh8opwPSY80O+cHh5QjnriEsmgcn1CajQywDbE7zA8fYbA4O7/xeHHW5J4Ai9CZGltWgko7Qdv/eoUdAhydKEOW3xBUMHjxUey9+fJC2WdGQArbXLEoDRcNwc6xEiPVYVjvCw/N/Aa1HyedFKadlJcrrxj1NqXN9q/GAqTtA99IznBBx+vxH4APgKeNBa2WWIa7a8mqB87fWNJ/bengEhViOI3S/pTIPaRbj+cx7zuCPuWd8BepWP7JS0UtK1kqblpPxNHuO6+D82S3vcrazWApfm6Lay7u2AcXUbbQWaJnfMtTZ4Z537BowTzESLd9t2lIkFxrIDMB8Dn1lCq1rpOhBzr2uxbfCcz5XAm3n0BfoMB5Qpjjj91lDqD8BOO9dvZGk9qRqFfyAPA1Ss1C1sEircKTcPeJeEdX3aFy4yqrsZZFmS8mRojc2yxDUuYOVX+3CUI22ObrItaQrU7R1Rc7UPQZulO/w6cF9gyju42wvc7UvQZm2Pu7bZU4Eo79YDp9qH8ZY89gfcZT2BRslW22M433iMlAGTz3LUJdNHVK7sknS/pLFZ5p73HqGbzRuK3DPwB/AC8DTwa2b2tIBNUmcDr9iukTxlmym+3FrrOdWM4trXz0ran9HNhyStk3SFpNFFzLXobXJuM8NiS1Kdns/sMfS2xgDMYJETLGunaJchsjnWsJhqFcjRaD8a0Kkaa+OOf8oqIZX2P062uLQN0DZA2wBtA7S0/AfsnnCFmB8vigAAAABJRU5ErkJggg==",
        source: "https://sambanova.ai/hubfs/sambanova-favicon.png",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "2da6598014583d1eac089945c29066363caed53937ee8bee6b7ebc98aac42442",
        bytes64: 4133,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.875,
          ok: true
        }
      },
      huggingface: {
        color64: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI5NSIgaGVpZ2h0PSI4OCIgZmlsbD0ibm9uZSI+Cgk8cGF0aCBmaWxsPSIjRkZEMjFFIiBkPSJNNDcuMjEgNzYuNWEzNC43NSAzNC43NSAwIDEgMCAwLTY5LjUgMzQuNzUgMzQuNzUgMCAwIDAgMCA2OS41WiIgLz4KCTxwYXRoCgkJZmlsbD0iI0ZGOUQwQiIKCQlkPSJNODEuOTYgNDEuNzVhMzQuNzUgMzQuNzUgMCAxIDAtNjkuNSAwIDM0Ljc1IDM0Ljc1IDAgMCAwIDY5LjUgMFptLTczLjUgMGEzOC43NSAzOC43NSAwIDEgMSA3Ny41IDAgMzguNzUgMzguNzUgMCAwIDEtNzcuNSAwWiIKCS8+Cgk8cGF0aAoJCWZpbGw9IiMzQTNCNDUiCgkJZD0iTTU4LjUgMzIuM2MxLjI4LjQ0IDEuNzggMy4wNiAzLjA3IDIuMzhhNSA1IDAgMSAwLTYuNzYtMi4wN2MuNjEgMS4xNSAyLjU1LS43MiAzLjctLjMyWk0zNC45NSAzMi4zYy0xLjI4LjQ0LTEuNzkgMy4wNi0zLjA3IDIuMzhhNSA1IDAgMSAxIDYuNzYtMi4wN2MtLjYxIDEuMTUtMi41Ni0uNzItMy43LS4zMloiCgkvPgoJPHBhdGgKCQlmaWxsPSIjRkYzMjNEIgoJCWQ9Ik00Ni45NiA1Ni4yOWM5LjgzIDAgMTMtOC43NiAxMy0xMy4yNiAwLTIuMzQtMS41Ny0xLjYtNC4wOS0uMzYtMi4zMyAxLjE1LTUuNDYgMi43NC04LjkgMi43NC03LjE5IDAtMTMtNi44OC0xMy0yLjM4czMuMTYgMTMuMjYgMTMgMTMuMjZaIgoJLz4KCTxwYXRoCgkJZmlsbD0iIzNBM0I0NSIKCQlmaWxsLXJ1bGU9ImV2ZW5vZGQiCgkJZD0iTTM5LjQzIDU0YTguNyA4LjcgMCAwIDEgNS4zLTQuNDljLjQtLjEyLjgxLjU3IDEuMjQgMS4yOC40LjY4LjgyIDEuMzcgMS4yNCAxLjM3LjQ1IDAgLjktLjY4IDEuMzMtMS4zNS40NS0uNy44OS0xLjM4IDEuMzItMS4yNWE4LjYxIDguNjEgMCAwIDEgNSA0LjE3YzMuNzMtMi45NCA1LjEtNy43NCA1LjEtMTAuNyAwLTIuMzQtMS41Ny0xLjYtNC4wOS0uMzZsLS4xNC4wN2MtMi4zMSAxLjE1LTUuMzkgMi42Ny04Ljc3IDIuNjdzLTYuNDUtMS41Mi04Ljc3LTIuNjdjLTIuNi0xLjI5LTQuMjMtMi4xLTQuMjMuMjkgMCAzLjA1IDEuNDYgOC4wNiA1LjQ3IDEwLjk3WiIKCQljbGlwLXJ1bGU9ImV2ZW5vZGQiCgkvPgoJPHBhdGgKCQlmaWxsPSIjRkY5RDBCIgoJCWQ9Ik03MC43MSAzN2EzLjI1IDMuMjUgMCAxIDAgMC02LjUgMy4yNSAzLjI1IDAgMCAwIDAgNi41Wk0yNC4yMSAzN2EzLjI1IDMuMjUgMCAxIDAgMC02LjUgMy4yNSAzLjI1IDAgMCAwIDAgNi41Wk0xNy41MiA0OGMtMS42MiAwLTMuMDYuNjYtNC4wNyAxLjg3YTUuOTcgNS45NyAwIDAgMC0xLjMzIDMuNzYgNy4xIDcuMSAwIDAgMC0xLjk0LS4zYy0xLjU1IDAtMi45NS41OS0zLjk0IDEuNjZhNS44IDUuOCAwIDAgMC0uOCA3IDUuMyA1LjMgMCAwIDAtMS43OSAyLjgyYy0uMjQuOS0uNDggMi44LjggNC43NGE1LjIyIDUuMjIgMCAwIDAtLjM3IDUuMDJjMS4wMiAyLjMyIDMuNTcgNC4xNCA4LjUyIDYuMSAzLjA3IDEuMjIgNS44OSAyIDUuOTEgMi4wMWE0NC4zMyA0NC4zMyAwIDAgMCAxMC45MyAxLjZjNS44NiAwIDEwLjA1LTEuOCAxMi40Ni01LjM0IDMuODgtNS42OSAzLjMzLTEwLjktMS43LTE1LjkyLTIuNzctMi43OC00LjYyLTYuODctNS03Ljc3LS43OC0yLjY2LTIuODQtNS42Mi02LjI1LTUuNjJhNS43IDUuNyAwIDAgMC00LjYgMi40NmMtMS0xLjI2LTEuOTgtMi4yNS0yLjg2LTIuODJBNy40IDcuNCAwIDAgMCAxNy41MiA0OFptMCA0Yy41MSAwIDEuMTQuMjIgMS44Mi42NSAyLjE0IDEuMzYgNi4yNSA4LjQzIDcuNzYgMTEuMTguNS45MiAxLjM3IDEuMzEgMi4xNCAxLjMxIDEuNTUgMCAyLjc1LTEuNTMuMTUtMy40OC0zLjkyLTIuOTMtMi41NS03LjcyLS42OC04LjAxLjA4LS4wMi4xNy0uMDIuMjQtLjAyIDEuNyAwIDIuNDUgMi45MyAyLjQ1IDIuOTNzMi4yIDUuNTIgNS45OCA5LjNjMy43NyAzLjc3IDMuOTcgNi44IDEuMjIgMTAuODMtMS44OCAyLjc1LTUuNDcgMy41OC05LjE2IDMuNTgtMy44MSAwLTcuNzMtLjktOS45Mi0xLjQ2LS4xMS0uMDMtMTMuNDUtMy44LTExLjc2LTcgLjI4LS41NC43NS0uNzYgMS4zNC0uNzYgMi4zOCAwIDYuNyAzLjU0IDguNTcgMy41NC40MSAwIC43LS4xNy44My0uNi43OS0yLjg1LTEyLjA2LTQuMDUtMTAuOTgtOC4xNy4yLS43My43MS0xLjAyIDEuNDQtMS4wMiAzLjE0IDAgMTAuMiA1LjUzIDExLjY4IDUuNTMuMTEgMCAuMi0uMDMuMjQtLjEuNzQtMS4yLjMzLTIuMDQtNC45LTUuMi01LjIxLTMuMTYtOC44OC01LjA2LTYuOC03LjMzLjI0LS4yNi41OC0uMzggMS0uMzggMy4xNyAwIDEwLjY2IDYuODIgMTAuNjYgNi44MnMyLjAyIDIuMSAzLjI1IDIuMWMuMjggMCAuNTItLjEuNjgtLjM4Ljg2LTEuNDYtOC4wNi04LjIyLTguNTYtMTEuMDEtLjM0LTEuOS4yNC0yLjg1IDEuMzEtMi44NVoiCgkvPgoJPHBhdGgKCQlmaWxsPSIjRkZEMjFFIgoJCWQ9Ik0zOC42IDc2LjY5YzIuNzUtNC4wNCAyLjU1LTcuMDctMS4yMi0xMC44NC0zLjc4LTMuNzctNS45OC05LjMtNS45OC05LjNzLS44Mi0zLjItMi42OS0yLjljLTEuODcuMy0zLjI0IDUuMDguNjggOC4wMSAzLjkxIDIuOTMtLjc4IDQuOTItMi4yOSAyLjE3LTEuNS0yLjc1LTUuNjItOS44Mi03Ljc2LTExLjE4LTIuMTMtMS4zNS0zLjYzLS42LTMuMTMgMi4yLjUgMi43OSA5LjQzIDkuNTUgOC41NiAxMS0uODcgMS40Ny0zLjkzLTEuNzEtMy45My0xLjcxcy05LjU3LTguNzEtMTEuNjYtNi40NGMtMi4wOCAyLjI3IDEuNTkgNC4xNyA2LjggNy4zMyA1LjIzIDMuMTYgNS42NCA0IDQuOSA1LjItLjc1IDEuMi0xMi4yOC04LjUzLTEzLjM2LTQuNC0xLjA4IDQuMTEgMTEuNzcgNS4zIDEwLjk4IDguMTUtLjggMi44NS05LjA2LTUuMzgtMTAuNzQtMi4xOC0xLjcgMy4yMSAxMS42NSA2Ljk4IDExLjc2IDcuMDEgNC4zIDEuMTIgMTUuMjUgMy40OSAxOS4wOC0yLjEyWiIKCS8+Cgk8cGF0aAoJCWZpbGw9IiNGRjlEMEIiCgkJZD0iTTc3LjQgNDhjMS42MiAwIDMuMDcuNjYgNC4wNyAxLjg3YTUuOTcgNS45NyAwIDAgMSAxLjMzIDMuNzYgNy4xIDcuMSAwIDAgMSAxLjk1LS4zYzEuNTUgMCAyLjk1LjU5IDMuOTQgMS42NmE1LjggNS44IDAgMCAxIC44IDcgNS4zIDUuMyAwIDAgMSAxLjc4IDIuODJjLjI0LjkuNDggMi44LS44IDQuNzRhNS4yMiA1LjIyIDAgMCAxIC4zNyA1LjAyYy0xLjAyIDIuMzItMy41NyA0LjE0LTguNTEgNi4xLTMuMDggMS4yMi01LjkgMi01LjkyIDIuMDFhNDQuMzMgNDQuMzMgMCAwIDEtMTAuOTMgMS42Yy01Ljg2IDAtMTAuMDUtMS44LTEyLjQ2LTUuMzQtMy44OC01LjY5LTMuMzMtMTAuOSAxLjctMTUuOTIgMi43OC0yLjc4IDQuNjMtNi44NyA1LjAxLTcuNzcuNzgtMi42NiAyLjgzLTUuNjIgNi4yNC01LjYyYTUuNyA1LjcgMCAwIDEgNC42IDIuNDZjMS0xLjI2IDEuOTgtMi4yNSAyLjg3LTIuODJBNy40IDcuNCAwIDAgMSA3Ny40IDQ4Wm0wIDRjLS41MSAwLTEuMTMuMjItMS44Mi42NS0yLjEzIDEuMzYtNi4yNSA4LjQzLTcuNzYgMTEuMThhMi40MyAyLjQzIDAgMCAxLTIuMTQgMS4zMWMtMS41NCAwLTIuNzUtMS41My0uMTQtMy40OCAzLjkxLTIuOTMgMi41NC03LjcyLjY3LTguMDFhMS41NCAxLjU0IDAgMCAwLS4yNC0uMDJjLTEuNyAwLTIuNDUgMi45My0yLjQ1IDIuOTNzLTIuMiA1LjUyLTUuOTcgOS4zYy0zLjc4IDMuNzctMy45OCA2LjgtMS4yMiAxMC44MyAxLjg3IDIuNzUgNS40NyAzLjU4IDkuMTUgMy41OCAzLjgyIDAgNy43My0uOSA5LjkzLTEuNDYuMS0uMDMgMTMuNDUtMy44IDExLjc2LTctLjI5LS41NC0uNzUtLjc2LTEuMzQtLjc2LTIuMzggMC02LjcxIDMuNTQtOC41NyAzLjU0LS40MiAwLS43MS0uMTctLjgzLS42LS44LTIuODUgMTIuMDUtNC4wNSAxMC45Ny04LjE3LS4xOS0uNzMtLjctMS4wMi0xLjQ0LTEuMDItMy4xNCAwLTEwLjIgNS41My0xMS42OCA1LjUzLS4xIDAtLjE5LS4wMy0uMjMtLjEtLjc0LTEuMi0uMzQtMi4wNCA0Ljg4LTUuMiA1LjIzLTMuMTYgOC45LTUuMDYgNi44LTcuMzMtLjIzLS4yNi0uNTctLjM4LS45OC0uMzgtMy4xOCAwLTEwLjY3IDYuODItMTAuNjcgNi44MnMtMi4wMiAyLjEtMy4yNCAyLjFhLjc0Ljc0IDAgMCAxLS42OC0uMzhjLS44Ny0xLjQ2IDguMDUtOC4yMiA4LjU1LTExLjAxLjM0LTEuOS0uMjQtMi44NS0xLjMxLTIuODVaIgoJLz4KCTxwYXRoCgkJZmlsbD0iI0ZGRDIxRSIKCQlkPSJNNTYuMzMgNzYuNjljLTIuNzUtNC4wNC0yLjU2LTcuMDcgMS4yMi0xMC44NCAzLjc3LTMuNzcgNS45Ny05LjMgNS45Ny05LjNzLjgyLTMuMiAyLjctMi45YzEuODYuMyAzLjIzIDUuMDgtLjY4IDguMDEtMy45MiAyLjkzLjc4IDQuOTIgMi4yOCAyLjE3IDEuNTEtMi43NSA1LjYzLTkuODIgNy43Ni0xMS4xOCAyLjEzLTEuMzUgMy42NC0uNiAzLjEzIDIuMi0uNSAyLjc5LTkuNDIgOS41NS04LjU1IDExIC44NiAxLjQ3IDMuOTItMS43MSAzLjkyLTEuNzFzOS41OC04LjcxIDExLjY2LTYuNDRjMi4wOCAyLjI3LTEuNTggNC4xNy02LjggNy4zMy01LjIzIDMuMTYtNS42MyA0LTQuOSA1LjIuNzUgMS4yIDEyLjI4LTguNTMgMTMuMzYtNC40IDEuMDggNC4xMS0xMS43NiA1LjMtMTAuOTcgOC4xNS44IDIuODUgOS4wNS01LjM4IDEwLjc0LTIuMTggMS42OSAzLjIxLTExLjY1IDYuOTgtMTEuNzYgNy4wMS00LjMxIDEuMTItMTUuMjYgMy40OS0xOS4wOC0yLjEyWiIKCS8+Cjwvc3ZnPg==",
        color128: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI5NSIgaGVpZ2h0PSI4OCIgZmlsbD0ibm9uZSI+Cgk8cGF0aCBmaWxsPSIjRkZEMjFFIiBkPSJNNDcuMjEgNzYuNWEzNC43NSAzNC43NSAwIDEgMCAwLTY5LjUgMzQuNzUgMzQuNzUgMCAwIDAgMCA2OS41WiIgLz4KCTxwYXRoCgkJZmlsbD0iI0ZGOUQwQiIKCQlkPSJNODEuOTYgNDEuNzVhMzQuNzUgMzQuNzUgMCAxIDAtNjkuNSAwIDM0Ljc1IDM0Ljc1IDAgMCAwIDY5LjUgMFptLTczLjUgMGEzOC43NSAzOC43NSAwIDEgMSA3Ny41IDAgMzguNzUgMzguNzUgMCAwIDEtNzcuNSAwWiIKCS8+Cgk8cGF0aAoJCWZpbGw9IiMzQTNCNDUiCgkJZD0iTTU4LjUgMzIuM2MxLjI4LjQ0IDEuNzggMy4wNiAzLjA3IDIuMzhhNSA1IDAgMSAwLTYuNzYtMi4wN2MuNjEgMS4xNSAyLjU1LS43MiAzLjctLjMyWk0zNC45NSAzMi4zYy0xLjI4LjQ0LTEuNzkgMy4wNi0zLjA3IDIuMzhhNSA1IDAgMSAxIDYuNzYtMi4wN2MtLjYxIDEuMTUtMi41Ni0uNzItMy43LS4zMloiCgkvPgoJPHBhdGgKCQlmaWxsPSIjRkYzMjNEIgoJCWQ9Ik00Ni45NiA1Ni4yOWM5LjgzIDAgMTMtOC43NiAxMy0xMy4yNiAwLTIuMzQtMS41Ny0xLjYtNC4wOS0uMzYtMi4zMyAxLjE1LTUuNDYgMi43NC04LjkgMi43NC03LjE5IDAtMTMtNi44OC0xMy0yLjM4czMuMTYgMTMuMjYgMTMgMTMuMjZaIgoJLz4KCTxwYXRoCgkJZmlsbD0iIzNBM0I0NSIKCQlmaWxsLXJ1bGU9ImV2ZW5vZGQiCgkJZD0iTTM5LjQzIDU0YTguNyA4LjcgMCAwIDEgNS4zLTQuNDljLjQtLjEyLjgxLjU3IDEuMjQgMS4yOC40LjY4LjgyIDEuMzcgMS4yNCAxLjM3LjQ1IDAgLjktLjY4IDEuMzMtMS4zNS40NS0uNy44OS0xLjM4IDEuMzItMS4yNWE4LjYxIDguNjEgMCAwIDEgNSA0LjE3YzMuNzMtMi45NCA1LjEtNy43NCA1LjEtMTAuNyAwLTIuMzQtMS41Ny0xLjYtNC4wOS0uMzZsLS4xNC4wN2MtMi4zMSAxLjE1LTUuMzkgMi42Ny04Ljc3IDIuNjdzLTYuNDUtMS41Mi04Ljc3LTIuNjdjLTIuNi0xLjI5LTQuMjMtMi4xLTQuMjMuMjkgMCAzLjA1IDEuNDYgOC4wNiA1LjQ3IDEwLjk3WiIKCQljbGlwLXJ1bGU9ImV2ZW5vZGQiCgkvPgoJPHBhdGgKCQlmaWxsPSIjRkY5RDBCIgoJCWQ9Ik03MC43MSAzN2EzLjI1IDMuMjUgMCAxIDAgMC02LjUgMy4yNSAzLjI1IDAgMCAwIDAgNi41Wk0yNC4yMSAzN2EzLjI1IDMuMjUgMCAxIDAgMC02LjUgMy4yNSAzLjI1IDAgMCAwIDAgNi41Wk0xNy41MiA0OGMtMS42MiAwLTMuMDYuNjYtNC4wNyAxLjg3YTUuOTcgNS45NyAwIDAgMC0xLjMzIDMuNzYgNy4xIDcuMSAwIDAgMC0xLjk0LS4zYy0xLjU1IDAtMi45NS41OS0zLjk0IDEuNjZhNS44IDUuOCAwIDAgMC0uOCA3IDUuMyA1LjMgMCAwIDAtMS43OSAyLjgyYy0uMjQuOS0uNDggMi44LjggNC43NGE1LjIyIDUuMjIgMCAwIDAtLjM3IDUuMDJjMS4wMiAyLjMyIDMuNTcgNC4xNCA4LjUyIDYuMSAzLjA3IDEuMjIgNS44OSAyIDUuOTEgMi4wMWE0NC4zMyA0NC4zMyAwIDAgMCAxMC45MyAxLjZjNS44NiAwIDEwLjA1LTEuOCAxMi40Ni01LjM0IDMuODgtNS42OSAzLjMzLTEwLjktMS43LTE1LjkyLTIuNzctMi43OC00LjYyLTYuODctNS03Ljc3LS43OC0yLjY2LTIuODQtNS42Mi02LjI1LTUuNjJhNS43IDUuNyAwIDAgMC00LjYgMi40NmMtMS0xLjI2LTEuOTgtMi4yNS0yLjg2LTIuODJBNy40IDcuNCAwIDAgMCAxNy41MiA0OFptMCA0Yy41MSAwIDEuMTQuMjIgMS44Mi42NSAyLjE0IDEuMzYgNi4yNSA4LjQzIDcuNzYgMTEuMTguNS45MiAxLjM3IDEuMzEgMi4xNCAxLjMxIDEuNTUgMCAyLjc1LTEuNTMuMTUtMy40OC0zLjkyLTIuOTMtMi41NS03LjcyLS42OC04LjAxLjA4LS4wMi4xNy0uMDIuMjQtLjAyIDEuNyAwIDIuNDUgMi45MyAyLjQ1IDIuOTNzMi4yIDUuNTIgNS45OCA5LjNjMy43NyAzLjc3IDMuOTcgNi44IDEuMjIgMTAuODMtMS44OCAyLjc1LTUuNDcgMy41OC05LjE2IDMuNTgtMy44MSAwLTcuNzMtLjktOS45Mi0xLjQ2LS4xMS0uMDMtMTMuNDUtMy44LTExLjc2LTcgLjI4LS41NC43NS0uNzYgMS4zNC0uNzYgMi4zOCAwIDYuNyAzLjU0IDguNTcgMy41NC40MSAwIC43LS4xNy44My0uNi43OS0yLjg1LTEyLjA2LTQuMDUtMTAuOTgtOC4xNy4yLS43My43MS0xLjAyIDEuNDQtMS4wMiAzLjE0IDAgMTAuMiA1LjUzIDExLjY4IDUuNTMuMTEgMCAuMi0uMDMuMjQtLjEuNzQtMS4yLjMzLTIuMDQtNC45LTUuMi01LjIxLTMuMTYtOC44OC01LjA2LTYuOC03LjMzLjI0LS4yNi41OC0uMzggMS0uMzggMy4xNyAwIDEwLjY2IDYuODIgMTAuNjYgNi44MnMyLjAyIDIuMSAzLjI1IDIuMWMuMjggMCAuNTItLjEuNjgtLjM4Ljg2LTEuNDYtOC4wNi04LjIyLTguNTYtMTEuMDEtLjM0LTEuOS4yNC0yLjg1IDEuMzEtMi44NVoiCgkvPgoJPHBhdGgKCQlmaWxsPSIjRkZEMjFFIgoJCWQ9Ik0zOC42IDc2LjY5YzIuNzUtNC4wNCAyLjU1LTcuMDctMS4yMi0xMC44NC0zLjc4LTMuNzctNS45OC05LjMtNS45OC05LjNzLS44Mi0zLjItMi42OS0yLjljLTEuODcuMy0zLjI0IDUuMDguNjggOC4wMSAzLjkxIDIuOTMtLjc4IDQuOTItMi4yOSAyLjE3LTEuNS0yLjc1LTUuNjItOS44Mi03Ljc2LTExLjE4LTIuMTMtMS4zNS0zLjYzLS42LTMuMTMgMi4yLjUgMi43OSA5LjQzIDkuNTUgOC41NiAxMS0uODcgMS40Ny0zLjkzLTEuNzEtMy45My0xLjcxcy05LjU3LTguNzEtMTEuNjYtNi40NGMtMi4wOCAyLjI3IDEuNTkgNC4xNyA2LjggNy4zMyA1LjIzIDMuMTYgNS42NCA0IDQuOSA1LjItLjc1IDEuMi0xMi4yOC04LjUzLTEzLjM2LTQuNC0xLjA4IDQuMTEgMTEuNzcgNS4zIDEwLjk4IDguMTUtLjggMi44NS05LjA2LTUuMzgtMTAuNzQtMi4xOC0xLjcgMy4yMSAxMS42NSA2Ljk4IDExLjc2IDcuMDEgNC4zIDEuMTIgMTUuMjUgMy40OSAxOS4wOC0yLjEyWiIKCS8+Cgk8cGF0aAoJCWZpbGw9IiNGRjlEMEIiCgkJZD0iTTc3LjQgNDhjMS42MiAwIDMuMDcuNjYgNC4wNyAxLjg3YTUuOTcgNS45NyAwIDAgMSAxLjMzIDMuNzYgNy4xIDcuMSAwIDAgMSAxLjk1LS4zYzEuNTUgMCAyLjk1LjU5IDMuOTQgMS42NmE1LjggNS44IDAgMCAxIC44IDcgNS4zIDUuMyAwIDAgMSAxLjc4IDIuODJjLjI0LjkuNDggMi44LS44IDQuNzRhNS4yMiA1LjIyIDAgMCAxIC4zNyA1LjAyYy0xLjAyIDIuMzItMy41NyA0LjE0LTguNTEgNi4xLTMuMDggMS4yMi01LjkgMi01LjkyIDIuMDFhNDQuMzMgNDQuMzMgMCAwIDEtMTAuOTMgMS42Yy01Ljg2IDAtMTAuMDUtMS44LTEyLjQ2LTUuMzQtMy44OC01LjY5LTMuMzMtMTAuOSAxLjctMTUuOTIgMi43OC0yLjc4IDQuNjMtNi44NyA1LjAxLTcuNzcuNzgtMi42NiAyLjgzLTUuNjIgNi4yNC01LjYyYTUuNyA1LjcgMCAwIDEgNC42IDIuNDZjMS0xLjI2IDEuOTgtMi4yNSAyLjg3LTIuODJBNy40IDcuNCAwIDAgMSA3Ny40IDQ4Wm0wIDRjLS41MSAwLTEuMTMuMjItMS44Mi42NS0yLjEzIDEuMzYtNi4yNSA4LjQzLTcuNzYgMTEuMThhMi40MyAyLjQzIDAgMCAxLTIuMTQgMS4zMWMtMS41NCAwLTIuNzUtMS41My0uMTQtMy40OCAzLjkxLTIuOTMgMi41NC03LjcyLjY3LTguMDFhMS41NCAxLjU0IDAgMCAwLS4yNC0uMDJjLTEuNyAwLTIuNDUgMi45My0yLjQ1IDIuOTNzLTIuMiA1LjUyLTUuOTcgOS4zYy0zLjc4IDMuNzctMy45OCA2LjgtMS4yMiAxMC44MyAxLjg3IDIuNzUgNS40NyAzLjU4IDkuMTUgMy41OCAzLjgyIDAgNy43My0uOSA5LjkzLTEuNDYuMS0uMDMgMTMuNDUtMy44IDExLjc2LTctLjI5LS41NC0uNzUtLjc2LTEuMzQtLjc2LTIuMzggMC02LjcxIDMuNTQtOC41NyAzLjU0LS40MiAwLS43MS0uMTctLjgzLS42LS44LTIuODUgMTIuMDUtNC4wNSAxMC45Ny04LjE3LS4xOS0uNzMtLjctMS4wMi0xLjQ0LTEuMDItMy4xNCAwLTEwLjIgNS41My0xMS42OCA1LjUzLS4xIDAtLjE5LS4wMy0uMjMtLjEtLjc0LTEuMi0uMzQtMi4wNCA0Ljg4LTUuMiA1LjIzLTMuMTYgOC45LTUuMDYgNi44LTcuMzMtLjIzLS4yNi0uNTctLjM4LS45OC0uMzgtMy4xOCAwLTEwLjY3IDYuODItMTAuNjcgNi44MnMtMi4wMiAyLjEtMy4yNCAyLjFhLjc0Ljc0IDAgMCAxLS42OC0uMzhjLS44Ny0xLjQ2IDguMDUtOC4yMiA4LjU1LTExLjAxLjM0LTEuOS0uMjQtMi44NS0xLjMxLTIuODVaIgoJLz4KCTxwYXRoCgkJZmlsbD0iI0ZGRDIxRSIKCQlkPSJNNTYuMzMgNzYuNjljLTIuNzUtNC4wNC0yLjU2LTcuMDcgMS4yMi0xMC44NCAzLjc3LTMuNzcgNS45Ny05LjMgNS45Ny05LjNzLjgyLTMuMiAyLjctMi45YzEuODYuMyAzLjIzIDUuMDgtLjY4IDguMDEtMy45MiAyLjkzLjc4IDQuOTIgMi4yOCAyLjE3IDEuNTEtMi43NSA1LjYzLTkuODIgNy43Ni0xMS4xOCAyLjEzLTEuMzUgMy42NC0uNiAzLjEzIDIuMi0uNSAyLjc5LTkuNDIgOS41NS04LjU1IDExIC44NiAxLjQ3IDMuOTItMS43MSAzLjkyLTEuNzFzOS41OC04LjcxIDExLjY2LTYuNDRjMi4wOCAyLjI3LTEuNTggNC4xNy02LjggNy4zMy01LjIzIDMuMTYtNS42MyA0LTQuOSA1LjIuNzUgMS4yIDEyLjI4LTguNTMgMTMuMzYtNC40IDEuMDggNC4xMS0xMS43NiA1LjMtMTAuOTcgOC4xNS44IDIuODUgOS4wNS01LjM4IDEwLjc0LTIuMTggMS42OSAzLjIxLTExLjY1IDYuOTgtMTEuNzYgNy4wMS00LjMxIDEuMTItMTUuMjYgMy40OS0xOS4wOC0yLjEyWiIKCS8+Cjwvc3ZnPg==",
        mono64: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI5NSIgaGVpZ2h0PSI4OCIgZmlsbD0ibm9uZSI+Cgk8cGF0aCBmaWxsPSIjRkZEMjFFIiBkPSJNNDcuMjEgNzYuNWEzNC43NSAzNC43NSAwIDEgMCAwLTY5LjUgMzQuNzUgMzQuNzUgMCAwIDAgMCA2OS41WiIgLz4KCTxwYXRoCgkJZmlsbD0iI0ZGOUQwQiIKCQlkPSJNODEuOTYgNDEuNzVhMzQuNzUgMzQuNzUgMCAxIDAtNjkuNSAwIDM0Ljc1IDM0Ljc1IDAgMCAwIDY5LjUgMFptLTczLjUgMGEzOC43NSAzOC43NSAwIDEgMSA3Ny41IDAgMzguNzUgMzguNzUgMCAwIDEtNzcuNSAwWiIKCS8+Cgk8cGF0aAoJCWZpbGw9IiMzQTNCNDUiCgkJZD0iTTU4LjUgMzIuM2MxLjI4LjQ0IDEuNzggMy4wNiAzLjA3IDIuMzhhNSA1IDAgMSAwLTYuNzYtMi4wN2MuNjEgMS4xNSAyLjU1LS43MiAzLjctLjMyWk0zNC45NSAzMi4zYy0xLjI4LjQ0LTEuNzkgMy4wNi0zLjA3IDIuMzhhNSA1IDAgMSAxIDYuNzYtMi4wN2MtLjYxIDEuMTUtMi41Ni0uNzItMy43LS4zMloiCgkvPgoJPHBhdGgKCQlmaWxsPSIjRkYzMjNEIgoJCWQ9Ik00Ni45NiA1Ni4yOWM5LjgzIDAgMTMtOC43NiAxMy0xMy4yNiAwLTIuMzQtMS41Ny0xLjYtNC4wOS0uMzYtMi4zMyAxLjE1LTUuNDYgMi43NC04LjkgMi43NC03LjE5IDAtMTMtNi44OC0xMy0yLjM4czMuMTYgMTMuMjYgMTMgMTMuMjZaIgoJLz4KCTxwYXRoCgkJZmlsbD0iIzNBM0I0NSIKCQlmaWxsLXJ1bGU9ImV2ZW5vZGQiCgkJZD0iTTM5LjQzIDU0YTguNyA4LjcgMCAwIDEgNS4zLTQuNDljLjQtLjEyLjgxLjU3IDEuMjQgMS4yOC40LjY4LjgyIDEuMzcgMS4yNCAxLjM3LjQ1IDAgLjktLjY4IDEuMzMtMS4zNS40NS0uNy44OS0xLjM4IDEuMzItMS4yNWE4LjYxIDguNjEgMCAwIDEgNSA0LjE3YzMuNzMtMi45NCA1LjEtNy43NCA1LjEtMTAuNyAwLTIuMzQtMS41Ny0xLjYtNC4wOS0uMzZsLS4xNC4wN2MtMi4zMSAxLjE1LTUuMzkgMi42Ny04Ljc3IDIuNjdzLTYuNDUtMS41Mi04Ljc3LTIuNjdjLTIuNi0xLjI5LTQuMjMtMi4xLTQuMjMuMjkgMCAzLjA1IDEuNDYgOC4wNiA1LjQ3IDEwLjk3WiIKCQljbGlwLXJ1bGU9ImV2ZW5vZGQiCgkvPgoJPHBhdGgKCQlmaWxsPSIjRkY5RDBCIgoJCWQ9Ik03MC43MSAzN2EzLjI1IDMuMjUgMCAxIDAgMC02LjUgMy4yNSAzLjI1IDAgMCAwIDAgNi41Wk0yNC4yMSAzN2EzLjI1IDMuMjUgMCAxIDAgMC02LjUgMy4yNSAzLjI1IDAgMCAwIDAgNi41Wk0xNy41MiA0OGMtMS42MiAwLTMuMDYuNjYtNC4wNyAxLjg3YTUuOTcgNS45NyAwIDAgMC0xLjMzIDMuNzYgNy4xIDcuMSAwIDAgMC0xLjk0LS4zYy0xLjU1IDAtMi45NS41OS0zLjk0IDEuNjZhNS44IDUuOCAwIDAgMC0uOCA3IDUuMyA1LjMgMCAwIDAtMS43OSAyLjgyYy0uMjQuOS0uNDggMi44LjggNC43NGE1LjIyIDUuMjIgMCAwIDAtLjM3IDUuMDJjMS4wMiAyLjMyIDMuNTcgNC4xNCA4LjUyIDYuMSAzLjA3IDEuMjIgNS44OSAyIDUuOTEgMi4wMWE0NC4zMyA0NC4zMyAwIDAgMCAxMC45MyAxLjZjNS44NiAwIDEwLjA1LTEuOCAxMi40Ni01LjM0IDMuODgtNS42OSAzLjMzLTEwLjktMS43LTE1LjkyLTIuNzctMi43OC00LjYyLTYuODctNS03Ljc3LS43OC0yLjY2LTIuODQtNS42Mi02LjI1LTUuNjJhNS43IDUuNyAwIDAgMC00LjYgMi40NmMtMS0xLjI2LTEuOTgtMi4yNS0yLjg2LTIuODJBNy40IDcuNCAwIDAgMCAxNy41MiA0OFptMCA0Yy41MSAwIDEuMTQuMjIgMS44Mi42NSAyLjE0IDEuMzYgNi4yNSA4LjQzIDcuNzYgMTEuMTguNS45MiAxLjM3IDEuMzEgMi4xNCAxLjMxIDEuNTUgMCAyLjc1LTEuNTMuMTUtMy40OC0zLjkyLTIuOTMtMi41NS03LjcyLS42OC04LjAxLjA4LS4wMi4xNy0uMDIuMjQtLjAyIDEuNyAwIDIuNDUgMi45MyAyLjQ1IDIuOTNzMi4yIDUuNTIgNS45OCA5LjNjMy43NyAzLjc3IDMuOTcgNi44IDEuMjIgMTAuODMtMS44OCAyLjc1LTUuNDcgMy41OC05LjE2IDMuNTgtMy44MSAwLTcuNzMtLjktOS45Mi0xLjQ2LS4xMS0uMDMtMTMuNDUtMy44LTExLjc2LTcgLjI4LS41NC43NS0uNzYgMS4zNC0uNzYgMi4zOCAwIDYuNyAzLjU0IDguNTcgMy41NC40MSAwIC43LS4xNy44My0uNi43OS0yLjg1LTEyLjA2LTQuMDUtMTAuOTgtOC4xNy4yLS43My43MS0xLjAyIDEuNDQtMS4wMiAzLjE0IDAgMTAuMiA1LjUzIDExLjY4IDUuNTMuMTEgMCAuMi0uMDMuMjQtLjEuNzQtMS4yLjMzLTIuMDQtNC45LTUuMi01LjIxLTMuMTYtOC44OC01LjA2LTYuOC03LjMzLjI0LS4yNi41OC0uMzggMS0uMzggMy4xNyAwIDEwLjY2IDYuODIgMTAuNjYgNi44MnMyLjAyIDIuMSAzLjI1IDIuMWMuMjggMCAuNTItLjEuNjgtLjM4Ljg2LTEuNDYtOC4wNi04LjIyLTguNTYtMTEuMDEtLjM0LTEuOS4yNC0yLjg1IDEuMzEtMi44NVoiCgkvPgoJPHBhdGgKCQlmaWxsPSIjRkZEMjFFIgoJCWQ9Ik0zOC42IDc2LjY5YzIuNzUtNC4wNCAyLjU1LTcuMDctMS4yMi0xMC44NC0zLjc4LTMuNzctNS45OC05LjMtNS45OC05LjNzLS44Mi0zLjItMi42OS0yLjljLTEuODcuMy0zLjI0IDUuMDguNjggOC4wMSAzLjkxIDIuOTMtLjc4IDQuOTItMi4yOSAyLjE3LTEuNS0yLjc1LTUuNjItOS44Mi03Ljc2LTExLjE4LTIuMTMtMS4zNS0zLjYzLS42LTMuMTMgMi4yLjUgMi43OSA5LjQzIDkuNTUgOC41NiAxMS0uODcgMS40Ny0zLjkzLTEuNzEtMy45My0xLjcxcy05LjU3LTguNzEtMTEuNjYtNi40NGMtMi4wOCAyLjI3IDEuNTkgNC4xNyA2LjggNy4zMyA1LjIzIDMuMTYgNS42NCA0IDQuOSA1LjItLjc1IDEuMi0xMi4yOC04LjUzLTEzLjM2LTQuNC0xLjA4IDQuMTEgMTEuNzcgNS4zIDEwLjk4IDguMTUtLjggMi44NS05LjA2LTUuMzgtMTAuNzQtMi4xOC0xLjcgMy4yMSAxMS42NSA2Ljk4IDExLjc2IDcuMDEgNC4zIDEuMTIgMTUuMjUgMy40OSAxOS4wOC0yLjEyWiIKCS8+Cgk8cGF0aAoJCWZpbGw9IiNGRjlEMEIiCgkJZD0iTTc3LjQgNDhjMS42MiAwIDMuMDcuNjYgNC4wNyAxLjg3YTUuOTcgNS45NyAwIDAgMSAxLjMzIDMuNzYgNy4xIDcuMSAwIDAgMSAxLjk1LS4zYzEuNTUgMCAyLjk1LjU5IDMuOTQgMS42NmE1LjggNS44IDAgMCAxIC44IDcgNS4zIDUuMyAwIDAgMSAxLjc4IDIuODJjLjI0LjkuNDggMi44LS44IDQuNzRhNS4yMiA1LjIyIDAgMCAxIC4zNyA1LjAyYy0xLjAyIDIuMzItMy41NyA0LjE0LTguNTEgNi4xLTMuMDggMS4yMi01LjkgMi01LjkyIDIuMDFhNDQuMzMgNDQuMzMgMCAwIDEtMTAuOTMgMS42Yy01Ljg2IDAtMTAuMDUtMS44LTEyLjQ2LTUuMzQtMy44OC01LjY5LTMuMzMtMTAuOSAxLjctMTUuOTIgMi43OC0yLjc4IDQuNjMtNi44NyA1LjAxLTcuNzcuNzgtMi42NiAyLjgzLTUuNjIgNi4yNC01LjYyYTUuNyA1LjcgMCAwIDEgNC42IDIuNDZjMS0xLjI2IDEuOTgtMi4yNSAyLjg3LTIuODJBNy40IDcuNCAwIDAgMSA3Ny40IDQ4Wm0wIDRjLS41MSAwLTEuMTMuMjItMS44Mi42NS0yLjEzIDEuMzYtNi4yNSA4LjQzLTcuNzYgMTEuMThhMi40MyAyLjQzIDAgMCAxLTIuMTQgMS4zMWMtMS41NCAwLTIuNzUtMS41My0uMTQtMy40OCAzLjkxLTIuOTMgMi41NC03LjcyLjY3LTguMDFhMS41NCAxLjU0IDAgMCAwLS4yNC0uMDJjLTEuNyAwLTIuNDUgMi45My0yLjQ1IDIuOTNzLTIuMiA1LjUyLTUuOTcgOS4zYy0zLjc4IDMuNzctMy45OCA2LjgtMS4yMiAxMC44MyAxLjg3IDIuNzUgNS40NyAzLjU4IDkuMTUgMy41OCAzLjgyIDAgNy43My0uOSA5LjkzLTEuNDYuMS0uMDMgMTMuNDUtMy44IDExLjc2LTctLjI5LS41NC0uNzUtLjc2LTEuMzQtLjc2LTIuMzggMC02LjcxIDMuNTQtOC41NyAzLjU0LS40MiAwLS43MS0uMTctLjgzLS42LS44LTIuODUgMTIuMDUtNC4wNSAxMC45Ny04LjE3LS4xOS0uNzMtLjctMS4wMi0xLjQ0LTEuMDItMy4xNCAwLTEwLjIgNS41My0xMS42OCA1LjUzLS4xIDAtLjE5LS4wMy0uMjMtLjEtLjc0LTEuMi0uMzQtMi4wNCA0Ljg4LTUuMiA1LjIzLTMuMTYgOC45LTUuMDYgNi44LTcuMzMtLjIzLS4yNi0uNTctLjM4LS45OC0uMzgtMy4xOCAwLTEwLjY3IDYuODItMTAuNjcgNi44MnMtMi4wMiAyLjEtMy4yNCAyLjFhLjc0Ljc0IDAgMCAxLS42OC0uMzhjLS44Ny0xLjQ2IDguMDUtOC4yMiA4LjU1LTExLjAxLjM0LTEuOS0uMjQtMi44NS0xLjMxLTIuODVaIgoJLz4KCTxwYXRoCgkJZmlsbD0iI0ZGRDIxRSIKCQlkPSJNNTYuMzMgNzYuNjljLTIuNzUtNC4wNC0yLjU2LTcuMDcgMS4yMi0xMC44NCAzLjc3LTMuNzcgNS45Ny05LjMgNS45Ny05LjNzLjgyLTMuMiAyLjctMi45YzEuODYuMyAzLjIzIDUuMDgtLjY4IDguMDEtMy45MiAyLjkzLjc4IDQuOTIgMi4yOCAyLjE3IDEuNTEtMi43NSA1LjYzLTkuODIgNy43Ni0xMS4xOCAyLjEzLTEuMzUgMy42NC0uNiAzLjEzIDIuMi0uNSAyLjc5LTkuNDIgOS41NS04LjU1IDExIC44NiAxLjQ3IDMuOTItMS43MSAzLjkyLTEuNzFzOS41OC04LjcxIDExLjY2LTYuNDRjMi4wOCAyLjI3LTEuNTggNC4xNy02LjggNy4zMy01LjIzIDMuMTYtNS42MyA0LTQuOSA1LjIuNzUgMS4yIDEyLjI4LTguNTMgMTMuMzYtNC40IDEuMDggNC4xMS0xMS43NiA1LjMtMTAuOTcgOC4xNS44IDIuODUgOS4wNS01LjM4IDEwLjc0LTIuMTggMS42OSAzLjIxLTExLjY1IDYuOTgtMTEuNzYgNy4wMS00LjMxIDEuMTItMTUuMjYgMy40OS0xOS4wOC0yLjEyWiIKCS8+Cjwvc3ZnPg==",
        source: "https://huggingface.co/front/assets/huggingface_logo-noborder.svg",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "9a3131d5d8714e133dd532f5863d27ca08477d897512f8a582ab3054c5f5c548",
        bytes64: 4633,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.84,
          ok: true
        }
      },
      nvidia: {
        color64: "data:image/png;base64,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",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAIWElEQVR42u2ba4xdVRXH/2fe02lLqdPHQECm1UILbQGttLWIqFUUjVAMGBNRRIxGSCPExPj4YAxffET94CejgiQQa3hGKEp4ik9QqBSqFFqw0+nYOqWP6TBDZ/r37OR34ubk3Htnpnc6H+acZOfec8/e++z1X2v911p7zyS2NZ2vBk3zqwSgBKAEoASgBKAEoASgBKAEoARgml5NJ+AdJ0n6Op/JFMr6kqRfSfr3iQagTdIlkhZEFpeVoEnBfbVn2X1S5fdKY/4i6cGpsIBGSW+RNC/ncq6w+KJ7FTwb75g5RfJOFQe4ym8u+N3jmKfWmEm3gABqC6Yf2nxJeyQNYg2hNUtqldROn6RAIFcRdizfNRYQ6gVAguCNCHWqpMW0zvTzNkkHAOYkQDld0pmSFgFGE+OTSXKBSQOgCSFXS/oEn6egWaH9d0vaJWm0ALi3SroQolwLMEkN7XmiGq8nALMkXSDpQwhwGr+1sZB+SXslvSrpA5Jel3RE0n8l9Urqwy12S7o3neNhSWcA1gZJ78KqKmm6mgUUPasLAAnm+kFJ75e0QlI3DB+e/V3Ss8TcXsw++PuNmH6wgKH0/hAAvCjpUUnbsJQDjHsG0K7EmlonsM66W8BMSW+T9F4AOE/SyWj6Dwj+tKTtaPVgmgC9IakLX++KNDqKNYR+ywEuxOl/SXpFUg+tDws7H96oxAeVXCSpBwChz0JJK1NB16OVBWhxKwt/SNITkvYzpgXAuiDEFxG2EW3OIi6fJWkZoIY5fifpr2Rr/8R9wvfLJa3DzRrGQ3K1eKEWAC0I8fFUiE/hl+E6zEJ/wcL7QXuGpA4AW4JwAayfwwctaDJYxLmSziZJCiBdA6dsYt5eeOMuSS8D4Gcjd1Pu0xVcoDqhhoORKm2V7Ttt7/f/r6O2v2u723YD/RLbbbavsn2f7T7bo/TvtX2G7cbc3O22V9q+1/Zr0fwHbD9oe2FuTJfta3kermN+85W/zz97In3XeXkZKwkehPlMKtA220cQJrQ9tm+0PTta3ALbV9p+LH12yPYQIO2zvcX2PbbX2z45J1AArYm5Pm37SdvDvGfQ9p9sn8NaBNhhjstt99seQbCxtjEDcIrt620/b/v1aILtqQDfsX0qiw8LWos1bEH40O85fttg+wLbF9l+CMu4yfbZkeVkQMxLx10BWG8AwoDtTczRTN8A4NwU5K/ZfiWn9fz3Y2OxgCIOmAPhLI18KDD2P/DP3fx+URq+roIYu/Gzhyk5/wyBDcAhS5k3xPm5KaHeTcTISGofYfBgxOwdEO/ciPhGIdrXCpKquoXBo7wkiYqKYxBfT9Qv5ABrSGVFyLtV0m8iQeIrpMjnkBcMw+57ec8yAD0zEnYYot3H+zNSDqH4YvKKWsxfE4iikLKXzGwgmqiDlHVp1K+fTC4DaYQFD9ao9pZgNesAYzHsfm2U/Q1jcT9Ow+4LKKUVSwt9L8My8pWfC4ojjxeAQ8T2Z3hxVuh08+Lseoz4PhJVgBuI/5XMMpsrWM/nCYk/TN3qOoBI0HZQwkZJzwFogvtcQ1bZmpszKbjPPxtXGGyG4HoiMgmfL8PMGYkF9n8keh6Yf3XE3Bmp9kRhMQ6n+3MEdgTCXBWND8R3SRoy72aOeD17iBaPExXGHQYrbYgErW7Bn/dEZhSSlq+i7YTsbzN+mhHol/H1hgqbFFlrJCPM5g5p7+3pvN+W9Hzkep9L+ecmssW42Amu8f103BdTzvkKlrEN98m/a9yZoGH+2yhPZ2PaHRQpoRB6ksruUVLU66gE34cJN5Dj510g5oMm2PwpSfeTVW5FiGDyV1MmZ1EkE+iRlDDvSMnwccg0QQmvsraLcan2460G/5YWIvdR9LyT/l344n6IKhQwvyblvYznH8NPQ9r6nwI/NL7dC98EEH/PnkEA+R0pKJemHHAFaXIbQIXo8scUnFuwvv4oQuzCWgMIO1nLGoh2wrXAEG7QSVvM75dS9Q1hioEwf0Sf5Wgv5AhvZ6EvoKGmqBLsY1y2Vd3G/CsBcEPkahlYwVJ+ypyjFVz3pSjkrjpeAETsv5NJb8AVwmK/QOw/TAkbNHl9urBvsbMzH3cIjP9JxrUifC+aOoKQMyiEgsY/jBVlEWEIKwvJ088YWynCtAPglwi17bW3Z6sXQ3FblDL3N2DvLNU8mBZFt6YF0/Ica19o+3u2n7W9o6AYClFkJmnxN20/HaXScQssf7PtFaTMldbWYvv0NKX+CZFodKy1QDKOP5NrwqeDad6MRrM0eSsl7y/JHVpAfyYkegOl7SjW08lOz3y038b8WRLUB8ltwj0OMW9R2n4+LvMR5pxREP8NaW/E7Sa0IzSCH9/D5FeTws7EzDdifpvZHdrLwhNq/znRQUm2bd4acc1OgHyK6LEd9xvOpbaNbKSsIXNcBsgLavl7PfYERyiG7oKR17ML3M1C5kFk29jE2MWYgUgzQ7D3AHuAu2mBE3bQeuCXLFudHW21LwHwbEt9LqB4srbEiq5eQt9OBF3L4k4jbr8HoXYCwmbeZUx5EAD3RQIf5FlDdKDSCajZGcJyhF9YZTfohG2LD+FXIWN8AD/8KIuegT924wrrcucCmY82YbbN5Bot0ZbaCnKPcynEZuW2yT3GLbFJPxk6jN+G+v4H7OuvZtf4rAqLaYQ7OskVFqHhpZh4F2ub9OP0ep4NGtL7LSltAwJ0kU12cN8cnQk2RP2S3HeN4VB0Sk+GKi1sNJelDRMB5lcQVhM45Zmyk6HjOTFuLvj7gLqe8kwVB9S6jnLI0T/FfyKzA+I+4QAMUvB0TDEAu1HCm02l/I+RaX6VAJQAlACUAJQAlACUAJQAlACUAJQATM/rfx9rMUn7XKJVAAAAAElFTkSuQmCC",
        source: "https://build.nvidia.com/favicon.ico?favicon.40e0a499ra0f3.ico",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "ca8116ded1cf40e31a26f1081db76574b852e5a7813f9b98395aaef93b00df04",
        bytes64: 2658,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.875,
          ok: true
        }
      },
      qwen: {
        color64: "data:image/png;base64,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",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAADPklEQVR42u2bO2gUURSGv10TQUylKURUxMIkKgYLJUGsfWKhFhIVC4tgb0Rt8igUfCA2igoWKmostPFZ+wTBB/guFB9YqLFKNpCYjXPgpJHsZu69MztzZ/cv0uzMZP9/z73/+c/dzY2Pj1PNyFPlqAlQ7QLUxfz8xcDuKf7PJ+A8UMyaAPXADWBpiGuHgMtZWwKdIckLjgANWRJgVvCnx+D6eUEVdGVJgG5gtuE9+4AFlRYgF0Mj1AK80j3AFFeBDt8FuAVstLxX3swa4Inl/cWkBVgH3HV8hpAYs7z3DrDFRIgoBZCSfwksSbi32WViqVFugp0pID9hqTMrLYCp7cUJsdT9lRbAxvbiRGhLjWIPcLG9OHEF2BGFAHOArWUIbgNWpzDoFdVSH7sIIEvkIdDuadq9r9ZsvQd0eExe8MtlCYiVvAPme0p+WNPoZ9sK6PKYvODkVOTLVYBYyFuThiJl+BEEq6bADgdt+4DDHpMXHApDvlQFtOvO7+vA9BnQFjYQTUZyg+fT4guuaXAZ8DyFnV1YvAdag2UwYlsBr4FzHldAM7DXdR7QCHzQlOcj/uiZxICtC/wOXuvzuArkg+t1TYPTNeU1eyrCKLACeGPbCY5orvYVsomfkA/ZJQzJkPGexyKsVVt3mgdIoHiRVVsM0/DIGjqbVVsMOxKTed9Hz22xSd3NuAJQP+31uApKTq1NhqL1aostWbLFvOEDTnlui9ttl8DEtXs8FkAS4m0XAeTMbaXHAsg5wVPbPaBBw9FcT8kP6rnlN9sKOOAxecGxyciHrYCFOiCd4Sn5r+pcBdtOsM9j8oKDpciHFaDRY/KPglb4mmsYatMHpXFQ+iAo7/4Sr/0NQtBN4KerAIJLwM4UdnatenxnjbzBOhpKmQBnXMmbCPAdOJoi8pGFM5N1fVwtJQ3o0YhbUQEKuhSSRqQDGtPvCIlg14HNDoJPc3zP66OcU9p+ScrWElc5WqqkuU1RllMugV+NXdRkaWN7y3XIGRmSaG5Cn93/h9NRk09KABtLHYjrqC6p9lZObL4YXN8dle2lRYCCzhjCINbj+jqSQ79OmhaVuWZMN83RuN5Ervbb4SpHTYBqF+AfEiTUow08bG4AAAAASUVORK5CYII=",
        source: "https://qwenlm.github.io/favicon.png",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "17b3f2ede774c59d48aefaf44db080082241986ca5a9b4d289621a55f8f97322",
        bytes64: 3461,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.875,
          ok: true
        }
      },
      moonshot: {
        color64: "data:image/png;base64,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",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAEiklEQVR42u2bW4hVVRjHf8e5aOZMpqkUKeTlIcwLRER3KvIheggrfEt7UbLw9iT4IIIghvXQS8xLYBRENBUUDV3soYy07KJ5y1ChvNSoNY7mWDrztRf8N5wO50x77bPP2Wfvc/6wHmaf9a1z9n9967uuKZgZzYwxNDlaBLQIaHK05+x9ngVuKnl2BOgFrmj8B4WceYE9wO0lzz4EngaGgEt5PQKrgHeBWWU+c4S8BjyR5yPgXvLxCp9NAx4FvsujERwLXA90Rph7N7AeuDVPBLjf3+ZsWYS544HJIi03BLiXmgqMizD3IvBboAWX80RAIeLuO/wVuMnfSwlozwEBbRE38kfg9f/zAuGZmg/cVmGhc8AHCb6EU98lEeeOABe0k19pN/8E/i4z1wU4V4ETwBfA92VXdIFQ0egwsy4ze8EqY0+JTLVjqkXHFTM7aGY9JWtsLzN32MwGzOyN0b6/VAMmyk1Mq5MKbwSmeMwfBLZpV4vxJrC/jAb8Axz1yQWuEwE31ImAlbLieBiyV8s879NIJBlqq4N32BKErgukcVHxZBDy/lHrbNDHrVSDO4EHPWU+Bc5nvR6wCfhFYWlULA7Ufoasf2brAS5Wv0bGdXpEmSHl76eAX7NeEVoGDAArPGTWyCjvznJFqEtB1SwPmdPAMQU7mS+JuZff6SnztgocZJmATqm9z86fUoj9ZT2tcq0IcAavx1PmJ08b0bAEbPIMpV2evqGWlr7eBDzj4epQpfbltPLpJAnYogjPJ7Z3ldr+NAsKSRKwIEZ4uzNtApIIhDbKZz/sufPOTpxNu6QURwPCMpSrrk5QPh9V7S/qzPenvfPVENARuLgbgaeAlzxlN6Rp8JIi4FrgHmC2h8x57fgADYY4BMxUCcoHB4C3gtR2Xx4IiAN3ZO5T6/r+IEd4p0xdL9cE3KIRYn+jEJBWZ2itcoWuZiXgsSD7W66kqSkJCOHS34+Ae0fpROXCBlTCHXKRrsc/nHUNcJb9Rfl6n5fpllv9RGRszZoGXChqPffLunepd98RoflR0NwQU5ROD2jdkZoyUNIsnGNmz5lZn0fDcpuZzVVTNVyn3cwWmdlai49VWrMt4WbsqM1RH5xUZHdYWnC1mFdlesfVs5sew8i5HuUjaoe5/sCumtiJKjRguwfTy6vQhENqyU9oFA1wu/0tcMhDZq/a2guBOaoFjIsoO1k2ZbXa3ahv0JuWEXSW+n3goIfMbo2Vus/X7UFAeH9gc9GzvjQJGFTwEie1/Qz4Ofjx8+Qd1im99sXNKr66nOKbehMwpPQ2Dg5rnJAWPB+TAEfeXTqOdScgCRxXWe0hqfjHnvKdusUyPquhcHhX7wfPMnpxBNshEjOdDDmcUVa4ULe6v26mZCgMmi6rYnxaaj1JmtE9ikxNCAgvF46kQMRR3eYO0aOaQSUChpMgopSAS7LQgw2gGc4+vFf09wz1IuYqSTqi45MoAW7Bz4EHGoCAVzRCLFUEuVWZZ6+OTKIEDCvc3FHh/i26yJAG9qkTtVmt9JOyG1Wh0PrX2SZHi4AWAU2OfwHLAGDcCXMSqAAAAABJRU5ErkJggg==",
        source: "https://platform.kimi.ai/favicon.ico",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "c9860a21a7c5356827c7521080c64803c12d5f471100465aaf5dda9b540cbf81",
        bytes64: 2643,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.906,
          ok: true
        }
      },
      zai: {
        color64: "data:image/svg+xml;base64,PHN2ZyB2ZXJzaW9uPSIxLjEiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyIgeG1sbnM6eGxpbms9Imh0dHA6Ly93d3cudzMub3JnLzE5OTkveGxpbmsiIHg9IjBweCIgeT0iMHB4IgoJIHZpZXdCb3g9IjAgMCAzMCAzMCIgc3R5bGU9ImVuYWJsZS1iYWNrZ3JvdW5kOm5ldyAwIDAgMzAgMzA7IiB4bWw6c3BhY2U9InByZXNlcnZlIj4KCjxnIGlkPSLlm77lsYJfMiI+CjwvZz4KPGcgaWQ9IuWbvuWxgl8xIj4KCTxwYXRoIGNsYXNzPSJzdDE5NCIgZD0iTTI0LjUxLDI4LjUxSDUuNDljLTIuMjEsMC00LTEuNzktNC00VjUuNDljMC0yLjIxLDEuNzktNCw0LTRoMTkuMDNjMi4yMSwwLDQsMS43OSw0LDR2MTkuMDMKCQlDMjguNTEsMjYuNzIsMjYuNzIsMjguNTEsMjQuNTEsMjguNTF6Ii8+Cgk8Zz4KCQk8Zz4KCQkJPGc+CgkJCQk8Zz4KCQkJCQk8cGF0aCBjbGFzcz0ic3QyMyIgZD0iTTE1LjQ3LDcuMWwtMS4zLDEuODVjLTAuMiwwLjI5LTAuNTQsMC40Ny0wLjksMC40N2gtNy4xVjcuMDlDNi4xNiw3LjEsMTUuNDcsNy4xLDE1LjQ3LDcuMXoiLz4KCQkJCQk8cG9seWdvbiBjbGFzcz0ic3QyMyIgcG9pbnRzPSIyNC4zLDcuMSAxMy4xNCwyMi45MSA1LjcsMjIuOTEgMTYuODYsNy4xIAkJCQkJIi8+CgkJCQkJPHBhdGggY2xhc3M9InN0MjMiIGQ9Ik0xNC41MywyMi45MWwxLjMxLTEuODZjMC4yLTAuMjksMC41NC0wLjQ3LDAuOS0wLjQ3aDcuMDl2Mi4zM0gxNC41M3oiLz4KCQkJCTwvZz4KCQkJPC9nPgoJCTwvZz4KCTwvZz4KPC9nPgo8L3N2Zz4=",
        color128: "data:image/svg+xml;base64,PHN2ZyB2ZXJzaW9uPSIxLjEiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyIgeG1sbnM6eGxpbms9Imh0dHA6Ly93d3cudzMub3JnLzE5OTkveGxpbmsiIHg9IjBweCIgeT0iMHB4IgoJIHZpZXdCb3g9IjAgMCAzMCAzMCIgc3R5bGU9ImVuYWJsZS1iYWNrZ3JvdW5kOm5ldyAwIDAgMzAgMzA7IiB4bWw6c3BhY2U9InByZXNlcnZlIj4KCjxnIGlkPSLlm77lsYJfMiI+CjwvZz4KPGcgaWQ9IuWbvuWxgl8xIj4KCTxwYXRoIGNsYXNzPSJzdDE5NCIgZD0iTTI0LjUxLDI4LjUxSDUuNDljLTIuMjEsMC00LTEuNzktNC00VjUuNDljMC0yLjIxLDEuNzktNCw0LTRoMTkuMDNjMi4yMSwwLDQsMS43OSw0LDR2MTkuMDMKCQlDMjguNTEsMjYuNzIsMjYuNzIsMjguNTEsMjQuNTEsMjguNTF6Ii8+Cgk8Zz4KCQk8Zz4KCQkJPGc+CgkJCQk8Zz4KCQkJCQk8cGF0aCBjbGFzcz0ic3QyMyIgZD0iTTE1LjQ3LDcuMWwtMS4zLDEuODVjLTAuMiwwLjI5LTAuNTQsMC40Ny0wLjksMC40N2gtNy4xVjcuMDlDNi4xNiw3LjEsMTUuNDcsNy4xLDE1LjQ3LDcuMXoiLz4KCQkJCQk8cG9seWdvbiBjbGFzcz0ic3QyMyIgcG9pbnRzPSIyNC4zLDcuMSAxMy4xNCwyMi45MSA1LjcsMjIuOTEgMTYuODYsNy4xIAkJCQkJIi8+CgkJCQkJPHBhdGggY2xhc3M9InN0MjMiIGQ9Ik0xNC41MywyMi45MWwxLjMxLTEuODZjMC4yLTAuMjksMC41NC0wLjQ3LDAuOS0wLjQ3aDcuMDl2Mi4zM0gxNC41M3oiLz4KCQkJCTwvZz4KCQkJPC9nPgoJCTwvZz4KCTwvZz4KPC9nPgo8L3N2Zz4=",
        mono64: "data:image/svg+xml;base64,PHN2ZyB2ZXJzaW9uPSIxLjEiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyIgeG1sbnM6eGxpbms9Imh0dHA6Ly93d3cudzMub3JnLzE5OTkveGxpbmsiIHg9IjBweCIgeT0iMHB4IgoJIHZpZXdCb3g9IjAgMCAzMCAzMCIgc3R5bGU9ImVuYWJsZS1iYWNrZ3JvdW5kOm5ldyAwIDAgMzAgMzA7IiB4bWw6c3BhY2U9InByZXNlcnZlIj4KCjxnIGlkPSLlm77lsYJfMiI+CjwvZz4KPGcgaWQ9IuWbvuWxgl8xIj4KCTxwYXRoIGNsYXNzPSJzdDE5NCIgZD0iTTI0LjUxLDI4LjUxSDUuNDljLTIuMjEsMC00LTEuNzktNC00VjUuNDljMC0yLjIxLDEuNzktNCw0LTRoMTkuMDNjMi4yMSwwLDQsMS43OSw0LDR2MTkuMDMKCQlDMjguNTEsMjYuNzIsMjYuNzIsMjguNTEsMjQuNTEsMjguNTF6Ii8+Cgk8Zz4KCQk8Zz4KCQkJPGc+CgkJCQk8Zz4KCQkJCQk8cGF0aCBjbGFzcz0ic3QyMyIgZD0iTTE1LjQ3LDcuMWwtMS4zLDEuODVjLTAuMiwwLjI5LTAuNTQsMC40Ny0wLjksMC40N2gtNy4xVjcuMDlDNi4xNiw3LjEsMTUuNDcsNy4xLDE1LjQ3LDcuMXoiLz4KCQkJCQk8cG9seWdvbiBjbGFzcz0ic3QyMyIgcG9pbnRzPSIyNC4zLDcuMSAxMy4xNCwyMi45MSA1LjcsMjIuOTEgMTYuODYsNy4xIAkJCQkJIi8+CgkJCQkJPHBhdGggY2xhc3M9InN0MjMiIGQ9Ik0xNC41MywyMi45MWwxLjMxLTEuODZjMC4yLTAuMjksMC41NC0wLjQ3LDAuOS0wLjQ3aDcuMDl2Mi4zM0gxNC41M3oiLz4KCQkJCTwvZz4KCQkJPC9nPgoJCTwvZz4KCTwvZz4KPC9nPgo8L3N2Zz4=",
        source: "https://z-cdn.chatglm.cn/z-ai/static/logo.svg",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "8deba3ada343011a38bc604df325e2b50ca9b9ebd442f92a562e9a2401c2d3f9",
        bytes64: 767,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.84,
          ok: true
        }
      },
      minimax: {
        color64: "data:image/png;base64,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",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAADvklEQVR42u2bSWsUQRTHfz1ZjVlMoqJxQ9HgEveD4EVBveQg4jcQ1JvfQT+A3ryJBxFP3jx4VE+CBxUJeDC4RNxAjWbRZDKTdgr+Dc0wiT3pnqqe6XlQ093V1dVT/37vX/WqXnm+75NlyZFxaQLQBCDj0hrz+UFgNTAM9AFrVKcH5IECsKBU1HVwNGkRmFdeUC7IW9R1UDavvLzKF10CYBrbA+wEegVAj85bBMBChcaaox/KXww1ulAhr7zcb+CZrp1qwB7gMHAOWA9sV11tanyt5AVwRiAWbAPQDQwAJ4CjwH5pQBewSnySqzfOqgaATn3t08BBaUGtv3iqALgI7ALOA+1KmegFDMt3ANuAzbp2Jb4LAIZl66Pq9rxGaXxUm9oCHBEJulR7zxUAQ2L8LpGeyy/nuQJgZIWNjwKGX2X51iSBiAJAh9Tfw710ipMGk+oSo1RiVL8/xgu9Cud+RLUuv7cXeApcUm+UswFALWwvbn39Gn631SsAcWVQXXO7LQCWIyk/gTqqFWOWa+V5ZnJCpCUpPySXgC17MbXAqXm1JlRPGjiiT+Q4rcmTKRcm4Ft6ppKs04BtSCRpVQPiaEJc7dlaSrdFjCbNAX+AJ5o+e2gTAJum2ykyNHORp8ruz8kUvtjWAFsyqvRumSHzWWCiUQEI5KStXsBP4WjQyJWsDoWtzgc0tKQBAD/rAHhNE2gC0JgAuLBtvx41IOlp8zslx+imK2doJeSWFAlOaGj8Sr7AWBp9gVqOKO+Xfq7KEzRzhd+B8Ub3BcJSKAuteQ78yhIARcUPBWC8cc0BtbL3cjMytn+hlD7U0htMm3wCvkrdzfn7KOpe7wD4IS26BVwHZuNGjNUTAJ6+tmn8YxFe7DFEvZnAN+CGGp+3ORT2E1ThuvMFgjDWNEiH4gMGbMYHzGpUtZjAV/Zjas0+zfVfTio+IAoHTAIftRr7v+Vob4X3oj5jur57CpLI2yLBH3IyDqTABD6XQLkmEpxPosIoAIzpZce05tbryNlxRoKT6n/Nccbx/23T4me3TRIc10LjXeBBKJa/lr79UmLiFV9rQcQaCQbyUguOh4CNwAYH0eKJSzUAPJKLaZajj4sLeisA4C+hDankB6/KjZNmILJJu0VGtHvDdI87tFSdC+0LCiI18pqiKopDTN7f0Jaa2VDenM6ndW9O+XmVK2rG563cX+vO0Lxe3qXr3frDgwKgNbSp6afuBQELBbmsQWMCUKaUN61yeZVb0HVQdkp5M0kOq73m1tmMSxOAJgAZl380nfQGC8b5dQAAAABJRU5ErkJggg==",
        source: "https://www.minimax.io/favicon.ico",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "0120ef88dfc732c60f991d245f68b6b337d44db155509be3a0eaa1d27acd3d9d",
        bytes64: 3153,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.844,
          ok: true
        }
      },
      cohere: {
        color64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAD0UlEQVR42u2YW2hcVRSGv3WS3rQivYiiZEZELVaSU1HBCl7wRcQ7KmRa9KF98BbRzFQTFLy8lEwwaSy2BHzzwRn1TZ98qIoX7IOXjKlKq2IzEWvVFi9oTZ05y7PD0eY2yZ7MyUyq+4MZOGfOnLXXv/fae60FDofD4XA4HA6Hw+FwOBwOx/8KOVkGWugbWYXItYD5rAdWA2XgO+Dj8P7bqrJ3Q6bl+H9GgKH+YrPAZcBWYDOwYo6/fAs8h/KCn0n8ctIKUOgrrka4JXL8SsCr8hX7gQ402ONnztXZHmxeTI5/2l+8WOEe4G7grBomaB3wOuI9Cjy/qFdAoW/UQ/Qm4F7gOmB5jK8vo3T4mcRgzQLo4ymPkpyBaCJUdS3wVzjoQ6gWpTf/W/WzPSqKXgHsAi5ZQI3HgBv9dGLPvATQJzY1UdLrgfuBa4DTJvwcRLvwKyiD0pv70m5zG/EEeQDotdjY4uBzgY1t6cSvVQmgXak1YSya5XM70DSHkaPh19OI7pKefFDpoeGdhyUojT0EPAssqWO0PeynEzun3vQqO99+NvAmcKeF80Tn8gAqWe28q6KwQWns6nDWs3V23rClsKO4zEoA7UqdApIH2qo0Yt6XYWlzx0w/7hsYXQrsjnmjs8VH8W1XgInPq2rILp/R7tQF07bkQG+LsrhGcfmcAmjXptPHk4jaWGWOH31s89RQ2NLgU3e9xQpQM/PJGIzdihesOHHeH1wZJieXNliAM21CYGNMxhJhTn7OicDw1o2vjEVW/M0kwPkxGrtowspaa3maLCQ/2QiwPEa9T51wUV4E5cYXNgJojAYnJER6KEqfG8lHNgIcic99PfyvIfEOAN830PmvQD+0EWA4JoN/IvLZPxetnS1m9t9roAAv+unkMRsB3pm8dOfNMOjPU+7tjund1TKC6GCl1HVapWr6azUaNPvIoGTzk2JeAn0/PGbfqLPzZvPt9juTP1oJINlcyaSywLEajJpYy0+92bYtqSAPjvcR6oMq2uOnE/nZipcZji99F9g+z+X6g+nuSDb3x4wVSbrlm6jBeaQOMz/Q5JWfmqt6m+5/T15ReiIRqjm/zS5/h2Rzn8xalqUTb42nyvD1AjlvxL0PkW2tj5xXrio1nLR+uts9VG6OOjcXzvKoCZvXTCks2dxB21EO7SiuEeXJqEhaGYPjv4fjfAl0u59OWo3DqieoXe1LQEwpe0NU0JiO7fFoBj9AeVl6c0PzHXWhv2jS5FTUAm+Neo42HeuxqCW3T5C9gQSvbuhMHsXhcDgcDofD4XA4HA6Hw+FwVOJvaHcDB6LhUlAAAAAASUVORK5CYII=",
        color128: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAYAAADDPmHLAAAI60lEQVR42u2da3BVVxWAv3VuCAGatkgrRMiDSEdFQgLaOjKjjm+nM7VqKU1oR7S2ttSZQl681DrVWvIurdNxxGpHFAwD0z/iVH84paXOWPuC0AcdniHhJS1lSgrkcc8y++b4pxLyOvfmJHd9P/In956cvdfa67XX3gHDMAzDMAzDMAzDMAzDMAzDMAzDMAzDMAzDMAzDMAzDMAzDMAzDMAzDMAzDMAzDMAzDMAzDMAzDMKKF2BQkhxcb2jIyiU/BkxxVmSnCHCAPmApMArpVtUNEjgGHBDns459EvLMl5bkXTQHGKC0NR2Iq8nmEL4AsAIqBjwATLvM1Bd4F3gRpAX+XqrezpDL3hCnAGOC1DUczfNWPqcoXewW5AhKrfaR0AM2o/k5j+nrJyoJzpgBRWumPtnp+XLI9pEjRu4HPAvlAZoh/xlmG48AulEfiqnsWVuV3mgKMMnsbW6f7IjcDNwJfC3x6svkP8Lgivy6pyD1tCpBi9jS1ZqMyD9EbQX4ATAv8eirnsNvFlwIVqv7LxZUFPaYASRX60RjoZEgEdPcCLqibDsRG8bWcW2hVtDwmsqOoPG9ESpBhYu7HxzcenQ/cpMhiYF6E5sot2gJBfu8rD/amlY+aBQhrxTcena5QLMJS4Ku9PvfaAdK30eZ9gRU+/KmkIq/TLMCwBd+WhaelKHdK32qfOkZefYoqD6PqAsS/mAUYquDrj04mJneBuqCuaAzPhysY3eZ5Pc8XrSzUUbcAuq4sizgfRiUfTwtQZgbmdFJfJCtnQI+h0g56EPFPSu3Wc6marZamtpjiu4CuHPQWYOIY12UXmP7E92POdb0zahYgIXhfF6HiXuRzwAzgCsDrJ5q9GOS3rwDbwPu71G4+k8yZeqOx3YuLftNHG4DCcWQFFfSnmZJZ94nynO6UKoD+eGk2PXyLvopYSSD0oT7bBTFvoWxHdKPUNp8Ke4Z2N7VmCdwD8rMx5OeHwiHnCoor8l5KmQLoqtK5eFKFssQFJSEMwuW1zyBSj8gzsn5zTyjCb2yNiXg/cqsEuGachjXOqj5BPH5vcfVsP6kKoFVlmcRwmx9PBqY+bFP6LsIG0Hqpab4wkgftfeyU53d33oLwBHDlOI9tz4j6X5lfWfDqYD7sDVP4E/Fw5v4PQE6S/OhUlDWorNc1pdNH8iC/u2sRQn0aCJ/EGMX7xquPHIklRQF0bVmMmC5B+GUQfSYTlzXch0q1lt86rILMnqa2qXhaEezUpQMZCos9vGtCVwBde6uH73a/ZCNwVYoGNCGxx56Z8aCuKRtG2qrLUW5KsxLHQnw+E74F8DOu6/35AJCVaq0Gfggs0nVlg3Y3r21oc+7p7rSseAqL9tQfkNAUQFd+z63EKuCGURrSNJSH8BNFpUER9/U7aWT6P8hcVKaEZwEyuxb1LqrFww0cQ8Ip3+2D8v0NrU7wd6VxubtAYxlXhaIAWl2WBbokAlH0RJRluqZswPdQ4Xrg46QvU0UkJxwL4MlcJLHyvAgM7KP4LNVVt1/2XUQSNYqsNFaAKweTpQ1SoPr1FEb9A2cFwpfx/H792976QxNAPkV648reV45YAbT6NreKPh2p+LZvzz6732TF81xbdm6aK8AEHYQFHNgCeN70CPrSQvzLmDcRtyF1NUYIdYC+vfwPRey9M5HEruP/8XrdYacBM1PUqh1l4kBXGDHAjIjW0OdfckAZGZ70tWyne79jJ6odI1cAkSsiGk1fMsW5KD2eolkY5xBOh2ABNCMi6d8HQ8FJlx6Q2wuRuMmfs6icCEEBxhhd4hoh3kt78Svtvug7aacAxatnadBn2J3WCiC82a3dHWEogB+0GkVNw/sXsPoH3aGJNFeAl26onOOHoADSEXTvRkwB9GT/pYvYy8DpNBZ/G8rOcOoA6NuRXE0ib/X3q6LyXNda/kaaCt9XZbv68ZMhKQDtrtEwgkWOfw/wmRcC95VuuPOCO0qqZneFpACxU0G/eZRwJ4qOD/CZZ4G30y/45wUVfW6wnx/MXoAz/y0RG+c+kHOXnwi/JXG+IL04LaJNJRX5PaEpgKzf5AcnTzsjMsi+gyPac1kFKKkocMHr45EMYJMWFslTIvLsUL4z2DqAW01/jUg6eByRZqnbNmC1T3z9FySiYR3nsnfjOyBC4/yVeedDVwCp/fN7KFsiYAWc0LdKzZbWwXx4flW+qxWsB46NcwXoAPl5XOTgUL84+Epgjz4N/GP0fT+/HcoXiivyngNpGMcZwXlFHyquyP1jyYpZftIUQJqaz+Nuo4ADozVQoA7pGXJG4vv+ZmBzED+MJ3oUfRJl43AfMLS9AE9fBBpHYSKdZj8F3lap2Tbknb4FVfkuHVwT1A7GSzzg3Nu2mBdfW1KZfzYlCiA1zd3BgVDnVy+kVPiq1VK7edgxSHFF3nGBZcCO8eDzFa1R4vcXrSwc0c0qw+qa0VVlrt/uYSQxoZOTLPy/9eb8lVK7ZV8YD2xpap2jyK+AL4V8rWuqov0TCHUgvykO4Vbx4d8PUF3qrkJfHpwVzE7CYC8k6g/iLZeacK+N2d3YfrWIvy44OTRWbgrpDi7O+EVxee7zYT102P0AUt/8PqKPgX4/qLt3h7jqXWfnKjzvvrCFnygSVc466wsPqCSOuu2KeLGoG7QFtEKEO2Si/89Qi0eh2KXVpbNB7unNEO7oTdNmjuBRLph5Gk+aUF6Rmi1JT932NLVeq7BMkO/2BlWfjFCTjAt29ytsAn97SUXB/mT8kXBvCVtdOg3kzt55/XZwA9e0AY5m/+8fJbSj7EJ0g9Q2j1aa6e4Gvjk4fFocdENnp7C7uCdYACcF2e2Lv8mPZe5ceH9OUjubQh+cVpcJIjMQZoPORrke4bpgQicHrsK1bB0MSsx7UXGVvRNSt6VrtJfd7oYjUzzPy1G0EKQQZQGi+SDTgkuwwrIQnYnO3cR9iewH2Qf+YfFixzy8E/PKZ0Zl78UwDMMwDMMwDMMwDMMwDMMwDMMwDMMwDMMwDMMwDMMwDMMwDMMwDMMwDMMwDMMwDMMwDMMwDMMwjJTyX9g1qiaP8jSmAAAAAElFTkSuQmCC",
        mono64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAADG0lEQVR42u2ZSWhUQRCGv2jcRXHDoOACBjHiQVxw324uGK8ielBBkJib4MGL6E0UBBXRmzcJnjx5ECQoiqjEDVHiwYXEYBQ3jElMfl9DB8Zxkuk38zLPOPVDw7yZpKr7637dVdUVkihnDaPMZQAMgAEwAAbAABgAA2AADIABMAAGwAAYAANQdqocQn2dBGzwrQaYDPQALcDD6PubwF2gK47Rin+8JugmaCmwD9gFjMnz9+8iUGeAS8CXoQzAze52P/BVBbyqL4A64AagoQRgIbAH2A1Uuf4VYesncBg4+68DcLO7DTgAbAJGJ2i7x6+EC0kAcB2dBsyKqE4FuqNOtwJvgG8FdM7N7orI5jlg8SAC7gS2+tfhbzkAedpwSVskXZP0VX+qR9JbSackVQfY6mvDJNVJ+qHS6JmkCbn6kq+jUyQ1SPoV4ORj1A75wQ1k0626ekldKq3q4wKYIelRTCduRZz0g+zP7npJHSq9miSNCgUwVlJjgY56/UrIZXekX45paXl2n/o7Xw9Gm8baAjcdt7kdA6pz/LbDR3FpaVlILjDRHx3Fhq11Oc7xvSkfuTUhANzMz07AWW1W6DoeWJIygOkhAFYm5MzFCzMznuf7lZGmKkIAzEvQ2YKMZxc8DU8ZQHsIgCRD0XFZYWnaeh4CIMnkoDfjc6sPn9PUgxAAHxN02Jbx+SXwPsXBN0dJ1/0QAE8ScujS0WcZz272b6UI4DLQEQKgMWvpFioH8nPWd+cTsh1Xr/tLiXMBeOzra8VI3mH2O387Omavl3jwbvM9AnyIkw6vKzJVvefziVy250pqKVHs7/KSEwNlpwOlrEd9dhdXbZIW50mJN0pqH+TBuxT+tK9nxAbgWmX0z8cDawF9apW0JrAoslpS8yAN3sHdH1CbIKRyUyvpRR6H3ZKuSpoToyrUV3A5I+lbQgP/LulinH6E1gRH+FR2s09oqvwFxCvgThTyXol+bypio3Jh8k5fAl/kn0MubTr9xchTfynSAHz6ny5GSlKSNgAGwAAYAANgAAyAATAABsAAGAADYAAMgAEwAOWk3xv6mTWDIZacAAAAAElFTkSuQmCC",
        source: "https://cohere.com/apple-touch-icon.png",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "c93502159d7b627b7f69fddf469681059d064efeab76aa2530d9d8558b940539",
        bytes64: 1034,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.875,
          ok: true
        }
      },
      perplexity: {
        color64: "data:image/png;base64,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",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAC6klEQVR42u2bS2sUQRCAvwkSfGG8KZiDwoonxZMgoi4BFUQhSDCoqEdFRAwe9Dcoil6MNx+gCPFB1BU8uVEkYHJQDEFBvBhR0UMOPiKRtNNQ4B5mJ2R63lsFA8P0VlXPtz3V1TPVnjGGVpY2WlwUQKsDmBdRrxOYD7x38N0DrJPzN8CAg60KMAVMzFnTBsEIR68x5qMxphpR3x5181/qDnaq0pfeKPouj4AdBTXgZIYj2Pp+JH3JJAYsBC7IsTTFG1/S4HdR1kHQA/qABylBsD4eik8vT7PAZmAE2JrgzVfFx5a8ToMVeSZ3x2zb2tol/3wl73nAYuAOcCkm+21i667YLkQi1A4cB64Byx3sLAOuiq32ImaCB4FnPoiVEXStzhBwqOip8GrgOdA9B51u0VlTlrVAp6S6R2eZujz5zYBLcpPXxZBdd/T7I+Im0BHQ3iFt/Q5rlNQWQy6yT4LbioZr9vyeHy+6irIadJWugPyhkkVHwgAsANaHJDx5E9unjU3aXgG/A4NOyDtBO/1cL8l7j8PADX0jpAAUgAJQAApAASgABaAAFIACUAAKQAEoAAWgABSAAlAAIW1lKiFtei9hr8Xt15oNTdo2AadydpPngRdN2l4Cn4Iawj6MWIX7Tdpcv9WPAasaCpx+Ah+AtQ42R0L6m6sYMCyfxkYbro3KteEyB0H7rNX94bgT+BbQ/l3anqYZf9IEcEUKnSZDfjMpv7lcJgBGavqOybM+m/ySmqC+NEZC0gD+AGeAixF0rc5pKYIuJICvwB7grIONc1Iv9LloAGzZ+jY/j3gcg60nwPZIpfAZAbB7CHbIHoC4ZExsvss7gJrUDI8nAHZc6pBreQVwW3aBfEk4rvSIr9wA+CvlrAeSjtgiU+LL+pzOGsCM7No4IudpyYz4POHq16VMziYs+4HBjFZ/05Jd2inyVtoA3vpBaW/cASmiDEpfJtIE8FoO1xnjh5wPxWArkni6d7jFRQG0OoB/hvtHkcbdL2sAAAAASUVORK5CYII=",
        source: "https://www.perplexity.ai/apple-touch-icon.png",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "a551f87423768dc46215be7710103aebb25f65a2c278eeea2791c92ed26c6508",
        bytes64: 2855,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.875,
          ok: true
        }
      },
      github: {
        color64: "data:image/svg+xml;base64,PHN2ZyB2ZXJzaW9uPSIxLjEiIGlkPSJMYXllcl8xIiB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHhtbG5zOnhsaW5rPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5L3hsaW5rIiB4PSIwcHgiIHk9IjBweCINCgkgdmlld0JveD0iMCAwIDM2IDM2IiBlbmFibGUtYmFja2dyb3VuZD0ibmV3IDAgMCAzNiAzNiIgeG1sOnNwYWNlPSJwcmVzZXJ2ZSI+DQo8cGF0aCBmaWxsLXJ1bGU9ImV2ZW5vZGQiIGNsaXAtcnVsZT0iZXZlbm9kZCIgZmlsbD0iIzE5MTcxNyIgZD0iTTE4LDEuNEM5LDEuNCwxLjcsOC43LDEuNywxNy43YzAsNy4yLDQuNywxMy4zLDExLjEsMTUuNQ0KCWMwLjgsMC4xLDEuMS0wLjQsMS4xLTAuOGMwLTAuNCwwLTEuNCwwLTIuOGMtNC41LDEtNS41LTIuMi01LjUtMi4yYy0wLjctMS45LTEuOC0yLjQtMS44LTIuNGMtMS41LTEsMC4xLTEsMC4xLTENCgljMS42LDAuMSwyLjUsMS43LDIuNSwxLjdjMS41LDIuNSwzLjgsMS44LDQuNywxLjRjMC4xLTEuMSwwLjYtMS44LDEtMi4yYy0zLjYtMC40LTcuNC0xLjgtNy40LTguMWMwLTEuOCwwLjYtMy4yLDEuNy00LjQNCgljLTAuMi0wLjQtMC43LTIuMSwwLjItNC4zYzAsMCwxLjQtMC40LDQuNSwxLjdjMS4zLTAuNCwyLjctMC41LDQuMS0wLjVjMS40LDAsMi44LDAuMiw0LjEsMC41YzMuMS0yLjEsNC41LTEuNyw0LjUtMS43DQoJYzAuOSwyLjIsMC4zLDMuOSwwLjIsNC4zYzEsMS4xLDEuNywyLjYsMS43LDQuNGMwLDYuMy0zLjgsNy42LTcuNCw4YzAuNiwwLjUsMS4xLDEuNSwxLjEsM2MwLDIuMiwwLDMuOSwwLDQuNQ0KCWMwLDAuNCwwLjMsMC45LDEuMSwwLjhjNi41LTIuMiwxMS4xLTguMywxMS4xLTE1LjVDMzQuMyw4LjcsMjcsMS40LDE4LDEuNHoiLz4NCjwvc3ZnPg==",
        color128: "data:image/svg+xml;base64,PHN2ZyB2ZXJzaW9uPSIxLjEiIGlkPSJMYXllcl8xIiB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHhtbG5zOnhsaW5rPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5L3hsaW5rIiB4PSIwcHgiIHk9IjBweCINCgkgdmlld0JveD0iMCAwIDM2IDM2IiBlbmFibGUtYmFja2dyb3VuZD0ibmV3IDAgMCAzNiAzNiIgeG1sOnNwYWNlPSJwcmVzZXJ2ZSI+DQo8cGF0aCBmaWxsLXJ1bGU9ImV2ZW5vZGQiIGNsaXAtcnVsZT0iZXZlbm9kZCIgZmlsbD0iIzE5MTcxNyIgZD0iTTE4LDEuNEM5LDEuNCwxLjcsOC43LDEuNywxNy43YzAsNy4yLDQuNywxMy4zLDExLjEsMTUuNQ0KCWMwLjgsMC4xLDEuMS0wLjQsMS4xLTAuOGMwLTAuNCwwLTEuNCwwLTIuOGMtNC41LDEtNS41LTIuMi01LjUtMi4yYy0wLjctMS45LTEuOC0yLjQtMS44LTIuNGMtMS41LTEsMC4xLTEsMC4xLTENCgljMS42LDAuMSwyLjUsMS43LDIuNSwxLjdjMS41LDIuNSwzLjgsMS44LDQuNywxLjRjMC4xLTEuMSwwLjYtMS44LDEtMi4yYy0zLjYtMC40LTcuNC0xLjgtNy40LTguMWMwLTEuOCwwLjYtMy4yLDEuNy00LjQNCgljLTAuMi0wLjQtMC43LTIuMSwwLjItNC4zYzAsMCwxLjQtMC40LDQuNSwxLjdjMS4zLTAuNCwyLjctMC41LDQuMS0wLjVjMS40LDAsMi44LDAuMiw0LjEsMC41YzMuMS0yLjEsNC41LTEuNyw0LjUtMS43DQoJYzAuOSwyLjIsMC4zLDMuOSwwLjIsNC4zYzEsMS4xLDEuNywyLjYsMS43LDQuNGMwLDYuMy0zLjgsNy42LTcuNCw4YzAuNiwwLjUsMS4xLDEuNSwxLjEsM2MwLDIuMiwwLDMuOSwwLDQuNQ0KCWMwLDAuNCwwLjMsMC45LDEuMSwwLjhjNi41LTIuMiwxMS4xLTguMywxMS4xLTE1LjVDMzQuMyw4LjcsMjcsMS40LDE4LDEuNHoiLz4NCjwvc3ZnPg==",
        mono64: "data:image/svg+xml;base64,PHN2ZyB2ZXJzaW9uPSIxLjEiIGlkPSJMYXllcl8xIiB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHhtbG5zOnhsaW5rPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5L3hsaW5rIiB4PSIwcHgiIHk9IjBweCINCgkgdmlld0JveD0iMCAwIDM2IDM2IiBlbmFibGUtYmFja2dyb3VuZD0ibmV3IDAgMCAzNiAzNiIgeG1sOnNwYWNlPSJwcmVzZXJ2ZSI+DQo8cGF0aCBmaWxsLXJ1bGU9ImV2ZW5vZGQiIGNsaXAtcnVsZT0iZXZlbm9kZCIgZmlsbD0iIzE5MTcxNyIgZD0iTTE4LDEuNEM5LDEuNCwxLjcsOC43LDEuNywxNy43YzAsNy4yLDQuNywxMy4zLDExLjEsMTUuNQ0KCWMwLjgsMC4xLDEuMS0wLjQsMS4xLTAuOGMwLTAuNCwwLTEuNCwwLTIuOGMtNC41LDEtNS41LTIuMi01LjUtMi4yYy0wLjctMS45LTEuOC0yLjQtMS44LTIuNGMtMS41LTEsMC4xLTEsMC4xLTENCgljMS42LDAuMSwyLjUsMS43LDIuNSwxLjdjMS41LDIuNSwzLjgsMS44LDQuNywxLjRjMC4xLTEuMSwwLjYtMS44LDEtMi4yYy0zLjYtMC40LTcuNC0xLjgtNy40LTguMWMwLTEuOCwwLjYtMy4yLDEuNy00LjQNCgljLTAuMi0wLjQtMC43LTIuMSwwLjItNC4zYzAsMCwxLjQtMC40LDQuNSwxLjdjMS4zLTAuNCwyLjctMC41LDQuMS0wLjVjMS40LDAsMi44LDAuMiw0LjEsMC41YzMuMS0yLjEsNC41LTEuNyw0LjUtMS43DQoJYzAuOSwyLjIsMC4zLDMuOSwwLjIsNC4zYzEsMS4xLDEuNywyLjYsMS43LDQuNGMwLDYuMy0zLjgsNy42LTcuNCw4YzAuNiwwLjUsMS4xLDEuNSwxLjEsM2MwLDIuMiwwLDMuOSwwLDQuNQ0KCWMwLDAuNCwwLjMsMC45LDEuMSwwLjhjNi41LTIuMiwxMS4xLTguMywxMS4xLTE1LjVDMzQuMyw4LjcsMjcsMS40LDE4LDEuNHoiLz4NCjwvc3ZnPg==",
        source: "https://github.githubassets.com/assets/pinned-octocat-093da3e6fa40.svg",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "b622f3942c8b498c087dbf7a46793bc719a0e1d10311389c1682ef7d0440db8c",
        bytes64: 871,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.84,
          ok: true
        }
      },
      azure_openai: {
        color64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAO3ElEQVR42u1aW4wcx3W9t6p7Zjizy33wtdzlm1xzo4giJTIyKZGRggiIFdgWbBj+Uv6CJID0EQTxn40AguEAUeCvBAaUIEJ+BCMJlA8ZYaIojmxHsg07lg2CpkmYwmrf5HKfMzv9qKp746p+TM/sLEVbuySNsMDe5vR27/Q9de+5594qgAfjwXgw/j8PvFtf9KXn/wUPP3XktDHmd4loBBAMCAQgWv9SiKA1w8RUhG+8Plu/NW9e7+kZuHR98vf1Zr+XdzeMv3jxuvS86om1RvwHcRT9HpHZzYDk4GduzQUC289CIK6taVhZCsAYWPN86FFm9WsAcO3XDoB33lmVxsAYMf15/0Dt01KIXm1M11mHxH7wPAFzsw2Ym70BZMSg58EfAuqJA8N/Ozcx88LqrxUAUWRGfL/yp2Xf+6QQotcYA9JrxR+7fwD5CRB9XwJiBAu3ItCGUQhRA4bnCEo/BdjxJsACb9b7ia00/utfv7Q9jukZAPmc1tAXBAri2EAcE7uzIlCKUClGFTOomFEl18CGwPx8CEYzIyIKUT6LWLnQ1//its18xy0FoFodGQMuvxjHNBhFmeFsz5ie08Ok15LPjYaCpaUYmBBQSusBgLJURlF6ord25ImDh/5C3vch8NprkzuNgd8B3x8LQy2drzM7R0dM00+Wg5I4YMSECsJQw+JiCIACpPDcA4gCBHrHfOGf9GXtW79ILOa+BkCI0iPG4GejWJc5TXUZAI7wUyQw+QVQBgwiRBFDFNorhYlmACFLe5H4eL2xYN9b3bch8NWv/m9VG3yc2TsVhhqjmCBK3BtVTDbWIVacur5J/08YRUn8h6E7GFECCmlnHlAIFqLqofBHpdw3uqdvc8Jg0z3glVd+gEA7TuoYnpQCfaPJzjzn083pdCYukF5o6TEyDMGa4npdA4J0WgndD0BkBgTvQLk0/JTE2jVY+ehhsOkAXLkyI46PDp/TCs8yK2Sm1GZ2Lp6FgrPc+nsCThIYaEMHIYzIhoDlfvsMp79KfqDcI6D8KApdAoDwvgLgpZfexqWF5g5l8IRfquwMo/b3sxPJnIs/BMxkIGPmCxYAGwpRzI4EhRT2LhZo+cNmhXINCI4SxYO9vc/W6/WLfN8A0GwqsXv3gXNa0UOR0KA1JcyW+kDGfbkMYkZIZziLBWuoVoQ2BQohnYNggSDTV95bLu/9+M6dn7tRr18M7hsAdAASe2sXlMIxohiIDaDjWW6zG7hI7gwChD07L5cSQClbI1msRJYBMXvYfgCQA5Krpw3F/wkAAVsgO8bKCkB/P/JdA+C5514RBr29muTDPvvbo1ilcc9A5MRc7g15+nf53/7OOTdYvhASnBgylgNBuucRW4LBPkNG9BkqPz52vDz4wx9G3vw8VIwBNsa5lQNRCKTFRVrRmtd275a05QCMjBwpef7A+VjxIfsaWlGq7Dl1fvtq1HKCjAdFYngCACccYFOmSkgzmdwEOFtDCcG8Z6jqHxvdceIzn3v4zyYnwZCJSy66MFdV7gFjeF5p/Zrl5i0HQGu/ClD5hIpphEwMRJTEbx67Ld8vBAQIRKA0TdrbXAjYukCZRDi5IwGnUhGw/0AVT57qh0dO9g0ODvb8SRhinknTZJtkWUQkpmB5eXnyC1/4m/dffvnFaMsAePrpL4soomGEbY8BlHoix/5Ft2UnczMhmFe/qT8kadGSHrhZtsaTMdbZsyLZAXP0WA2eenoXHB2tOWMXF5vYgrNNXDuP8nzfW1hYPVKtDu4CgKktA+Dw4XM9pXLfhSjS/VIKG/OpK2ZTYo13sezOmR52fAaOI1J3B5ACnRokZrTXOc2b+w7U4NHTfTC8rwLNpi7qiYLNmRs4OEEqhEYj8JeWlrwtDQEpB7azqTwTxzQgULmYhlz0JAxIlJS1WBT3rTlzP23JIAS79OlCyD4EjEwMh45UYc9QGWxJTcztk902UpFhCymJ0AwUrjUVbhkAe/c+K+r1lQM9PT2PMeM2Jp1XfAUfT8IyT/ntGdFZmcoiGwZKsQPDqUhm3t5fgv5BD1EwNAPd4pGUYNtyBCaa236X8BCCUEMQxVuXBh977IU+pm2ntRJ97iXIZFG+Yee16LiJxzLmlSFmadBmDHIY9fRIl/6tMY4aMsbL6wjXTMw/J8QrQGqAKNQcBWrrAPD9wSHmbZ+IIl3NGJjzggc60l7R9TP2bmkAd1kkKZRcDeGKJrT9U0uMQaDB5PgyUItiWkVW+ldd/0ACRLF9Rm8NAE8+8kWpIz4m0DtLROW8s5GJ/YIXUCppucjXjGxVXpruXBjYtKgcByRZwN5q+4jWkCC02YEyC/Ps0e5TWZ0lXTjZTlTRGzcVgN7BC3uNkR9XStSSBk2n4uV2Xwds74QyoRNClF5x1aAApWKldTNmFlX7kCXEMDQQhAqYOA2bzO1burKFO6YKMmmsSPK2BgCN1cNo5G9TpD101Rp1zEirBcBpFuCsAMDMQThvECVrAhaAcC1WtxaYdx6yScZo4jgy0Gwa5MI6QuI1mKbYFhKYVc8IENjnwi0IgYGBsxhEZsTz4DcEauFCmjK+T3oYLYfnYqDmvMgdJEl5FogaSi9MAw3usy0hi13WLXaRkXNIRxFUuOYqKGElNWEQ0+YDsH//H41oLX4LodSvWScRjQmztXEAYrv2LUaETX+ilSQSuKyhEBE154iWb0ixfYTZlzY1xhED50tp7bHPBY/LPtm6Qqfd500F4MlTr2GT+se0wkeBWab5uk2GcnHNI8OmHQBuNYVyXnNxqxQaY8y8VvNXhF/daQxXbWaIQ2qRqf1Ckf7RTGNzKxWgIBQo3VqDgE3mAL0y70PPyBki/5RSCrMyNZt5kbRaMZHEySsKwVkzvHhv4jPcAkgImwGElROLsZq9XPb3P04Gqq6RGrNTiGkGcM8wdKwvJk0W10yxsjpori5MTb1d3zQAzp17C1fn54c9kI9IrA4YE6zLMgXDM4ORKIsGblsOzD5n50T/Sxsby0pPTgCcCS3zK2UXVchGSMKhmGk/yuRPx3tYIFfr9dW5ifHxb65uGgDVEonV0sBJK88Fq7ZGJ26Qb1MaSBsD64TiuhV71wMEv2n09PvarN0wprrHaBDWC1waTDsMuQbKegu5yLIFmY4a9fHvLy1en+wiFH51AJYWb3oS959FFGNteb+LRa1iMM98bfcWqznMtwok7CilZxiihVhN/8jQ9sNGYZ+OOC2EWhmFM8bJ2UcAsaYoXpiamfufN6em/vX67VaRfikAes6/hPFyvEugd0KK6gBDXCxkuNjjR2zHBAsVQcvts5wNeT/APmRbW0KUSIhoRam5K2Q+1ogV9IGgNlATLZWWv3lSMEap5bmZG2/889zcv7/bbM4uunjYDABGVvZ6RAMPCwlDbg6SOh7ThQ/ALm6QSVbEbrtROAUBsZU6EzCISqy0aBBdu0x0vmEUgnJqq7W+kAeVA18CUaCC4IOrNxffunjr1n/9RxhO29lvblpTtEJ9FcbBTyOIo0QqfXm7fm/rfeDO2fmw0Q2wFsEhlLyDcRz/fDyOJ35QX1MlLyyXks6pjRfL9jYABGtaa8Txrfkonvmg2bz644Wl73xPiPCaEGKZiGhTAOgb/WPU7O30Zfk0ot/PkNXlyG2zmwVC+yrQ7UDIe4fZGlGiJgn8Up+JopvzK/W3vxFEfZMCvV7mlO0oT3dG6fpKEE7MNYOfjRvTGAeAubGx4/XLl69+6NLZHQMwJD9VRaieBxRDWSmbNTHWFX8McCfewF18xukpJ4nJNUB27QlWJyf/7bvMcB0RK0VQ09JCM3OICA0psT4wsKO+tLQQXb58lTZ1YaQkSr2IpWcBaEeRVB17M7Motjmxu7GdLp/xRwtIzqI6kzjw/PMvqJdf/uvZWq22EEWRCIKgA0Aww8PDNDS0R1cqZXr33e/9Uktld84BHPWDqD0EgNVOty4a383QovwtZgcuNIKIk0+ZNDZJKwC+8pW/tF+mlpeXNyzpZmZmeGZmZuv2Bzx0+J9qDJXTiKUhRA87m1qFeGfI1/HWC5ziukB65PeLQscUu78Y3+bY4g0S2/p2gSw/g8g9nNe8mRuL3H0xNaLoIJnmwWx6u4QAALYTCN4mcW/yuLMQQOpHlGcAeBsUdrYU7SnMHxbrk3wpHNaBAtl6UNISS0AVSWfBEMchc8RbDcCHesCxka/VhBEnJPr7kjqvfaNDOx/g+pq/CzEWMkebNyTA2pViiIxZXFZUp3sOQKVnZATRv4Aoq90Ma6/vuxdCGz3T1snLCyENzPFiM/jJdCN6T9/zEJB+7RBD6Qlm21nk2wgaxs7uZ8esc7FGKFTFhZrA1gFhZKg+1Vy7ekMHM/fWA44f/6sKCO9hz+v9GGcKpWP2WjOIBS7ATg5IW9XFjQ7Y5v7J2QNjmnNxNHsVAMOPyvAfGQApx0YB8BSzEd3eJdnCisVV36Krc+e9GVitZW/mjtYoazN/5eb8P343iqaie5oFRkf/DqXs+U1m73EGI4olL24gfOz/hRDY6gPm7a+8JZ5seMqzSNvWF6VuzsXxxI+C4NL7RHF0Tz2A6FsSQY4JUT6adXKyOO1Oc92zAGKrTMZsnaCNMDEtf1UchuPfX17+73eMUbet4bfcA86c+XusN9QQAB6U6EvDpihjcYOWVyZsNiyC1j8r3BIWURSvrV369vLqW2+srH7zMgDflfjfEIBbt94Fov6S33tUsrRW+20vj9jWgV7XDusEAJE75HDiC0SBieLp2TCavrS09I3XV1bf/E6lwjebTdBwl0ZXAMbH/wHK5R2rvnfwmjFr7wv0ewv57VcaxWeJjCKOAmOW59eaP35vafHit8No4r1aTUx//vPPh6+++urdsn9De+w2/Z5y6dCpcuXY+VLpwMF8JwLDxmWKSLZ/pp0d7B4GkpVaqjebl2fjeHqGWc0yRx8w04106yvDXRy3m1C7G3unlNV9QpQHiVh2Wc7rnGDeoATM7xdC2G2QAdFawxi12ttbXd61a0ez2VRqbm7urhoPd+DR1mg/PfL7pUy2sGarNPaz1vpOo4DSwyTHNmM3e8KD8WA8GA/GPRj/BzkkIExdZQ/YAAAAAElFTkSuQmCC",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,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",
        source: "https://ai.azure.com/favicon.ico",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "42fcd4711a17b739b2ac47fa89404036ce8f7301064e93870f128f32fcb80e33",
        bytes64: 3861,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.875,
          ok: true
        }
      },
      ollama: {
        color64: "data:image/png;base64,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",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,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",
        source: "https://ollama.com/public/apple-touch-icon.png",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "16bfe040813dbf73bb881259484640115c30304671eb2f356d5f90f44eee80f1",
        bytes64: 2986,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.875,
          ok: true
        }
      },
      lmstudio: {
        color64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAALY0lEQVR42u1bC4wdZRU+5/9n5s69e/fubvdZ2N3u3gLl0VSSloKANhqpEKuWFlBDJaQJicaEImAxIRrBxPCIBGMtK6ABUgnFgEgUSqWBYmNh+4hQXkqUWmhZ9n0fc58z/zH/zNz3c3vv8tA925uZO//M3PnOf875zjn/FGBBFmRBFmRB/n8F53rBDx8hT+LfkTXCpM8R0XJUcBEieAhAABGB/JM7BAKABJL9heRBdI7JM4R9xLlGyDHnWhLu1QIECXRG5VXyCmFfld0HIku4Z9r3lGJ0dvMHf/aLgdcRUTRVAbc8RHryWPQaK2HdTCYtJSLm/CiB+9D21sZHkN0vHis5F3LHi68lKjeW+e7eB7Jj8ZYW3LDt4eFdTbeALbdFVomk9QBZdG4BgI8JfHY/Bz7W0oKXb3t4eHdTXWDLXeOIlv9SM5x6DAQFSgDBpxu8FKWqdtK+L5pG6nEQ5K8PQJ2AoA6AZceKlQ9xXYf12x4e/kvTg+ANP40sNWPW30BQT1PB57lOg+ANXYeN9+0IPtcIC7ByB7eOpLhIiTsd8PRJBB/16HBFo+ArukB6Jr1KpMW6EkCNgi/03bmDd/5J8FeN7AjuakYeUGIBP7g3hmY0fSMI8syNkuYTfNZwDI8OV47sCD7brESoRAFqr7eVLJnkQF2mW54GaW4RvSZ4O7+SAW9js2a+ogtE3w6fQxb1loAXzjbzkAwBGMuf+cJ9R18IaN8DXWDo3hPzLAJdsLkxYRGIbB7nuJ6usTtWXdr14m+uSquBJYq48jNozUsq/P07jA2pyeQTJbOXBz44pMIX1nih1c9ctHlCAIgAXHG2BcNU4SmymaxzTiwm4PBoDI4fSxXkG5qPv8cYxokorPnV267f0vWnplsAqtBajbvb2xhsXO8Hnw/LoyIAVcNS8JWEcrOckfZFHLq6A/DUzhmIhq1c0pkWA5ZrXclkcudvHw+t2HxV27+aTYOsmm/29SpVwUvgjYDPiOZB6OlTcswDUBgTBPnC/zAuaHoQlC5ZibulGYZDFpgmlQVf09TrBG+PCIDwrFUQbItTcF+n9k7TFYBuSVoOvNyeOGHCvn1xSKWoLGBZ25pWDeA1wJtpglcPxmByPJ27dx54ZBDR/Mq9w2frh5qfCKFdsxdwdzHNvbg3BocOxcHnxVzkL1IU5iMuTpQgjwazDAPg97M9/YPq455u/aihKWOdqwNCKlRRSHBGgjkTRDApppedF5haeboimq8Apx1RFnw+d4dDBOHZGlmbew+bMjGf9ymrB9tkHDqaWryh43vta9tmuB+EzwTwqEAqAnkBhA+AdADyAJAfgFoBvESUQsR08y2gIvii5KQGeEVBWHuZH85d6QXOsWxs4BycMYBOAHgbommAKFSOLwCQIICE+3yvHoxG978QnopGLOm6dlbhni87UCbX2J7eYe+t37ymM1SfArJJDNWo7WvP/IUXt8BnL26pGBhlIqWoWH/gLDkPoX9Q86++yO/f/YfporzFxREzz/zgHcsPANfWFwQlwVQBT/WAd5U4FFSrgkPWCPgcE3Uv1hxFltQOzndh0vL6aTATnqmBdpfb4xwfM6uCc2LNyYLPSXjWBDMl8nVSYMHI8fgcYgCJhsDnBbi9z0egt1eB4Oke29yLxc75GZYdqxf8zJRpje4NRxhHQo5O/9l+IOZUIwzf7OjTttSfCkO2sV0AcK7g7WadQfDIg1MQCDBQFafo6ehS7l+zqecRSX2cA3ELBAhkYAHj3CFEeZxxEIwDqKrdBAf5XZHnI5FCznmKRcnXDkYNUliie9BLnDOQvImMgDOZ0QjoGtDDl32lPV23Auwks4pfVwMv/ZBhcXVIEIs6dM0VeGV4ddu2I6PJNDK0IzaTBC+rSwbEFSYY2rMmZHzgXG4B2gbY7KVnK+H5WBgpYwFEcwXf3s7g6xvbYElQq9hklJTIGKxmHA/n23JGX1je7N1SQIgD+8Kx/S+EQ6lk7sdlsS2XSQDB1LzsseHz2u9a92V/siEFuCs8dYOXD37Z1wJw2jJPxYBmg+fgNAjKu10peMx9kcVV8Axdn/4wvejw/kihW7r5QNKA248emDEA4J4Gq8G5mb0MYP0DatVoXnd1WCPg9ZyilgWf6SmkEuLCZpTDol7wcteyCMZOmNUxNQG8lKkP0xXBy13O4EgzYoCou9dnh0yAXU+HwOdrh75TVEDEEuTCJOCZAIn1lNCF4GV7bPyDVOStV2MprqAbF8hOfJ0HRYsx3N19qnZvM9riVHej01nfhQ/H0vDgtgkIBLh0iVj/kHb759e3v8AEEAcScsuAbJpC5k5dZj2Y3F/M3E6QEDbx5SQWNuGNN5OR7qUtKcYwyxp2/kACPD7VWvfVwCwiUsMKcFau6wefybjSKYLJCTOuabD1jm0D20/mYT4R7wfcdPfE2vAbyeeKwQaDGqxc7QOPjgV+mI3UkudVtHQdZwpNm4qbQMUtNIEIpuLB0ZeemQ3HDUtkHNx2RunbCoa8Af73U89s3bl+Q1tyXvMAsBzk+TO/ZEiFTZs7QFXLl7TS7WUjFAgk2XWdZMBbv+oiP+x9drZk3UGmzKlxi8xkaAUA3NxMBZSygMj4Zc7sz1mhVwTvlLVYP81VCXiDS3Xw6Kw81RFgwjA3Pf1UaNG8KoCsXDGUsYREjOYG8CSpTvYC5WyXAZ85kPD5GusA1e4HWLlUOGMJh0cNmJowKwKSD03UGHjLJDhyMCqTmbLgkeN0W5e29UtrA5H5rQXM0hgwPWXC/b+cgOBpHvB6GTBG8eXn+rYrCiYy+QCzV4PySluCysEPqGAjFTg5aY6NTdDxrkGfDH8ynbAwqwayvDp/fdN3eo/NezEkTJtmSzK/aFjAa4diNi1rGlx93fW9T8H/gJRaQDq3MFK6QgtxjwZXjzwaLAD/6M5Q19nLlB8xk9ZLKyhn9rIY4qy2a5TzJCtNZnjG3PfKnpm0lbbL9WyuIiwQXMHxjh7tz5tvGRhtnAaFoPIvJlDCo+G3Rh4N/jH/9Cf/Sjjsi4/0dvKNlQDIrq+izB14vnT1acFj/4zBO0eMvBog13dIGPEbH7rrvUuu3TrwcmNBMF2mIQKU8njwG8XgbX29O+XVFbq8GgjZ+m4EvDyBMYLgWb7SlybcACMs8s9MJDc3zALCKmmIxHSdbRz5XfDpcjeImyRtZpaqPHwJQ8wRfOaseMwqbHkXvbjBOX7QsALMVEYB9sxHB5Zoy+7bMVxxHf7bm7sTkQT9OJUks9IsWyY1DN4IW9abByMxxsBgiAYiGIyRwRAMZBRVPexA36D+68ZjQK7xP9PTq668/Z6B92vd5PzzW7bveSY0CgQbgEjPX5ygvHRZxgEs7b1U1oh7H0XD6VjU3NU37BsfOKNFyD6iZVrIGZBdczGkzm5lctWaRcnGWQAwDghH2tuVdXf+arAu3nUrvwPu51MlWGZpVL1t6/GWn9zdP/tRPsjzT04OLerVft7axs8qWCegXF+Qq8xOtLDISKIh0zz6Vmz/24ciKXtdS7hvqDsvUghfCzvc1+955oobhqbqUQB+1LX87iemvANBz8uBDmVFJf+QxRjjlV9tjhsWPLH9OISn0iWtMim6zl767q2L17YNdySr0+DH0MjoHdIHfK28Ing5+9XAS/G2cFi8RC8F734ScXHxYw9MrqqnKfqRizGdCqeTVCEy5sXlGo3XeNQsBZ8BihDt7lHe/0Qq4MJLOsbSKesmyxSiEjfKUrmSEmQH8egbRurEu4kkIiQBIYH5H4Dw4n71ug03DP+nZgz4OGX378cvWLLMt5QIVLQpznl9Ur63xRgKVWXCEkK122TM/s849vHpCXMmNGa8ftZyryEXGX0BRWg+TiA7yMwC8GgpRG8cFmRBFmRBFmRBCuS/XFRD81/zxroAAAAASUVORK5CYII=",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAEDklEQVR42u2bXYhMYRjHf7t2s+vrApGLLeWGaCnSJnKh5EIt6+uCJOXKhUJuRHGFIhfa8nXDDXKBokUiyVeR2FCbQkSya1n2y855zavn1On0zpzZmffMvGd2/nXa2dmZOe/zn+d5/s/zvO9WKaUYyahmhKNCQIWACgEjGzV5vGc0sBRYAswBJspzHqACl5fhOf8nhtdkel4ZXhd+rPEHOAO0Bz7LGgF1wGZgNzDDQe/pA1rS18s4PGABcBqY56gn9wKrgVu2Q6AKWAFcACaUm/H/DYyoBJelv/UrwDhHjddu3wzczvcDshGg4/whMMVR43XCWwPcjEMGRwGHHTb+dzrTry3U+GwE6KS30mHj1wNtcdUBOvHtFG130e3X2TI+EwHjpchxMeGtseH2USEwG5jqIAGHgHtAreSo2AiY5miPcADokDL3sa0clSkEXEVD4PFFoBF4Z9sDktIhjkknw6Y4QiBJQ8KOOELAS4DhPelwOAs8KzcC7gCXgPfAV8N8wPfQLqDTxlprHAoBbdB24EfIWGUYjuirHhgE/paLB0wC3uZZGneGSPLJGxKv2gv8LHQi5CrGRbTrM+XvW3JVAY/yw5xylcFc8bncZDCIlMiiCn15/uPX6cS6wyUVOAWcC9zLE0+sDmV/L/SFmMbnA9Ii9xvW7f/+K5tSFNsDngAnZEHKkLVNRmt0iyHWUWwPWAg8H8Z9VICIXpEyZagRhmRyfUS8wtk6oKoA6a2TXahMOCjhcKzQZijJWGSjG0xyHfCqnLvBHqn9lSGHpGRn6LgLSbBX4vGuoZEhlMBMxngZvoQoArrzWbttAvTkdg/QmpSK0rQ1tryA0XNK2tnhwJexp6L14VYYkb8XMgccsEmAbQ/Q4+rJeb53VQ41QaOcT7CGJDVDuobYFFELWCHAZRnsL3QClGQP6JIE2+NCDuiTTN9vcS1fpW9X4u6pwHpSsiP0sRjNUFQIaJ3fKCdHEo/hekBfBuN15t+XQybPF1omH0j8e4bC6RtwXaR0eNB1QOharMzoU0o1G16va4nLqvToUUo1GdaX9cpVBXQJugG4avhbvZzSKjX05HdrHCrQKwcTrmWp5LodCekvtnOA3nSYBXyK0Ob90onFuc+QkjJYZVjzG+CkDQJ86Jp+foTxPlolAbXI5CaOGqBNkp0XkMpgZ/g9nz7B1AzNBc7LCYyPlDlMBOgzOGNLENfTgaMScvnI5CNJ1uFO0pNB7A3ZQ4wkoKoE5XC9nPtpjPEe96XVH3CxF2iI2XiNxXIANFIGS4FfRbjHb1NCd4UA3QjtKrAVHxT3HhBpDl6a4G3Ah1xyQCnRJKfUaw2DU39YWhsKVU8ku102RjAMYgelj8F1AoqOyr/NVQioEFAhYETjH07kSuas5tTVAAAAAElFTkSuQmCC",
        source: "https://lmstudio.ai/assets/marketing/logo-192x192.png",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "ec85e3dff9611289504d8f87c9434c3dc5355053c7c7beaf230859fb0cdd5610",
        bytes64: 2972,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.875,
          ok: true
        }
      },
      amdplus_gateway: {
        color64: "data:image/png;base64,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",
        color128: "data:image/png;base64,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",
        mono64: "data:image/png;base64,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",
        source: "local:src\\assets\\icons\\amd-plus.png",
        license: "Official brand mark \u2014 identification use only inside user application",
        sha256: "974889c4f306e0224528aca25315c9f4f84ba697dd6cd204305db8e4ffdcc42e",
        bytes64: 4983,
        qa: {
          cornersTransparent: true,
          boxRatio: 0.875,
          ok: true
        }
      }
    }
  };

  // packages/amd-antigravity-plugins/plugins/ai-providers/docs.bundle.json
  var docs_bundle_default = {
    schemaVersion: 1,
    generatedAt: "2026-12-11T21:46:15.482Z",
    verifiedAt: "2026-12-12",
    pages: [
      {
        id: "overview",
        group: "B\u1EAFt \u0111\u1EA7u",
        title: "T\u1ED5ng quan",
        html: '<h2 id="a-nha-cung-cap-ai-cho-antigravity-ay-u-ot-1-2-3">\u0110a nh\xE0 cung c\u1EA5p AI cho Antigravity (\u0110\u1EA7y \u0111\u1EE7 \u0110\u1EE3t 1 \u2013 2 \u2013 3)</h2>\n<p>AMD+ Engine cho ph\xE9p b\u1EA1n c\u1EAFm tr\u1EF1c ti\u1EBFp kh\xF3a API c\xE1 nh\xE2n (BYOK) c\u1EE7a <strong>24 nh\xE0 cung c\u1EA5p AI \u0111\xE3 ki\u1EC3m ch\u1EE9ng</strong> (\u0110\u1EE3t 1: Groq, OpenAI, xAI, Mistral AI, DeepSeek, OpenRouter, Cerebras \xB7 \u0110\u1EE3t 2: Together, Fireworks, DeepInfra, SambaNova, Hugging Face, NVIDIA, Qwen, Moonshot/Kimi, Z.ai, MiniMax, Cohere, Perplexity, GitHub Models \xB7 \u0110\u1EE3t 3: Azure OpenAI v1, Ollama, LM Studio, AMD+ Gateway) c\xF9ng b\u1EA5t k\u1EF3 endpoint <strong>OpenAI-Compatible</strong> t\xF9y ch\u1EC9nh n\xE0o.</p>\n<h2 id="nguyen-ly-hoat-ong">Nguy\xEAn l\xFD ho\u1EA1t \u0111\u1ED9ng</h2>\n<ul>\n<li>B\u1ED9 chuy\u1EC3n d\u1ECBch loopback HTTPS (<code>127.0.0.1</code>) ch\u1EA1y trong main process c\u1EE7a Antigravity.</li>\n<li>Gemini v\xE0 Claude g\u1ED1c v\u1EABn \u0111i qua \u0111\u01B0\u1EDDng g\u1ED1c c\u1EE7a Antigravity <strong>nguy\xEAn t\u1EEBng byte</strong> khi phi\xEAn kh\xF4ng c\xF3 l\u01B0\u1EE3t t\u1EEB model ngo\xE0i.</li>\n<li>H\u1ED7 tr\u1EE3 c\u1EA3 <strong>Chat Completions</strong> l\u1EABn <strong>Responses API</strong> (<code>/responses</code> cho OpenAI &amp; xAI) v\xE0 \u0111\u1ED5i model qua l\u1EA1i gi\u1EEFa c\xE1c h\xE3ng ngay trong <strong>c\xF9ng m\u1ED9t phi\xEAn chat</strong>.</li>\n</ul>\n<h2 id="bao-ve-khoa-api">B\u1EA3o v\u1EC7 kh\xF3a API</h2>\n<ul>\n<li>To\xE0n b\u1ED9 kh\xF3a API \u0111\u01B0\u1EE3c m\xE3 h\xF3a b\u1EB1ng <strong>Windows DPAPI</strong> (<code>electron.safeStorage</code>).</li>\n<li>Renderer kh\xF4ng bao gi\u1EDD \u0111\u1ECDc l\u1EA1i \u0111\u01B0\u1EE3c kh\xF3a th\xF4, ch\u1EC9 nh\u1EADn 4 k\xFD t\u1EF1 cu\u1ED1i \u0111\u1EC3 hi\u1EC3n th\u1ECB.</li>\n</ul>',
        toc: [
          {
            id: "a-nha-cung-cap-ai-cho-antigravity-ay-u-ot-1-2-3",
            title: "\u0110a nh\xE0 cung c\u1EA5p AI cho Antigravity (\u0110\u1EA7y \u0111\u1EE7 \u0110\u1EE3t 1 \u2013 2 \u2013 3)",
            level: 2
          },
          {
            id: "nguyen-ly-hoat-ong",
            title: "Nguy\xEAn l\xFD ho\u1EA1t \u0111\u1ED9ng",
            level: 2
          },
          {
            id: "bao-ve-khoa-api",
            title: "B\u1EA3o v\u1EC7 kh\xF3a API",
            level: 2
          }
        ]
      },
      {
        id: "quickstart",
        group: "B\u1EAFt \u0111\u1EA7u",
        title: "B\u1EAFt \u0111\u1EA7u nhanh",
        codeSamples: {
          curl: `curl https://api.groq.com/openai/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"llama-3.3-70b-versatile","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://api.groq.com/openai/v1"\n)\nresp = client.chat.completions.create(\n    model="llama-3.3-70b-versatile",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://api.groq.com/openai/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "llama-3.3-70b-versatile",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="them-khoa-api-trong-3-buoc">Th\xEAm kh\xF3a API trong 3 b\u01B0\u1EDBc</h2>\n<ul>\n<li>M\u1EDF <strong>C\xE0i \u0111\u1EB7t \u2192 M\xF4 h\xECnh \u2192 Kh\xF3a API</strong> (ho\u1EB7c m\u1EE5c <strong>Nh\xE0 cung c\u1EA5p AI \u2192 Kh\xF3a API</strong>).</li>\n<li>Ch\u1ECDn nh\xE0 cung c\u1EA5p thu\u1ED9c \u0110\u1EE3t 1, \u0110\u1EE3t 2 ho\u1EB7c \u0110\u1EE3t 3, ch\u1ECDn v\xF9ng (n\u1EBFu c\xF3) v\xE0 d\xE1n kh\xF3a API \u2014 v\u1EDBi <strong>Ollama / LM Studio</strong> kh\xF4ng c\u1EA7n kh\xF3a.</li>\n<li>H\u1EC7 th\u1ED1ng t\u1EF1 \u0111\u1ED9ng ki\u1EC3m tra <code>GET /models</code> (ho\u1EB7c <code>/catalog/models</code>, <code>/api/v1/models</code>), ch\u1EA1y ping chat 1 token, t\u1EA3i danh s\xE1ch model chat h\u1ED7 tr\u1EE3 v\xE0 hi\u1EC7n ngay trong Model Picker.</li>\n</ul>\n<h2 id="chuyen-oi-model-tuc-thi">Chuy\u1EC3n \u0111\u1ED5i model t\u1EE9c th\xEC</h2>\n<ul>\n<li>Ch\u1ECDn tr\u1EF1c ti\u1EBFp model t\u1EEB Model Picker \u1EDF khung chat Antigravity k\xE8m logo m\xE0u ch\xEDnh th\u1EE9c v\xE0 m\u1EE9c suy lu\u1EADn ph\xF9 h\u1EE3p.</li>\n<li>N\u1EBFu ch\u1ECDn m\u1ED9t model kh\xF4ng c\xF3 trong 99 khe c\u1ED1 \u0111\u1ECBnh, h\u1EC7 th\u1ED1ng t\u1EF1 \u0111\u1ECBnh tuy\u1EBFn qua khe \u0111\u1ED9ng <code>M1550</code>.</li>\n</ul>',
        toc: [
          {
            id: "them-khoa-api-trong-3-buoc",
            title: "Th\xEAm kh\xF3a API trong 3 b\u01B0\u1EDBc",
            level: 2
          },
          {
            id: "chuyen-oi-model-tuc-thi",
            title: "Chuy\u1EC3n \u0111\u1ED5i model t\u1EE9c th\xEC",
            level: 2
          }
        ]
      },
      {
        id: "models-table",
        group: "B\u1EAFt \u0111\u1EA7u",
        title: "B\u1EA3ng 24 nh\xE0 cung c\u1EA5p (\u0110\u1EE3t 1\u20133)",
        html: '<h2 id="ot-1-7-hang-pho-bien-2026-12-12">\u0110\u1EE3t 1 \u2014 7 h\xE3ng ph\u1ED5 bi\u1EBFn (2026-12-12)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>ID</th><th>Nh\xE0 cung c\u1EA5p</th><th>Base URL</th><th>H\u1EA1n m\u1EE9c</th><th>Suy lu\u1EADn</th></tr></thead><tbody>\n<tr><td><code>groq</code></td><td><strong>Groq</strong></td><td><code>https://api.groq.com/openai/v1</code></td><td><code>groq_day</code></td><td><code>reasoning_effort</code></td></tr>\n<tr><td><code>openai</code></td><td><strong>OpenAI</strong></td><td><code>https://api.openai.com/v1</code></td><td><code>openai_headers</code></td><td><code>reasoning_effort</code></td></tr>\n<tr><td><code>xai</code></td><td><strong>xAI</strong></td><td><code>https://api.x.ai/v1</code></td><td><code>none</code></td><td><code>reasoning_effort</code></td></tr>\n<tr><td><code>mistral</code></td><td><strong>Mistral AI</strong></td><td><code>https://api.mistral.ai/v1</code></td><td><code>none</code></td><td><code>reasoning_effort</code></td></tr>\n<tr><td><code>deepseek</code></td><td><strong>DeepSeek</strong></td><td><code>https://api.deepseek.com</code></td><td><code>none</code></td><td><code>deepseek_thinking</code></td></tr>\n<tr><td><code>openrouter</code></td><td><strong>OpenRouter</strong></td><td><code>https://openrouter.ai/api/v1</code></td><td><code>openrouter_key</code></td><td><code>openrouter_reasoning</code></td></tr>\n<tr><td><code>cerebras</code></td><td><strong>Cerebras</strong></td><td><code>https://api.cerebras.ai/v1</code></td><td><code>none</code></td><td><code>reasoning_effort</code></td></tr>\n</tbody></table></div>\n<h2 id="ot-2-13-hang-cloud-khu-vuc">\u0110\u1EE3t 2 \u2014 13 h\xE3ng Cloud &amp; Khu v\u1EF1c</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>ID</th><th>Nh\xE0 cung c\u1EA5p</th><th>Base URL m\u1EB7c \u0111\u1ECBnh</th><th>V\xF9ng</th><th>Suy lu\u1EADn</th></tr></thead><tbody>\n<tr><td><code>together</code></td><td><strong>Together AI</strong></td><td><code>https://api.together.ai/v1</code></td><td>2 v\xF9ng</td><td><code>reasoning_effort</code></td></tr>\n<tr><td><code>fireworks</code></td><td><strong>Fireworks AI</strong></td><td><code>https://api.fireworks.ai/inference/v1</code></td><td>M\u1EB7c \u0111\u1ECBnh</td><td><code>reasoning_effort</code></td></tr>\n<tr><td><code>deepinfra</code></td><td><strong>DeepInfra</strong></td><td><code>https://api.deepinfra.com/v1/openai</code></td><td>M\u1EB7c \u0111\u1ECBnh</td><td><code>reasoning_effort</code></td></tr>\n<tr><td><code>sambanova</code></td><td><strong>SambaNova</strong></td><td><code>https://api.sambanova.ai/v1</code></td><td>M\u1EB7c \u0111\u1ECBnh</td><td><code>reasoning_effort</code></td></tr>\n<tr><td><code>huggingface</code></td><td><strong>Hugging Face</strong></td><td><code>https://router.huggingface.co/v1</code></td><td>M\u1EB7c \u0111\u1ECBnh</td><td><code>reasoning_effort</code></td></tr>\n<tr><td><code>nvidia</code></td><td><strong>NVIDIA NIM</strong></td><td><code>https://integrate.api.nvidia.com/v1</code></td><td>M\u1EB7c \u0111\u1ECBnh</td><td><code>reasoning_effort</code></td></tr>\n<tr><td><code>qwen</code></td><td><strong>Qwen (DashScope)</strong></td><td><code>https://dashscope-intl.aliyuncs.com/compatible-mode/v1</code></td><td>4 v\xF9ng</td><td><code>reasoning_effort</code></td></tr>\n<tr><td><code>moonshot</code></td><td><strong>Moonshot (Kimi)</strong></td><td><code>https://api.moonshot.ai/v1</code></td><td>2 v\xF9ng</td><td><code>moonshot_thinking</code></td></tr>\n<tr><td><code>zai</code></td><td><strong>Z.ai (Zhipu GLM)</strong></td><td><code>https://api.z.ai/api/paas/v4</code></td><td>3 v\xF9ng</td><td><code>moonshot_thinking</code></td></tr>\n<tr><td><code>minimax</code></td><td><strong>MiniMax</strong></td><td><code>https://api.minimax.io/v1</code></td><td>2 v\xF9ng</td><td><code>reasoning_effort</code></td></tr>\n<tr><td><code>cohere</code></td><td><strong>Cohere</strong></td><td><code>https://api.cohere.ai/compatibility/v1</code></td><td>M\u1EB7c \u0111\u1ECBnh</td><td><code>none</code></td></tr>\n<tr><td><code>perplexity</code></td><td><strong>Perplexity</strong></td><td><code>https://api.perplexity.ai/v2</code></td><td>M\u1EB7c \u0111\u1ECBnh</td><td><code>reasoning_effort</code></td></tr>\n<tr><td><code>github</code></td><td><strong>GitHub Models</strong></td><td><code>https://models.github.ai/inference</code></td><td>M\u1EB7c \u0111\u1ECBnh</td><td><code>reasoning_effort</code></td></tr>\n</tbody></table></div>\n<h2 id="ot-3-4-nen-tang-cuc-bo-doanh-nghiep">\u0110\u1EE3t 3 \u2014 4 n\u1EC1n t\u1EA3ng C\u1EE5c b\u1ED9 &amp; Doanh nghi\u1EC7p</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>ID</th><th>Nh\xE0 cung c\u1EA5p</th><th>Base URL m\u1EB7c \u0111\u1ECBnh</th><th>X\xE1c th\u1EF1c</th><th>Ghi ch\xFA</th></tr></thead><tbody>\n<tr><td><code>azure_openai</code></td><td><strong>Azure OpenAI (v1)</strong></td><td><code>https://{resource}.openai.azure.com/openai/v1</code></td><td><code>header</code></td><td>S\u1EB5n s\xE0ng Agent</td></tr>\n<tr><td><code>ollama</code></td><td><strong>Ollama (C\u1EE5c b\u1ED9)</strong></td><td><code>http://localhost:11434/v1</code></td><td><code>none</code></td><td>S\u1EB5n s\xE0ng Agent</td></tr>\n<tr><td><code>lmstudio</code></td><td><strong>LM Studio (C\u1EE5c b\u1ED9)</strong></td><td><code>http://localhost:1234/v1</code></td><td><code>none</code></td><td>S\u1EB5n s\xE0ng Agent</td></tr>\n<tr><td><code>amdplus_gateway</code></td><td><strong>AMD+ Gateway</strong></td><td><code>http://127.0.0.1:8317/v1</code></td><td><code>bearer</code></td><td>S\u1EB5n s\xE0ng Agent</td></tr>\n</tbody></table></div>\n<h2 id="luu-y-loc-model">L\u01B0u \xFD l\u1ECDc model</h2>\n<ul>\n<li>T\u1EF1 \u0111\u1ED9ng lo\u1EA1i b\u1ECF model kh\xF4ng ph\u1EA3i chat (Whisper, TTS, Embeddings, Image/Video, Guard/Moderation).</li>\n<li>Model tr\xEAn b\xEAn trung gian (nh\u01B0 OpenRouter, Together, GitHub Models) tr\xF9ng v\u1EDBi <strong>Gemini</strong> ho\u1EB7c <strong>Claude</strong> g\u1ED1c \u0111\u01B0\u1EE3c \u1EA9n m\u1EB7c \u0111\u1ECBnh (c\xF3 c\xF4ng t\u1EAFc b\u1EADt l\u1EA1i trong c\xE0i \u0111\u1EB7t nh\xE0 cung c\u1EA5p).</li>\n</ul>',
        toc: [
          {
            id: "ot-1-7-hang-pho-bien-2026-12-12",
            title: "\u0110\u1EE3t 1 \u2014 7 h\xE3ng ph\u1ED5 bi\u1EBFn (2026-12-12)",
            level: 2
          },
          {
            id: "ot-2-13-hang-cloud-khu-vuc",
            title: "\u0110\u1EE3t 2 \u2014 13 h\xE3ng Cloud & Khu v\u1EF1c",
            level: 2
          },
          {
            id: "ot-3-4-nen-tang-cuc-bo-doanh-nghiep",
            title: "\u0110\u1EE3t 3 \u2014 4 n\u1EC1n t\u1EA3ng C\u1EE5c b\u1ED9 & Doanh nghi\u1EC7p",
            level: 2
          },
          {
            id: "luu-y-loc-model",
            title: "L\u01B0u \xFD l\u1ECDc model",
            level: 2
          }
        ]
      },
      {
        id: "rate-limits-errors",
        group: "B\u1EAFt \u0111\u1EA7u",
        title: "Gi\u1EDBi h\u1EA1n t\u1ED1c \u0111\u1ED9 & M\xE3 l\u1ED7i",
        html: '<h2 id="4-kieu-hien-thi-han-muc">4 ki\u1EC3u hi\u1EC3n th\u1ECB h\u1EA1n m\u1EE9c</h2>\n<ul>\n<li><code>groq_day</code>: Requests theo <strong>ng\xE0y (RPD)</strong>, Tokens theo <strong>ph\xFAt (TPM)</strong> (theo t\xE0i li\u1EC7u Groq).</li>\n<li><code>openai_headers</code>: \u0110\u1ECDc <code>x-ratelimit-*</code> v\xE0 hi\u1EC3n th\u1ECB <strong>\u0111\xFAng chu\u1ED7i reset</strong> t\u1EEB header tr\u1EA3 v\u1EC1.</li>\n<li><code>openrouter_key</code>: \u0110\u1ECDc credit c\xF2n l\u1EA1i &amp; chu k\u1EF3 reset t\u1EEB <code>GET /api/v1/key</code>.</li>\n<li><code>none</code>: \u0110\u1EBFm request &amp; token c\u1EE5c b\u1ED9 h\xF4m nay (t\u1EF1 n\xE2ng l\xEAn <code>openai_headers</code> n\u1EBFu ph\xE1t hi\u1EC7n header <code>x-ratelimit-*</code>).</li>\n</ul>\n<h2 id="xu-ly-ma-loi-tu-ong">X\u1EED l\xFD m\xE3 l\u1ED7i t\u1EF1 \u0111\u1ED9ng</h2>\n<ul>\n<li><strong>401 / 403</strong>: Kh\xF3a kh\xF4ng h\u1EE3p l\u1EC7 ho\u1EB7c h\u1EBFt quy\u1EC1n \u2014 hi\u1EC7n link trang t\u1EA1o key ch\xEDnh th\u1EE9c.</li>\n<li><strong>404</strong>: Sai Base URL ho\u1EB7c endpoint <code>/models</code>.</li>\n<li><strong>413 / 400 (qu\xE1 d\xE0i)</strong>: T\u1EF1 \u0111\u1ED9ng r\xFAt g\u1ECDn ng\u1EEF c\u1EA3nh b\u1EB1ng ContextBridge, l\u01B0u ng\xE2n s\xE1ch token \u0111\xE3 h\u1ECDc v\xE0 th\u1EED l\u1EA1i.</li>\n<li><strong>429 / 503</strong>: T\u1EF1 th\u1EED l\u1EA1i t\u1ED1i \u0111a 2 l\u1EA7n theo <code>Retry-After</code>; b\u1EA5m D\u1EEBng s\u1EBD h\u1EE7y ngay request upstream.</li>\n</ul>',
        toc: [
          {
            id: "4-kieu-hien-thi-han-muc",
            title: "4 ki\u1EC3u hi\u1EC3n th\u1ECB h\u1EA1n m\u1EE9c",
            level: 2
          },
          {
            id: "xu-ly-ma-loi-tu-ong",
            title: "X\u1EED l\xFD m\xE3 l\u1ED7i t\u1EF1 \u0111\u1ED9ng",
            level: 2
          }
        ]
      },
      {
        id: "provider-groq",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "Groq",
        presetId: "groq",
        codeSamples: {
          curl: `curl https://api.groq.com/openai/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"llama-3.3-70b-versatile","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://api.groq.com/openai/v1"\n)\nresp = client.chat.completions.create(\n    model="llama-3.3-70b-versatile",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://api.groq.com/openai/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "llama-3.3-70b-versatile",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-1">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 1)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>groq</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://api.groq.com/openai/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_completion_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>groq_day</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer">https://console.groq.com/keys</a></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>H\u1EA1n m\u1EE9c x-ratelimit-*: requests = m\u1ED7i ng\xE0y (RPD), tokens = m\u1ED7i ph\xFAt (TPM). Kh\xF4ng g\u1EEDi reasoning_format cho GPT-OSS; qwen3 \xE1nh x\u1EA1 th\u1EB3ng low/medium/high.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://console.groq.com/docs/openai" target="_blank" rel="noopener noreferrer">https://console.groq.com/docs/openai</a></li>\n<li><a href="https://console.groq.com/docs/reasoning" target="_blank" rel="noopener noreferrer">https://console.groq.com/docs/reasoning</a></li>\n<li><a href="https://console.groq.com/docs/rate-limits" target="_blank" rel="noopener noreferrer">https://console.groq.com/docs/rate-limits</a></li>\n<li><a href="https://console.groq.com/docs/api-reference" target="_blank" rel="noopener noreferrer">https://console.groq.com/docs/api-reference</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-1",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 1)",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-openai",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "OpenAI",
        presetId: "openai",
        codeSamples: {
          curl: `curl https://api.openai.com/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"gpt-4.1","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://api.openai.com/v1"\n)\nresp = client.chat.completions.create(\n    model="gpt-4.1",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://api.openai.com/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "gpt-4.1",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-1">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 1)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>openai</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://api.openai.com/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code> \xB7 Responses: <code>/responses</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_completion_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>openai_headers</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (none, minimal, low, medium, high, xhigh, max)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer">https://platform.openai.com/api-keys</a></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>D\xF9ng max_completion_tokens. reasoning_effort t\xF9y t\u1EEBng model (g\u1EB7p 400 s\u1EBD t\u1EF1 h\u1ECDc l\u1EA1i). Header x-ratelimit-* hi\u1EC3n th\u1ECB \u0111\xFAng chu\u1ED7i reset tr\u1EA3 v\u1EC1.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://developers.openai.com/api/docs/guides/rate-limits" target="_blank" rel="noopener noreferrer">https://developers.openai.com/api/docs/guides/rate-limits</a></li>\n<li><a href="https://developers.openai.com/api/docs/guides/reasoning" target="_blank" rel="noopener noreferrer">https://developers.openai.com/api/docs/guides/reasoning</a></li>\n<li><a href="https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create" target="_blank" rel="noopener noreferrer">https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-1",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 1)",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-xai",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "xAI",
        presetId: "xai",
        codeSamples: {
          curl: `curl https://api.x.ai/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"grok-3","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://api.x.ai/v1"\n)\nresp = client.chat.completions.create(\n    model="grok-3",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://api.x.ai/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "grok-3",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-1">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 1)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>xai</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://api.x.ai/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/language-models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code> \xB7 Responses: <code>/responses</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_completion_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (low, medium, high, xhigh)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://console.x.ai" target="_blank" rel="noopener noreferrer">https://console.x.ai</a></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>xAI ghi Chat Completions l\xE0 deprecated v\xE0 khuy\xEAn d\xF9ng Responses API (/responses) \u0111\u1EC3 mang \u0111\u01B0\u1EE3c reasoning m\xE3 h\xF3a gi\u1EEFa c\xE1c l\u01B0\u1EE3t. C\xF3 c\xF4ng t\u1EAFc chuy\u1EC3n sang Responses API ngay tr\xEAn th\u1EBB xAI.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://docs.x.ai/developers/rest-api-reference/inference/chat-completions" target="_blank" rel="noopener noreferrer">https://docs.x.ai/developers/rest-api-reference/inference/chat-completions</a></li>\n<li><a href="https://docs.x.ai/developers/model-capabilities/text/best-practices" target="_blank" rel="noopener noreferrer">https://docs.x.ai/developers/model-capabilities/text/best-practices</a></li>\n<li><a href="https://docs.x.ai/developers/rest-api-reference/inference/models" target="_blank" rel="noopener noreferrer">https://docs.x.ai/developers/rest-api-reference/inference/models</a></li>\n<li><a href="https://docs.x.ai/developers/model-capabilities/text/reasoning" target="_blank" rel="noopener noreferrer">https://docs.x.ai/developers/model-capabilities/text/reasoning</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-1",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 1)",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-mistral",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "Mistral AI",
        presetId: "mistral",
        codeSamples: {
          curl: `curl https://api.mistral.ai/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"mistral-large-latest","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://api.mistral.ai/v1"\n)\nresp = client.chat.completions.create(\n    model="mistral-large-latest",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://api.mistral.ai/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "mistral-large-latest",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-1">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 1)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>mistral</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://api.mistral.ai/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (none, low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://console.mistral.ai/api-keys" target="_blank" rel="noopener noreferrer">https://console.mistral.ai/api-keys</a></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>Khi suy lu\u1EADn b\u1EADt, Mistral tr\u1EA3 message.content / delta.content d\u1EA1ng m\u1EA3ng chunk (thinking + text). L\u1ECBch s\u1EED g\u1EEDi l\xEAn ch\u1EC9 gi\u1EEF ph\u1EA7n text.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://docs.mistral.ai/getting-started/quickstarts/developer/first-api-request" target="_blank" rel="noopener noreferrer">https://docs.mistral.ai/getting-started/quickstarts/developer/first-api-request</a></li>\n<li><a href="https://docs.mistral.ai/capabilities/reasoning" target="_blank" rel="noopener noreferrer">https://docs.mistral.ai/capabilities/reasoning</a></li>\n<li><a href="https://docs.mistral.ai/api/endpoint/models" target="_blank" rel="noopener noreferrer">https://docs.mistral.ai/api/endpoint/models</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-1",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 1)",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-deepseek",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "DeepSeek",
        presetId: "deepseek",
        codeSamples: {
          curl: `curl https://api.deepseek.com/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"deepseek-reasoner","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://api.deepseek.com"\n)\nresp = client.chat.completions.create(\n    model="deepseek-reasoner",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://api.deepseek.com"\n});\nconst resp = await client.chat.completions.create({\n  model: "deepseek-reasoner",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-1">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 1)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>deepseek</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://api.deepseek.com</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>deepseek_thinking</code> (low, high, max)</td></tr>\n<tr><td>Replay reasoning</td><td><code>reasoning_content</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener noreferrer">https://platform.deepseek.com/api_keys</a></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>T\xE0i li\u1EC7u kh\xF4ng d\xF9ng /v1 \u1EDF Base URL. Khi c\xF3 tools, reasoning_content c\u1EE7a l\u01B0\u1EE3t DeepSeek tr\u01B0\u1EDBc ph\u1EA3i \u0111\u01B0\u1EE3c g\u1EEDi l\u1EA1i t\u1EEB ReasoningLedger; kh\xF4ng gi\u1EDBi h\u1EA1n RPM/TPM m\xE0 theo concurrency.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://api-docs.deepseek.com/" target="_blank" rel="noopener noreferrer">https://api-docs.deepseek.com/</a></li>\n<li><a href="https://api-docs.deepseek.com/guides/thinking_mode" target="_blank" rel="noopener noreferrer">https://api-docs.deepseek.com/guides/thinking_mode</a></li>\n<li><a href="https://api-docs.deepseek.com/api/list-models" target="_blank" rel="noopener noreferrer">https://api-docs.deepseek.com/api/list-models</a></li>\n<li><a href="https://api-docs.deepseek.com/quick_start/rate_limit" target="_blank" rel="noopener noreferrer">https://api-docs.deepseek.com/quick_start/rate_limit</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-1",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 1)",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-openrouter",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "OpenRouter",
        presetId: "openrouter",
        codeSamples: {
          curl: `curl https://openrouter.ai/api/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -H "HTTP-Referer: https://antigravity.google" \\
  -H "X-OpenRouter-Title: Antigravity" \\
  -d '{"model":"openai/gpt-4.1","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://openrouter.ai/api/v1", default_headers={"HTTP-Referer":"https://antigravity.google","X-OpenRouter-Title":"Antigravity"}\n)\nresp = client.chat.completions.create(\n    model="openai/gpt-4.1",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://openrouter.ai/api/v1", defaultHeaders: {"HTTP-Referer":"https://antigravity.google","X-OpenRouter-Title":"Antigravity"}\n});\nconst resp = await client.chat.completions.create({\n  model: "openai/gpt-4.1",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-1">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 1)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>openrouter</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://openrouter.ai/api/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>openrouter_key</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>openrouter_reasoning</code> (none, minimal, low, medium, high, xhigh, max)</td></tr>\n<tr><td>Replay reasoning</td><td><code>reasoning_details</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer">https://openrouter.ai/keys</a></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>H\u1EA1n m\u1EE9c/credit \u0111\u1ECDc t\u1EEB GET /api/v1/key. T\u1EF1 \u1EA9n tr\xF9ng Gemini/Claude m\u1EB7c \u0111\u1ECBnh (c\xF3 c\xF4ng t\u1EAFc b\u1EADt l\u1EA1i). Gi\u1EEF nguy\xEAn reasoning_details ch\u1EC9 cho \u0111\xFAng model g\u1ED1c sinh ra.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://openrouter.ai/docs/api/reference/overview" target="_blank" rel="noopener noreferrer">https://openrouter.ai/docs/api/reference/overview</a></li>\n<li><a href="https://openrouter.ai/docs/use-cases/reasoning-tokens" target="_blank" rel="noopener noreferrer">https://openrouter.ai/docs/use-cases/reasoning-tokens</a></li>\n<li><a href="https://openrouter.ai/docs/limits" target="_blank" rel="noopener noreferrer">https://openrouter.ai/docs/limits</a></li>\n<li><a href="https://openrouter.ai/docs/guides/overview/models" target="_blank" rel="noopener noreferrer">https://openrouter.ai/docs/guides/overview/models</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-1",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 1)",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-cerebras",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "Cerebras",
        presetId: "cerebras",
        codeSamples: {
          curl: `curl https://api.cerebras.ai/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"llama-3.3-70b","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://api.cerebras.ai/v1"\n)\nresp = client.chat.completions.create(\n    model="llama-3.3-70b",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://api.cerebras.ai/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "llama-3.3-70b",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-1">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 1)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>cerebras</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://api.cerebras.ai/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_completion_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://cloud.cerebras.ai" target="_blank" rel="noopener noreferrer">https://cloud.cerebras.ai</a></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>Kh\xF4ng h\u1ED7 tr\u1EE3 URL \u1EA3nh ngo\xE0i v\xE0 image_url.detail (t\u1EF1 chuy\u1EC3n \u1EA3nh sang data URI). T\xEAn header h\u1EA1n m\u1EE9c t\u1EF1 ph\xE1t hi\u1EC7n l\xFAc ch\u1EA1y n\u1EBFu c\xF3.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://inference-docs.cerebras.ai/resources/openai" target="_blank" rel="noopener noreferrer">https://inference-docs.cerebras.ai/resources/openai</a></li>\n<li><a href="https://inference-docs.cerebras.ai/support/rate-limits" target="_blank" rel="noopener noreferrer">https://inference-docs.cerebras.ai/support/rate-limits</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-1",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 1)",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-together",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "Together AI",
        presetId: "together",
        codeSamples: {
          curl: `curl https://api.together.ai/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"meta-llama/Llama-3.3-70B-Instruct-Turbo","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://api.together.ai/v1"\n)\nresp = client.chat.completions.create(\n    model="meta-llama/Llama-3.3-70B-Instruct-Turbo",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://api.together.ai/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "meta-llama/Llama-3.3-70B-Instruct-Turbo",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-2">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>together</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://api.together.ai/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://api.together.ai/settings/api-keys" target="_blank" rel="noopener noreferrer">https://api.together.ai/settings/api-keys</a></td></tr>\n</tbody></table></div>\n<h2 id="danh-sach-vung-kha-dung">Danh s\xE1ch v\xF9ng kh\u1EA3 d\u1EE5ng</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>M\xE3 v\xF9ng</th><th>T\xEAn v\xF9ng</th><th>Base URL</th></tr></thead><tbody>\n<tr><td><code>global</code></td><td>To\xE0n c\u1EA7u (api.together.ai)</td><td><code>https://api.together.ai/v1</code></td></tr>\n<tr><td><code>us</code></td><td>Ch\u1EC9 x\u1EED l\xFD t\u1EA1i M\u1EF9 (us-api.together.ai)</td><td><code>https://us-api.together.ai/v1</code></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>Endpoint ch\xEDnh th\u1EE9c https://api.together.ai/v1 (domain c\u0169 api.together.xyz v\u1EABn ch\u1EA1y). C\xF3 v\xF9ng x\u1EED l\xFD ri\xEAng t\u1EA1i M\u1EF9 (us-api.together.ai). ID model d\u1EA1ng &lt;provider&gt;/&lt;model&gt;.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://docs.together.ai/docs/openai-api-compatibility" target="_blank" rel="noopener noreferrer">https://docs.together.ai/docs/openai-api-compatibility</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-2",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)",
            level: 2
          },
          {
            id: "danh-sach-vung-kha-dung",
            title: "Danh s\xE1ch v\xF9ng kh\u1EA3 d\u1EE5ng",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-fireworks",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "Fireworks AI",
        presetId: "fireworks",
        codeSamples: {
          curl: `curl https://api.fireworks.ai/inference/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"accounts/fireworks/models/llama-v3p3-70b-instruct","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://api.fireworks.ai/inference/v1"\n)\nresp = client.chat.completions.create(\n    model="accounts/fireworks/models/llama-v3p3-70b-instruct",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://api.fireworks.ai/inference/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "accounts/fireworks/models/llama-v3p3-70b-instruct",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-2">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>fireworks</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://api.fireworks.ai/inference/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://fireworks.ai/account/api-keys" target="_blank" rel="noopener noreferrer">https://fireworks.ai/account/api-keys</a></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>ID model d\u1EA1ng accounts/fireworks/models/... H\u1ED7 tr\u1EE3 t\u01B0\u01A1ng th\xEDch OpenAI Chat Completions t\u1ED1c \u0111\u1ED9 cao.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://docs.fireworks.ai/tools-sdks/openai-compatibility" target="_blank" rel="noopener noreferrer">https://docs.fireworks.ai/tools-sdks/openai-compatibility</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-2",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-deepinfra",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "DeepInfra",
        presetId: "deepinfra",
        codeSamples: {
          curl: `curl https://api.deepinfra.com/v1/openai/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"meta-llama/Llama-3.3-70B-Instruct","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://api.deepinfra.com/v1/openai"\n)\nresp = client.chat.completions.create(\n    model="meta-llama/Llama-3.3-70B-Instruct",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://api.deepinfra.com/v1/openai"\n});\nconst resp = await client.chat.completions.create({\n  model: "meta-llama/Llama-3.3-70B-Instruct",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-2">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>deepinfra</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://api.deepinfra.com/v1/openai</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://deepinfra.com/dash/api_keys" target="_blank" rel="noopener noreferrer">https://deepinfra.com/dash/api_keys</a></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>Endpoint t\u01B0\u01A1ng th\xEDch OpenAI t\u1EA1i https://api.deepinfra.com/v1/openai. T\u1EF1 ph\xE1t hi\u1EC7n header h\u1EA1n m\u1EE9c l\xFAc ch\u1EA1y.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://docs.deepinfra.com/chat/overview" target="_blank" rel="noopener noreferrer">https://docs.deepinfra.com/chat/overview</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-2",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-sambanova",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "SambaNova",
        presetId: "sambanova",
        codeSamples: {
          curl: `curl https://api.sambanova.ai/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"Meta-Llama-3.3-70B-Instruct","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://api.sambanova.ai/v1"\n)\nresp = client.chat.completions.create(\n    model="Meta-Llama-3.3-70B-Instruct",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://api.sambanova.ai/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "Meta-Llama-3.3-70B-Instruct",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-2">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>sambanova</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://api.sambanova.ai/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://cloud.sambanova.ai/apis" target="_blank" rel="noopener noreferrer">https://cloud.sambanova.ai/apis</a></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>T\u01B0\u01A1ng th\xEDch OpenAI Chat Completions tr\xEAn h\u1EA1 t\u1EA7ng SambaNova Cloud.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://docs.sambanova.ai/docs/en/get-started/api-keys-urls" target="_blank" rel="noopener noreferrer">https://docs.sambanova.ai/docs/en/get-started/api-keys-urls</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-2",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-huggingface",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "Hugging Face",
        presetId: "huggingface",
        codeSamples: {
          curl: `curl https://router.huggingface.co/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"Qwen/Qwen2.5-72B-Instruct:cheapest","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://router.huggingface.co/v1"\n)\nresp = client.chat.completions.create(\n    model="Qwen/Qwen2.5-72B-Instruct:cheapest",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://router.huggingface.co/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "Qwen/Qwen2.5-72B-Instruct:cheapest",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-2">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>huggingface</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://router.huggingface.co/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://huggingface.co/settings/tokens" target="_blank" rel="noopener noreferrer">https://huggingface.co/settings/tokens</a></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>Hugging Face Inference Providers router. H\u1ED7 tr\u1EE3 ch\u1ECDn nh\xE0 ch\u1EA1y model qua h\u1EADu t\u1ED1 model:provider (vd :groq, :cheapest).</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://huggingface.co/docs/inference-providers/index" target="_blank" rel="noopener noreferrer">https://huggingface.co/docs/inference-providers/index</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-2",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-nvidia",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "NVIDIA NIM",
        presetId: "nvidia",
        codeSamples: {
          curl: `curl https://integrate.api.nvidia.com/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"meta/llama-3.3-70b-instruct","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://integrate.api.nvidia.com/v1"\n)\nresp = client.chat.completions.create(\n    model="meta/llama-3.3-70b-instruct",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://integrate.api.nvidia.com/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "meta/llama-3.3-70b-instruct",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-2">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>nvidia</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://integrate.api.nvidia.com/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://build.nvidia.com" target="_blank" rel="noopener noreferrer">https://build.nvidia.com</a></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>API NVIDIA Build / NIM t\u01B0\u01A1ng th\xEDch OpenAI t\u1EA1i https://integrate.api.nvidia.com/v1.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://build.nvidia.com" target="_blank" rel="noopener noreferrer">https://build.nvidia.com</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-2",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-qwen",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "Qwen (DashScope)",
        presetId: "qwen",
        codeSamples: {
          curl: `curl https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"qwen-plus","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://dashscope-intl.aliyuncs.com/compatible-mode/v1"\n)\nresp = client.chat.completions.create(\n    model="qwen-plus",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "qwen-plus",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-2">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>qwen</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://dashscope-intl.aliyuncs.com/compatible-mode/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://modelstudio.console.alibabacloud.com/?tab=playground#/api-key" target="_blank" rel="noopener noreferrer">https://modelstudio.console.alibabacloud.com/?tab=playground#/api-key</a></td></tr>\n</tbody></table></div>\n<h2 id="danh-sach-vung-kha-dung">Danh s\xE1ch v\xF9ng kh\u1EA3 d\u1EE5ng</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>M\xE3 v\xF9ng</th><th>T\xEAn v\xF9ng</th><th>Base URL</th></tr></thead><tbody>\n<tr><td><code>sg</code></td><td>Singapore (Qu\u1ED1c t\u1EBF)</td><td><code>https://dashscope-intl.aliyuncs.com/compatible-mode/v1</code></td></tr>\n<tr><td><code>us</code></td><td>Virginia (M\u1EF9)</td><td><code>https://dashscope-us.aliyuncs.com/compatible-mode/v1</code></td></tr>\n<tr><td><code>cn-bj</code></td><td>B\u1EAFc Kinh (Trung Qu\u1ED1c)</td><td><code>https://dashscope.aliyuncs.com/compatible-mode/v1</code></td></tr>\n<tr><td><code>cn-hk</code></td><td>H\u1ED3ng K\xF4ng</td><td><code>https://cn-hongkong.dashscope.aliyuncs.com/compatible-mode/v1</code></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>M\u1ED7i v\xF9ng Alibaba Model Studio (Singapore, Virginia, B\u1EAFc Kinh, H\u1ED3ng K\xF4ng) d\xF9ng kh\xF3a API ri\xEAng. C\u0169ng c\xF3 th\u1EC3 nh\u1EADp Base URL workspace ri\xEAng ({WorkspaceId}....maas.aliyuncs.com).</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://www.alibabacloud.com/help/en/model-studio/base-url" target="_blank" rel="noopener noreferrer">https://www.alibabacloud.com/help/en/model-studio/base-url</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-2",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)",
            level: 2
          },
          {
            id: "danh-sach-vung-kha-dung",
            title: "Danh s\xE1ch v\xF9ng kh\u1EA3 d\u1EE5ng",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-moonshot",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "Moonshot (Kimi)",
        presetId: "moonshot",
        codeSamples: {
          curl: `curl https://api.moonshot.ai/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"kimi-k2-0905-preview","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://api.moonshot.ai/v1"\n)\nresp = client.chat.completions.create(\n    model="kimi-k2-0905-preview",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://api.moonshot.ai/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "kimi-k2-0905-preview",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-2">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>moonshot</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://api.moonshot.ai/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>moonshot_thinking</code> (none, low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>reasoning_content</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://platform.moonshot.ai/console/api-keys" target="_blank" rel="noopener noreferrer">https://platform.moonshot.ai/console/api-keys</a></td></tr>\n</tbody></table></div>\n<h2 id="danh-sach-vung-kha-dung">Danh s\xE1ch v\xF9ng kh\u1EA3 d\u1EE5ng</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>M\xE3 v\xF9ng</th><th>T\xEAn v\xF9ng</th><th>Base URL</th></tr></thead><tbody>\n<tr><td><code>intl</code></td><td>Qu\u1ED1c t\u1EBF (api.moonshot.ai)</td><td><code>https://api.moonshot.ai/v1</code></td></tr>\n<tr><td><code>cn</code></td><td>Trung Qu\u1ED1c (api.moonshot.cn)</td><td><code>https://api.moonshot.cn/v1</code></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>H\u1ED7 tr\u1EE3 v\xF9ng Qu\u1ED1c t\u1EBF (api.moonshot.ai) v\xE0 Trung Qu\u1ED1c (api.moonshot.cn). B\u1EADt/t\u1EAFt ch\u1EBF \u0111\u1ED9 thinking cho Kimi qua tham s\u1ED1 thinking.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://platform.kimi.ai/docs/api/overview" target="_blank" rel="noopener noreferrer">https://platform.kimi.ai/docs/api/overview</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-2",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)",
            level: 2
          },
          {
            id: "danh-sach-vung-kha-dung",
            title: "Danh s\xE1ch v\xF9ng kh\u1EA3 d\u1EE5ng",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-zai",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "Z.ai (Zhipu GLM)",
        presetId: "zai",
        codeSamples: {
          curl: `curl https://api.z.ai/api/paas/v4/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"glm-4.5","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://api.z.ai/api/paas/v4"\n)\nresp = client.chat.completions.create(\n    model="glm-4.5",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://api.z.ai/api/paas/v4"\n});\nconst resp = await client.chat.completions.create({\n  model: "glm-4.5",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-2">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>zai</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://api.z.ai/api/paas/v4</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>moonshot_thinking</code> (none, low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://z.ai/manage-apikey/apikey-list" target="_blank" rel="noopener noreferrer">https://z.ai/manage-apikey/apikey-list</a></td></tr>\n</tbody></table></div>\n<h2 id="danh-sach-vung-kha-dung">Danh s\xE1ch v\xF9ng kh\u1EA3 d\u1EE5ng</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>M\xE3 v\xF9ng</th><th>T\xEAn v\xF9ng</th><th>Base URL</th></tr></thead><tbody>\n<tr><td><code>intl</code></td><td>Qu\u1ED1c t\u1EBF (api.z.ai)</td><td><code>https://api.z.ai/api/paas/v4</code></td></tr>\n<tr><td><code>cn</code></td><td>Trung Qu\u1ED1c (open.bigmodel.cn)</td><td><code>https://open.bigmodel.cn/api/paas/v4</code></td></tr>\n<tr><td><code>coding</code></td><td>G\xF3i Coding (api.z.ai/api/coding)</td><td><code>https://api.z.ai/api/coding/paas/v4</code></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>H\u1ED7 tr\u1EE3 3 v\xF9ng: Qu\u1ED1c t\u1EBF, Trung Qu\u1ED1c (BigModel) v\xE0 g\xF3i Coding. L\u01B0u \xFD: kh\xF3a g\xF3i Coding b\u1EAFt bu\u1ED9c ch\u1ECDn v\xF9ng Coding.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://docs.z.ai/api-reference/introduction" target="_blank" rel="noopener noreferrer">https://docs.z.ai/api-reference/introduction</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-2",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)",
            level: 2
          },
          {
            id: "danh-sach-vung-kha-dung",
            title: "Danh s\xE1ch v\xF9ng kh\u1EA3 d\u1EE5ng",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-minimax",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "MiniMax",
        presetId: "minimax",
        codeSamples: {
          curl: `curl https://api.minimax.io/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"MiniMax-M1","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://api.minimax.io/v1"\n)\nresp = client.chat.completions.create(\n    model="MiniMax-M1",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://api.minimax.io/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "MiniMax-M1",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-2">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>minimax</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://api.minimax.io/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://platform.minimax.io/user-center/basic-information/interface-key" target="_blank" rel="noopener noreferrer">https://platform.minimax.io/user-center/basic-information/interface-key</a></td></tr>\n</tbody></table></div>\n<h2 id="danh-sach-vung-kha-dung">Danh s\xE1ch v\xF9ng kh\u1EA3 d\u1EE5ng</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>M\xE3 v\xF9ng</th><th>T\xEAn v\xF9ng</th><th>Base URL</th></tr></thead><tbody>\n<tr><td><code>intl</code></td><td>Qu\u1ED1c t\u1EBF (api.minimax.io)</td><td><code>https://api.minimax.io/v1</code></td></tr>\n<tr><td><code>cn</code></td><td>Trung Qu\u1ED1c (api.minimaxi.com)</td><td><code>https://api.minimaxi.com/v1</code></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>H\u1ED7 tr\u1EE3 v\xF9ng Qu\u1ED1c t\u1EBF (api.minimax.io) v\xE0 Trung Qu\u1ED1c (api.minimaxi.com), c\xF3 tham s\u1ED1 reasoning_effort.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://platform.minimax.io/docs/guides/text-generation" target="_blank" rel="noopener noreferrer">https://platform.minimax.io/docs/guides/text-generation</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-2",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)",
            level: 2
          },
          {
            id: "danh-sach-vung-kha-dung",
            title: "Danh s\xE1ch v\xF9ng kh\u1EA3 d\u1EE5ng",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-cohere",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "Cohere",
        presetId: "cohere",
        codeSamples: {
          curl: `curl https://api.cohere.ai/compatibility/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"command-a-03-2025","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://api.cohere.ai/compatibility/v1"\n)\nresp = client.chat.completions.create(\n    model="command-a-03-2025",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://api.cohere.ai/compatibility/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "command-a-03-2025",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-2">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>cohere</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://api.cohere.ai/compatibility/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>none</code> (T\u1EF1 ph\xE1t hi\u1EC7n l\xFAc ch\u1EA1y)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://dashboard.cohere.com/api-keys" target="_blank" rel="noopener noreferrer">https://dashboard.cohere.com/api-keys</a></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>Endpoint t\u01B0\u01A1ng th\xEDch OpenAI c\u1EE7a Cohere kh\xF4ng nh\u1EADn stream_options (m\u1EB7c \u0111\u1ECBnh t\u1EAFt streamOptions, v\u1EABn x\xE1c minh qua Ki\u1EC3m tra s\xE2u).</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://docs.cohere.com/docs/compatibility-api" target="_blank" rel="noopener noreferrer">https://docs.cohere.com/docs/compatibility-api</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-2",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-perplexity",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "Perplexity",
        presetId: "perplexity",
        codeSamples: {
          curl: `curl https://api.perplexity.ai/v2/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"sonar","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://api.perplexity.ai/v2"\n)\nresp = client.chat.completions.create(\n    model="sonar",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://api.perplexity.ai/v2"\n});\nconst resp = await client.chat.completions.create({\n  model: "sonar",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-2">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>perplexity</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://api.perplexity.ai/v2</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>Ch\u1EC9 chat</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://www.perplexity.ai/settings/api" target="_blank" rel="noopener noreferrer">https://www.perplexity.ai/settings/api</a></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>L\u01B0u \xFD: Sonar Chat Completions \u0111\xE3 ng\u1EEBng t\u1EEB 27/09/2026. T\xE0i li\u1EC7u m\u1EDBi d\xF9ng https://api.perplexity.ai/v2; ch\u1EC9 ph\u1EE5c v\u1EE5 tr\xF2 chuy\u1EC7n (Ch\u1EC9 chat, kh\xF4ng d\xF9ng cho Agent).</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://docs.perplexity.ai/docs/sonar/openai-compatibility" target="_blank" rel="noopener noreferrer">https://docs.perplexity.ai/docs/sonar/openai-compatibility</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-2",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-github",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "GitHub Models",
        presetId: "github",
        codeSamples: {
          curl: `curl https://models.github.ai/inference/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/vnd.github+json" \\
  -H "X-GitHub-Api-Version: 2022-11-28" \\
  -d '{"model":"openai/gpt-4.1","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://models.github.ai/inference", default_headers={"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"}\n)\nresp = client.chat.completions.create(\n    model="openai/gpt-4.1",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://models.github.ai/inference", defaultHeaders: {"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"}\n});\nconst resp = await client.chat.completions.create({\n  model: "openai/gpt-4.1",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-2">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>github</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://models.github.ai/inference</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/catalog/models (g\u1ED1c origin)</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_completion_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://github.com/settings/tokens" target="_blank" rel="noopener noreferrer">https://github.com/settings/tokens</a></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>GitHub PAT c\u1EA7n quy\u1EC1n models: read. Danh s\xE1ch m\xF4 h\xECnh \u0111\u1ECDc t\u1EEB GET https://models.github.ai/catalog/models, g\u1ECDi suy lu\u1EADn t\u1EA1i /inference/chat/completions.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://docs.github.com/en/rest/models/inference" target="_blank" rel="noopener noreferrer">https://docs.github.com/en/rest/models/inference</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-2",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 2)",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-azure_openai",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "Azure OpenAI (v1)",
        presetId: "azure_openai",
        codeSamples: {
          curl: `curl https://{resource}.openai.azure.com/openai/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"my-gpt41-deployment","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="https://{resource}.openai.azure.com/openai/v1"\n)\nresp = client.chat.completions.create(\n    model="my-gpt41-deployment",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "https://{resource}.openai.azure.com/openai/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "my-gpt41-deployment",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-3">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 3)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>azure_openai</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>https://{resource}.openai.azure.com/openai/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>header</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code> \xB7 Responses: <code>/responses</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_completion_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>openai_headers</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://ai.azure.com" target="_blank" rel="noopener noreferrer">https://ai.azure.com</a></td></tr>\n</tbody></table></div>\n<h2 id="danh-sach-vung-kha-dung">Danh s\xE1ch v\xF9ng kh\u1EA3 d\u1EE5ng</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>M\xE3 v\xF9ng</th><th>T\xEAn v\xF9ng</th><th>Base URL</th></tr></thead><tbody>\n<tr><td><code>azure-openai</code></td><td>Azure OpenAI (*.openai.azure.com)</td><td><code>https://{resource}.openai.azure.com/openai/v1</code></td></tr>\n<tr><td><code>azure-foundry</code></td><td>Azure AI Foundry (*.services.ai.azure.com)</td><td><code>https://{resource}.services.ai.azure.com/openai/v1</code></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>Azure OpenAI API v1 KH\xD4NG d\xF9ng tham s\u1ED1 api-version (t\u1EF1 lo\u1EA1i b\u1ECF n\u1EBFu c\xF3). Thay {resource} b\u1EB1ng t\xEAn resource Azure c\u1EE7a b\u1EA1n; t\xEAn model = t\xEAn deployment.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://learn.microsoft.com/azure/foundry/openai/api-version-lifecycle" target="_blank" rel="noopener noreferrer">https://learn.microsoft.com/azure/foundry/openai/api-version-lifecycle</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-3",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 3)",
            level: 2
          },
          {
            id: "danh-sach-vung-kha-dung",
            title: "Danh s\xE1ch v\xF9ng kh\u1EA3 d\u1EE5ng",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-ollama",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "Ollama (C\u1EE5c b\u1ED9)",
        presetId: "ollama",
        codeSamples: {
          curl: `curl http://localhost:11434/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"qwen3:8b","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="http://localhost:11434/v1"\n)\nresp = client.chat.completions.create(\n    model="qwen3:8b",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "http://localhost:11434/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "qwen3:8b",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-3">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 3)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>ollama</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>http://localhost:11434/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>none</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://ollama.com/download" target="_blank" rel="noopener noreferrer">https://ollama.com/download</a></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>Ch\u1EA1y m\xF4 h\xECnh c\u1EE5c b\u1ED9 qua Ollama (kh\xF4ng c\u1EA7n kh\xF3a API, t\u1EF1 g\u1EEDi Bearer ollama). T\u1EF1 \u0111\u1ECDc kh\u1EA3 n\u0103ng tools / vision / thinking v\xE0 context_length t\u1EEB POST /api/show.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://docs.ollama.com/api/openai-compatibility" target="_blank" rel="noopener noreferrer">https://docs.ollama.com/api/openai-compatibility</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-3",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 3)",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-lmstudio",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "LM Studio (C\u1EE5c b\u1ED9)",
        presetId: "lmstudio",
        codeSamples: {
          curl: `curl http://localhost:1234/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"qwen2.5-coder-7b-instruct","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="http://localhost:1234/v1"\n)\nresp = client.chat.completions.create(\n    model="qwen2.5-coder-7b-instruct",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "http://localhost:1234/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "qwen2.5-coder-7b-instruct",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-3">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 3)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>lmstudio</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>http://localhost:1234/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>none</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/api/v1/models (g\u1ED1c origin)</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td><a href="https://lmstudio.ai" target="_blank" rel="noopener noreferrer">https://lmstudio.ai</a></td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>Ch\u1EA1y m\xF4 h\xECnh c\u1EE5c b\u1ED9 qua LM Studio Server (&gt;= 0.4.0, kh\xF4ng c\u1EA7n kh\xF3a API). T\u1EF1 \u0111\u1ECDc metadata chi ti\u1EBFt t\u1EEB GET /api/v1/models (fallback /v1/models).</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li><a href="https://lmstudio.ai/docs/developer/openai-api" target="_blank" rel="noopener noreferrer">https://lmstudio.ai/docs/developer/openai-api</a></li>\n<li><a href="https://lmstudio.ai/docs/app/api/endpoints/rest" target="_blank" rel="noopener noreferrer">https://lmstudio.ai/docs/app/api/endpoints/rest</a></li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-3",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 3)",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "provider-amdplus_gateway",
        group: "Nh\xE0 cung c\u1EA5p",
        title: "AMD+ Gateway",
        presetId: "amdplus_gateway",
        codeSamples: {
          curl: `curl http://127.0.0.1:8317/v1/chat/completions \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"gpt-4.1","messages":[{"role":"user","content":"Xin ch\xE0o!"}]}'`,
          python: 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="http://127.0.0.1:8317/v1"\n)\nresp = client.chat.completions.create(\n    model="gpt-4.1",\n    messages=[{"role": "user", "content": "Xin ch\xE0o!"}]\n)\nprint(resp.choices[0].message.content)',
          javascript: 'import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "http://127.0.0.1:8317/v1"\n});\nconst resp = await client.chat.completions.create({\n  model: "gpt-4.1",\n  messages: [{ role: "user", content: "Xin ch\xE0o!" }]\n});\nconsole.log(resp.choices[0].message.content);'
        },
        html: '<h2 id="thong-so-ky-thuat-a-kiem-2026-12-12-ot-3">Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 3)</h2>\n<div class="amd-prov-table-wrap"><table><thead><tr><th>Thu\u1ED9c t\xEDnh</th><th>Gi\xE1 tr\u1ECB</th></tr></thead><tbody>\n<tr><td>M\xE3 preset</td><td><code>amdplus_gateway</code></td></tr>\n<tr><td>Base URL m\u1EB7c \u0111\u1ECBnh</td><td><code>http://127.0.0.1:8317/v1</code></td></tr>\n<tr><td>Ki\u1EC3u x\xE1c th\u1EF1c</td><td><code>bearer</code></td></tr>\n<tr><td>Endpoint Models</td><td><code>/models</code></td></tr>\n<tr><td>Endpoint Chat</td><td><code>/chat/completions</code></td></tr>\n<tr><td>Tr\u01B0\u1EDDng gi\u1EDBi h\u1EA1n output</td><td><code>max_completion_tokens</code></td></tr>\n<tr><td>Ki\u1EC3u h\u1EA1n m\u1EE9c</td><td><code>none</code></td></tr>\n<tr><td>Tham s\u1ED1 suy lu\u1EADn</td><td><code>reasoning_effort</code> (low, medium, high)</td></tr>\n<tr><td>Replay reasoning</td><td><code>none</code></td></tr>\n<tr><td>S\u1EB5n s\xE0ng Agent</td><td>C\xF3</td></tr>\n<tr><td>L\u1EA5y kh\xF3a API</td><td>Kh\xF4ng c\u1EA7n kh\xF3a ho\u1EB7c d\xF9ng kh\xF3a n\u1ED9i b\u1ED9</td></tr>\n</tbody></table></div>\n<h2 id="luu-y-ac-thu">L\u01B0u \xFD \u0111\u1EB7c th\xF9</h2>\n<blockquote>K\u1EBFt n\u1ED1i tr\u1EF1c ti\u1EBFp t\u1EDBi c\u1ED5ng Local Access (D\u1ECBch v\u1EE5 API c\u1EE5c b\u1ED9) \u0111ang ch\u1EA1y trong \u1EE9ng d\u1EE5ng AMD+ tr\xEAn loopback 127.0.0.1 \u0111\u1EC3 d\xF9ng l\u1EA1i c\xE1c t\xE0i kho\u1EA3n \u0111\xE3 c\u1EA5u h\xECnh.</blockquote>\n<h2 id="tai-lieu-chinh-thuc">T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c</h2>\n<ul>\n<li>S\u1EED d\u1EE5ng t\xE0i li\u1EC7u n\u1ED9i b\u1ED9 AMD+</li>\n</ul>',
        toc: [
          {
            id: "thong-so-ky-thuat-a-kiem-2026-12-12-ot-3",
            title: "Th\xF4ng s\u1ED1 k\u1EF9 thu\u1EADt \u0111\xE3 ki\u1EC3m (2026-12-12 \xB7 \u0110\u1EE3t 3)",
            level: 2
          },
          {
            id: "luu-y-ac-thu",
            title: "L\u01B0u \xFD \u0111\u1EB7c th\xF9",
            level: 2
          },
          {
            id: "tai-lieu-chinh-thuc",
            title: "T\xE0i li\u1EC7u ch\xEDnh th\u1EE9c",
            level: 2
          }
        ]
      },
      {
        id: "session-continuity",
        group: "T\xEDnh n\u0103ng",
        title: "\u0110\u1ED5i model gi\u1EEFa phi\xEAn chat",
        html: '<h2 id="giu-nguyen-phien-khi-oi-model">Gi\u1EEF nguy\xEAn phi\xEAn khi \u0111\u1ED5i model</h2>\n<p>B\u1EA1n c\xF3 th\u1EC3 b\u1EAFt \u0111\u1EA7u phi\xEAn b\u1EB1ng <strong>Groq</strong> (\u0111\u1ECDc m\xE3 ngu\u1ED3n), chuy\u1EC3n sang <strong>OpenAI</strong> (l\u1EADp k\u1EBF ho\u1EA1ch), r\u1ED3i chuy\u1EC3n sang <strong>Gemini g\u1ED1c</strong> (g\u1ECDi tool s\u1EEDa t\u1EC7p) trong <strong>c\xF9ng m\u1ED9t phi\xEAn chat</strong>.</p>\n<h2 id="4-co-che-bao-ve-phien">4 c\u01A1 ch\u1EBF b\u1EA3o v\u1EC7 phi\xEAn</h2>\n<ul>\n<li><strong>\u0110\xE1nh d\u1EA5u ngu\u1ED3n tool call</strong>: M\u1ECDi tool call do model ngo\xE0i sinh \u0111\u1EC1u mang ti\u1EC1n t\u1ED1 <code>call_amd_&lt;instance&gt;_&lt;id&gt;</code>.</li>\n<li><strong>C\u1EA7u n\u1ED1i thoughtSignature cho Gemini 3+</strong>: Khi chuy\u1EC3n t\u1EEB model ngo\xE0i v\u1EC1 Gemini g\u1ED1c, ch\u1EC9 nh\u1EEFng ph\u1EA7n <code>functionCall</code> mang ti\u1EC1n t\u1ED1 <code>call_amd_</code> thi\u1EBFu <code>thoughtSignature</code> m\u1EDBi \u0111\u01B0\u1EE3c g\u1EAFn <code>skip_thought_signature_validator</code>. N\u1EBFu Cloud Code t\u1EEB ch\u1ED1i (400), Ph\u01B0\u01A1ng \xE1n B t\u1EF1 chuy\u1EC3n c\xE1c l\u01B0\u1EE3t ngo\xE0i \u0111\xF3 th\xE0nh t\xF3m t\u1EAFt v\u0103n b\u1EA3n \u1EDF b\u1EA3n g\u1EEDi \u0111i m\xE0 kh\xF4ng s\u1EEDa l\u1ECBch s\u1EED khung chat.</li>\n<li><strong>ReasoningLedger</strong>: L\u01B0u <code>reasoning_content</code> (DeepSeek) v\xE0 <code>reasoning_details</code> (OpenRouter) v\xE0o <code>byok-session-ledger.jsonl</code> (TTL 7 ng\xE0y, t\u1ED1i \u0111a 50 MB) \u0111\u1EC3 g\u1EAFn l\u1EA1i \u0111\xFAng y\xEAu c\u1EA7u t\u1EEBng h\xE3ng.</li>\n<li><strong>ContextBridge</strong>: Khi chuy\u1EC3n t\u1EEB model context l\u1EDBn (vd Gemini 1M) sang model nh\u1ECF h\u01A1n, t\u1EF1 gi\u1EEF system prompt + tin nh\u1EAFn \u0111\u1EA7u ti\xEAn + 6 l\u01B0\u1EE3t g\u1EA7n nh\u1EA5t m\xE0 kh\xF4ng t\xE1ch c\u1EB7p <code>functionCall</code>/<code>functionResponse</code>.</li>\n</ul>',
        toc: [
          {
            id: "giu-nguyen-phien-khi-oi-model",
            title: "Gi\u1EEF nguy\xEAn phi\xEAn khi \u0111\u1ED5i model",
            level: 2
          },
          {
            id: "4-co-che-bao-ve-phien",
            title: "4 c\u01A1 ch\u1EBF b\u1EA3o v\u1EC7 phi\xEAn",
            level: 2
          }
        ]
      },
      {
        id: "capabilities-and-slots",
        group: "T\xEDnh n\u0103ng",
        title: "Nh\u1EADn di\u1EC7n kh\u1EA3 n\u0103ng, Ghim & 99 khe",
        html: '<h2 id="4-tang-nhan-dien-kha-nang">4 t\u1EA7ng nh\u1EADn di\u1EC7n kh\u1EA3 n\u0103ng</h2>\n<ul>\n<li><strong>T1</strong>: K\u1EBFt qu\u1EA3 <strong>Ki\u1EC3m tra s\xE2u</strong> (probe &lt;= 16 token/l\u1EA7n) &amp; h\u1ECDc l\u1ED7i 400/413 l\xFAc ch\u1EA1y, l\u01B0u cache 14 ng\xE0y trong <code>model-capabilities.json</code>.</li>\n<li><strong>T2</strong>: Si\xEAu d\u1EEF li\u1EC7u t\u1EEB <code>/models</code> (ho\u1EB7c <code>/v1/language-models</code> v\u1EDBi xAI).</li>\n<li><strong>T3</strong>: B\u1EA3ng \u0111\u1EB7c t\u1EA3 t\u0129nh \u0111\xE3 \u0111\u1ED1i chi\u1EBFu t\xE0i li\u1EC7u ch\xEDnh th\u1EE9c.</li>\n<li><strong>T4</strong>: \u0110o\xE1n theo t\xEAn model (hi\u1EC7n tooltip <strong>Ch\u01B0a ki\u1EC3m tra</strong>).</li>\n</ul>\n<h2 id="gioi-han-99-khe-antigravity">Gi\u1EDBi h\u1EA1n 99 khe Antigravity</h2>\n<ul>\n<li>M\u1ED7i nh\xE0 cung c\u1EA5p m\u1EB7c \u0111\u1ECBnh nh\u1EADn t\u1ED1i \u0111a <strong>8 model x\u1EBFp h\u1EA1ng cao nh\u1EA5t</strong> c\u1ED9ng to\xE0n b\u1ED9 model \u0111\u01B0\u1EE3c <strong>Ghim</strong>.</li>\n<li>V\u01B0\u1EE3t 99 khe \u01B0u ti\xEAn: <strong>Ghim \u2192 D\xF9ng g\u1EA7n \u0111\xE2y \u2192 X\u1EBFp h\u1EA1ng</strong>. Model ngo\xE0i 99 khe v\u1EABn ch\u1ECDn \u0111\u01B0\u1EE3c qua router \u0111\u1ED9ng <code>M1550</code>.</li>\n</ul>',
        toc: [
          {
            id: "4-tang-nhan-dien-kha-nang",
            title: "4 t\u1EA7ng nh\u1EADn di\u1EC7n kh\u1EA3 n\u0103ng",
            level: 2
          },
          {
            id: "gioi-han-99-khe-antigravity",
            title: "Gi\u1EDBi h\u1EA1n 99 khe Antigravity",
            level: 2
          }
        ]
      },
      {
        id: "local-models-ollama-lmstudio",
        group: "H\u01B0\u1EDBng d\u1EABn",
        title: "Model c\u1EE5c b\u1ED9 (Ollama & LM Studio)",
        html: '<h2 id="chay-hoan-toan-ngoai-tuyen-khong-can-khoa-api">Ch\u1EA1y ho\xE0n to\xE0n ngo\u1EA1i tuy\u1EBFn kh\xF4ng c\u1EA7n kh\xF3a API</h2>\n<ul>\n<li><strong>Ollama</strong>: C\xE0i Ollama v\xE0 k\xE9o model (vd <code>ollama pull qwen3:8b</code>). Th\xEAm preset <strong>Ollama (C\u1EE5c b\u1ED9)</strong> (<code>http://localhost:11434/v1</code>), nh\u1EA5n <strong>K\u1EBFt n\u1ED1i &amp; T\u1EA3i m\xF4 h\xECnh</strong>. H\u1EC7 th\u1ED1ng t\u1EF1 g\u1ECDi <code>POST /api/show</code> \u0111\u1EC3 \u0111\u1ECDc ch\xEDnh x\xE1c h\u1ED7 tr\u1EE3 Tools, Vision, Thinking v\xE0 Context Window.</li>\n<li><strong>LM Studio</strong>: B\u1EADt Local Server trong LM Studio (&gt;= 0.4.0) \u1EDF c\u1ED5ng <code>1234</code>. Th\xEAm preset <strong>LM Studio (C\u1EE5c b\u1ED9)</strong> (<code>http://localhost:1234/v1</code>). H\u1EC7 th\u1ED1ng \u0111\u1ECDc metadata t\u1EEB <code>GET /api/v1/models</code> v\xE0 t\u1EF1 d\u1EF1 ph\xF2ng sang <code>/v1/models</code>.</li>\n</ul>',
        toc: [
          {
            id: "chay-hoan-toan-ngoai-tuyen-khong-can-khoa-api",
            title: "Ch\u1EA1y ho\xE0n to\xE0n ngo\u1EA1i tuy\u1EBFn kh\xF4ng c\u1EA7n kh\xF3a API",
            level: 2
          }
        ]
      },
      {
        id: "azure-and-amdplus-gateway",
        group: "H\u01B0\u1EDBng d\u1EABn",
        title: "Azure OpenAI v1 & AMD+ Gateway",
        html: '<h2 id="azure-openai-ai-foundry-api-v1">Azure OpenAI / AI Foundry (API v1)</h2>\n<ul>\n<li>Ch\u1ECDn v\xF9ng <code>*.openai.azure.com</code> ho\u1EB7c <code>*.services.ai.azure.com</code>, sau \u0111\xF3 thay <code>{resource}</code> trong Base URL b\u1EB1ng t\xEAn resource th\u1EF1c t\u1EBF c\u1EE7a b\u1EA1n.</li>\n<li>API v1 <strong>kh\xF4ng s\u1EED d\u1EE5ng</strong> tham s\u1ED1 <code>api-version</code> (h\u1EC7 th\u1ED1ng t\u1EF1 b\u1ECF n\u1EBFu d\xE1n nh\u1EA7m). T\xEAn model ch\xEDnh l\xE0 t\xEAn deployment b\u1EA1n \u0111\xE3 t\u1EA1o tr\xEAn Azure.</li>\n</ul>\n<h2 id="amd-gateway-local-access">AMD+ Gateway (Local Access)</h2>\n<ul>\n<li>B\u1EADt <strong>D\u1ECBch v\u1EE5 API c\u1EE5c b\u1ED9</strong> trong \u1EE9ng d\u1EE5ng AMD+ v\xE0 sao ch\xE9p c\u1ED5ng (vd <code>http://127.0.0.1:8317/v1</code>) c\xF9ng API key v\xE0o preset <strong>AMD+ Gateway</strong> \u0111\u1EC3 chia s\u1EBB l\u1EA1i to\xE0n b\u1ED9 t\xE0i kho\u1EA3n \u0111\xE3 c\u1EA5u h\xECnh trong AMD+.</li>\n</ul>',
        toc: [
          {
            id: "azure-openai-ai-foundry-api-v1",
            title: "Azure OpenAI / AI Foundry (API v1)",
            level: 2
          },
          {
            id: "amd-gateway-local-access",
            title: "AMD+ Gateway (Local Access)",
            level: 2
          }
        ]
      },
      {
        id: "responses-api-mode",
        group: "H\u01B0\u1EDBng d\u1EABn",
        title: "Ch\u1EBF \u0111\u1ED9 Responses API (OpenAI & xAI)",
        html: '<h2 id="khi-nao-nen-bat-responses-api">Khi n\xE0o n\xEAn b\u1EADt Responses API</h2>\n<ul>\n<li><strong>xAI</strong> \u0111\xE3 \u0111\xE1nh d\u1EA5u Chat Completions l\xE0 deprecated v\xE0 kh\xF4ng mang \u0111\u01B0\u1EE3c reasoning m\xE3 h\xF3a gi\u1EEFa c\xE1c l\u01B0\u1EE3t tool; b\u1EADt c\xF4ng t\u1EAFc <strong>Responses API</strong> tr\xEAn th\u1EBB xAI \u0111\u1EC3 g\u1EEDi qua <code>POST /responses</code> v\xE0 l\u01B0u <code>encrypted_content</code> trong <code>ReasoningLedger</code>.</li>\n<li><strong>OpenAI</strong> c\u0169ng h\u1ED7 tr\u1EE3 chuy\u1EC3n \u0111\u1ED5i linh ho\u1EA1t gi\u1EEFa <strong>Chat Completions</strong> (m\u1EB7c \u0111\u1ECBnh, t\u01B0\u01A1ng th\xEDch ng\u01B0\u1EE3c 100%) v\xE0 <strong>Responses API</strong> ngay tr\xEAn th\u1EBB c\u1EA5u h\xECnh.</li>\n<li>N\u1EBFu endpoint tr\u1EA3 v\u1EC1 404/405, proxy t\u1EF1 \u0111\u1ED9ng h\u1EA1 c\u1EA5p an to\xE0n v\u1EC1 <code>/chat/completions</code>.</li>\n</ul>',
        toc: [
          {
            id: "khi-nao-nen-bat-responses-api",
            title: "Khi n\xE0o n\xEAn b\u1EADt Responses API",
            level: 2
          }
        ]
      },
      {
        id: "custom-providers-icons",
        group: "H\u01B0\u1EDBng d\u1EABn",
        title: "Nh\xE0 cung c\u1EA5p t\xF9y ch\u1EC9nh & Icon",
        html: '<h2 id="them-nha-cung-cap-openai-compatible-tuy-chinh">Th\xEAm nh\xE0 cung c\u1EA5p OpenAI-Compatible t\xF9y ch\u1EC9nh</h2>\n<ul>\n<li>V\xE0o <strong>Nh\xE0 cung c\u1EA5p AI \u2192 Kh\xF3a API \u2192 Th\xEAm nh\xE0 cung c\u1EA5p t\xF9y ch\u1EC9nh</strong>, nh\u1EADp t\xEAn, Base URL v\xE0 kh\xF3a API.</li>\n<li>H\u1EC7 th\u1ED1ng t\u1EF1 \u0111\u1ED9ng lo\u1EA1i b\u1ECF <code>/chat/completions</code> ho\u1EB7c <code>/models</code> th\u1EEBa \u1EDF cu\u1ED1i URL v\xE0 c\u1EA3nh b\xE1o n\u1EBFu URL tr\u1ECF t\u1EDBi Gemini/Claude g\u1ED1c.</li>\n</ul>\n<h2 id="tu-tai-icon-chinh-thuc-bat-mac-inh">T\u1EF1 t\u1EA3i icon ch\xEDnh th\u1EE9c (b\u1EADt m\u1EB7c \u0111\u1ECBnh)</h2>\n<ul>\n<li>Ch\u1EC9 ch\u1EA1y khi th\xEAm ho\u1EB7c s\u1EEDa Base URL c\u1EE7a nh\xE0 cung c\u1EA5p t\xF9y ch\u1EC9nh.</li>\n<li>T\u1EF1 t\xECm icon theo th\u1EE9 t\u1EF1: host c\u1EE7a Base URL \u2192 domain g\u1ED1c \u2192 <code>www.</code> + domain g\u1ED1c, t\xE1ch n\u1EC1n b\u1EB1ng thu\u1EADt to\xE1n CIE Lab v\xE0 cache 30 ng\xE0y.</li>\n<li>B\u1EA1n c\xF3 th\u1EC3 nh\u1EA5n <strong>\u0110\u1ED5i icon\u2026</strong> (ch\u1ECDn PNG/SVG/ICO c\u1EE5c b\u1ED9) ho\u1EB7c <strong>D\xF9ng ch\u1EEF c\xE1i</strong> b\u1EA5t k\u1EF3 l\xFAc n\xE0o.</li>\n</ul>',
        toc: [
          {
            id: "them-nha-cung-cap-openai-compatible-tuy-chinh",
            title: "Th\xEAm nh\xE0 cung c\u1EA5p OpenAI-Compatible t\xF9y ch\u1EC9nh",
            level: 2
          },
          {
            id: "tu-tai-icon-chinh-thuc-bat-mac-inh",
            title: "T\u1EF1 t\u1EA3i icon ch\xEDnh th\u1EE9c (b\u1EADt m\u1EB7c \u0111\u1ECBnh)",
            level: 2
          }
        ]
      },
      {
        id: "security-privacy",
        group: "B\u1EA3o m\u1EADt & d\u1EEF li\u1EC7u",
        title: "DPAPI, Ch\u1EE9ng ch\u1EC9 & Ledger",
        html: '<h2 id="ma-hoa-khoa-api-dpapi">M\xE3 h\xF3a kh\xF3a API (DPAPI)</h2>\n<ul>\n<li>Kh\xF3a API \u0111\u01B0\u1EE3c l\u01B0u t\u1EA1i <code>%APPDATA%\\BetterGravity\\gemini\\key-vault.json</code> d\u01B0\u1EDBi d\u1EA1ng <code>enc:v1:&lt;base64&gt;</code> m\xE3 h\xF3a b\u1EDFi <code>electron.safeStorage</code> (Windows DPAPI g\u1EAFn v\u1EDBi t\xE0i kho\u1EA3n Windows hi\u1EC7n t\u1EA1i).</li>\n<li>Kh\xF3a c\u0169 d\u1EA1ng ch\u1EEF th\u01B0\u1EDDng trong <code>storage.json</code> \u0111\u01B0\u1EE3c t\u1EF1 \u0111\u1ED9ng chuy\u1EC3n v\xE0o KeyVault v\xE0 ch\u1EC9 x\xF3a b\u1EA3n c\u0169 sau khi ghi vault th\xE0nh c\xF4ng.</li>\n</ul>\n<h2 id="chung-chi-loopback-nhat-ky">Ch\u1EE9ng ch\u1EC9 loopback &amp; Nh\u1EADt k\xFD</h2>\n<ul>\n<li>Proxy ch\u1EC9 nghe tr\xEAn <code>127.0.0.1</code>, kh\xF4ng m\u1EDF ra m\u1EA1ng ngo\xE0i.</li>\n<li><code>byok-session-ledger.jsonl</code> ch\u1EC9 l\u01B0u reasoning v\xE0 ID tool call (TTL 7 ng\xE0y, t\u1ED1i \u0111a 50 MB), c\xF3 th\u1EC3 x\xF3a ngay trong tab <strong>T\u1ED5ng quan</strong>.</li>\n<li>T\u1EF1 t\u1EA3i icon ch\u1EC9 d\xF9ng HTTPS, kh\xF4ng cookie, gi\u1EDBi h\u1EA1n 512 KB / 5 gi\xE2y v\xE0 <strong>kh\xF4ng bao gi\u1EDD g\u1EEDi k\xE8m API key</strong>.</li>\n</ul>',
        toc: [
          {
            id: "ma-hoa-khoa-api-dpapi",
            title: "M\xE3 h\xF3a kh\xF3a API (DPAPI)",
            level: 2
          },
          {
            id: "chung-chi-loopback-nhat-ky",
            title: "Ch\u1EE9ng ch\u1EC9 loopback & Nh\u1EADt k\xFD",
            level: 2
          }
        ]
      },
      {
        id: "troubleshooting",
        group: "Kh\u1EAFc ph\u1EE5c s\u1EF1 c\u1ED1",
        title: "Kh\u1EAFc ph\u1EE5c s\u1EF1 c\u1ED1 th\u01B0\u1EDDng g\u1EB7p",
        html: '<h2 id="oi-sang-gemini-goc-bi-loi-400-thought-signature">\u0110\u1ED5i sang Gemini g\u1ED1c b\u1ECB l\u1ED7i 400 thought_signature</h2>\n<ul>\n<li>B\u1EA3o \u0111\u1EA3m c\u1EDD <strong>C\u1EA7u n\u1ED1i thoughtSignature</strong> \u0111ang b\u1EADt trong tab <strong>T\u1ED5ng quan</strong>.</li>\n<li>N\u1EBFu m\xE1y ch\u1EE7 Cloud Code t\u1EEB ch\u1ED1i validator, b\u1EADt <strong>Ph\u01B0\u01A1ng \xE1n B (v\u0103n b\u1EA3n h\xF3a l\u01B0\u1EE3t tool ngo\xE0i)</strong> ho\u1EB7c \u0111\u1EC3 h\u1EC7 th\u1ED1ng t\u1EF1 k\xEDch ho\u1EA1t d\u1EF1 ph\xF2ng.</li>\n</ul>\n<h2 id="oi-sang-claude-goc-giua-vong-tool">\u0110\u1ED5i sang Claude g\u1ED1c gi\u1EEFa v\xF2ng tool</h2>\n<ul>\n<li>Claude g\u1ED1c c\xF3 th\u1EC3 y\xEAu c\u1EA7u kh\u1ED1i thinking \u0111\u1ED3ng nh\u1EA5t trong v\xF2ng tool. Khuy\u1EBFn ngh\u1ECB \u0111\u1ED5i sang Claude g\u1ED1c sau khi l\u01B0\u1EE3t g\u1ECDi tool hi\u1EC7n t\u1EA1i k\u1EBFt th\xFAc.</li>\n</ul>\n<h2 id="khoi-phuc-giao-dien-plugin-cu">Kh\xF4i ph\u1EE5c giao di\u1EC7n plugin c\u0169</h2>\n<ul>\n<li>T\u1EAFt ti\u1EC7n \xEDch <strong>Nh\xE0 cung c\u1EA5p AI</strong> trong danh s\xE1ch Plugin \u2014 ti\u1EC7n \xEDch <code>gemini-api-key</code> c\u0169 s\u1EBD t\u1EF1 ho\u1EA1t \u0111\u1ED9ng l\u1EA1i b\xECnh th\u01B0\u1EDDng m\xE0 kh\xF4ng m\u1EA5t d\u1EEF li\u1EC7u.</li>\n</ul>',
        toc: [
          {
            id: "oi-sang-gemini-goc-bi-loi-400-thought-signature",
            title: "\u0110\u1ED5i sang Gemini g\u1ED1c b\u1ECB l\u1ED7i 400 thought_signature",
            level: 2
          },
          {
            id: "oi-sang-claude-goc-giua-vong-tool",
            title: "\u0110\u1ED5i sang Claude g\u1ED1c gi\u1EEFa v\xF2ng tool",
            level: 2
          },
          {
            id: "khoi-phuc-giao-dien-plugin-cu",
            title: "Kh\xF4i ph\u1EE5c giao di\u1EC7n plugin c\u0169",
            level: 2
          }
        ]
      }
    ]
  };

  // packages/amd-antigravity-runtime/src/main/gemini/providers.registry.json
  var providers_registry_default = {
    schemaVersion: 1,
    verifiedAt: "2026-12-12",
    presets: [
      {
        id: "groq",
        label: "Groq",
        wave: 1,
        baseUrl: "https://api.groq.com/openai/v1",
        regions: null,
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: "/models/{model}",
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://console.groq.com/keys"
        },
        rateLimit: { style: "groq_day" },
        metadataMap: "groq",
        isIntermediary: false,
        quirks: {
          maxTokensField: "max_completion_tokens",
          streamOptions: true,
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            formatParam: "reasoning_format",
            omitFormatFor: ["gpt-oss"],
            supportedEfforts: ["low", "medium", "high"],
            qwen3Efforts: ["none", "default", "low", "medium", "high"]
          },
          reasoningOutput: ["reasoning", "reasoning_content", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any",
          disallowFields: ["logprobs", "logit_bias", "top_logprobs", "message_name"],
          defaultInputBudget: 5200
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "H\u1EA1n m\u1EE9c x-ratelimit-*: requests = m\u1ED7i ng\xE0y (RPD), tokens = m\u1ED7i ph\xFAt (TPM). Kh\xF4ng g\u1EEDi reasoning_format cho GPT-OSS; qwen3 \xE1nh x\u1EA1 th\u1EB3ng low/medium/high.",
        docs: [
          "https://console.groq.com/docs/openai",
          "https://console.groq.com/docs/reasoning",
          "https://console.groq.com/docs/rate-limits",
          "https://console.groq.com/docs/api-reference"
        ]
      },
      {
        id: "openai",
        label: "OpenAI",
        wave: 1,
        baseUrl: "https://api.openai.com/v1",
        regions: null,
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          responses: "/responses",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://platform.openai.com/api-keys"
        },
        rateLimit: { style: "openai_headers" },
        metadataMap: "basic",
        isIntermediary: false,
        quirks: {
          maxTokensField: "max_completion_tokens",
          streamOptions: true,
          supportsResponsesApi: true,
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["none", "minimal", "low", "medium", "high", "xhigh", "max"]
          },
          reasoningOutput: ["reasoning_content", "reasoning"],
          replayReasoning: "none",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "D\xF9ng max_completion_tokens. reasoning_effort t\xF9y t\u1EEBng model (g\u1EB7p 400 s\u1EBD t\u1EF1 h\u1ECDc l\u1EA1i). Header x-ratelimit-* hi\u1EC3n th\u1ECB \u0111\xFAng chu\u1ED7i reset tr\u1EA3 v\u1EC1.",
        docs: [
          "https://developers.openai.com/api/docs/guides/rate-limits",
          "https://developers.openai.com/api/docs/guides/reasoning",
          "https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create"
        ]
      },
      {
        id: "xai",
        label: "xAI",
        wave: 1,
        baseUrl: "https://api.x.ai/v1",
        regions: null,
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/language-models",
          modelsFallback: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          responses: "/responses",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://console.x.ai"
        },
        rateLimit: { style: "none" },
        metadataMap: "xai",
        isIntermediary: false,
        quirks: {
          maxTokensField: "max_completion_tokens",
          streamOptions: null,
          supportsResponsesApi: true,
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["low", "medium", "high", "xhigh"]
          },
          reasoningOutput: ["reasoning_content", "reasoning"],
          replayReasoning: "none",
          toolCallId: "any",
          chatCompletionsDeprecated: true
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "xAI ghi Chat Completions l\xE0 deprecated v\xE0 khuy\xEAn d\xF9ng Responses API (/responses) \u0111\u1EC3 mang \u0111\u01B0\u1EE3c reasoning m\xE3 h\xF3a gi\u1EEFa c\xE1c l\u01B0\u1EE3t. C\xF3 c\xF4ng t\u1EAFc chuy\u1EC3n sang Responses API ngay tr\xEAn th\u1EBB xAI.",
        docs: [
          "https://docs.x.ai/developers/rest-api-reference/inference/chat-completions",
          "https://docs.x.ai/developers/model-capabilities/text/best-practices",
          "https://docs.x.ai/developers/rest-api-reference/inference/models",
          "https://docs.x.ai/developers/model-capabilities/text/reasoning"
        ]
      },
      {
        id: "mistral",
        label: "Mistral AI",
        wave: 1,
        baseUrl: "https://api.mistral.ai/v1",
        regions: null,
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://console.mistral.ai/api-keys"
        },
        rateLimit: { style: "none" },
        metadataMap: "mistral",
        isIntermediary: false,
        quirks: {
          maxTokensField: "max_tokens",
          streamOptions: null,
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["none", "low", "medium", "high"]
          },
          reasoningOutput: ["content_chunks_thinking", "reasoning_content", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any",
          stripThinkingInHistory: true
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "Khi suy lu\u1EADn b\u1EADt, Mistral tr\u1EA3 message.content / delta.content d\u1EA1ng m\u1EA3ng chunk (thinking + text). L\u1ECBch s\u1EED g\u1EEDi l\xEAn ch\u1EC9 gi\u1EEF ph\u1EA7n text.",
        docs: [
          "https://docs.mistral.ai/getting-started/quickstarts/developer/first-api-request",
          "https://docs.mistral.ai/capabilities/reasoning",
          "https://docs.mistral.ai/api/endpoint/models"
        ]
      },
      {
        id: "deepseek",
        label: "DeepSeek",
        wave: 1,
        baseUrl: "https://api.deepseek.com",
        regions: null,
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://platform.deepseek.com/api_keys"
        },
        rateLimit: { style: "none" },
        metadataMap: "deepseek",
        isIntermediary: false,
        quirks: {
          maxTokensField: "max_tokens",
          streamOptions: true,
          reasoning: {
            param: "deepseek_thinking",
            perModel: true,
            supportedEfforts: ["low", "high", "max"],
            effortMap: { low: "low", medium: "high", high: "max" }
          },
          reasoningOutput: ["reasoning_content", "think_tags"],
          replayReasoning: "reasoning_content",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "T\xE0i li\u1EC7u kh\xF4ng d\xF9ng /v1 \u1EDF Base URL. Khi c\xF3 tools, reasoning_content c\u1EE7a l\u01B0\u1EE3t DeepSeek tr\u01B0\u1EDBc ph\u1EA3i \u0111\u01B0\u1EE3c g\u1EEDi l\u1EA1i t\u1EEB ReasoningLedger; kh\xF4ng gi\u1EDBi h\u1EA1n RPM/TPM m\xE0 theo concurrency.",
        docs: [
          "https://api-docs.deepseek.com/",
          "https://api-docs.deepseek.com/guides/thinking_mode",
          "https://api-docs.deepseek.com/api/list-models",
          "https://api-docs.deepseek.com/quick_start/rate_limit"
        ]
      },
      {
        id: "openrouter",
        label: "OpenRouter",
        wave: 1,
        baseUrl: "https://openrouter.ai/api/v1",
        regions: null,
        auth: { style: "bearer" },
        extraHeaders: {
          "HTTP-Referer": "https://antigravity.google",
          "X-OpenRouter-Title": "Antigravity"
        },
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: "/key"
        },
        keyHint: {
          prefix: "sk-or-v1-",
          keysUrl: "https://openrouter.ai/keys"
        },
        rateLimit: { style: "openrouter_key" },
        metadataMap: "openrouter",
        isIntermediary: true,
        quirks: {
          maxTokensField: "max_tokens",
          streamOptions: true,
          reasoning: {
            param: "openrouter_reasoning",
            perModel: true,
            supportedEfforts: ["none", "minimal", "low", "medium", "high", "xhigh", "max"]
          },
          reasoningOutput: ["reasoning_details", "reasoning", "reasoning_content"],
          replayReasoning: "reasoning_details",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "H\u1EA1n m\u1EE9c/credit \u0111\u1ECDc t\u1EEB GET /api/v1/key. T\u1EF1 \u1EA9n tr\xF9ng Gemini/Claude m\u1EB7c \u0111\u1ECBnh (c\xF3 c\xF4ng t\u1EAFc b\u1EADt l\u1EA1i). Gi\u1EEF nguy\xEAn reasoning_details ch\u1EC9 cho \u0111\xFAng model g\u1ED1c sinh ra.",
        docs: [
          "https://openrouter.ai/docs/api/reference/overview",
          "https://openrouter.ai/docs/use-cases/reasoning-tokens",
          "https://openrouter.ai/docs/limits",
          "https://openrouter.ai/docs/guides/overview/models"
        ]
      },
      {
        id: "cerebras",
        label: "Cerebras",
        wave: 1,
        baseUrl: "https://api.cerebras.ai/v1",
        regions: null,
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://cloud.cerebras.ai"
        },
        rateLimit: { style: "none" },
        metadataMap: "basic",
        isIntermediary: false,
        quirks: {
          maxTokensField: "max_completion_tokens",
          streamOptions: null,
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["low", "medium", "high"]
          },
          reasoningOutput: ["reasoning", "reasoning_content", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any",
          inlineImagesOnly: true,
          omitImageDetail: true
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "Kh\xF4ng h\u1ED7 tr\u1EE3 URL \u1EA3nh ngo\xE0i v\xE0 image_url.detail (t\u1EF1 chuy\u1EC3n \u1EA3nh sang data URI). T\xEAn header h\u1EA1n m\u1EE9c t\u1EF1 ph\xE1t hi\u1EC7n l\xFAc ch\u1EA1y n\u1EBFu c\xF3.",
        docs: [
          "https://inference-docs.cerebras.ai/resources/openai",
          "https://inference-docs.cerebras.ai/support/rate-limits"
        ]
      },
      {
        id: "together",
        label: "Together AI",
        wave: 2,
        baseUrl: "https://api.together.ai/v1",
        regions: [
          { id: "global", label: "To\xE0n c\u1EA7u (api.together.ai)", baseUrl: "https://api.together.ai/v1" },
          { id: "us", label: "Ch\u1EC9 x\u1EED l\xFD t\u1EA1i M\u1EF9 (us-api.together.ai)", baseUrl: "https://us-api.together.ai/v1" }
        ],
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://api.together.ai/settings/api-keys"
        },
        rateLimit: { style: "none" },
        metadataMap: "basic",
        isIntermediary: true,
        quirks: {
          maxTokensField: "max_tokens",
          streamOptions: null,
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["low", "medium", "high"]
          },
          reasoningOutput: ["reasoning", "reasoning_content", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "Endpoint ch\xEDnh th\u1EE9c https://api.together.ai/v1 (domain c\u0169 api.together.xyz v\u1EABn ch\u1EA1y). C\xF3 v\xF9ng x\u1EED l\xFD ri\xEAng t\u1EA1i M\u1EF9 (us-api.together.ai). ID model d\u1EA1ng <provider>/<model>.",
        docs: [
          "https://docs.together.ai/docs/openai-api-compatibility"
        ]
      },
      {
        id: "fireworks",
        label: "Fireworks AI",
        wave: 2,
        baseUrl: "https://api.fireworks.ai/inference/v1",
        regions: null,
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://fireworks.ai/account/api-keys"
        },
        rateLimit: { style: "none" },
        metadataMap: "basic",
        isIntermediary: true,
        quirks: {
          maxTokensField: "max_tokens",
          streamOptions: null,
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["low", "medium", "high"]
          },
          reasoningOutput: ["reasoning_content", "reasoning", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "ID model d\u1EA1ng accounts/fireworks/models/... H\u1ED7 tr\u1EE3 t\u01B0\u01A1ng th\xEDch OpenAI Chat Completions t\u1ED1c \u0111\u1ED9 cao.",
        docs: [
          "https://docs.fireworks.ai/tools-sdks/openai-compatibility"
        ]
      },
      {
        id: "deepinfra",
        label: "DeepInfra",
        wave: 2,
        baseUrl: "https://api.deepinfra.com/v1/openai",
        regions: null,
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://deepinfra.com/dash/api_keys"
        },
        rateLimit: { style: "none" },
        metadataMap: "basic",
        isIntermediary: true,
        quirks: {
          maxTokensField: "max_tokens",
          streamOptions: null,
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["low", "medium", "high"]
          },
          reasoningOutput: ["reasoning_content", "reasoning", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "Endpoint t\u01B0\u01A1ng th\xEDch OpenAI t\u1EA1i https://api.deepinfra.com/v1/openai. T\u1EF1 ph\xE1t hi\u1EC7n header h\u1EA1n m\u1EE9c l\xFAc ch\u1EA1y.",
        docs: [
          "https://docs.deepinfra.com/chat/overview"
        ]
      },
      {
        id: "sambanova",
        label: "SambaNova",
        wave: 2,
        baseUrl: "https://api.sambanova.ai/v1",
        regions: null,
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://cloud.sambanova.ai/apis"
        },
        rateLimit: { style: "none" },
        metadataMap: "basic",
        isIntermediary: false,
        quirks: {
          maxTokensField: "max_tokens",
          streamOptions: null,
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["low", "medium", "high"]
          },
          reasoningOutput: ["reasoning_content", "reasoning", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "T\u01B0\u01A1ng th\xEDch OpenAI Chat Completions tr\xEAn h\u1EA1 t\u1EA7ng SambaNova Cloud.",
        docs: [
          "https://docs.sambanova.ai/docs/en/get-started/api-keys-urls"
        ]
      },
      {
        id: "huggingface",
        label: "Hugging Face",
        wave: 2,
        baseUrl: "https://router.huggingface.co/v1",
        regions: null,
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://huggingface.co/settings/tokens"
        },
        rateLimit: { style: "none" },
        metadataMap: "basic",
        isIntermediary: true,
        quirks: {
          maxTokensField: "max_tokens",
          streamOptions: null,
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["low", "medium", "high"]
          },
          reasoningOutput: ["reasoning_content", "reasoning", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "Hugging Face Inference Providers router. H\u1ED7 tr\u1EE3 ch\u1ECDn nh\xE0 ch\u1EA1y model qua h\u1EADu t\u1ED1 model:provider (vd :groq, :cheapest).",
        docs: [
          "https://huggingface.co/docs/inference-providers/index"
        ]
      },
      {
        id: "nvidia",
        label: "NVIDIA NIM",
        wave: 2,
        baseUrl: "https://integrate.api.nvidia.com/v1",
        regions: null,
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://build.nvidia.com"
        },
        rateLimit: { style: "none" },
        metadataMap: "basic",
        isIntermediary: true,
        quirks: {
          maxTokensField: "max_tokens",
          streamOptions: null,
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["low", "medium", "high"]
          },
          reasoningOutput: ["reasoning_content", "reasoning", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "API NVIDIA Build / NIM t\u01B0\u01A1ng th\xEDch OpenAI t\u1EA1i https://integrate.api.nvidia.com/v1.",
        docs: [
          "https://build.nvidia.com"
        ]
      },
      {
        id: "qwen",
        label: "Qwen (DashScope)",
        wave: 2,
        baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
        regions: [
          { id: "sg", label: "Singapore (Qu\u1ED1c t\u1EBF)", baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1" },
          { id: "us", label: "Virginia (M\u1EF9)", baseUrl: "https://dashscope-us.aliyuncs.com/compatible-mode/v1" },
          { id: "cn-bj", label: "B\u1EAFc Kinh (Trung Qu\u1ED1c)", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1" },
          { id: "cn-hk", label: "H\u1ED3ng K\xF4ng", baseUrl: "https://cn-hongkong.dashscope.aliyuncs.com/compatible-mode/v1" }
        ],
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://modelstudio.console.alibabacloud.com/?tab=playground#/api-key"
        },
        rateLimit: { style: "none" },
        metadataMap: "basic",
        isIntermediary: false,
        quirks: {
          maxTokensField: "max_tokens",
          streamOptions: true,
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["low", "medium", "high"]
          },
          reasoningOutput: ["reasoning_content", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "M\u1ED7i v\xF9ng Alibaba Model Studio (Singapore, Virginia, B\u1EAFc Kinh, H\u1ED3ng K\xF4ng) d\xF9ng kh\xF3a API ri\xEAng. C\u0169ng c\xF3 th\u1EC3 nh\u1EADp Base URL workspace ri\xEAng ({WorkspaceId}....maas.aliyuncs.com).",
        docs: [
          "https://www.alibabacloud.com/help/en/model-studio/base-url"
        ]
      },
      {
        id: "moonshot",
        label: "Moonshot (Kimi)",
        wave: 2,
        baseUrl: "https://api.moonshot.ai/v1",
        regions: [
          { id: "intl", label: "Qu\u1ED1c t\u1EBF (api.moonshot.ai)", baseUrl: "https://api.moonshot.ai/v1" },
          { id: "cn", label: "Trung Qu\u1ED1c (api.moonshot.cn)", baseUrl: "https://api.moonshot.cn/v1" }
        ],
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://platform.moonshot.ai/console/api-keys"
        },
        rateLimit: { style: "none" },
        metadataMap: "basic",
        isIntermediary: false,
        quirks: {
          maxTokensField: "max_tokens",
          streamOptions: null,
          reasoning: {
            param: "moonshot_thinking",
            perModel: true,
            supportedEfforts: ["none", "low", "medium", "high"]
          },
          reasoningOutput: ["reasoning_content", "think_tags"],
          replayReasoning: "reasoning_content",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "H\u1ED7 tr\u1EE3 v\xF9ng Qu\u1ED1c t\u1EBF (api.moonshot.ai) v\xE0 Trung Qu\u1ED1c (api.moonshot.cn). B\u1EADt/t\u1EAFt ch\u1EBF \u0111\u1ED9 thinking cho Kimi qua tham s\u1ED1 thinking.",
        docs: [
          "https://platform.kimi.ai/docs/api/overview"
        ]
      },
      {
        id: "zai",
        label: "Z.ai (Zhipu GLM)",
        wave: 2,
        baseUrl: "https://api.z.ai/api/paas/v4",
        regions: [
          { id: "intl", label: "Qu\u1ED1c t\u1EBF (api.z.ai)", baseUrl: "https://api.z.ai/api/paas/v4" },
          { id: "cn", label: "Trung Qu\u1ED1c (open.bigmodel.cn)", baseUrl: "https://open.bigmodel.cn/api/paas/v4" },
          { id: "coding", label: "G\xF3i Coding (api.z.ai/api/coding)", baseUrl: "https://api.z.ai/api/coding/paas/v4" }
        ],
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://z.ai/manage-apikey/apikey-list"
        },
        rateLimit: { style: "none" },
        metadataMap: "basic",
        isIntermediary: false,
        quirks: {
          maxTokensField: "max_tokens",
          streamOptions: null,
          reasoning: {
            param: "moonshot_thinking",
            perModel: true,
            supportedEfforts: ["none", "low", "medium", "high"]
          },
          reasoningOutput: ["reasoning_content", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "H\u1ED7 tr\u1EE3 3 v\xF9ng: Qu\u1ED1c t\u1EBF, Trung Qu\u1ED1c (BigModel) v\xE0 g\xF3i Coding. L\u01B0u \xFD: kh\xF3a g\xF3i Coding b\u1EAFt bu\u1ED9c ch\u1ECDn v\xF9ng Coding.",
        docs: [
          "https://docs.z.ai/api-reference/introduction"
        ]
      },
      {
        id: "minimax",
        label: "MiniMax",
        wave: 2,
        baseUrl: "https://api.minimax.io/v1",
        regions: [
          { id: "intl", label: "Qu\u1ED1c t\u1EBF (api.minimax.io)", baseUrl: "https://api.minimax.io/v1" },
          { id: "cn", label: "Trung Qu\u1ED1c (api.minimaxi.com)", baseUrl: "https://api.minimaxi.com/v1" }
        ],
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://platform.minimax.io/user-center/basic-information/interface-key"
        },
        rateLimit: { style: "none" },
        metadataMap: "basic",
        isIntermediary: false,
        quirks: {
          maxTokensField: "max_tokens",
          streamOptions: null,
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["low", "medium", "high"]
          },
          reasoningOutput: ["reasoning_content", "reasoning", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "H\u1ED7 tr\u1EE3 v\xF9ng Qu\u1ED1c t\u1EBF (api.minimax.io) v\xE0 Trung Qu\u1ED1c (api.minimaxi.com), c\xF3 tham s\u1ED1 reasoning_effort.",
        docs: [
          "https://platform.minimax.io/docs/guides/text-generation"
        ]
      },
      {
        id: "cohere",
        label: "Cohere",
        wave: 2,
        baseUrl: "https://api.cohere.ai/compatibility/v1",
        regions: null,
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://dashboard.cohere.com/api-keys"
        },
        rateLimit: { style: "none" },
        metadataMap: "basic",
        isIntermediary: false,
        quirks: {
          maxTokensField: "max_tokens",
          streamOptions: false,
          reasoning: {
            param: "none",
            perModel: false
          },
          reasoningOutput: ["reasoning_content", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "Endpoint t\u01B0\u01A1ng th\xEDch OpenAI c\u1EE7a Cohere kh\xF4ng nh\u1EADn stream_options (m\u1EB7c \u0111\u1ECBnh t\u1EAFt streamOptions, v\u1EABn x\xE1c minh qua Ki\u1EC3m tra s\xE2u).",
        docs: [
          "https://docs.cohere.com/docs/compatibility-api"
        ]
      },
      {
        id: "perplexity",
        label: "Perplexity",
        wave: 2,
        baseUrl: "https://api.perplexity.ai/v2",
        regions: null,
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://www.perplexity.ai/settings/api"
        },
        rateLimit: { style: "none" },
        metadataMap: "basic",
        isIntermediary: false,
        quirks: {
          maxTokensField: "max_tokens",
          streamOptions: null,
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["low", "medium", "high"]
          },
          reasoningOutput: ["reasoning_content", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any"
        },
        agentReady: false,
        verifiedAt: "2026-12-12",
        notes: "L\u01B0u \xFD: Sonar Chat Completions \u0111\xE3 ng\u1EEBng t\u1EEB 27/09/2026. T\xE0i li\u1EC7u m\u1EDBi d\xF9ng https://api.perplexity.ai/v2; ch\u1EC9 ph\u1EE5c v\u1EE5 tr\xF2 chuy\u1EC7n (Ch\u1EC9 chat, kh\xF4ng d\xF9ng cho Agent).",
        docs: [
          "https://docs.perplexity.ai/docs/sonar/openai-compatibility"
        ]
      },
      {
        id: "github",
        label: "GitHub Models",
        wave: 2,
        baseUrl: "https://models.github.ai/inference",
        regions: null,
        auth: { style: "bearer" },
        extraHeaders: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28"
        },
        endpoints: {
          models: "/models",
          modelsOriginPath: "/catalog/models",
          modelsFallback: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://github.com/settings/tokens"
        },
        rateLimit: { style: "none" },
        metadataMap: "github",
        isIntermediary: true,
        quirks: {
          maxTokensField: "max_completion_tokens",
          streamOptions: null,
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["low", "medium", "high"]
          },
          reasoningOutput: ["reasoning_content", "reasoning", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "GitHub PAT c\u1EA7n quy\u1EC1n models: read. Danh s\xE1ch m\xF4 h\xECnh \u0111\u1ECDc t\u1EEB GET https://models.github.ai/catalog/models, g\u1ECDi suy lu\u1EADn t\u1EA1i /inference/chat/completions.",
        docs: [
          "https://docs.github.com/en/rest/models/inference"
        ]
      },
      {
        id: "azure_openai",
        label: "Azure OpenAI (v1)",
        wave: 3,
        baseUrl: "https://{resource}.openai.azure.com/openai/v1",
        regions: [
          { id: "azure-openai", label: "Azure OpenAI (*.openai.azure.com)", baseUrl: "https://{resource}.openai.azure.com/openai/v1" },
          { id: "azure-foundry", label: "Azure AI Foundry (*.services.ai.azure.com)", baseUrl: "https://{resource}.services.ai.azure.com/openai/v1" }
        ],
        auth: { style: "header", name: "api-key" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          responses: "/responses",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://ai.azure.com"
        },
        rateLimit: { style: "openai_headers" },
        metadataMap: "basic",
        isIntermediary: false,
        quirks: {
          maxTokensField: "max_completion_tokens",
          streamOptions: true,
          supportsResponsesApi: true,
          stripQueryParams: ["api-version"],
          requiresDeploymentModel: true,
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["low", "medium", "high"]
          },
          reasoningOutput: ["reasoning_content", "reasoning"],
          replayReasoning: "none",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "Azure OpenAI API v1 KH\xD4NG d\xF9ng tham s\u1ED1 api-version (t\u1EF1 lo\u1EA1i b\u1ECF n\u1EBFu c\xF3). Thay {resource} b\u1EB1ng t\xEAn resource Azure c\u1EE7a b\u1EA1n; t\xEAn model = t\xEAn deployment.",
        docs: [
          "https://learn.microsoft.com/azure/foundry/openai/api-version-lifecycle"
        ]
      },
      {
        id: "ollama",
        label: "Ollama (C\u1EE5c b\u1ED9)",
        wave: 3,
        baseUrl: "http://localhost:11434/v1",
        regions: null,
        auth: { style: "none" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          modelDetailOriginPath: "/api/show",
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://ollama.com/download"
        },
        rateLimit: { style: "none" },
        metadataMap: "ollama",
        isIntermediary: false,
        quirks: {
          maxTokensField: "max_tokens",
          streamOptions: true,
          defaultDummyApiKey: "ollama",
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["low", "medium", "high"]
          },
          reasoningOutput: ["reasoning", "reasoning_content", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "Ch\u1EA1y m\xF4 h\xECnh c\u1EE5c b\u1ED9 qua Ollama (kh\xF4ng c\u1EA7n kh\xF3a API, t\u1EF1 g\u1EEDi Bearer ollama). T\u1EF1 \u0111\u1ECDc kh\u1EA3 n\u0103ng tools / vision / thinking v\xE0 context_length t\u1EEB POST /api/show.",
        docs: [
          "https://docs.ollama.com/api/openai-compatibility"
        ]
      },
      {
        id: "lmstudio",
        label: "LM Studio (C\u1EE5c b\u1ED9)",
        wave: 3,
        baseUrl: "http://localhost:1234/v1",
        regions: null,
        auth: { style: "none" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelsOriginPath: "/api/v1/models",
          modelsFallback: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: "https://lmstudio.ai"
        },
        rateLimit: { style: "none" },
        metadataMap: "lmstudio",
        isIntermediary: false,
        quirks: {
          maxTokensField: "max_tokens",
          streamOptions: true,
          defaultDummyApiKey: "lm-studio",
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["low", "medium", "high"]
          },
          reasoningOutput: ["reasoning_content", "reasoning", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "Ch\u1EA1y m\xF4 h\xECnh c\u1EE5c b\u1ED9 qua LM Studio Server (>= 0.4.0, kh\xF4ng c\u1EA7n kh\xF3a API). T\u1EF1 \u0111\u1ECDc metadata chi ti\u1EBFt t\u1EEB GET /api/v1/models (fallback /v1/models).",
        docs: [
          "https://lmstudio.ai/docs/developer/openai-api",
          "https://lmstudio.ai/docs/app/api/endpoints/rest"
        ]
      },
      {
        id: "amdplus_gateway",
        label: "AMD+ Gateway",
        wave: 3,
        baseUrl: "http://127.0.0.1:8317/v1",
        regions: null,
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: null
        },
        rateLimit: { style: "none" },
        metadataMap: "basic",
        isIntermediary: true,
        quirks: {
          maxTokensField: "max_completion_tokens",
          streamOptions: true,
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["low", "medium", "high"]
          },
          reasoningOutput: ["reasoning_content", "reasoning", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "K\u1EBFt n\u1ED1i tr\u1EF1c ti\u1EBFp t\u1EDBi c\u1ED5ng Local Access (D\u1ECBch v\u1EE5 API c\u1EE5c b\u1ED9) \u0111ang ch\u1EA1y trong \u1EE9ng d\u1EE5ng AMD+ tr\xEAn loopback 127.0.0.1 \u0111\u1EC3 d\xF9ng l\u1EA1i c\xE1c t\xE0i kho\u1EA3n \u0111\xE3 c\u1EA5u h\xECnh.",
        docs: []
      },
      {
        id: "custom",
        label: "OpenAI-Compatible",
        wave: 1,
        baseUrl: "https://api.openai.com/v1",
        regions: null,
        auth: { style: "bearer" },
        extraHeaders: {},
        endpoints: {
          models: "/models",
          modelDetail: null,
          chat: "/chat/completions",
          keyInfo: null
        },
        keyHint: {
          prefix: null,
          keysUrl: null
        },
        rateLimit: { style: "none" },
        metadataMap: "basic",
        isIntermediary: true,
        quirks: {
          maxTokensField: "max_completion_tokens",
          streamOptions: null,
          reasoning: {
            param: "reasoning_effort",
            perModel: true,
            supportedEfforts: ["low", "medium", "high"]
          },
          reasoningOutput: ["reasoning", "reasoning_content", "think_tags"],
          replayReasoning: "none",
          toolCallId: "any"
        },
        agentReady: true,
        verifiedAt: "2026-12-12",
        notes: "Nh\xE0 cung c\u1EA5p OpenAI-Compatible t\xF9y ch\u1EC9nh. H\u1ED7 tr\u1EE3 t\u1EF1 t\u1EA3i icon t\u1EEB domain g\u1ED1c (b\u1EADt m\u1EB7c \u0111\u1ECBnh) v\xE0 \u0111o th\u1EED kh\u1EA3 n\u0103ng model.",
        docs: []
      }
    ]
  };

  // packages/amd-antigravity-plugins/plugins/ai-providers/src/index.js
  var READY = typeof plugin === "object" && plugin !== null && typeof plugin.gemini === "object" && plugin.gemini !== null;
  var PRESET_ICONS = providers_icons_default && providers_icons_default.icons || {};
  var DOC_PAGES = Array.isArray(docs_bundle_default && docs_bundle_default.pages) ? docs_bundle_default.pages : [];
  var REGISTRY_PRESETS = Array.isArray(providers_registry_default && providers_registry_default.presets) ? providers_registry_default.presets.filter((p) => p && p.id && p.id !== "custom") : [];
  var PRESET_BY_ID = new Map(REGISTRY_PRESETS.map((p) => [p.id, p]));
  var activePresetWaveFilter = 0;
  if (typeof globalThis === "object" && globalThis) {
    globalThis.__amdAiProvidersActive = true;
  }
  var OFFLINE_STATUS = {
    phase: "off",
    keyed: false,
    trusted: false,
    restartRequired: false,
    counts: { translated: 0, passedThrough: 0, failed: 0 },
    activeProviders: [],
    externalModels: [],
    providerQuotas: [],
    providers: [],
    dpapiAvailable: false
  };
  var gemini = READY ? plugin.gemini : {
    status: () => OFFLINE_STATUS,
    configure: async () => OFFLINE_STATUS,
    test: async () => ({ ok: false, message: "H\xE3y kh\u1EDFi \u0111\u1ED9ng l\u1EA1i Antigravity \u0111\u1EC3 k\xEDch ho\u1EA1t b\u1ED9 d\u1ECBch API." }),
    selectModel: async () => OFFLINE_STATUS,
    refreshModels: async () => OFFLINE_STATUS,
    providersRequest: async () => ({ ok: false, message: "Bridge ch\u01B0a s\u1EB5n s\xE0ng." }),
    onStatusChanged: () => () => {
    }
  };
  async function reqProviders(action, args = {}) {
    if (typeof gemini.providersRequest === "function") {
      return gemini.providersRequest(action, args);
    }
    return { ok: false, message: "Runtime ch\u01B0a h\u1ED7 tr\u1EE3 providersRequest." };
  }
  var settings = plugin.settings.define({
    catalogMode: {
      type: "select",
      label: "Hi\u1EC3n th\u1ECB trong danh s\xE1ch M\xF4 h\xECnh",
      description: "Hi\u1EC7n song song c\xF9ng m\xF4 h\xECnh Antigravity ho\u1EB7c ch\u1EC9 hi\u1EC7n m\xF4 h\xECnh t\u1EEB nh\xE0 cung c\u1EA5p ngo\xE0i.",
      default: "append",
      options: [
        { value: "append", label: "C\xF9ng m\xF4 h\xECnh Antigravity" },
        { value: "only_external", label: "Ch\u1EC9 m\xF4 h\xECnh API ngo\xE0i \u0111ang b\u1EADt" }
      ]
    },
    stream: {
      type: "boolean",
      label: "Ph\xE1t tr\u1EF1c ti\u1EBFp t\u1EEBng token (Stream)",
      description: "Hi\u1EC3n th\u1ECB c\xE2u tr\u1EA3 l\u1EDDi theo th\u1EDDi gian th\u1EF1c.",
      default: true
    },
    thoughts: {
      type: "boolean",
      label: "Hi\u1EC3n th\u1ECB suy lu\u1EADn (Thinking)",
      description: "Chuy\u1EC3n ti\u1EBFp n\u1ED9i dung suy lu\u1EADn sang khung Thinking.",
      default: true
    },
    audit: {
      type: "boolean",
      label: "L\u01B0u nh\u1EADt k\xFD y\xEAu c\u1EA7u (Audit)",
      description: "Ghi 1 d\xF2ng si\xEAu d\u1EEF li\u1EC7u m\u1ED7i l\u01B0\u1EE3t g\u1ECDi (kh\xF4ng l\u01B0u prompt hay kh\xF3a API).",
      default: false
    }
  });
  function pushGlobalPrefs() {
    return gemini.configure({
      catalogMode: settings.catalogMode === "only_external" ? "only_external" : "append",
      stream: settings.stream !== false,
      thoughts: settings.thoughts !== false,
      audit: settings.audit === true
    });
  }
  var QUICK_PRESETS = REGISTRY_PRESETS.map((p) => ({
    id: p.id,
    label: p.label,
    wave: p.wave || 1,
    baseUrl: p.baseUrl,
    keysUrl: p.keyHint?.keysUrl || null,
    requiresKey: p.auth?.style !== "none",
    agentReady: p.agentReady !== false
  }));
  var EFFORT_LABELS = {
    none: "T\u1EAFt",
    minimal: "T\u1ED1i thi\u1EC3u",
    low: "Low",
    medium: "Medium",
    high: "High",
    xhigh: "XHigh",
    max: "Max"
  };
  var EFFORT_STORAGE_KEY = "amd_ai_providers_effort_v2";
  var effortByModel = (() => {
    try {
      const raw = localStorage.getItem(EFFORT_STORAGE_KEY);
      return raw ? JSON.parse(raw) || {} : {};
    } catch {
      return {};
    }
  })();
  function getModelEffort(providerId, modelId, supportedEfforts) {
    const saved = effortByModel[`${providerId}:${modelId}`];
    if (saved && (!Array.isArray(supportedEfforts) || supportedEfforts.includes(saved))) {
      return saved;
    }
    if (Array.isArray(supportedEfforts) && supportedEfforts.length > 0) {
      if (supportedEfforts.includes("medium")) return "medium";
      return supportedEfforts[0];
    }
    return "medium";
  }
  function saveModelEffort(providerId, modelId, effort) {
    effortByModel[`${providerId}:${modelId}`] = effort;
    try {
      localStorage.setItem(EFFORT_STORAGE_KEY, JSON.stringify(effortByModel));
    } catch {
    }
  }
  function getProviderIconSpec(instanceId, presetId, label) {
    const st = gemini.status();
    const list = Array.isArray(st.providers) ? st.providers : [];
    const inst = list.find((p) => p.instanceId === instanceId);
    if (inst && inst.iconMode === "monogram") {
      return { kind: "monogram", letter: String(label || inst.label || instanceId || "?").trim().charAt(0).toUpperCase() || "?" };
    }
    if (inst && inst.iconDataUri) {
      return { kind: "img", src: inst.iconDataUri, alt: label || inst.label || instanceId };
    }
    const pid = (presetId || inst?.presetId || instanceId || "").toLowerCase();
    if (PRESET_ICONS[pid]?.color64) {
      return { kind: "img", src: PRESET_ICONS[pid].color64, alt: label || pid };
    }
    return { kind: "monogram", letter: String(label || instanceId || "?").trim().charAt(0).toUpperCase() || "?" };
  }
  function createIconNode(spec, sizePx = 15) {
    if (spec.kind === "img" && spec.src) {
      const img = document.createElement("img");
      img.src = spec.src;
      img.alt = spec.alt || "";
      img.className = "amd-prov-icon";
      img.style.width = `${sizePx}px`;
      img.style.height = `${sizePx}px`;
      return img;
    }
    const span = document.createElement("span");
    span.className = "amd-prov-monogram";
    span.style.width = `${sizePx}px`;
    span.style.height = `${sizePx}px`;
    span.style.fontSize = `${Math.max(9, Math.round(sizePx * 0.62))}px`;
    span.textContent = spec.letter || "?";
    return span;
  }
  var CHEVRON_RIGHT_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.46;flex-shrink:0"><path d="m9 18 6-6-6-6"/></svg>';
  var CHECK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.86;flex-shrink:0"><path d="M20 6 9 17l-5-5"/></svg>';
  var EYE_OPEN_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>';
  var EYE_OFF_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>';
  var TRASH_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>';
  var INFO_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.72;flex-shrink:0;display:block"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>';
  var removeStyles = plugin.styles.add(`
  :root {
    --amd-prov-border: var(--border, color-mix(in srgb, currentColor 18%, transparent));
  }
  .amd-prov-icon {
    display: inline-block;
    object-fit: contain;
    flex-shrink: 0;
    vertical-align: middle;
  }
  .amd-prov-monogram {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 4px;
    border: 1px solid var(--amd-prov-border);
    background: var(--secondary, transparent);
    color: var(--foreground, inherit);
    font-weight: 600;
    line-height: 1;
    flex-shrink: 0;
  }
  .amd-prov-picker-group {
    padding: 5px 10px 2px;
    font-size: 11px;
    font-weight: 600;
    color: var(--muted-foreground, inherit);
    opacity: 0.78;
    display: flex;
    align-items: center;
    gap: 6px;
    font-family: inherit;
  }
  .amd-prov-picker-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    width: 100%;
    padding: 5px 8px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--foreground, inherit);
    cursor: pointer;
    font-family: inherit;
    font-size: 12.5px;
    text-align: left;
    box-sizing: border-box;
    transition: background-color 100ms ease;
  }
  .amd-prov-picker-row:hover,
  .amd-prov-picker-row[data-open="true"] {
    background: var(--accent, var(--secondary));
  }
  .amd-prov-picker-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
  }
  .amd-prov-picker-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .amd-prov-picker-effort {
    font-size: 11px;
    color: var(--muted-foreground, inherit);
    opacity: 0.75;
    flex-shrink: 0;
  }
  .amd-prov-picker-tag {
    font-size: 10px;
    padding: 1px 5px;
    border-radius: 4px;
    border: 1px solid var(--amd-prov-border);
    color: var(--muted-foreground, inherit);
    flex-shrink: 0;
  }
  .amd-prov-trigger-effort {
    margin-left: 5px;
    font-size: 0.92em;
    opacity: 0.62;
    font-weight: 400;
    pointer-events: none;
    flex-shrink: 0;
  }
  .amd-prov-effort-popover {
    position: fixed;
    z-index: 2147483640;
    min-width: 158px;
    padding: 5px;
    border-radius: 10px;
    border: 1px solid var(--amd-prov-border);
    background-color: var(--popover, var(--card, #14161b));
    color: var(--popover-foreground, var(--foreground));
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.42);
    font-family: inherit;
    isolation: isolate;
  }
  .amd-prov-effort-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 4px 8px;
    font-size: 11.5px;
    color: var(--muted-foreground, inherit);
  }
  .amd-prov-effort-info-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 2px;
    border: none;
    background: transparent;
    color: inherit;
    cursor: default;
    border-radius: 999px;
    opacity: 0.85;
  }
  .amd-prov-effort-info-btn:hover {
    opacity: 1;
  }
  .amd-prov-effort-tooltip {
    position: fixed;
    z-index: 2147483645;
    max-width: 288px;
    padding: 8px 11px;
    border-radius: 10px;
    background-color: #141720;
    color: var(--popover-foreground, var(--foreground, #e5e7eb));
    border: 1px solid var(--amd-prov-border);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
    font-family: inherit;
    font-size: 12px;
    line-height: 1.45;
    pointer-events: none;
    box-sizing: border-box;
    isolation: isolate;
  }
  [data-amd-ai-usage-hide-upsell="1"] {
    display: none !important;
  }
  .amd-prov-effort-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    padding: 5px 8px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: inherit;
    font-family: inherit;
    font-size: 12px;
    cursor: pointer;
    text-align: left;
  }
  .amd-prov-effort-item:hover {
    background: var(--accent, var(--secondary));
  }
  .amd-prov-input-box,
  .amd-prov-input-box:hover,
  .amd-prov-input-box:focus-within {
    display: flex;
    align-items: center;
    gap: 6px;
    border-width: 1px;
    border-style: solid;
    border-color: var(--amd-prov-border);
    border-radius: 8px;
    padding: 0 10px;
    background: var(--input, transparent);
    height: 34px;
    width: 100%;
    outline: none;
    box-shadow: none;
    box-sizing: border-box;
  }
  .amd-prov-input-box-field,
  .amd-prov-input-box-field:hover,
  .amd-prov-input-box-field:focus,
  .amd-prov-input-box-field:focus-visible,
  .amd-prov-input-box-field:active {
    border: 0;
    outline: none;
    box-shadow: none;
    background: transparent;
    color: var(--foreground, inherit);
    font-family: inherit;
    font-size: 12.5px;
    flex: 1;
    width: 100%;
    min-width: 0;
    height: 100%;
    padding: 0;
  }
  .amd-prov-key-input-box,
  .amd-prov-key-input-box:hover,
  .amd-prov-key-input-box:focus-within {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    border-width: 1px;
    border-style: solid;
    border-color: var(--amd-prov-border);
    border-radius: 8px;
    padding: 3px 6px 3px 9px;
    background: var(--input, transparent);
    min-width: 240px;
    outline: none;
    box-shadow: none;
    box-sizing: border-box;
  }
  .amd-prov-key-input,
  .amd-prov-key-input:hover,
  .amd-prov-key-input:focus,
  .amd-prov-key-input:focus-visible,
  .amd-prov-key-input:active {
    border: 0;
    outline: none;
    box-shadow: none;
    background: transparent;
    color: var(--foreground, inherit);
    font-family: inherit;
    font-size: 12.5px;
    flex: 1;
    min-width: 120px;
    padding: 2px 0;
  }
  .amd-prov-icon-btn {
    border: none;
    background: transparent;
    color: var(--muted-foreground, inherit);
    cursor: pointer;
    padding: 4px;
    border-radius: 5px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-family: inherit;
  }
  .amd-prov-icon-btn:hover {
    color: var(--foreground, inherit);
    background: var(--accent, var(--secondary));
  }
  .amd-prov-status-line {
    font-size: 12px;
    color: var(--muted-foreground, inherit);
    margin-top: 2px;
    line-height: 1.45;
  }
  .amd-prov-notice-pill {
    position: fixed;
    bottom: 18px;
    right: 22px;
    z-index: 2147483635;
    padding: 7px 12px;
    border-radius: 8px;
    border: 1px solid var(--amd-prov-border);
    background: var(--popover, var(--background));
    color: var(--popover-foreground, var(--foreground));
    font-family: inherit;
    font-size: 12px;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.22);
    pointer-events: none;
    opacity: 0.96;
  }
  .amd-prov-console {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 22px 24px 32px;
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
    overflow-x: hidden;
    color: var(--foreground, inherit);
    font-family: inherit;
    container-type: inline-size;
  }
  .amd-prov-page-hdr {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
    padding-right: 28px;
  }
  .amd-prov-page-title {
    margin: 0;
    font-size: 19px;
    font-weight: 600;
    line-height: 1.3;
    letter-spacing: -0.01em;
    color: var(--foreground, inherit);
  }
  .amd-prov-page-sub {
    margin: 4px 0 0;
    font-size: 12.5px;
    color: var(--muted-foreground, inherit);
    line-height: 1.45;
  }
  .amd-prov-summary-pills {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .amd-prov-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11.5px;
    padding: 3px 9px;
    border-radius: 999px;
    border: 1px solid var(--amd-prov-border);
    background: var(--secondary, transparent);
    color: var(--foreground, inherit);
    white-space: nowrap;
  }
  .amd-prov-pill-muted {
    color: var(--muted-foreground, inherit);
    background: transparent;
  }
  .amd-prov-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 4px;
    border-radius: 10px;
    border: 1px solid var(--amd-prov-border);
    background: var(--card, transparent);
  }
  .amd-prov-tab {
    border: 1px solid transparent;
    border-radius: 7px;
    background: transparent;
    color: var(--muted-foreground, inherit);
    padding: 6px 12px;
    font-family: inherit;
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 120ms ease, color 120ms ease;
  }
  .amd-prov-tab:hover {
    color: var(--foreground, inherit);
    background: var(--accent, var(--secondary));
  }
  .amd-prov-tab[data-active="true"] {
    background: var(--secondary);
    color: var(--foreground);
    border-color: var(--amd-prov-border);
    font-weight: 600;
  }
  .amd-prov-card {
    border: 1px solid var(--amd-prov-border);
    border-radius: 12px;
    padding: 14px 16px;
    background: var(--card, transparent);
    display: flex;
    flex-direction: column;
    gap: 12px;
    box-sizing: border-box;
    min-width: 0;
  }
  .amd-prov-card-title {
    font-size: 13.5px;
    font-weight: 600;
    color: var(--foreground, inherit);
    line-height: 1.35;
  }
  .amd-prov-divider {
    height: 1px;
    width: 100%;
    background: var(--amd-prov-border);
  }
  .amd-prov-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    min-width: 0;
  }
  .amd-prov-provider-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    min-width: 0;
  }
  .amd-prov-provider-controls {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding-top: 10px;
    border-top: 1px solid var(--amd-prov-border);
  }
  .amd-prov-provider-key-wrap {
    flex: 1 1 240px;
    min-width: 210px;
  }
  .amd-prov-provider-key-wrap .amd-prov-key-input-box {
    width: 100%;
    min-width: 0;
    height: 34px;
  }
  .amd-prov-custom-grid {
    display: grid;
    grid-template-columns: minmax(150px, 0.9fr) minmax(220px, 1.4fr) auto;
    gap: 8px;
    align-items: center;
  }
  @container (max-width: 620px) {
    .amd-prov-custom-grid {
      grid-template-columns: 1fr;
    }
  }
  .amd-prov-btn {
    border: 1px solid var(--amd-prov-border);
    border-radius: 7px;
    background: var(--secondary, transparent);
    color: var(--foreground, inherit);
    padding: 0 11px;
    height: 32px;
    font-family: inherit;
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    white-space: nowrap;
    box-sizing: border-box;
    transition: background-color 120ms ease;
  }
  .amd-prov-btn:hover {
    background: var(--accent, var(--secondary));
  }
  .amd-prov-btn:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .amd-prov-btn-sm {
    height: 28px;
    padding: 0 9px;
    font-size: 12px;
  }
  .amd-prov-btn-primary {
    background: var(--primary, var(--secondary));
    color: var(--primary-foreground, var(--foreground));
    border-color: var(--amd-prov-border);
  }
  .amd-prov-btn-primary:hover {
    opacity: 0.92;
  }
  /* Fixed solid border in ALL states (resting / hover / focus / active) \u2014 NO color change on focus */
  .amd-prov-console input.amd-prov-input,
  .amd-prov-console input.amd-prov-input:hover,
  .amd-prov-console input.amd-prov-input:focus,
  .amd-prov-console input.amd-prov-input:focus-visible,
  .amd-prov-console input.amd-prov-input:active,
  .amd-prov-input,
  .amd-prov-input:hover,
  .amd-prov-input:focus,
  .amd-prov-input:focus-visible,
  .amd-prov-input:active {
    border-width: 1px;
    border-style: solid;
    border-color: var(--amd-prov-border);
    border-radius: 8px;
    background: var(--input, transparent);
    color: var(--foreground, inherit);
    padding: 0 10px;
    height: 34px;
    font-family: inherit;
    font-size: 12.5px;
    outline: none;
    box-shadow: none;
    box-sizing: border-box;
    -webkit-appearance: none;
    appearance: none;
  }
  .amd-prov-badge {
    display: inline-flex;
    align-items: center;
    padding: 2px 7px;
    border-radius: 6px;
    border: 1px solid var(--amd-prov-border);
    font-size: 11px;
    color: var(--muted-foreground, inherit);
    white-space: nowrap;
  }
  .amd-prov-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .amd-prov-table-wrap {
    width: 100%;
    max-width: 100%;
    overflow-x: auto;
    border: 1px solid var(--amd-prov-border);
    border-radius: 10px;
    box-sizing: border-box;
  }
  .amd-prov-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12.5px;
    font-family: inherit;
  }
  .amd-prov-table th,
  .amd-prov-table td {
    text-align: left;
    padding: 9px 11px;
    border-bottom: 1px solid var(--amd-prov-border);
    vertical-align: middle;
  }
  .amd-prov-table tr:last-child td {
    border-bottom: none;
  }
  .amd-prov-table th {
    color: var(--muted-foreground, inherit);
    font-weight: 500;
    font-size: 12px;
    background: var(--card, transparent);
    white-space: nowrap;
  }
  .amd-prov-docs-shell {
    display: grid;
    grid-template-columns: 168px minmax(0, 1fr) 142px;
    gap: 16px;
    min-height: 420px;
    width: 100%;
    max-width: 100%;
    overflow: hidden;
    box-sizing: border-box;
  }
  .amd-prov-docs-nav {
    border-right: 1px solid var(--amd-prov-border);
    padding-right: 12px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }
  .amd-prov-docs-group-title {
    font-size: 11px;
    font-weight: 600;
    color: var(--muted-foreground, inherit);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    margin-bottom: 4px;
  }
  .amd-prov-docs-link {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    text-align: left;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--foreground, inherit);
    padding: 5px 8px;
    font-family: inherit;
    font-size: 12px;
    line-height: 1.35;
    cursor: pointer;
    box-sizing: border-box;
  }
  .amd-prov-docs-link:hover {
    background: var(--accent, var(--secondary));
  }
  .amd-prov-docs-link[data-active="true"] {
    background: var(--secondary);
    font-weight: 600;
  }
  .amd-prov-docs-body {
    min-width: 0;
    max-width: 100%;
    overflow-x: hidden;
    font-size: 13px;
    line-height: 1.6;
  }
  .amd-prov-docs-body h2 {
    font-size: 15px;
    font-weight: 600;
    margin: 16px 0 8px;
  }
  .amd-prov-docs-body h3 {
    font-size: 13.5px;
    font-weight: 600;
    margin: 12px 0 6px;
  }
  .amd-prov-docs-body p,
  .amd-prov-docs-body ul {
    margin: 6px 0;
  }
  .amd-prov-docs-body ul {
    padding-left: 18px;
  }
  .amd-prov-docs-body code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11.5px;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--secondary);
    word-break: break-word;
  }
  .amd-prov-docs-body blockquote {
    border-left: 2px solid var(--amd-prov-border);
    margin: 10px 0;
    padding: 4px 12px;
    color: var(--muted-foreground, inherit);
  }
  .amd-prov-docs-body .amd-prov-table-wrap {
    margin: 10px 0;
  }
  .amd-prov-docs-body table {
    width: 100%;
    border-collapse: collapse;
    margin: 0;
    font-size: 12px;
  }
  .amd-prov-docs-body th,
  .amd-prov-docs-body td {
    border-bottom: 1px solid var(--amd-prov-border);
    border-right: 1px solid var(--amd-prov-border);
    padding: 7px 9px;
    text-align: left;
    vertical-align: top;
  }
  .amd-prov-docs-body th:last-child,
  .amd-prov-docs-body td:last-child {
    border-right: none;
  }
  .amd-prov-docs-body tr:last-child td {
    border-bottom: none;
  }
  .amd-prov-docs-code {
    margin-top: 14px;
    border: 1px solid var(--amd-prov-border);
    border-radius: 10px;
    overflow: hidden;
  }
  .amd-prov-docs-code pre {
    margin: 0;
    padding: 12px 14px;
    overflow-x: auto;
    font-size: 11.5px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    background: var(--secondary);
  }
  .amd-prov-docs-toc {
    border-left: 1px solid var(--amd-prov-border);
    padding-left: 12px;
    font-size: 11.5px;
    color: var(--muted-foreground, inherit);
    min-width: 0;
  }
  /* Responsive docs layout inside Settings dialog width so tables NEVER overlap right TOC */
  @container (max-width: 860px) {
    .amd-prov-docs-shell {
      grid-template-columns: 162px minmax(0, 1fr);
    }
    .amd-prov-docs-toc {
      grid-column: 2;
      grid-row: 1;
      border-left: none;
      border-bottom: 1px solid var(--amd-prov-border);
      padding-left: 0;
      padding-bottom: 10px;
      margin-bottom: 4px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 6px;
    }
    .amd-prov-docs-toc .amd-prov-docs-group-title {
      margin: 0 6px 0 0;
    }
    .amd-prov-docs-toc .amd-prov-docs-link {
      width: auto;
      padding: 3px 8px !important;
      border: 1px solid var(--amd-prov-border);
      font-size: 11px;
    }
    .amd-prov-docs-nav {
      grid-column: 1;
      grid-row: 1 / span 2;
    }
    .amd-prov-docs-body {
      grid-column: 2;
      grid-row: 2;
    }
  }
  .amd-prov-usage-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-family: inherit;
  }
`);
  var selfCheck = createNativeSelfCheck({
    maxFailures: 3,
    warn: (msg) => plugin.log.warn(msg)
  });
  var ATTR_API_WRAP = "data-amd-ai-providers-apikeys";
  var ATTR_PICKER_ROW = "data-amd-ai-provider-row";
  var ATTR_PICKER_GROUP = "data-amd-ai-provider-group";
  var ATTR_HIDDEN_NATIVE = "data-amd-ai-provider-hidden";
  var ATTR_TRIGGER_ICON = "data-amd-ai-trigger-icon";
  var ATTR_TRIGGER_EFFORT = "data-amd-ai-trigger-effort";
  var ATTR_USAGE_BLOCK = "data-amd-ai-usage-section";
  var ATTR_USAGE_HIDE_UPSELL = "data-amd-ai-usage-hide-upsell";
  var ATTR_SETTINGS_QUOTA = "data-amd-ai-settings-quota";
  var EFFORT_POPOVER_ID = "amd-ai-providers-effort-popover";
  var EFFORT_TOOLTIP_ID = "amd-ai-providers-effort-tooltip";
  var EFFORT_TOOLTIP_TEXT = "\u0110i\u1EC1u ch\u1EC9nh th\u1EDDi gian v\xE0 h\u1EA1n m\u1EE9c m\xF4 h\xECnh d\xE0nh \u0111\u1EC3 suy lu\u1EADn tr\u01B0\u1EDBc khi tr\u1EA3 l\u1EDDi. M\u1EE9c cao gi\xFAp t\u0103ng \u0111\u1ED9 ch\xEDnh x\xE1c cho b\xE0i to\xE1n kh\xF3 nh\u01B0ng ph\u1EA3n h\u1ED3i ch\u1EADm h\u01A1n v\xE0 t\u1ED1n nhi\u1EC1u h\u1EA1n m\u1EE9c h\u01A1n.";
  var activeEffortPopover = null;
  var activeEffortAnchor = null;
  var activeEffortTooltip = null;
  var effortCloseTimer = null;
  var noticeTimer = null;
  var noticeEl = null;
  var lastContinuityNoticeAt = 0;
  var lastActivatedExternalModel = null;
  function showSubtleNotice(text) {
    if (typeof document === "undefined" || !document.body || !text) return;
    if (!noticeEl) {
      noticeEl = document.createElement("div");
      noticeEl.className = "amd-prov-notice-pill";
      document.body.appendChild(noticeEl);
    }
    noticeEl.textContent = text;
    noticeEl.style.display = "block";
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      if (noticeEl) noticeEl.style.display = "none";
    }, 4200);
  }
  function detectActiveSessionId() {
    try {
      const m = /conversation[s]?\/([a-zA-Z0-9_-]{6,})/i.exec(window.location.href || "");
      if (m) return m[1];
    } catch {
    }
    return void 0;
  }
  function cleanModelLabel(displayName, providerLabel) {
    const s = String(displayName || "").trim();
    const prefix = `${providerLabel} \xB7 `;
    return s.startsWith(prefix) ? s.slice(prefix.length).trim() : s;
  }
  function formatCompactTokens(n) {
    const num = Number(n) || 0;
    if (num >= 1e6) return `${(num / 1e6).toFixed(1)}M`;
    if (num >= 1e3) return `${(num / 1e3).toFixed(1)}K`;
    return String(num);
  }
  function closeEffortTooltipImmediate() {
    if (activeEffortTooltip) {
      activeEffortTooltip.remove();
      activeEffortTooltip = null;
    }
  }
  function showEffortTooltip(infoBtn, rowMetrics) {
    closeEffortTooltipImmediate();
    const tip = document.createElement("div");
    tip.id = EFFORT_TOOLTIP_ID;
    tip.className = "amd-prov-effort-tooltip";
    tip.textContent = EFFORT_TOOLTIP_TEXT;
    if (rowMetrics?.fontFamily) tip.style.fontFamily = rowMetrics.fontFamily;
    if (rowMetrics?.popupBg) tip.style.backgroundColor = rowMetrics.popupBg;
    if (rowMetrics?.popupBorder) tip.style.border = rowMetrics.popupBorder;
    document.body.appendChild(tip);
    const btnRect = infoBtn.getBoundingClientRect();
    const popRect = activeEffortPopover ? activeEffortPopover.getBoundingClientRect() : btnRect;
    const tipRect = tip.getBoundingClientRect();
    const vw = window.innerWidth;
    let left = popRect.left - 12;
    if (left + tipRect.width > vw - 10) left = Math.max(10, vw - tipRect.width - 10);
    if (left < 10) left = 10;
    let top = popRect.top - tipRect.height - 8;
    if (top < 10) top = btnRect.bottom + 8;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
    activeEffortTooltip = tip;
  }
  function closeEffortPopoverImmediate() {
    closeEffortTooltipImmediate();
    if (effortCloseTimer) {
      clearTimeout(effortCloseTimer);
      effortCloseTimer = null;
    }
    if (activeEffortAnchor) {
      activeEffortAnchor.removeAttribute("data-open");
      activeEffortAnchor = null;
    }
    if (activeEffortPopover) {
      activeEffortPopover.remove();
      activeEffortPopover = null;
    }
  }
  function scheduleCloseEffortPopover(delayMs = 150) {
    if (effortCloseTimer) clearTimeout(effortCloseTimer);
    effortCloseTimer = setTimeout(closeEffortPopoverImmediate, delayMs);
  }
  function cancelCloseEffortPopover() {
    if (effortCloseTimer) {
      clearTimeout(effortCloseTimer);
      effortCloseTimer = null;
    }
  }
  function toSolidOpaqueColor(cssColor) {
    const s = String(cssColor || "").trim();
    if (!s || s === "transparent" || s === "rgba(0, 0, 0, 0)") return "";
    const rgba = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(s);
    if (rgba) {
      const a = rgba[4] !== void 0 ? parseFloat(rgba[4]) : 1;
      if (a <= 0.02) return "";
      return `rgb(${rgba[1]}, ${rgba[2]}, ${rgba[3]})`;
    }
    return s;
  }
  function readPopupSurfaceStyle(popup) {
    let bg = "";
    let border = "";
    let borderRadius = "";
    let boxShadow = "";
    let cur = popup;
    for (let depth = 0; depth < 4 && cur && cur !== document.body; depth += 1) {
      const cs = window.getComputedStyle(cur);
      if (!bg) {
        const solid = toSolidOpaqueColor(cs.backgroundColor);
        if (solid) bg = solid;
      }
      if (!border && parseFloat(cs.borderTopWidth) > 0 && cs.borderTopColor && cs.borderTopColor !== "rgba(0, 0, 0, 0)") {
        border = cs.border;
      }
      if (!borderRadius && parseFloat(cs.borderRadius) >= 6) {
        borderRadius = cs.borderRadius;
      }
      if (!boxShadow && cs.boxShadow && cs.boxShadow !== "none") {
        boxShadow = cs.boxShadow;
      }
      cur = cur.parentElement;
    }
    if (!bg) {
      const bodyBg = toSolidOpaqueColor(window.getComputedStyle(document.body).backgroundColor);
      bg = bodyBg || "#14161b";
    }
    return {
      popupBg: bg,
      popupBorder: border || "1px solid var(--amd-prov-border)",
      popupRadius: borderRadius || "10px",
      popupShadow: boxShadow || "0 10px 28px rgba(0, 0, 0, 0.42)"
    };
  }
  function inspectNativeModelRowMetrics(popup) {
    const surface = readPopupSurfaceStyle(popup);
    const items = popup.querySelectorAll('[role="menuitem"], [role="option"], button');
    for (const el of items) {
      if (el.hasAttribute(ATTR_PICKER_ROW) || el.hasAttribute(ATTR_HIDDEN_NATIVE)) continue;
      const text = (el.textContent || "").trim();
      if (!text.includes("Gemini") && !text.includes("Claude")) continue;
      const rect = el.getBoundingClientRect();
      if (rect.height < 20 || rect.height > 48) continue;
      const cs = window.getComputedStyle(el);
      const svg = el.querySelector("svg, img");
      const iconRect = svg ? svg.getBoundingClientRect() : null;
      const textSpan = Array.from(el.querySelectorAll("span, div")).find((n) => {
        if (n.children.length > 0) return false;
        const t = (n.textContent || "").trim();
        return t.startsWith("Gemini") || t.startsWith("Claude");
      });
      const textCs = textSpan ? window.getComputedStyle(textSpan) : cs;
      return {
        ...surface,
        rowHeight: Math.round(rect.height),
        fontFamily: textCs.fontFamily || cs.fontFamily || "inherit",
        fontSize: textCs.fontSize || cs.fontSize,
        fontWeight: textCs.fontWeight || cs.fontWeight || "500",
        lineHeight: textCs.lineHeight || cs.lineHeight || "1.35",
        textColor: textCs.color || cs.color || "var(--foreground, inherit)",
        paddingTop: cs.paddingTop,
        paddingBottom: cs.paddingBottom,
        paddingLeft: cs.paddingLeft,
        paddingRight: cs.paddingRight,
        iconSize: iconRect && iconRect.width >= 12 && iconRect.width <= 22 ? Math.round(iconRect.width) : 15
      };
    }
    return {
      ...surface,
      rowHeight: 30,
      fontFamily: "inherit",
      fontSize: "12.5px",
      fontWeight: "500",
      lineHeight: "1.35",
      textColor: "var(--foreground, inherit)",
      paddingTop: "5px",
      paddingBottom: "5px",
      paddingLeft: "8px",
      paddingRight: "8px",
      iconSize: 15
    };
  }
  function elementHasNativeCheckmark(el) {
    if (!el) return false;
    if (el.getAttribute("aria-selected") === "true" || el.getAttribute("data-selected") === "true") return true;
    const svgs = el.querySelectorAll("svg");
    for (const s of svgs) {
      const html = s.innerHTML || "";
      if (html.includes("M20 6") || html.includes("17l-5-5") || html.includes("check") || html.includes("polyline")) {
        return true;
      }
      const cls = String(s.getAttribute("class") || "");
      if (cls.includes("check") || cls.includes("lucide-check")) return true;
    }
    return false;
  }
  function detectActiveChatModelText(providers) {
    const buttons = document.querySelectorAll('button, [role="button"]');
    for (const btn of buttons) {
      if (btn.hasAttribute(ATTR_PICKER_ROW) || btn.closest(`#${EFFORT_POPOVER_ID}`)) continue;
      if (btn.closest(".settings-modal-container")) continue;
      const rect = btn.getBoundingClientRect();
      if (rect.height < 18 || rect.height > 48 || rect.width < 40 || rect.width > 420) continue;
      const text = (btn.textContent || "").replace(/\s+/g, " ").trim();
      if (!text) continue;
      const isNative = text.startsWith("Gemini ") || text.startsWith("Claude ") || text.startsWith("Orchestrator ");
      const hasExtMarker = Boolean(btn.querySelector(`[${ATTR_TRIGGER_ICON}]`) || btn.getAttribute("data-amd-ai-trigger-model"));
      const isExt = !isNative && (hasExtMarker || providers.some((p) => text.startsWith(`${p.label} \xB7`)) || text.includes("\xB7 Active"));
      if (isNative || isExt) {
        return {
          text,
          isNative,
          isExt,
          modelKey: btn.getAttribute("data-amd-ai-trigger-model") || ""
        };
      }
    }
    return null;
  }
  function escapeRegExp(s) {
    return String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function findNativeSlotForModel(nativeSlots, model, providerLabel) {
    if (!Array.isArray(nativeSlots) || nativeSlots.length === 0) return null;
    const fullLower = String(model.displayName || "").trim().toLowerCase();
    const cleanLower = cleanModelLabel(model.displayName, providerLabel).toLowerCase();
    const provLower = String(providerLabel || "").trim().toLowerCase();
    const provSuffixRe = provLower ? new RegExp(`(?:\\s+${escapeRegExp(provLower)})+$`) : null;
    let best = null;
    let bestScore = 0;
    for (const slot of nativeSlots) {
      const raw = slot.txtLower;
      if (raw.includes("\xB7 active")) continue;
      const stripped = provSuffixRe ? raw.replace(provSuffixRe, "").trim() : raw;
      if (fullLower && (stripped === fullLower || raw === fullLower)) {
        return slot.el;
      }
      if (fullLower && stripped.startsWith(fullLower) && fullLower.length > bestScore) {
        best = slot.el;
        bestScore = fullLower.length;
      } else if (cleanLower && (stripped === `${provLower} \xB7 ${cleanLower}` || stripped.endsWith(`\xB7 ${cleanLower}`)) && cleanLower.length > bestScore) {
        best = slot.el;
        bestScore = cleanLower.length;
      }
    }
    return best;
  }
  var keyInlineFeedback = /* @__PURE__ */ new Map();
  function buildApiKeysInjection(anchorCard) {
    const cardClass = anchorCard.className || "bg-transparent rounded-xl border border-border overflow-hidden";
    const wrap = document.createElement("div");
    wrap.setAttribute(ATTR_API_WRAP, "1");
    wrap.className = "mt-3 space-y-2.5";
    const st = gemini.status();
    const providers = Array.isArray(st.providers) ? st.providers : [];
    const configuredIds = new Set(providers.map((p) => p.instanceId));
    for (const prov of providers) {
      const card = document.createElement("div");
      card.className = cardClass;
      const row = document.createElement("div");
      row.className = "py-3 px-4 w-full bg-transparent flex justify-between gap-4 items-center";
      const left = document.createElement("div");
      left.className = "flex flex-col min-w-0";
      const titleRow = document.createElement("div");
      titleRow.className = "flex items-center gap-2 min-w-0";
      titleRow.append(createIconNode(getProviderIconSpec(prov.instanceId, prov.presetId, prov.label), 16));
      const lbl = document.createElement("span");
      lbl.className = "text-sm text-foreground font-medium";
      lbl.textContent = `Kh\xF3a ${prov.label} API`;
      titleRow.append(lbl);
      const presetMeta = PRESET_BY_ID.get(prov.presetId);
      const requiresKey = prov.requiresKey !== false && presetMeta?.auth?.style !== "none";
      const statusLine = document.createElement("div");
      statusLine.className = "amd-prov-status-line";
      const modelCount = (st.externalModels || []).filter((m) => m.providerId === prov.instanceId).length;
      const customMsg = keyInlineFeedback.get(prov.instanceId);
      if (customMsg) {
        statusLine.textContent = customMsg;
      } else if (prov.warning) {
        statusLine.textContent = prov.warning;
      } else if (!requiresKey) {
        statusLine.textContent = `C\u1EE5c b\u1ED9 (kh\xF4ng c\u1EA7n kh\xF3a) \xB7 ${modelCount} m\xF4 h\xECnh kh\u1EA3 d\u1EE5ng \xB7 ${prov.baseUrl}`;
      } else if (prov.hasKey) {
        const encLabel = prov.keyEncrypted ? "DPAPI" : "ch\u01B0a m\xE3 h\xF3a";
        statusLine.textContent = `\u0110\xE3 l\u01B0u (\u2022\u2022\u2022\u2022${prov.keyLast4} \xB7 ${encLabel}) \u2014 ${modelCount} m\xF4 h\xECnh kh\u1EA3 d\u1EE5ng`;
      } else {
        statusLine.textContent = `Ch\u01B0a nh\u1EADp kh\xF3a \xB7 ${prov.baseUrl}`;
      }
      left.append(titleRow, statusLine);
      const box = document.createElement("div");
      box.className = "amd-prov-key-input-box";
      const input = document.createElement("input");
      input.type = "password";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.className = "amd-prov-key-input";
      input.placeholder = !requiresKey ? "Kh\xF4ng c\u1EA7n kh\xF3a (t\xF9y ch\u1ECDn)" : prov.hasKey ? `\u2022\u2022\u2022\u2022${prov.keyLast4} (nh\u1EADp \u0111\u1EC3 thay)` : "D\xE1n kh\xF3a API...";
      const eyeBtn = document.createElement("button");
      eyeBtn.type = "button";
      eyeBtn.className = "amd-prov-icon-btn";
      eyeBtn.title = "Hi\u1EC7n / \u1EA8n kh\xF3a \u0111ang nh\u1EADp";
      eyeBtn.innerHTML = EYE_OPEN_SVG;
      eyeBtn.addEventListener("click", () => {
        const reveal = input.type === "password";
        input.type = reveal ? "text" : "password";
        eyeBtn.innerHTML = reveal ? EYE_OFF_SVG : EYE_OPEN_SVG;
      });
      const saveTestBtn = document.createElement("button");
      saveTestBtn.type = "button";
      saveTestBtn.className = "amd-prov-btn";
      saveTestBtn.textContent = "Ki\u1EC3m tra";
      saveTestBtn.addEventListener("click", async () => {
        const val = input.value.trim();
        saveTestBtn.disabled = true;
        keyInlineFeedback.set(prov.instanceId, "\u0110ang ki\u1EC3m tra k\u1EBFt n\u1ED1i & t\u1EA3i m\xF4 h\xECnh...");
        refreshApiKeysCards();
        const res = val ? await reqProviders("setKey", { instanceId: prov.instanceId, key: val }) : await reqProviders("testProvider", { instanceId: prov.instanceId });
        input.value = "";
        keyInlineFeedback.set(prov.instanceId, res?.test?.message || res?.message || (res?.ok ? "K\u1EBFt n\u1ED1i th\xE0nh c\xF4ng." : "Ki\u1EC3m tra th\u1EA5t b\u1EA1i."));
        saveTestBtn.disabled = false;
        refreshApiKeysCards();
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          saveTestBtn.click();
        }
      });
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "amd-prov-icon-btn";
      delBtn.title = "X\xF3a d\xF2ng nh\xE0 cung c\u1EA5p & kh\xF3a API";
      delBtn.innerHTML = TRASH_SVG;
      delBtn.addEventListener("click", async () => {
        if (delBtn.disabled) return;
        delBtn.disabled = true;
        try {
          await reqProviders("removeInstance", { instanceId: prov.instanceId });
          keyInlineFeedback.delete(prov.instanceId);
          refreshApiKeysCards();
          consoleSectionHandle?.refresh();
        } finally {
          delBtn.disabled = false;
        }
      });
      box.append(input, eyeBtn, saveTestBtn, delBtn);
      row.append(left, box);
      card.append(row);
      wrap.append(card);
    }
    const unadded = QUICK_PRESETS.filter((p) => !configuredIds.has(p.id));
    if (unadded.length > 0) {
      const addCard = document.createElement("div");
      addCard.className = cardClass;
      const addRow = document.createElement("div");
      addRow.className = "py-2.5 px-4 flex flex-wrap items-center gap-2";
      const title = document.createElement("span");
      title.className = "text-xs text-muted-foreground mr-1";
      title.textContent = `Th\xEAm nhanh nh\xE0 cung c\u1EA5p (${unadded.length}):`;
      addRow.append(title);
      for (const preset of unadded) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "amd-prov-btn";
        chip.style.display = "inline-flex";
        chip.style.alignItems = "center";
        chip.style.gap = "5px";
        chip.append(createIconNode(getProviderIconSpec(preset.id, preset.id, preset.label), 13));
        const t = document.createElement("span");
        t.textContent = preset.label;
        chip.append(t);
        chip.addEventListener("click", async () => {
          await reqProviders("upsertInstance", {
            instanceId: preset.id,
            presetId: preset.id,
            label: preset.label,
            baseUrl: preset.baseUrl,
            enabled: true
          });
          refreshApiKeysCards();
        });
        addRow.append(chip);
      }
      const customBtn = document.createElement("button");
      customBtn.type = "button";
      customBtn.className = "amd-prov-btn";
      customBtn.textContent = "+ T\xF9y ch\u1EC9nh";
      customBtn.addEventListener("click", async () => {
        await reqProviders("upsertInstance", {
          presetId: "custom",
          label: "Custom OpenAI-Compatible",
          baseUrl: "https://api.openai.com/v1",
          enabled: true
        });
        refreshApiKeysCards();
      });
      addRow.append(customBtn);
      addCard.append(addRow);
      wrap.append(addCard);
    }
    return wrap;
  }
  var LEGACY_GEMINI_API_KEY_SELECTOR = "[data-amd-native-groq-row], [data-amd-direct-external-row], [data-amd-usage-groq-section], [data-amd-settings-quota-group]";
  function cleanupLegacyGeminiApiKeyDom(root) {
    if (!root || typeof root.querySelectorAll !== "function") return;
    root.querySelectorAll(LEGACY_GEMINI_API_KEY_SELECTOR).forEach((el) => el.remove());
  }
  function computeApiKeysSig(st) {
    return (st.providers || []).map((p) => `${p.instanceId}:${p.hasKey ? p.keyLast4 : ""}:${p.iconDataUri?.length || 0}:${keyInlineFeedback.get(p.instanceId) || ""}`).join("|") + `|m${(st.externalModels || []).length}`;
  }
  function refreshApiKeysCards() {
    const res = selfCheck.checkSurface("apiKeysScreen", document);
    if (!res.ok || !res.present || !res.anchor?.anchorCard) return;
    const modal = res.anchor.modal;
    cleanupLegacyGeminiApiKeyDom(modal);
    const prev = modal.querySelector(`[${ATTR_API_WRAP}]`);
    if (prev) prev.remove();
    const built = buildApiKeysInjection(res.anchor.anchorCard);
    built.setAttribute("data-sig", computeApiKeysSig(gemini.status()));
    res.anchor.anchorCard.after(built);
  }
  function tryInjectApiKeysScreen() {
    const res = selfCheck.checkSurface("apiKeysScreen", document);
    if (!res.ok || !res.present || !res.anchor?.anchorCard) return;
    cleanupLegacyGeminiApiKeyDom(res.anchor.modal);
    const st = gemini.status();
    const sig = computeApiKeysSig(st);
    const existing = res.anchor.modal.querySelector(`[${ATTR_API_WRAP}]`);
    if (existing && existing.getAttribute("data-sig") === sig) return;
    if (existing) existing.remove();
    const built = buildApiKeysInjection(res.anchor.anchorCard);
    built.setAttribute("data-sig", sig);
    res.anchor.anchorCard.after(built);
  }
  function activateModel(model, routerSlotEl, chosenEffort) {
    const eff = chosenEffort || getModelEffort(model.providerId, model.modelId, model.reasoningEfforts);
    if (model.supportsThinking) saveModelEffort(model.providerId, model.modelId, eff);
    lastActivatedExternalModel = {
      providerId: model.providerId,
      modelId: model.modelId,
      displayName: model.displayName,
      providerLabel: model.providerLabel,
      presetId: model.presetId,
      supportsThinking: Boolean(model.supportsThinking),
      reasoningEfforts: model.reasoningEfforts
    };
    const sid = detectActiveSessionId();
    void gemini.selectModel(model.providerId, model.modelId, model.supportsThinking ? eff : void 0, sid);
    const target = (model.nativeEl && model.nativeEl.isConnected ? model.nativeEl : null) || routerSlotEl;
    if (target && typeof target.click === "function") {
      target.click();
    }
    closeEffortPopoverImmediate();
    setTimeout(enhanceChatModelTrigger, 40);
    setTimeout(enhanceChatModelTrigger, 140);
    showSubtleNotice(`\u0110\xE3 chuy\u1EC3n sang ${model.displayName} \xB7 gi\u1EEF nguy\xEAn phi\xEAn`);
  }
  function openEffortPopover(anchorRow, model, routerSlotEl, rowMetrics) {
    cancelCloseEffortPopover();
    if (activeEffortAnchor === anchorRow && activeEffortPopover && activeEffortPopover.isConnected) return;
    closeEffortPopoverImmediate();
    const rawEfforts = Array.isArray(model.reasoningEfforts) && model.reasoningEfforts.length > 0 ? model.reasoningEfforts : ["low", "medium", "high"];
    const efforts = model.reasoningMandatory ? rawEfforts.filter((e) => e !== "none") : rawEfforts;
    if (efforts.length === 0) return;
    const current = getModelEffort(model.providerId, model.modelId, efforts);
    const pop = document.createElement("div");
    pop.id = EFFORT_POPOVER_ID;
    pop.className = "amd-prov-effort-popover";
    pop.setAttribute("role", "menu");
    if (rowMetrics?.fontFamily) pop.style.fontFamily = rowMetrics.fontFamily;
    pop.style.backgroundColor = rowMetrics?.popupBg || "#14161b";
    if (rowMetrics?.popupBorder) pop.style.border = rowMetrics.popupBorder;
    if (rowMetrics?.popupRadius) pop.style.borderRadius = rowMetrics.popupRadius;
    if (rowMetrics?.popupShadow) pop.style.boxShadow = rowMetrics.popupShadow;
    const title = document.createElement("div");
    title.className = "amd-prov-effort-title";
    const titleLabel = document.createElement("span");
    titleLabel.textContent = "M\u1EE9c \u0111\u1ED9 suy lu\u1EADn";
    const infoBtn = document.createElement("span");
    infoBtn.className = "amd-prov-effort-info-btn";
    infoBtn.setAttribute("aria-label", "Th\xF4ng tin m\u1EE9c \u0111\u1ED9 suy lu\u1EADn");
    infoBtn.innerHTML = INFO_ICON_SVG;
    infoBtn.addEventListener("pointerenter", () => showEffortTooltip(infoBtn, rowMetrics));
    infoBtn.addEventListener("pointerleave", closeEffortTooltipImmediate);
    title.append(titleLabel, infoBtn);
    pop.append(title);
    for (const level of efforts) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "amd-prov-effort-item";
      if (rowMetrics?.fontSize) item.style.fontSize = rowMetrics.fontSize;
      if (rowMetrics?.lineHeight) item.style.lineHeight = rowMetrics.lineHeight;
      if (rowMetrics?.textColor) item.style.color = rowMetrics.textColor;
      if (rowMetrics?.rowHeight) item.style.minHeight = `${Math.max(28, Math.min(36, rowMetrics.rowHeight))}px`;
      const span = document.createElement("span");
      span.setAttribute("translate", "no");
      span.textContent = EFFORT_LABELS[level] || level;
      item.append(span);
      if (level === current) {
        const chk = document.createElement("span");
        chk.style.display = "inline-flex";
        chk.style.alignItems = "center";
        chk.innerHTML = CHECK_SVG;
        item.append(chk);
      }
      item.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        activateModel(model, routerSlotEl, level);
      });
      pop.append(item);
    }
    pop.addEventListener("pointerenter", cancelCloseEffortPopover);
    pop.addEventListener("pointerleave", () => scheduleCloseEffortPopover(140));
    document.body.appendChild(pop);
    const rect = anchorRow.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    let left = rect.right + 6;
    if (left + popRect.width > window.innerWidth - 8) {
      left = Math.max(8, rect.left - popRect.width - 6);
    }
    const top = Math.max(8, Math.min(window.innerHeight - popRect.height - 8, rect.top - 4));
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
    anchorRow.setAttribute("data-open", "true");
    activeEffortAnchor = anchorRow;
    activeEffortPopover = pop;
  }
  function enhanceModelPickerPopups() {
    document.querySelectorAll(
      `[data-mention-menu] [${ATTR_PICKER_ROW}], [data-mention-menu] [${ATTR_PICKER_GROUP}]`
    ).forEach((n) => n.remove());
    const check = selfCheck.checkSurface("modelPicker", document);
    if (!check.ok || !check.present) {
      closeEffortPopoverImmediate();
      return;
    }
    const st = gemini.status();
    const models = Array.isArray(st.externalModels) ? st.externalModels : [];
    const providers = Array.isArray(st.providers) ? st.providers : [];
    const byProvider = /* @__PURE__ */ new Map();
    for (const m of models) {
      const arr = byProvider.get(m.providerId) || [];
      arr.push(m);
      byProvider.set(m.providerId, arr);
    }
    const selected = st.selectedExternalModel;
    const activeTrigger = detectActiveChatModelText(providers);
    for (const popup of check.popups) {
      if (popup.matches("[data-mention-menu], .amd-tw-popover, [data-amd-tw-ui]") || popup.closest("[data-mention-menu], .amd-tw-popover, [data-amd-tw-ui]") || popup.querySelector("[data-mention-menu], [data-teamswarm-option], .amd-ts-native-slash-opt")) {
        continue;
      }
      let routerSlotEl = null;
      let firstHiddenExternalEl = null;
      let hasNativeCheck = false;
      const nativeExternalSlots = [];
      const allItems = popup.querySelectorAll('[role="menuitem"], [role="option"], button');
      for (const el of allItems) {
        if (el.hasAttribute(ATTR_PICKER_ROW) || el.hasAttribute(ATTR_PICKER_GROUP)) continue;
        const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (txt.includes("\xB7 Active")) {
          routerSlotEl = el;
          if (!firstHiddenExternalEl) firstHiddenExternalEl = el;
          el.setAttribute(ATTR_HIDDEN_NATIVE, "1");
          el.style.display = "none";
          continue;
        }
        let matchedExt = false;
        for (const p of providers) {
          if (txt.startsWith(`${p.label} \xB7`)) {
            if (!firstHiddenExternalEl) firstHiddenExternalEl = el;
            el.setAttribute(ATTR_HIDDEN_NATIVE, "1");
            el.style.display = "none";
            nativeExternalSlots.push({ el, txtLower: txt.toLowerCase() });
            matchedExt = true;
            break;
          }
        }
        if (!matchedExt && (txt.includes("Gemini") || txt.includes("Claude") || txt.includes("Orchestrator"))) {
          if (elementHasNativeCheckmark(el)) {
            hasNativeCheck = true;
          }
        }
      }
      const externalSelectedActive = !hasNativeCheck && (!activeTrigger || !activeTrigger.isNative);
      const sig = `${externalSelectedActive ? "ext1" : "ext0"}|${activeTrigger?.text || ""}|${selected?.providerId || ""}/${selected?.modelId || ""}/${selected?.reasoningEffort || ""}|` + models.map((m) => `${m.providerId}:${m.modelId}:${m.pinned ? 1 : 0}:${getModelEffort(m.providerId, m.modelId, m.reasoningEfforts)}`).join(",");
      if (popup.getAttribute("data-amd-ai-picker-sig") === sig && popup.querySelector(`[${ATTR_PICKER_ROW}]`)) {
        continue;
      }
      popup.querySelectorAll(`[${ATTR_PICKER_ROW}], [${ATTR_PICKER_GROUP}]`).forEach((n) => n.remove());
      popup.setAttribute("data-amd-ai-picker-sig", sig);
      if (models.length === 0) continue;
      const metrics = inspectNativeModelRowMetrics(popup);
      const anchorEl = firstHiddenExternalEl || routerSlotEl;
      const insertParent = anchorEl?.parentElement || popup;
      const insertBeforeNode = anchorEl && anchorEl.parentElement === insertParent ? anchorEl : null;
      const showGroupHeaders = byProvider.size >= 2;
      const insertNode = (node) => {
        if (insertBeforeNode && insertBeforeNode.parentElement === insertParent) {
          insertParent.insertBefore(node, insertBeforeNode);
        } else {
          insertParent.appendChild(node);
        }
      };
      for (const [providerId, provModels] of byProvider.entries()) {
        const provMeta = providers.find((p) => p.instanceId === providerId);
        const label = provMeta?.label || provModels[0]?.providerLabel || providerId;
        const presetId = provMeta?.presetId || provModels[0]?.presetId || providerId;
        const iconSpec = getProviderIconSpec(providerId, presetId, label);
        if (showGroupHeaders) {
          const groupHdr = document.createElement("div");
          groupHdr.setAttribute(ATTR_PICKER_GROUP, providerId);
          groupHdr.className = "amd-prov-picker-group";
          groupHdr.append(createIconNode(iconSpec, 12));
          const gTxt = document.createElement("span");
          gTxt.textContent = label;
          groupHdr.append(gTxt);
          insertNode(groupHdr);
        }
        for (const model of provModels) {
          const nativeEl = findNativeSlotForModel(nativeExternalSlots, model, label);
          const enriched = { ...model, nativeEl };
          const nativeSlotChecked = nativeEl ? elementHasNativeCheckmark(nativeEl) : false;
          const modelKey = `${model.providerId}:${model.modelId}`;
          const cleanLower = cleanModelLabel(model.displayName, label).toLowerCase();
          const triggerMatchesModel = Boolean(
            activeTrigger && activeTrigger.isExt && (activeTrigger.modelKey === modelKey || activeTrigger.text.toLowerCase().includes(String(model.displayName || "").toLowerCase()) || activeTrigger.text.toLowerCase().includes(cleanLower) || activeTrigger.text.includes("\xB7 Active") && selected && selected.providerId === model.providerId && selected.modelId === model.modelId)
          );
          const isChecked = externalSelectedActive && (nativeSlotChecked || triggerMatchesModel || !activeTrigger && Boolean(selected && selected.providerId === model.providerId && selected.modelId === model.modelId));
          const row = document.createElement("button");
          row.type = "button";
          row.setAttribute("role", "menuitem");
          row.setAttribute(ATTR_PICKER_ROW, providerId);
          row.className = "amd-prov-picker-row";
          row.style.minHeight = `${metrics.rowHeight}px`;
          row.style.fontFamily = metrics.fontFamily;
          row.style.fontSize = metrics.fontSize;
          row.style.fontWeight = metrics.fontWeight;
          row.style.lineHeight = metrics.lineHeight;
          row.style.padding = `${metrics.paddingTop} ${metrics.paddingRight} ${metrics.paddingBottom} ${metrics.paddingLeft}`;
          const left = document.createElement("div");
          left.className = "amd-prov-picker-left";
          left.append(createIconNode(iconSpec, metrics.iconSize));
          const nameSpan = document.createElement("span");
          nameSpan.className = "amd-prov-picker-name";
          nameSpan.textContent = cleanModelLabel(model.displayName, label);
          left.append(nameSpan);
          if (model.supportsThinking) {
            const eff = getModelEffort(model.providerId, model.modelId, model.reasoningEfforts);
            const effEl = document.createElement("span");
            effEl.className = "amd-prov-picker-effort";
            effEl.textContent = EFFORT_LABELS[eff] || eff;
            left.append(effEl);
          }
          if (model.agentEligible === false) {
            const tag = document.createElement("span");
            tag.className = "amd-prov-picker-tag";
            tag.textContent = "Ch\u1EC9 chat";
            left.append(tag);
          }
          row.append(left);
          const right = document.createElement("span");
          right.style.display = "inline-flex";
          right.style.alignItems = "center";
          if (isChecked) {
            right.innerHTML = CHECK_SVG;
          } else if (model.supportsThinking) {
            right.innerHTML = CHEVRON_RIGHT_SVG;
          }
          if (right.childNodes.length > 0) row.append(right);
          if (model.supportsThinking) {
            row.addEventListener("pointerenter", () => openEffortPopover(row, enriched, routerSlotEl, metrics));
            row.addEventListener("pointerleave", () => scheduleCloseEffortPopover(150));
          } else {
            row.addEventListener("pointerenter", closeEffortPopoverImmediate);
          }
          row.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            activateModel(enriched, routerSlotEl);
          });
          insertNode(row);
        }
      }
    }
  }
  function getTriggerBaseText(btn) {
    let out = "";
    const walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
    let tn;
    while (tn = walker.nextNode()) {
      if (tn.parentElement?.hasAttribute(ATTR_TRIGGER_EFFORT)) continue;
      out += tn.nodeValue || "";
    }
    return out.replace(/\s+/g, " ").trim();
  }
  function findMatchedExternalModelForTrigger(text, providers, models, selected) {
    const lower = text.toLowerCase();
    if (lower.includes("\xB7 active")) {
      if (lastActivatedExternalModel) {
        const fromLast = models.find(
          (m) => m.providerId === lastActivatedExternalModel.providerId && m.modelId === lastActivatedExternalModel.modelId
        );
        if (fromLast) return fromLast;
      }
      if (selected) {
        const fromSel = models.find((m) => m.providerId === selected.providerId && m.modelId === selected.modelId);
        if (fromSel) return fromSel;
      }
    }
    const sorted = [...models].sort((a, b) => String(b.displayName || "").length - String(a.displayName || "").length);
    for (const m of sorted) {
      const prov = providers.find((p) => p.instanceId === m.providerId);
      const label = prov?.label || m.providerLabel || m.providerId;
      const disp = String(m.displayName || "").toLowerCase();
      const clean = cleanModelLabel(m.displayName, label).toLowerCase();
      if (disp && lower === disp || disp && lower.startsWith(disp) || clean && lower === clean) {
        return m;
      }
    }
    return null;
  }
  function enhanceChatModelTrigger() {
    const check = selfCheck.checkSurface("chatTrigger", document);
    if (!check.ok) return;
    const st = gemini.status();
    const providers = Array.isArray(st.providers) ? st.providers : [];
    const models = Array.isArray(st.externalModels) ? st.externalModels : [];
    const selected = st.selectedExternalModel;
    document.querySelectorAll(`[${ATTR_TRIGGER_ICON}], [${ATTR_TRIGGER_EFFORT}]`).forEach((node) => {
      const btn = node.closest('button, [role="button"]');
      if (!btn) {
        node.remove();
        return;
      }
      const text = getTriggerBaseText(btn);
      const isNative = text.startsWith("Gemini ") || text.startsWith("Claude ") || text.startsWith("Orchestrator ");
      const hasNativeBrandSvg = Boolean(
        btn.querySelector("svg[class*='star'], svg path[fill*='url('], svg linearGradient")
      );
      const matchedModel = isNative ? null : findMatchedExternalModelForTrigger(text, providers, models, selected);
      const matchesAny = !isNative && !hasNativeBrandSvg && (Boolean(matchedModel) || providers.some((p) => text.startsWith(`${p.label} \xB7`)) || text.includes("\xB7 Active"));
      if (!matchesAny) {
        node.remove();
        btn.removeAttribute("data-amd-ai-trigger-model");
      }
    });
    const buttons = document.querySelectorAll('button, [role="button"]');
    for (const btn of buttons) {
      if (btn.hasAttribute(ATTR_PICKER_ROW) || btn.closest(`#${EFFORT_POPOVER_ID}`) || btn.closest(".settings-modal-container")) {
        continue;
      }
      const text = getTriggerBaseText(btn);
      if (!text || text.startsWith("Gemini ") || text.startsWith("Claude ") || text.startsWith("Orchestrator ")) {
        continue;
      }
      const rect = btn.getBoundingClientRect();
      if (rect.height < 18 || rect.height > 48 || rect.width < 40 || rect.width > 420) continue;
      const matchedModel = findMatchedExternalModelForTrigger(text, providers, models, selected);
      const matchedProv = (matchedModel ? providers.find((p) => p.instanceId === matchedModel.providerId) : null) || providers.find((p) => text.startsWith(`${p.label} \xB7`)) || (text.includes("\xB7 Active") && selected ? providers.find((p) => p.instanceId === selected.providerId) : null);
      if (!matchedProv) continue;
      const targetCleanName = matchedModel ? cleanModelLabel(matchedModel.displayName, matchedProv.label) : cleanModelLabel(text, matchedProv.label);
      if (targetCleanName && (text.includes("\xB7 Active") || text.startsWith(`${matchedProv.label} \xB7`))) {
        const walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
        let tn;
        while (tn = walker.nextNode()) {
          if (tn.parentElement?.hasAttribute(ATTR_TRIGGER_EFFORT)) continue;
          const val = (tn.nodeValue || "").trim();
          if (val && (val.includes("\xB7 Active") || val.startsWith(`${matchedProv.label} \xB7`))) {
            tn.nodeValue = targetCleanName;
            break;
          }
        }
      }
      if (matchedModel) {
        btn.setAttribute("data-amd-ai-trigger-model", `${matchedModel.providerId}:${matchedModel.modelId}`);
      }
      let iconEl = btn.querySelector(`[${ATTR_TRIGGER_ICON}]`);
      if (!iconEl || iconEl.getAttribute(ATTR_TRIGGER_ICON) !== matchedProv.instanceId) {
        if (iconEl) iconEl.remove();
        iconEl = createIconNode(getProviderIconSpec(matchedProv.instanceId, matchedProv.presetId, matchedProv.label), 14);
        iconEl.setAttribute(ATTR_TRIGGER_ICON, matchedProv.instanceId);
        iconEl.style.marginRight = "5px";
        btn.insertBefore(iconEl, btn.firstChild);
      }
      let effortEl = btn.querySelector(`[${ATTR_TRIGGER_EFFORT}]`);
      if (matchedModel?.supportsThinking) {
        const eff = getModelEffort(matchedModel.providerId, matchedModel.modelId, matchedModel.reasoningEfforts);
        const effText = EFFORT_LABELS[eff] || eff;
        if (!effortEl) {
          effortEl = document.createElement("span");
          effortEl.setAttribute(ATTR_TRIGGER_EFFORT, "1");
          effortEl.setAttribute("translate", "no");
          effortEl.className = "amd-prov-trigger-effort";
          const svgs = btn.querySelectorAll("svg");
          const trailingChevron = svgs.length > 0 ? svgs[svgs.length - 1] : null;
          if (trailingChevron && trailingChevron.parentElement) {
            trailingChevron.parentElement.insertBefore(effortEl, trailingChevron);
          } else {
            btn.appendChild(effortEl);
          }
        }
        if (effortEl.textContent !== effText) {
          effortEl.textContent = effText;
        }
      } else if (effortEl) {
        effortEl.remove();
      }
    }
  }
  function createQuotaRingSvg(pct, sizePx = 18) {
    const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    const sz = Math.max(14, Math.min(28, Math.round(Number(sizePx) || 18)));
    const r = 7;
    const c = 2 * Math.PI * r;
    const offset = c * (1 - clamped / 100);
    const stroke = clamped <= 15 ? "#d96b6b" : clamped <= 40 ? "#d4a84f" : "#5fa86e";
    return `<svg width="${sz}" height="${sz}" viewBox="0 0 18 18" style="transform:rotate(-90deg);flex-shrink:0;display:block"><circle cx="9" cy="9" r="${r}" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="1.8"/><circle cx="9" cy="9" r="${r}" fill="none" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"/></svg>`;
  }
  function resolveDisplayQuotas(st) {
    const providers = Array.isArray(st.providers) ? st.providers : [];
    const models = Array.isArray(st.externalModels) ? st.externalModels : [];
    const rawQuotas = Array.isArray(st.providerQuotas) ? st.providerQuotas : [];
    const byId = /* @__PURE__ */ new Map();
    for (const q of rawQuotas) {
      if (q && q.providerId) byId.set(q.providerId, q);
    }
    const activeProviderIds = new Set(models.map((m) => m.providerId));
    const out = [];
    for (const prov of providers) {
      if (!prov.enabled || !prov.hasKey) continue;
      if (!activeProviderIds.has(prov.instanceId) && !byId.has(prov.instanceId)) continue;
      const hit = byId.get(prov.instanceId);
      if (hit) {
        out.push(hit);
      } else {
        out.push({
          providerId: prov.instanceId,
          providerLabel: prov.label,
          rateLimitStyle: prov.presetId === "groq" ? "groq_day" : prov.presetId === "openrouter" ? "openrouter_key" : "openai_headers",
          requestsRemainingPct: 100,
          tokensRemainingPct: 100,
          todayRequests: 0,
          todayTokens: 0,
          updatedAtMs: Date.now()
        });
      }
    }
    for (const q of rawQuotas) {
      if (q && !out.some((item) => item.providerId === q.providerId)) {
        out.push(q);
      }
    }
    return out;
  }
  function getQuotaRowsForDisplay(quota, mode = "popover") {
    const style = quota.rateLimitStyle || "none";
    const rows = [];
    if (style === "groq_day") {
      const reqPct = typeof quota.requestsRemainingPct === "number" ? quota.requestsRemainingPct : 100;
      const tokPct = typeof quota.tokensRemainingPct === "number" ? quota.tokensRemainingPct : 100;
      const dayDetail = quota.requestsLimit ? mode === "settings" ? `C\xF2n ${quota.requestsRemaining ?? 0}/${quota.requestsLimit} l\u01B0\u1EE3t h\xF4m nay${quota.requestsResetText ? `, l\xE0m m\u1EDBi sau ${quota.requestsResetText}` : ""}` : quota.requestsResetText ? `\u0110\u1EB7t l\u1EA1i sau ${quota.requestsResetText}` : `${quota.requestsRemaining ?? 0}/${quota.requestsLimit} RPD` : `\u0110\xE3 d\xF9ng ${quota.todayRequests || 0} l\u01B0\u1EE3t \xB7 t\u1EF1 c\u1EADp nh\u1EADt sau l\u01B0\u1EE3t chat`;
      const minDetail = quota.tokensLimit ? mode === "settings" ? `C\xF2n ${formatCompactTokens(quota.tokensRemaining ?? 0)}/${formatCompactTokens(quota.tokensLimit)} token/ph\xFAt${quota.tokensResetText ? `, l\xE0m m\u1EDBi sau ${quota.tokensResetText}` : ""}` : quota.tokensResetText ? `\u0110\u1EB7t l\u1EA1i sau ${quota.tokensResetText}` : `${formatCompactTokens(quota.tokensRemaining ?? 0)}/${formatCompactTokens(quota.tokensLimit)} TPM` : `\u0110\xE3 d\xF9ng ${formatCompactTokens(quota.todayTokens || 0)} tok h\xF4m nay`;
      rows.push(
        { label: mode === "settings" ? "H\u1EA1n m\u1EE9c ng\xE0y c\xF2n l\u1EA1i (RPD)" : "H\u1EA1n m\u1EE9c ng\xE0y", sub: dayDetail, pct: reqPct },
        { label: mode === "settings" ? "H\u1EA1n m\u1EE9c ph\xFAt c\xF2n l\u1EA1i (TPM)" : "H\u1EA1n m\u1EE9c ph\xFAt", sub: minDetail, pct: tokPct }
      );
    } else if (style === "openai_headers") {
      const reqPct = typeof quota.requestsRemainingPct === "number" ? quota.requestsRemainingPct : 100;
      const tokPct = typeof quota.tokensRemainingPct === "number" ? quota.tokensRemainingPct : 100;
      const reqDetail = quota.requestsLimit !== void 0 ? `${quota.requestsRemaining ?? 0}/${quota.requestsLimit}${quota.requestsResetText ? ` \xB7 \u0111\u1EB7t l\u1EA1i: ${quota.requestsResetText}` : ""}` : `\u0110\xE3 d\xF9ng ${quota.todayRequests || 0} l\u01B0\u1EE3t h\xF4m nay`;
      const tokDetail = quota.tokensLimit !== void 0 ? `${formatCompactTokens(quota.tokensRemaining ?? 0)}/${formatCompactTokens(quota.tokensLimit)}${quota.tokensResetText ? ` \xB7 \u0111\u1EB7t l\u1EA1i: ${quota.tokensResetText}` : ""}` : `\u0110\xE3 d\xF9ng ${formatCompactTokens(quota.todayTokens || 0)} tok h\xF4m nay`;
      rows.push(
        { label: mode === "settings" ? "H\u1EA1n m\u1EE9c l\u01B0\u1EE3t g\u1ECDi c\xF2n l\u1EA1i" : "H\u1EA1n m\u1EE9c l\u01B0\u1EE3t g\u1ECDi", sub: reqDetail, pct: reqPct },
        { label: mode === "settings" ? "H\u1EA1n m\u1EE9c token c\xF2n l\u1EA1i" : "H\u1EA1n m\u1EE9c token", sub: tokDetail, pct: tokPct }
      );
    } else if (style === "openrouter_key") {
      const pct = typeof quota.requestsRemainingPct === "number" ? quota.requestsRemainingPct : 100;
      const creditDetail = quota.creditLimit !== void 0 ? `$${Number(quota.creditRemaining ?? 0).toFixed(4)} / $${Number(quota.creditLimit).toFixed(2)}${quota.creditResetText ? ` \xB7 \u0111\u1EB7t l\u1EA1i: ${quota.creditResetText}` : ""}` : `${quota.todayRequests || 0} l\u01B0\u1EE3t \xB7 ${formatCompactTokens(quota.todayTokens || 0)} tok h\xF4m nay`;
      rows.push({
        label: mode === "settings" ? "T\xEDn d\u1EE5ng OpenRouter c\xF2n l\u1EA1i" : "T\xEDn d\u1EE5ng OpenRouter",
        sub: creditDetail,
        pct
      });
    } else {
      rows.push({
        label: "M\u1EE9c s\u1EED d\u1EE5ng h\xF4m nay",
        sub: `${quota.todayRequests || 0} l\u01B0\u1EE3t \xB7 ${formatCompactTokens(quota.todayTokens || 0)} token`,
        pct: 100
      });
    }
    return rows;
  }
  function measureTextContentRect(el) {
    if (!el || !el.firstChild) return el ? el.getBoundingClientRect() : null;
    try {
      const range = document.createRange();
      range.selectNodeContents(el);
      const rect = range.getBoundingClientRect();
      if (rect && rect.width > 0) return rect;
    } catch {
    }
    return el.getBoundingClientRect();
  }
  function inspectUsageNativeMetrics(popover) {
    const nodes = popover.querySelectorAll("div, span, h3, h4, p");
    let sampleTitle = null;
    let sampleRowLabel = null;
    let samplePctNode = null;
    let sampleResetNode = null;
    for (const n of nodes) {
      if (n.closest(`[${ATTR_USAGE_BLOCK}]`)) continue;
      if (n.children.length > 0) continue;
      const txt = (n.textContent || "").trim();
      if (txt === "M\xF4 h\xECnh Claude v\xE0 GPT" || txt === "M\xF4 h\xECnh Claude" || txt === "Claude and GPT models" || txt === "Claude models" || txt === "M\xF4 h\xECnh Gemini" || txt === "Gemini models") {
        sampleTitle = n;
      } else if (txt === "H\u1EA1n m\u1EE9c tu\u1EA7n" || txt === "Weekly limit" || txt === "H\u1EA1n m\u1EE9c 5 gi\u1EDD" || txt === "5-hour limit") {
        sampleRowLabel = n;
      } else if (/^(?:Còn\s+\d+%|\d+%\s+left)$/i.test(txt)) {
        samplePctNode = n;
      } else if (/^(?:Đặt lại sau|Resets in)/i.test(txt)) {
        sampleResetNode = n;
      }
    }
    let scrollContainer = null;
    if (sampleTitle) {
      let walk = sampleTitle.parentElement;
      while (walk && walk !== popover) {
        const cs = window.getComputedStyle(walk);
        const oy = cs.overflowY;
        if (oy === "auto" || oy === "scroll" || oy === "overlay" || walk.scrollHeight > walk.clientHeight + 4) {
          scrollContainer = walk;
          break;
        }
        walk = walk.parentElement;
      }
    }
    const stopBoundary = scrollContainer || popover;
    let host = stopBoundary;
    let insertAfterNode = null;
    if (sampleTitle) {
      let sectionNode = sampleTitle.parentElement;
      while (sectionNode && sectionNode.parentElement) {
        const parent = sectionNode.parentElement;
        const parentText = parent.textContent || "";
        const hasBoth = (parentText.includes("M\xF4 h\xECnh Gemini") || parentText.includes("Gemini models")) && (parentText.includes("M\xF4 h\xECnh Claude") || parentText.includes("Claude and GPT") || parentText.includes("Claude models"));
        if (hasBoth) {
          host = parent;
          insertAfterNode = sectionNode;
          break;
        }
        if (parent === stopBoundary) {
          host = parent;
          insertAfterNode = sectionNode;
          break;
        }
        sectionNode = parent;
      }
    }
    if (scrollContainer && host !== scrollContainer && !scrollContainer.contains(host)) {
      host = scrollContainer;
      insertAfterNode = null;
    }
    const hostRect = host.getBoundingClientRect();
    const hostCs = window.getComputedStyle(host);
    const hostContentLeft = hostRect.left + (parseFloat(hostCs.borderLeftWidth) || 0) + (parseFloat(hostCs.paddingLeft) || 0);
    const hostContentRight = hostRect.right - (parseFloat(hostCs.borderRightWidth) || 0) - (parseFloat(hostCs.paddingRight) || 0);
    const titleRect = sampleTitle ? measureTextContentRect(sampleTitle) : null;
    const rowRect = sampleRowLabel ? measureTextContentRect(sampleRowLabel) : null;
    const padLeft = Math.max(0, Math.round((titleRect ? titleRect.left : rowRect ? rowRect.left : hostContentLeft) - hostContentLeft));
    let sampleRingSvg = null;
    const allSvgs = Array.from(popover.querySelectorAll("svg")).filter((s) => !s.closest(`[${ATTR_USAGE_BLOCK}]`));
    for (let i = allSvgs.length - 1; i >= 0; i -= 1) {
      const sr = allSvgs[i].getBoundingClientRect();
      if (sr.width >= 10 && sr.width <= 24 && sr.height >= 10 && sr.height <= 24 && sr.right > hostRect.left + hostRect.width * 0.6) {
        sampleRingSvg = allSvgs[i];
        break;
      }
    }
    const ringRect = sampleRingSvg ? sampleRingSvg.getBoundingClientRect() : null;
    const padRight = ringRect ? Math.max(0, Math.round(hostContentRight - ringRect.right)) : padLeft;
    const titleCs = sampleTitle ? window.getComputedStyle(sampleTitle) : null;
    const labelCs = sampleRowLabel ? window.getComputedStyle(sampleRowLabel) : null;
    const pctCs = samplePctNode ? window.getComputedStyle(samplePctNode) : labelCs;
    const resetCs = sampleResetNode ? window.getComputedStyle(sampleResetNode) : null;
    return {
      host,
      insertAfterNode,
      padLeft,
      padRight,
      fontFamily: titleCs?.fontFamily || labelCs?.fontFamily || "inherit",
      titleFontSize: titleCs?.fontSize || "13px",
      titleFontWeight: titleCs?.fontWeight || "600",
      titleColor: titleCs?.color || "var(--foreground, inherit)",
      labelFontSize: labelCs?.fontSize || "12.5px",
      labelFontWeight: labelCs?.fontWeight || "400",
      labelColor: labelCs?.color || "var(--muted-foreground, inherit)",
      pctFontSize: pctCs?.fontSize || "12.5px",
      pctColor: pctCs?.color || "var(--foreground, inherit)",
      resetFontSize: resetCs?.fontSize || "11.5px",
      resetColor: resetCs?.color || "var(--muted-foreground, inherit)",
      ringSize: ringRect ? Math.max(14, Math.min(22, Math.round(ringRect.width))) : 18
    };
  }
  function buildUsageBlock(quota, providers, metrics) {
    const prov = providers.find((p) => p.instanceId === quota.providerId);
    const block = document.createElement("div");
    block.setAttribute(ATTR_USAGE_BLOCK, quota.providerId);
    block.className = "amd-prov-usage-section";
    const isPopover = Boolean(metrics);
    if (isPopover) {
      block.style.marginTop = "14px";
      block.style.paddingLeft = `${metrics.padLeft}px`;
      block.style.paddingRight = `${metrics.padRight}px`;
      block.style.paddingBottom = "4px";
      block.style.fontFamily = metrics.fontFamily;
    }
    const hdr = document.createElement("div");
    hdr.style.display = "flex";
    hdr.style.alignItems = "center";
    hdr.style.justifyContent = "space-between";
    hdr.style.gap = "8px";
    hdr.style.fontSize = isPopover ? metrics.titleFontSize : "13px";
    hdr.style.fontWeight = isPopover ? metrics.titleFontWeight : "600";
    hdr.style.color = isPopover ? metrics.titleColor : "var(--foreground, inherit)";
    const left = document.createElement("span");
    left.style.display = "inline-flex";
    left.style.alignItems = "center";
    left.style.gap = "6px";
    if (!isPopover) {
      left.append(createIconNode(getProviderIconSpec(quota.providerId, prov?.presetId, quota.providerLabel), 14));
    }
    const lbl = document.createElement("span");
    lbl.textContent = `M\xF4 h\xECnh ${quota.providerLabel}`;
    left.append(lbl);
    hdr.append(left);
    if (!isPopover) {
      const right = document.createElement("span");
      right.style.fontSize = "11.5px";
      right.style.fontWeight = "400";
      right.style.opacity = "0.75";
      right.textContent = `${quota.todayRequests || 0} l\u01B0\u1EE3t \xB7 ${formatCompactTokens(quota.todayTokens || 0)} tok h\xF4m nay`;
      hdr.append(right);
    }
    block.append(hdr);
    const rows = getQuotaRowsForDisplay(quota, isPopover ? "popover" : "settings");
    for (const item of rows) {
      const row = document.createElement("div");
      row.style.display = "flex";
      row.style.alignItems = "center";
      row.style.justifyContent = "space-between";
      row.style.gap = "12px";
      const lCol = document.createElement("div");
      lCol.style.display = "flex";
      lCol.style.flexDirection = "column";
      lCol.style.gap = "1px";
      lCol.style.minWidth = "0";
      const mainTxt = document.createElement("div");
      mainTxt.textContent = item.label;
      mainTxt.style.fontSize = isPopover ? metrics.labelFontSize : "12.5px";
      mainTxt.style.fontWeight = isPopover ? metrics.labelFontWeight : "500";
      mainTxt.style.color = isPopover ? metrics.labelColor : "var(--foreground, inherit)";
      lCol.append(mainTxt);
      if (item.sub) {
        const subTxt = document.createElement("div");
        subTxt.textContent = item.sub;
        subTxt.style.fontSize = isPopover ? metrics.resetFontSize : "11.5px";
        subTxt.style.color = isPopover ? metrics.resetColor : "var(--muted-foreground, inherit)";
        subTxt.style.opacity = isPopover ? "0.78" : "0.82";
        lCol.append(subTxt);
      }
      const rCol = document.createElement("div");
      rCol.style.display = "inline-flex";
      rCol.style.alignItems = "center";
      rCol.style.gap = "8px";
      rCol.style.flexShrink = "0";
      const pctTxt = document.createElement("span");
      pctTxt.textContent = `C\xF2n ${Math.max(0, Math.min(100, Math.round(item.pct)))}%`;
      pctTxt.style.fontSize = isPopover ? metrics.pctFontSize : "12.5px";
      pctTxt.style.color = isPopover ? metrics.pctColor : "var(--foreground, inherit)";
      pctTxt.style.whiteSpace = "nowrap";
      const ringWrap = document.createElement("span");
      ringWrap.innerHTML = createQuotaRingSvg(item.pct, isPopover ? metrics.ringSize : 20);
      rCol.append(pctTxt, ringWrap);
      row.append(lCol, rCol);
      block.append(row);
    }
    return block;
  }
  function hasUsageCoreContent(text) {
    return text.includes("M\xF4 h\xECnh Gemini") || text.includes("Gemini models") || text.includes("M\xF4 h\xECnh Claude") || text.includes("Claude models") || text.includes("H\u1EA1n m\u1EE9c tu\u1EA7n") || text.includes("Weekly limit") || text.includes("H\u1EA1n m\u1EE9c 5 gi\u1EDD") || text.includes("5-hour limit") || text.includes("M\u1EE9c s\u1EED d\u1EE5ng");
  }
  function suppressUpsellInsideUsagePopover(popover) {
    if (!popover || popover.querySelector('[data-testid="model-selector-panel"]')) return;
    const cues = [
      "N\xE2ng c\u1EA5p l\xEAn AI Ultra",
      "Upgrade to AI Ultra",
      "H\u1EA1n m\u1EE9c cao h\u01A1n v\u1EDBi AI",
      "Higher limits with AI",
      "Google AI Pro"
    ];
    const popoverText = popover.textContent || "";
    if (!cues.some((c) => popoverText.includes(c))) return;
    const nodes = popover.querySelectorAll("button, a, div, span, p");
    for (const node of nodes) {
      if (node.closest(`[${ATTR_USAGE_BLOCK}]`)) continue;
      const ownText = (node.textContent || "").trim();
      if (!ownText || ownText.length > 260) continue;
      const matchesCue = ownText.includes("N\xE2ng c\u1EA5p l\xEAn AI Ultra") || ownText.includes("Upgrade to AI Ultra") || ownText.includes("H\u1EA1n m\u1EE9c cao h\u01A1n v\u1EDBi AI") || ownText.includes("Higher limits with AI") || ownText === "Google AI Pro";
      if (!matchesCue) continue;
      let block = node;
      while (block.parentElement && block.parentElement !== popover) {
        const parent = block.parentElement;
        const pText = parent.textContent || "";
        if (hasUsageCoreContent(pText)) break;
        block = parent;
      }
      if (block === popover || hasUsageCoreContent(block.textContent || "")) continue;
      block.setAttribute(ATTR_USAGE_HIDE_UPSELL, "1");
      for (const sibling of [block.previousElementSibling, block.nextElementSibling]) {
        if (!sibling || sibling === popover || sibling.hasAttribute(ATTR_USAGE_BLOCK)) continue;
        if (hasUsageCoreContent(sibling.textContent || "")) continue;
        const sibTxt = (sibling.textContent || "").trim();
        const sibRect = sibling.getBoundingClientRect();
        if (sibling.getAttribute("role") === "separator" || sibling.tagName === "HR" || sibTxt === "" && sibRect.height <= 4) {
          sibling.setAttribute(ATTR_USAGE_HIDE_UPSELL, "1");
        }
      }
    }
  }
  function enhanceUsagePopovers() {
    const check = selfCheck.checkSurface("usagePopover", document);
    if (!check.ok || !check.present) return;
    const st = gemini.status();
    const quotas = resolveDisplayQuotas(st);
    const providers = Array.isArray(st.providers) ? st.providers : [];
    const sig = quotas.map(
      (q) => `${q.providerId}:${q.requestsRemainingPct}:${q.tokensRemainingPct}:${q.creditRemaining ?? ""}:${q.todayRequests}:${q.todayTokens}:${q.requestsResetText || ""}:${q.tokensResetText || ""}`
    ).join("|");
    for (const pop of check.popovers) {
      cleanupLegacyGeminiApiKeyDom(pop);
      suppressUpsellInsideUsagePopover(pop);
      const existing = pop.querySelectorAll(`[${ATTR_USAGE_BLOCK}]`);
      if (pop.getAttribute("data-amd-ai-usage-sig") === sig && existing.length === quotas.length) {
        continue;
      }
      existing.forEach((n) => n.remove());
      pop.setAttribute("data-amd-ai-usage-sig", sig);
      if (quotas.length === 0) continue;
      const metrics = inspectUsageNativeMetrics(pop);
      let anchor = metrics.insertAfterNode;
      for (const q of quotas) {
        const block = buildUsageBlock(q, providers, metrics);
        if (anchor && anchor.parentElement === metrics.host) {
          metrics.host.insertBefore(block, anchor.nextSibling);
          anchor = block;
        } else {
          metrics.host.appendChild(block);
        }
      }
    }
  }
  function inspectSettingsQuotaMetrics(modal) {
    const rowLabels = Array.from(modal.querySelectorAll("div, span, p, h4, label")).filter((el) => {
      if (el.children.length > 0 || el.closest(`[${ATTR_SETTINGS_QUOTA}]`) || el.closest("[data-bettergravity-screen]")) {
        return false;
      }
      const t = (el.textContent || "").trim();
      return t === "H\u1EA1n m\u1EE9c tu\u1EA7n c\xF2n l\u1EA1i" || t === "Weekly limit remaining" || t === "H\u1EA1n m\u1EE9c 5 gi\u1EDD c\xF2n l\u1EA1i" || t === "5-hour limit remaining";
    });
    if (rowLabels.length === 0) return null;
    const lastLabel = rowLabels[rowLabels.length - 1];
    let cardEl = null;
    let cur = lastLabel.parentElement;
    while (cur && cur !== modal) {
      const txt = cur.textContent || "";
      const has5h = txt.includes("H\u1EA1n m\u1EE9c 5 gi\u1EDD c\xF2n l\u1EA1i") || txt.includes("5-hour limit remaining");
      const hasWeek = txt.includes("H\u1EA1n m\u1EE9c tu\u1EA7n c\xF2n l\u1EA1i") || txt.includes("Weekly limit remaining");
      if (has5h && hasWeek && cur.getBoundingClientRect().width >= 260) {
        const cs = window.getComputedStyle(cur);
        if ((parseFloat(cs.borderTopWidth) || 0) > 0 || (parseFloat(cs.borderRadius) || 0) >= 6) {
          cardEl = cur;
          break;
        }
      }
      cur = cur.parentElement;
    }
    if (!cardEl) return null;
    let anchorSection = cardEl;
    while (anchorSection.parentElement && anchorSection.parentElement !== modal) {
      const parentText = anchorSection.parentElement.textContent || "";
      const bothGroups = (parentText.includes("M\xF4 h\xECnh Gemini") || parentText.includes("Gemini models")) && (parentText.includes("M\xF4 h\xECnh Claude") || parentText.includes("Claude models"));
      if (bothGroups) break;
      anchorSection = anchorSection.parentElement;
    }
    let titleEl = null;
    for (const el of anchorSection.querySelectorAll("div, span, h3, h4, p, label")) {
      if (el.children.length > 0) continue;
      const t = (el.textContent || "").trim();
      if (t === "M\xF4 h\xECnh Claude" || t === "M\xF4 h\xECnh Claude v\xE0 GPT" || t === "Claude models" || t === "M\xF4 h\xECnh Gemini" || t === "Gemini models") {
        titleEl = el;
        break;
      }
    }
    let sampleRow = lastLabel.parentElement;
    while (sampleRow && sampleRow !== cardEl && sampleRow.parentElement !== cardEl) {
      const rect = sampleRow.getBoundingClientRect();
      if (rect.width >= cardEl.getBoundingClientRect().width * 0.85 && sampleRow.querySelector("svg")) {
        break;
      }
      sampleRow = sampleRow.parentElement;
    }
    let pctEl = null;
    let descEl = null;
    for (const el of (sampleRow || cardEl).querySelectorAll("span, div, p")) {
      if (el.children.length > 0 || el === lastLabel) continue;
      const t = (el.textContent || "").trim();
      if (/^\d+%$/.test(t)) pctEl = el;
      else if (t.length >= 12 && !t.includes("H\u1EA1n m\u1EE9c")) descEl = el;
    }
    let ringSvg = null;
    for (const s of cardEl.querySelectorAll("svg")) {
      const r = s.getBoundingClientRect();
      if (r.width >= 14 && r.width <= 30 && r.height >= 14 && r.height <= 30) {
        ringSvg = s;
        break;
      }
    }
    const cardCs = window.getComputedStyle(cardEl);
    const sectionCs = window.getComputedStyle(anchorSection);
    const titleCs = titleEl ? window.getComputedStyle(titleEl) : null;
    const labelCs = window.getComputedStyle(lastLabel);
    const descCs = descEl ? window.getComputedStyle(descEl) : null;
    const pctCs = pctEl ? window.getComputedStyle(pctEl) : null;
    const rowCs = sampleRow ? window.getComputedStyle(sampleRow) : null;
    const ringRect = ringSvg ? ringSvg.getBoundingClientRect() : null;
    let dividerColor = cardCs.borderColor || "rgba(255,255,255,0.1)";
    for (const child of cardEl.querySelectorAll("div")) {
      const cs = window.getComputedStyle(child);
      if (parseFloat(cs.borderBottomWidth) > 0 && cs.borderBottomColor) {
        dividerColor = cs.borderBottomColor;
        break;
      }
      if (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopColor) {
        dividerColor = cs.borderTopColor;
        break;
      }
    }
    return {
      anchorSection,
      marginTop: parseFloat(sectionCs.marginTop) > 0 ? sectionCs.marginTop : "20px",
      fontFamily: labelCs.fontFamily || cardCs.fontFamily || "inherit",
      titleFontSize: titleCs?.fontSize || labelCs.fontSize,
      titleFontWeight: titleCs?.fontWeight || "500",
      titleLineHeight: titleCs?.lineHeight || "1.4",
      titleColor: titleCs?.color || labelCs.color,
      cardBorder: cardCs.border || `1px solid ${dividerColor}`,
      cardRadius: cardCs.borderRadius || "10px",
      cardBg: cardCs.backgroundColor || "transparent",
      dividerColor,
      rowPaddingTop: rowCs?.paddingTop && parseFloat(rowCs.paddingTop) > 0 ? rowCs.paddingTop : "12px",
      rowPaddingBottom: rowCs?.paddingBottom && parseFloat(rowCs.paddingBottom) > 0 ? rowCs.paddingBottom : "12px",
      rowPaddingLeft: rowCs?.paddingLeft && parseFloat(rowCs.paddingLeft) > 0 ? rowCs.paddingLeft : "16px",
      rowPaddingRight: rowCs?.paddingRight && parseFloat(rowCs.paddingRight) > 0 ? rowCs.paddingRight : "16px",
      labelFontSize: labelCs.fontSize,
      labelFontWeight: labelCs.fontWeight,
      labelLineHeight: labelCs.lineHeight,
      labelColor: labelCs.color,
      descFontSize: descCs?.fontSize || "12px",
      descFontWeight: descCs?.fontWeight || "400",
      descLineHeight: descCs?.lineHeight || "1.4",
      descColor: descCs?.color || "rgba(255,255,255,0.58)",
      pctFontSize: pctCs?.fontSize || labelCs.fontSize,
      pctFontWeight: pctCs?.fontWeight || "500",
      pctColor: pctCs?.color || labelCs.color,
      ringSize: ringRect ? Math.max(16, Math.min(26, Math.round(ringRect.width))) : 20
    };
  }
  function buildSettingsQuotaGroupBlock(quota, providers, metrics) {
    const prov = providers.find((p) => p.instanceId === quota.providerId);
    const group = document.createElement("div");
    group.setAttribute(ATTR_SETTINGS_QUOTA, quota.providerId);
    group.style.display = "flex";
    group.style.flexDirection = "column";
    group.style.gap = "8px";
    group.style.marginTop = metrics.marginTop;
    group.style.fontFamily = metrics.fontFamily;
    group.style.width = "100%";
    const header = document.createElement("div");
    header.style.display = "inline-flex";
    header.style.alignItems = "center";
    header.style.gap = "6px";
    header.style.fontSize = metrics.titleFontSize;
    header.style.fontWeight = metrics.titleFontWeight;
    header.style.lineHeight = metrics.titleLineHeight;
    header.style.color = metrics.titleColor;
    const titleSpan = document.createElement("span");
    titleSpan.textContent = `M\xF4 h\xECnh ${quota.providerLabel}`;
    const infoSpan = document.createElement("span");
    infoSpan.innerHTML = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" style="opacity:0.65;display:block"><circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.3"/><path d="M8 7.2V11.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="8" cy="4.8" r="0.8" fill="currentColor"/></svg>`;
    infoSpan.style.display = "inline-flex";
    infoSpan.style.alignItems = "center";
    infoSpan.title = `H\u1EA1n m\u1EE9c th\u1EF1c t\u1EBF \u0111\u01B0\u1EE3c \u0111\u1ED3ng b\u1ED9 tr\u1EF1c ti\u1EBFp t\u1EEB nh\xE0 cung c\u1EA5p ${quota.providerLabel}.`;
    header.append(titleSpan, infoSpan);
    const card = document.createElement("div");
    card.style.border = metrics.cardBorder;
    card.style.borderRadius = metrics.cardRadius;
    card.style.backgroundColor = metrics.cardBg;
    card.style.overflow = "hidden";
    card.style.width = "100%";
    card.style.boxSizing = "border-box";
    const rows = getQuotaRowsForDisplay(quota, "settings");
    rows.forEach((item, idx) => {
      const row = document.createElement("div");
      row.style.display = "flex";
      row.style.alignItems = "center";
      row.style.justifyContent = "space-between";
      row.style.gap = "16px";
      row.style.paddingTop = metrics.rowPaddingTop;
      row.style.paddingBottom = metrics.rowPaddingBottom;
      row.style.paddingLeft = metrics.rowPaddingLeft;
      row.style.paddingRight = metrics.rowPaddingRight;
      if (idx < rows.length - 1) {
        row.style.borderBottom = `1px solid ${metrics.dividerColor}`;
      }
      const leftCol = document.createElement("div");
      leftCol.style.display = "flex";
      leftCol.style.flexDirection = "column";
      leftCol.style.gap = "2px";
      leftCol.style.minWidth = "0";
      const lbl = document.createElement("div");
      lbl.textContent = item.label;
      lbl.style.fontSize = metrics.labelFontSize;
      lbl.style.fontWeight = metrics.labelFontWeight;
      lbl.style.lineHeight = metrics.labelLineHeight;
      lbl.style.color = metrics.labelColor;
      const desc = document.createElement("div");
      desc.textContent = item.sub || "";
      desc.style.fontSize = metrics.descFontSize;
      desc.style.fontWeight = metrics.descFontWeight;
      desc.style.lineHeight = metrics.descLineHeight;
      desc.style.color = metrics.descColor;
      leftCol.append(lbl, desc);
      const rightCol = document.createElement("div");
      rightCol.style.display = "inline-flex";
      rightCol.style.alignItems = "center";
      rightCol.style.gap = "10px";
      rightCol.style.flexShrink = "0";
      const pct = document.createElement("span");
      pct.textContent = `${Math.max(0, Math.min(100, Math.round(item.pct)))}%`;
      pct.style.fontSize = metrics.pctFontSize;
      pct.style.fontWeight = metrics.pctFontWeight;
      pct.style.color = metrics.pctColor;
      const ringWrap = document.createElement("span");
      ringWrap.innerHTML = createQuotaRingSvg(item.pct, metrics.ringSize);
      rightCol.append(pct, ringWrap);
      row.append(leftCol, rightCol);
      card.append(row);
    });
    group.append(header, card);
    return group;
  }
  function tryInjectIntoNativeSettingsModelsQuota() {
    const host = selfCheck.findSettingsModelsQuotaHost(document);
    if (!host?.modal) return;
    const modal = host.modal;
    cleanupLegacyGeminiApiKeyDom(modal);
    const st = gemini.status();
    const quotas = resolveDisplayQuotas(st);
    const providers = Array.isArray(st.providers) ? st.providers : [];
    const existing = modal.querySelectorAll(`[${ATTR_SETTINGS_QUOTA}]`);
    if (quotas.length === 0) {
      existing.forEach((el) => el.remove());
      modal.removeAttribute("data-amd-ai-settings-quota-sig");
      return;
    }
    const sig = quotas.map(
      (q) => `${q.providerId}:${q.requestsRemainingPct}:${q.tokensRemainingPct}:${q.creditRemaining ?? ""}:${q.todayRequests}:${q.todayTokens}:${q.requestsResetText || ""}:${q.tokensResetText || ""}`
    ).join("|");
    if (modal.getAttribute("data-amd-ai-settings-quota-sig") === sig && existing.length === quotas.length) {
      return;
    }
    const metrics = inspectSettingsQuotaMetrics(modal);
    if (!metrics || !metrics.anchorSection || !metrics.anchorSection.parentElement) return;
    existing.forEach((el) => el.remove());
    modal.setAttribute("data-amd-ai-settings-quota-sig", sig);
    let anchor = metrics.anchorSection;
    for (const q of quotas) {
      const block = buildSettingsQuotaGroupBlock(q, providers, metrics);
      anchor.after(block);
      anchor = block;
    }
  }
  var activeConsoleTab = "overview";
  var modelSearchQuery = "";
  var activeDocId = DOC_PAGES[0]?.id || "overview";
  var activeCodeLang = "curl";
  var auditCache = { audit: [], usage: [] };
  var consoleSectionHandle = null;
  function renderConsole(container) {
    const st = gemini.status();
    const providers = Array.isArray(st.providers) ? st.providers : [];
    const models = Array.isArray(st.externalModels) ? st.externalModels : [];
    const quotas = resolveDisplayQuotas(st);
    const activeProvidersCount = providers.filter((p) => p.enabled && p.hasKey).length;
    const root = document.createElement("div");
    root.className = "amd-prov-console";
    const pageHdr = document.createElement("div");
    pageHdr.className = "amd-prov-page-hdr";
    const titleCol = document.createElement("div");
    const titleEl = document.createElement("h1");
    titleEl.className = "amd-prov-page-title";
    titleEl.textContent = "Nh\xE0 cung c\u1EA5p AI";
    const subEl = document.createElement("p");
    subEl.className = "amd-prov-page-sub";
    subEl.textContent = "Qu\u1EA3n l\xFD kh\xF3a API c\xE1 nh\xE2n (BYOK), m\xF4 h\xECnh, h\u1EA1n m\u1EE9c s\u1EED d\u1EE5ng v\xE0 t\xE0i li\u1EC7u t\xEDch h\u1EE3p tr\u1EF1c ti\u1EBFp trong Antigravity.";
    titleCol.append(titleEl, subEl);
    const summaryPills = document.createElement("div");
    summaryPills.className = "amd-prov-summary-pills";
    const pillActive = document.createElement("span");
    pillActive.className = "amd-prov-pill";
    pillActive.textContent = `${activeProvidersCount} h\xE3ng \u0111ang b\u1EADt`;
    const pillModels = document.createElement("span");
    pillModels.className = "amd-prov-pill amd-prov-pill-muted";
    pillModels.textContent = `${models.length} m\xF4 h\xECnh`;
    const pillDpapi = document.createElement("span");
    pillDpapi.className = "amd-prov-pill amd-prov-pill-muted";
    pillDpapi.textContent = st.dpapiAvailable ? "DPAPI b\u1EA3o v\u1EC7 kh\xF3a" : "Ch\u01B0a c\xF3 DPAPI";
    summaryPills.append(pillActive, pillModels, pillDpapi);
    pageHdr.append(titleCol, summaryPills);
    root.append(pageHdr);
    const tabs = [
      { id: "overview", label: "T\u1ED5ng quan" },
      { id: "keys", label: "Kh\xF3a API" },
      { id: "models", label: `M\xF4 h\xECnh (${models.length})` },
      { id: "usage", label: "Gi\u1EDBi h\u1EA1n & S\u1EED d\u1EE5ng" },
      { id: "logs", label: "Nh\u1EADt k\xFD" },
      { id: "docs", label: "T\xE0i li\u1EC7u" }
    ];
    const tabBar = document.createElement("div");
    tabBar.className = "amd-prov-tabs";
    for (const t of tabs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "amd-prov-tab";
      btn.setAttribute("data-active", String(activeConsoleTab === t.id));
      btn.textContent = t.label;
      btn.addEventListener("click", () => {
        activeConsoleTab = t.id;
        if (t.id === "logs") {
          void reqProviders("getAuditTail", { limit: 80 }).then((res) => {
            if (res?.ok) auditCache = { audit: res.audit || [], usage: res.usage || [] };
            consoleSectionHandle?.refresh();
          });
        }
        consoleSectionHandle?.refresh();
      });
      tabBar.append(btn);
    }
    root.append(tabBar);
    if (activeConsoleTab === "overview") {
      const statusCard = document.createElement("div");
      statusCard.className = "amd-prov-card";
      statusCard.innerHTML = `
      <div class="amd-prov-row">
        <div class="amd-prov-card-title">Tr\u1EA1ng th\xE1i b\u1ED9 chuy\u1EC3n d\u1ECBch \u0110a nh\xE0 cung c\u1EA5p</div>
        <span class="amd-prov-pill">${st.phase === "routing" ? "\u0110ang ho\u1EA1t \u0111\u1ED9ng" : st.phase}</span>
      </div>
      <div class="amd-prov-status-line">${st.message || "Ch\u01B0a k\xEDch ho\u1EA1t nh\xE0 cung c\u1EA5p n\xE0o."}</div>
      <div class="amd-prov-divider"></div>
      <div class="amd-prov-status-line">
        B\u1EA3o v\u1EC7 kh\xF3a DPAPI: <strong>${st.dpapiAvailable ? "\u0110ang b\u1EADt (electron.safeStorage)" : "Kh\xF4ng kh\u1EA3 d\u1EE5ng \u2014 l\u01B0u c\xF3 c\u1EA3nh b\xE1o"}</strong>
        \xB7 \u0110\xE3 d\u1ECBch: <strong>${st.counts?.translated || 0}</strong>
        \xB7 Chuy\u1EC3n ti\u1EBFp g\u1ED1c: <strong>${st.counts?.passedThrough || 0}</strong>
        \xB7 L\u1ED7i: <strong>${st.counts?.failed || 0}</strong>
      </div>
    `;
      root.append(statusCard);
      const contCard = document.createElement("div");
      contCard.className = "amd-prov-card";
      const contTitle = document.createElement("div");
      contTitle.className = "amd-prov-card-title";
      contTitle.textContent = "Gi\u1EEF nguy\xEAn phi\xEAn khi \u0111\u1ED5i model";
      contCard.append(contTitle);
      const cont = st.continuity || { geminiSignatureBridge: true, geminiFallbackTextify: false, maxRecentTurns: 6 };
      const ledger = st.ledgerStats || { entries: 0, sizeBytes: 0 };
      const makeToggleRow = (labelText, descText, checked, onChange) => {
        const r = document.createElement("label");
        r.className = "amd-prov-row";
        r.style.cursor = "pointer";
        r.style.alignItems = "flex-start";
        const left = document.createElement("div");
        left.style.flex = "1";
        left.style.minWidth = "0";
        left.innerHTML = `<div style="font-size:13px;font-weight:500">${labelText}</div><div class="amd-prov-status-line">${descText}</div>`;
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = checked;
        cb.style.marginTop = "3px";
        cb.addEventListener("change", () => onChange(cb.checked));
        r.append(left, cb);
        return r;
      };
      contCard.append(
        makeToggleRow(
          "C\u1EA7u n\u1ED1i thoughtSignature khi \u0111\u1ED5i sang Gemini g\u1ED1c",
          "Ch\u1EC9 g\u1EAFn skip_thought_signature_validator l\xEAn l\u01B0\u1EE3t tool t\u1EEB model ngo\xE0i (call_amd_*); gi\u1EEF nguy\xEAn t\u1EEBng byte cho phi\xEAn Gemini/Claude thu\u1EA7n.",
          cont.geminiSignatureBridge,
          (v) => void reqProviders("setContinuity", { geminiSignatureBridge: v })
        ),
        makeToggleRow(
          "Ph\u01B0\u01A1ng \xE1n B: V\u0103n b\u1EA3n h\xF3a l\u01B0\u1EE3t tool ngo\xE0i g\u1EEDi t\u1EDBi Gemini",
          "Ch\u1EC9 c\u1EA7n b\u1EADt n\u1EBFu m\xE1y ch\u1EE7 Cloud Code t\u1EEB ch\u1ED1i validator (h\u1EC7 th\u1ED1ng c\u0169ng t\u1EF1 k\xEDch ho\u1EA1t khi g\u1EB7p HTTP 400).",
          cont.geminiFallbackTextify,
          (v) => void reqProviders("setContinuity", { geminiFallbackTextify: v })
        )
      );
      const ledgerDiv = document.createElement("div");
      ledgerDiv.className = "amd-prov-divider";
      contCard.append(ledgerDiv);
      const ledgerRow = document.createElement("div");
      ledgerRow.className = "amd-prov-row";
      const ledgerInfo = document.createElement("div");
      ledgerInfo.className = "amd-prov-status-line";
      ledgerInfo.textContent = `ReasoningLedger (TTL 7 ng\xE0y, t\u1ED1i \u0111a 50 MB): ${ledger.entries} b\u1EA3n ghi \xB7 ${(ledger.sizeBytes / 1024).toFixed(1)} KB`;
      const clearLedgerBtn = document.createElement("button");
      clearLedgerBtn.type = "button";
      clearLedgerBtn.className = "amd-prov-btn amd-prov-btn-sm";
      clearLedgerBtn.textContent = "X\xF3a Ledger phi\xEAn";
      clearLedgerBtn.addEventListener("click", async () => {
        await reqProviders("clearLedger");
        showSubtleNotice("\u0110\xE3 x\xF3a ReasoningLedger.");
        consoleSectionHandle?.refresh();
      });
      ledgerRow.append(ledgerInfo, clearLedgerBtn);
      contCard.append(ledgerRow);
      root.append(contCard);
    } else if (activeConsoleTab === "keys") {
      const addCard = document.createElement("div");
      addCard.className = "amd-prov-card";
      const addHead = document.createElement("div");
      addHead.className = "amd-prov-row";
      const addTitle = document.createElement("div");
      addTitle.className = "amd-prov-card-title";
      addTitle.style.marginBottom = "0";
      addTitle.textContent = `Th\xEAm nh\xE0 cung c\u1EA5p (${QUICK_PRESETS.length} preset \u0111\xE3 ki\u1EC3m ch\u1EE9ng)`;
      const waveTabs = document.createElement("div");
      waveTabs.style.display = "flex";
      waveTabs.style.gap = "4px";
      waveTabs.style.flexWrap = "wrap";
      for (const [wVal, wLabel] of [
        [0, "T\u1EA5t c\u1EA3"],
        [1, "\u0110\u1EE3t 1 (7)"],
        [2, "\u0110\u1EE3t 2 (13)"],
        [3, "\u0110\u1EE3t 3 (4)"]
      ]) {
        const wb = document.createElement("button");
        wb.type = "button";
        wb.className = "amd-prov-tab";
        wb.setAttribute("data-active", String(activePresetWaveFilter === wVal));
        wb.textContent = wLabel;
        wb.addEventListener("click", () => {
          activePresetWaveFilter = wVal;
          consoleSectionHandle?.refresh();
        });
        waveTabs.append(wb);
      }
      addHead.append(addTitle, waveTabs);
      addCard.append(addHead);
      const presetRow = document.createElement("div");
      presetRow.className = "amd-prov-row";
      presetRow.style.justifyContent = "flex-start";
      const existingIds = new Set(providers.map((p) => p.instanceId));
      for (const preset of QUICK_PRESETS) {
        if (existingIds.has(preset.id)) continue;
        if (activePresetWaveFilter !== 0 && preset.wave !== activePresetWaveFilter) continue;
        const b = document.createElement("button");
        b.type = "button";
        b.className = "amd-prov-btn amd-prov-btn-sm";
        b.title = `\u0110\u1EE3t ${preset.wave} \xB7 ${preset.baseUrl}`;
        b.append(createIconNode(getProviderIconSpec(preset.id, preset.id, preset.label), 14));
        b.append(document.createTextNode(`+ ${preset.label}`));
        b.addEventListener("click", async () => {
          const res = await reqProviders("upsertInstance", {
            instanceId: preset.id,
            presetId: preset.id,
            label: preset.label,
            baseUrl: preset.baseUrl,
            enabled: true
          });
          if (res?.warning) showSubtleNotice(res.warning);
          consoleSectionHandle?.refresh();
        });
        presetRow.append(b);
      }
      const createBorderedTextInput = (placeholder, initialValue = "") => {
        const box = document.createElement("div");
        box.className = "amd-prov-input-box";
        const inp = document.createElement("input");
        inp.type = "text";
        inp.autocomplete = "off";
        inp.spellcheck = false;
        inp.className = "amd-prov-input-box-field";
        inp.placeholder = placeholder;
        if (initialValue) inp.value = initialValue;
        box.append(inp);
        return { box, input: inp };
      };
      const customForm = document.createElement("div");
      customForm.className = "amd-prov-custom-grid";
      const { box: cLabelBox, input: cLabel } = createBorderedTextInput("T\xEAn nh\xE0 cung c\u1EA5p t\xF9y ch\u1EC9nh");
      const { box: cUrlBox, input: cUrl } = createBorderedTextInput("Base URL (vd: https://api.example.com/v1)");
      const cAdd = document.createElement("button");
      cAdd.type = "button";
      cAdd.className = "amd-prov-btn";
      cAdd.textContent = "+ Th\xEAm t\xF9y ch\u1EC9nh";
      cAdd.addEventListener("click", async () => {
        if (!cUrl.value.trim()) return;
        const res = await reqProviders("upsertInstance", {
          presetId: "custom",
          label: cLabel.value.trim() || "Custom AI",
          baseUrl: cUrl.value.trim(),
          enabled: true
        });
        if (res?.warning) showSubtleNotice(res.warning);
        cLabel.value = "";
        cUrl.value = "";
        consoleSectionHandle?.refresh();
      });
      customForm.append(cLabelBox, cUrlBox, cAdd);
      if (presetRow.childNodes.length > 0) addCard.append(presetRow);
      addCard.append(customForm);
      root.append(addCard);
      for (const prov of providers) {
        const card = document.createElement("div");
        card.className = "amd-prov-card";
        const head = document.createElement("div");
        head.className = "amd-prov-provider-head";
        const left = document.createElement("div");
        left.style.display = "flex";
        left.style.alignItems = "center";
        left.style.gap = "10px";
        left.style.minWidth = "0";
        left.append(createIconNode(getProviderIconSpec(prov.instanceId, prov.presetId, prov.label), 22));
        const presetMeta = PRESET_BY_ID.get(prov.presetId);
        const requiresKey = prov.requiresKey !== false && presetMeta?.auth?.style !== "none";
        const supportsResponses = presetMeta?.quirks?.supportsResponsesApi === true;
        const isChatOnlyPreset = presetMeta?.agentReady === false;
        const info = document.createElement("div");
        info.style.minWidth = "0";
        const provModelsCount = models.filter((m) => m.providerId === prov.instanceId).length;
        const waveTag = presetMeta?.wave ? `<span class="amd-prov-badge">\u0110\u1EE3t ${presetMeta.wave}</span>` : "";
        const chatOnlyTag = isChatOnlyPreset ? `<span class="amd-prov-badge">Ch\u1EC9 chat</span>` : "";
        const apiModeTag = supportsResponses && prov.apiMode === "responses" ? `<span class="amd-prov-badge">Responses API</span>` : "";
        info.innerHTML = `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><span style="font-weight:600;font-size:13.5px">${prov.label}</span><span class="amd-prov-badge">${prov.presetId}</span>${waveTag}${chatOnlyTag}${apiModeTag}</div><div class="amd-prov-status-line" style="word-break:break-all">${prov.baseUrl}</div>`;
        left.append(info);
        const statusBadge = document.createElement("span");
        statusBadge.className = prov.hasKey || !requiresKey ? "amd-prov-pill" : "amd-prov-pill amd-prov-pill-muted";
        statusBadge.textContent = !requiresKey ? `C\u1EE5c b\u1ED9 \xB7 Kh\xF4ng c\u1EA7n kh\xF3a \xB7 ${provModelsCount} m\xF4 h\xECnh` : prov.hasKey ? `\u2022\u2022\u2022\u2022${prov.keyLast4} \xB7 ${prov.keyEncrypted ? "DPAPI" : "Plain"} \xB7 ${provModelsCount} m\xF4 h\xECnh` : "Ch\u01B0a c\xF3 kh\xF3a";
        head.append(left, statusBadge);
        const controls = document.createElement("div");
        controls.className = "amd-prov-provider-controls";
        const keyWrap = document.createElement("div");
        keyWrap.className = "amd-prov-provider-key-wrap";
        const keyBox = document.createElement("div");
        keyBox.className = "amd-prov-key-input-box";
        const keyInput = document.createElement("input");
        keyInput.type = "password";
        keyInput.autocomplete = "off";
        keyInput.spellcheck = false;
        keyInput.className = "amd-prov-key-input";
        keyInput.placeholder = !requiresKey ? "Kh\xF4ng c\u1EA7n kh\xF3a (t\xF9y ch\u1ECDn)" : prov.hasKey ? `\u2022\u2022\u2022\u2022${prov.keyLast4} (nh\u1EADp \u0111\u1EC3 thay)` : "D\xE1n kh\xF3a API...";
        const eyeBtn = document.createElement("button");
        eyeBtn.type = "button";
        eyeBtn.className = "amd-prov-icon-btn";
        eyeBtn.title = "Hi\u1EC7n / \u1EA8n kh\xF3a \u0111ang nh\u1EADp";
        eyeBtn.innerHTML = EYE_OPEN_SVG;
        eyeBtn.addEventListener("click", () => {
          const reveal = keyInput.type === "password";
          keyInput.type = reveal ? "text" : "password";
          eyeBtn.innerHTML = reveal ? EYE_OFF_SVG : EYE_OPEN_SVG;
        });
        keyBox.append(keyInput, eyeBtn);
        keyWrap.append(keyBox);
        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "amd-prov-btn";
        saveBtn.textContent = requiresKey ? "L\u01B0u & Ki\u1EC3m tra" : "K\u1EBFt n\u1ED1i & T\u1EA3i m\xF4 h\xECnh";
        saveBtn.addEventListener("click", async () => {
          saveBtn.disabled = true;
          saveBtn.textContent = "\u0110ang ki\u1EC3m tra\u2026";
          const val = keyInput.value.trim();
          const res = val ? await reqProviders("setKey", { instanceId: prov.instanceId, key: val }) : await reqProviders("testProvider", { instanceId: prov.instanceId });
          keyInput.value = "";
          showSubtleNotice(res?.test?.message || res?.message || "\u0110\xE3 c\u1EADp nh\u1EADt.");
          saveBtn.disabled = false;
          saveBtn.textContent = requiresKey ? "L\u01B0u & Ki\u1EC3m tra" : "K\u1EBFt n\u1ED1i & T\u1EA3i m\xF4 h\xECnh";
          consoleSectionHandle?.refresh();
        });
        keyInput.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            saveBtn.click();
          }
        });
        const iconUpload = document.createElement("input");
        iconUpload.type = "file";
        iconUpload.accept = "image/png,image/svg+xml,image/x-icon,.ico";
        iconUpload.style.display = "none";
        iconUpload.addEventListener("change", () => {
          const file = iconUpload.files?.[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = async () => {
            const res = await reqProviders("setCustomIcon", {
              instanceId: prov.instanceId,
              mode: "custom",
              dataUri: String(reader.result || "")
            });
            if (!res?.ok) showSubtleNotice(res?.message || "Kh\xF4ng th\u1EC3 \u0111\u1ED5i icon.");
            consoleSectionHandle?.refresh();
          };
          reader.readAsDataURL(file);
        });
        const changeIconBtn = document.createElement("button");
        changeIconBtn.type = "button";
        changeIconBtn.className = "amd-prov-btn amd-prov-btn-sm";
        changeIconBtn.textContent = "\u0110\u1ED5i icon\u2026";
        changeIconBtn.addEventListener("click", () => iconUpload.click());
        const monoBtn = document.createElement("button");
        monoBtn.type = "button";
        monoBtn.className = "amd-prov-btn amd-prov-btn-sm";
        monoBtn.textContent = prov.iconMode === "monogram" ? "D\xF9ng logo" : "D\xF9ng ch\u1EEF c\xE1i";
        monoBtn.addEventListener("click", async () => {
          await reqProviders("setCustomIcon", {
            instanceId: prov.instanceId,
            mode: prov.iconMode === "monogram" ? "auto" : "monogram"
          });
          consoleSectionHandle?.refresh();
        });
        controls.append(keyWrap, saveBtn, iconUpload, changeIconBtn, monoBtn);
        if (supportsResponses) {
          const modeBtn = document.createElement("button");
          modeBtn.type = "button";
          modeBtn.className = "amd-prov-btn amd-prov-btn-sm";
          const isResp = prov.apiMode === "responses";
          modeBtn.textContent = isResp ? "API: Responses" : "API: Chat Completions";
          modeBtn.title = "Chuy\u1EC3n \u0111\u1ED5i gi\u1EEFa Chat Completions (/chat/completions) v\xE0 Responses API (/responses)";
          modeBtn.addEventListener("click", async () => {
            const nextMode = isResp ? "chat_completions" : "responses";
            await reqProviders("upsertInstance", {
              instanceId: prov.instanceId,
              presetId: prov.presetId,
              apiMode: nextMode
            });
            showSubtleNotice(`\u0110\xE3 chuy\u1EC3n ${prov.label} sang ch\u1EBF \u0111\u1ED9 ${nextMode === "responses" ? "Responses API" : "Chat Completions"}.`);
            consoleSectionHandle?.refresh();
          });
          controls.append(modeBtn);
        }
        const rmBtn = document.createElement("button");
        rmBtn.type = "button";
        rmBtn.className = "amd-prov-btn amd-prov-btn-sm";
        rmBtn.textContent = "G\u1EE1";
        rmBtn.addEventListener("click", async () => {
          await reqProviders("removeInstance", { instanceId: prov.instanceId });
          consoleSectionHandle?.refresh();
        });
        controls.append(rmBtn);
        card.append(head, controls);
        const hasRegions = Array.isArray(presetMeta?.regions) && presetMeta.regions.length > 0;
        const needsEditableUrl = hasRegions || prov.presetId === "custom" || prov.presetId === "azure_openai" || prov.presetId === "ollama" || prov.presetId === "lmstudio" || prov.presetId === "amdplus_gateway" || prov.presetId === "qwen";
        if (hasRegions) {
          const regRow = document.createElement("div");
          regRow.className = "amd-prov-row";
          regRow.style.justifyContent = "flex-start";
          regRow.style.gap = "6px";
          const regLbl = document.createElement("span");
          regLbl.className = "amd-prov-status-line";
          regLbl.textContent = "V\xF9ng:";
          regRow.append(regLbl);
          for (const reg of presetMeta.regions) {
            const rb = document.createElement("button");
            rb.type = "button";
            rb.className = "amd-prov-tab";
            const isCur = prov.region === reg.id || !prov.region && prov.baseUrl === reg.baseUrl;
            rb.setAttribute("data-active", String(isCur));
            rb.textContent = reg.label;
            rb.addEventListener("click", async () => {
              const res = await reqProviders("upsertInstance", {
                instanceId: prov.instanceId,
                presetId: prov.presetId,
                region: reg.id,
                baseUrl: reg.baseUrl
              });
              showSubtleNotice(res?.warning || `\u0110\xE3 \u0111\u1ED5i v\xF9ng ${prov.label} sang ${reg.label}.`);
              consoleSectionHandle?.refresh();
            });
            regRow.append(rb);
          }
          card.append(regRow);
        }
        if (needsEditableUrl) {
          const urlRow = document.createElement("div");
          urlRow.className = "amd-prov-row";
          urlRow.style.gap = "6px";
          const { box: uBox, input: uInput } = createBorderedTextInput("Base URL...", prov.baseUrl);
          uBox.style.flex = "1";
          uBox.style.minWidth = "220px";
          const uSave = document.createElement("button");
          uSave.type = "button";
          uSave.className = "amd-prov-btn amd-prov-btn-sm";
          uSave.textContent = "L\u01B0u Base URL";
          uSave.addEventListener("click", async () => {
            const nextUrl = uInput.value.trim();
            if (!nextUrl) return;
            const res = await reqProviders("upsertInstance", {
              instanceId: prov.instanceId,
              presetId: prov.presetId,
              baseUrl: nextUrl
            });
            showSubtleNotice(res?.warning || `\u0110\xE3 c\u1EADp nh\u1EADt Base URL cho ${prov.label}.`);
            consoleSectionHandle?.refresh();
          });
          urlRow.append(uBox, uSave);
          card.append(urlRow);
        }
        if (prov.warning) {
          const w = document.createElement("div");
          w.className = "amd-prov-status-line";
          w.textContent = `\u26A0 ${prov.warning}`;
          card.append(w);
        }
        root.append(card);
      }
    } else if (activeConsoleTab === "models") {
      const bar = document.createElement("div");
      bar.className = "amd-prov-row";
      const searchBox = document.createElement("div");
      searchBox.className = "amd-prov-input-box";
      searchBox.style.flex = "1";
      searchBox.style.minWidth = "200px";
      searchBox.style.width = "auto";
      const search = document.createElement("input");
      search.type = "text";
      search.autocomplete = "off";
      search.spellcheck = false;
      search.className = "amd-prov-input-box-field";
      search.placeholder = "T\xECm model theo t\xEAn ho\u1EB7c nh\xE0 cung c\u1EA5p...";
      search.value = modelSearchQuery;
      searchBox.append(search);
      const refreshBtn = document.createElement("button");
      refreshBtn.type = "button";
      refreshBtn.className = "amd-prov-btn";
      refreshBtn.textContent = "T\u1EA3i l\u1EA1i danh s\xE1ch";
      refreshBtn.addEventListener("click", async () => {
        refreshBtn.disabled = true;
        await gemini.refreshModels(true);
        refreshBtn.disabled = false;
        consoleSectionHandle?.refresh();
      });
      bar.append(searchBox, refreshBtn);
      root.append(bar);
      const tableWrap = document.createElement("div");
      tableWrap.className = "amd-prov-table-wrap";
      const table = document.createElement("table");
      table.className = "amd-prov-table";
      table.innerHTML = "<thead><tr><th>Model</th><th>Context</th><th>Kh\u1EA3 n\u0103ng</th><th>Thao t\xE1c</th></tr></thead>";
      const tbody = document.createElement("tbody");
      const populateModelRows = (queryText) => {
        tbody.replaceChildren();
        const q = String(queryText || "").trim().toLowerCase();
        const filtered = q ? models.filter((m) => `${m.providerLabel} ${m.modelId} ${m.displayName}`.toLowerCase().includes(q)) : models;
        if (filtered.length === 0) {
          const emptyTr = document.createElement("tr");
          const emptyTd = document.createElement("td");
          emptyTd.colSpan = 4;
          emptyTd.className = "amd-prov-status-line";
          emptyTd.style.padding = "16px";
          emptyTd.textContent = q ? "Kh\xF4ng t\xECm th\u1EA5y m\xF4 h\xECnh ph\xF9 h\u1EE3p." : "Ch\u01B0a c\xF3 m\xF4 h\xECnh n\xE0o t\u1EEB nh\xE0 cung c\u1EA5p ngo\xE0i.";
          emptyTr.append(emptyTd);
          tbody.append(emptyTr);
          return;
        }
        for (const m of filtered.slice(0, 120)) {
          const tr = document.createElement("tr");
          const tdName = document.createElement("td");
          const nameCell = document.createElement("div");
          nameCell.style.display = "flex";
          nameCell.style.alignItems = "center";
          nameCell.style.gap = "8px";
          nameCell.append(createIconNode(getProviderIconSpec(m.providerId, m.presetId, m.providerLabel), 15));
          const nameWrap = document.createElement("div");
          nameWrap.innerHTML = `<div style="font-weight:500">${m.displayName}</div><div class="amd-prov-status-line">${m.modelId}${m.slotAssigned === false ? " \xB7 Router M1550" : ""}</div>`;
          nameCell.append(nameWrap);
          tdName.append(nameCell);
          const tdCtx = document.createElement("td");
          tdCtx.style.whiteSpace = "nowrap";
          tdCtx.textContent = `${Math.round((m.maxTokens || 0) / 1024)}K`;
          const tdCaps = document.createElement("td");
          const badgeWrap = document.createElement("div");
          badgeWrap.className = "amd-prov-badges";
          const badges = [];
          if (m.supportsTools !== false) badges.push("Tools");
          else badges.push("Ch\u1EC9 chat");
          if (m.supportsImages) badges.push("Vision");
          if (m.supportsThinking) badges.push("Thinking");
          if (m.heuristicOnly) badges.push("Ch\u01B0a ki\u1EC3m tra");
          for (const b of badges) {
            const span = document.createElement("span");
            span.className = "amd-prov-badge";
            span.textContent = b;
            badgeWrap.append(span);
          }
          tdCaps.append(badgeWrap);
          const tdAct = document.createElement("td");
          const actWrap = document.createElement("div");
          actWrap.style.display = "flex";
          actWrap.style.gap = "6px";
          actWrap.style.whiteSpace = "nowrap";
          const pinBtn = document.createElement("button");
          pinBtn.type = "button";
          pinBtn.className = "amd-prov-btn amd-prov-btn-sm";
          pinBtn.textContent = m.pinned ? "B\u1ECF ghim" : "Ghim";
          pinBtn.addEventListener("click", async () => {
            await reqProviders("pinModel", { instanceId: m.providerId, modelId: m.modelId, pinned: !m.pinned });
            consoleSectionHandle?.refresh();
          });
          const probeBtn = document.createElement("button");
          probeBtn.type = "button";
          probeBtn.className = "amd-prov-btn amd-prov-btn-sm";
          probeBtn.textContent = "Ki\u1EC3m tra s\xE2u";
          probeBtn.addEventListener("click", async () => {
            probeBtn.disabled = true;
            probeBtn.textContent = "\u0110ang \u0111o...";
            const res = await reqProviders("deepProbe", { instanceId: m.providerId, modelId: m.modelId });
            showSubtleNotice(res?.rateLimited ? "\u0110\xE3 d\u1EEBng ki\u1EC3m tra s\xE2u do gi\u1EDBi h\u1EA1n 429." : `\u0110\xE3 ki\u1EC3m tra s\xE2u ${m.modelId}.`);
            probeBtn.disabled = false;
            consoleSectionHandle?.refresh();
          });
          actWrap.append(pinBtn, probeBtn);
          tdAct.append(actWrap);
          tr.append(tdName, tdCtx, tdCaps, tdAct);
          tbody.append(tr);
        }
      };
      search.addEventListener("input", () => {
        modelSearchQuery = search.value;
        populateModelRows(modelSearchQuery);
      });
      populateModelRows(modelSearchQuery);
      table.append(tbody);
      tableWrap.append(table);
      root.append(tableWrap);
    } else if (activeConsoleTab === "usage") {
      if (quotas.length === 0) {
        const empty = document.createElement("div");
        empty.className = "amd-prov-card";
        empty.innerHTML = `<div class="amd-prov-status-line">Ch\u01B0a c\xF3 d\u1EEF li\u1EC7u h\u1EA1n m\u1EE9c t\u1EEB nh\xE0 cung c\u1EA5p ngo\xE0i n\xE0o. H\xE3y nh\u1EADp kh\xF3a API \u1EDF tab <strong>Kh\xF3a API</strong> \u0111\u1EC3 b\u1EAFt \u0111\u1EA7u theo d\xF5i.</div>`;
        root.append(empty);
      } else {
        for (const q of quotas) {
          const card = document.createElement("div");
          card.className = "amd-prov-card";
          card.append(buildUsageBlock(q, providers, null));
          root.append(card);
        }
      }
    } else if (activeConsoleTab === "logs") {
      const logBar = document.createElement("div");
      logBar.className = "amd-prov-row";
      const logTitle = document.createElement("div");
      logTitle.className = "amd-prov-status-line";
      logTitle.textContent = "Hi\u1EC3n th\u1ECB t\u1ED1i \u0111a 60 l\u01B0\u1EE3t g\u1ECDi g\u1EA7n nh\u1EA5t (ch\u1EC9 l\u01B0u si\xEAu d\u1EEF li\u1EC7u, kh\xF4ng l\u01B0u n\u1ED9i dung prompt).";
      const refreshBtn = document.createElement("button");
      refreshBtn.type = "button";
      refreshBtn.className = "amd-prov-btn amd-prov-btn-sm";
      refreshBtn.textContent = "L\xE0m m\u1EDBi nh\u1EADt k\xFD";
      refreshBtn.addEventListener("click", async () => {
        const res = await reqProviders("getAuditTail", { limit: 80 });
        if (res?.ok) auditCache = { audit: res.audit || [], usage: res.usage || [] };
        consoleSectionHandle?.refresh();
      });
      logBar.append(logTitle, refreshBtn);
      root.append(logBar);
      const tableWrap = document.createElement("div");
      tableWrap.className = "amd-prov-table-wrap";
      const table = document.createElement("table");
      table.className = "amd-prov-table";
      table.innerHTML = "<thead><tr><th>Th\u1EDDi gian</th><th>Model</th><th>Tokens</th><th>\u0110\u1ED9 tr\u1EC5</th><th>M\xE3</th></tr></thead>";
      const tbody = document.createElement("tbody");
      const logRows = (auditCache.usage || []).slice(0, 60);
      if (logRows.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="amd-prov-status-line" style="padding:16px">Ch\u01B0a c\xF3 b\u1EA3n ghi nh\u1EADt k\xFD n\xE0o.</td></tr>`;
      } else {
        for (const row of logRows) {
          const tr = document.createElement("tr");
          const ts = row.ts ? new Date(row.ts).toLocaleTimeString() : "";
          tr.innerHTML = `<td>${ts}</td><td>${row.displayName || row.modelId || ""}</td><td>${row.totalTokens || 0}</td><td>${row.latencyMs || 0} ms</td><td>${row.status || 200}</td>`;
          tbody.append(tr);
        }
      }
      table.append(tbody);
      tableWrap.append(table);
      root.append(tableWrap);
    } else if (activeConsoleTab === "docs") {
      const shell = document.createElement("div");
      shell.className = "amd-prov-docs-shell";
      const nav = document.createElement("div");
      nav.className = "amd-prov-docs-nav";
      const groups = /* @__PURE__ */ new Map();
      for (const p of DOC_PAGES) {
        const list = groups.get(p.group) || [];
        list.push(p);
        groups.set(p.group, list);
      }
      for (const [groupName, list] of groups.entries()) {
        const gDiv = document.createElement("div");
        const gTitle = document.createElement("div");
        gTitle.className = "amd-prov-docs-group-title";
        gTitle.textContent = groupName;
        gDiv.append(gTitle);
        for (const page of list) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "amd-prov-docs-link";
          btn.setAttribute("data-active", String(activeDocId === page.id));
          if (page.presetId) {
            btn.append(createIconNode(getProviderIconSpec(page.presetId, page.presetId, page.title), 13));
          }
          btn.append(document.createTextNode(page.title));
          btn.addEventListener("click", () => {
            activeDocId = page.id;
            consoleSectionHandle?.refresh();
          });
          gDiv.append(btn);
        }
        nav.append(gDiv);
      }
      const curPage = DOC_PAGES.find((p) => p.id === activeDocId) || DOC_PAGES[0];
      const body = document.createElement("div");
      body.className = "amd-prov-docs-body";
      if (curPage) {
        const titleBar = document.createElement("div");
        titleBar.style.display = "flex";
        titleBar.style.alignItems = "center";
        titleBar.style.gap = "8px";
        titleBar.style.marginBottom = "10px";
        if (curPage.presetId) {
          titleBar.append(createIconNode(getProviderIconSpec(curPage.presetId, curPage.presetId, curPage.title), 20));
        }
        const h1 = document.createElement("h2");
        h1.style.margin = "0";
        h1.textContent = curPage.title;
        titleBar.append(h1);
        body.append(titleBar);
        const contentDiv = document.createElement("div");
        contentDiv.innerHTML = curPage.html || "";
        contentDiv.querySelectorAll("table").forEach((tbl) => {
          if (tbl.parentElement && tbl.parentElement.classList.contains("amd-prov-table-wrap")) return;
          const wrap = document.createElement("div");
          wrap.className = "amd-prov-table-wrap";
          tbl.parentElement?.insertBefore(wrap, tbl);
          wrap.append(tbl);
        });
        body.append(contentDiv);
        if (curPage.codeSamples) {
          const codeBox = document.createElement("div");
          codeBox.className = "amd-prov-docs-code";
          const codeHdr = document.createElement("div");
          codeHdr.className = "amd-prov-row";
          codeHdr.style.padding = "6px 10px";
          codeHdr.style.borderBottom = "1px solid var(--amd-prov-border)";
          const langGroup = document.createElement("div");
          langGroup.style.display = "flex";
          langGroup.style.gap = "4px";
          for (const lang of ["curl", "python", "javascript"]) {
            const lb = document.createElement("button");
            lb.type = "button";
            lb.className = "amd-prov-tab";
            lb.setAttribute("data-active", String(activeCodeLang === lang));
            lb.textContent = lang === "curl" ? "cURL" : lang === "python" ? "Python" : "JavaScript";
            lb.addEventListener("click", () => {
              activeCodeLang = lang;
              consoleSectionHandle?.refresh();
            });
            langGroup.append(lb);
          }
          const copyBtn = document.createElement("button");
          copyBtn.type = "button";
          copyBtn.className = "amd-prov-btn amd-prov-btn-sm";
          copyBtn.textContent = "Sao ch\xE9p";
          copyBtn.addEventListener("click", () => {
            const txt = curPage.codeSamples[activeCodeLang] || "";
            navigator.clipboard?.writeText(txt).catch(() => {
            });
            showSubtleNotice("\u0110\xE3 sao ch\xE9p \u0111o\u1EA1n m\xE3 m\u1EABu.");
          });
          codeHdr.append(langGroup, copyBtn);
          const pre = document.createElement("pre");
          pre.textContent = curPage.codeSamples[activeCodeLang] || "";
          codeBox.append(codeHdr, pre);
          body.append(codeBox);
        }
      }
      const toc = document.createElement("div");
      toc.className = "amd-prov-docs-toc";
      const tocTitle = document.createElement("div");
      tocTitle.className = "amd-prov-docs-group-title";
      tocTitle.textContent = "Tr\xEAn trang n\xE0y";
      toc.append(tocTitle);
      for (const item of curPage?.toc || []) {
        const a = document.createElement("button");
        a.type = "button";
        a.className = "amd-prov-docs-link";
        a.style.paddingLeft = item.level === 3 ? "14px" : "6px";
        a.textContent = item.title;
        a.addEventListener("click", () => {
          const target = body.querySelector(`#${CSS.escape(item.id)}`);
          target?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
        toc.append(a);
      }
      shell.append(nav, body, toc);
      root.append(shell);
    }
    container.replaceChildren(root);
  }
  if (plugin.ui && typeof plugin.ui.settingsSection === "function") {
    consoleSectionHandle = plugin.ui.settingsSection({
      id: "ai-providers-console",
      label: "Nh\xE0 cung c\u1EA5p AI",
      render: renderConsole
    });
  }
  var rafId = 0;
  var microtaskScheduled = false;
  var disposed = false;
  function runInstantPopupSync() {
    microtaskScheduled = false;
    if (disposed) return;
    enhanceUsagePopovers();
    enhanceModelPickerPopups();
    enhanceChatModelTrigger();
  }
  function runAllEnhancements() {
    rafId = 0;
    if (disposed) return;
    tryInjectApiKeysScreen();
    tryInjectIntoNativeSettingsModelsQuota();
    enhanceModelPickerPopups();
    enhanceChatModelTrigger();
    enhanceUsagePopovers();
  }
  function scheduleEnhancements() {
    if (disposed) return;
    if (!microtaskScheduled) {
      microtaskScheduled = true;
      queueMicrotask(runInstantPopupSync);
    }
    if (rafId) return;
    if (typeof requestAnimationFrame === "function") {
      rafId = requestAnimationFrame(runAllEnhancements);
    } else {
      rafId = setTimeout(runAllEnhancements, 16);
    }
  }
  var observer = new MutationObserver((mutations) => {
    for (let i = 0; i < mutations.length; i += 1) {
      const t = mutations[i].target;
      if (t instanceof Element && (t.id === EFFORT_POPOVER_ID || t.id === EFFORT_TOOLTIP_ID || t.closest(`#${EFFORT_POPOVER_ID}, #${EFFORT_TOOLTIP_ID}, [${ATTR_API_WRAP}], [${ATTR_PICKER_ROW}], [${ATTR_USAGE_BLOCK}], [${ATTR_SETTINGS_QUOTA}]`))) {
        continue;
      }
      scheduleEnhancements();
      return;
    }
  });
  var onGlobalPointerDown = (e) => {
    if (!activeEffortPopover) return;
    const target = e.target;
    if (target instanceof Node && (activeEffortPopover.contains(target) || activeEffortAnchor?.contains(target))) {
      return;
    }
    closeEffortPopoverImmediate();
  };
  var onGlobalKeyDown = (e) => {
    if (e.key === "Escape") closeEffortPopoverImmediate();
  };
  var bodyMountTimer = null;
  var clickFollowupTimer = null;
  var observersMounted = false;
  var observingBody = false;
  var onGlobalUiTrigger = () => {
    if (disposed) return;
    scheduleEnhancements();
    if (clickFollowupTimer) clearTimeout(clickFollowupTimer);
    clickFollowupTimer = setTimeout(() => {
      clickFollowupTimer = null;
      if (!disposed) runAllEnhancements();
    }, 90);
  };
  function mountUiObservers() {
    if (disposed || typeof document === "undefined") return;
    const target = document.body || document.documentElement;
    if (!target) {
      if (!bodyMountTimer) {
        bodyMountTimer = setTimeout(() => {
          bodyMountTimer = null;
          mountUiObservers();
        }, 25);
      }
      return;
    }
    if (!observersMounted) {
      observersMounted = true;
      document.addEventListener("pointerdown", onGlobalPointerDown, true);
      document.addEventListener("pointerup", onGlobalUiTrigger, true);
      document.addEventListener("click", onGlobalUiTrigger, true);
      document.addEventListener("keydown", onGlobalKeyDown, true);
      window.addEventListener("blur", closeEffortPopoverImmediate);
    }
    if (document.body && !observingBody) {
      observer.disconnect();
      observer.observe(document.body, { childList: true, subtree: true });
      observingBody = true;
      if (bodyMountTimer) {
        clearTimeout(bodyMountTimer);
        bodyMountTimer = null;
      }
    } else if (!observingBody) {
      observer.disconnect();
      observer.observe(target, { childList: true, subtree: true });
      if (!bodyMountTimer) {
        bodyMountTimer = setTimeout(() => {
          bodyMountTimer = null;
          mountUiObservers();
        }, 25);
      }
    }
    scheduleEnhancements();
  }
  if (typeof document !== "undefined") {
    if (!document.body) {
      document.addEventListener("DOMContentLoaded", mountUiObservers, { once: true });
    }
    mountUiObservers();
  }
  plugin.onDispose(() => {
    disposed = true;
    if (typeof globalThis === "object" && globalThis) {
      delete globalThis.__amdAiProvidersActive;
    }
    if (rafId && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
    if (noticeTimer) clearTimeout(noticeTimer);
    if (bodyMountTimer) clearTimeout(bodyMountTimer);
    if (clickFollowupTimer) clearTimeout(clickFollowupTimer);
    observer.disconnect();
    document.removeEventListener("DOMContentLoaded", mountUiObservers);
    document.removeEventListener("pointerdown", onGlobalPointerDown, true);
    document.removeEventListener("pointerup", onGlobalUiTrigger, true);
    document.removeEventListener("click", onGlobalUiTrigger, true);
    document.removeEventListener("keydown", onGlobalKeyDown, true);
    window.removeEventListener("blur", closeEffortPopoverImmediate);
    closeEffortPopoverImmediate();
    noticeEl?.remove();
    noticeEl = null;
    consoleSectionHandle?.dispose?.();
    removeStyles();
    document.querySelectorAll(`[${ATTR_API_WRAP}], [${ATTR_PICKER_ROW}], [${ATTR_PICKER_GROUP}], [${ATTR_USAGE_BLOCK}], [${ATTR_SETTINGS_QUOTA}], [${ATTR_TRIGGER_ICON}], [${ATTR_TRIGGER_EFFORT}]`).forEach((n) => n.remove());
    document.querySelectorAll(`[${ATTR_HIDDEN_NATIVE}]`).forEach((n) => {
      n.removeAttribute(ATTR_HIDDEN_NATIVE);
      n.style.removeProperty("display");
    });
    document.querySelectorAll(`[${ATTR_USAGE_HIDE_UPSELL}]`).forEach((n) => {
      n.removeAttribute(ATTR_USAGE_HIDE_UPSELL);
    });
  });
  plugin.onDispose(
    gemini.onStatusChanged((status) => {
      if (status?.continuityNotice && status.continuityNotice.at > lastContinuityNoticeAt) {
        lastContinuityNoticeAt = status.continuityNotice.at;
        showSubtleNotice(status.continuityNotice.text);
      }
      consoleSectionHandle?.refresh();
      scheduleEnhancements();
    })
  );
  plugin.onDispose(plugin.settings.onChange(() => void pushGlobalPrefs()));
  void pushGlobalPrefs();
})();
