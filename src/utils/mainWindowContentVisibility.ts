import { listen, type UnlistenFn } from '@tauri-apps/api/event';

const MAIN_WINDOW_CONTENT_VISIBILITY_EVENT = 'main-window-content-visibility';

type VisibilityListener = (visible: boolean) => void;

const listeners = new Set<VisibilityListener>();
let nativeVisible = true;
let initialized = false;
let lastNotifiedVisible: boolean | null = null;
let unlistenNative: UnlistenFn | null = null;

function computeVisible(): boolean {
  if (typeof document === 'undefined') {
    return nativeVisible;
  }
  return !document.hidden && nativeVisible;
}

function notifyListeners() {
  const next = computeVisible();
  if (lastNotifiedVisible === next) {
    return;
  }
  lastNotifiedVisible = next;
  listeners.forEach((listener) => {
    try {
      listener(next);
    } catch {
      // Ignore individual subscriber errors.
    }
  });
}

function ensureInitialized() {
  if (initialized) return;
  initialized = true;
  lastNotifiedVisible = computeVisible();

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', notifyListeners);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', notifyListeners);
  }

  void listen<boolean>(MAIN_WINDOW_CONTENT_VISIBILITY_EVENT, (event) => {
    nativeVisible = Boolean(event.payload);
    notifyListeners();
  })
    .then((fn) => {
      unlistenNative = fn;
    })
    .catch(() => {
      // Fallback to document.hidden in non-Tauri preview environments.
    });
}

export function isMainWindowContentVisible(): boolean {
  ensureInitialized();
  return computeVisible();
}

export function subscribeMainWindowContentVisibility(
  listener: VisibilityListener,
): () => void {
  ensureInitialized();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && unlistenNative) {
      // Keep global bridge alive across component remounts; no teardown needed.
    }
  };
}
