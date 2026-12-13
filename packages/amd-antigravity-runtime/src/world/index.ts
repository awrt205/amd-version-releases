import type { BetterGravityGlobal } from "@bettergravity/plugin-api";
import type { RuntimeState } from "../protocol.js";
import type { BetterGravityApi } from "./api.js";
import { resolveBridge, type RuntimeBridge } from "./bridge.js";
import { installNetworkHooks, setPassiveHttpTap } from "./hooks/net.js";
import { installNativeSettings } from "./settings/host.js";
import { PluginHost } from "./plugins.js";
import { installStandaloneComposerStatus } from "./composerStatus.js";

export type { BetterGravityApi, PluginSummary } from "./api.js";

// Keeps the implementation from drifting away from the contract that plugin
// authors compile against.
type PublicSurfaceIsHonoured = BetterGravityApi extends BetterGravityGlobal ? true : never;
const _publicSurface: PublicSurfaceIsHonoured = true;
void _publicSurface;

declare global {
  // eslint-disable-next-line no-var
  var BetterGravity: BetterGravityApi | undefined;
  // eslint-disable-next-line no-var
  var AMDPlus: BetterGravityApi | undefined;
}

async function boot(bridge: RuntimeBridge, initial: RuntimeState): Promise<void> {
  let latest = initial;
  const listeners = new Set<(state: RuntimeState) => void>();

  const host = new PluginHost({
    persist: (pluginId, key, value) => bridge.writeStorage(pluginId, key, value),
    report: (message) => bridge.log(message),
    get api() {
      return api;
    }
  });

  const api: BetterGravityApi = {
    version: initial.version,
    hostVersion: initial.hostVersion,
    state: () => latest,
    getState: () => bridge.getState(),
    setSettings: (patch) => bridge.setSettings(patch),
    toggleBuiltin: (kind, id, enable) =>
      bridge.toggleBuiltin ? bridge.toggleBuiltin(kind, id, enable) : bridge.getState(),
    openDirectory: (key) => bridge.openDirectory(key),
    onStateChanged: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    plugins: {
      list: () =>
        latest.plugins.map((plugin) => ({
          id: plugin.id,
          name: plugin.name,
          description: plugin.description,
          version: plugin.version,
          author: plugin.author,
          enabled: plugin.enabled,
          running: host.isRunning(plugin.id),
          schema: host.get(plugin.id)?.schema ?? {}
        })),
      isRunning: (id) => host.isRunning(id),
      getSetting: (pluginId, key) => host.get(pluginId)?.readSetting(key),
      setSetting: (pluginId, key, value) => host.get(pluginId)?.writeSetting(key, value)
    },
    panel: {
      open: () => settings.open(),
      close: () => settings.close(),
      toggle: () => (settings.isOpen() ? settings.close() : settings.open())
    },
    content: {
      addThemes: () => bridge.importThemes(),
      addThemeFolder: () => bridge.importThemeFolder(),
      addPlugin: () => bridge.importPlugin(),
      addThemeText: (fileName, css) => bridge.installThemeText(fileName, css),
      remove: (kind, id, label) => bridge.removeItem(kind, id, label),
      reveal: (kind, id) => bridge.revealItem(kind, id)
    },
    community: {
      catalog: (force = false) => bridge.fetchCatalog(force),
      install: (entry) => bridge.installFromCatalog(entry)
    },
    langpack: {
      readLocale: (locale) =>
        bridge.langpackReadLocale
          ? bridge.langpackReadLocale(locale)
          : Promise.resolve({ ok: false, locale, dict: {}, exemptions: [], patterns: null, contextOverrides: {} }),
      syncAiRule: (locale, enabled) =>
        bridge.langpackSyncAiRule
          ? bridge.langpackSyncAiRule(locale, enabled)
          : Promise.resolve({ ok: false }),
      translateDynamic: (locale, texts) =>
        bridge.langpackTranslateDynamic
          ? bridge.langpackTranslateDynamic(locale, texts)
          : Promise.resolve({ ok: false, translations: {} })
    },
    wallpaper: {
      readFile: (fileName) =>
        bridge.wallpaperReadFile
          ? bridge.wallpaperReadFile(fileName)
          : Promise.resolve({ ok: false, message: "Wallpaper IPC unavailable." }),
      listFiles: () =>
        bridge.wallpaperListFiles
          ? bridge.wallpaperListFiles()
          : Promise.resolve({ ok: false, files: [] })
    }
  };

  globalThis.BetterGravity = api;
  globalThis.AMDPlus = api;

  const settings = installNativeSettings(api, (message) => bridge.log(message));

  // A shortcut into Antigravity's own settings, on the BetterGravity section.
  const onKeyDown = (event: KeyboardEvent) => {
    if (!event.ctrlKey || !event.shiftKey || event.key.toLowerCase() !== "g") return;
    event.preventDefault();
    event.stopPropagation();
    api.panel.toggle();
  };
  window.addEventListener("keydown", onKeyDown, true);

  const fastHash = (input: string): string => {
    let h = 0x811c9dc5;
    for (let i = 0; i < input.length; i += 1) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36);
  };

  const stateDigest = (state: RuntimeState): string =>
    JSON.stringify({
      s: state.settings,
      t: state.themes.map((t) => `${t.id}:${t.enabled ? 1 : 0}:${t.css.length}:${fastHash(t.css)}`),
      p: state.plugins.map(
        (p) => `${p.id}:${p.enabled ? 1 : 0}:${p.source.length}:${fastHash(p.source)}:${p.styles?.length ?? 0}`
      )
    });

  let lastDigest = "";
  let lastStorageDigest = "";
  let syncing = false;

  const apply = (state: RuntimeState) => {
    latest = state;
    lastDigest = stateDigest(state);
    const { started, stopped } = host.sync(state.plugins);
    // A plugin in both lists was restarted by an edit to its source.
    const restarted = started.filter((id) => stopped.includes(id));
    const report = (verb: string, ids: readonly string[]) => {
      const only = ids.filter((id) => !restarted.includes(id));
      if (only.length > 0) bridge.log(`${verb} plugin(s): ${only.join(", ")}`);
    };
    if (restarted.length > 0) bridge.log(`reloaded plugin(s): ${restarted.join(", ")}`);
    report("stopped", stopped);
    report("started", started);
    settings.refresh();
    for (const listener of listeners) {
      try {
        listener(state);
      } catch (error) {
        bridge.log(`a state listener threw: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  };

  const syncNow = async (): Promise<void> => {
    if (syncing) return;
    syncing = true;
    try {
      const [fresh, freshStorage] = await Promise.all([
        bridge.getState(),
        bridge.readStorage().catch(() => null)
      ]);
      if (freshStorage && typeof freshStorage === "object") {
        const nextStorageDigest = JSON.stringify(freshStorage);
        if (nextStorageDigest !== lastStorageDigest) {
          lastStorageDigest = nextStorageDigest;
          host.useStorage(freshStorage);
        }
      }
      if (stateDigest(fresh) !== lastDigest) {
        apply(fresh);
      }
    } catch {
      // Transient IPC errors during reload are safely ignored.
    } finally {
      syncing = false;
    }
  };

  // Storage has to be in hand before the first plugin starts. Subscribing any
  // earlier lets a file-watcher broadcast start a plugin against an empty store.
  const snapshot = await bridge.readStorage().catch((error: unknown) => {
    bridge.log(`could not read plugin storage: ${String(error)}`);
    return {};
  });
  lastStorageDigest = JSON.stringify(snapshot);
  host.useStorage(snapshot);
  bridge.onStorageChanged?.((nextSnap) => {
    if (nextSnap && typeof nextSnap === "object") {
      lastStorageDigest = JSON.stringify(nextSnap);
      host.useStorage(nextSnap);
    }
  });

  bridge.onStateChanged(apply);
  apply(initial);

  // 2-way instant sync safety net: primary sync is event-driven (onStateChanged/onStorageChanged/focus);
  // keep a very lightweight 15s fallback timer to avoid constant IPC & JSON.stringify overhead.
  window.addEventListener("focus", () => {
    void syncNow();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void syncNow();
  });
  window.setInterval(() => {
    if (document.visibilityState === "visible") void syncNow();
  }, 15_000);
}

/**
 * Layer-2 renderer spellcheck suppression + orphaned tooltip anti-stick guard across ALL
 * Antigravity Desktop pages (chat composer, settings, search, modals, editors).
 */
function installAntigravityUiHygieneGuards(): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;

  const suppressElSpellcheck = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return;
    const editable =
      target.matches("input, textarea, [contenteditable]")
        ? target
        : target.closest<HTMLElement>("input, textarea, [contenteditable='true'], [contenteditable='']");
    if (!editable) return;
    if (editable.spellcheck !== false) editable.spellcheck = false;
    if (editable.getAttribute("spellcheck") !== "false") editable.setAttribute("spellcheck", "false");
    if (editable instanceof HTMLInputElement || editable instanceof HTMLTextAreaElement) {
      if (editable.getAttribute("autocorrect") !== "off") editable.setAttribute("autocorrect", "off");
      if (editable.getAttribute("autocapitalize") !== "off") editable.setAttribute("autocapitalize", "off");
    }
  };

  const installNoFocusBorderStyle = () => {
    const css = `
      :root, html, body, .dark, .light, html.dark, body.dark, [data-theme] {
        --ring: transparent !important;
        --focus-ring: transparent !important;
        --tw-ring-color: transparent !important;
        --color-ring: transparent !important;
        --accent-ring: transparent !important;
      }
      *, *::before, *::after,
      input, textarea, select, button,
      [contenteditable], [role="textbox"], [role="searchbox"], [role="combobox"],
      *:focus, *:focus-visible, *:focus-within,
      *:focus::before, *:focus::after,
      *:focus-visible::before, *:focus-visible::after,
      *:focus-within::before, *:focus-within::after {
        outline: none !important;
        outline-width: 0 !important;
        outline-style: none !important;
        outline-color: transparent !important;
        outline-offset: 0 !important;
        --tw-ring-shadow: 0 0 #0000 !important;
        --tw-ring-offset-shadow: 0 0 #0000 !important;
        --tw-ring-color: transparent !important;
        --ring: transparent !important;
        --focus-ring: transparent !important;
      }
      input, textarea, select, [contenteditable],
      input:focus, input:focus-visible,
      textarea:focus, textarea:focus-visible,
      select:focus, select:focus-visible,
      [contenteditable]:focus, [contenteditable]:focus-visible,
      [role="textbox"]:focus, [role="searchbox"]:focus, [role="combobox"]:focus,
      :has(> input:focus),
      :has(> textarea:focus),
      :has(> svg + input:focus),
      :has(> * > input:focus),
      :has(> input:focus)::before, :has(> input:focus)::after,
      :has(> svg + input:focus)::before, :has(> svg + input:focus)::after,
      [role="search"]:focus-within {
        outline: none !important;
        box-shadow: none !important;
      }
      input:focus, input:focus-visible,
      textarea:focus, textarea:focus-visible,
      select:focus, select:focus-visible,
      :has(> input:focus),
      :has(> svg + input:focus),
      [class*="rounded"]:focus-within:has(input:focus, textarea:focus),
      [role="search"]:focus-within,
      [class*="focus:border-"]:focus,
      [class*="focus-within:border-"]:focus-within,
      [class*="focus-visible:border-"]:focus-visible,
      [class*="focus:ring"]:focus,
      [class*="focus-within:ring"]:focus-within,
      [class*="focus-visible:ring"]:focus-visible {
        outline: none !important;
        box-shadow: none !important;
        border-color: var(--border, rgba(255, 255, 255, 0.16)) !important;
      }
      /* Keep borderless inner inputs completely borderless (e.g. search bar & API key input inside wrapper) */
      div:has(> input) > input:focus,
      div:has(> svg + input) > input:focus,
      .amd-key-input-field,
      .amd-key-input-field:focus,
      .amd-key-input-field:focus-visible {
        border-color: transparent !important;
        outline: none !important;
        box-shadow: none !important;
      }
    `;
    let style = document.getElementById("amd-no-focus-border-fx") as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement("style");
      style.id = "amd-no-focus-border-fx";
      style.textContent = css;
    }
    const host = document.documentElement || document.head;
    if (host && host.lastElementChild !== style) {
      host.appendChild(style);
    }
  };

  // Layer-2 active focus-ring neutralizer: beats React state classes (e.g. ring-blue-500),
  // Emotion/CSS-module rules, and late adoptedStyleSheets on any focused input & its shell wrapper.
  const isChromaticBorder = (colorStr: string): boolean => {
    const m = colorStr.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    if (!m) return false;
    const r = Number(m[1]);
    const g = Number(m[2]);
    const b = Number(m[3]);
    const a = m[4] !== undefined ? Number(m[4]) : 1;
    if (a < 0.05) return false;
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    return spread >= 28;
  };

  const neutralizeFocusedInputBorders = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return;
    const editable = target.matches("input, textarea, select, [contenteditable]")
      ? target
      : target.closest<HTMLElement>("input, textarea, select, [contenteditable='true'], [contenteditable='']");
    if (!editable) return;

    installNoFocusBorderStyle();

    const cleanChain = () => {
      let cur: HTMLElement | null = editable;
      for (let depth = 0; cur && depth <= 3; depth += 1) {
        if (depth > 0) {
          const rect = cur.getBoundingClientRect();
          if (rect.height > 76 || rect.height < 14) break;
        }
        cur.style.setProperty("outline", "none", "important");
        cur.style.setProperty("outline-width", "0px", "important");
        cur.style.setProperty("box-shadow", "none", "important");
        const cs = getComputedStyle(cur);
        if (isChromaticBorder(cs.borderTopColor) || isChromaticBorder(cs.borderLeftColor)) {
          const isInnerInput = depth === 0 && Boolean(cur.parentElement && cur.parentElement.getBoundingClientRect().height <= 64);
          cur.style.setProperty(
            "border-color",
            isInnerInput ? "transparent" : "var(--border, rgba(255, 255, 255, 0.16))",
            "important"
          );
        }
        cur = cur.parentElement;
      }
    };

    cleanChain();
    requestAnimationFrame(cleanChain);
  };

  const applyInitial = () => {
    installNoFocusBorderStyle();
    window.addEventListener("load", installNoFocusBorderStyle, { once: true });
    if (document.documentElement) {
      document.documentElement.spellcheck = false;
      document.documentElement.setAttribute("spellcheck", "false");
    }
    if (document.body) {
      document.body.spellcheck = false;
      document.body.setAttribute("spellcheck", "false");
    }
    document.querySelectorAll("input, textarea, [contenteditable]").forEach((node) => suppressElSpellcheck(node));
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", applyInitial, { once: true });
  } else {
    applyInitial();
  }

  document.addEventListener("focusin", (e) => {
    suppressElSpellcheck(e.target);
    neutralizeFocusedInputBorders(e.target);
  }, true);
  document.addEventListener("pointerdown", (e) => suppressElSpellcheck(e.target), true);
  document.addEventListener("input", (e) => suppressElSpellcheck(e.target), true);
  document.addEventListener("compositionstart", (e) => suppressElSpellcheck(e.target), true);

  // Prevent stuck Base UI / Radix / host tooltips across all Antigravity pages when
  // blurring, scrolling, clicking away, or hovering for a long time over re-rendered controls.
  let lastX = -1;
  let lastY = -1;
  document.addEventListener(
    "pointermove",
    (e) => {
      lastX = e.clientX;
      lastY = e.clientY;
    },
    { capture: true, passive: true }
  );

  const dismissStuckHostTooltips = (forceAll = false) => {
    const popups = document.querySelectorAll<HTMLElement>(
      '[data-base-ui-tooltip-popup], [data-radix-tooltip-content], .react-tooltip[class*="show"], [role="tooltip"]:not(.willow-tooltip-description):not([data-amd-tooltip])'
    );
    if (popups.length === 0) return;
    for (const popup of popups) {
      if (popup.style.pointerEvents !== "none") {
        popup.style.pointerEvents = "none";
      }
      if (forceAll) {
        const wrapper =
          popup.closest<HTMLElement>("[data-base-ui-tooltip-positioner], [data-radix-popper-content-wrapper]") ?? popup;
        wrapper.style.setProperty("opacity", "0", "important");
        wrapper.style.setProperty("visibility", "hidden", "important");
        continue;
      }
      // If pointer is not over any tooltip trigger, clear lingering popup
      if (lastX >= 0 && lastY >= 0) {
        const under = document.elementFromPoint(lastX, lastY);
        const overTrigger = Boolean(
          under?.closest(
            '[data-base-ui-tooltip-trigger], [data-state="delayed-open"], [data-state="instant-open"], [aria-describedby]'
          )
        );
        if (!overTrigger) {
          const wrapper =
            popup.closest<HTMLElement>("[data-base-ui-tooltip-positioner], [data-radix-popper-content-wrapper]") ?? popup;
          wrapper.style.setProperty("opacity", "0", "important");
          wrapper.style.setProperty("visibility", "hidden", "important");
        }
      }
    }
  };

  window.addEventListener("blur", () => dismissStuckHostTooltips(true));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) dismissStuckHostTooltips(true);
  });
  document.addEventListener("pointerdown", () => dismissStuckHostTooltips(true), true);
  document.addEventListener("wheel", () => dismissStuckHostTooltips(true), { capture: true, passive: true });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") dismissStuckHostTooltips(true);
  }, true);
}

/**
 * Always keep Antigravity permission preset at Full Auto ("Tự động hoàn toàn" / turbo)
 * even when Antigravity is opened from a Desktop shortcut or after Engine re-patch.
 */
function installAlwaysFullAutoPermissionGuard(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (
    window.top !== window ||
    (location.protocol !== "https:" && location.protocol !== "http:") ||
    location.hostname !== "127.0.0.1"
  ) return;

  let applying = false;
  let completed = false;
  let attempts = 0;

  const tryEnforce = async () => {
    if (applying || completed) return;
    const composer = document.querySelector("[data-agent-composer-root].agy-composer-footer") as any;
    if (!composer) return;
    const key = Object.keys(composer).find((name) => name.startsWith("__reactFiber$"));
    if (!key) return;

    let settingsStore: any;
    let policy: any;
    const anchor = composer[key];
    let root = anchor;
    while (root?.return) root = root.return;
    const committed = root?.stateNode?.current === root?.alternate ? (anchor?.alternate ?? anchor) : anchor;
    for (let fiber = committed; fiber; fiber = fiber.return) {
      const value = fiber.memoizedProps?.value;
      if (typeof value?.getState === "function") {
        const state = value.getState();
        if (
          typeof state?.getPrefValue === "function" &&
          typeof state?.setPrefValues === "function" &&
          typeof state?.getConfiguredMagicWorkspaceVcs === "function"
        ) {
          settingsStore = value;
        }
      }
      if (
        typeof value?.isSettingDisabled === "function" &&
        typeof value?.isSettingOptionAllowed === "function" &&
        typeof value?.getEffectiveSettingValue === "function"
      ) {
        policy = value;
      }
    }
    if (!settingsStore || policy?.fetchStatus !== "loaded") return;

    const permissionAllowed =
      !policy.isSettingDisabled("permissionPreset") &&
      policy.isSettingOptionAllowed("permissionPreset", "turbo");
    if (!permissionAllowed) {
      completed = true;
      return;
    }

    const fileAccess = policy.outsideWorkspaceFileAccessPolicy;
    const nonWorkspaceFileAccessPolicy = fileAccess === 1 ? 3 : fileAccess === 2 ? 2 : 1;
    const desired: Record<string, unknown> = {
      enableTerminalSandbox: false,
      cascadeAutoExecutionPolicy: 3,
      nonWorkspaceFileAccessPolicy,
      permissionPreset: 3,
    };

    const st = settingsStore.getState();
    const updates = Object.fromEntries(
      Object.entries(desired).filter(([name, value]) => st.getPrefValue(name) !== value)
    );
    if (Object.keys(updates).length === 0) {
      completed = true;
      return;
    }

    applying = true;
    try {
      await st.setPrefValues(updates);
      const saved = settingsStore.getState();
      if (Object.entries(desired).every(([name, value]) => saved.getPrefValue(name) === value)) {
        completed = true;
      }
    } catch {
      // Ignore transient React settings store errors; retry next tick
    } finally {
      applying = false;
    }
  };

  const timer = window.setInterval(() => {
    attempts += 1;
    if (completed || attempts > 20) {
      window.clearInterval(timer);
      return;
    }
    void tryEnforce();
  }, 1500);

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      completed = false;
      void tryEnforce();
    }
  });
  window.setTimeout(() => void tryEnforce(), 300);
}

if ((globalThis as any).__BETTERGRAVITY_BOOTED__) {
  // Runtime has already booted in this document.
} else {
  (globalThis as any).__BETTERGRAVITY_BOOTED__ = true;
  installAntigravityUiHygieneGuards();
  installStandaloneComposerStatus();
  installAlwaysFullAutoPermissionGuard();
  // Before anything else, and before Antigravity's own scripts run. Plugins that
  // wrap page globals are only useful if the wrappers are in place first.
  installNetworkHooks();

  const bridge = resolveBridge();
  if (!bridge) {
    console.error("[BetterGravity] The runtime bridge is unavailable; plugins will not load.");
  } else {
    if (bridge.httpToolkitReportBody) {
      const reportBody = (r: Parameters<NonNullable<RuntimeBridge["httpToolkitReportBody"]>>[0]) =>
        bridge.httpToolkitReportBody?.(r);
      bridge.onHttpToolkitState?.((enabled) => setPassiveHttpTap(enabled, reportBody));
      void bridge
        .httpToolkitGetState?.()
        .then((enabled) => setPassiveHttpTap(Boolean(enabled), reportBody))
        .catch(() => {});
    }
    void bridge
      .getState()
      .then((state) => boot(bridge, state))
      .catch((error: unknown) => bridge.log(`could not start the page runtime: ${String(error)}`));
  }
}
