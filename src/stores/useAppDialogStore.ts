import { create } from 'zustand';

export type AppDialogKind = 'info' | 'warning' | 'danger' | 'success' | 'error';

export interface AppDialogRequest {
  id: number;
  mode: 'confirm' | 'alert';
  title: string;
  message: string;
  kind: AppDialogKind;
  okLabel?: string;
  cancelLabel?: string;
  resolve: (value: boolean) => void;
}

interface AppDialogState {
  queue: AppDialogRequest[];
  push: (request: AppDialogRequest) => void;
  settle: (id: number, value: boolean) => void;
}

/**
 * Hàng đợi hộp thoại xác nhận/thông báo trong app (thay hộp thoại native của hệ điều hành).
 * Tách biệt với GlobalModal để không ghi đè modal đang mở.
 */
export const useAppDialogStore = create<AppDialogState>((set, get) => ({
  queue: [],
  push: (request) => set((state) => ({ queue: [...state.queue, request] })),
  settle: (id, value) => {
    const target = get().queue.find((item) => item.id === id);
    if (!target) return;
    set((state) => ({ queue: state.queue.filter((item) => item.id !== id) }));
    try {
      target.resolve(value);
    } catch (error) {
      console.error('AppDialog resolve error:', error);
    }
  },
}));
