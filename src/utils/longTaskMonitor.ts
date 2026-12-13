/**
 * Frontend Main-Thread Long Task Monitor (> 50 ms) — GPUI Frame Budget Standard.
 *
 * Uses PerformanceObserver('longtask') with a bounded ring buffer (max 100 entries)
 * and throttled warning forwarding to backend diagnostics log (never spams IPC).
 */
import { captureMessage } from './errorReporter';

export interface LongTaskRecord {
  id: number;
  atMs: number;
  durationMs: number;
  name: string;
  page: string;
}

const LONG_TASK_THRESHOLD_MS = 50;
const RING_CAPACITY = 100;
const LOG_THROTTLE_MS = 5_000;

let installed = false;
let observer: PerformanceObserver | null = null;
let nextId = 1;
let lastLogSentAt = 0;
let totalCount = 0;
let maxDurationMs = 0;
const records: LongTaskRecord[] = [];
const listeners = new Set<() => void>();

function currentActivePage(): string {
  try {
    return localStorage.getItem('agtools.active_page') || window.location.pathname || 'main';
  } catch {
    return 'main';
  }
}

function notifyListeners(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors.
    }
  }
}

export function installLongTaskMonitor(): () => void {
  if (installed || typeof window === 'undefined' || typeof PerformanceObserver === 'undefined') {
    return () => {};
  }
  const supported = PerformanceObserver.supportedEntryTypes;
  if (!Array.isArray(supported) || !supported.includes('longtask')) {
    return () => {};
  }

  installed = true;
  try {
    observer = new PerformanceObserver((list) => {
      let added = false;
      const entries = list.getEntries();
      for (const entry of entries) {
        const durationMs = Math.round(entry.duration * 10) / 10;
        if (durationMs < LONG_TASK_THRESHOLD_MS) continue;
        totalCount += 1;
        if (durationMs > maxDurationMs) maxDurationMs = durationMs;

        const nowMs = Date.now();
        const page = currentActivePage();
        const item: LongTaskRecord = {
          id: nextId++,
          atMs: nowMs,
          durationMs,
          name: entry.name || 'self',
          page,
        };
        if (records.length >= RING_CAPACITY) {
          records.shift();
        }
        records.push(item);
        added = true;

        if (nowMs - lastLogSentAt >= LOG_THROTTLE_MS) {
          lastLogSentAt = nowMs;
          captureMessage(
            `[Perf][LongTask] Main thread blocked ${durationMs.toFixed(1)}ms on page=${page}`,
            'warning',
            {
              source: 'long_task_monitor',
              phase: 'runtime',
              durationMs,
              entryName: item.name,
              page,
              totalCount,
            },
          );
        }
      }
      if (added) notifyListeners();
    });
    observer.observe({ type: 'longtask', buffered: true });
  } catch {
    installed = false;
    observer = null;
  }

  return () => {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    installed = false;
  };
}

export function getLongTaskSnapshot(): {
  supported: boolean;
  totalCount: number;
  maxDurationMs: number;
  recent: LongTaskRecord[];
} {
  const supported =
    typeof PerformanceObserver !== 'undefined' &&
    Array.isArray(PerformanceObserver.supportedEntryTypes) &&
    PerformanceObserver.supportedEntryTypes.includes('longtask');
  return {
    supported,
    totalCount,
    maxDurationMs,
    recent: [...records].reverse(),
  };
}

export function resetLongTaskStats(): void {
  records.length = 0;
  totalCount = 0;
  maxDurationMs = 0;
  notifyListeners();
}

export function subscribeLongTasks(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
