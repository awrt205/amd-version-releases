import { create } from 'zustand';

export type UpdateActionState = 'hidden' | 'available' | 'downloading' | 'installing' | 'ready';

export interface UpdateAction {
  state: UpdateActionState;
  version: string | null;
  progress: number;
  requiresInstall: boolean;
}

type UpdateActionUpdater = UpdateAction | ((prev: UpdateAction) => UpdateAction);

interface UpdateProgressStore {
  action: UpdateAction;
  retryStatus: string;
  setAction: (next: UpdateActionUpdater) => void;
  setRetryStatus: (status: string) => void;
}

const INITIAL_UPDATE_ACTION: UpdateAction = {
  state: 'hidden',
  version: null,
  progress: 0,
  requiresInstall: true,
};

export const useUpdateProgressStore = create<UpdateProgressStore>((set) => ({
  action: INITIAL_UPDATE_ACTION,
  retryStatus: '',
  setAction: (next) =>
    set((store) => {
      const resolved = typeof next === 'function' ? next(store.action) : next;
      if (resolved === store.action) {
        return store;
      }
      return { action: resolved };
    }),
  setRetryStatus: (status) =>
    set((store) => (store.retryStatus === status ? store : { retryStatus: status })),
}));
