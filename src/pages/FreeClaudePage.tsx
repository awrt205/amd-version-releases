import { useCallback, useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { openUrl } from '@tauri-apps/plugin-opener';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  CheckCircle2,
  ClipboardCopy,
  Code2,
  Download,
  ExternalLink,
  KeyRound,
  Play,
  RefreshCw,
  Rocket,
  Save,
  Search,
  Server,
  Sliders,
  Square,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  FCC_INTEGRATIONS,
  FCC_PROVIDERS,
  FCC_REASONING_EFFORTS,
  type FccProviderCategory,
  type FccProviderSpec,
} from '../data/freeClaudeCatalog';
import { InAppTerminalHub } from '../components/terminal/InAppTerminalHub';
import { ManualHelpIconButton } from '../components/ManualHelpIconButton';
import { PlatformGroupSwitcher } from '../components/platform/PlatformGroupSwitcher';
import { SingleSelectDropdown } from '../components/SingleSelectDropdown';
import {
  ResourceInstallGuardModal,
  type ResourceInstallGuardPrompt,
} from '../components/ResourceInstallGuardModal';
import { subscribeTerminalExit, useInAppTerminalStore } from '../stores/useInAppTerminalStore';
import { useAppPreloadStore } from '../stores/useAppPreloadStore';
import {
  findGroupByPlatform,
  resolveGroupChildName,
  usePlatformLayoutStore,
} from '../stores/usePlatformLayoutStore';
import { useRemoteConfigStore } from '../stores/useRemoteConfigStore';
import { getPlatformLabel } from '../utils/platformMeta';
import type { PlatformId } from '../types/platform';
import { useToastState } from '../hooks/useToastState';
import './FreeClaudePage.css';

interface FccBinaryStatus {
  id: string;
  label: string;
  command: string;
  installed: boolean;
  path: string | null;
  installCommand?: string;
  installHint?: string;
  requiresRuntime?: string | null;
  docsUrl?: string;
}

interface FreeClaudeStatus {
  uvInstalled: boolean;
  uvPath: string | null;
  fccInstalled: boolean;
  fccServerPath: string | null;
  claudeCliInstalled: boolean;
  claudeCliPath: string | null;
  serverRunning: boolean;
  builtInServerRunning: boolean;
  serverUrl: string;
  adminUrl: string;
  envFilePath: string;
  envValues: Record<string, string>;
  liveModels: string[];
  serverLogs: string[];
  harnesses: FccBinaryStatus[];
  installCommand: string;
  updateCommand: string;
  uninstallCommand: string;
  voiceLocalInstallCommand: string;
}

interface FccProbeResult {
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  endpoint: string;
  models: string[];
  message: string;
}

type FreeClaudeTab = 'overview' | 'providers' | 'routing' | 'api';

interface FreeClaudePageProps {
  embedded?: boolean;
}

export function FreeClaudePage({ embedded = false }: FreeClaudePageProps) {
  const { t } = useTranslation();
  const { platformGroups } = usePlatformLayoutStore();
  const remoteHiddenPlatformIds = useRemoteConfigStore((s) => s.hiddenPlatformIds);
  const currentPlatformId: PlatformId = 'free_claude';
  const currentGroup = useMemo(
    () => findGroupByPlatform(platformGroups, currentPlatformId),
    [platformGroups],
  );
  const switchOptions = useMemo(() => {
    const hiddenSet = new Set(remoteHiddenPlatformIds);
    const source = currentGroup ? currentGroup.platformIds : [currentPlatformId];
    const visible = source.filter((id) => id === currentPlatformId || !hiddenSet.has(id));
    const list = visible.length > 0 ? visible : [currentPlatformId];
    return list.map((platformId) => ({
      platformId,
      label: currentGroup
        ? resolveGroupChildName(currentGroup, platformId, getPlatformLabel(platformId, t))
        : getPlatformLabel(platformId, t),
    }));
  }, [currentGroup, remoteHiddenPlatformIds, t]);
  const currentDisplayName = currentGroup
    ? resolveGroupChildName(currentGroup, currentPlatformId, getPlatformLabel(currentPlatformId, t))
    : getPlatformLabel(currentPlatformId, t);

  const preloadedStatus = useAppPreloadStore(
    (s) => s.freeClaudeStatus as FreeClaudeStatus | null,
  );
  const setPreloadedStatus = useAppPreloadStore((s) => s.setFreeClaudeStatus);

  const [tab, setTab] = useState<FreeClaudeTab>('overview');
  const [status, setStatusLocal] = useState<FreeClaudeStatus | null>(preloadedStatus);
  const setStatus = useCallback(
    (next: FreeClaudeStatus | null) => {
      setStatusLocal(next);
      if (next) setPreloadedStatus(next);
    },
    [setPreloadedStatus],
  );
  const [loading, setLoading] = useState<boolean>(!preloadedStatus);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [guardPrompt, setGuardPrompt] = useState<ResourceInstallGuardPrompt | null>(null);
  const [notice, setNotice] = useToastState<{ text: string; tone: 'info' | 'error' } | null>(null, 'info');
  useEffect(() => {
    if (!notice || notice.tone !== 'info') return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Providers filter & inline config state
  const [providerSearch, setProviderSearch] = useState('');
  const [providerCat, setProviderCat] = useState<'all' | FccProviderCategory>('all');
  const [editingProvider, setEditingProvider] = useState<FccProviderSpec | null>(null);
  const [keyDraft, setKeyDraft] = useState('');
  const [extraKeyDraft, setExtraKeyDraft] = useState('');
  const [fallbackKeysDraft, setFallbackKeysDraft] = useState('');
  const [probeResult, setProbeResult] = useState<FccProbeResult | null>(null);

  // Routing & server config drafts (khởi tạo đồng bộ từ snapshot để không nháy input khi mở trang)
  const initialEnv = preloadedStatus?.envValues ?? {};
  const [modelMain, setModelMain] = useState(
    () => initialEnv.MODEL || 'nvidia_nim/nvidia/nemotron-3-ultra-550b-a55b',
  );
  const [modelFable, setModelFable] = useState(() => initialEnv.MODEL_FABLE || '');
  const [modelOpus, setModelOpus] = useState(() => initialEnv.MODEL_OPUS || '');
  const [modelSonnet, setModelSonnet] = useState(() => initialEnv.MODEL_SONNET || '');
  const [modelHaiku, setModelHaiku] = useState(() => initialEnv.MODEL_HAIKU || '');
  const [defaultEffort, setDefaultEffort] = useState(
    () => initialEnv.REASONING_EFFORT || 'from_client',
  );
  const [fallbackModels, setFallbackModels] = useState(() => initialEnv.FALLBACK_MODELS || '');
  const [portDraft, setPortDraft] = useState(() => initialEnv.PORT || '8082');
  const [proxyTokenDraft, setProxyTokenDraft] = useState(
    () => initialEnv.FCC_PROXY_API_KEY || initialEnv.PROXY_API_KEY || '',
  );
  const [workspacePath, setWorkspacePath] = useState('');
  const [showTerminal, setShowTerminal] = useState(false);

  const runCommandInTab = useInAppTerminalStore((s) => s.runCommandInTab);

  const loadStatus = useCallback(
    async (silent = false, forceRefresh = false, deepScan = false) => {
      if (!silent) setLoading(true);
      try {
        const next = await invoke<FreeClaudeStatus>('free_claude_get_status', {
          forceRefresh,
          deepScan,
        });
        setStatus(next);
        const env = next.envValues ?? {};
        setModelMain(env.MODEL || 'nvidia_nim/nvidia/nemotron-3-ultra-550b-a55b');
        setModelFable(env.MODEL_FABLE || '');
        setModelOpus(env.MODEL_OPUS || '');
        setModelSonnet(env.MODEL_SONNET || '');
        setModelHaiku(env.MODEL_HAIKU || '');
        setDefaultEffort(env.REASONING_EFFORT || 'from_client');
        setFallbackModels(env.FALLBACK_MODELS || '');
        setPortDraft(env.PORT || '8082');
        setProxyTokenDraft(env.FCC_PROXY_API_KEY || env.PROXY_API_KEY || '');
        if (deepScan) {
          const foundCount = next.harnesses.filter((h) => h.installed).length;
          setNotice({
            text: `Quét sâu toàn máy hoàn tất — phát hiện ${foundCount}/${next.harnesses.length} AI CLI sẵn sàng trên các ổ đĩa.`,
            tone: 'info',
          });
        }
      } catch (err) {
        setNotice({ text: String(err), tone: 'error' });
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [setStatus],
  );

  useEffect(() => {
    void loadStatus(Boolean(preloadedStatus));
  }, [loadStatus]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep FreeClaudePage synced automatically with the global continuous deep-scan store
  useEffect(() => {
    if (preloadedStatus) {
      setStatusLocal(preloadedStatus);
      setLoading(false);
    }
  }, [preloadedStatus]);

  // Auto-refresh CLI detection immediately after an in-app CLI installation finishes
  useEffect(() => {
    return subscribeTerminalExit((_sessionId, appKind) => {
      if (appKind.startsWith('cli-install:')) {
        void loadStatus(true, true, false);
      }
    });
  }, [loadStatus]);

  const handleStartBuiltInServer = async () => {
    if (busyKey) return;
    setBusyKey('server:start');
    setNotice(null);
    try {
      const next = await invoke<FreeClaudeStatus>('free_claude_start_server');
      setStatus(next);
      setNotice({
        text: `Free Claude Server nội bộ đã khởi chạy thành công tại ${next.serverUrl}!`,
        tone: 'info',
      });
    } catch (err) {
      setNotice({ text: String(err), tone: 'error' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleStopBuiltInServer = async () => {
    if (busyKey) return;
    setBusyKey('server:stop');
    setNotice(null);
    try {
      const next = await invoke<FreeClaudeStatus>('free_claude_stop_server');
      setStatus(next);
      setNotice({
        text: 'Đã dừng Free Claude Server nội bộ.',
        tone: 'info',
      });
    } catch (err) {
      setNotice({ text: String(err), tone: 'error' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleLaunchHarness = async (harness: FccBinaryStatus) => {
    if (!harness.installed) {
      setGuardPrompt({
        title: 'Chưa cài đặt tài nguyên cần thiết',
        resourceName: harness.label,
        description: `Bạn cần cài đặt ${harness.label} trên máy trước khi chạy cùng Free Claude. Bấm bên dưới để AMD+ tự động cài đặt ngay trong Terminal tích hợp.`,
        actionLabel: `Cài đặt ${harness.label} ngay`,
        onInstall: () => void handleInstallHarness(harness),
      });
      return;
    }
    if (!status?.serverRunning) {
      try {
        const next = await invoke<FreeClaudeStatus>('free_claude_start_server');
        setStatus(next);
      } catch (err) {
        setNotice({ text: String(err), tone: 'error' });
        return;
      }
    }
    await runInApp(`${harness.label} (Free Claude)`, harness.command, 'free_claude');
  };

  const handleInstallHarness = async (harness: FccBinaryStatus) => {
    const installCmd = harness.installCommand?.trim();
    if (!installCmd) {
      if (harness.docsUrl) {
        void openUrl(harness.docsUrl);
      }
      return;
    }
    await runInApp(
      `Cài đặt ${harness.label}`,
      installCmd,
      `cli-install:${harness.id}`,
    );
    setNotice({
      text: `Đang cài đặt ${harness.label} tự động trong In-App Terminal (tự kiểm tra runtime & nạp PATH). Sau khi cài xong, bấm "Làm mới" hoặc đóng tab để tự động chuyển sang Sẵn sàng.`,
      tone: 'info',
    });
  };

  const runInApp = useCallback(
    async (title: string, command: string, appKind = 'free_claude') => {
      setShowTerminal(true);
      setNotice(null);
      try {
        await runCommandInTab({
          title,
          appKind,
          command,
          cwd: workspacePath.trim() || null,
        });
        setNotice({
          text: `Đang chạy "${title}" ngay trong AMD+ In-App Terminal.`,
          tone: 'info',
        });
      } catch (err) {
        setNotice({ text: String(err), tone: 'error' });
      }
    },
    [runCommandInTab, workspacePath],
  );

  const filteredProviders = useMemo(() => {
    const q = providerSearch.trim().toLowerCase();
    return FCC_PROVIDERS.filter((p) => {
      if (providerCat !== 'all' && p.category !== providerCat) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.envKey.toLowerCase().includes(q) ||
        p.exampleModel.toLowerCase().includes(q)
      );
    });
  }, [providerSearch, providerCat]);

  const configuredProvidersCount = useMemo(() => {
    const env = status?.envValues ?? {};
    return FCC_PROVIDERS.filter((p) => Boolean(env[p.envKey]?.trim())).length;
  }, [status?.envValues]);

  const openProviderEditor = (spec: FccProviderSpec) => {
    const env = status?.envValues ?? {};
    setEditingProvider(spec);
    setKeyDraft(env[spec.envKey] || (spec.category === 'local' ? spec.defaultBaseUrl ?? '' : ''));
    setExtraKeyDraft(spec.extraEnv ? env[spec.extraEnv] || '' : '');
    const extras: string[] = [];
    for (let i = 2; i <= 5; i++) {
      const k = env[`${spec.envKey}_${i}`];
      if (k) extras.push(k);
    }
    setFallbackKeysDraft(extras.join('\n'));
    setProbeResult(null);
  };

  const handleSaveProvider = async () => {
    if (!editingProvider) return;
    setBusyKey('save-provider');
    setNotice(null);
    try {
      const updates: Record<string, string> = {
        [editingProvider.envKey]: keyDraft.trim(),
      };
      if (editingProvider.extraEnv) {
        updates[editingProvider.extraEnv] = extraKeyDraft.trim();
      }
      const extraLines = fallbackKeysDraft
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      for (let i = 2; i <= 5; i++) {
        updates[`${editingProvider.envKey}_${i}`] = extraLines[i - 2] ?? '';
      }
      await invoke('free_claude_save_env', { updates });
      setNotice({
        text: `Đã lưu cấu hình ${editingProvider.name} vào ~/.fcc/.env.`,
        tone: 'info',
      });
      await loadStatus(true);
    } catch (err) {
      setNotice({ text: String(err), tone: 'error' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleProbeProvider = async () => {
    if (!editingProvider) return;
    const baseUrl =
      editingProvider.category === 'local'
        ? keyDraft.trim() || editingProvider.defaultBaseUrl || ''
        : editingProvider.defaultBaseUrl || extraKeyDraft.trim();
    if (!baseUrl) {
      setProbeResult({
        ok: false,
        statusCode: null,
        latencyMs: 0,
        endpoint: '',
        models: [],
        message: 'Provider này cần nhập Base URL trước khi kiểm tra kết nối.',
      });
      return;
    }
    setBusyKey('probe-provider');
    try {
      const res = await invoke<FccProbeResult>('free_claude_probe_provider', {
        providerId: editingProvider.id,
        baseUrl,
        apiKey: editingProvider.category === 'local' ? null : keyDraft.trim() || null,
      });
      setProbeResult(res);
    } catch (err) {
      setNotice({ text: String(err), tone: 'error' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveRouting = async () => {
    setBusyKey('save-routing');
    setNotice(null);
    try {
      await invoke('free_claude_save_env', {
        updates: {
          MODEL: modelMain.trim(),
          MODEL_FABLE: modelFable.trim(),
          MODEL_OPUS: modelOpus.trim(),
          MODEL_SONNET: modelSonnet.trim(),
          MODEL_HAIKU: modelHaiku.trim(),
          REASONING_EFFORT: defaultEffort,
          FALLBACK_MODELS: fallbackModels.trim(),
          PORT: portDraft.trim() || '8082',
          FCC_PROXY_API_KEY: proxyTokenDraft.trim(),
        },
      });
      setNotice({
        text: 'Đã lưu cấu hình Model Routing, Fallback & Server vào ~/.fcc/.env. Khởi động lại fcc-server nếu bạn đổi Port.',
        tone: 'info',
      });
      await loadStatus(true);
    } catch (err) {
      setNotice({ text: String(err), tone: 'error' });
    } finally {
      setBusyKey(null);
    }
  };

  const serverUrl = status?.serverUrl || 'http://127.0.0.1:8082';
  const adminUrl = status?.adminUrl || 'http://127.0.0.1:8082/admin';

  const content = (
    <div className={`free-claude-page${embedded ? ' is-embedded' : ''}`}>
      {!embedded && (
        <>
          <div className="page-top-strip">
            <div className="page-top-strip-left">
              <span className="page-top-strip-label">
                {t('settings.general.accountManagement', 'Account')}
              </span>
              <ManualHelpIconButton
                className="platform-header-help"
                handbookId="free-claude"
              />
            </div>
            <div className="page-top-strip-right-placeholder" aria-hidden="true" />
          </div>
          <div className="page-tabs-row page-tabs-center page-tabs-row-with-leading" style={{ marginBottom: 14 }}>
            <div className="page-tabs-leading">
              <PlatformGroupSwitcher
                currentPlatformId={currentPlatformId}
                currentLabel={currentDisplayName}
                options={switchOptions}
                currentGroupId={currentGroup?.id ?? null}
              />
            </div>
            <div className="page-tabs-trailing-placeholder" aria-hidden="true" />
          </div>
        </>
      )}
      <header className="fcc-header">
        <div className="fcc-header-left">
          <h1>
            <span>Free Claude</span>
            <span className={`fcc-status-pill ${status?.serverRunning ? 'ok' : 'idle'}`}>
              {status?.serverRunning ? `Đang chạy · ${serverUrl}` : 'Đang tắt'}
            </span>
          </h1>
          <p>
            Proxy đa mô hình tích hợp trực tiếp trong AMD+: kết nối Claude Code, Codex, Antigravity
            CLI và các công cụ lập trình tới 61 nhà cung cấp miễn phí / local / OAuth không cần cài
            đặt ngoài.
          </p>
        </div>
        <div className="fcc-header-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShowTerminal((v) => !v)}
          >
            <Terminal size={14} />
            <span>{showTerminal ? 'Ẩn Terminal' : 'Mở Terminal'}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={loading}
            onClick={() => void loadStatus(false, true, false)}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            <span>Làm mới</span>
          </button>
        </div>
      </header>

      {notice && (
        <div className={`fcc-banner ${notice.tone}`}>
          <span>{notice.text}</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setNotice(null)}
          >
            ×
          </button>
        </div>
      )}

      <nav className="fcc-tabs" role="tablist">
        <button
          type="button"
          className={`fcc-tab${tab === 'overview' ? ' active' : ''}`}
          onClick={() => setTab('overview')}
        >
          <Server size={15} />
          <span>Tổng quan &amp; Server</span>
        </button>
        <button
          type="button"
          className={`fcc-tab${tab === 'providers' ? ' active' : ''}`}
          onClick={() => setTab('providers')}
        >
          <KeyRound size={15} />
          <span>61 Providers</span>
          <span className="fcc-tab-badge">{configuredProvidersCount}</span>
        </button>
        <button
          type="button"
          className={`fcc-tab${tab === 'routing' ? ' active' : ''}`}
          onClick={() => setTab('routing')}
        >
          <Sliders size={15} />
          <span>Định tuyến Model</span>
        </button>
        <button
          type="button"
          className={`fcc-tab${tab === 'api' ? ' active' : ''}`}
          onClick={() => setTab('api')}
        >
          <Code2 size={15} />
          <span>API &amp; Tích hợp</span>
        </button>
      </nav>

      {/* TAB 1: OVERVIEW & SERVER */}
      {tab === 'overview' && (
        <>
          <div className="fcc-kpi-grid">
            <div className="fcc-kpi">
              <span>Động cơ Free Claude</span>
              <strong className="is-ok">Tích hợp sẵn</strong>
              <small>Chạy trực tiếp bên trong AMD+ (không cần Python/uv)</small>
            </div>
            <div className="fcc-kpi">
              <span>Free Claude Proxy Server</span>
              <strong className={status?.serverRunning ? 'is-ok' : ''}>
                {status?.serverRunning ? 'Đang chạy' : 'Đang tắt'}
              </strong>
              <small>{serverUrl} · {status?.liveModels.length ?? 0} model khả dụng</small>
            </div>
            <div className="fcc-kpi">
              <span>Providers đã cấu hình</span>
              <strong>{configuredProvidersCount} / {FCC_PROVIDERS.length}</strong>
              <small>{status?.envFilePath || '~/.fcc/.env'}</small>
            </div>
            <div className="fcc-kpi">
              <span>Claude CLI trên máy</span>
              <strong className={status?.claudeCliInstalled ? 'is-ok' : 'is-warn'}>
                {status?.claudeCliInstalled ? 'Sẵn sàng' : 'Chưa phát hiện'}
              </strong>
              <small>{status?.claudeCliPath || 'Tự động kết nối tới server nội bộ khi chạy'}</small>
            </div>
          </div>

          <section className="fcc-card">
            <div className="fcc-card-head">
              <div>
                <h3>
                  <Rocket size={16} />
                  <span>Điều khiển Máy chủ Free Claude nội bộ</span>
                </h3>
                <p className="fcc-muted">
                  Khởi chạy trực tiếp Proxy Server Anthropic/OpenAI ngay bên trong AMD+ (mặc định{' '}
                  <code>{serverUrl}</code>) — không cần cài đặt bên ngoài.
                </p>
              </div>
            </div>
            <div className="fcc-actions-wrap">
              {!status?.serverRunning ? (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={Boolean(busyKey)}
                  onClick={() => void handleStartBuiltInServer()}
                >
                  <Play size={13} />
                  <span>
                    {busyKey === 'server:start'
                      ? 'Đang khởi chạy...'
                      : 'Khởi chạy Free Claude Server'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={Boolean(busyKey)}
                  onClick={() => void handleStopBuiltInServer()}
                >
                  <Square size={13} />
                  <span>
                    {busyKey === 'server:stop' ? 'Đang dừng...' : 'Dừng Free Claude Server'}
                  </span>
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setTab('providers')}
              >
                <KeyRound size={13} />
                <span>Cấu hình API Key (61 Providers)</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setTab('routing')}
              >
                <Sliders size={13} />
                <span>Định tuyến Model</span>
              </button>
            </div>
            {status?.serverLogs && status.serverLogs.length > 0 && (
              <pre
                style={{
                  margin: 0,
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'var(--bg-tertiary)',
                  border: '1px solid var(--border)',
                  fontSize: 11.5,
                  maxHeight: 130,
                  overflowY: 'auto',
                }}
              >
                {status.serverLogs.slice(-12).join('\n')}
              </pre>
            )}
          </section>

          <section className="fcc-card">
            <div className="fcc-card-head">
              <div>
                <h3>
                  <Activity size={16} />
                  <span>Khởi chạy nhanh Coding CLI qua Free Claude nội bộ</span>
                </h3>
                <p className="fcc-muted">
                  Tự động bật Free Claude Server và nạp sẵn <code>ANTHROPIC_BASE_URL</code> /{' '}
                  <code>OPENAI_BASE_URL</code> vào phiên Terminal trong App.
                </p>
              </div>
              <input
                type="text"
                className="fcc-ws-input"
                placeholder="Đường dẫn dự án (vd: C:\Projects\app)..."
                value={workspacePath}
                onChange={(e) => setWorkspacePath(e.target.value)}
              />
            </div>
            <div className="fcc-harness-grid">
              {(status?.harnesses ?? []).map((h) => (
                <div key={h.id} className="fcc-harness-card">
                  <div>
                    <div className="fcc-harness-title">
                      <strong>{h.label}</strong>
                      <span className={`fcc-mini-badge ${h.installed ? 'ok' : ''}`}>
                        {h.installed ? 'Sẵn sàng' : 'Chưa thấy CLI'}
                      </span>
                    </div>
                    {h.path ? (
                      <div className="fcc-harness-path" title={h.path}>
                        {h.path}
                      </div>
                    ) : (
                      h.installHint && (
                        <div className="fcc-harness-hint" title={h.installHint}>
                          {h.installHint}
                        </div>
                      )
                    )}
                  </div>
                  <div className="fcc-harness-actions">
                    {h.installed ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => void handleLaunchHarness(h)}
                      >
                        <Play size={12} />
                        <span>Chạy trong App</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary fcc-install-btn"
                          onClick={() => void handleInstallHarness(h)}
                        >
                          <Download size={12} />
                          <span>Cài đặt</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          disabled={loading}
                          onClick={() => void loadStatus(false, true, true)}
                          title="Quét lại toàn bộ các ổ đĩa để tìm nếu bạn đã cài ở thư mục khác"
                        >
                          <Search size={12} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      {/* TAB 2: 61 PROVIDERS */}
      {tab === 'providers' && (
        <section className="fcc-card">
          <div className="fcc-card-head">
            <div>
              <h3>
                <KeyRound size={16} />
                <span>Cấu hình {FCC_PROVIDERS.length} Nhà cung cấp (Cloud / Miễn phí / Local / OAuth)</span>
              </h3>
              <p className="fcc-muted">
                Lưu trực tiếp vào <code>{status?.envFilePath || '~/.fcc/.env'}</code>. Hỗ trợ multi-API
                key fallback và kiểm tra kết nối trực tiếp.
              </p>
            </div>
          </div>

          <div className="fcc-filter-row">
            <div className="fcc-search-wrap">
              <Search size={14} />
              <input
                type="text"
                placeholder="Tìm NVIDIA NIM, OpenRouter, Groq, Ollama, DeepSeek..."
                value={providerSearch}
                onChange={(e) => setProviderSearch(e.target.value)}
              />
            </div>
            <div className="fcc-pill-group">
              {(['all', 'free', 'local', 'oauth', 'cloud'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`fcc-pill-btn${providerCat === cat ? ' active' : ''}`}
                  onClick={() => setProviderCat(cat)}
                >
                  {cat === 'all'
                    ? `Tất cả (${FCC_PROVIDERS.length})`
                    : cat === 'free'
                      ? 'Miễn phí'
                      : cat === 'local'
                        ? 'Local'
                        : cat === 'oauth'
                          ? 'OAuth'
                          : 'Cloud'}
                </button>
              ))}
            </div>
          </div>

          {editingProvider && (
            <div className="fcc-editor-box">
              <div className="fcc-editor-head">
                <div>
                  <h4>Cấu hình: {editingProvider.name}</h4>
                  <span className="fcc-muted">
                    Ví dụ model: <code>{editingProvider.exampleModel}</code>
                  </span>
                </div>
                <div className="fcc-actions-inline">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void openUrl(editingProvider.keyUrl)}
                  >
                    <ExternalLink size={12} />
                    <span>Lấy API Key</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setEditingProvider(null)}
                  >
                    Đóng
                  </button>
                </div>
              </div>

              {editingProvider.category === 'oauth' ? (
                <p className="fcc-muted">
                  Provider OAuth đăng nhập qua trình duyệt trong FCC Admin UI (
                  <strong>Providers → OAuth providers → Connect</strong>).
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ marginLeft: 10 }}
                    onClick={() => void openUrl(adminUrl)}
                  >
                    Mở Admin UI để Connect
                  </button>
                </p>
              ) : (
                <>
                  <div className="fcc-form-grid">
                    <label className="fcc-field">
                      <span>{editingProvider.envKey}</span>
                      <input
                        type={editingProvider.category === 'local' ? 'text' : 'password'}
                        value={keyDraft}
                        placeholder={
                          editingProvider.category === 'local'
                            ? editingProvider.defaultBaseUrl
                            : 'Dán API Key chính (Key 1)...'
                        }
                        onChange={(e) => setKeyDraft(e.target.value)}
                      />
                    </label>
                    {editingProvider.extraEnv && (
                      <label className="fcc-field">
                        <span>{editingProvider.extraEnv}</span>
                        <input
                          type="text"
                          value={extraKeyDraft}
                          placeholder={`Nhập ${editingProvider.extraEnv}...`}
                          onChange={(e) => setExtraKeyDraft(e.target.value)}
                        />
                      </label>
                    )}
                  </div>

                  {editingProvider.category !== 'local' && (
                    <label className="fcc-field">
                      <span>API Keys dự phòng (Key 2..5, mỗi dòng 1 key — tùy chọn)</span>
                      <textarea
                        rows={2}
                        value={fallbackKeysDraft}
                        placeholder="nvapi-key-2&#10;nvapi-key-3"
                        onChange={(e) => setFallbackKeysDraft(e.target.value)}
                      />
                    </label>
                  )}

                  <div className="fcc-actions-wrap">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busyKey === 'save-provider'}
                      onClick={() => void handleSaveProvider()}
                    >
                      <Save size={13} />
                      <span>Lưu vào ~/.fcc/.env</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busyKey === 'probe-provider'}
                      onClick={() => void handleProbeProvider()}
                    >
                      <Activity size={13} />
                      <span>
                        {busyKey === 'probe-provider' ? 'Đang kiểm tra...' : 'Kiểm tra kết nối & Lấy Model'}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setModelMain(editingProvider.exampleModel);
                        setTab('routing');
                      }}
                    >
                      <span>Dùng làm MODEL chính →</span>
                    </button>
                  </div>

                  {probeResult && (
                    <div className={`fcc-banner ${probeResult.ok ? 'info' : 'error'}`}>
                      <div>
                        <strong>{probeResult.message}</strong>
                        {probeResult.models.length > 0 && (
                          <div className="fcc-probe-models">
                            {probeResult.models.slice(0, 12).map((m) => (
                              <button
                                key={m}
                                type="button"
                                className="fcc-model-chip"
                                onClick={() => {
                                  setModelMain(`${editingProvider.id}/${m}`);
                                  setTab('routing');
                                }}
                              >
                                {editingProvider.id}/{m}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <div className="fcc-provider-grid">
            {filteredProviders.map((p) => {
              const configured = Boolean(status?.envValues?.[p.envKey]?.trim());
              return (
                <article
                  key={p.id}
                  className={`fcc-provider-card${configured ? ' is-configured' : ''}`}
                >
                  <div className="fcc-provider-top">
                    <div>
                      <strong>{p.name}</strong>
                      <span className={`fcc-cat-tag ${p.category}`}>{p.category}</span>
                    </div>
                    {configured && (
                      <span className="fcc-configured-tag">
                        <CheckCircle2 size={12} />
                        Đã cấu hình
                      </span>
                    )}
                  </div>
                  <code className="fcc-provider-model">{p.exampleModel}</code>
                  {p.noteVi && <p className="fcc-provider-note">{p.noteVi}</p>}
                  <div className="fcc-actions-inline" style={{ marginTop: 'auto' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => openProviderEditor(p)}
                    >
                      Cấu hình
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void openUrl(p.keyUrl)}
                    >
                      <ExternalLink size={12} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB 3: MODEL ROUTING & FALLBACK */}
      {tab === 'routing' && (
        <section className="fcc-card">
          <div className="fcc-card-head">
            <div>
              <h3>
                <Sliders size={16} />
                <span>Định tuyến Model, 4 Tier Claude Code, Fallback &amp; Server</span>
              </h3>
              <p className="fcc-muted">
                Ánh xạ trực tiếp Fable / Opus / Sonnet / Haiku sang bất kỳ model miễn phí hoặc local nào.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busyKey === 'save-routing'}
              onClick={() => void handleSaveRouting()}
            >
              <Save size={13} />
              <span>{busyKey === 'save-routing' ? 'Đang lưu...' : 'Lưu cấu hình'}</span>
            </button>
          </div>

          <div className="fcc-form-grid">
            <label className="fcc-field">
              <span>MODEL mặc định (Fallback chung)</span>
              <input
                type="text"
                value={modelMain}
                onChange={(e) => setModelMain(e.target.value)}
                placeholder="nvidia_nim/nvidia/nemotron-3-ultra-550b-a55b"
              />
            </label>
            <label className="fcc-field">
              <span>Default Reasoning Effort</span>
              <SingleSelectDropdown
                variant="compact"
                value={defaultEffort}
                onChange={(v) => setDefaultEffort(v)}
                options={FCC_REASONING_EFFORTS.map((r) => ({
                  value: r.id,
                  label: `${r.label} — ${r.desc}`,
                }))}
                ariaLabel="Default Reasoning Effort"
              />
            </label>
            <label className="fcc-field">
              <span>MODEL_FABLE (để trống = dùng MODEL)</span>
              <input
                type="text"
                value={modelFable}
                onChange={(e) => setModelFable(e.target.value)}
                placeholder="VD: open_router/openrouter/free"
              />
            </label>
            <label className="fcc-field">
              <span>MODEL_OPUS (để trống = dùng MODEL)</span>
              <input
                type="text"
                value={modelOpus}
                onChange={(e) => setModelOpus(e.target.value)}
                placeholder="VD: nvidia_nim/nvidia/nemotron-3-ultra-550b-a55b"
              />
            </label>
            <label className="fcc-field">
              <span>MODEL_SONNET (để trống = dùng MODEL)</span>
              <input
                type="text"
                value={modelSonnet}
                onChange={(e) => setModelSonnet(e.target.value)}
                placeholder="VD: groq/llama-3.3-70b-versatile"
              />
            </label>
            <label className="fcc-field">
              <span>MODEL_HAIKU (để trống = dùng MODEL)</span>
              <input
                type="text"
                value={modelHaiku}
                onChange={(e) => setModelHaiku(e.target.value)}
                placeholder="VD: gemini/models/gemini-3.1-flash-lite"
              />
            </label>
            <label className="fcc-field">
              <span>Cổng Proxy (PORT)</span>
              <input
                type="text"
                value={portDraft}
                onChange={(e) => setPortDraft(e.target.value)}
                placeholder="8082"
              />
            </label>
            <label className="fcc-field">
              <span>Bearer Token bảo vệ Proxy (tùy chọn)</span>
              <input
                type="password"
                value={proxyTokenDraft}
                onChange={(e) => setProxyTokenDraft(e.target.value)}
                placeholder="Để trống nếu chỉ dùng localhost không mật khẩu"
              />
            </label>
          </div>

          <label className="fcc-field">
            <span>Fallback Models (ngăn cách bởi dấu phẩy — tự động chuyển khi provider lỗi/rate-limit)</span>
            <textarea
              rows={2}
              value={fallbackModels}
              onChange={(e) => setFallbackModels(e.target.value)}
              placeholder="open_router/openrouter/free,groq/llama-3.3-70b-versatile,gemini/models/gemini-3.1-flash-lite"
            />
          </label>

          {status && status.liveModels.length > 0 && (
            <div>
              <strong style={{ fontSize: 12.5 }}>Model đang phát hiện trực tiếp từ fcc-server (bấm để chọn):</strong>
              <div className="fcc-probe-models" style={{ marginTop: 8 }}>
                {status.liveModels.slice(0, 24).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className="fcc-model-chip"
                    onClick={() => setModelMain(m)}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 4: API & INTEGRATIONS */}
      {tab === 'api' && (
        <>
          <section className="fcc-card">
            <h3>
              <Code2 size={16} />
              <span>4 Endpoint API trực tiếp trên {serverUrl}</span>
            </h3>
            <div className="fcc-guide-grid-2">
              {[
                {
                  title: 'Anthropic Messages (Claude SDK)',
                  endpoint: `${serverUrl}/v1/messages`,
                  cmd: `curl ${serverUrl}/v1/messages -H "Content-Type: application/json" -d '{"model":"${modelMain}","max_tokens":1024,"messages":[{"role":"user","content":"Hello!"}]}'`,
                },
                {
                  title: 'OpenAI Chat Completions',
                  endpoint: `${serverUrl}/v1/chat/completions`,
                  cmd: `curl ${serverUrl}/v1/chat/completions -H "Content-Type: application/json" -d '{"model":"${modelMain}","messages":[{"role":"user","content":"Hello!"}]}'`,
                },
                {
                  title: 'OpenAI Responses API',
                  endpoint: `${serverUrl}/v1/responses`,
                  cmd: `curl ${serverUrl}/v1/responses -H "Content-Type: application/json" -d '{"model":"${modelMain}","input":"Hello!"}'`,
                },
                {
                  title: 'Google Gemini API',
                  endpoint: `${serverUrl}/v1/models/${modelMain}:generateContent`,
                  cmd: `curl ${serverUrl}/v1/models/${modelMain}:generateContent -H "Content-Type: application/json" -d '{"contents":[{"role":"user","parts":[{"text":"Hello!"}]}]}'`,
                },
              ].map((api) => (
                <div key={api.title} className="fcc-subcard">
                  <div className="fcc-provider-top">
                    <h4>{api.title}</h4>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        void writeText(api.cmd);
                        setNotice({ text: `Đã sao chép lệnh ${api.title}.`, tone: 'info' });
                      }}
                    >
                      <ClipboardCopy size={12} />
                      <span>Copy</span>
                    </button>
                  </div>
                  <code>{api.endpoint}</code>
                </div>
              ))}
            </div>
          </section>

          <section className="fcc-card">
            <div className="fcc-card-head">
              <div>
                <h3>6 Tích hợp IDE &amp; Desktop App</h3>
                <p className="fcc-muted">
                  Mở FCC Admin UI → <strong>Integrations</strong> để bấm Connect / Disconnect 1-Click.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void openUrl(adminUrl)}
              >
                <ExternalLink size={13} />
                <span>Mở Admin UI → Integrations</span>
              </button>
            </div>
            <div className="fcc-guide-grid-2">
              {FCC_INTEGRATIONS.map((item) => (
                <div key={item.id} className="fcc-subcard">
                  <h4>{item.title}</h4>
                  <p>{item.desc}</p>
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      {showTerminal && (
        <section className="fcc-terminal-drawer">
          <div className="fcc-card-head" style={{ marginBottom: 8 }}>
            <h3>
              <Terminal size={15} />
              <span>In-App Terminal cho Free Claude</span>
            </h3>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowTerminal(false)}
            >
              <Trash2 size={12} />
              <span>Thu gọn</span>
            </button>
          </div>
          <InAppTerminalHub
            compact
            workspacePath={workspacePath}
            onWorkspacePathChange={setWorkspacePath}
            onNotice={(text, tone) => setNotice({ text, tone })}
          />
        </section>
      )}
      <ResourceInstallGuardModal
        prompt={guardPrompt}
        busy={Boolean(busyKey)}
        onClose={() => setGuardPrompt(null)}
      />
    </div>
  );

  if (embedded) return content;
  return <main className="main-content">{content}</main>;
}
