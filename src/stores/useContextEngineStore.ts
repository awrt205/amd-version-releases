import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';
import {
  handoffMeshService,
  type ContextDoctorReport,
} from '../services/handoffMeshService';
import type { CallDetailsSnapshot } from '../components/CallDetailsPanel';

export interface AntigravityDailyBundle {
  summary?: {
    kpi?: {
      exact?: {
        inputTokens?: number;
        outputTokens?: number;
        thinkingTokens?: number;
        cacheReadTokens?: number;
        cacheWriteTokens?: number;
        totalTokens?: number;
      };
      totalTurns?: number;
      cacheSavingsUsd?: number;
    };
    heatmap?: Array<{
      date: string;
      totalTokens: number;
      inputTokens: number;
      outputTokens: number;
      thinkingTokens: number;
      cacheTokens: number;
      turnCount: number;
    }>;
  };
}

export interface ContextEngineEntry {
  report: ContextDoctorReport | null;
  callDetails: CallDetailsSnapshot | null;
  agUsage: AntigravityDailyBundle | null;
  lastUpdatedAt: number;
  refreshing: boolean;
  error: string | null;
}

const EMPTY_ENTRY: ContextEngineEntry = {
  report: null,
  callDetails: null,
  agUsage: null,
  lastUpdatedAt: 0,
  refreshing: false,
  error: null,
};

interface RefreshOptions {
  appId: string;
  callDetailsPlatform?: string;
  workspacePath?: string;
  cleanAgyCache?: boolean;
  force?: boolean;
}

interface ContextEngineStoreState {
  entries: Record<string, ContextEngineEntry>;
  refresh: (opts: RefreshOptions) => Promise<void>;
  prefetch: (appId?: string) => void;
}

const inFlightMap = new Map<string, Promise<void>>();

export const useContextEngineStore = create<ContextEngineStoreState>((set, get) => ({
  entries: {},

  refresh: async ({
    appId,
    callDetailsPlatform,
    workspacePath,
    cleanAgyCache = false,
    force = false,
  }) => {
    const key = appId.trim().toLowerCase() || 'antigravity';
    const resolvedPlatform = callDetailsPlatform || key;

    const existingPromise = inFlightMap.get(key);
    if (existingPromise && !cleanAgyCache && !force) {
      return existingPromise;
    }

    const patchEntry = (partial: Partial<ContextEngineEntry>) => {
      set((state) => {
        const prev = state.entries[key] ?? EMPTY_ENTRY;
        return {
          entries: {
            ...state.entries,
            [key]: {
              ...prev,
              ...partial,
            },
          },
        };
      });
    };

    patchEntry({ refreshing: true, error: null });

    // Progressive hydration: cập nhật thẳng từng nguồn dữ liệu ngay khi hoàn tất
    // (không chặn toàn trang chờ lệnh chậm nhất!)
    const job = (async () => {
      const doctorTask = handoffMeshService
        .getContextDoctor(workspacePath, cleanAgyCache, key)
        .then((docRes) => {
          patchEntry({ report: docRes, lastUpdatedAt: Date.now() });
        })
        .catch((err) => {
          patchEntry({ error: String(err) });
        });

      const callDetailsTask = invoke<CallDetailsSnapshot>('get_call_details', {
        platform: resolvedPlatform,
        conversationId: null,
      })
        .then((cdRes) => {
          patchEntry({ callDetails: cdRes, lastUpdatedAt: Date.now() });
        })
        .catch(() => undefined);

      const agUsageTask =
        key === 'antigravity'
          ? invoke<AntigravityDailyBundle>('antigravity_query_token_usage', {
              query: {
                preset: '30d',
                granularity: 'day',
                tzOffsetMinutes: -new Date().getTimezoneOffset(),
              },
            })
              .then((agRes) => {
                patchEntry({ agUsage: agRes, lastUpdatedAt: Date.now() });
              })
              .catch(() => undefined)
          : Promise.resolve();

      await Promise.allSettled([doctorTask, callDetailsTask, agUsageTask]);
      patchEntry({ refreshing: false, lastUpdatedAt: Date.now() });
    })().finally(() => {
      if (inFlightMap.get(key) === job) {
        inFlightMap.delete(key);
      }
    });

    inFlightMap.set(key, job);
    return job;
  },

  prefetch: (appId = 'antigravity') => {
    const key = appId.trim().toLowerCase() || 'antigravity';
    const cur = get().entries[key];
    if (cur && cur.lastUpdatedAt > 0 && Date.now() - cur.lastUpdatedAt < 8_000) {
      return;
    }
    void get().refresh({ appId: key, callDetailsPlatform: key });
  },
}));
