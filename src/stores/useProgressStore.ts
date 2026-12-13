import { create } from 'zustand';

export interface ProgressEntry {
  key: string;
  text: string;
  /** 0–100; bỏ trống = tiến trình không xác định (thanh chạy liên tục). */
  percent?: number;
  startedAt: number;
}

interface ProgressState {
  entries: ProgressEntry[];
  show: (key: string, text: string, percent?: number) => void;
  hide: (key: string) => void;
}

/** Popup tiến trình cho các thao tác "Đang …" — tự ẩn khi tác vụ kết thúc. */
export const useProgressStore = create<ProgressState>((set) => ({
  entries: [],
  show: (key, text, percent) => set((state) => {
    const clean = text.trim();
    if (!clean) return state;
    const existing = state.entries.find((entry) => entry.key === key);
    if (existing) {
      if (existing.text === clean && existing.percent === percent) return state;
      return {
        entries: state.entries.map((entry) => (entry.key === key ? { ...entry, text: clean, percent } : entry)),
      };
    }
    return { entries: [...state.entries, { key, text: clean, percent, startedAt: Date.now() }] };
  }),
  hide: (key) => set((state) => (state.entries.some((entry) => entry.key === key)
    ? { entries: state.entries.filter((entry) => entry.key !== key) }
    : state)),
}));

export const progress = {
  show: (key: string, text: string, percent?: number) => useProgressStore.getState().show(key, text, percent),
  hide: (key: string) => useProgressStore.getState().hide(key),
};
