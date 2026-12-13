import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { subscribeTauriEvent } from '../utils/tauriEventListener';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Code2,
  Cpu,
  Download,
  Gamepad2,
  Globe,
  History,
  Image as ImageIcon,
  Languages,
  Layers,
  MessageSquare,
  Paintbrush,
  Plus,
  Radar,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  Sparkles,
  Store,
  Trash2,
  Wand2,
  Wrench,
} from 'lucide-react';
import { OverviewTabsHeader } from '../components/OverviewTabsHeader';
import { SingleSelectDropdown } from '../components/SingleSelectDropdown';
import { PetLiveDemoCard } from '../components/antigravity/PetLiveDemoCard';
import { EngineLockedOverlay, EngineTabLock, isEngineReady } from '../components/antigravity/EngineLockedOverlay';
import {
  AntigravityLangpackAndStudioSection,
  type WallpaperItemInfo,
} from '../components/antigravity/AntigravityLangpackAndStudioSection';
import {
  ResourceInstallGuardModal,
  type ResourceInstallGuardPrompt,
} from '../components/ResourceInstallGuardModal';
import { ContextEngineV2Panel } from '../components/context/ContextEngineV2Panel';
import { HttpToolkitPanel } from '../components/httpToolkit/HttpToolkitPanel';
import type { Page } from '../types/navigation';
import {
  useAppPreloadStore,
  type DiscordPresenceStatus,
} from '../stores/useAppPreloadStore';
import { useToastState } from '../hooks/useToastState';
import './AntigravityUiUpgradePage.css';

interface BetterGravitySettings {
  schemaVersion: number;
  themes: { enabled: string[] };
  plugins: { developerMode: boolean; enabled: string[] };
  reapplyAfterHostUpdate: boolean;
}

interface InstalledThemeInfo {
  id: string;
  name: string;
  description: string;
  author: string;
  version: string;
  source: string;
  isFolder: boolean;
  enabled: boolean;
  path: string;
  sizeBytes: number;
}

interface InstalledPluginInfo {
  id: string;
  name: string;
  description: string;
  author: string;
  version: string;
  mainFile: string;
  stylesFile: string | null;
  hasPatches: boolean;
  patchesCount: number;
  enabled: boolean;
  path: string;
}

interface CommunityFileEntry {
  path: string;
  sha256: string;
  size: number;
}

interface CommunityCatalogItem {
  kind: 'plugin' | 'theme' | string;
  id: string;
  name: string;
  description: string;
  author: string;
  version: string;
  files: CommunityFileEntry[];
  totalSize: number;
  installed: boolean;
  enabled: boolean;
  categoryVi: string;
  summaryVi: string;
  requiresDeveloperMode: boolean;
}

interface BackupItemInfo {
  id: string;
  kind: 'asar' | 'snapshot' | string;
  label: string;
  path: string;
  sizeBytes: number;
  createdAt: string;
}

interface AntigravityInstallInspection {
  detectedPath: string | null;
  valid: boolean;
  isIdeNotDesktop: boolean;
  patchStatus: 'not_found' | 'ide_unsupported' | 'stock' | 'patched' | 'needs_repair' | string;
  hostVersion: string | null;
  installedRuntimeVersion: string | null;
  bundledRuntimeVersion: string;
  hasAppAsar: boolean;
  hasOriginalBackup: boolean;
  hasGuardianScript: boolean;
  nodeAvailable: boolean;
  nodePath: string | null;
  warningMessage: string | null;
  runtimeInSync?: boolean;
}

interface PetRecordInfo {
  id: string;
  displayName: string;
  description: string;
  isDefault: boolean;
  path: string;
}

interface AntigravityUiUpgradeState {
  inspection: AntigravityInstallInspection;
  userDataDir: string;
  themesDir: string;
  pluginsDir: string;
  petsDir: string;
  settings: BetterGravitySettings;
  pluginStorage: Record<string, Record<string, unknown>>;
  themes: InstalledThemeInfo[];
  plugins: InstalledPluginInfo[];
  installedPets: PetRecordInfo[];
  wallpapers?: WallpaperItemInfo[];
  legacyLangpackDetected?: boolean;
  communityItems: CommunityCatalogItem[];
  backups: BackupItemInfo[];
  catalogGeneratedAt: string | null;
}

interface PatcherActionResult {
  ok: boolean;
  action: string;
  message: string;
  stdout: string;
  stderr: string;
  state: AntigravityUiUpgradeState;
}

interface PluginSourceFiles {
  id: string;
  manifestJson: string;
  scriptJs: string;
  stylesCss: string;
  mainFile: string;
  stylesFile: string | null;
}

interface UpstreamReleaseInfo {
  currentBundledVersion: string;
  installedRuntimeVersion: string | null;
  latestTag: string;
  publishedAt: string | null;
  htmlUrl: string;
  releaseNotes: string;
  updateAvailable: boolean;
}

interface AntigravityUiUpgradePageProps {
  onNavigate?: (page: Page) => void;
  isActive?: boolean;
}

type UpgradeSubTab =
  | 'context'
  | 'http-toolkit'
  | 'modules'
  | 'themes'
  | 'plugins'
  | 'community'
  | 'backup';

const FEATURED_MODULE_ORDER = [
  'langpack',
  'wallpaper-studio',
  'animated-chat-frame',
  'gemini-app',
  'pets',
  'in-built-browser',
  'computer-use',
  'discord-rich-presence',
  'ai-providers',
  'gemini-api-key',
  'gemini-live',
  'fork-chat',
  'team-swarm',
  'compact',
  'timeslip',
  'catppuccin-accent',
  'yolo',
];

const THEME_PRESETS: Array<{
  id: string;
  label: string;
  tokens: {
    background: string;
    foreground: string;
    primary: string;
    sidebar: string;
    card: string;
    border: string;
    glow: string;
  };
}> = [
  {
    id: 'neon-cyber',
    label: 'Neon Cyber',
    tokens: {
      background: '#0d0919',
      foreground: '#f4f4f8',
      primary: '#22d3ee',
      sidebar: '#0a0714',
      card: '#161129',
      border: '#4c1d95',
      glow: 'rgba(34, 211, 238, 0.35)',
    },
  },
  {
    id: 'catppuccin-mocha',
    label: 'Catppuccin Mocha',
    tokens: {
      background: '#1e1e2e',
      foreground: '#cdd6f4',
      primary: '#cba6f7',
      sidebar: '#181825',
      card: '#242438',
      border: '#45475a',
      glow: 'rgba(203, 166, 247, 0.32)',
    },
  },
  {
    id: 'midnight-glass',
    label: 'Midnight Glass',
    tokens: {
      background: '#090d16',
      foreground: '#e2e8f0',
      primary: '#60a5fa',
      sidebar: '#060a12',
      card: '#0f172a',
      border: '#1e293b',
      glow: 'rgba(96, 165, 250, 0.3)',
    },
  },
  {
    id: 'gemini-willow',
    label: 'Gemini Willow',
    tokens: {
      background: '#131314',
      foreground: '#e3e3e3',
      primary: '#8ab4f8',
      sidebar: '#1e1f20',
      card: '#1e1f20',
      border: '#3c4043',
      glow: 'rgba(138, 180, 248, 0.28)',
    },
  },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function buildThemeCssFromTokens(
  themeName: string,
  tokens: {
    background: string;
    foreground: string;
    primary: string;
    sidebar: string;
    card: string;
    border: string;
    glow: string;
  },
): string {
  return `/**
 * @name        ${themeName}
 * @description Theme tùy chỉnh tạo từ AMD+ Studio.
 * @author      AMD+ User
 * @version     2.0.0
 */

:root {
  --background: ${tokens.background} !important;
  --foreground: ${tokens.foreground} !important;
  --primary: ${tokens.primary} !important;
  --sidebar: ${tokens.sidebar} !important;
  --card: ${tokens.card} !important;
  --border: ${tokens.border} !important;
  --card-border: ${tokens.border} !important;
  --focus-ring-color: ${tokens.primary} !important;
}

[data-testid="agent-input-box"] {
  border: 1.5px solid ${tokens.primary} !important;
  border-radius: 18px !important;
  box-shadow: 0 0 24px ${tokens.glow} !important;
}

[data-testid="new-conversation-button"] {
  background: linear-gradient(135deg, ${tokens.primary}, ${tokens.border}) !important;
}
`;
}

export function AntigravityUiUpgradePage({
  onNavigate,
  isActive = true,
}: AntigravityUiUpgradePageProps) {
  const preloadedState = useAppPreloadStore(
    (s) => s.agUiUpgradeState as AntigravityUiUpgradeState | null,
  );
  const preloadedDiscord = useAppPreloadStore((s) => s.discordPresenceStatus);
  const setPreloadedState = useAppPreloadStore((s) => s.setAgUiUpgradeState);
  const setPreloadedDiscord = useAppPreloadStore((s) => s.setDiscordPresenceStatus);

  const [activeSubTab, setActiveSubTab] = useState<UpgradeSubTab>('modules');
  const [httpToolkitMounted, setHttpToolkitMounted] = useState<boolean>(false);
  useEffect(() => {
    if (activeSubTab === 'http-toolkit' && !httpToolkitMounted) {
      setHttpToolkitMounted(true);
    }
  }, [activeSubTab, httpToolkitMounted]);
  const [state, setStateLocal] = useState<AntigravityUiUpgradeState | null>(preloadedState);
  const setState = useCallback(
    (next: AntigravityUiUpgradeState | null) => {
      setStateLocal(next);
      if (next) setPreloadedState(next);
    },
    [setPreloadedState],
  );
  const [customPath, setCustomPath] = useState<string>(
    preloadedState?.inspection.detectedPath ?? '',
  );
  const [loading, setLoading] = useState<boolean>(!preloadedState);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useToastState<string>('', 'error');
  const [notice, setNotice] = useToastState<string>('', 'success');
  const [patchLog, setPatchLog] = useState<string>('');
  const [guardPrompt, setGuardPrompt] = useState<ResourceInstallGuardPrompt | null>(null);

  // Tự động ẩn thông báo thành công sau 5 giây để không bao giờ bị kẹt trên màn hình
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => {
      setNotice('');
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Theme Studio state
  const [selectedThemeId, setSelectedThemeId] = useState<string>('');
  const [themeFileName, setThemeFileName] = useState<string>('amd-custom.css');
  const [themeCssCode, setThemeCssCode] = useState<string>(() =>
    buildThemeCssFromTokens('AMD+ Neon Cyber', THEME_PRESETS[0].tokens),
  );
  const [themeTokens, setThemeTokens] = useState(THEME_PRESETS[0].tokens);

  // Plugin Studio state
  const [selectedPluginId, setSelectedPluginId] = useState<string>('');
  const [pluginManifestCode, setPluginManifestCode] = useState<string>('');
  const [pluginScriptCode, setPluginScriptCode] = useState<string>('');
  const [pluginStylesCode, setPluginStylesCode] = useState<string>('');
  const [newPluginSlug, setNewPluginSlug] = useState<string>('my-custom-hook');
  const [newPluginName, setNewPluginName] = useState<string>('My Custom Hook');
  const [newPluginDesc, setNewPluginDesc] = useState<string>(
    'Plugin tùy chỉnh giao diện / React / RPC cho Antigravity',
  );
  const [newPluginTemplate, setNewPluginTemplate] = useState<'dom-ui' | 'react-fiber' | 'rpc-intercept'>('react-fiber');

  // Community filter state
  const [communityFilter, setCommunityFilter] = useState<'all' | 'plugin' | 'theme'>('all');
  const [communitySearch, setCommunitySearch] = useState<string>('');

  // Quick plugin config state (khởi tạo đồng bộ ngay từ preloadedState để tránh nháy 1 frame)
  const initialPluginStorage = preloadedState?.pluginStorage ?? {};
  const initialDiscordNs = initialPluginStorage['discord-rich-presence'] ?? {};
  const initialBrowserNs = initialPluginStorage['in-built-browser'] ?? {};
  const [discordUserToken, setDiscordUserToken] = useState<string>(() =>
    String(initialDiscordNs['setting:userToken'] ?? ''),
  );
  const [discordActivityName, setDiscordActivityName] = useState<string>(() =>
    String(initialDiscordNs['setting:activityName'] ?? 'Antigravity'),
  );
  const [discordDetails, setDiscordDetails] = useState<string>(() =>
    String(initialDiscordNs['setting:details'] ?? 'Đang lập trình cùng AI'),
  );
  const [discordStateText, setDiscordStateText] = useState<string>(() =>
    String(initialDiscordNs['setting:state'] ?? 'AMD+ Workspace'),
  );
  const [discordActivityType, setDiscordActivityType] = useState<number>(() =>
    Number(initialDiscordNs['setting:activityType'] ?? 0),
  );
  const [discordOnlineStatus, setDiscordOnlineStatus] = useState<string>(() =>
    String(initialDiscordNs['setting:onlineStatus'] ?? 'online'),
  );
  const [discordAutoConnect, setDiscordAutoConnect] = useState<boolean>(() =>
    Boolean(initialDiscordNs['setting:autoConnect']),
  );
  const [discordStatus, setDiscordStatus] = useState<DiscordPresenceStatus | null>(preloadedDiscord);
  const [browserSharedTabs, setBrowserSharedTabs] = useState<boolean>(
    () => initialBrowserNs['setting:sharedTabsAcrossConversations'] !== false,
  );
  const [pendingToggleIds, setPendingToggleIds] = useState<Record<string, boolean>>({});
  const isEditingDiscordRef = useRef<boolean>(false);

  // Backup & Release state
  const [backupLabel, setBackupLabel] = useState<string>('');
  const [releaseInfo, setReleaseInfo] = useState<UpstreamReleaseInfo | null>(null);

  const syncStorageForms = useCallback((next: AntigravityUiUpgradeState) => {
    const st = next.pluginStorage ?? {};
    const discordNs = st['discord-rich-presence'] ?? {};
    if (!isEditingDiscordRef.current) {
      setDiscordUserToken(String(discordNs['setting:userToken'] ?? ''));
      setDiscordActivityName(String(discordNs['setting:activityName'] ?? 'Antigravity'));
      setDiscordDetails(String(discordNs['setting:details'] ?? 'Đang lập trình cùng AI'));
      setDiscordStateText(String(discordNs['setting:state'] ?? 'AMD+ Workspace'));
      setDiscordActivityType(Number(discordNs['setting:activityType'] ?? 0));
      setDiscordOnlineStatus(String(discordNs['setting:onlineStatus'] ?? 'online'));
      setDiscordAutoConnect(Boolean(discordNs['setting:autoConnect']));
    }

    const browserNs = st['in-built-browser'] ?? {};
    setBrowserSharedTabs(browserNs['setting:sharedTabsAcrossConversations'] !== false);
  }, []);

  const stateRef = useRef<AntigravityUiUpgradeState | null>(state);
  stateRef.current = state;
  const customPathRef = useRef<string>(customPath);
  customPathRef.current = customPath;
  const lastFocusRefreshRef = useRef<number>(0);

  const loadState = useCallback(
    async (pathOverride?: string, forceRefresh = false) => {
      if (!stateRef.current) setLoading(true);
      setError('');
      try {
        const targetPath = (pathOverride ?? customPathRef.current).trim() || null;
        const [next, dStatus] = await Promise.all([
          invoke<AntigravityUiUpgradeState>('antigravity_ui_get_state', {
            customPath: targetPath,
            forceRefresh,
          }),
          invoke<DiscordPresenceStatus>('discord_presence_get_status').catch(() => null),
        ]);
        setState(next);
        if (dStatus) {
          setDiscordStatus(dStatus);
          setPreloadedDiscord(dStatus);
        }
        if (!pathOverride && !customPathRef.current && next.inspection.detectedPath) {
          setCustomPath(next.inspection.detectedPath);
        }
        syncStorageForms(next);
      } catch (cause) {
        setError(String(cause));
      } finally {
        setLoading(false);
      }
    },
    [setPreloadedDiscord, setState, syncStorageForms],
  );

  useEffect(() => {
    if (preloadedState) {
      syncStorageForms(preloadedState);
    }
    void loadState(undefined, false);

    const unsubUi = subscribeTauriEvent<AntigravityUiUpgradeState>(
      'antigravity-ui-state-changed',
      (event) => {
        if (!event.payload) return;
        setState(event.payload);
        syncStorageForms(event.payload);
      },
    );

    const unsubDiscord = subscribeTauriEvent<DiscordPresenceStatus>(
      'discord-presence-status-changed',
      (event) => {
        if (!event.payload) return;
        setDiscordStatus(event.payload);
        setPreloadedDiscord(event.payload);
      },
    );

    const onWindowFocus = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastFocusRefreshRef.current < 10_000) return;
      lastFocusRefreshRef.current = now;
      void loadState(undefined, false);
    };
    window.addEventListener('focus', onWindowFocus);

    return () => {
      window.removeEventListener('focus', onWindowFocus);
      unsubUi();
      unsubDiscord();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ensureEngineInstalledOrPrompt = (featureLabel: string): boolean => {
    const status = state?.inspection?.patchStatus;
    if (status === 'patched') return true;
    const isRepair = status === 'needs_repair';
    setGuardPrompt({
      title: 'Chưa cài đặt tài nguyên cần thiết',
      resourceName: isRepair
        ? 'AMD+ Engine V2.0.0 (Cần vá lại sau cập nhật Antigravity)'
        : 'AMD+ Engine V2.0.0 cho Antigravity Desktop',
      description: `Để sử dụng "${featureLabel}", bạn cần kích hoạt và cài đặt AMD+ Engine V2.0.0 trước. Bấm nút bên dưới để cài đặt tự động ngay.`,
      actionLabel: isRepair ? 'Vá lại tài nguyên ngay' : 'Cài đặt tài nguyên cần thiết',
      onInstall: () => void handleRunPatcher(isRepair ? 'repair' : 'install'),
    });
    return false;
  };

  const handleSeedDefaultPets = async () => {
    if (busyKey) return;
    if (!ensureEngineInstalledOrPrompt('Đồng bộ bộ Thú cưng & HUD')) return;
    setBusyKey('pets:seed');
    setError('');
    setNotice('');
    try {
      const next = await invoke<AntigravityUiUpgradeState>('antigravity_ui_seed_default_pets', {
        customPath: customPath.trim() || null,
      });
      setState(next);
      setNotice('Đã đồng bộ bộ Thú cưng Pixel Art (Gundam + 11 Thú cưng) cho AMD+ Pets!');
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleSelectActivePet = async (petId: string) => {
    if (busyKey) return;
    if (!ensureEngineInstalledOrPrompt('Chọn thú cưng hiển thị trên Antigravity')) return;
    setBusyKey(`pets:select:${petId}`);
    setError('');
    setNotice('');
    try {
      const next = await invoke<AntigravityUiUpgradeState>('antigravity_ui_select_active_pet', {
        petId,
        customPath: customPath.trim() || null,
      });
      setState(next);
      setNotice('Đã chuyển thú cưng chính và đồng bộ trực tiếp sang Antigravity!');
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const buildDiscordPayload = (autoConnectOverride?: boolean) => ({
    userToken: discordUserToken.trim(),
    activityName: discordActivityName.trim() || 'Antigravity',
    details: discordDetails.trim(),
    state: discordStateText.trim(),
    activityType: discordActivityType,
    onlineStatus: discordOnlineStatus,
    autoConnect: autoConnectOverride ?? discordAutoConnect,
  });

  const handleConnectDiscordPresence = async (autoConnectOverride?: boolean) => {
    if (busyKey && busyKey !== 'discord:autoconnect') return;
    setBusyKey('discord:connect');
    setError('');
    setNotice('');
    try {
      const payload = buildDiscordPayload(autoConnectOverride);
      const st = await invoke<DiscordPresenceStatus>('discord_presence_connect', {
        config: payload,
      });
      setDiscordStatus(st);
      setPreloadedDiscord(st);
      setNotice(
        `Đã kết nối Discord Rich Presence (kèm icon Antigravity) vào tài khoản ${st.globalName || st.username || 'Discord'}!`,
      );
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleDiscordAutoConnect = async (checked: boolean) => {
    setDiscordAutoConnect(checked);
    setError('');
    setNotice('');
    try {
      const payload = buildDiscordPayload(checked);
      const next = await invoke<AntigravityUiUpgradeState>('discord_presence_save_config', {
        config: payload,
      });
      setState(next);
      if (checked) {
        if (payload.userToken) {
          setBusyKey('discord:autoconnect');
          await handleConnectDiscordPresence(true);
        } else {
          setNotice('Đã bật Tự kết nối khi mở AMD+. Hãy dán Discord User Token để kết nối ngay.');
        }
      } else {
        setNotice('Đã tắt Tự kết nối Discord khi mở AMD+.');
      }
    } catch (cause) {
      setError(String(cause));
    }
  };

  const resetDiscordPresenceForm = useCallback((statusOverride?: DiscordPresenceStatus) => {
    isEditingDiscordRef.current = false;
    setDiscordUserToken('');
    setDiscordActivityName('Antigravity');
    setDiscordDetails('Đang lập trình cùng AI');
    setDiscordStateText('AMD+ Workspace');
    setDiscordActivityType(0);
    setDiscordOnlineStatus('online');
    setDiscordAutoConnect(false);
    const nextStatus: DiscordPresenceStatus = statusOverride ?? {
      connected: false,
      connecting: false,
      username: null,
      globalName: null,
      userId: null,
      activityName: '',
      details: '',
      state: '',
      onlineStatus: 'online',
      error: null,
    };
    setDiscordStatus(nextStatus);
    setPreloadedDiscord(nextStatus);
  }, [setPreloadedDiscord]);

  const handleDisconnectDiscordPresence = async () => {
    if (busyKey) return;
    setBusyKey('discord:disconnect');
    setError('');
    try {
      const st = await invoke<DiscordPresenceStatus>('discord_presence_disconnect');
      resetDiscordPresenceForm(st);
      if (stateRef.current) {
        const cleanedStorage = {
          ...(stateRef.current.pluginStorage ?? {}),
          'discord-rich-presence': {
            'setting:userToken': '',
            'setting:activityName': 'Antigravity',
            'setting:details': 'Đang lập trình cùng AI',
            'setting:state': 'AMD+ Workspace',
            'setting:activityType': 0,
            'setting:onlineStatus': 'online',
            'setting:autoConnect': false,
            'setting:applicationId': '',
            'setting:largeImageUrl': '',
          },
        };
        const nextState = { ...stateRef.current, pluginStorage: cleanedStorage };
        setState(nextState);
        setPreloadedState(nextState);
      }
      setNotice('Đã ngắt kết nối và làm sạch cấu hình Discord Rich Presence.');
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRunPatcher = async (
    action: 'install' | 'update' | 'reinstall' | 'repair' | 'uninstall',
  ) => {
    if (busyKey) return;
    setBusyKey(`patcher:${action}`);
    setError('');
    setNotice('');
    try {
      const res = await invoke<PatcherActionResult>('antigravity_ui_run_patcher', {
        action,
        targetPath: customPath.trim() || null,
      });
      setState(res.state);
      syncStorageForms(res.state);
      setPatchLog([res.stdout, res.stderr].filter(Boolean).join('\n').trim());
      if (res.ok) {
        setNotice(res.message);
      } else {
        setError(res.message);
      }
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleUpdateSettings = async (
    patch: {
      themesEnabled?: string[];
      pluginsEnabled?: string[];
      developerMode?: boolean;
      reapplyAfterHostUpdate?: boolean;
    },
    lockKey?: string,
  ) => {
    if (lockKey) {
      if (pendingToggleIds[lockKey]) return;
      setPendingToggleIds((prev) => ({ ...prev, [lockKey]: true }));
    } else {
      if (busyKey) return;
      setBusyKey('settings');
    }
    setError('');
    try {
      const next = await invoke<AntigravityUiUpgradeState>('antigravity_ui_update_settings', {
        themesEnabled: patch.themesEnabled ?? null,
        pluginsEnabled: patch.pluginsEnabled ?? null,
        developerMode: patch.developerMode ?? null,
        reapplyAfterHostUpdate: patch.reapplyAfterHostUpdate ?? null,
        customPath: customPath.trim() || null,
      });
      setState(next);
      syncStorageForms(next);
    } catch (cause) {
      setError(String(cause));
      void loadState(undefined, true);
    } finally {
      if (lockKey) {
        setPendingToggleIds((prev) => {
          const copy = { ...prev };
          delete copy[lockKey];
          return copy;
        });
      } else {
        setBusyKey(null);
      }
    }
  };

  const handleTogglePlugin = async (pluginId: string, enable: boolean) => {
    if (!state) return;
    if (enable && !ensureEngineInstalledOrPrompt(`Tiện ích ${pluginId}`)) return;
    const lockKey = `plugin:${pluginId}`;
    if (pendingToggleIds[lockKey]) return;

    const current = state.settings.plugins.enabled;
    const nextEnabled = enable
      ? Array.from(new Set([...current, pluginId]))
      : current.filter((id) => id !== pluginId);

    // Optimistic UI update so toggle switches respond immediately without freezing
    const enabledSet = new Set(nextEnabled);
    setState({
      ...state,
      settings: {
        ...state.settings,
        plugins: {
          ...state.settings.plugins,
          developerMode: nextEnabled.length > 0 ? true : state.settings.plugins.developerMode,
          enabled: nextEnabled,
        },
      },
      plugins: state.plugins.map((p) =>
        p.id === pluginId ? { ...p, enabled: enabledSet.has(p.id) } : p,
      ),
      communityItems: state.communityItems.map((c) =>
        c.kind === 'plugin' && c.id === pluginId
          ? { ...c, installed: enable ? true : c.installed, enabled: enabledSet.has(c.id) }
          : c,
      ),
    });

    if (pluginId === 'langpack') {
      const lpStore = (state.pluginStorage?.['langpack'] ?? {}) as Record<string, unknown>;
      const readLp = (k: string) => (`setting:${k}` in lpStore ? lpStore[`setting:${k}`] : lpStore[k]);
      const syncAiOutputLang = readLp('syncAiOutputLang') !== false;
      const autoTranslateThinking = readLp('autoTranslateThinking') !== false;
      const syncIde = Boolean(readLp('syncIde'));
      setPendingToggleIds((prev) => ({ ...prev, [lockKey]: true }));
      setError('');
      try {
        const next = await invoke<AntigravityUiUpgradeState>('antigravity_ui_sync_langpack_config', {
          locale: 'vi',
          syncAiOutputLang,
          autoTranslateThinking,
          enablePlugin: enable,
          stopLegacyDaemon: true,
          syncIde,
          customPath: customPath.trim() || null,
        });
        setState(next);
        setPreloadedState(next);
        syncStorageForms(next);
        setNotice(
          enable
            ? 'Đã bật & đồng bộ Việt hóa Antigravity (kèm rule AI trigger: always_on)!'
            : 'Đã tắt Việt hóa và khôi phục giao diện Tiếng Anh gốc.',
        );
      } catch (err) {
        setError(String(err));
        void loadState(undefined, true);
      } finally {
        setPendingToggleIds((prev) => {
          const next = { ...prev };
          delete next[lockKey];
          return next;
        });
      }
      return;
    }

    if (pluginId === 'discord-rich-presence' && !enable) {
      resetDiscordPresenceForm();
    }

    await handleUpdateSettings({ pluginsEnabled: nextEnabled }, lockKey);
  };

  const handleToggleTheme = async (themeId: string, enable: boolean) => {
    if (!state) return;
    if (enable && !ensureEngineInstalledOrPrompt(`Giao diện ${themeId}`)) return;
    const lockKey = `theme:${themeId}`;
    if (pendingToggleIds[lockKey]) return;

    const current = state.settings.themes.enabled;
    const stem = themeId.replace(/\.css$/i, '');
    const normalizedId = themeId.endsWith('.css') ? themeId : `${stem}.css`;
    const nextEnabled = enable
      ? Array.from(new Set([...current, normalizedId]))
      : current.filter((id) => id !== themeId && id !== normalizedId && id.replace(/\.css$/i, '') !== stem);

    const enabledSet = new Set(nextEnabled);
    setState({
      ...state,
      settings: {
        ...state.settings,
        themes: { enabled: nextEnabled },
      },
      themes: state.themes.map((t) => {
        const tStem = t.id.replace(/\.css$/i, '');
        return t.id === themeId || t.id === normalizedId || tStem === stem
          ? { ...t, enabled: enabledSet.has(t.id) || enabledSet.has(tStem) }
          : t;
      }),
      communityItems: state.communityItems.map((c) => {
        if (c.kind !== 'theme') return c;
        const cStem = c.id.replace(/\.css$/i, '');
        return c.id === themeId || c.id === normalizedId || cStem === stem
          ? { ...c, installed: enable ? true : c.installed, enabled: enable }
          : c;
      }),
    });

    await handleUpdateSettings({ themesEnabled: nextEnabled }, lockKey);
  };

  const handleSavePluginStorage = async (
    pluginId: string,
    entries: Record<string, unknown>,
    successMsg: string,
  ) => {
    if (busyKey) return;
    setBusyKey(`storage:${pluginId}`);
    setError('');
    setNotice('');
    try {
      const next = await invoke<AntigravityUiUpgradeState>('antigravity_ui_update_plugin_storage', {
        pluginId,
        entries,
        customPath: customPath.trim() || null,
      });
      setState(next);
      syncStorageForms(next);
      setNotice(successMsg);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleLoadThemeIntoEditor = async (themeId: string) => {
    setError('');
    try {
      const css = await invoke<string>('antigravity_ui_read_theme', { themeId });
      setSelectedThemeId(themeId);
      setThemeFileName(themeId);
      setThemeCssCode(css);
    } catch (cause) {
      setError(String(cause));
    }
  };

  const handleSaveTheme = async (enableAfter: boolean) => {
    if (busyKey) return;
    setBusyKey('theme:save');
    setError('');
    setNotice('');
    try {
      const next = await invoke<AntigravityUiUpgradeState>('antigravity_ui_save_theme', {
        fileName: themeFileName,
        cssContent: themeCssCode,
        enable: enableAfter,
        customPath: customPath.trim() || null,
      });
      setState(next);
      setSelectedThemeId(themeFileName);
      setNotice(`Đã lưu giao diện "${themeFileName}" vào bộ giao diện AMD+.`);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteTheme = async (themeId: string) => {
    if (busyKey) return;
    setBusyKey(`theme:del:${themeId}`);
    setError('');
    try {
      const next = await invoke<AntigravityUiUpgradeState>('antigravity_ui_delete_theme', {
        themeId,
        customPath: customPath.trim() || null,
      });
      setState(next);
      if (selectedThemeId === themeId) {
        setSelectedThemeId('');
      }
      setNotice(`Đã xóa theme "${themeId}".`);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleLoadPluginIntoEditor = async (pluginId: string) => {
    setError('');
    try {
      const files = await invoke<PluginSourceFiles>('antigravity_ui_read_plugin_files', {
        pluginId,
      });
      setSelectedPluginId(files.id);
      setPluginManifestCode(files.manifestJson);
      setPluginScriptCode(files.scriptJs);
      setPluginStylesCode(files.stylesCss);
    } catch (cause) {
      setError(String(cause));
    }
  };

  const handleSavePluginFiles = async () => {
    if (busyKey || !selectedPluginId) return;
    setBusyKey('plugin:save');
    setError('');
    setNotice('');
    try {
      const next = await invoke<AntigravityUiUpgradeState>('antigravity_ui_save_plugin_files', {
        pluginId: selectedPluginId,
        manifestJson: pluginManifestCode,
        scriptJs: pluginScriptCode,
        stylesCss: pluginStylesCode || null,
        customPath: customPath.trim() || null,
      });
      setState(next);
      setNotice(`Đã lưu mã nguồn plugin "${selectedPluginId}".`);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreatePlugin = async () => {
    if (busyKey) return;
    setBusyKey('plugin:create');
    setError('');
    setNotice('');
    try {
      const next = await invoke<AntigravityUiUpgradeState>('antigravity_ui_create_plugin', {
        pluginId: newPluginSlug,
        name: newPluginName,
        description: newPluginDesc,
        author: 'AMD+ User',
        template: newPluginTemplate,
        enableNow: true,
        customPath: customPath.trim() || null,
      });
      setState(next);
      const slug = newPluginSlug.trim().toLowerCase().replace(/\s+/g, '-');
      await handleLoadPluginIntoEditor(slug);
      setNotice(`Đã tạo và bật plugin mới "${slug}" từ mẫu ${newPluginTemplate}.`);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeletePlugin = async (pluginId: string) => {
    if (busyKey) return;
    setBusyKey(`plugin:del:${pluginId}`);
    setError('');
    try {
      const next = await invoke<AntigravityUiUpgradeState>('antigravity_ui_delete_plugin', {
        pluginId,
        customPath: customPath.trim() || null,
      });
      setState(next);
      if (selectedPluginId === pluginId) {
        setSelectedPluginId('');
      }
      setNotice(`Đã xóa plugin "${pluginId}".`);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateBackup = async () => {
    if (busyKey) return;
    setBusyKey('backup:create');
    setError('');
    setNotice('');
    try {
      const next = await invoke<AntigravityUiUpgradeState>('antigravity_ui_create_backup', {
        label: backupLabel.trim() || null,
        customPath: customPath.trim() || null,
      });
      setState(next);
      setBackupLabel('');
      setNotice('Đã tạo bản sao lưu cấu hình, Themes & Plugins thành công!');
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRestoreBackup = async (backupId: string) => {
    if (busyKey) return;
    setBusyKey(`backup:restore:${backupId}`);
    setError('');
    setNotice('');
    try {
      const next = await invoke<AntigravityUiUpgradeState>('antigravity_ui_restore_backup', {
        backupId,
        customPath: customPath.trim() || null,
      });
      setState(next);
      syncStorageForms(next);
      setNotice(`Đã khôi phục bản sao lưu "${backupId}" và tự động mở lại ứng dụng Antigravity Desktop!`);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteBackup = async (backupId: string, label: string) => {
    if (busyKey) return;
    setBusyKey(`backup:delete:${backupId}`);
    setError('');
    setNotice('');
    try {
      const next = await invoke<AntigravityUiUpgradeState>('antigravity_ui_delete_backup', {
        backupId,
        customPath: customPath.trim() || null,
      });
      setState(next);
      setNotice(`Đã xóa bản sao lưu "${label}".`);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const handleCheckRelease = async () => {
    if (busyKey) return;
    setBusyKey('release:check');
    setError('');
    try {
      const info = await invoke<UpstreamReleaseInfo>('antigravity_ui_check_release', {
        customPath: customPath.trim() || null,
      });
      setReleaseInfo(info);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusyKey(null);
    }
  };

  const featuredModules = useMemo(() => {
    const items = state?.communityItems ?? [];
    const byId = new Map(items.filter((i) => i.kind === 'plugin').map((i) => [i.id, i]));
    return FEATURED_MODULE_ORDER.map((id) => byId.get(id)).filter(
      (x): x is CommunityCatalogItem => Boolean(x),
    );
  }, [state?.communityItems]);

  const filteredCommunity = useMemo(() => {
    const items = state?.communityItems ?? [];
    const q = communitySearch.trim().toLowerCase();
    return items.filter((item) => {
      if (communityFilter !== 'all' && item.kind !== communityFilter) return false;
      if (!q) return true;
      return (
        item.id.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.summaryVi.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.categoryVi.toLowerCase().includes(q)
      );
    });
  }, [state?.communityItems, communityFilter, communitySearch]);

  const inspection = state?.inspection;
  const engineReady = isEngineReady(inspection?.patchStatus);
  const patchStatusLabel = useMemo(() => {
    switch (inspection?.patchStatus) {
      case 'patched':
        if (inspection.runtimeInSync === false) {
          return { text: 'Có bản cập nhật Engine', cls: 'warn' };
        }
        return { text: `AMD+ Engine V${inspection.installedRuntimeVersion ?? '2.0.0'}`, cls: 'ok' };
      case 'needs_repair':
        return { text: 'Cần vá lại (Sau cập nhật Antigravity)', cls: 'warn' };
      case 'stock':
        return { text: 'Chưa cài Mod (Bản gốc)', cls: 'muted' };
      case 'ide_unsupported':
        return { text: 'Antigravity IDE (Không hỗ trợ)', cls: 'danger' };
      default:
        return { text: 'Chưa phát hiện Antigravity Desktop', cls: 'danger' };
    }
  }, [inspection]);

  const petsModule = useMemo(
    () => state?.communityItems.find((i) => i.kind === 'plugin' && i.id === 'pets') ?? null,
    [state?.communityItems],
  );

  const moduleIcon = (id: string) => {
    switch (id) {
      case 'langpack':
        return <Languages size={17} />;
      case 'wallpaper-studio':
        return <ImageIcon size={17} />;
      case 'animated-chat-frame':
        return <Wand2 size={17} />;
      case 'gemini-app':
        return <MessageSquare size={17} />;
      case 'pets':
        return <Gamepad2 size={17} />;
      case 'in-built-browser':
      case 'computer-use':
        return <Globe size={17} />;
      case 'discord-rich-presence':
        return <Sparkles size={17} />;
      case 'ai-providers':
      case 'gemini-api-key':
        return <Shield size={17} />;
      default:
        return <Cpu size={17} />;
    }
  };

  return (
    <main className="main-content ag-ui-upgrade-page">
      <OverviewTabsHeader active="antigravity-ui-upgrade" onNavigate={onNavigate} subtitle="" />

      {/* Hero Control Card */}
      <section className="agui-hero-card">
        <div className="agui-hero-top">
          <div className="agui-hero-title-group">
            <div className="agui-hero-heading">
              <h1>AMD+ Engine</h1>
              <span className={`agui-status-pill ${patchStatusLabel.cls}`}>
                {patchStatusLabel.text}
              </span>
            </div>
            <p className="agui-hero-desc">
              Tích hợp 100% nội bộ trong <strong>AMD+ Engine V2.0.0</strong>: tối ưu Context/Token
              đa-AI (Zero-Overlap với agy-fast) &amp; đồng bộ Bật/Tắt tức thì
              hai chiều với Antigravity, <strong>Việt hóa Antigravity 100%</strong>,{' '}
              <strong>Ảnh nền &amp; GIF động</strong>, <strong>Mod Khung Chat Động</strong>, Desktop
              Pets kèm 10 Thú cưng Chibi &amp; HUD, Mod khung chat Gemini, trình duyệt Chromium và
              Discord Rich Presence.
            </p>
          </div>
          <div className="agui-hero-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={loading || Boolean(busyKey)}
              title="Quét lại trạng thái AMD+ Engine, Theme, Plugin và Discord RPC"
              onClick={() => void loadState(undefined, true)}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
              <span>Làm mới</span>
            </button>
          </div>
        </div>

        {/* Engine patcher actions — chỉ hiện các nút phù hợp theo trạng thái cài đặt và đồng bộ */}
        {(() => {
          const status = inspection?.patchStatus;
          const showInstall = status === 'stock';
          const showUpdate =
            status === 'needs_repair' ||
            (status === 'patched' && inspection?.runtimeInSync === false);
          const showUninstall = status === 'patched' || status === 'needs_repair';
          if (!showInstall && !showUpdate && !showUninstall) return null;
          return (
            <div className="agui-path-row">
              {showInstall && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!inspection?.valid || !inspection?.nodeAvailable || Boolean(busyKey)}
                  title="Cài đặt và kích hoạt AMD+ Engine vào Antigravity Desktop (tự động sao lưu bản gốc)"
                  onClick={() => void handleRunPatcher('install')}
                >
                  <Download size={14} />
                  <span>
                    {busyKey === 'patcher:install' ? 'Đang kích hoạt...' : 'Kích hoạt AMD+ Engine'}
                  </span>
                </button>
              )}
              {showUpdate && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!inspection?.valid || !inspection?.nodeAvailable || Boolean(busyKey)}
                  onClick={() => void handleRunPatcher('update')}
                >
                  <Wrench size={14} />
                  <span>
                    {busyKey === 'patcher:update' ? 'Đang đồng bộ...' : 'Cập nhật / Vá lại Engine'}
                  </span>
                </button>
              )}
              {showUninstall && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm agui-btn-danger"
                  disabled={!inspection?.valid || !inspection?.nodeAvailable || Boolean(busyKey)}
                  onClick={() => void handleRunPatcher('uninstall')}
                >
                  <RotateCcw size={14} />
                  <span>
                    {busyKey === 'patcher:uninstall' ? 'Đang gỡ...' : 'Gỡ Mod & Khôi phục gốc'}
                  </span>
                </button>
              )}
            </div>
          );
        })()}

        {/* Quick Global Runtime Toggles */}
        {state && (
          <div className="agui-runtime-strip">
            <div className="agui-kpi-pill">
              <span>Themes đang bật</span>
              <strong>
                {state.themes.filter((t) => t.enabled).length}/{state.themes.length}
              </strong>
            </div>
            <div className="agui-kpi-pill">
              <span>Plugins đang bật</span>
              <strong>
                {state.plugins.filter((p) => p.enabled).length}/{state.plugins.length}
              </strong>
            </div>
            <div className="agui-kpi-pill">
              <span>Sao lưu hiện có</span>
              <strong>{state.backups.length}</strong>
            </div>
            <label className="agui-inline-switch">
              <input
                type="checkbox"
                checked={state.settings.reapplyAfterHostUpdate}
                disabled={Boolean(busyKey)}
                onChange={(e) =>
                  void handleUpdateSettings({ reapplyAfterHostUpdate: e.target.checked })
                }
              />
              <span>Tự động vá lại sau cập nhật Antigravity</span>
            </label>
            <label className="agui-inline-switch">
              <input
                type="checkbox"
                checked={state.settings.plugins.developerMode}
                disabled={Boolean(busyKey)}
                onChange={(e) => void handleUpdateSettings({ developerMode: e.target.checked })}
              />
              <span>Chế độ Nhà phát triển (Plugin &amp; React/RPC)</span>
            </label>
          </div>
        )}

        {inspection?.warningMessage && (
          <div className="agui-banner warn">
            <AlertTriangle size={15} />
            <span>{inspection.warningMessage}</span>
          </div>
        )}
        {error && (
          <div className="agui-banner error" role="alert">
            <div className="agui-banner-main">
              <AlertTriangle size={15} />
              <span>{error}</span>
            </div>
            <button
              type="button"
              className="agui-banner-close"
              aria-label="Đóng thông báo lỗi"
              onClick={() => setError('')}
            >
              ×
            </button>
          </div>
        )}
        {notice && (
          <div className="agui-banner success" role="status">
            <div className="agui-banner-main">
              <CheckCircle2 size={15} />
              <span>{notice}</span>
            </div>
            <button
              type="button"
              className="agui-banner-close"
              aria-label="Đóng thông báo"
              onClick={() => setNotice('')}
            >
              ×
            </button>
          </div>
        )}
        {patchLog && (
          <details className="agui-log-details">
            <summary>Xem nhật ký Patcher CLI</summary>
            <pre>{patchLog}</pre>
          </details>
        )}
      </section>

      {/* Sub-navigation Tabs */}
      <div className="agui-subtabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'context'}
          className={`agui-subtab${activeSubTab === 'context' ? ' active' : ''}`}
          onClick={() => setActiveSubTab('context')}
        >
          <Cpu size={15} />
          <span>Tối ưu Context &amp; Token (V2.0)</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'http-toolkit'}
          className={`agui-subtab${activeSubTab === 'http-toolkit' ? ' active' : ''}`}
          onClick={() => setActiveSubTab('http-toolkit')}
        >
          <Radar size={15} />
          <span>HTTP ToolKit</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'modules'}
          className={`agui-subtab${activeSubTab === 'modules' ? ' active' : ''}`}
          onClick={() => setActiveSubTab('modules')}
        >
          <Sparkles size={15} />
          <span>Tính năng nổi bật (Gemini / Pets / Chromium / Discord)</span>
          {!engineReady && <EngineTabLock />}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'themes'}
          className={`agui-subtab${activeSubTab === 'themes' ? ' active' : ''}`}
          onClick={() => setActiveSubTab('themes')}
        >
          <Paintbrush size={15} />
          <span>CSS &amp; Themes ({state?.themes.length ?? 0})</span>
          {!engineReady && <EngineTabLock />}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'plugins'}
          className={`agui-subtab${activeSubTab === 'plugins' ? ' active' : ''}`}
          onClick={() => setActiveSubTab('plugins')}
        >
          <Code2 size={15} />
          <span>JS Plugins &amp; React/RPC ({state?.plugins.length ?? 0})</span>
          {!engineReady && <EngineTabLock />}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'community'}
          className={`agui-subtab${activeSubTab === 'community' ? ' active' : ''}`}
          onClick={() => setActiveSubTab('community')}
        >
          <Store size={15} />
          <span>Tiện ích &amp; Giao diện AMD+ ({state?.communityItems.length ?? 0})</span>
          {!engineReady && <EngineTabLock />}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'backup'}
          className={`agui-subtab${activeSubTab === 'backup' ? ' active' : ''}`}
          onClick={() => setActiveSubTab('backup')}
        >
          <History size={15} />
          <span>Sao lưu, Khôi phục &amp; Bảo vệ</span>
        </button>
      </div>

      {/* TAB 0: AMD+ ENGINE CONTEXT V2.0 */}
      {activeSubTab === 'context' && (
        <section className="agui-section" role="tabpanel">
          <ContextEngineV2Panel
            appId="antigravity"
            appLabel="Antigravity"
            callDetailsPlatform="antigravity"
            isActive={isActive && activeSubTab === 'context'}
          />
        </section>
      )}

      {/* TAB 0.5: AMD+ HTTP TOOLKIT (Keep-Alive chỉ hiển thị đúng khi chọn tab HTTP ToolKit) */}
      {(httpToolkitMounted || activeSubTab === 'http-toolkit') && (
        <section
          className="agui-section"
          role="tabpanel"
          hidden={activeSubTab !== 'http-toolkit'}
          aria-hidden={activeSubTab !== 'http-toolkit'}
          style={activeSubTab !== 'http-toolkit' ? { display: 'none' } : undefined}
        >
          <HttpToolkitPanel isActive={isActive && activeSubTab === 'http-toolkit'} />
        </section>
      )}

      {/* TAB 1: FEATURED MODULES */}
      {activeSubTab === 'modules' && (
        <EngineLockedOverlay
          status={inspection?.patchStatus}
          featureLabel="Tính năng nổi bật (Gemini / Pets / Chromium / Discord / Việt hóa)"
          canActivate={Boolean(inspection?.valid && inspection?.nodeAvailable)}
          busy={Boolean(busyKey)}
          onActivate={(mode) => void handleRunPatcher(mode)}
        >
        <section className="agui-section">
          <div className="agui-cards-grid">
            {featuredModules.map((mod) => {
              const isPending = Boolean(pendingToggleIds[`plugin:${mod.id}`]);
              return (
                <article key={mod.id} className={`agui-module-card${mod.enabled ? ' is-active' : ''}`}>
                  <div className="agui-module-head">
                    <div className="agui-module-icon">{moduleIcon(mod.id)}</div>
                    <div className="agui-module-titles">
                      <div className="agui-module-name-row">
                        <strong>{mod.name}</strong>
                        <span className="agui-chip">{mod.categoryVi}</span>
                        {mod.requiresDeveloperMode && (
                          <span className="agui-chip warn">Tích hợp AMD+</span>
                        )}
                      </div>
                      <span className="agui-module-sub">
                        V{mod.version || '2.0.0'} · AMD+ · {formatBytes(mod.totalSize)}
                      </span>
                    </div>
                  </div>
                  <p className="agui-module-desc">{mod.summaryVi}</p>

                  <div className="agui-module-footer">
                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={mod.enabled}
                        disabled={Boolean(busyKey) || isPending}
                        onChange={(e) => void handleTogglePlugin(mod.id, e.target.checked)}
                      />
                      <span className="slider" />
                    </label>
                    <span className={`agui-state-text${mod.enabled ? ' on' : ''}`}>
                      {isPending ? 'Đang đồng bộ...' : mod.enabled ? 'Đang bật' : 'Đã tắt'}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>

          <AntigravityLangpackAndStudioSection
            langpackEnabled={Boolean(state?.settings.plugins.enabled.includes('langpack'))}
            wallpaperEnabled={Boolean(state?.settings.plugins.enabled.includes('wallpaper-studio'))}
            chatFrameEnabled={Boolean(
              state?.settings.plugins.enabled.includes('animated-chat-frame'),
            )}
            legacyLangpackDetected={Boolean(state?.legacyLangpackDetected)}
            wallpapers={state?.wallpapers ?? []}
            pluginStorage={state?.pluginStorage ?? {}}
            busyKey={busyKey}
            customPath={customPath}
            onStateUpdated={(nextState, msg) => {
              const typed = nextState as AntigravityUiUpgradeState;
              setState(typed);
              setPreloadedState(typed);
              syncStorageForms(typed);
              setError('');
              setNotice(msg);
            }}
            onError={(msg) => setError(msg)}
            onEnsureEngineReady={ensureEngineInstalledOrPrompt}
            onTogglePlugin={handleTogglePlugin}
            onSavePluginStorage={handleSavePluginStorage}
          />

          {/* Compact Interactive Desktop Pets Card with Live Pixel Demo & Fullscreen Skill VFX */}
          <PetLiveDemoCard
            installedPets={state?.installedPets ?? []}
            petsEnabled={Boolean(petsModule?.enabled)}
            petsPending={Boolean(pendingToggleIds['plugin:pets'])}
            busyKey={busyKey}
            isActive={isActive && activeSubTab === 'modules'}
            activePetId={String(
              ((state?.pluginStorage?.['pets'] as Record<string, unknown> | undefined)
                ?.selectedPet as string | undefined) || 'gundam-rx-zero',
            )}
            onTogglePets={(enabled) => void handleTogglePlugin('pets', enabled)}
            onSeedPets={() => void handleSeedDefaultPets()}
            onSelectActivePet={(petId) => void handleSelectActivePet(petId)}
          />

          {/* Inline Configuration Panel for Chromium Browser, Discord RPC, Gemini BYOK */}
          <div className="agui-config-grid">
            <div className="agui-panel">
              <div className="agui-panel-head">
                <Globe size={16} />
                <h3>Cấu hình Trình duyệt Chromium tích hợp</h3>
              </div>
              <p className="agui-muted">
                Quản lý hành vi của tiện ích <code>in-built-browser</code> đồng bộ trực tiếp trong
                bộ cấu hình AMD+.
              </p>
              <label className="agui-inline-switch">
                <input
                  type="checkbox"
                  checked={browserSharedTabs}
                  onChange={(e) => setBrowserSharedTabs(e.target.checked)}
                />
                <span>Chia sẻ các tab trình duyệt giữa mọi cuộc hội thoại Antigravity</span>
              </label>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={Boolean(busyKey)}
                onClick={() =>
                  void handleSavePluginStorage(
                    'in-built-browser',
                    { sharedTabsAcrossConversations: browserSharedTabs },
                    'Đã lưu cấu hình Trình duyệt Chromium!',
                  )
                }
              >
                <Save size={13} />
                <span>Lưu cấu hình trình duyệt</span>
              </button>
            </div>

            <div className="agui-panel">
              <div className="agui-panel-head">
                <Sparkles size={16} />
                <h3>Cấu hình Discord Rich Presence (Token User)</h3>
                {discordStatus?.connected && (
                  <span className="agui-chip ok">
                    Đã ghép: {discordStatus.globalName || discordStatus.username || 'Discord'}
                  </span>
                )}
              </div>
              <p className="agui-muted">
                Nhập <strong>Token User Discord</strong> để ghép trạng thái hoạt động trực tiếp lên
                hồ sơ cá nhân Discord (lưu cục bộ trên máy).
              </p>
              <input
                type="password"
                className="agui-input"
                placeholder="Dán Discord User Token..."
                value={discordUserToken}
                onFocus={() => {
                  isEditingDiscordRef.current = true;
                }}
                onBlur={() => {
                  isEditingDiscordRef.current = false;
                }}
                onChange={(e) => setDiscordUserToken(e.target.value)}
              />
              <div className="agui-form-row">
                <input
                  type="text"
                  className="agui-input"
                  placeholder="Tên hoạt động (vd: Antigravity)"
                  value={discordActivityName}
                  onFocus={() => {
                    isEditingDiscordRef.current = true;
                  }}
                  onBlur={() => {
                    isEditingDiscordRef.current = false;
                  }}
                  onChange={(e) => setDiscordActivityName(e.target.value)}
                />
                <div style={{ minWidth: 160, flex: '0 0 auto' }}>
                  <SingleSelectDropdown
                    variant="compact"
                    value={String(discordActivityType)}
                    onChange={(v) => setDiscordActivityType(Number(v))}
                    options={[
                      { value: '0', label: 'Đang chơi' },
                      { value: '3', label: 'Đang xem' },
                      { value: '2', label: 'Đang nghe' },
                      { value: '5', label: 'Thi đấu' },
                    ]}
                    ariaLabel="Loại hoạt động Discord"
                  />
                </div>
              </div>
              <div className="agui-form-row">
                <input
                  type="text"
                  className="agui-input"
                  placeholder="Chi tiết (vd: Đang lập trình cùng AI)"
                  value={discordDetails}
                  onFocus={() => {
                    isEditingDiscordRef.current = true;
                  }}
                  onBlur={() => {
                    isEditingDiscordRef.current = false;
                  }}
                  onChange={(e) => setDiscordDetails(e.target.value)}
                />
                <input
                  type="text"
                  className="agui-input"
                  placeholder="Trạng thái phụ (vd: AMD+ Workspace)"
                  value={discordStateText}
                  onFocus={() => {
                    isEditingDiscordRef.current = true;
                  }}
                  onBlur={() => {
                    isEditingDiscordRef.current = false;
                  }}
                  onChange={(e) => setDiscordStateText(e.target.value)}
                />
              </div>
              <div className="agui-form-row" style={{ alignItems: 'center' }}>
                <div style={{ minWidth: 235, flex: '0 1 245px' }}>
                  <SingleSelectDropdown
                    variant="compact"
                    value={discordOnlineStatus}
                    onChange={(v) => setDiscordOnlineStatus(v)}
                    options={[
                      { value: 'online', label: 'Trực tuyến (Online)' },
                      { value: 'idle', label: 'Chờ (Idle)' },
                      { value: 'dnd', label: 'Không làm phiền (DND)' },
                    ]}
                    ariaLabel="Trạng thái trực tuyến Discord"
                  />
                </div>
                <label className="agui-inline-switch">
                  <input
                    type="checkbox"
                    checked={discordAutoConnect}
                    disabled={busyKey === 'discord:connect'}
                    onChange={(e) => void handleToggleDiscordAutoConnect(e.target.checked)}
                  />
                  <span>Tự kết nối khi mở AMD+</span>
                </label>
              </div>
              <div className="agui-action-row">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={Boolean(busyKey) || !discordUserToken.trim()}
                  onClick={() => void handleConnectDiscordPresence()}
                >
                  <Save size={13} />
                  <span>
                    {busyKey === 'discord:connect'
                      ? 'Đang kết nối Discord...'
                      : discordStatus?.connected
                        ? 'Cập nhật trạng thái Profile'
                        : 'Kết nối & Ghép vào Profile Discord'}
                  </span>
                </button>
                {discordStatus?.connected && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={Boolean(busyKey)}
                    onClick={() => void handleDisconnectDiscordPresence()}
                  >
                    <span>Ngắt kết nối</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
        </EngineLockedOverlay>
      )}

      {/* TAB 2: CSS & THEMES STUDIO */}
      {activeSubTab === 'themes' && (
        <EngineLockedOverlay
          status={inspection?.patchStatus}
          featureLabel="CSS &amp; Themes"
          canActivate={Boolean(inspection?.valid && inspection?.nodeAvailable)}
          busy={Boolean(busyKey)}
          onActivate={(mode) => void handleRunPatcher(mode)}
        >
        <section className="agui-section">
          <div className="agui-split">
            {/* Left: Installed themes + Presets */}
            <div className="agui-panel">
              <div className="agui-panel-head">
                <Paintbrush size={16} />
                <h3>Giao diện đã kích hoạt ({state?.themes.length ?? 0})</h3>
              </div>

              {(state?.themes.length ?? 0) === 0 ? (
                <div className="agui-empty">
                  Chưa có giao diện <code>.css</code> nào. Chọn bảng màu mẫu bên dưới hoặc bật sẵn
                  từ tab <strong>Tiện ích &amp; Giao diện AMD+</strong>!
                </div>
              ) : (
                <div className="agui-list">
                  {state?.themes.map((theme) => (
                    <div
                      key={theme.id}
                      className={`agui-list-row${selectedThemeId === theme.id ? ' selected' : ''}`}
                    >
                      <div className="agui-list-main">
                        <strong>{theme.name}</strong>
                        <span>
                          {theme.id} · V{theme.version || '2.0.0'} · {formatBytes(theme.sizeBytes)}
                        </span>
                      </div>
                      <div className="agui-list-actions">
                        <label className="switch">
                          <input
                            type="checkbox"
                            checked={theme.enabled}
                            disabled={Boolean(busyKey)}
                            onChange={(e) => void handleToggleTheme(theme.id, e.target.checked)}
                          />
                          <span className="slider" />
                        </label>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void handleLoadThemeIntoEditor(theme.id)}
                        >
                          Sửa CSS
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void handleDeleteTheme(theme.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="agui-divider" />
              <h4>Tạo nhanh từ Bảng màu Design Tokens</h4>
              <div className="agui-preset-row">
                {THEME_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setThemeTokens(preset.tokens);
                      setThemeFileName(`${preset.id}.css`);
                      setThemeCssCode(buildThemeCssFromTokens(preset.label, preset.tokens));
                    }}
                  >
                    <span
                      className="agui-swatch"
                      style={{ background: preset.tokens.primary }}
                    />
                    <span>{preset.label}</span>
                  </button>
                ))}
              </div>
              <div className="agui-token-grid">
                {(
                  [
                    ['background', 'Nền chính (--background)'],
                    ['foreground', 'Chữ chính (--foreground)'],
                    ['primary', 'Màu nhấn (--primary)'],
                    ['sidebar', 'Sidebar (--sidebar)'],
                    ['card', 'Thẻ (--card)'],
                    ['border', 'Viền (--border)'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="agui-color-field">
                    <span>{label}</span>
                    <div className="agui-color-input-wrap">
                      <input
                        type="color"
                        value={themeTokens[key]}
                        onChange={(e) => {
                          const next = { ...themeTokens, [key]: e.target.value };
                          setThemeTokens(next);
                          setThemeCssCode(
                            buildThemeCssFromTokens(
                              themeFileName.replace(/\.css$/i, ''),
                              next,
                            ),
                          );
                        }}
                      />
                      <code>{themeTokens[key]}</code>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            {/* Right: Live CSS Editor */}
            <div className="agui-panel">
              <div className="agui-panel-head">
                <Code2 size={16} />
                <h3>Trình soạn thảo CSS Theme (Hot-Reload)</h3>
              </div>
              <div className="agui-editor-toolbar">
                <input
                  type="text"
                  className="agui-input"
                  value={themeFileName}
                  onChange={(e) => setThemeFileName(e.target.value)}
                  placeholder="ten-theme.css"
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={Boolean(busyKey)}
                  onClick={() => void handleSaveTheme(true)}
                >
                  <Save size={13} />
                  <span>Lưu &amp; Bật Theme</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={Boolean(busyKey)}
                  onClick={() => void handleSaveTheme(false)}
                >
                  Chỉ lưu file
                </button>
              </div>
              <textarea
                className="agui-code-editor"
                rows={16}
                spellCheck={false}
                value={themeCssCode}
                onChange={(e) => setThemeCssCode(e.target.value)}
              />
              <div className="agui-hint-box">
                <strong>Mẹo CSS Theme:</strong> Luôn dùng <code>!important</code> cho các
                biến token trong <code>:root</code> (vì Antigravity gắn inline style trên{' '}
                <code>&lt;html&gt;</code>). Các bộ chọn ổn định nhất là <code>data-testid</code>:{' '}
                <code>agent-input-box</code>, <code>send-button</code>,{' '}
                <code>model-selector-trigger</code>, <code>new-conversation-button</code>,{' '}
                <code>conversation-list-sidebar</code>.
              </div>
            </div>
          </div>
        </section>
        </EngineLockedOverlay>
      )}

      {/* TAB 3: JAVASCRIPT PLUGINS & REACT/RPC STUDIO */}
      {activeSubTab === 'plugins' && (
        <EngineLockedOverlay
          status={inspection?.patchStatus}
          featureLabel="JS Plugins &amp; React/RPC"
          canActivate={Boolean(inspection?.valid && inspection?.nodeAvailable)}
          busy={Boolean(busyKey)}
          onActivate={(mode) => void handleRunPatcher(mode)}
        >
        <section className="agui-section">
          <div className="agui-split">
            {/* Left: Installed Plugins + New Plugin Scaffolder */}
            <div className="agui-panel">
              <div className="agui-panel-head">
                <Layers size={16} />
                <h3>Tiện ích JavaScript ({state?.plugins.length ?? 0})</h3>
              </div>

              {(state?.plugins.length ?? 0) === 0 ? (
                <div className="agui-empty">
                  Chưa có tiện ích nào. Hãy tạo mới bên dưới hoặc bật sẵn từ tab{' '}
                  <strong>Tiện ích &amp; Giao diện AMD+</strong>.
                </div>
              ) : (
                <div className="agui-list">
                  {state?.plugins.map((pl) => (
                    <div
                      key={pl.id}
                      className={`agui-list-row${selectedPluginId === pl.id ? ' selected' : ''}`}
                    >
                      <div className="agui-list-main">
                        <div className="agui-module-name-row">
                          <strong>{pl.name}</strong>
                          <span className="agui-chip">V{pl.version || '2.0.0'}</span>
                          {pl.hasPatches && (
                            <span className="agui-chip warn">
                              {pl.patchesCount} Source Patch
                            </span>
                          )}
                        </div>
                        <span>{pl.description || pl.id}</span>
                      </div>
                      <div className="agui-list-actions">
                        <label className="switch">
                          <input
                            type="checkbox"
                            checked={pl.enabled}
                            disabled={Boolean(busyKey)}
                            onChange={(e) => void handleTogglePlugin(pl.id, e.target.checked)}
                          />
                          <span className="slider" />
                        </label>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void handleLoadPluginIntoEditor(pl.id)}
                        >
                          Sửa mã
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void handleDeletePlugin(pl.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="agui-divider" />
              <h4>Tạo JavaScript Plugin mới (DOM / React Fiber / Connect-RPC)</h4>
              <div className="agui-form-stack">
                <div className="agui-form-row">
                  <input
                    type="text"
                    className="agui-input"
                    placeholder="slug-plugin (vd: rpc-logger)"
                    value={newPluginSlug}
                    onChange={(e) => setNewPluginSlug(e.target.value)}
                  />
                  <input
                    type="text"
                    className="agui-input"
                    placeholder="Tên hiển thị plugin"
                    value={newPluginName}
                    onChange={(e) => setNewPluginName(e.target.value)}
                  />
                </div>
                <input
                  type="text"
                  className="agui-input"
                  placeholder="Mô tả chức năng plugin..."
                  value={newPluginDesc}
                  onChange={(e) => setNewPluginDesc(e.target.value)}
                />
                <div className="agui-template-pills">
                  {(
                    [
                      ['dom-ui', 'Mẫu 1: DOM & UI Hook'],
                      ['react-fiber', 'Mẫu 2: Can thiệp React Fiber & Patcher'],
                      ['rpc-intercept', 'Mẫu 3: Can thiệp Connect-RPC & Bundle Patches'],
                    ] as const
                  ).map(([tpl, lbl]) => (
                    <button
                      key={tpl}
                      type="button"
                      className={`agui-subtab${newPluginTemplate === tpl ? ' active' : ''}`}
                      onClick={() => setNewPluginTemplate(tpl)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={Boolean(busyKey)}
                  onClick={() => void handleCreatePlugin()}
                >
                  <Plus size={14} />
                  <span>Tạo Plugin &amp; Mở trình soạn thảo</span>
                </button>
              </div>
            </div>

            {/* Right: Plugin Source Code Editor + React/RPC Cheatsheet */}
            <div className="agui-panel">
              <div className="agui-panel-head">
                <Code2 size={16} />
                <h3>
                  Trình soạn thảo Plugin{selectedPluginId ? `: ${selectedPluginId}` : ''}
                </h3>
                {selectedPluginId && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={Boolean(busyKey)}
                    onClick={() => void handleSavePluginFiles()}
                  >
                    <Save size={13} />
                    <span>Lưu toàn bộ file</span>
                  </button>
                )}
              </div>

              {selectedPluginId ? (
                <div className="agui-form-stack">
                  <label className="agui-code-label">plugin.json (Manifest &amp; Bundle Patches)</label>
                  <textarea
                    className="agui-code-editor"
                    rows={7}
                    spellCheck={false}
                    value={pluginManifestCode}
                    onChange={(e) => setPluginManifestCode(e.target.value)}
                  />
                  <label className="agui-code-label">index.js (JavaScript Runtime &amp; React/RPC Hooks)</label>
                  <textarea
                    className="agui-code-editor"
                    rows={12}
                    spellCheck={false}
                    value={pluginScriptCode}
                    onChange={(e) => setPluginScriptCode(e.target.value)}
                  />
                  {pluginStylesCode !== '' && (
                    <>
                      <label className="agui-code-label">styles.css</label>
                      <textarea
                        className="agui-code-editor"
                        rows={5}
                        spellCheck={false}
                        value={pluginStylesCode}
                        onChange={(e) => setPluginStylesCode(e.target.value)}
                      />
                    </>
                  )}
                </div>
              ) : (
                <div className="agui-empty">
                  Chọn <strong>Sửa mã</strong> trên một plugin bên trái hoặc tạo plugin mới để chỉnh
                  sửa <code>plugin.json</code> và <code>index.js</code> trực tiếp.
                </div>
              )}

              <div className="agui-hint-box">
                <strong>Tham chiếu nhanh Can thiệp React &amp; RPC:</strong>
                <ul>
                  <li>
                    <strong>Connect-RPC:</strong> <code>plugin.net.onFetch((req, next) =&gt; ...)</code>{' '}
                    bắt trọn <code>/exa.language_server_pb.LanguageServerService/*</code> (GetLocalUserInfo,
                    ReadProjects, GetMendelFlags, RecordAnalyticsEvent...).
                  </li>
                  <li>
                    <strong>React Fiber:</strong> <code>plugin.react.getProps(el)</code>,{' '}
                    <code>findOwner(el, pred)</code>, <code>findChild</code>, <code>findAll</code>.
                  </li>
                  <li>
                    <strong>Function Patcher:</strong> <code>plugin.patcher.before / after / instead</code>{' '}
                    (tự gỡ khi plugin dừng).
                  </li>
                  <li>
                    <strong>Source Bundle Patches:</strong> khai báo mảng <code>"patches"</code> trong{' '}
                    <code>plugin.json</code> neo theo chuỗi literal (cần bật <strong>Developer Mode</strong>).
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>
        </EngineLockedOverlay>
      )}

      {/* TAB 4: BUILT-IN AMD+ PLUGINS & THEMES */}
      {activeSubTab === 'community' && (
        <EngineLockedOverlay
          status={inspection?.patchStatus}
          featureLabel="Tiện ích &amp; Giao diện AMD+"
          canActivate={Boolean(inspection?.valid && inspection?.nodeAvailable)}
          busy={Boolean(busyKey)}
          onActivate={(mode) => void handleRunPatcher(mode)}
        >
        <section className="agui-section">
          <div className="agui-community-bar">
            <div className="agui-template-pills">
              {(
                [
                  ['all', 'Tất cả'],
                  ['plugin', 'Tiện ích (Plugin)'],
                  ['theme', 'Giao diện màu'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  className={`agui-subtab${communityFilter === k ? ' active' : ''}`}
                  onClick={() => setCommunityFilter(k)}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <input
              type="text"
              className="agui-input"
              style={{ maxWidth: 320 }}
              placeholder="Tìm tiện ích hoặc giao diện AMD+..."
              value={communitySearch}
              onChange={(e) => setCommunitySearch(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={Boolean(busyKey)}
              onClick={() => void loadState(undefined, true)}
            >
              <RefreshCw size={13} className={loading ? 'spin' : ''} />
              <span>Đồng bộ trạng thái</span>
            </button>
          </div>

          <div className="agui-cards-grid">
            {filteredCommunity.map((item) => {
              const lockKey = `${item.kind === 'theme' ? 'theme' : 'plugin'}:${item.id}`;
              const isPending = Boolean(pendingToggleIds[lockKey]);
              return (
                <article
                  key={`${item.kind}:${item.id}`}
                  className={`agui-module-card${item.enabled ? ' is-active' : ''}`}
                >
                  <div className="agui-module-head">
                    <div className="agui-module-titles">
                      <div className="agui-module-name-row">
                        <strong>{item.name}</strong>
                        <span className="agui-chip">
                          {item.kind === 'theme' ? 'Giao diện CSS' : item.categoryVi}
                        </span>
                        <span className="agui-chip ok">Nội bộ AMD+</span>
                      </div>
                      <span className="agui-module-sub">
                        V{item.version || '2.0.0'} · AMD+ · {formatBytes(item.totalSize)}
                      </span>
                    </div>
                  </div>
                  <p className="agui-module-desc">{item.summaryVi}</p>
                  <div className="agui-module-footer">
                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={item.enabled}
                        disabled={Boolean(busyKey) || isPending}
                        onChange={(e) =>
                          void (item.kind === 'theme'
                            ? handleToggleTheme(item.id, e.target.checked)
                            : handleTogglePlugin(item.id, e.target.checked))
                        }
                      />
                      <span className="slider" />
                    </label>
                    <span className={`agui-state-text${item.enabled ? ' on' : ''}`}>
                      {isPending ? 'Đang đồng bộ...' : item.enabled ? 'Đang bật' : 'Đã tắt'}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
        </EngineLockedOverlay>
      )}

      {/* TAB 5: BACKUP, RESTORE, AUTO-UPDATE & UNINSTALL */}
      {activeSubTab === 'backup' && (
        <section className="agui-section">
          <div className="agui-split">
            {/* Auto-Update & Upstream Check */}
            <div className="agui-panel">
              <div className="agui-panel-head">
                <RefreshCw size={16} />
                <h3>Tự động bảo vệ &amp; Vá lại AMD+ Engine</h3>
              </div>
              <p className="agui-muted">
                Khi Google Antigravity tự động nâng cấp phiên bản mới, tệp <code>app.asar</code> có
                thể bị ghi đè về bản gốc. <strong>AMD+ Guardian</strong> sẽ tự động vá lại an toàn
                sau khi Antigravity thoát nếu tùy chọn dưới đây đang bật.
              </p>
              <label className="agui-inline-switch">
                <input
                  type="checkbox"
                  checked={state?.settings.reapplyAfterHostUpdate ?? true}
                  disabled={Boolean(busyKey)}
                  onChange={(e) =>
                    void handleUpdateSettings({ reapplyAfterHostUpdate: e.target.checked })
                  }
                />
                <span>Bật tự động vá lại sau cập nhật Antigravity</span>
              </label>

              <div className="agui-action-row">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={Boolean(busyKey)}
                  onClick={() => void handleCheckRelease()}
                >
                  <RefreshCw size={13} className={busyKey === 'release:check' ? 'spin' : ''} />
                  <span>Kiểm tra trạng thái Engine</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!inspection?.valid || !inspection?.nodeAvailable || Boolean(busyKey)}
                  onClick={() => void handleRunPatcher('repair')}
                >
                  <Wrench size={13} />
                  <span>Vá sửa lỗi ngay (Repair)</span>
                </button>
              </div>

              {releaseInfo && (
                <div className="agui-release-box">
                  <div className="agui-module-name-row">
                    <strong>AMD+ Engine nội bộ: {releaseInfo.latestTag}</strong>
                    <span className={`agui-chip ${releaseInfo.updateAvailable ? 'warn' : 'ok'}`}>
                      {releaseInfo.updateAvailable ? 'Cần đồng bộ lên V2.0.0' : 'Đã đồng bộ mới nhất'}
                    </span>
                  </div>
                  <p className="agui-muted">
                    Tích hợp sẵn trong AMD+: V{releaseInfo.currentBundledVersion} · Trên Antigravity:{' '}
                    {releaseInfo.installedRuntimeVersion ? `V${releaseInfo.installedRuntimeVersion.replace(/^v/i, '')}` : 'Chưa kích hoạt'}
                  </p>
                </div>
              )}

              <div className="agui-divider" />
              <div className="agui-panel-head">
                <RotateCcw size={16} />
                <h3>Gỡ Mod &amp; Khôi phục ứng dụng gốc</h3>
              </div>
              <p className="agui-muted">
                Lệnh gỡ sẽ khôi phục tệp <code>app.asar</code> gốc nguyên vẹn từng byte và xóa
                runtime trong ứng dụng. Toàn bộ <strong>Giao diện, Tiện ích và cài đặt</strong> của
                bạn vẫn được giữ nguyên để có thể bật lại bất cứ lúc nào.
              </p>
              <button
                type="button"
                className="btn btn-secondary btn-sm agui-btn-danger"
                disabled={!inspection?.valid || !inspection?.nodeAvailable || Boolean(busyKey)}
                onClick={() => void handleRunPatcher('uninstall')}
              >
                <RotateCcw size={14} />
                <span>Gỡ Mod &amp; Khôi phục Antigravity gốc</span>
              </button>
            </div>

            {/* Backups & Snapshots */}
            <div className="agui-panel">
              <div className="agui-panel-head">
                <Archive size={16} />
                <h3>Sao lưu &amp; Khôi phục ({state?.backups.length ?? 0})</h3>
              </div>
              <div className="agui-editor-toolbar">
                <input
                  type="text"
                  className="agui-input"
                  placeholder="Tên ghi chú bản sao lưu (vd: Trước khi cài theme mới)..."
                  value={backupLabel}
                  onChange={(e) => setBackupLabel(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={Boolean(busyKey)}
                  onClick={() => void handleCreateBackup()}
                >
                  <Archive size={13} />
                  <span>Tạo bản sao lưu ngay</span>
                </button>
              </div>

              {(state?.backups.length ?? 0) === 0 ? (
                <div className="agui-empty">
                  Chưa có bản sao lưu nào. Hãy nhấn <strong>Tạo bản sao lưu ngay</strong> để lưu
                  toàn bộ cấu hình, Themes &amp; Plugins.
                </div>
              ) : (
                <div className="agui-list">
                  {state?.backups.map((b) => (
                    <div key={b.id} className="agui-list-row">
                      <div className="agui-list-main">
                        <div className="agui-module-name-row">
                          <strong>{b.label}</strong>
                          <span className={`agui-chip ${b.kind === 'asar' ? 'warn' : 'ok'}`}>
                            {b.kind === 'asar' ? 'ASAR Backup' : 'Config Snapshot'}
                          </span>
                        </div>
                        <span>
                          {formatBytes(b.sizeBytes)} · {b.createdAt}
                        </span>
                      </div>
                      <div className="agui-list-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={Boolean(busyKey)}
                          onClick={() => void handleRestoreBackup(b.id)}
                        >
                          <RotateCcw size={12} />
                          <span>Khôi phục</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm agui-btn-danger"
                          disabled={Boolean(busyKey)}
                          title="Xóa bản sao lưu này khỏi ổ đĩa"
                          onClick={() => void handleDeleteBackup(b.id, b.label)}
                        >
                          <Trash2 size={12} />
                          <span>Xóa</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}
      <ResourceInstallGuardModal
        prompt={guardPrompt}
        busy={Boolean(busyKey)}
        onClose={() => setGuardPrompt(null)}
      />
    </main>
  );
}
