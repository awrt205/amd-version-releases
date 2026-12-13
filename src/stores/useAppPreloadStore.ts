import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';
import type { Page } from '../types/navigation';
import { subscribeTauriEvent } from '../utils/tauriEventListener';
import {
  isMainWindowContentVisible,
  subscribeMainWindowContentVisibility,
} from '../utils/mainWindowContentVisibility';

const SLICE_KEY_PREFIX = 'amd_preload_v3:';
const LEGACY_KEYS = ['amd_preload_snapshot_v1', 'amd_preload_snapshot_v2'];
const MAX_SLICE_CHARS = 260_000;

// Clean up legacy multi-megabyte monolithic snapshots on startup to free WebView2 RAM immediately
if (typeof window !== 'undefined') {
  try {
    for (const oldKey of LEGACY_KEYS) {
      if (localStorage.getItem(oldKey) !== null) {
        localStorage.removeItem(oldKey);
      }
    }
  } catch {
    // ignore storage errors
  }
}

export interface DiscordPresenceStatus {
  connected: boolean;
  connecting: boolean;
  username: string | null;
  globalName: string | null;
  userId: string | null;
  activityName: string | null;
  details: string | null;
  state: string | null;
  onlineStatus: string | null;
  error: string | null;
}

export interface QuickCliToolSnapshot {
  id: string;
  label: string;
  binaryName: string;
  installed: boolean;
  path: string | null;
  launchCommand: string;
  installCommand: string;
  installHint: string;
  requiresRuntime: string | null;
  docsUrl: string;
}

export interface CliDeepScanSnapshot {
  tools: QuickCliToolSnapshot[];
  scannedAtMs: number;
  durationMs: number;
  cycleCount: number;
  scanning: boolean;
  continuousActive: boolean;
}

type PersistedSliceName =
  | 'skillsByAi'
  | 'agUiUpgradeState'
  | 'freeClaudeStatus'
  | 'handoffDashboard'
  | 'handoffRuntimes'
  | 'generalConfig'
  | 'networkConfig'
  | 'updateSettings'
  | 'museDashboard'
  | 'qwenDashboard'
  | 'jailbreaksCatalog'
  | 'byokTokenUsage';

function readSlice<T>(name: PersistedSliceName, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(`${SLICE_KEY_PREFIX}${name}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

const pendingWrites = new Map<PersistedSliceName, unknown>();
const lastWrittenSlice = new Map<PersistedSliceName, string>();
let flushTimer: number | null = null;
let flushIdleId: number | null = null;

function flushPendingSlices(): void {
  flushTimer = null;
  flushIdleId = null;
  if (typeof window === 'undefined' || pendingWrites.size === 0) return;
  const entries = Array.from(pendingWrites.entries());
  pendingWrites.clear();
  for (const [name, value] of entries) {
    try {
      if (value === null || value === undefined) continue;
      const serialized = JSON.stringify(value);
      if (serialized.length > MAX_SLICE_CHARS) continue;
      if (lastWrittenSlice.get(name) === serialized) continue;
      lastWrittenSlice.set(name, serialized);
      localStorage.setItem(`${SLICE_KEY_PREFIX}${name}`, serialized);
    } catch {
      // Ignore quota / serialization errors
    }
  }
}

function scheduleSaveSlice(name: PersistedSliceName, value: unknown): void {
  if (typeof window === 'undefined') return;
  pendingWrites.set(name, value);
  if (flushTimer !== null) return;
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    if (typeof window.requestIdleCallback === 'function') {
      flushIdleId = window.requestIdleCallback(flushPendingSlices, { timeout: 1500 });
    } else {
      flushPendingSlices();
    }
  }, 550);
}

interface AppPreloadStore {
  initialized: boolean;
  preloading: boolean;
  lastPreloadedAt: number | null;
  skillsByAi: Record<string, unknown>;
  agUiUpgradeState: unknown | null;
  discordPresenceStatus: DiscordPresenceStatus | null;
  freeClaudeStatus: unknown | null;
  handoffDashboard: unknown | null;
  handoffRuntimes: unknown | null;
  cliDeepScanState: CliDeepScanSnapshot | null;
  generalConfig: Record<string, unknown> | null;
  networkConfig: Record<string, unknown> | null;
  updateSettings: Record<string, unknown> | null;
  museDashboard: unknown | null;
  qwenDashboard: unknown | null;
  httpToolkitSnapshot: unknown | null;
  jailbreaksCatalog: unknown | null;
  byokTokenUsage: unknown | null;

  setSkillsState: (aiId: string, data: unknown) => void;
  setAgUiUpgradeState: (data: unknown) => void;
  setDiscordPresenceStatus: (data: DiscordPresenceStatus) => void;
  setFreeClaudeStatus: (data: unknown) => void;
  setHandoffDashboard: (data: unknown) => void;
  setHandoffRuntimes: (data: unknown) => void;
  setCliDeepScanState: (data: CliDeepScanSnapshot) => void;
  setGeneralConfig: (data: Record<string, unknown>) => void;
  setNetworkConfig: (data: Record<string, unknown>) => void;
  setUpdateSettings: (data: Record<string, unknown>) => void;
  setMuseDashboard: (data: unknown) => void;
  setQwenDashboard: (data: unknown) => void;
  setHttpToolkitSnapshot: (data: unknown) => void;
  setJailbreaksCatalog: (data: unknown) => void;
  setByokTokenUsage: (data: unknown) => void;
  preloadForPage: (page: Page) => Promise<void>;
  preloadAllAppData: (force?: boolean) => Promise<void>;
  startRealtimeSync: () => () => void;
}

const inFlightPagePreloads = new Set<string>();
let realtimeSyncDisposer: (() => void) | null = null;

export const useAppPreloadStore = create<AppPreloadStore>((set, get) => ({
  initialized: false,
  preloading: false,
  lastPreloadedAt: null,
  skillsByAi: readSlice<Record<string, unknown>>('skillsByAi', {}),
  agUiUpgradeState: readSlice<unknown | null>('agUiUpgradeState', null),
  discordPresenceStatus: null,
  freeClaudeStatus: readSlice<unknown | null>('freeClaudeStatus', null),
  handoffDashboard: readSlice<unknown | null>('handoffDashboard', null),
  handoffRuntimes: readSlice<unknown | null>('handoffRuntimes', null),
  cliDeepScanState: null,
  generalConfig: readSlice<Record<string, unknown> | null>('generalConfig', null),
  networkConfig: readSlice<Record<string, unknown> | null>('networkConfig', null),
  updateSettings: readSlice<Record<string, unknown> | null>('updateSettings', null),
  museDashboard: readSlice<unknown | null>('museDashboard', null),
  qwenDashboard: readSlice<unknown | null>('qwenDashboard', null),
  httpToolkitSnapshot: null,
  jailbreaksCatalog: readSlice<unknown | null>('jailbreaksCatalog', null),
  byokTokenUsage: readSlice<unknown | null>('byokTokenUsage', null),

  setSkillsState: (aiId, data) => {
    const next = { ...get().skillsByAi, [aiId]: data };
    set({ skillsByAi: next });
    scheduleSaveSlice('skillsByAi', next);
  },

  setAgUiUpgradeState: (data) => {
    set({ agUiUpgradeState: data });
    scheduleSaveSlice('agUiUpgradeState', data);
  },

  setDiscordPresenceStatus: (data) => set({ discordPresenceStatus: data }),

  setFreeClaudeStatus: (data) => {
    set({ freeClaudeStatus: data });
    scheduleSaveSlice('freeClaudeStatus', data);
  },

  setHandoffDashboard: (data) => {
    set({ handoffDashboard: data });
    scheduleSaveSlice('handoffDashboard', data);
  },

  setHandoffRuntimes: (data) => {
    set({ handoffRuntimes: data });
    scheduleSaveSlice('handoffRuntimes', data);
  },

  setCliDeepScanState: (data) => {
    set({ cliDeepScanState: data });
  },

  setGeneralConfig: (data) => {
    set({ generalConfig: data });
    scheduleSaveSlice('generalConfig', data);
  },

  setNetworkConfig: (data) => {
    set({ networkConfig: data });
    scheduleSaveSlice('networkConfig', data);
  },

  setUpdateSettings: (data) => {
    set({ updateSettings: data });
    scheduleSaveSlice('updateSettings', data);
  },

  setMuseDashboard: (data) => {
    set({ museDashboard: data });
    scheduleSaveSlice('museDashboard', data);
  },

  setQwenDashboard: (data) => {
    set({ qwenDashboard: data });
    scheduleSaveSlice('qwenDashboard', data);
  },

  // Kept in memory only (never serialized to localStorage to prevent multi-MB GC spikes)
  setHttpToolkitSnapshot: (data) => {
    set({ httpToolkitSnapshot: data });
  },

  setJailbreaksCatalog: (data) => {
    set({ jailbreaksCatalog: data });
    scheduleSaveSlice('jailbreaksCatalog', data);
  },

  setByokTokenUsage: (data) => {
    set({ byokTokenUsage: data });
    scheduleSaveSlice('byokTokenUsage', data);
  },

  preloadForPage: async (page: Page) => {
    const key = `page:${page}`;
    if (inFlightPagePreloads.has(key)) return;
    inFlightPagePreloads.add(key);
    try {
      const cur = get();
      if (page === 'settings') {
        const [genRes, netRes, updRes] = await Promise.allSettled([
          !cur.generalConfig ? invoke<Record<string, unknown>>('get_general_config') : Promise.resolve(null),
          !cur.networkConfig ? invoke<Record<string, unknown>>('get_network_config') : Promise.resolve(null),
          !cur.updateSettings ? invoke<Record<string, unknown>>('get_update_settings') : Promise.resolve(null),
        ]);
        if (genRes.status === 'fulfilled' && genRes.value) cur.setGeneralConfig(genRes.value);
        if (netRes.status === 'fulfilled' && netRes.value) cur.setNetworkConfig(netRes.value);
        if (updRes.status === 'fulfilled' && updRes.value) cur.setUpdateSettings(updRes.value);
      } else if (page === 'muse' && !cur.museDashboard) {
        const res = await invoke('muse_get_dashboard_state').catch(() => null);
        if (res) cur.setMuseDashboard(res);
      } else if (page === 'qwen' && !cur.qwenDashboard) {
        const res = await invoke('qwen_get_dashboard_state').catch(() => null);
        if (res) cur.setQwenDashboard(res);
      } else if (page === 'jailbreaks' && !cur.jailbreaksCatalog) {
        const res = await invoke('jailbreaks_list').catch(() => null);
        if (res) cur.setJailbreaksCatalog(res);
      } else if (page === 'antigravity-ui-upgrade') {
        if (!cur.agUiUpgradeState) {
          const agRes = await invoke('antigravity_ui_get_state', { customPath: null }).catch(() => null);
          if (agRes) cur.setAgUiUpgradeState(agRes);
        }
      } else if (page === 'antigravity-usage') {
        const byok = await invoke('antigravity_get_byok_token_usage', { days: 30 }).catch(() => null);
        if (byok) cur.setByokTokenUsage(byok);
      } else if (page === 'skills-plugins' && !cur.skillsByAi.antigravity) {
        const res = await invoke('skills_plugins_get_state', { aiId: 'antigravity', workspacePath: null }).catch(() => null);
        if (res) cur.setSkillsState('antigravity', res);
      } else if (page === 'free-claude' && !cur.freeClaudeStatus) {
        const res = await invoke('free_claude_get_status').catch(() => null);
        if (res) cur.setFreeClaudeStatus(res);
      } else if (page === 'handoff-mesh') {
        const res = await invoke('handoff_get_dashboard_state').catch(() => null);
        if (res) cur.setHandoffDashboard(res);
      }
    } finally {
      inFlightPagePreloads.delete(key);
    }
  },

  preloadAllAppData: async (force = false) => {
    const cur = get();
    if (cur.preloading) return;
    if (cur.initialized && !force) return;
    set({ preloading: true, initialized: true });

    try {
      // Sóng 1 (Ưu tiên cao): Giám sát & Auto-Handoff, Nâng cấp UI, Mức sử dụng BYOK, Cài đặt cốt lõi
      const [
        handoffDashRes,
        agUiRes,
        byokRes,
        generalRes,
        networkRes,
        updateSetRes,
      ] = await Promise.allSettled([
        invoke('handoff_get_dashboard_state'),
        invoke('antigravity_ui_get_state', { customPath: null }),
        invoke('antigravity_get_byok_token_usage', { days: 30 }),
        invoke<Record<string, unknown>>('get_general_config'),
        invoke<Record<string, unknown>>('get_network_config'),
        invoke<Record<string, unknown>>('get_update_settings'),
      ]);

      const state = get();
      if (handoffDashRes.status === 'fulfilled' && handoffDashRes.value) {
        state.setHandoffDashboard(handoffDashRes.value);
      }
      if (agUiRes.status === 'fulfilled' && agUiRes.value) {
        state.setAgUiUpgradeState(agUiRes.value);
      }
      if (byokRes.status === 'fulfilled' && byokRes.value) {
        state.setByokTokenUsage(byokRes.value);
      }
      if (generalRes.status === 'fulfilled' && generalRes.value) {
        state.setGeneralConfig(generalRes.value);
      }
      if (networkRes.status === 'fulfilled' && networkRes.value) {
        state.setNetworkConfig(networkRes.value);
      }
      if (updateSetRes.status === 'fulfilled' && updateSetRes.value) {
        state.setUpdateSettings(updateSetRes.value);
      }
      set({ lastPreloadedAt: Date.now() });

      // Sóng 2 (Rảnh): Nạp toàn bộ các trang còn lại không tranh chấp khung hình đầu
      const runWave2 = async () => {
        const [
          skillsRes,
          fccRes,
          museRes,
          qwenRes,
          jailbreaksRes,
          discordRes,
          cliScanRes,
        ] = await Promise.allSettled([
          invoke('skills_plugins_get_state', { aiId: 'antigravity', workspacePath: null }),
          invoke('free_claude_get_status'),
          invoke('muse_get_dashboard_state'),
          invoke('qwen_get_dashboard_state'),
          invoke('jailbreaks_list'),
          invoke<DiscordPresenceStatus>('discord_presence_get_status'),
          invoke<CliDeepScanSnapshot>('cli_get_deep_scan_state'),
        ]);
        const s = get();
        if (skillsRes.status === 'fulfilled' && skillsRes.value) {
          s.setSkillsState('antigravity', skillsRes.value);
        }
        if (fccRes.status === 'fulfilled' && fccRes.value) {
          s.setFreeClaudeStatus(fccRes.value);
        }
        if (museRes.status === 'fulfilled' && museRes.value) {
          s.setMuseDashboard(museRes.value);
        }
        if (qwenRes.status === 'fulfilled' && qwenRes.value) {
          s.setQwenDashboard(qwenRes.value);
        }
        if (jailbreaksRes.status === 'fulfilled' && jailbreaksRes.value) {
          s.setJailbreaksCatalog(jailbreaksRes.value);
        }
        if (discordRes.status === 'fulfilled' && discordRes.value) {
          s.setDiscordPresenceStatus(discordRes.value);
        }
        if (cliScanRes.status === 'fulfilled' && cliScanRes.value) {
          s.setCliDeepScanState(cliScanRes.value);
        }
      };

      if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => void runWave2(), { timeout: 1800 });
      } else {
        setTimeout(() => void runWave2(), 250);
      }
    } finally {
      set({ preloading: false });
    }
  },

  startRealtimeSync: () => {
    if (realtimeSyncDisposer) return realtimeSyncDisposer;
    let inFlight = false;
    let tickCount = 0;
    let timer: number | null = null;

    const refreshLiveSlices = async () => {
      if (inFlight || !isMainWindowContentVisible()) {
        return;
      }
      inFlight = true;
      tickCount += 1;
      try {
        const s = get();
        // Fast realtime slices (Handoff live sessions + BYOK/Groq usage & quotas)
        // The 30-day BYOK usage aggregate is heavier and changes slowly: refresh it every
        // third tick (~90s) instead of every 30s. Handoff state stays on every tick.
        const [handoffRes, byokRes] = await Promise.allSettled([
          invoke('handoff_get_dashboard_state'),
          tickCount % 3 === 1
            ? invoke('antigravity_get_byok_token_usage', { days: 30 })
            : Promise.resolve(null),
        ]);
        if (handoffRes.status === 'fulfilled' && handoffRes.value) {
          s.setHandoffDashboard(handoffRes.value);
        }
        if (byokRes.status === 'fulfilled' && byokRes.value) {
          s.setByokTokenUsage(byokRes.value);
        }
        // Every 3rd cycle (~90s): also keep UI upgrade & Free Claude fresh in background
        if (tickCount % 3 === 0) {
          const [agRes, fccRes] = await Promise.allSettled([
            invoke('antigravity_ui_get_state', { customPath: null, forceRefresh: false }),
            invoke('free_claude_get_status'),
          ]);
          if (agRes.status === 'fulfilled' && agRes.value) s.setAgUiUpgradeState(agRes.value);
          if (fccRes.status === 'fulfilled' && fccRes.value) s.setFreeClaudeStatus(fccRes.value);
        }
      } finally {
        inFlight = false;
      }
    };

    const startTimer = () => {
      if (timer !== null) return;
      timer = window.setInterval(() => {
        void refreshLiveSlices();
      }, 30_000);
    };

    const stopTimer = () => {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };

    const unsubMesh = subscribeTauriEvent('handoff-mesh-updated', () => {
      if (!isMainWindowContentVisible()) return;
      void invoke('handoff_get_dashboard_state')
        .then((res) => {
          if (res) get().setHandoffDashboard(res);
        })
        .catch(() => {});
    });

    const unsubUi = subscribeTauriEvent('antigravity-ui-state-changed', (ev) => {
      if (ev.payload) get().setAgUiUpgradeState(ev.payload);
    });

    if (isMainWindowContentVisible()) {
      startTimer();
    }

    const unsubVisibility = subscribeMainWindowContentVisibility((visible) => {
      if (visible) {
        startTimer();
        void refreshLiveSlices();
      } else {
        stopTimer();
      }
    });

    realtimeSyncDisposer = () => {
      stopTimer();
      unsubVisibility();
      unsubMesh();
      unsubUi();
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      if (flushIdleId !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(flushIdleId);
      }
      realtimeSyncDisposer = null;
    };
    return realtimeSyncDisposer;
  },
}));
