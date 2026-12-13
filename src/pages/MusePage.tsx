import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  CheckCircle2,
  Clapperboard,
  Clock3,
  Globe,
  IdCard,
  Images,
  Layers,
  MessageSquare,
  RefreshCw,
  Settings,
} from 'lucide-react';
import { MuseIcon } from '../components/icons/MuseIcon';
import { ManualHelpIconButton } from '../components/ManualHelpIconButton';
import { MuseAccountsView } from '../components/muse/MuseAccountsView';
import { MuseAvatar, getMuseAccountStatusMeta } from '../components/muse/MuseAvatar';
import { MuseBatchesView } from '../components/muse/MuseBatchesView';
import { MuseBrowserTabsView } from '../components/muse/MuseBrowserTabsView';
import { MuseEmployeesView } from '../components/muse/MuseEmployeesView';
import { MuseLibraryView } from '../components/muse/MuseLibraryView';
import { MuseQueueView } from '../components/muse/MuseQueueView';
import { MuseSettingsView } from '../components/muse/MuseSettingsView';
import { MuseStudioView } from '../components/muse/MuseStudioView';
import { MuseVideoStudioView } from '../components/muse/MuseVideoStudioView';
import { PlatformGroupSwitcher } from '../components/platform/PlatformGroupSwitcher';
import { museService } from '../services/museService';
import { useAppPreloadStore } from '../stores/useAppPreloadStore';
import {
  isMainWindowContentVisible,
  subscribeMainWindowContentVisibility,
} from '../utils/mainWindowContentVisibility';
import {
  findGroupByPlatform,
  resolveGroupChildName,
  usePlatformLayoutStore,
} from '../stores/usePlatformLayoutStore';
import type { MuseAsset, MuseDashboardState } from '../types/muse';
import type { PlatformId } from '../types/platform';
import { getPlatformLabel } from '../utils/platformMeta';
import { useToastState } from '../hooks/useToastState';
import './MusePage.css';

export type MuseTabKey =
  | 'accounts'
  | 'browser'
  | 'chat'
  | 'studio'
  | 'queue'
  | 'batches'
  | 'library'
  | 'employees'
  | 'settings';

const SHORTCUT_TABS: MuseTabKey[] = [
  'accounts',
  'browser',
  'chat',
  'studio',
  'queue',
  'batches',
  'library',
  'employees',
  'settings',
];

export interface MusePageProps {
  isActive?: boolean;
}

export function MusePage({ isActive = true }: MusePageProps) {
  const { t } = useTranslation();
  const { platformGroups } = usePlatformLayoutStore();
  const preloadedDashboard = useAppPreloadStore(
    (s) => s.museDashboard as MuseDashboardState | null,
  );
  const setPreloadedDashboard = useAppPreloadStore((s) => s.setMuseDashboard);
  const [activeTab, setActiveTab] = useState<MuseTabKey>('accounts');
  const [data, setDataLocal] = useState<MuseDashboardState | null>(preloadedDashboard);
  const setData = useCallback(
    (next: MuseDashboardState | null) => {
      setDataLocal(next);
      if (next) setPreloadedDashboard(next);
    },
    [setPreloadedDashboard],
  );
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useToastState<{ text: string; tone: 'info' | 'danger' } | null>(null, 'info');
  useEffect(() => {
    if (!notice || notice.tone !== 'info') return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const [focusedAccountId, setFocusedAccountId] = useState<string | null>(null);
  const [lightboxAsset, setLightboxAsset] = useState<MuseAsset | null>(null);
  const [openBrowserTabIds, setOpenBrowserTabIds] = useState<string[]>([]);
  const [activeBrowserTabId, setActiveBrowserTabId] = useState<string | null>(null);
  const [takeoverAccountId, setTakeoverAccountId] = useState<string | null>(null);
  const [browserEverOpened, setBrowserEverOpened] = useState(false);
  const [studioEverOpened, setStudioEverOpened] = useState(false);
  const [studioSelection, setStudioSelection] = useState<string[] | undefined>(undefined);
  const clearStudioSelection = useCallback(() => setStudioSelection(undefined), []);
  const handleOpenStudioWithAssets = useCallback((assetIds: string[]) => {
    setStudioSelection(assetIds);
    setActiveTab('studio');
  }, []);

  const handleOpenBrowserTab = useCallback((accountId: string, takeover = false) => {
    setBrowserEverOpened(true);
    setOpenBrowserTabIds((prev) => (prev.includes(accountId) ? prev : [...prev, accountId]));
    setActiveBrowserTabId(accountId);
    setTakeoverAccountId(takeover ? accountId : null);
    setActiveTab('browser');
  }, []);

  useEffect(() => {
    if (activeTab === 'browser' && !browserEverOpened) {
      setBrowserEverOpened(true);
    }
    if (activeTab === 'studio' && !studioEverOpened) {
      setStudioEverOpened(true);
    }
  }, [activeTab, browserEverOpened, studioEverOpened]);

  const handleCloseBrowserTab = useCallback((accountId: string) => {
    setOpenBrowserTabIds((prev) => {
      const next = prev.filter((id) => id !== accountId);
      setActiveBrowserTabId((curr) => (curr === accountId ? (next[next.length - 1] ?? null) : curr));
      return next;
    });
  }, []);

  // Ẩn bề mặt WebView2 con và khung AMD+ Studio nhúng khi chuyển tab hoặc rời trang Muse
  useEffect(() => {
    if (!isActive || activeTab !== 'browser') {
      void museService.hideAllBrowserTabs().catch(() => undefined);
    }
    if (!isActive || activeTab !== 'studio') {
      void museService.studioHide().catch(() => undefined);
    }
  }, [isActive, activeTab]);

  useEffect(() => {
    return () => {
      void museService.hideAllBrowserTabs().catch(() => undefined);
      void museService.studioHide().catch(() => undefined);
    };
  }, []);

  const currentPlatformId: PlatformId = 'muse';
  const currentGroup = useMemo(
    () => findGroupByPlatform(platformGroups, currentPlatformId),
    [platformGroups],
  );
  const switchablePlatforms = currentGroup ? currentGroup.platformIds : [currentPlatformId];
  const currentPlatformLabel = getPlatformLabel(currentPlatformId, t);
  const currentDisplayName = useMemo(
    () =>
      currentGroup
        ? resolveGroupChildName(currentGroup, currentPlatformId, currentPlatformLabel)
        : currentPlatformLabel,
    [currentGroup, currentPlatformLabel],
  );
  const switchOptions = useMemo(
    () =>
      switchablePlatforms.map((platformId) => ({
        platformId,
        label: currentGroup
          ? resolveGroupChildName(currentGroup, platformId, getPlatformLabel(platformId, t))
          : getPlatformLabel(platformId, t),
      })),
    [switchablePlatforms, currentGroup, t],
  );

  const notify = useCallback((text: string, tone: 'info' | 'danger' = 'info') => {
    setNotice({ text, tone });
  }, []);

  // Giữ thông báo ổn định như các mục khác: không tự ẩn, chỉ ẩn khi chuyển tab hoặc chuyển trang
  useEffect(() => {
    setNotice(null);
  }, [activeTab, isActive]);

  const refresh = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const next = await museService.getDashboardState();
      setData(next);
    } catch (err) {
      if (!silent) setNotice({ text: String(err), tone: 'danger' });
    } finally {
      if (!silent) setLoading(false);
    }
  }, [setData]);

  useEffect(() => {
    void refresh(Boolean(preloadedDashboard));
  }, [refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isActive) return;
    let timer: number | null = null;
    const poll = () => {
      if (!isMainWindowContentVisible()) return;
      void museService.getDashboardState().then(setData).catch(() => undefined);
    };
    const start = () => {
      if (timer === null) timer = window.setInterval(poll, 8000);
    };
    const stop = () => {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };
    if (isMainWindowContentVisible()) {
      poll();
      start();
    }
    const unsub = subscribeMainWindowContentVisibility((visible) => {
      if (visible) {
        poll();
        start();
      } else {
        stop();
      }
    });
    return () => {
      stop();
      unsub();
    };
  }, [isActive, setData]);

  useEffect(() => {
    if (!isActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.shiftKey && !e.altKey) {
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < SHORTCUT_TABS.length) {
          e.preventDefault();
          setActiveTab(SHORTCUT_TABS[idx]);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive]);

  const accounts = data?.accounts ?? [];
  const jobs = data?.jobs ?? [];
  const assets = data?.assets ?? [];
  const employees = data?.employees ?? [];
  const activeJobsCount = jobs.filter((j) => j.status === 'running' || j.status === 'queued').length;
  const readyAccountsCount = accounts.filter((a) => a.state === 'ready' || a.state === 'busy').length;
  const gatewayRunning = Boolean(data?.gateway?.running);

  const tabs: Array<{
    key: MuseTabKey;
    label: string;
    icon: ReactNode;
    badge?: number;
    dot?: 'ok' | 'attention';
  }> = [
    {
      key: 'accounts',
      label: t('overview.title', 'Tổng quan tài khoản'),
      icon: (
        <span className="tab-icon">
          <MuseIcon size={16} />
        </span>
      ),
    },
    {
      key: 'browser',
      label: 'Trình duyệt',
      icon: <Globe className="tab-icon" />,
      badge: openBrowserTabIds.length > 0 ? openBrowserTabIds.length : undefined,
    },
    {
      key: 'chat',
      label: 'Trò chuyện',
      icon: <MessageSquare className="tab-icon" />,
    },
    {
      key: 'studio',
      label: 'Studio',
      icon: <Clapperboard className="tab-icon" />,
    },
    {
      key: 'queue',
      label: 'Hàng chờ',
      icon: <Clock3 className="tab-icon" />,
      badge: activeJobsCount > 0 ? activeJobsCount : undefined,
    },
    {
      key: 'batches',
      label: 'Hàng loạt',
      icon: <Layers className="tab-icon" />,
    },
    {
      key: 'library',
      label: 'Thư viện',
      icon: <Images className="tab-icon" />,
    },
    {
      key: 'employees',
      label: 'Nhân viên',
      icon: <IdCard className="tab-icon" />,
      dot: employees.some((e) => !e.accountId) ? 'attention' : undefined,
    },
    {
      key: 'settings',
      label: 'API & Cài đặt',
      icon: <Settings className="tab-icon" />,
      dot: gatewayRunning ? 'ok' : undefined,
    },
  ];

  const handleOpenLibraryAsset = (asset: MuseAsset) => {
    setLightboxAsset(asset);
    setActiveTab('library');
  };

  return (
    <main
      className={`main-content accounts-page muse-page-root${
        activeTab === 'browser' || activeTab === 'studio' ? ' muse-page-browser-mode' : ''
      }`}
    >
      {/* 1. Thanh tiêu đề chuẩn AMD+ */}
      <div className="page-top-strip">
        <div className="page-top-strip-left">
          <span className="page-top-strip-label">
            {t('settings.general.accountManagement', 'Quản lý tài khoản')}
          </span>
          <ManualHelpIconButton
            className="platform-header-help"
            handbookId="muse"
            tabId={activeTab}
          />
        </div>
        <div className="page-top-strip-right-placeholder" aria-hidden="true" />
      </div>

      {/* 2. Hàng tab ngang bo tròn ở giữa + bộ chuyển nền tảng bên trái (chuẩn đồng bộ AMD+) */}
      <div className="page-tabs-row page-tabs-center page-tabs-row-with-leading">
        <div className="page-tabs-leading">
          <PlatformGroupSwitcher
            currentPlatformId={currentPlatformId}
            currentLabel={currentDisplayName}
            options={switchOptions}
            currentGroupId={currentGroup?.id ?? null}
          />
        </div>
        <div className="page-tabs filter-tabs" role="tablist" aria-label="Các mục Muse AI">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.key}
              className={`filter-tab${activeTab === tab.key ? ' active' : ''}`}
              onClick={() => {
                setActiveTab(tab.key);
                if (tab.key !== 'accounts') setFocusedAccountId(null);
              }}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.badge ? <span className="muse-tab-badge">{tab.badge}</span> : null}
              {tab.dot ? <span className={`muse-nav-dot ${tab.dot}`} /> : null}
            </button>
          ))}
        </div>
        <div className="page-tabs-trailing-placeholder" aria-hidden="true" />
      </div>

      {/* 3. Thanh tóm tắt trực tiếp 1 dòng (ẩn khi đang ở tab Trình duyệt hoặc Studio để mở rộng 100% khung hiển thị) */}
      {activeTab !== 'browser' && activeTab !== 'studio' && (
        <div className="muse-status-strip">
          <div className="muse-status-strip-left">
            <span className="muse-status-strip-label">
              <MuseIcon size={15} />
              <strong>Muse AI</strong>
            </span>
            <span className="muse-status-kv">
              Tài khoản <strong>{readyAccountsCount}/{accounts.length}</strong>
            </span>
            <span className="muse-status-kv">
              Đang chạy <strong>{activeJobsCount}</strong>
            </span>
            <span className="muse-status-kv">
              Thư viện <strong>{assets.length}</strong>
            </span>
            <span className="muse-status-kv">
              Nhân viên <strong>{employees.length}</strong>
            </span>
            <span className="muse-status-kv">
              Gateway{' '}
              <strong style={{ color: gatewayRunning ? 'var(--success)' : 'var(--text-muted)' }}>
                {gatewayRunning ? `Bật (${data?.gateway?.bindAddr})` : 'Đang tắt'}
              </strong>
            </span>

            {accounts.length > 0 && (
              <div className="muse-live-avatars" title="Tài khoản Muse đang hoạt động">
                {accounts.slice(0, 5).map((acc) => {
                  const st = getMuseAccountStatusMeta(acc);
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      className="muse-live-chip"
                      onClick={() => {
                        setFocusedAccountId(acc.id);
                        setActiveTab('accounts');
                      }}
                      title={`${acc.alias} — ${st.label}`}
                    >
                      <MuseAvatar
                        avatar={acc.avatar}
                        alias={acc.alias}
                        state={acc.state}
                        runningJobs={acc.runningJobs}
                        size={20}
                        showStatus={false}
                      />
                      <span>{acc.alias}</span>
                      <span className="muse-live-dot" style={{ background: st.dotColor }} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="muse-status-strip-right">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void refresh()}
              disabled={loading}
              title="Làm mới trạng thái Muse"
            >
              <RefreshCw
                size={13}
                style={loading ? { animation: 'muse-spin 1s linear infinite' } : undefined}
              />
              <span>Làm mới</span>
            </button>
          </div>
        </div>
      )}

      {notice && (
        <div className={`muse-banner ${notice.tone}`}>
          <div className="muse-banner-main">
            {notice.tone === 'danger' ? <AlertTriangle size={15} /> : <CheckCircle2 size={15} />}
            <span>{notice.text}</span>
          </div>
        </div>
      )}

      {/* 4. Nội dung toàn chiều rộng đồng bộ 100% với các trang khác */}
      <div
        className={`muse-shell muse-content-area${
          activeTab === 'browser' || activeTab === 'studio' ? ' is-browser' : ''
        }`}
      >
        {activeTab === 'accounts' && (
          <MuseAccountsView
            accounts={accounts}
            proxies={data?.proxies ?? []}
            focusedAccountId={focusedAccountId}
            circuitBreakerOpen={Boolean(data?.circuitBreakerOpen)}
            onOpenBrowserTab={handleOpenBrowserTab}
            onRefresh={refresh}
            onNotify={notify}
          />
        )}

        {browserEverOpened && (
          <div
            style={
              activeTab === 'browser'
                ? { display: 'flex', flex: 1, minHeight: 0, width: '100%' }
                : { display: 'none' }
            }
            aria-hidden={activeTab !== 'browser'}
          >
            <MuseBrowserTabsView
              accounts={accounts}
              openTabIds={openBrowserTabIds}
              activeTabId={activeBrowserTabId}
              takeoverAccountId={takeoverAccountId}
              suspended={Boolean(lightboxAsset) || !isActive || activeTab !== 'browser'}
              onSelectTab={(id) => setActiveBrowserTabId(id)}
              onOpenTab={handleOpenBrowserTab}
              onCloseTab={handleCloseBrowserTab}
              onClearTakeoverFlag={() => setTakeoverAccountId(null)}
              onRefresh={refresh}
              onNotify={notify}
            />
          </div>
        )}

        {activeTab === 'chat' && (
          <MuseStudioView
            accounts={accounts}
            jobs={jobs}
            assets={assets}
            chains={data?.extendChains ?? []}
            onRefresh={refresh}
            onNotify={notify}
            onOpenLibraryAsset={handleOpenLibraryAsset}
          />
        )}

        {studioEverOpened && (
          <div
            style={
              activeTab === 'studio'
                ? { display: 'flex', flex: 1, minHeight: 0, width: '100%' }
                : { display: 'none' }
            }
            aria-hidden={activeTab !== 'studio'}
          >
            <MuseVideoStudioView
              assets={assets}
              isActive={isActive && activeTab === 'studio'}
              suspended={Boolean(lightboxAsset) || !isActive || activeTab !== 'studio'}
              initialSelection={studioSelection}
              onClearInitialSelection={clearStudioSelection}
              onRefresh={refresh}
              onNotify={notify}
            />
          </div>
        )}

        {activeTab === 'queue' && (
          <MuseQueueView
            jobs={jobs}
            accounts={accounts}
            assets={assets}
            onRefresh={refresh}
            onNotify={notify}
            isActive={isActive}
          />
        )}

        {activeTab === 'batches' && (
          <MuseBatchesView
            jobs={jobs}
            accounts={accounts}
            onRefresh={refresh}
            onNotify={notify}
            onJumpToQueue={() => setActiveTab('queue')}
          />
        )}

        {activeTab === 'library' && (
          <MuseLibraryView
            assets={assets}
            jobs={jobs}
            accounts={accounts}
            initialAsset={lightboxAsset}
            onClearInitialAsset={() => setLightboxAsset(null)}
            onOpenStudioWithAssets={handleOpenStudioWithAssets}
            onRefresh={refresh}
            onNotify={notify}
          />
        )}

        {activeTab === 'employees' && (
          <MuseEmployeesView
            employees={employees}
            accounts={accounts}
            tasks={data?.tasks ?? []}
            onRefresh={refresh}
            onNotify={notify}
          />
        )}

        {activeTab === 'settings' && (
          <MuseSettingsView
            gateway={data?.gateway ?? null}
            apiKeys={data?.apiKeys ?? []}
            onRefresh={refresh}
            onNotify={notify}
          />
        )}
      </div>
    </main>
  );
}

export default MusePage;
