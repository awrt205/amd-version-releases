/**
 * AMD+ GPU Performance Mode & Window-Idle Animation Controller (GPUI Standard).
 *
 * - Default mode: `optimized` (`html[data-perf="optimized"]`).
 * - Rollback mode: `full` (`html[data-perf="full"]`) — restores 100% original visual effects.
 * - Automatically sets `html[data-window-idle="true"]` when the window is hidden/minimized
 *   or unfocused for >15s so infinite CSS animations pause at 0% GPU cost.
 * - Uses a single shared IntersectionObserver to tag offscreen animated elements with
 *   `data-offscreen="true"` (zero MutationObserver DOM scans).
 */
import {
  readDurableUiSetting,
  saveDurableUiSetting,
  UI_PERF_MODE_STORAGE_KEY,
} from './durableUiSettings';
import {
  isMainWindowContentVisible,
  subscribeMainWindowContentVisibility,
} from './mainWindowContentVisibility';

export type UiPerfMode = 'optimized' | 'full';

const PERF_ATTR = 'data-perf';
const WINDOW_IDLE_ATTR = 'data-window-idle';
const BLUR_IDLE_DELAY_MS = 15_000;

let runtimeInstalled = false;
let blurTimer: number | null = null;
let offscreenObserver: IntersectionObserver | null = null;
const observedElements = new WeakSet<Element>();

export function normalizeUiPerfMode(value: string | null | undefined): UiPerfMode {
  return value === 'full' ? 'full' : 'optimized';
}

export function getUiPerfMode(): UiPerfMode {
  return normalizeUiPerfMode(readDurableUiSetting(UI_PERF_MODE_STORAGE_KEY));
}

export function applyUiPerfMode(mode: UiPerfMode): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const normalized = normalizeUiPerfMode(mode);
  if (document.documentElement.getAttribute(PERF_ATTR) !== normalized) {
    document.documentElement.setAttribute(PERF_ATTR, normalized);
  }
}

export function setUiPerfMode(mode: UiPerfMode): void {
  const normalized = normalizeUiPerfMode(mode);
  applyUiPerfMode(normalized);
  saveDurableUiSetting(UI_PERF_MODE_STORAGE_KEY, normalized);
}

function setWindowIdle(idle: boolean): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  if (idle) {
    if (document.documentElement.getAttribute(WINDOW_IDLE_ATTR) !== 'true') {
      document.documentElement.setAttribute(WINDOW_IDLE_ATTR, 'true');
    }
  } else if (document.documentElement.hasAttribute(WINDOW_IDLE_ATTR)) {
    document.documentElement.removeAttribute(WINDOW_IDLE_ATTR);
  }
}

function clearBlurTimer(): void {
  if (blurTimer !== null) {
    window.clearTimeout(blurTimer);
    blurTimer = null;
  }
}

/** Native title-bar actions may not focus the WebView. */
export function markWindowInteractive(): void {
  clearBlurTimer();
  setWindowIdle(false);
}

function ensureOffscreenObserver(): IntersectionObserver | null {
  if (offscreenObserver) return offscreenObserver;
  if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
    return null;
  }
  offscreenObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        if (entry.isIntersecting) {
          if (el.hasAttribute('data-offscreen')) {
            el.removeAttribute('data-offscreen');
          }
        } else if (el.getAttribute('data-offscreen') !== 'true') {
          el.setAttribute('data-offscreen', 'true');
        }
      }
    },
    { rootMargin: '120px 0px' },
  );
  return offscreenObserver;
}

/** Register an element with continuous CSS animations so it pauses when scrolled offscreen. */
export function observeAnimatedOffscreen(element: Element | null | undefined): () => void {
  if (!element) return () => {};
  const io = ensureOffscreenObserver();
  if (!io) return () => {};
  if (!observedElements.has(element)) {
    observedElements.add(element);
    io.observe(element);
  }
  return () => {
    io.unobserve(element);
    observedElements.delete(element);
    element.removeAttribute('data-offscreen');
  };
}

export function installUiPerfRuntime(): () => void {
  applyUiPerfMode(getUiPerfMode());
  if (runtimeInstalled || typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }
  runtimeInstalled = true;

  const syncVisibility = (visible: boolean) => {
    if (!visible) {
      clearBlurTimer();
      setWindowIdle(true);
    } else if (document.hasFocus()) {
      clearBlurTimer();
      setWindowIdle(false);
    }
  };

  const handleBlur = () => {
    clearBlurTimer();
    blurTimer = window.setTimeout(() => {
      blurTimer = null;
      if (!document.hasFocus() || !isMainWindowContentVisible()) {
        setWindowIdle(true);
      }
    }, BLUR_IDLE_DELAY_MS);
  };

  const handleFocus = () => {
    clearBlurTimer();
    if (isMainWindowContentVisible()) {
      setWindowIdle(false);
    }
  };

  const handlePrefChanged = (event: Event) => {
    const detail = (event as CustomEvent<string | null>).detail;
    applyUiPerfMode(normalizeUiPerfMode(detail ?? getUiPerfMode()));
  };

  const unsubVis = subscribeMainWindowContentVisibility(syncVisibility);
  window.addEventListener('blur', handleBlur);
  window.addEventListener('focus', handleFocus);
  window.addEventListener('agtools:ui-perf-mode-changed', handlePrefChanged);
  syncVisibility(isMainWindowContentVisible());

  return () => {
    clearBlurTimer();
    unsubVis();
    window.removeEventListener('blur', handleBlur);
    window.removeEventListener('focus', handleFocus);
    window.removeEventListener('agtools:ui-perf-mode-changed', handlePrefChanged);
    offscreenObserver?.disconnect();
    offscreenObserver = null;
    runtimeInstalled = false;
  };
}
