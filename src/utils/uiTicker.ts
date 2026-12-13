/**
 * Shared visibility-aware UI ticker (GPUI Standard).
 *
 * Consolidates scattered 1-second / multi-second UI-only `setInterval` timers onto
 * a single clock that automatically pauses when the main window is hidden or minimized
 * (`main-window-content-visibility` = false) and immediately syncs once upon returning.
 *
 * NOTE: Do NOT use this for functional scheduled tasks (quota auto-refresh, wakeup,
 * auto-backup) that must continue running while hidden.
 */
import {
  isMainWindowContentVisible,
  subscribeMainWindowContentVisibility,
} from './mainWindowContentVisibility';

type TickSubscriber = {
  intervalSec: number;
  lastRunTick: number;
  callback: (nowMs: number) => void;
};

const subscribers = new Set<TickSubscriber>();
let timerId: number | null = null;
let tickCounter = 0;
let unsubVisibility: (() => void) | null = null;
let visible = true;

function fireSubscribers(forceAll: boolean): void {
  const nowMs = Date.now();
  tickCounter += 1;
  for (const sub of Array.from(subscribers)) {
    if (forceAll || tickCounter - sub.lastRunTick >= sub.intervalSec) {
      sub.lastRunTick = tickCounter;
      try {
        sub.callback(nowMs);
      } catch {
        // Isolate subscriber exceptions so one bad UI listener cannot break others.
      }
    }
  }
}

function startClock(): void {
  if (timerId !== null || subscribers.size === 0 || !visible) return;
  timerId = window.setInterval(() => {
    if (!visible) {
      stopClock();
      return;
    }
    fireSubscribers(false);
  }, 1000);
}

function stopClock(): void {
  if (timerId !== null) {
    window.clearInterval(timerId);
    timerId = null;
  }
}

function ensureVisibilityBridge(): void {
  if (unsubVisibility !== null) return;
  visible = isMainWindowContentVisible();
  unsubVisibility = subscribeMainWindowContentVisibility((nextVisible) => {
    visible = nextVisible;
    if (visible) {
      if (subscribers.size > 0) {
        fireSubscribers(true);
        startClock();
      }
    } else {
      stopClock();
    }
  });
}

/**
 * Subscribe to the shared visibility-aware UI clock.
 * @param callback Called every `intervalSec` seconds while the window is visible.
 * @param intervalSec Integer interval in seconds (default 1, min 1).
 */
export function subscribeUiTick(
  callback: (nowMs: number) => void,
  intervalSec = 1,
): () => void {
  if (typeof window === 'undefined') return () => {};
  ensureVisibilityBridge();

  const entry: TickSubscriber = {
    intervalSec: Math.max(1, Math.floor(intervalSec)),
    lastRunTick: tickCounter,
    callback,
  };
  subscribers.add(entry);
  if (visible) {
    startClock();
  }

  return () => {
    subscribers.delete(entry);
    if (subscribers.size === 0) {
      stopClock();
    }
  };
}
