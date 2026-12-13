import i18n from '../i18n';
import { useAppDialogStore, type AppDialogKind } from '../stores/useAppDialogStore';
import { toast } from './toast';

/**
 * Tùy chọn tương thích với `confirm`/`ask`/`message` của `@tauri-apps/plugin-dialog`
 * để thay thế 1-1 (các trường thừa như `okLabel` được map sang nhãn nút).
 */
export interface AppDialogOptions {
  title?: string;
  kind?: AppDialogKind | 'warn' | string;
  okLabel?: string;
  cancelLabel?: string;
}

let nextDialogId = 1;

function normalizeKind(kind: AppDialogOptions['kind'], fallback: AppDialogKind): AppDialogKind {
  switch (kind) {
    case 'info':
    case 'warning':
    case 'danger':
    case 'success':
    case 'error':
      return kind;
    case 'warn':
      return 'warning';
    default:
      return fallback;
  }
}

function normalizeOptions(options?: AppDialogOptions | string): AppDialogOptions {
  if (typeof options === 'string') return { title: options };
  return options ?? {};
}

function translate(key: string, fallback: string): string {
  try {
    const value = i18n.t(key, fallback);
    return typeof value === 'string' && value ? value : fallback;
  } catch {
    return fallback;
  }
}

function openDialog(
  mode: 'confirm' | 'alert',
  message: string,
  rawOptions: AppDialogOptions | string | undefined,
  fallbackKind: AppDialogKind,
): Promise<boolean> {
  const options = normalizeOptions(rawOptions);
  return new Promise<boolean>((resolve) => {
    useAppDialogStore.getState().push({
      id: nextDialogId++,
      mode,
      title: options.title || (mode === 'confirm'
        ? translate('common.confirm', 'Xác nhận')
        : translate('common.notice', 'Thông báo')),
      message: String(message ?? ''),
      kind: normalizeKind(options.kind, fallbackKind),
      okLabel: options.okLabel,
      cancelLabel: options.cancelLabel,
      resolve,
    });
  });
}

/** Hộp thoại xác nhận trong app (đồng bộ font/giao diện). Trả `true` khi người dùng đồng ý. */
export function appConfirm(message: string, options?: AppDialogOptions | string): Promise<boolean> {
  return openDialog('confirm', message, options, 'warning');
}

/** Thông báo dạng toast góc phải (tự ẩn sau 2 giây), thay cho hộp thoại OK. */
export async function appAlert(message: string, options?: AppDialogOptions | string): Promise<void> {
  const resolved = typeof options === 'string' ? { title: options } : (options ?? {});
  const kind = normalizeKind(resolved.kind, 'info');
  const toastKind = kind === 'danger' ? 'error' : kind;
  toast.show(toastKind, message, resolved.title ? { title: resolved.title } : undefined);
}
