import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { ToastKind } from '../stores/useToastStore';
import { progress } from '../stores/useProgressStore';
import { toast, toastKindFromTone } from '../utils/toast';

type ToastPayload = string | { text?: string; message?: string; tone?: unknown; kind?: unknown } | null | undefined | false;

let nextHookId = 1;

/**
 * Thay thế `useState` cho các trạng thái thông báo (notice / message / feedback):
 * - giá trị thường → bắn toast góc phải (tự ẩn 2s);
 * - giá trị có tone/kind `loading` → mở popup thanh tiến trình, tự đóng khi có kết quả tiếp theo
 *   (thành công/lỗi) hoặc khi trạng thái bị xóa / component bị gỡ.
 * Giá trị trả về luôn là giá trị ban đầu (rỗng) nên khung thông báo cũ trong trang không còn hiển thị.
 */
export function useToastState(
  initial: string,
  fallbackKind?: ToastKind,
): [string, Dispatch<SetStateAction<string>>];
export function useToastState<T extends ToastPayload>(
  initial: T,
  fallbackKind?: ToastKind,
): [T, Dispatch<SetStateAction<T>>];
export function useToastState<T extends ToastPayload>(
  initial: T,
  fallbackKind: ToastKind = 'success',
): [T, Dispatch<SetStateAction<T>>] {
  const initialRef = useRef(initial);
  const kindRef = useRef(fallbackKind);
  kindRef.current = fallbackKind;
  const progressKeyRef = useRef<string>('');
  if (!progressKeyRef.current) progressKeyRef.current = `toast-state-${nextHookId++}`;

  useEffect(() => {
    const key = progressKeyRef.current;
    return () => progress.hide(key);
  }, []);

  const dispatch = useCallback<Dispatch<SetStateAction<T>>>((action) => {
    const key = progressKeyRef.current;
    const value = typeof action === 'function'
      ? (action as (prev: T) => T)(initialRef.current)
      : action;
    if (!value) {
      progress.hide(key);
      return;
    }
    if (typeof value === 'string') {
      progress.hide(key);
      toast.show(kindRef.current, value);
      return;
    }
    if (typeof value === 'object') {
      const text = value.text ?? value.message ?? '';
      const tone = value.tone ?? value.kind;
      if (tone === 'loading') {
        if (text) progress.show(key, text);
        return;
      }
      progress.hide(key);
      if (!text) return;
      toast.show(toastKindFromTone(tone, kindRef.current), text);
    }
  }, []);

  return [initialRef.current, dispatch];
}
