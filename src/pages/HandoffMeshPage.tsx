import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { openUrl } from '@tauri-apps/plugin-opener';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  AppWindow,
  CheckCircle2,
  ClipboardCopy,
  Download,
  ExternalLink,
  FileCode2,
  GitBranch,
  Layers,
  Link2,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Terminal,
  Trash2,
  Unlock,
  Unplug,
  Wrench,
} from 'lucide-react';
import {
  handoffMeshService,
  type AiToolInstallStatus,
  type HandoffMeshDashboardState,
  type HandoffMeshSettings,
  type LiveSessionInfo,
} from '../services/handoffMeshService';
import { InAppTerminalHub } from '../components/terminal/InAppTerminalHub';
import { SingleSelectDropdown } from '../components/SingleSelectDropdown';
import {
  ResourceInstallGuardModal,
  type ResourceInstallGuardPrompt,
} from '../components/ResourceInstallGuardModal';
import { useInAppTerminalStore } from '../stores/useInAppTerminalStore';
import { useAppPreloadStore } from '../stores/useAppPreloadStore';
import { PageTitleStrip } from '../components/PageTitleStrip';
import { useToastState } from '../hooks/useToastState';
import './HandoffMeshPage.css';

type ActiveTab = 'monitor' | 'capsules' | 'mesh' | 'bridge' | 'runner';

const APP_LABEL: Record<string, string> = {
  antigravity: 'Antigravity',
  codex: 'Codex',
  claude: 'Claude',
  cursor: 'Cursor',
  windsurf: 'Windsurf',
  gemini_cli: 'Gemini CLI',
  any: 'Bất kỳ AI',
};

function formatTokens(n: number): string {
  if (!n || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function formatTime(ms: number): string {
  if (!ms) return '--';
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return '--';
  }
}

export function HandoffMeshPage() {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.toLowerCase().startsWith('en');

  const preloadedDash = useAppPreloadStore(
    (s) => s.handoffDashboard as HandoffMeshDashboardState | null,
  );
  const setPreloadedDash = useAppPreloadStore((s) => s.setHandoffDashboard);

  const [tab, setTab] = useState<ActiveTab>('monitor');
  const [data, setDataLocal] = useState<HandoffMeshDashboardState | null>(preloadedDash);
  const setData = useCallback(
    (next: HandoffMeshDashboardState | null) => {
      setDataLocal(next);
      if (next) setPreloadedDash(next);
    },
    [setPreloadedDash],
  );
  const [settingsDraft, setSettingsDraft] = useState<HandoffMeshSettings | null>(
    preloadedDash?.settings ?? null,
  );
  const [loading, setLoading] = useState<boolean>(!preloadedDash);

  // Sync live updates from global Realtime Preload Hub immediately (eliminates waiting/blank state)
  useEffect(() => {
    if (!preloadedDash) return;
    setDataLocal(preloadedDash);
    setSettingsDraft((prev) => prev ?? preloadedDash.settings);
    setLoading(false);
    if (!taskWorkspaceRef.current && preloadedDash.liveSessions.length > 0 && preloadedDash.liveSessions[0].workspacePath) {
      setTaskWorkspace(preloadedDash.liveSessions[0].workspacePath);
    }
  }, [preloadedDash]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [guardPrompt, setGuardPrompt] = useState<ResourceInstallGuardPrompt | null>(null);
  const [notice, setNotice] = useToastState<{ text: string; tone: 'info' | 'error' } | null>(null, 'info');
  useEffect(() => {
    if (!notice || notice.tone !== 'info') return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const [expandedSnapshotId, setExpandedSnapshotId] = useState<string | null>(null);
  const [expandedArtifactId, setExpandedArtifactId] = useState<string | null>(null);

  // Quick Task Delegation form
  const [taskWorkspace, setTaskWorkspace] = useState('');
  const taskWorkspaceRef = useRef('');
  taskWorkspaceRef.current = taskWorkspace;
  const loadSeqRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const [taskFromApp, setTaskFromApp] = useState('codex');
  const [taskTargetApp, setTaskTargetApp] = useState('antigravity');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskInstructions, setTaskInstructions] = useState('');
  const [taskPriority, setTaskPriority] = useState('normal');
  const [selectedArtifactIds, setSelectedArtifactIds] = useState<string[]>([]);

  const loadDashboard = useCallback(async (silent = false) => {
    const seq = ++loadSeqRef.current;
    if (!silent) setLoading(true);
    try {
      const next = await handoffMeshService.getDashboardState();
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setData(next);
      setSettingsDraft((prev) => prev ?? next.settings);
      if (!taskWorkspaceRef.current && next.liveSessions.length > 0 && next.liveSessions[0].workspacePath) {
        setTaskWorkspace(next.liveSessions[0].workspacePath);
      }
    } catch (err) {
      if (mountedRef.current && seq === loadSeqRef.current) {
        setNotice({ text: String(err), tone: 'error' });
      }
    } finally {
      if (!silent && mountedRef.current && seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [setData]);

  useEffect(() => {
    void loadDashboard(Boolean(preloadedDash));
    const unsubUpdated = handoffMeshService.subscribeMeshUpdated(() => {
      void loadDashboard(true);
    });
    const unsubAuto = handoffMeshService.subscribeAutoHandoffCreated((evt) => {
      setNotice({
        text: isEn
          ? `Auto-Handoff compressed ${evt.sourceApp} (${evt.sourceContextPercent.toFixed(1)}% context -> ~${evt.compressedTokensEst} tok)`
          : `Auto-Handoff đã tự nén phiên ${evt.sourceApp} (${evt.sourceContextPercent.toFixed(1)}% context -> ~${evt.compressedTokensEst} token)`,
        tone: 'info',
      });
      void loadDashboard(true);
    });

    return () => {
      unsubUpdated();
      unsubAuto();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEn, loadDashboard]);

  const pendingSnapshotsCount = useMemo(
    () => (data?.snapshots ?? []).filter((s) => s.status === 'pending').length,
    [data?.snapshots],
  );
  const openTasksCount = useMemo(
    () => (data?.tasks ?? []).filter((t) => t.status === 'pending' || t.status === 'in_progress').length,
    [data?.tasks],
  );
  const connectedTargetsCount = useMemo(
    () => (data?.bridge.targets ?? []).filter((t) => t.mcpConfigured).length,
    [data?.bridge.targets],
  );
  const toolStatusMap = useMemo(() => {
    const map = new Map<string, AiToolInstallStatus>();
    for (const item of data?.toolStatuses ?? []) {
      map.set(item.id, item);
    }
    return map;
  }, [data?.toolStatuses]);
  const missingToolsCount = useMemo(
    () => (data?.toolStatuses ?? []).filter((t) => !t.canDirectHandoff).length,
    [data?.toolStatuses],
  );
  const terminalSessions = useInAppTerminalStore((s) => s.sessions);
  const runCommandInTab = useInAppTerminalStore((s) => s.runCommandInTab);
  const refreshTerminalSessions = useInAppTerminalStore((s) => s.refreshSessions);
  const setActiveTerminalSession = useInAppTerminalStore((s) => s.setActiveSession);
  const launchIde = useInAppTerminalStore((s) => s.launchIde);
  const runningTerminalsCount = useMemo(
    () => terminalSessions.filter((s) => s.status === 'running').length,
    [terminalSessions],
  );

  const isTargetDirectHandoffReady = useCallback(
    (targetId: string): boolean => {
      const status = toolStatusMap.get(targetId);
      if (!status) return false;
      return status.canDirectHandoff;
    },
    [toolStatusMap],
  );

  const handleInstallCommandInApp = async (title: string, appKind: string, command: string) => {
    setBusyKey(`install:${appKind}`);
    setNotice(null);
    try {
      await runCommandInTab({
        title: `${isEn ? 'Install' : 'Cài đặt'} ${title}`,
        appKind,
        command,
        cwd: taskWorkspace || null,
      });
      setTab('runner');
      setNotice({
        text: isEn
          ? `Running installer for ${title} inside AMD+ In-App Runner. Click Refresh once finished.`
          : `Đang chạy trình cài đặt ${title} trực tiếp trong In-App Runner. Sau khi hoàn tất, bấm Làm mới để cập nhật trạng thái.`,
        tone: 'info',
      });
    } catch (err) {
      setNotice({ text: String(err), tone: 'error' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveSettings = async () => {
    if (!settingsDraft || busyKey) return;
    setBusyKey('save-settings');
    setNotice(null);
    try {
      const saved = await handoffMeshService.saveSettings(settingsDraft);
      setSettingsDraft(saved);
      setNotice({
        text: isEn ? 'Watchdog & compression settings saved.' : 'Đã lưu cấu hình Watchdog & nén ngữ cảnh.',
        tone: 'info',
      });
      await loadDashboard(true);
    } catch (err) {
      setNotice({ text: String(err), tone: 'error' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCompressSession = async (session: LiveSessionInfo, targetApp?: string) => {
    if (busyKey) return;
    setBusyKey(`compress:${session.sessionId}`);
    setNotice(null);
    try {
      const snap = await handoffMeshService.createManualSnapshot({
        workspacePath: session.workspacePath,
        sourceApp: session.appKind,
        sourceSessionId: session.sessionId,
        sourceContextTokens: session.latestContextTokens,
        sourceContextLimit: session.contextLimitTokens,
        sourceContextPercent: session.contextPercent,
      });
      if (targetApp) {
        const status = toolStatusMap.get(targetApp);
        if (!status?.canDirectHandoff) {
          setNotice({
            text:
              status?.missingReason ??
              (isEn
                ? `${APP_LABEL[targetApp] ?? targetApp} is not installed yet — session was compressed only. Open 1-Click App Bridge to install it.`
                : `${APP_LABEL[targetApp] ?? targetApp} chưa được cài đặt — hệ thống chỉ thực hiện Nén ngay. Vào tab Kết nối App (1-Click MCP) để cài trước.`),
            tone: 'error',
          });
          setTab('capsules');
          setExpandedSnapshotId(snap.id);
        } else {
          const isCliTarget = targetApp === 'codex' || targetApp === 'claude' || targetApp === 'gemini_cli';
          const mode: 'in_app' | 'ide' = isCliTarget ? 'in_app' : 'ide';
          const res = await handoffMeshService.continueInApp(snap.id, targetApp, mode);
          await writeText(res.resumePrompt);
          if (res.terminalSessionId) {
            await refreshTerminalSessions();
            setActiveTerminalSession(res.terminalSessionId);
            setTab('runner');
          }
          setNotice({
            text: res.message,
            tone: !res.launched ? 'error' : 'info',
          });
        }
      } else {
        setNotice({
          text: isEn
            ? `Compressed session into ${snap.id} (~${snap.compressedTokensEst} tok).`
            : `Đã nén phiên thành công (${snap.id} · ~${snap.compressedTokensEst} token).`,
          tone: 'info',
        });
        setTab('capsules');
        setExpandedSnapshotId(snap.id);
      }
      await loadDashboard(true);
    } catch (err) {
      setNotice({ text: String(err), tone: 'error' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleContinueSnapshot = async (
    snapshotId: string,
    targetApp: string,
    launchMode: 'clipboard' | 'cli' | 'in_app' | 'ide',
  ) => {
    if (busyKey) return;
    if (launchMode !== 'clipboard' && !isTargetDirectHandoffReady(targetApp)) {
      const status = toolStatusMap.get(targetApp);
      const label = APP_LABEL[targetApp] ?? targetApp;
      setGuardPrompt({
        title: isEn ? 'Required Resources Not Installed' : 'Chưa cài đặt tài nguyên cần thiết',
        resourceName: label,
        description:
          status?.missingReason ??
          (isEn
            ? `${label} is not installed on this machine yet. Install it now before transferring sessions.`
            : `${label} chưa được cài đặt trên máy. Vui lòng cài đặt tài nguyên cần thiết trước khi chuyển phiên trực tiếp.`),
        actionLabel: isEn ? `Install ${label} now` : `Cài đặt ${label} ngay`,
        onInstall: () => setTab('bridge'),
      });
      return;
    }
    setBusyKey(`continue:${snapshotId}:${targetApp}:${launchMode}`);
    setNotice(null);
    try {
      const res = await handoffMeshService.continueInApp(snapshotId, targetApp, launchMode);
      await writeText(res.resumePrompt);
      if (res.terminalSessionId) {
        await refreshTerminalSessions();
        setActiveTerminalSession(res.terminalSessionId);
        setTab('runner');
      }
      setNotice({
        text: res.message,
        tone: launchMode !== 'clipboard' && !res.launched ? 'error' : 'info',
      });
    } catch (err) {
      setNotice({ text: String(err), tone: 'error' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteSnapshot = async (snapshotId: string) => {
    if (busyKey) return;
    setBusyKey(`del-snap:${snapshotId}`);
    try {
      await handoffMeshService.deleteSnapshot(snapshotId);
      await loadDashboard(true);
    } catch (err) {
      setNotice({ text: String(err), tone: 'error' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateTask = async () => {
    if (busyKey) return;
    if (!taskWorkspace.trim() || !taskTitle.trim() || !taskInstructions.trim()) {
      setNotice({
        text: isEn
          ? 'Please enter workspace path, task title, and instructions.'
          : 'Vui lòng nhập đường dẫn dự án, tiêu đề và hướng dẫn công việc.',
        tone: 'error',
      });
      return;
    }
    setBusyKey('create-task');
    setNotice(null);
    try {
      await handoffMeshService.createTask({
        workspacePath: taskWorkspace.trim(),
        fromApp: taskFromApp,
        targetApp: taskTargetApp,
        title: taskTitle.trim(),
        instructions: taskInstructions.trim(),
        artifactIds: selectedArtifactIds,
        priority: taskPriority,
      });
      setTaskTitle('');
      setTaskInstructions('');
      setSelectedArtifactIds([]);
      setNotice({
        text: isEn
          ? `Delegated task to ${APP_LABEL[taskTargetApp] ?? taskTargetApp}.`
          : `Đã giao việc cho ${APP_LABEL[taskTargetApp] ?? taskTargetApp} qua MCP Mesh.`,
        tone: 'info',
      });
      await loadDashboard(true);
    } catch (err) {
      setNotice({ text: String(err), tone: 'error' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleBridge = async (targetId: string, connected: boolean) => {
    if (busyKey) return;
    setBusyKey(`bridge:${targetId}`);
    setNotice(null);
    try {
      if (connected) {
        await handoffMeshService.disconnectBridgeTarget(targetId);
        setNotice({
          text: isEn ? `Disconnected MCP bridge for ${targetId}.` : `Đã gỡ kết nối MCP Mesh khỏi ${targetId}.`,
          tone: 'info',
        });
      } else {
        await handoffMeshService.connectBridgeTarget(targetId);
        setNotice({
          text: isEn
            ? `Connected MCP bridge & installed Handoff Skill for ${targetId}. Restart that app to activate.`
            : `Đã gắn MCP Bridge & cài Skill bàn giao cho ${targetId}. Hãy mở lại app đích để kích hoạt.`,
          tone: 'info',
        });
      }
      await loadDashboard(true);
    } catch (err) {
      setNotice({ text: String(err), tone: 'error' });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <main className="main-content handoff-mesh-page">
      <PageTitleStrip
        title={isEn ? 'Cross-App Handoff & MCP Mesh' : 'Bàn giao ngữ cảnh & MCP Mesh đa-AI'}
        subtitle={
          isEn
            ? 'Auto-compress near-limit desktop AI sessions (Antigravity, Codex, Claude) and delegate shared codebase analysis across apps via MCP.'
            : 'Tự động nén phiên làm việc khi gần hết token/context (Antigravity, Codex, Claude...) và kết nối MCP phân công việc giữa các app Desktop.'
        }
        handbookId="handoff-mesh"
        tabId={tab}
        rightSlot={
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={loading || Boolean(busyKey)}
            title={isEn ? 'Refresh live sessions and mesh status' : 'Làm mới danh sách phiên AI và trạng thái MCP Mesh'}
            onClick={() => void loadDashboard(false)}
          >
            <RefreshCw size={14} className={loading ? 'spinning' : ''} />
            {isEn ? 'Refresh' : 'Làm mới'}
          </button>
        }
      />

      {notice && (
        <div className={`hm-banner ${notice.tone}`}>
          <span>{notice.text}</span>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => setNotice(null)}
          >
            ×
          </button>
        </div>
      )}

      <nav className="hm-tabs" aria-label="Handoff and MCP Mesh tabs">
        <button
          type="button"
          className={`hm-tab ${tab === 'monitor' ? 'active' : ''}`}
          onClick={() => setTab('monitor')}
        >
          <Activity size={15} />
          {isEn ? 'Live Monitor & Watchdog' : 'Giám sát & Auto-Handoff'}
          <span className="hm-badge">{data?.liveSessions.length ?? 0}</span>
        </button>
        <button
          type="button"
          className={`hm-tab ${tab === 'capsules' ? 'active' : ''}`}
          onClick={() => setTab('capsules')}
        >
          <Sparkles size={15} />
          {isEn ? 'Handoff Capsules' : 'Kho bản nén Handoff'}
          <span className="hm-badge">{pendingSnapshotsCount}</span>
        </button>
        <button
          type="button"
          className={`hm-tab ${tab === 'mesh' ? 'active' : ''}`}
          onClick={() => setTab('mesh')}
        >
          <Layers size={15} />
          {isEn ? 'MCP Mesh & Delegation' : 'MCP Mesh & Phân công'}
          <span className="hm-badge">{openTasksCount}</span>
        </button>
        <button
          type="button"
          className={`hm-tab ${tab === 'bridge' ? 'active' : ''}`}
          onClick={() => setTab('bridge')}
        >
          <Link2 size={15} />
          {isEn ? '1-Click App Bridge' : 'Kết nối App (1-Click MCP)'}
          <span className="hm-badge">{connectedTargetsCount}</span>
        </button>
        <button
          type="button"
          className={`hm-tab ${tab === 'runner' ? 'active' : ''}`}
          onClick={() => setTab('runner')}
        >
          <Terminal size={15} />
          {isEn ? 'In-App IDE & CLI Runner' : 'Chạy IDE & CLI trong App'}
          <span className="hm-badge">{runningTerminalsCount}</span>
        </button>
      </nav>

      {/* TAB 1: LIVE MONITOR & WATCHDOG */}
      {tab === 'monitor' && (
        <>
          <section className="hm-card">
            <div className="hm-card-header">
              <div>
                <h2 className="hm-section-title">
                  <ShieldAlert size={16} />
                  {isEn ? 'Auto-Handoff Watchdog & Hybrid Compression' : 'Cấu hình Auto-Handoff Watchdog & Nén Hybrid'}
                </h2>
                <p className="hm-card-subtitle">
                  {isEn
                    ? 'Automatically extracts transcript + git diff (0 tokens) when a desktop session crosses your context or quota threshold.'
                    : 'Tự động trích xuất transcript + git diff (0 token) khi phiên AI chạm ngưỡng context hoặc sắp hết quota, kèm tùy chọn tinh gọn bằng LLM.'}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!settingsDraft || busyKey === 'save-settings'}
                onClick={() => void handleSaveSettings()}
              >
                {busyKey === 'save-settings'
                  ? (isEn ? 'Saving...' : 'Đang lưu...')
                  : (isEn ? 'Save Settings' : 'Lưu cấu hình')}
              </button>
            </div>

            {settingsDraft && (
              <>
                <div className="hm-settings-grid">
                  <div className="hm-field">
                    <label>{isEn ? 'Auto-Compress Context Threshold (%)' : 'Ngưỡng tự nén Context (%)'}</label>
                    <input
                      type="number"
                      min={30}
                      max={99}
                      className="hm-input"
                      value={settingsDraft.contextThresholdPercent}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          contextThresholdPercent: Number(e.target.value) || 80,
                        })
                      }
                    />
                  </div>
                  <div className="hm-field">
                    <label>{isEn ? 'Low-Quota Trigger Threshold (%)' : 'Ngưỡng tự nén khi Quota còn (%)'}</label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      className="hm-input"
                      value={settingsDraft.quotaThresholdPercent}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          quotaThresholdPercent: Number(e.target.value) || 10,
                        })
                      }
                    />
                  </div>
                  <div className="hm-field">
                    <label>{isEn ? 'Compression Mode' : 'Chế độ nén'}</label>
                    <SingleSelectDropdown
                      variant="compact"
                      className="hm-select"
                      value={settingsDraft.compressionMode}
                      onChange={(v) => setSettingsDraft({ ...settingsDraft, compressionMode: v })}
                      options={[
                        {
                          value: 'hybrid',
                          label: isEn
                            ? 'Hybrid (Local 0-token + Optional LLM)'
                            : 'Hybrid (Rust 0-token + tùy chọn LLM)',
                        },
                        {
                          value: 'local_only',
                          label: isEn
                            ? 'Local Only (Strictly 0 tokens)'
                            : 'Chỉ Local Rust (0 token tuyệt đối)',
                        },
                      ]}
                      ariaLabel={isEn ? 'Compression Mode' : 'Chế độ nén'}
                    />
                  </div>
                  <div className="hm-field">
                    <label>{isEn ? 'Watchdog Poll Interval (sec)' : 'Chu kỳ quét (giây)'}</label>
                    <input
                      type="number"
                      min={5}
                      max={300}
                      className="hm-input"
                      value={settingsDraft.pollIntervalSecs}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          pollIntervalSecs: Number(e.target.value) || 20,
                        })
                      }
                    />
                  </div>
                </div>

                <div className="hm-actions-row">
                  <label className="hm-checkbox-row">
                    <input
                      type="checkbox"
                      checked={settingsDraft.watchdogEnabled}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, watchdogEnabled: e.target.checked })
                      }
                    />
                    {isEn ? 'Enable background Auto-Handoff Watchdog' : 'Bật Watchdog tự động nén khi gần hết context/quota'}
                  </label>
                  <label className="hm-checkbox-row">
                    <input
                      type="checkbox"
                      checked={settingsDraft.syncWorkspaceFile}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, syncWorkspaceFile: e.target.checked })
                      }
                    />
                    {isEn ? 'Sync .amd-handoff/LATEST.md in project' : 'Đồng bộ file .amd-handoff/LATEST.md trong dự án'}
                  </label>
                  <label className="hm-checkbox-row">
                    <input
                      type="checkbox"
                      checked={settingsDraft.autoGitExclude}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, autoGitExclude: e.target.checked })
                      }
                    />
                    {isEn ? 'Auto-ignore via .git/info/exclude' : 'Tự ẩn khỏi Git qua .git/info/exclude (không sửa .gitignore)'}
                  </label>
                </div>

                {settingsDraft.compressionMode === 'hybrid' && (
                  <div className="hm-settings-grid">
                    <div className="hm-field">
                      <label>{isEn ? 'Custom LLM Endpoint (optional)' : 'Endpoint LLM tùy chọn (để trống = dùng Codex API Service)'}</label>
                      <input
                        type="text"
                        className="hm-input"
                        placeholder="https://api.openai.com/v1/chat/completions"
                        value={settingsDraft.llmEndpoint}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, llmEndpoint: e.target.value })
                        }
                      />
                    </div>
                    <div className="hm-field">
                      <label>{isEn ? 'LLM Model' : 'Model tóm tắt'}</label>
                      <input
                        type="text"
                        className="hm-input"
                        value={settingsDraft.llmModel}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, llmModel: e.target.value })
                        }
                      />
                    </div>
                    <div className="hm-field">
                      <label>{isEn ? 'LLM API Key (optional)' : 'API Key (nếu dùng endpoint ngoài)'}</label>
                      <input
                        type="password"
                        className="hm-input"
                        value={settingsDraft.llmApiKey}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, llmApiKey: e.target.value })
                        }
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          <section className="hm-card">
            <h2 className="hm-section-title">
              <Activity size={16} />
              {isEn ? 'Active Desktop AI Sessions (Last 24h)' : 'Các phiên AI Desktop đang hoạt động (24h qua)'}
            </h2>
            {!data || data.liveSessions.length === 0 ? (
              <div className="hm-empty">
                {isEn
                  ? 'No active Antigravity, Codex, or Claude sessions detected in the last 24 hours.'
                  : 'Chưa phát hiện phiên Antigravity, Codex hoặc Claude nào hoạt động trong 24 giờ qua.'}
              </div>
            ) : (
              <div className="hm-grid-2">
                {data.liveSessions.map((session) => (
                  <article key={`${session.appKind}:${session.sessionId}`} className="hm-card">
                    <div className="hm-card-header">
                      <div>
                        <h3 className="hm-card-title">
                          <span className="hm-pill primary">
                            {APP_LABEL[session.appKind] ?? session.appKind}
                          </span>
                          <span>{session.title || session.workspaceName}</span>
                        </h3>
                        <p className="hm-card-subtitle">
                          {session.workspacePath || '(No workspace)'} · {session.model}
                        </p>
                      </div>
                      <span className={`hm-pill ${session.health}`}>
                        {session.health === 'critical'
                          ? (isEn ? 'COMPRESS' : 'CẦN NÉN')
                          : session.health === 'warning'
                            ? (isEn ? 'HIGH' : 'CẢNH BÁO')
                            : (isEn ? 'OK' : 'ỔN ĐỊNH')}
                      </span>
                    </div>

                    <div className="hm-meter-wrap">
                      <div className="hm-meter-labels">
                        <span>
                          Context: {formatTokens(session.latestContextTokens)} /{' '}
                          {formatTokens(session.contextLimitTokens)}
                        </span>
                        <strong>{session.contextPercent.toFixed(1)}%</strong>
                      </div>
                      <div className="hm-meter-track">
                        <div
                          className={`hm-meter-fill ${session.health}`}
                          style={{ width: `${Math.min(100, Math.max(2, session.contextPercent))}%` }}
                        />
                      </div>
                      <div className="hm-meter-labels">
                        <span>
                          {session.turnCount} turns · {session.status === 'running' ? 'Live' : 'Idle'}
                        </span>
                        {session.remainingQuotaPercent !== null && (
                          <span>Quota còn: {session.remainingQuotaPercent.toFixed(0)}%</span>
                        )}
                      </div>
                    </div>

                    <div className="hm-actions-row">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={Boolean(busyKey)}
                        onClick={() => void handleCompressSession(session)}
                      >
                        <Sparkles size={13} />
                        {busyKey === `compress:${session.sessionId}`
                          ? (isEn ? 'Compressing...' : 'Đang nén...')
                          : (isEn ? 'Compress Now' : 'Nén ngay')}
                      </button>
                      {(['codex', 'claude', 'antigravity', 'gemini_cli'] as const)
                        .filter((t) => t !== session.appKind)
                        .map((target) => {
                          const ready = isTargetDirectHandoffReady(target);
                          const st = toolStatusMap.get(target);
                          return (
                            <button
                              key={target}
                              type="button"
                              className={`btn btn-secondary btn-sm${ready ? '' : ' hm-btn-locked'}`}
                              disabled={Boolean(busyKey) || !ready}
                              title={
                                ready
                                  ? isEn
                                    ? `Compress & open directly in ${APP_LABEL[target]} (inside AMD+)`
                                    : `Nén & chuyển trực tiếp sang ${APP_LABEL[target]} (chạy ngay trong app)`
                                  : st?.missingReason ??
                                    (isEn
                                      ? `${APP_LABEL[target]} not installed — compress only`
                                      : `Chưa cài ${APP_LABEL[target]} — chỉ có thể Nén ngay`)
                              }
                              onClick={() => void handleCompressSession(session, target)}
                            >
                              {ready ? `→ ${APP_LABEL[target]}` : `🔒 ${APP_LABEL[target]}`}
                            </button>
                          );
                        })}
                    </div>
                    {missingToolsCount > 0 && (
                      <div className="hm-missing-hint">
                        <span>
                          {isEn
                            ? 'Some target IDEs/CLIs are not installed — direct transfer is locked (Compress Now still works).'
                            : 'Một số IDE/CLI đích chưa được cài — chức năng chuyển trực tiếp bị khóa (chỉ có thể Nén ngay).'}
                        </span>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setTab('bridge')}
                        >
                          <Wrench size={12} />
                          {isEn ? 'Setup & Install' : 'Cài đặt ngay'}
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* TAB 2: HANDOFF CAPSULES */}
      {tab === 'capsules' && (
        <section className="hm-card">
          <h2 className="hm-section-title">
            <Sparkles size={16} />
            {isEn ? 'Compressed Handoff Capsules' : 'Kho bản nén ngữ cảnh bàn giao (Handoff Capsules)'}
          </h2>
          {!data || data.snapshots.length === 0 ? (
            <div className="hm-empty">
              {isEn
                ? 'No handoff capsules yet. Compress a live session or let the Watchdog auto-capture when context gets high.'
                : 'Chưa có bản nén nào. Hãy bấm "Nén ngay" ở tab Giám sát hoặc để Watchdog tự nén khi gần hết context.'}
            </div>
          ) : (
            data.snapshots.map((snap) => {
              const savedPct =
                snap.sourceContextTokens > 0
                  ? Math.max(
                      0,
                      100 - (snap.compressedTokensEst / snap.sourceContextTokens) * 100,
                    ).toFixed(1)
                  : null;
              const isExpanded = expandedSnapshotId === snap.id;
              return (
                <article key={snap.id} className="hm-card">
                  <div className="hm-card-header">
                    <div>
                      <h3 className="hm-card-title">
                        <span className="hm-pill primary">
                          {APP_LABEL[snap.sourceApp] ?? snap.sourceApp}
                        </span>
                        <span>{snap.goal}</span>
                      </h3>
                      <p className="hm-card-subtitle">
                        {snap.workspacePath}
                        {snap.gitBranch ? ` · branch: ${snap.gitBranch}` : ''} ·{' '}
                        {formatTime(snap.createdAt)}
                      </p>
                    </div>
                    <div className="hm-actions-row">
                      <span className={`hm-pill ${snap.status === 'pending' ? 'warning' : 'ok'}`}>
                        {snap.status === 'pending'
                          ? (isEn ? 'PENDING' : 'CHỜ NHẬN')
                          : `${isEn ? 'CLAIMED' : 'ĐÃ NHẬN'}${snap.claimedByApp ? ` · ${snap.claimedByApp}` : ''}`}
                      </span>
                      <span className="hm-pill">
                        ~{formatTokens(snap.compressedTokensEst)} tok
                        {savedPct ? ` (-${savedPct}%)` : ''}
                      </span>
                    </div>
                  </div>

                  <div className="hm-actions-row">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setExpandedSnapshotId(isExpanded ? null : snap.id)}
                    >
                      <FileCode2 size={13} />
                      {isExpanded ? (isEn ? 'Hide Capsule' : 'Ẩn nội dung') : (isEn ? 'Preview Capsule' : 'Xem bản nén')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={Boolean(busyKey)}
                      onClick={() => void handleContinueSnapshot(snap.id, 'claude', 'clipboard')}
                    >
                      <ClipboardCopy size={13} />
                      {isEn ? 'Copy for Claude/App' : 'Copy Resume Prompt'}
                    </button>
                    <button
                      type="button"
                      className={`btn btn-secondary btn-sm${isTargetDirectHandoffReady('codex') ? '' : ' hm-btn-locked'}`}
                      disabled={Boolean(busyKey) || !isTargetDirectHandoffReady('codex')}
                      title={
                        isTargetDirectHandoffReady('codex')
                          ? isEn
                            ? 'Run Codex CLI in AMD+ In-App Runner'
                            : 'Chạy Codex CLI trực tiếp trong In-App Runner'
                          : toolStatusMap.get('codex')?.missingReason ?? 'Chưa cài Codex CLI'
                      }
                      onClick={() => void handleContinueSnapshot(snap.id, 'codex', 'in_app')}
                    >
                      <Terminal size={13} />
                      {isTargetDirectHandoffReady('codex')
                        ? (isEn ? 'Run Codex in App' : 'Chạy Codex trong App')
                        : (isEn ? 'Codex (Not installed)' : 'Codex (Chưa cài)')}
                    </button>
                    <button
                      type="button"
                      className={`btn btn-secondary btn-sm${isTargetDirectHandoffReady('claude') ? '' : ' hm-btn-locked'}`}
                      disabled={Boolean(busyKey) || !isTargetDirectHandoffReady('claude')}
                      title={
                        isTargetDirectHandoffReady('claude')
                          ? isEn
                            ? 'Run Claude CLI in AMD+ In-App Runner'
                            : 'Chạy Claude CLI trực tiếp trong In-App Runner'
                          : toolStatusMap.get('claude')?.missingReason ?? 'Chưa cài Claude CLI'
                      }
                      onClick={() => void handleContinueSnapshot(snap.id, 'claude', 'in_app')}
                    >
                      <Terminal size={13} />
                      {isTargetDirectHandoffReady('claude')
                        ? (isEn ? 'Run Claude in App' : 'Chạy Claude trong App')
                        : (isEn ? 'Claude (Not installed)' : 'Claude (Chưa cài)')}
                    </button>
                    <button
                      type="button"
                      className={`btn btn-secondary btn-sm${isTargetDirectHandoffReady('gemini_cli') ? '' : ' hm-btn-locked'}`}
                      disabled={Boolean(busyKey) || !isTargetDirectHandoffReady('gemini_cli')}
                      title={
                        isTargetDirectHandoffReady('gemini_cli')
                          ? isEn
                            ? 'Run Gemini CLI in AMD+ In-App Runner'
                            : 'Chạy Gemini CLI trực tiếp trong In-App Runner'
                          : toolStatusMap.get('gemini_cli')?.missingReason ?? 'Chưa cài Gemini CLI'
                      }
                      onClick={() => void handleContinueSnapshot(snap.id, 'gemini_cli', 'in_app')}
                    >
                      <Terminal size={13} />
                      {isTargetDirectHandoffReady('gemini_cli')
                        ? (isEn ? 'Run Gemini in App' : 'Chạy Gemini trong App')
                        : (isEn ? 'Gemini (Not installed)' : 'Gemini (Chưa cài)')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={Boolean(busyKey)}
                      onClick={() => void handleDeleteSnapshot(snap.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>

                  {isExpanded && (
                    <pre className="hm-code-preview">{snap.markdownCapsule}</pre>
                  )}
                </article>
              );
            })
          )}
        </section>
      )}

      {/* TAB 3: MCP MESH & DELEGATION */}
      {tab === 'mesh' && (
        <>
          <div className="hm-grid-2">
            {/* Delegate task card */}
            <section className="hm-card">
              <h2 className="hm-section-title">
                <Send size={16} />
                {isEn ? 'Delegate Task Between AI Apps' : 'Phân công việc giữa các App AI'}
              </h2>
              <div className="hm-field">
                <label>{isEn ? 'Workspace / Project Path' : 'Đường dẫn dự án (Workspace)'}</label>
                <input
                  type="text"
                  className="hm-input"
                  placeholder="C:\Projects\my-app"
                  value={taskWorkspace}
                  onChange={(e) => setTaskWorkspace(e.target.value)}
                />
              </div>
              <div className="hm-settings-grid">
                <div className="hm-field">
                  <label>{isEn ? 'From App' : 'Từ App'}</label>
                  <SingleSelectDropdown
                    variant="compact"
                    className="hm-select"
                    value={taskFromApp}
                    onChange={(v) => setTaskFromApp(v)}
                    options={[
                      { value: 'codex', label: 'Codex' },
                      { value: 'antigravity', label: 'Antigravity' },
                      { value: 'claude', label: 'Claude' },
                      { value: 'cursor', label: 'Cursor' },
                      { value: 'windsurf', label: 'Windsurf' },
                    ]}
                    ariaLabel={isEn ? 'From App' : 'Từ App'}
                  />
                </div>
                <div className="hm-field">
                  <label>{isEn ? 'Target App' : 'Giao cho App'}</label>
                  <SingleSelectDropdown
                    variant="compact"
                    className="hm-select"
                    value={taskTargetApp}
                    onChange={(v) => setTaskTargetApp(v)}
                    options={[
                      { value: 'antigravity', label: 'Antigravity' },
                      { value: 'claude', label: 'Claude' },
                      { value: 'codex', label: 'Codex' },
                      { value: 'cursor', label: 'Cursor' },
                      { value: 'any', label: isEn ? 'Any Available AI' : 'Bất kỳ AI nào rảnh' },
                    ]}
                    ariaLabel={isEn ? 'Target App' : 'Giao cho App'}
                  />
                </div>
                <div className="hm-field">
                  <label>{isEn ? 'Priority' : 'Độ ưu tiên'}</label>
                  <SingleSelectDropdown
                    variant="compact"
                    className="hm-select"
                    value={taskPriority}
                    onChange={(v) => setTaskPriority(v)}
                    options={[
                      { value: 'normal', label: 'Normal' },
                      { value: 'high', label: 'High' },
                      { value: 'urgent', label: 'Urgent' },
                    ]}
                    ariaLabel={isEn ? 'Priority' : 'Độ ưu tiên'}
                  />
                </div>
              </div>
              <div className="hm-field">
                <label>{isEn ? 'Task Title' : 'Tiêu đề công việc'}</label>
                <input
                  type="text"
                  className="hm-input"
                  placeholder={
                    isEn
                      ? 'e.g. Implement OAuth UI from Codex analysis'
                      : 'VD: Dựng giao diện OAuth dựa theo bản phân tích của Codex'
                  }
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                />
              </div>
              <div className="hm-field">
                <label>{isEn ? 'Instructions & Acceptance Criteria' : 'Hướng dẫn & Tiêu chí hoàn thành'}</label>
                <textarea
                  className="hm-textarea"
                  value={taskInstructions}
                  onChange={(e) => setTaskInstructions(e.target.value)}
                />
              </div>
              {(data?.artifacts.length ?? 0) > 0 && (
                <div className="hm-field">
                  <label>{isEn ? 'Attach Shared Analysis Artifacts' : 'Đính kèm bản phân tích dùng chung'}</label>
                  <div className="hm-actions-row">
                    {data!.artifacts.slice(0, 6).map((art) => {
                      const active = selectedArtifactIds.includes(art.id);
                      return (
                        <button
                          key={art.id}
                          type="button"
                          className={`btn btn-sm ${active ? 'btn-primary' : 'btn-secondary'}`}
                          onClick={() =>
                            setSelectedArtifactIds((prev) =>
                              active ? prev.filter((id) => id !== art.id) : [...prev, art.id],
                            )
                          }
                        >
                          {art.authorApp}: {art.title}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busyKey === 'create-task'}
                onClick={() => void handleCreateTask()}
              >
                <Plus size={14} />
                {isEn ? 'Create Delegated Task' : 'Tạo & đẩy việc lên MCP Mesh'}
              </button>
            </section>

            {/* Active Agents & File Locks */}
            <section className="hm-card">
              <h2 className="hm-section-title">
                <Lock size={16} />
                {isEn ? 'Connected Peer Agents & File Locks' : 'AI đang kết nối & Khóa tệp chống ghi đè'}
              </h2>
              <div>
                <strong>{isEn ? 'Registered Mesh Agents' : 'AI đồng đội đã đăng ký'}</strong>
                {!data || data.agents.length === 0 ? (
                  <p className="hm-card-subtitle">
                    {isEn
                      ? 'No agents registered yet. Connect apps in the 1-Click Bridge tab.'
                      : 'Chưa có AI nào đăng ký phiên Mesh. Hãy bật kết nối ở tab Kết nối App.'}
                  </p>
                ) : (
                  <div className="hm-actions-row" style={{ marginTop: 8 }}>
                    {data.agents.map((ag) => (
                      <span key={ag.agentId} className="hm-pill primary">
                        {APP_LABEL[ag.appKind] ?? ag.appKind} · {ag.role} ({ag.status})
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ marginTop: 8 }}>
                <strong>{isEn ? 'Exclusive File Locks' : 'Khóa tệp độc quyền đang giữ'}</strong>
                {!data || data.fileLocks.length === 0 ? (
                  <p className="hm-card-subtitle">
                    {isEn ? 'No active file locks.' : 'Hiện không có file nào bị khóa.'}
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                    {data.fileLocks.map((lk) => (
                      <div
                        key={`${lk.workspaceKey}:${lk.filePath}`}
                        className="hm-card-header"
                        style={{
                          padding: '8px 10px',
                          borderRadius: 8,
                          background: 'var(--bg-tertiary)',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: 12, fontWeight: 600 }}>{lk.filePath}</div>
                          <div className="hm-card-subtitle">
                            {lk.ownerApp} ({lk.ownerRole})
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            void handoffMeshService
                              .forceReleaseLock(lk.workspacePath, lk.filePath)
                              .then(() => loadDashboard(true))
                          }
                        >
                          <Unlock size={13} />
                          {isEn ? 'Unlock' : 'Mở khóa'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Shared Artifacts */}
          <section className="hm-card">
            <h2 className="hm-section-title">
              <GitBranch size={16} />
              {isEn ? 'Shared Codebase Analysis Artifacts' : 'Kho phân tích & kiến trúc dùng chung (Shared Artifacts)'}
            </h2>
            {!data || data.artifacts.length === 0 ? (
              <div className="hm-empty">
                {isEn
                  ? 'When Codex, Antigravity, or Claude publishes analysis via mesh_publish_artifact, it appears here for every other app to consume.'
                  : 'Khi Codex, Antigravity hoặc Claude đọc dự án và gọi mesh_publish_artifact, bản phân tích sẽ hiện tại đây để các AI khác lấy ngay mà không tốn token đọc lại.'}
              </div>
            ) : (
              data.artifacts.map((art) => {
                const open = expandedArtifactId === art.id;
                return (
                  <article key={art.id} className="hm-card">
                    <div className="hm-card-header">
                      <div>
                        <h3 className="hm-card-title">
                          <span className="hm-pill primary">
                            {APP_LABEL[art.authorApp] ?? art.authorApp}
                          </span>
                          <span className="hm-pill">{art.kind}</span>
                          <span>{art.title}</span>
                        </h3>
                        <p className="hm-card-subtitle">
                          {art.workspacePath} · ~{formatTokens(art.tokensEst)} tok ·{' '}
                          {formatTime(art.createdAt)}
                        </p>
                      </div>
                      <div className="hm-actions-row">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setExpandedArtifactId(open ? null : art.id)}
                        >
                          {open ? (isEn ? 'Hide' : 'Thu gọn') : (isEn ? 'Read' : 'Xem chi tiết')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            void handoffMeshService
                              .deleteArtifact(art.id)
                              .then(() => loadDashboard(true))
                          }
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                    {open && <pre className="hm-code-preview">{art.contentMd}</pre>}
                  </article>
                );
              })
            )}
          </section>

          {/* Delegated Tasks Queue */}
          <section className="hm-card">
            <h2 className="hm-section-title">
              <Layers size={16} />
              {isEn ? 'Delegated Tasks Queue' : 'Hàng đợi công việc phân công giữa các AI'}
            </h2>
            {!data || data.tasks.length === 0 ? (
              <div className="hm-empty">
                {isEn
                  ? 'No delegated tasks yet.'
                  : 'Chưa có công việc nào được phân công giữa các app.'}
              </div>
            ) : (
              data.tasks.map((task) => (
                <article key={task.id} className="hm-card">
                  <div className="hm-card-header">
                    <div>
                      <h3 className="hm-card-title">
                        <span className="hm-pill primary">
                          {APP_LABEL[task.fromApp] ?? task.fromApp} →{' '}
                          {APP_LABEL[task.targetApp] ?? task.targetApp}
                        </span>
                        <span>{task.title}</span>
                      </h3>
                      <p className="hm-card-subtitle">
                        {task.workspacePath} · {formatTime(task.updatedAt)}
                      </p>
                    </div>
                    <span
                      className={`hm-pill ${
                        task.status === 'completed'
                          ? 'ok'
                          : task.status === 'failed'
                            ? 'critical'
                            : 'warning'
                      }`}
                    >
                      {task.status}
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--text-primary)' }}>
                    {task.instructions}
                  </p>
                  {task.resultSummary && (
                    <div className="hm-code-preview">{task.resultSummary}</div>
                  )}
                  <div className="hm-actions-row">
                    {task.status !== 'completed' && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          void handoffMeshService
                            .updateTaskStatus(task.id, task.targetApp, 'completed')
                            .then(() => loadDashboard(true))
                        }
                      >
                        <CheckCircle2 size={13} />
                        {isEn ? 'Mark Completed' : 'Đánh dấu hoàn tất'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        void handoffMeshService.deleteTask(task.id).then(() => loadDashboard(true))
                      }
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </article>
              ))
            )}
          </section>
        </>
      )}

      {/* TAB 4: 1-CLICK MCP BRIDGE & PREREQUISITES */}
      {tab === 'bridge' && (
        <>
        <section className="hm-card">
          <div className="hm-card-header">
            <div>
              <h2 className="hm-section-title">
                <Link2 size={16} />
                {isEn ? '1-Click Cross-App MCP Bridge & Skill Setup' : 'Kết nối MCP 1-Click giữa các App Desktop'}
              </h2>
              <p className="hm-card-subtitle">
                {isEn
                  ? 'Safely merges the `amdpit-mesh` MCP server (backed up as .amd-backup) and installs the automatic Handoff & Mesh Skill for each app.'
                  : 'Tự động sao lưu (.amd-backup), gắn mục MCP `amdpit-mesh` (giữ nguyên toàn bộ MCP cũ) và cài Skill tự động nhận bàn giao cho từng app.'}
              </p>
            </div>
            <div className="hm-actions-row">
              <span className={`hm-pill ${data?.bridge.hostReady ? 'ok' : 'critical'}`}>
                WS Host: {data?.bridge.hostReady ? 'Ready' : 'Offline'}
              </span>
              <span className={`hm-pill ${data?.bridge.cliInstalled ? 'ok' : 'warning'}`}>
                amdpit-cli: {data?.bridge.cliInstalled ? 'Installed' : 'Auto-install on connect'}
              </span>
            </div>
          </div>

          <div className="hm-grid-2">
            {(data?.bridge.targets ?? []).map((target) => (
              <article key={target.id} className="hm-card">
                <div className="hm-card-header">
                  <div>
                    <h3 className="hm-card-title">{target.name}</h3>
                    <div className="hm-actions-row" style={{ marginTop: 6 }}>
                      <span className={`hm-pill ${target.detectedOnDisk ? 'ok' : ''}`}>
                        {target.detectedOnDisk
                          ? (isEn ? 'Detected' : 'Đã phát hiện')
                          : (isEn ? 'Not detected' : 'Chưa thấy thư mục')}
                      </span>
                      <span className={`hm-pill ${target.mcpConfigured ? 'ok' : 'warning'}`}>
                        MCP: {target.mcpConfigured ? (isEn ? 'Connected' : 'Đã gắn') : (isEn ? 'Off' : 'Chưa gắn')}
                      </span>
                      {target.skillPath && (
                        <span className={`hm-pill ${target.skillInstalled ? 'ok' : ''}`}>
                          Skill: {target.skillInstalled ? 'OK' : 'Off'}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${target.mcpConfigured ? 'btn-secondary' : 'btn-primary'}`}
                    disabled={Boolean(busyKey)}
                    onClick={() => void handleToggleBridge(target.id, target.mcpConfigured)}
                  >
                    {target.mcpConfigured ? <Unplug size={13} /> : <Link2 size={13} />}
                    {busyKey === `bridge:${target.id}`
                      ? '...'
                      : target.mcpConfigured
                        ? (isEn ? 'Disconnect' : 'Ngắt kết nối')
                        : (isEn ? '1-Click Connect' : 'Kết nối 1-Click')}
                  </button>
                </div>

                <div className="hm-bridge-meta">
                  <span>Config ({target.configFormat}): {target.configPath}</span>
                  {target.skillPath && <span>Skill: {target.skillPath}</span>}
                </div>
              </article>
            ))}
          </div>
        </section>
          <section className="hm-card">
            <div className="hm-card-header">
              <div>
                <h2 className="hm-section-title">
                  <Wrench size={16} />
                  {isEn ? 'System Prerequisites (Required for AI CLIs & MCP Mesh)' : 'Công cụ nền cần thiết (Node.js, npm, Git, uv, amdpit-cli)'}
                </h2>
                <p className="hm-card-subtitle">
                  {isEn
                    ? 'Install missing prerequisites with 1 click directly inside AMD+ In-App Runner.'
                    : 'Kiểm tra và cài nhanh công cụ nền ngay trong AMD+ mà không cần mở thêm cửa sổ dòng lệnh ngoài.'}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void loadDashboard(false)}
              >
                <RefreshCw size={13} />
                {isEn ? 'Re-scan' : 'Quét lại'}
              </button>
            </div>

            <div className="hm-prereq-strip">
              {(data?.prerequisites ?? []).map((pre) => (
                <div key={pre.id} className="hm-prereq-item">
                  <div>
                    <div className="hm-prereq-name">{pre.name}</div>
                    <div className="hm-prereq-path" title={pre.path ?? ''}>
                      {pre.installed
                        ? pre.path
                        : isEn
                          ? 'Not installed'
                          : 'Chưa phát hiện trên máy'}
                    </div>
                  </div>
                  <div className="hm-actions-row">
                    <span className={`hm-pill ${pre.installed ? 'ok' : 'warning'}`}>
                      {pre.installed ? (isEn ? 'Ready' : 'Sẵn sàng') : (isEn ? 'Missing' : 'Thiếu')}
                    </span>
                    {!pre.installed && pre.id === 'amdpit_cli' && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={Boolean(busyKey)}
                        onClick={() => {
                          setBusyKey('install:amdpit_cli');
                          void invoke('desktop_cli_install')
                            .then(async () => {
                              for (let i = 0; i < 40; i += 1) {
                                const st = await invoke<{ phase?: string; installed?: boolean; error?: string | null }>('desktop_cli_status');
                                if (st.phase === 'completed' || st.installed) break;
                                if (st.phase === 'failed' || st.phase === 'cancelled') {
                                  throw new Error(st.error || st.phase);
                                }
                                await new Promise((r) => setTimeout(r, 250));
                              }
                              await loadDashboard(true);
                              setNotice({
                                text: isEn
                                  ? 'Installed amdpit-cli V2.0.0 from AMD+.'
                                  : 'Đã cài đặt amdpit-cli V2.0.0 trực tiếp từ AMD+.',
                                tone: 'info',
                              });
                            })
                            .catch((err: unknown) => {
                              setNotice({ text: String(err), tone: 'error' });
                            })
                            .finally(() => setBusyKey(null));
                        }}
                      >
                        <Download size={12} />
                        {isEn ? 'Install from AMD+' : 'Cài từ AMD+'}
                      </button>
                    )}
                    {!pre.installed && pre.installCommand && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={Boolean(busyKey)}
                        onClick={() =>
                          void handleInstallCommandInApp(pre.name, pre.id, pre.installCommand!)
                        }
                      >
                        <Download size={12} />
                        {isEn ? 'Install' : 'Cài'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="hm-card">
            <div className="hm-card-header">
              <div>
                <h2 className="hm-section-title">
                  <Download size={16} />
                  {isEn ? 'AI IDEs & CLIs Installation Matrix' : 'Cài đặt IDE & CLI cho từng nền tảng AI'}
                </h2>
                <p className="hm-card-subtitle">
                  {isEn
                    ? 'Direct handoff buttons unlock automatically once the target AI CLI or IDE is detected on disk. Missing tools remain Compress-Only.'
                    : 'Khi IDE/CLI đích chưa cài, hệ thống khóa chuyển trực tiếp và chỉ cho phép Nén ngay. Cài đặt xong & bấm Quét lại để mở khóa chuyển trực tiếp trong app.'}
                </p>
              </div>
            </div>

            <div className="hm-grid-2">
              {(data?.toolStatuses ?? []).map((tool) => (
                <article key={tool.id} className="hm-card">
                  <div className="hm-card-header">
                    <div>
                      <h3 className="hm-card-title">{tool.name}</h3>
                      <div className="hm-actions-row" style={{ marginTop: 6 }}>
                        <span className={`hm-pill ${tool.ideInstalled ? 'ok' : ''}`}>
                          IDE: {tool.ideInstalled ? (isEn ? 'Installed' : 'Đã cài') : (isEn ? 'Missing' : 'Chưa cài')}
                        </span>
                        {tool.cliName && (
                          <span className={`hm-pill ${tool.cliInstalled ? 'ok' : 'warning'}`}>
                            CLI ({tool.cliName}): {tool.cliInstalled ? (isEn ? 'Installed' : 'Đã cài') : (isEn ? 'Missing' : 'Chưa cài')}
                          </span>
                        )}
                        <span className={`hm-pill ${tool.canDirectHandoff ? 'ok' : 'critical'}`}>
                          {tool.canDirectHandoff
                            ? (isEn ? 'Direct Handoff OK' : 'Chuyển trực tiếp: Bật')
                            : (isEn ? 'Compress Only' : 'Chỉ Nén ngay')}
                        </span>
                      </div>
                    </div>
                  </div>

                  <p className="hm-card-subtitle">{isEn ? tool.notesEn : tool.notesVi}</p>

                  {(tool.cliPath || tool.idePath) && (
                    <div className="hm-bridge-meta">
                      {tool.idePath && <span>IDE: {tool.idePath}</span>}
                      {tool.cliPath && <span>CLI: {tool.cliPath}</span>}
                    </div>
                  )}

                  {tool.installCliCommand && (
                    <div className="hm-cmd-box">
                      <code>{tool.installCliCommand}</code>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          void writeText(tool.installCliCommand!);
                          setNotice({
                            text: isEn ? 'Copied install command.' : 'Đã sao chép lệnh cài đặt.',
                            tone: 'info',
                          });
                        }}
                      >
                        <ClipboardCopy size={12} />
                      </button>
                    </div>
                  )}

                  <div className="hm-actions-row">
                    {tool.installCliCommand && !tool.cliInstalled && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={Boolean(busyKey)}
                        onClick={() =>
                          void handleInstallCommandInApp(tool.name, tool.id, tool.installCliCommand!)
                        }
                      >
                        <Download size={13} />
                        {isEn ? 'Install CLI in App' : 'Cài CLI trong App'}
                      </button>
                    )}
                    {tool.installIdeCommand && !tool.ideInstalled && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={Boolean(busyKey)}
                        onClick={() =>
                          void handleInstallCommandInApp(`${tool.name} IDE`, tool.id, tool.installIdeCommand!)
                        }
                      >
                        <AppWindow size={13} />
                        {isEn ? 'Install IDE (winget)' : 'Cài IDE (winget)'}
                      </button>
                    )}
                    {tool.cliInstalled && tool.cliName && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          void runCommandInTab({
                            title: tool.name,
                            appKind: tool.id,
                            command: tool.cliName!,
                            cwd: taskWorkspace || null,
                          }).then(() => setTab('runner'));
                        }}
                      >
                        <Play size={12} />
                        {isEn ? 'Run CLI in App' : 'Mở CLI trong App'}
                      </button>
                    )}
                    {tool.ideInstalled && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          void launchIde(tool.id, taskWorkspace || null)
                            .then((msg) => setNotice({ text: msg, tone: 'info' }))
                            .catch((err) => setNotice({ text: String(err), tone: 'error' }))
                        }
                      >
                        <AppWindow size={12} />
                        {isEn ? 'Open IDE' : 'Mở IDE'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void openUrl(tool.downloadUrl)}
                    >
                      <ExternalLink size={12} />
                      {isEn ? 'Download' : 'Trang tải'}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </>
      )}

      {/* TAB 6: IN-APP IDE & CLI RUNNER */}
      {tab === 'runner' && (
        <InAppTerminalHub
          workspacePath={taskWorkspace}
          onWorkspacePathChange={setTaskWorkspace}
          toolStatuses={data?.toolStatuses ?? []}
          isEn={isEn}
          onNotice={(text, tone) => setNotice({ text, tone })}
        />
      )}
      <ResourceInstallGuardModal
        prompt={guardPrompt}
        busy={Boolean(busyKey)}
        onClose={() => setGuardPrompt(null)}
      />
    </main>
  );
}
