import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import {
  AppWindow,
  Download,
  FolderOpen,
  Play,
  Plus,
  RefreshCw,
  Square,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from 'lucide-react';
import {
  getBufferedTerminalOutput,
  subscribeTerminalExit,
  subscribeTerminalOutput,
  useInAppTerminalStore,
} from '../../stores/useInAppTerminalStore';
import type { AiToolInstallStatus } from '../../services/handoffMeshService';
import { useAppPreloadStore } from '../../stores/useAppPreloadStore';
import './InAppTerminalHub.css';

interface InAppTerminalHubProps {
  workspacePath?: string;
  onWorkspacePathChange?: (path: string) => void;
  toolStatuses?: AiToolInstallStatus[];
  compact?: boolean;
  isEn?: boolean;
  onNotice?: (text: string, tone: 'info' | 'error') => void;
}

interface QuickCliToolStatus {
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

const IDE_QUICK_LAUNCH: Array<{ id: string; label: string }> = [
  { id: 'antigravity', label: 'Antigravity' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'windsurf', label: 'Windsurf' },
  { id: 'claude', label: 'Claude Desktop' },
  { id: 'codex', label: 'Codex Desktop' },
];

export function InAppTerminalHub({
  workspacePath = '',
  onWorkspacePathChange,
  toolStatuses = [],
  compact = false,
  isEn = false,
  onNotice,
}: InAppTerminalHubProps) {
  const sessions = useInAppTerminalStore((s) => s.sessions);
  const activeSessionId = useInAppTerminalStore((s) => s.activeSessionId);
  const refreshSessions = useInAppTerminalStore((s) => s.refreshSessions);
  const setActiveSession = useInAppTerminalStore((s) => s.setActiveSession);
  const createSession = useInAppTerminalStore((s) => s.createSession);
  const runCommandInTab = useInAppTerminalStore((s) => s.runCommandInTab);
  const killSession = useInAppTerminalStore((s) => s.killSession);
  const writeInput = useInAppTerminalStore((s) => s.writeInput);
  const resizeSession = useInAppTerminalStore((s) => s.resizeSession);
  const launchIde = useInAppTerminalStore((s) => s.launchIde);

  const [cwdDraft, setCwdDraft] = useState(workspacePath);
  const [busy, setBusy] = useState<string | null>(null);
  const cliDeepScanState = useAppPreloadStore((s) => s.cliDeepScanState);
  const [quickTools, setQuickTools] = useState<QuickCliToolStatus[]>(
    () => cliDeepScanState?.tools ?? [],
  );

  const hostRef = useRef<HTMLDivElement | null>(null);
  const xtermRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const activeIdRef = useRef<string | null>(activeSessionId);

  const loadQuickTools = useCallback(async (forceRefresh = false) => {
    try {
      const list = await invoke<QuickCliToolStatus[]>('cli_list_quick_tools', {
        forceRefresh,
      });
      setQuickTools(list);
    } catch {
      // Fallback gracefully if invoked outside Tauri runtime
    }
  }, []);

  useEffect(() => {
    if (workspacePath && !cwdDraft) {
      setCwdDraft(workspacePath);
    }
  }, [workspacePath, cwdDraft]);

  useEffect(() => {
    activeIdRef.current = activeSessionId;
  }, [activeSessionId]);

  useEffect(() => {
    if (cliDeepScanState?.tools && cliDeepScanState.tools.length > 0) {
      setQuickTools(cliDeepScanState.tools);
    }
  }, [cliDeepScanState]);

  useEffect(() => {
    void refreshSessions();
    if (!cliDeepScanState?.tools?.length) {
      void loadQuickTools(false);
    }
  }, [refreshSessions, loadQuickTools, cliDeepScanState?.tools?.length]);

  useEffect(() => {
    return subscribeTerminalExit((_sid, appKind) => {
      if (appKind.startsWith('cli-install:')) {
        void loadQuickTools(true);
      }
    });
  }, [loadQuickTools]);

  const toolMap = useMemo(() => {
    const map = new Map<string, AiToolInstallStatus>();
    for (const t of toolStatuses) {
      map.set(t.id, t);
    }
    return map;
  }, [toolStatuses]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.sessionId === activeSessionId) ?? null,
    [sessions, activeSessionId],
  );

  // Mount xterm for the active session and stream live PTY output
  useEffect(() => {
    const container = hostRef.current;
    if (!container || !activeSession) {
      xtermRef.current?.dispose();
      xtermRef.current = null;
      fitRef.current = null;
      return;
    }

    const term = new XTerm({
      cursorBlink: true,
      convertEol: true,
      fontSize: 12.5,
      lineHeight: 1.32,
      fontFamily:
        "'Cascadia Code', 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
      theme: {
        background: '#0d1117',
        foreground: '#e6edf3',
        cursor: '#58a6ff',
        selectionBackground: 'rgba(88, 166, 255, 0.28)',
        black: '#484f58',
        red: '#ff7b72',
        green: '#3fb950',
        yellow: '#d29922',
        blue: '#58a6ff',
        magenta: '#bc8cff',
        cyan: '#39c5cf',
        white: '#b1bac4',
      },
      scrollback: 5000,
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    container.innerHTML = '';
    term.open(container);
    try {
      fitAddon.fit();
    } catch {
      // Ignore fit timing errors on hidden tab
    }

    const buffered = getBufferedTerminalOutput(activeSession.sessionId);
    if (buffered) {
      term.write(buffered);
    }

    const sessionId = activeSession.sessionId;
    const onDataDisposable = term.onData((data) => {
      void writeInput(sessionId, data);
    });

    const syncSize = () => {
      try {
        fitAddon.fit();
        if (term.cols > 0 && term.rows > 0) {
          void resizeSession(sessionId, term.cols, term.rows);
        }
      } catch {
        // Ignore resize error
      }
    };
    syncSize();

    const resizeObserver = new ResizeObserver(() => {
      syncSize();
    });
    resizeObserver.observe(container);

    const unsubscribe = subscribeTerminalOutput((sid, chunk) => {
      if (sid === sessionId) {
        term.write(chunk);
      }
    });

    xtermRef.current = term;
    fitRef.current = fitAddon;

    return () => {
      unsubscribe();
      resizeObserver.disconnect();
      onDataDisposable.dispose();
      term.dispose();
      xtermRef.current = null;
      fitRef.current = null;
    };
    // Re-initialize only when switching active tab ID
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSession?.sessionId]);

  const effectiveCwd = cwdDraft.trim() || workspacePath.trim() || null;

  const handleOpenShell = async () => {
    setBusy('shell');
    try {
      await createSession({
        title: isEn ? 'Shell' : 'Terminal Shell',
        appKind: 'shell',
        cwd: effectiveCwd,
      });
    } catch (err) {
      onNotice?.(String(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleQuickCli = async (cli: QuickCliToolStatus) => {
    setBusy(`cli:${cli.id}`);
    try {
      if (!cli.installed) {
        if (!cli.installCommand) {
          onNotice?.(
            isEn
              ? `${cli.label} is not installed on this machine.`
              : `${cli.label} chưa được tìm thấy trên máy.`,
            'error',
          );
          return;
        }
        await runCommandInTab({
          title: `${isEn ? 'Install' : 'Cài đặt'} ${cli.label}`,
          appKind: `cli-install:${cli.id}`,
          command: cli.installCommand,
          cwd: effectiveCwd,
        });
        onNotice?.(
          isEn
            ? `Installing ${cli.label} inside In-App Terminal...`
            : `Đang tự động cài đặt ${cli.label} trong In-App Terminal (tự kiểm tra runtime & nạp PATH)...`,
          'info',
        );
        return;
      }

      // Always run the resolved absolute binary path (never bare 'codex')
      await runCommandInTab({
        title: cli.label,
        appKind: cli.id,
        command: cli.launchCommand,
        cwd: effectiveCwd,
      });
    } catch (err) {
      onNotice?.(String(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleLaunchIde = async (ide: { id: string; label: string }) => {
    setBusy(`ide:${ide.id}`);
    try {
      const msg = await launchIde(ide.id, effectiveCwd);
      onNotice?.(msg, 'info');
    } catch (err) {
      onNotice?.(String(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const displayedCliButtons = useMemo(() => {
    const primaryIds = new Set(['claude', 'codex', 'agy', 'gemini_cli', 'opencode', 'aider', 'cline']);
    return quickTools.filter((t) => primaryIds.has(t.id));
  }, [quickTools]);

  return (
    <section className={`inapp-term-hub${compact ? ' is-compact' : ''}`}>
      <div className="inapp-term-toolbar">
        <div className="inapp-term-cwd-group">
          <FolderOpen size={14} className="inapp-term-icon-muted" />
          <input
            type="text"
            className="inapp-term-cwd-input"
            placeholder={isEn ? 'Workspace directory (optional)...' : 'Thư mục dự án (Workspace)...'}
            value={cwdDraft}
            onChange={(e) => {
              setCwdDraft(e.target.value);
              onWorkspacePathChange?.(e.target.value);
            }}
          />
        </div>

        <div className="inapp-term-quick-actions">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={Boolean(busy)}
            onClick={() => void handleOpenShell()}
          >
            <Plus size={13} />
            <span>Shell</span>
          </button>

          {displayedCliButtons.map((cli) => {
            const missing = !cli.installed;
            return (
              <button
                key={cli.id}
                type="button"
                className={`btn btn-secondary btn-sm${missing ? ' is-missing-tool' : ''}`}
                disabled={Boolean(busy)}
                title={
                  missing
                    ? isEn
                      ? `${cli.label} not found — click to install automatically`
                      : `Chưa thấy ${cli.label} trên máy — bấm để cài đặt tự động`
                    : `${isEn ? 'Run in app' : 'Chạy trong app'}: ${cli.path || cli.binaryName}`
                }
                onClick={() => void handleQuickCli(cli)}
              >
                {missing ? <Download size={13} /> : <TerminalIcon size={13} />}
                <span>{missing ? `${isEn ? 'Install' : 'Cài'} ${cli.label}` : cli.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              void refreshSessions();
              void loadQuickTools(true);
            }}
            title={isEn ? 'Sync running sessions & CLI paths' : 'Đồng bộ phiên chạy & làm mới đường dẫn CLI'}
          >
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      {!compact && (
        <div className="inapp-term-ide-bar">
          <span className="inapp-term-ide-label">
            <AppWindow size={13} />
            {isEn ? 'Launch IDE for workspace:' : 'Mở nhanh IDE cho dự án:'}
          </span>
          <div className="inapp-term-ide-pills">
            {IDE_QUICK_LAUNCH.map((ide) => {
              const st = toolMap.get(ide.id);
              const installed = st ? st.ideInstalled : true;
              return (
                <button
                  key={ide.id}
                  type="button"
                  className={`inapp-ide-pill${installed ? '' : ' is-disabled'}`}
                  disabled={Boolean(busy) || !installed}
                  title={
                    installed
                      ? `${isEn ? 'Launch' : 'Mở'} ${ide.label}`
                      : isEn
                        ? `${ide.label} not detected on disk`
                        : `Chưa cài đặt ${ide.label} trên máy`
                  }
                  onClick={() => void handleLaunchIde(ide)}
                >
                  <Play size={11} />
                  <span>{ide.label}</span>
                  {!installed && (
                    <span className="inapp-ide-badge">{isEn ? 'Not installed' : 'Chưa cài'}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="inapp-term-tabstrip" role="tablist">
        {sessions.length === 0 ? (
          <div className="inapp-term-tab-placeholder">
            {isEn
              ? 'No active in-app CLI sessions. Click Shell or any AI CLI above to start.'
              : 'Chưa có tab CLI nào trong app. Bấm "+ Shell" hoặc chọn CLI AI phía trên để chạy gọn trong một màn hình.'}
          </div>
        ) : (
          sessions.map((s) => {
            const active = s.sessionId === activeSessionId;
            return (
              <div
                key={s.sessionId}
                role="tab"
                aria-selected={active}
                className={`inapp-term-tab${active ? ' active' : ''}`}
                onClick={() => setActiveSession(s.sessionId)}
              >
                <span className={`inapp-term-dot ${s.status === 'running' ? 'live' : 'exited'}`} />
                <span className="inapp-term-tab-title" title={`${s.title} (${s.cwd})`}>
                  {s.title}
                </span>
                <button
                  type="button"
                  className="inapp-term-tab-close"
                  title={isEn ? 'Stop & Close Tab' : 'Dừng & Đóng tab'}
                  onClick={(e) => {
                    e.stopPropagation();
                    void killSession(s.sessionId);
                  }}
                >
                  <X size={12} />
                </button>
              </div>
            );
          })
        )}
      </div>

      {activeSession ? (
        <div className="inapp-term-viewport-wrap">
          <div className="inapp-term-statusbar">
            <span>
              <strong>{activeSession.title}</strong> · {activeSession.cwd}
            </span>
            <div className="inapp-term-status-actions">
              <span className={`inapp-term-state ${activeSession.status}`}>
                {activeSession.status === 'running'
                  ? isEn
                    ? 'RUNNING'
                    : 'ĐANG CHẠY'
                  : `${isEn ? 'EXITED' : 'ĐÃ DỪNG'}${activeSession.exitCode !== null ? ` (${activeSession.exitCode})` : ''}`}
              </span>
              {activeSession.status === 'running' && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void writeInput(activeSession.sessionId, '\x03')}
                  title="Ctrl+C"
                >
                  <Square size={11} />
                  <span>Ctrl+C</span>
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void killSession(activeSession.sessionId)}
              >
                <Trash2 size={12} />
                <span>{isEn ? 'Close' : 'Đóng'}</span>
              </button>
            </div>
          </div>
          <div ref={hostRef} className="inapp-term-xterm-host" />
        </div>
      ) : (
        <div className="inapp-term-empty">
          <TerminalIcon size={28} />
          <p>
            {isEn
              ? 'Unified In-App CLI & IDE Runner — run Claude Code, Codex, Gemini CLI, OpenCode, Aider, Cline and installers right inside AMD+ without cluttering external terminal windows.'
              : 'Trung tâm chạy CLI & IDE ngay trong AMD+ — chạy Claude Code, Codex, Gemini CLI, OpenCode, Aider, Cline và tự cài đặt tập trung tại đây, không mở tràn lan nhiều cửa sổ terminal ngoài.'}
          </p>
        </div>
      )}
    </section>
  );
}
