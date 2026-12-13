import { create } from 'zustand';
import type { SponsorModuleState } from '../types/sponsor';
import {
  forceRefreshSponsorModuleState,
  getSponsorModuleState,
  syncSponsorRoutes,
} from '../services/sponsorService';

const EMPTY_STATE: SponsorModuleState = {
  sponsorModule: null,
};

interface SponsorStoreState {
  state: SponsorModuleState;
  loading: boolean;
  initialized: boolean;
  fetchState: (force?: boolean) => Promise<SponsorModuleState>;
}

export const useSponsorStore = create<SponsorStoreState>((set) => ({
  state: EMPTY_STATE,
  loading: false,
  initialized: false,

  fetchState: async (force = false) => {
    set({ loading: true });
    try {
      const nextState = force
        ? await forceRefreshSponsorModuleState()
        : await getSponsorModuleState();
      set({ state: nextState, loading: false, initialized: true });
      if (nextState.sponsorModule) {
        void syncSponsorRoutes()
          .then((summary) => {
            if (summary.changed) {
              window.dispatchEvent(new CustomEvent('sponsor-routes-updated'));
            }
          })
          .catch((error) => {
            console.warn('Đồng bộ tuyến tài trợ thất bại:', error);
          });
      }
      return nextState;
    } catch (error) {
      console.error('Tải mô-đun nhà tài trợ thất bại:', error);
      set({ state: EMPTY_STATE, loading: false, initialized: true });
      return EMPTY_STATE;
    }
  },
}));
