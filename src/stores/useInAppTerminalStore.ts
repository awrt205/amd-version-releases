import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export interface InAppTerminalSession {
  sessionId: string;
  title: string;
  appKind: string;
  program: string;
  cwd: string;
  status: 'running' | 'exited' | string;
  exitCode: number | null;
  createdAt: number;
  bufferedOutput: string;
}

export interface CreateTerminalParams {
  title: string;
  appKind: string;
  program?: string | null;
  args?: string[];
  initialCommand?: string | null;
  cwd?: string | null;
  env?: Record<string, string>;
  cols?: number;
  rows?: number;
}

type OutputListener = (sessionId: string, data: string) => void;
type ExitListener = (sessionId: string, appKind: string, exitCode: number | null) => void;

const MAX_BUFFER_CHARS = 96 * 1024;
const outputSubscribers = new Set<OutputListener>();
const exitSubscribers = new Set<ExitListener>();

// Non-reactive per-session chunk buffer so PTY streaming never triggers Zustand/React re-renders
const sessionOutputBuffers = new Map<string, { chunks: string[]; totalChars: number }>();

let globalEventsInitialized = false;
let unlistenOutput: UnlistenFn | null = null;
let unlistenExit: UnlistenFn | null = null;

function appendSessionBuffer(sessionId: string, data: string): void {
  let entry = sessionOutputBuffers.get(sessionId);
  if (!entry) {
    entry = { chunks: [], totalChars: 0 };
    sessionOutputBuffers.set(sessionId, entry);
  }
  entry.chunks.push(data);
  entry.totalChars += data.length;
  while (entry.totalChars > MAX_BUFFER_CHARS && entry.chunks.length > 1) {
    const removed = entry.chunks.shift();
    if (removed) entry.totalChars -= removed.length;
  }
  if (entry.totalChars > MAX_BUFFER_CHARS && entry.chunks.length === 1) {
    entry.chunks[0] = entry.chunks[0].slice(-MAX_BUFFER_CHARS);
    entry.totalChars = entry.chunks[0].length;
  }
}

function seedSessionBuffer(sessionId: string, initial: string): void {
  if (!initial) {
    if (!sessionOutputBuffers.has(sessionId)) {
      sessionOutputBuffers.set(sessionId, { chunks: [], totalChars: 0 });
    }
    return;
  }
  const trimmed = initial.length > MAX_BUFFER_CHARS ? initial.slice(-MAX_BUFFER_CHARS) : initial;
  sessionOutputBuffers.set(sessionId, { chunks: [trimmed], totalChars: trimmed.length });
}

export function getBufferedTerminalOutput(sessionId: string): string {
  const entry = sessionOutputBuffers.get(sessionId);
  if (!entry || entry.chunks.length === 0) return '';
  if (entry.chunks.length === 1) return entry.chunks[0];
  const joined = entry.chunks.join('');
  entry.chunks = [joined];
  entry.totalChars = joined.length;
  return joined;
}

export function subscribeTerminalOutput(listener: OutputListener): () => void {
  outputSubscribers.add(listener);
  return () => {
    outputSubscribers.delete(listener);
  };
}

export function subscribeTerminalExit(listener: ExitListener): () => void {
  exitSubscribers.add(listener);
  return () => {
    exitSubscribers.delete(listener);
  };
}

interface InAppTerminalStore {
  sessions: InAppTerminalSession[];
  activeSessionId: string | null;
  loading: boolean;
  error: string | null;
  initEvents: () => Promise<void>;
  refreshSessions: () => Promise<void>;
  setActiveSession: (sessionId: string | null) => void;
  createSession: (params: CreateTerminalParams) => Promise<InAppTerminalSession>;
  runCommandInTab: (opts: {
    title: string;
    appKind: string;
    command: string;
    cwd?: string | null;
  }) => Promise<InAppTerminalSession>;
  killSession: (sessionId: string) => Promise<void>;
  writeInput: (sessionId: string, data: string) => Promise<void>;
  resizeSession: (sessionId: string, cols: number, rows: number) => Promise<void>;
  launchIde: (appKind: string, workspacePath?: string | null) => Promise<string>;
}

export const useInAppTerminalStore = create<InAppTerminalStore>((set, get) => ({
  sessions: [],
  activeSessionId: null,
  loading: false,
  error: null,

  initEvents: async () => {
    if (globalEventsInitialized) return;
    globalEventsInitialized = true;
    try {
      unlistenOutput = await listen<{ sessionId: string; data: string }>(
        'in-app-terminal:output',
        (event) => {
          const { sessionId, data } = event.payload;
          appendSessionBuffer(sessionId, data);
          outputSubscribers.forEach((cb) => cb(sessionId, data));
        },
      );
      unlistenExit = await listen<{ sessionId: string; exitCode: number | null }>(
        'in-app-terminal:exit',
        (event) => {
          const { sessionId, exitCode } = event.payload;
          const matched = get().sessions.find((s) => s.sessionId === sessionId);
          set((state) => ({
            sessions: state.sessions.map((s) =>
              s.sessionId === sessionId
                ? { ...s, status: 'exited', exitCode }
                : s,
            ),
          }));
          exitSubscribers.forEach((cb) => cb(sessionId, matched?.appKind ?? '', exitCode));
        },
      );
    } catch {
      globalEventsInitialized = false;
      unlistenOutput?.();
      unlistenExit?.();
    }
  },

  refreshSessions: async () => {
    await get().initEvents();
    set({ loading: true, error: null });
    try {
      const list = await invoke<InAppTerminalSession[]>('in_app_terminal_list');
      const lightList = list.map((item) => {
        if (item.bufferedOutput) {
          seedSessionBuffer(item.sessionId, item.bufferedOutput);
        }
        return { ...item, bufferedOutput: '' };
      });
      set((state) => {
        const stillExists = lightList.some((s) => s.sessionId === state.activeSessionId);
        return {
          sessions: lightList,
          activeSessionId: stillExists
            ? state.activeSessionId
            : lightList[lightList.length - 1]?.sessionId ?? null,
          loading: false,
        };
      });
    } catch (err) {
      set({ loading: false, error: String(err) });
    }
  },

  setActiveSession: (sessionId) => set({ activeSessionId: sessionId }),

  createSession: async (params) => {
    await get().initEvents();
    set({ error: null });
    const created = await invoke<InAppTerminalSession>('in_app_terminal_create', {
      request: {
        title: params.title,
        appKind: params.appKind,
        program: params.program ?? null,
        args: params.args ?? [],
        initialCommand: params.initialCommand ?? null,
        cwd: params.cwd ?? null,
        env: params.env ?? {},
        cols: params.cols ?? 110,
        rows: params.rows ?? 28,
      },
    });
    seedSessionBuffer(created.sessionId, created.bufferedOutput || '');
    const lightCreated: InAppTerminalSession = { ...created, bufferedOutput: '' };
    set((state) => ({
      sessions: [...state.sessions.filter((s) => s.sessionId !== lightCreated.sessionId), lightCreated],
      activeSessionId: lightCreated.sessionId,
    }));
    return lightCreated;
  },

  runCommandInTab: async ({ title, appKind, command, cwd }) => {
    return get().createSession({
      title,
      appKind,
      initialCommand: command,
      cwd: cwd ?? null,
    });
  },

  killSession: async (sessionId) => {
    await invoke<boolean>('in_app_terminal_kill', { sessionId });
    sessionOutputBuffers.delete(sessionId);
    set((state) => {
      const next = state.sessions.filter((s) => s.sessionId !== sessionId);
      const nextActive =
        state.activeSessionId === sessionId
          ? next[next.length - 1]?.sessionId ?? null
          : state.activeSessionId;
      return { sessions: next, activeSessionId: nextActive };
    });
  },

  writeInput: async (sessionId, data) => {
    await invoke('in_app_terminal_write', { sessionId, data });
  },

  resizeSession: async (sessionId, cols, rows) => {
    await invoke('in_app_terminal_resize', { sessionId, cols, rows });
  },

  launchIde: async (appKind, workspacePath) => {
    return invoke<string>('in_app_launch_ide', {
      appKind,
      workspacePath: workspacePath ?? null,
    });
  },
}));
