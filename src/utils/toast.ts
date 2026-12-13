import { useToastStore, type ToastKind, type ToastOptions } from '../stores/useToastStore';

function push(kind: ToastKind, message: unknown, options?: ToastOptions | string): void {
  const resolved = typeof options === 'string' ? { title: options } : options;
  const text = message instanceof Error ? message.message : String(message ?? '');
  useToastStore.getState().push(kind, text, resolved);
}

/** Thông báo toast góc phải, tự ẩn sau 2 giây, tự gộp thông báo trùng. */
export const toast = {
  success: (message: unknown, options?: ToastOptions | string) => push('success', message, options),
  info: (message: unknown, options?: ToastOptions | string) => push('info', message, options),
  warning: (message: unknown, options?: ToastOptions | string) => push('warning', message, options),
  error: (message: unknown, options?: ToastOptions | string) => push('error', message, options),
  show: (kind: ToastKind, message: unknown, options?: ToastOptions | string) => push(kind, message, options),
};

/** Ánh xạ các giá trị "tone/kind" đang dùng rải rác trong app sang loại toast. */
export function toastKindFromTone(tone: unknown, fallback: ToastKind = 'success'): ToastKind {
  switch (tone) {
    case 'success':
    case 'ok':
      return 'success';
    case 'error':
    case 'danger':
    case 'failed':
      return 'error';
    case 'warning':
    case 'warn':
      return 'warning';
    case 'info':
    case 'loading':
      return 'info';
    default:
      return fallback;
  }
}
