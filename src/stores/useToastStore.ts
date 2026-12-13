import { create } from 'zustand';

export type ToastKind = 'success' | 'info' | 'warning' | 'error';

export interface ToastItem {
  id: number;
  kind: ToastKind;
  title?: string;
  message: string;
  /** Số lần thông báo giống hệt bị gộp lại (chống spam). */
  count: number;
  duration: number;
  /** Tăng mỗi lần gộp để thanh thời gian chạy lại từ đầu. */
  revision: number;
  createdAt: number;
}

export interface ToastOptions {
  title?: string;
  duration?: number;
}

/** Thời gian tự ẩn mặc định (ms). */
export const TOAST_DEFAULT_DURATION = 2000;
/** Số toast hiển thị cùng lúc tối đa; vượt quá sẽ đẩy toast cũ nhất ra. */
const MAX_VISIBLE = 4;
/** Cửa sổ gộp thông báo trùng (ms). */
const DEDUPE_WINDOW_MS = 4000;
/** Giới hạn tốc độ: tối đa N toast mới trong cửa sổ thời gian. */
const RATE_LIMIT_COUNT = 6;
const RATE_LIMIT_WINDOW_MS = 1500;
const MAX_MESSAGE_LENGTH = 400;

interface ToastState {
  toasts: ToastItem[];
  push: (kind: ToastKind, message: string, options?: ToastOptions) => void;
  dismiss: (id: number) => void;
  clear: () => void;
}

let nextToastId = 1;
const recentPushes: number[] = [];

function normalizeMessage(raw: string): string {
  const text = raw.replace(/^Error:\s*/i, '').trim();
  return text.length > MAX_MESSAGE_LENGTH ? `${text.slice(0, MAX_MESSAGE_LENGTH)}…` : text;
}

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  push: (kind, rawMessage, options) => {
    const message = normalizeMessage(String(rawMessage ?? ''));
    if (!message) return;
    const now = Date.now();
    const duration = Math.max(1200, options?.duration ?? TOAST_DEFAULT_DURATION);
    const title = options?.title?.trim() || undefined;

    // Gộp thông báo giống hệt đang hiển thị → tăng bộ đếm, chạy lại thời gian.
    const existing = get().toasts.find((toast) => toast.kind === kind
      && toast.message === message
      && toast.title === title
      && now - toast.createdAt < DEDUPE_WINDOW_MS + toast.duration);
    if (existing) {
      set((state) => ({
        toasts: state.toasts.map((toast) => (toast.id === existing.id
          ? { ...toast, count: toast.count + 1, revision: toast.revision + 1, createdAt: now }
          : toast)),
      }));
      return;
    }

    // Giới hạn tốc độ để tránh tràn thông báo (lỗi luôn được ưu tiên hiển thị).
    while (recentPushes.length && now - recentPushes[0] > RATE_LIMIT_WINDOW_MS) recentPushes.shift();
    if (recentPushes.length >= RATE_LIMIT_COUNT && kind !== 'error') return;
    recentPushes.push(now);

    const item: ToastItem = {
      id: nextToastId++,
      kind,
      title,
      message,
      count: 1,
      duration,
      revision: 0,
      createdAt: now,
    };
    set((state) => {
      const next = [...state.toasts, item];
      return { toasts: next.length > MAX_VISIBLE ? next.slice(next.length - MAX_VISIBLE) : next };
    });
  },
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
  clear: () => set({ toasts: [] }),
}));
