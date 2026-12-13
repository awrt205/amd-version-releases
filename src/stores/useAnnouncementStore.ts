import { create } from 'zustand';
import type { AnnouncementState } from '../types/announcement';
import {
  forceRefreshAnnouncements,
  getAnnouncementState,
  markAllAnnouncementsAsRead,
  markAnnouncementAsRead,
} from '../services/announcementService';

const EMPTY_STATE: AnnouncementState = {
  announcements: [],
  unreadIds: [],
  popupAnnouncement: null,
};

interface AnnouncementStoreState {
  state: AnnouncementState;
  loading: boolean;
  initialized: boolean;
  fetchState: (forceRefresh?: boolean) => Promise<AnnouncementState>;
  markAsRead: (id: string) => Promise<AnnouncementState>;
  markAllAsRead: () => Promise<AnnouncementState>;
}

export const useAnnouncementStore = create<AnnouncementStoreState>((set) => ({
  state: EMPTY_STATE,
  loading: false,
  initialized: false,

  fetchState: async (forceRefresh = false) => {
    set({ loading: true });
    try {
      const nextState = forceRefresh
        ? await forceRefreshAnnouncements()
        : await getAnnouncementState();
      set({ state: nextState, loading: false, initialized: true });
      return nextState;
    } catch (error) {
      console.error('Tải thông báo thất bại:', error);
      set({ loading: false, initialized: true });
      return EMPTY_STATE;
    }
  },

  markAsRead: async (id: string) => {
    try {
      await markAnnouncementAsRead(id);
    } catch (error) {
      console.error('Đánh dấu thông báo đã đọc thất bại:', error);
    }

    const nextState = await getAnnouncementState().catch((error) => {
      console.error('Làm mới trạng thái thông báo thất bại:', error);
      return EMPTY_STATE;
    });
    set({ state: nextState });
    return nextState;
  },

  markAllAsRead: async () => {
    try {
      await markAllAnnouncementsAsRead();
    } catch (error) {
      console.error('Đánh dấu tất cả thông báo đã đọc thất bại:', error);
    }

    const nextState = await getAnnouncementState().catch((error) => {
      console.error('Làm mới trạng thái thông báo thất bại:', error);
      return EMPTY_STATE;
    });
    set({ state: nextState });
    return nextState;
  },
}));
