import { reloadSideNavPreferences } from './stores/useSideNavLayoutStore';
import { reloadUiTimeDisplayPreference } from './stores/useUiConfigStore';
import { installTauriEventCleanupGuard, subscribeTauriEvent } from "./utils/tauriEventListener";
import React from "react";
import ReactDOM from "react-dom/client";
import { initI18n, preloadRemainingLocaleChunksInIdle } from "./i18n";
import { AppRuntimeGuard } from "./components/AppRuntimeGuard";
import { CodexProxyEngineProvider } from "./components/codex/CodexProxyEngineProvider";
import {
  captureError,
  initErrorReporter,
  markFrontendReady,
  recordFrontendStage,
} from "./utils/errorReporter";
import { installBootThemeMemory, setBootSplashStage } from "./utils/bootSplash";
import { applyPlatformLayoutSnapshot, hydrateUiPreferences } from "./utils/uiPreferences";
import { applyDurableUiSnapshot, hydrateDurableUiSettings } from "./utils/durableUiSettings";
import { installAppScrollbars } from './utils/appScrollbars';
import { installAmdTooltipEngine } from './utils/amdTooltipEngine';
import { installDisableInputAutofill } from './utils/disableInputAutofill';
import { installInlineNoticeBridge, scanInlineNoticesOnce } from './utils/inlineNoticeBridge';
import { installLongTaskMonitor } from './utils/longTaskMonitor';
import { installUiPerfRuntime } from './utils/uiPerfMode';
import './styles/scrollbars.css';
import './styles/amd-overrides.css';
import './styles/amd-tooltips.css';
import './styles/icon-colors.css';
import './styles/perf-mode.css';

function installNoTooltipAndNoAutoFocusGuard(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return;
  }

  let lastUserPointerTarget: EventTarget | null = null;
  let lastUserPointerTime = 0;

  const trackPointer = (event: Event) => {
    lastUserPointerTarget = event.target;
    lastUserPointerTime = Date.now();
  };
  window.addEventListener('pointerdown', trackPointer, true);
  window.addEventListener('mousedown', trackPointer, true);
  window.addEventListener('touchstart', trackPointer, true);

  const originalFocus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions) {
    if (
      this instanceof HTMLInputElement ||
      this instanceof HTMLTextAreaElement
    ) {
      const recentClick = Date.now() - lastUserPointerTime < 300;
      const clickedSelf =
        recentClick &&
        lastUserPointerTarget instanceof Node &&
        (lastUserPointerTarget === this || this.contains(lastUserPointerTarget));
      if (!clickedSelf) {
        return;
      }
    }
    return originalFocus.call(this, options);
  };

  // One-time initial cleanup only (no document-wide MutationObserver scanning every React commit)
  if (document.documentElement) {
    document.documentElement.querySelectorAll('[autofocus]').forEach((el) => {
      el.removeAttribute('autofocus');
    });
  }
}

function installContextMenuAndDevToolsLock(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  const blockContextMenu = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener('contextmenu', blockContextMenu, true);
  document.addEventListener('contextmenu', blockContextMenu, true);

  const blockDevToolsShortcuts = (event: KeyboardEvent) => {
    const key = (event.key || '').toLowerCase();
    const isF12 = key === 'f12' || event.keyCode === 123;
    const hasModifier = event.ctrlKey || event.metaKey;
    const isDevToolsCombo =
      (event.ctrlKey && event.shiftKey && (key === 'i' || key === 'j' || key === 'c')) ||
      (event.metaKey && event.altKey && (key === 'i' || key === 'j' || key === 'c')) ||
      (hasModifier && key === 'u');

    if (isF12 || isDevToolsCombo) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  window.addEventListener('keydown', blockDevToolsShortcuts, true);
  document.addEventListener('keydown', blockDevToolsShortcuts, true);
}

function installGlobalNoSpellcheckGuard(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return;
  }

  const disableOnElement = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return;
    const editable = target.matches('input, textarea, [contenteditable]')
      ? target
      : target.closest<HTMLElement>('input, textarea, [contenteditable="true"], [contenteditable=""]');
    if (!editable) return;
    if (editable.spellcheck !== false) editable.spellcheck = false;
    if (editable.getAttribute('spellcheck') !== 'false') {
      editable.setAttribute('spellcheck', 'false');
    }
    if (editable instanceof HTMLInputElement || editable instanceof HTMLTextAreaElement) {
      if (editable.getAttribute('autocorrect') !== 'off') {
        editable.setAttribute('autocorrect', 'off');
      }
      if (editable.getAttribute('autocapitalize') !== 'off') {
        editable.setAttribute('autocapitalize', 'off');
      }
    }
  };

  if (document.documentElement) {
    document.documentElement.spellcheck = false;
    document.documentElement.setAttribute('spellcheck', 'false');
  }
  if (document.body) {
    document.body.spellcheck = false;
    document.body.setAttribute('spellcheck', 'false');
    document.body
      .querySelectorAll('input, textarea, [contenteditable]')
      .forEach((node) => disableOnElement(node));
  }

  document.addEventListener('focusin', (e) => disableOnElement(e.target), true);
  document.addEventListener('pointerdown', (e) => disableOnElement(e.target), true);
  document.addEventListener('compositionstart', (e) => disableOnElement(e.target), true);
}

installGlobalNoSpellcheckGuard();
installNoTooltipAndNoAutoFocusGuard();
installAmdTooltipEngine();
installDisableInputAutofill();
installInlineNoticeBridge();
installBootThemeMemory();
installUiPerfRuntime();
installContextMenuAndDevToolsLock();

initErrorReporter();
installLongTaskMonitor();
recordFrontendStage("script_loaded");
setBootSplashStage("script_loaded");

void (async () => {
  const [{ default: App }] = await Promise.all([import("./App"), initI18n()]);

  const rootElement = document.getElementById("root");
  if (!rootElement) {
    throw new Error("Root element not found");
  }

  recordFrontendStage("react_mount_start");
  installTauriEventCleanupGuard();
  const disposeScrollbars = installAppScrollbars();
  import.meta.hot?.dispose(disposeScrollbars);
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <AppRuntimeGuard>
        <CodexProxyEngineProvider><App /></CodexProxyEngineProvider>
      </AppRuntimeGuard>
    </React.StrictMode>,
  );

  window.requestAnimationFrame(() => {
    setBootSplashStage("react_mounted");
    markFrontendReady("react_mounted");
    scanInlineNoticesOnce();
    preloadRemainingLocaleChunksInIdle();
  });
  // Durable preferences hydrate in the background; never block the first render.
  void hydrateUiPreferences();
  subscribeTauriEvent<Parameters<typeof applyDurableUiSnapshot>[0]>('ui-preferences:updated', event => {
    applyDurableUiSnapshot(event.payload);
    applyPlatformLayoutSnapshot(event.payload);
  });
  window.addEventListener('agtools:ui-time-display-changed', reloadUiTimeDisplayPreference);
  window.addEventListener('agtools:side-nav-preferences-changed', reloadSideNavPreferences);
  void hydrateDurableUiSettings().catch(error => console.warn('[UI preferences]', error));
})().catch(error => {
  window.dispatchEvent(new Event("amdpit:boot-failed"));
  captureError(error, { source: "frontend_boot", phase: "startup" });
});
