import { AntigravityAutoSwitchFamilySettings } from '../components/AntigravityAutoSwitchFamilySettings';
import { QoderLaunchPathFields } from '../components/QoderCnLaunchDialog';
import { PlatformLaunchPathField } from '../components/PlatformLaunchPathField';
import { AntigravityCommonSettingsVisibility, AntigravityDesktopSettingsFields } from '../components/antigravity/AntigravityDesktopSettings';
import { AntigravitySshSyncSettingsControl } from '../components/antigravity/AntigravitySshSyncSettingsControl';
import { LaunchPathSettingsButton } from '../components/LaunchPathSettingsButton';
import { MenuBarLeftClickSetting } from '../components/MenuBarLeftClickSetting';
import { invoke } from '@tauri-apps/api/core';
import { normalizeLanguage } from '../i18n';
import { AutoSwitchAccountScopeSelector } from '../components/AutoSwitchAccountScopeSelector';
import { UI_SCALE_OPTION_STRINGS as UI_SCALE_OPTIONS } from '../utils/uiScale';
import { setClaudeQuotaDisplayRemainingEnabled } from '../utils/claudeQuotaDisplayPreference';
import { SettingsAccountTransferSection } from '../components/SettingsAccountTransferSection';
import type { SideNavLayoutMode } from '../stores/useSideNavLayoutStore';
import './settings/Settings.css';
import { Save, AlertCircle, RefreshCw } from 'lucide-react';
import type { SettingsPageViewProps } from "./SettingsPageView";
import { FloatingCardSettings, FloatingCardShowSetting } from "./settings/FloatingCardSettings";
import { StartupPageSetting } from "./settings/StartupPageSetting";
import { ThemeColorSetting } from './settings/ThemeColorSetting';
import { AppBackgroundSettings } from './settings/AppBackgroundSettings';
import { DataDirectorySetting } from './settings/DataDirectorySetting';
import { ResetAppSetting } from './settings/ResetAppSetting';
import { SettingsCodexPlatformPanel } from "./SettingsCodexPlatformPanel";
import { SettingsT3codePlatformPanel } from "./settings/SettingsT3codePlatformPanel";
import { PlatformSettingsSection } from "./settings/PlatformSettingsSection";
import { GeminiDesktopSettingsPanel } from '../components/gemini/GeminiDesktopSettingsPanel';
import { GeneralPlatformProxySettings } from '../components/PlatformProxySettings';
import {
  SettingsDropdown,
  SettingsRefreshPresetDropdown,
  SettingsThresholdPresetDropdown,
} from "./settings/SettingsPresetDropdowns";
import { useUiConfigStore } from "../stores/useUiConfigStore";
import { useDurableUiSetting } from '../hooks/useDurableUiSetting';
import { UI_PERF_MODE_STORAGE_KEY } from '../utils/durableUiSettings';
import { normalizeUiPerfMode, setUiPerfMode, type UiPerfMode } from '../utils/uiPerfMode';


export type SettingsGeneralPanelProps = SettingsPageViewProps;

/** 渲染 SettingsPageView 的 activeTab === 'general' 业务面板。 */
export function SettingsGeneralPanel(props: SettingsPageViewProps) {
  const uiPerfMode = normalizeUiPerfMode(useDurableUiSetting(UI_PERF_MODE_STORAGE_KEY));
  const {
    antigravityAccountGroups,
    antigravityDualSwitchNoRestartEnabled,
    antigravityLaunchOnSwitch,
    antigravityDesktopSettings,
    antigravityScopeAccounts,
    antigravityScopeTypeOptions,
    antigravitySeamlessSwitchUnlocked,
    appAutoLaunchEnabled,
    autoImportFromLocalEnabled,
    autoImportScanBusy,
    autoImportScanSeqRef,
    autoImportScanStatus,
    autoInstall,
    autoInstallLoaded,
    autoInstallTouchedRef,
    autoRefresh,
    autoRefreshCustomMode,
    autoRefreshIsPreset,
    autoSwitchAccountScopeMode,
    autoSwitchCreditsEnabled,
    autoSwitchCreditsThreshold,
    autoSwitchCreditsThresholdCustomMode,
    autoSwitchCreditsThresholdIsPreset,
    autoSwitchEnabled,
    autoSwitchSelectedAccountIds,
    autoSwitchThreshold,
    agFamilySettings,
    setAgFamilySettings,
    agWindowThresholdsEnabled,
    agFiveHourThreshold,
    agWeeklyThreshold,
    autoSwitchThresholdCustomMode,
    autoSwitchThresholdIsPreset,
    claudeAppPath,
    claudeAutoRefresh,
    claudeAutoRefreshCustomMode,
    claudeAutoRefreshIsPreset,
    claudeLaunchCandidates,
    claudeQuotaAlertEnabled,
    claudeQuotaAlertThreshold,
    claudeQuotaAlertThresholdCustomMode,
    claudeQuotaAlertThresholdIsPreset,
    claudeQuotaDisplayRemaining,
    claudeShareCodeSessionsOnSwitch,
    setClaudeShareCodeSessionsOnSwitch,
    closeBehavior,
    codebuddyAutoRefresh,
    codebuddyAutoRefreshCustomMode,
    codebuddyAutoRefreshIsPreset,
    codebuddyCnAutoRefresh,
    codebuddyCnAutoRefreshCustomMode,
    codebuddyCnAutoRefreshIsPreset,
    codebuddyCnQuotaAlertEnabled,
    codebuddyCnQuotaAlertThreshold,
    codebuddyCnQuotaAlertThresholdCustomMode,
    codebuddyCnQuotaAlertThresholdIsPreset,
    codebuddyCnShareSessionsOnSwitch,
    codebuddyQuotaAlertEnabled,
    codebuddyQuotaAlertThreshold,
    codebuddyQuotaAlertThresholdCustomMode,
    codebuddyQuotaAlertThresholdIsPreset,
    codebuddyShareSessionsOnSwitch,
    cursorAppPath,
    cursorAutoRefresh,
    cursorAutoRefreshCustomMode,
    cursorAutoRefreshIsPreset,
    cursorQuotaAlertEnabled,
    cursorQuotaAlertThreshold,
    cursorQuotaAlertThresholdCustomMode,
    cursorQuotaAlertThresholdIsPreset,
    defaultTerminal,
    errorReportingEnabled,
    errorReportingSaving,
    externalNetworkEnabled,
    floatingCardAlwaysOnTop,
    floatingCardShowOnStartup,
    generalLoaded,
    generalLoadFailed,
    getResetLabelByTarget,
    ghcpAutoRefresh,
    ghcpAutoRefreshCustomMode,
    ghcpAutoRefreshIsPreset,
    ghcpQuotaAlertEnabled,
    ghcpQuotaAlertThreshold,
    ghcpQuotaAlertThresholdCustomMode,
    ghcpQuotaAlertThresholdIsPreset,
    grokAutoRefresh,
    grokCliPath,
    grokCliSaving,
    grokCliStatus,
    grokCliStatusError,
    grokOpencodeAuthOverwriteOnSwitch,
    grokOpencodeSyncOnSwitch,
    grokQuotaAlertEnabled,
    grokQuotaAlertThreshold,
    grokSyncOfficialAuthOnSwitch,
    handleErrorReportingEnabledChange,
    handlePickAppPath,
    handleResetAppPath,
    handleSelectClaudeLaunchCandidate,
    handleSelectTraeLaunchCandidate,
    hasActiveResetTasks,
    hideDockIcon,
    isAppPathResetDetecting,
    isMacOS,
    isWindows,
    kiroAppPath,
    kiroAutoRefresh,
    kiroAutoRefreshCustomMode,
    kiroAutoRefreshIsPreset,
    kiroQuotaAlertEnabled,
    kiroQuotaAlertThreshold,
    kiroQuotaAlertThresholdCustomMode,
    kiroQuotaAlertThresholdIsPreset,
    language,
    languageOptions,
    loadGeneralConfig,
    loadUpdateSettings,
    menuBarQuotaEnabled,
    menuBarLeftClickOpensMainWindow,
    setMenuBarLeftClickOpensMainWindow,
    menuBarQuotaPlatform,
    menuBarQuotaPlatformOptions,
    normalizeNumberInput,
    openMenuBarQuotaModal,
    platformSettingsOrder,
    qoderAutoRefresh,
    qoderAutoRefreshCustomMode,
    qoderAutoRefreshIsPreset,
    qoderQuotaAlertEnabled,
    qoderQuotaAlertThreshold,
    qoderQuotaAlertThresholdCustomMode,
    qoderQuotaAlertThresholdIsPreset,
    qoderCnAutoRefresh,
    qoderCnAutoRefreshCustomMode,
    qoderCnAutoRefreshIsPreset,
    qoderCnQuotaAlertEnabled,
    qoderCnQuotaAlertThreshold,
    qoderCnQuotaAlertThresholdCustomMode,
    qoderCnQuotaAlertThresholdIsPreset,
    quotaAlertEnabled,
    quotaAlertThreshold,
    quotaAlertThresholdCustomMode,
    quotaAlertThresholdIsPreset,
    reducedMotionEnabled,
    resourceSaverEnabled,
    REFRESH_PRESET_VALUES,
    rememberMainWindowState,
    renderAccountLevelRefreshConfig,
    renderCurrentAccountRefreshRow,
    renderPlatformAutoRefreshRow,
    renderPlatformQuotaAlertRows,
    renderSessionSharingRow,
    renderTraeVariantSettingsGroup,
    sanitizeNumberInput,
    saveGrokCliPath,
    setAntigravityDualSwitchNoRestartEnabled,
    setAntigravityLaunchOnSwitch,
    setAntigravityDesktopSettings,
    setAppAutoLaunchEnabled,
    setAutoImportFromLocalEnabled,
    setAutoImportScanBusy,
    setAutoImportScanStatus,
    setAutoInstall,
    setAutoRefresh,
    setAutoRefreshCustomMode,
    setAutoSwitchAccountScopeMode,
    setAutoSwitchCreditsEnabled,
    setAutoSwitchCreditsThreshold,
    setAutoSwitchCreditsThresholdCustomMode,
    setAutoSwitchEnabled,
    setAutoSwitchSelectedAccountIds,
    setAutoSwitchThreshold,
    setAgWindowThresholdsEnabled,
    setAgFiveHourThreshold,
    setAgWeeklyThreshold,
    setAutoSwitchThresholdCustomMode,
    setClaudeAppPath,
    setClaudeAutoRefresh,
    setClaudeAutoRefreshCustomMode,
    setClaudeQuotaAlertEnabled,
    setClaudeQuotaAlertThreshold,
    setClaudeQuotaAlertThresholdCustomMode,
    setClaudeQuotaDisplayRemaining,
    setCloseBehavior,
    setCodebuddyAutoRefresh,
    setCodebuddyAutoRefreshCustomMode,
    setCodebuddyCnAutoRefresh,
    setCodebuddyCnAutoRefreshCustomMode,
    setCodebuddyCnQuotaAlertEnabled,
    setCodebuddyCnQuotaAlertThreshold,
    setCodebuddyCnQuotaAlertThresholdCustomMode,
    setCodebuddyCnShareSessionsOnSwitch,
    setCodebuddyQuotaAlertEnabled,
    setCodebuddyQuotaAlertThreshold,
    setCodebuddyQuotaAlertThresholdCustomMode,
    setCodebuddyShareSessionsOnSwitch,
    setCursorAppPath,
    setCursorAutoRefresh,
    setCursorAutoRefreshCustomMode,
    setCursorQuotaAlertEnabled,
    setCursorQuotaAlertThreshold,
    setCursorQuotaAlertThresholdCustomMode,
    setDefaultTerminal,
    setExternalNetworkEnabled,
    setFloatingCardAlwaysOnTop,
    setFloatingCardShowOnStartup,
    setGhcpAutoRefresh,
    setGhcpAutoRefreshCustomMode,
    setGhcpQuotaAlertEnabled,
    setGhcpQuotaAlertThreshold,
    setGhcpQuotaAlertThresholdCustomMode,
    setGrokAutoRefresh,
    setGrokCliPath,
    setGrokCliStatusError,
    setGrokOpencodeAuthOverwriteOnSwitch,
    setGrokOpencodeSyncOnSwitch,
    setGrokQuotaAlertEnabled,
    setGrokQuotaAlertThreshold,
    setGrokSyncOfficialAuthOnSwitch,
    setHideDockIcon,
    setShowTrayIcon,
    setKiroAppPath,
    setKiroAutoRefresh,
    setKiroAutoRefreshCustomMode,
    setKiroQuotaAlertEnabled,
    setKiroQuotaAlertThreshold,
    setKiroQuotaAlertThresholdCustomMode,
    setLanguage,
    setMenuBarQuotaEnabled,
    setQoderAutoRefresh,
    setQoderAutoRefreshCustomMode,
    setQoderQuotaAlertEnabled,
    setQoderQuotaAlertThreshold,
    setQoderQuotaAlertThresholdCustomMode,
    setQoderCnAutoRefresh,
    setQoderCnAutoRefreshCustomMode,
    setQoderCnQuotaAlertEnabled,
    setQoderCnQuotaAlertThreshold,
    setQoderCnQuotaAlertThresholdCustomMode,
    setQuotaAlertEnabled,
    setQuotaAlertThreshold,
    setQuotaAlertThresholdCustomMode,
    setReducedMotionEnabled,
    setResourceSaverEnabled,
    setRememberMainWindowState,
    setSideNavLayoutMode,
    setStartupMinimized,
    setStartupPage,
    setTheme,
    setThemeColor,
    setTokenKeeperEnabled,
    setTopRightAdVisible,
    setTraeAppPath,
    setTraeAutoRefresh,
    setTraeAutoRefreshCustomMode,
    setTraeCnAutoRefresh,
    setTraeCnAutoRefreshCustomMode,
    setTraeCnQuotaAlertEnabled,
    setTraeCnQuotaAlertThreshold,
    setTraeCnQuotaAlertThresholdCustomMode,
    setTraeQuotaAlertEnabled,
    setTraeQuotaAlertThreshold,
    setTraeQuotaAlertThresholdCustomMode,
    setTraeSoloAutoRefresh,
    setTraeSoloAutoRefreshCustomMode,
    setTraeSoloCnAutoRefresh,
    setTraeSoloCnAutoRefreshCustomMode,
    setTraeSoloCnQuotaAlertEnabled,
    setTraeSoloCnQuotaAlertThreshold,
    setTraeSoloCnQuotaAlertThresholdCustomMode,
    setTraeSoloQuotaAlertEnabled,
    setTraeSoloQuotaAlertThreshold,
    setTraeSoloQuotaAlertThresholdCustomMode,
    setTrayIconStyle,
    setUiScale,
    setUpdateRemindersEnabled,
    setVscodeAppPath,
    setWebdavAllowedDomains,
    setWindsurfAppPath,
    setWindsurfAutoRefresh,
    setWindsurfAutoRefreshCustomMode,
    setWindsurfQuotaAlertEnabled,
    setWindsurfQuotaAlertThreshold,
    setWindsurfQuotaAlertThresholdCustomMode,
    setWorkbuddyAppPath,
    setWorkbuddyAutoRefresh,
    setWorkbuddyAutoRefreshCustomMode,
    setWorkbuddyQuotaAlertEnabled,
    setWorkbuddyQuotaAlertThreshold,
    setWorkbuddyQuotaAlertThresholdCustomMode,
    setWorkbuddyShareSessionsOnSwitch,
    setWorkbuddyAiShareSessionsOnSwitch,
    setZcodeAppPath,
    setZcodeAutoRefresh,
    setZcodeAutoRefreshCustomMode,
    setZedAppPath,
    setZedAutoRefresh,
    setZedAutoRefreshCustomMode,
    setZedQuotaAlertEnabled,
    setZedQuotaAlertThreshold,
    setZedQuotaAlertThresholdCustomMode,
    sideNavLayoutMode,
    startupMinimized,
    startupPage,
    t,
    terminalOptions,
    theme,
    themeColor,
    THRESHOLD_PRESET_VALUES,
    tokenKeeperEnabled,
    topRightAdVisible,
    traeAppPath,
    traeAutoRefresh,
    traeAutoRefreshCustomMode,
    traeAutoRefreshIsPreset,
    traeCnAutoRefresh,
    traeCnAutoRefreshCustomMode,
    traeCnAutoRefreshIsPreset,
    traeCnQuotaAlertEnabled,
    traeCnQuotaAlertThreshold,
    traeCnQuotaAlertThresholdCustomMode,
    traeCnQuotaAlertThresholdIsPreset,
    traeLaunchCandidates,
    traeLaunchCandidatesTarget,
    traeQuotaAlertEnabled,
    traeQuotaAlertThreshold,
    traeQuotaAlertThresholdCustomMode,
    traeQuotaAlertThresholdIsPreset,
    traeSoloAutoRefresh,
    traeSoloAutoRefreshCustomMode,
    traeSoloAutoRefreshIsPreset,
    traeSoloCnAutoRefresh,
    traeSoloCnAutoRefreshCustomMode,
    traeSoloCnAutoRefreshIsPreset,
    traeSoloCnQuotaAlertEnabled,
    traeSoloCnQuotaAlertThreshold,
    traeSoloCnQuotaAlertThresholdCustomMode,
    traeSoloCnQuotaAlertThresholdIsPreset,
    traeSoloQuotaAlertEnabled,
    traeSoloQuotaAlertThreshold,
    traeSoloQuotaAlertThresholdCustomMode,
    traeSoloQuotaAlertThresholdIsPreset,
    trayIconStyle,
    showTrayIcon,
    uiScale,
    updateRemindersEnabled,
    updateRemindersLoaded,
    updateRemindersTouchedRef,
    updateSettingsLoadFailed,
    vscodeAppPath,
    webdavAllowedDomains,
    windsurfAppPath,
    windsurfAutoRefresh,
    windsurfAutoRefreshCustomMode,
    windsurfAutoRefreshIsPreset,
    windsurfQuotaAlertEnabled,
    windsurfQuotaAlertThreshold,
    windsurfQuotaAlertThresholdCustomMode,
    windsurfQuotaAlertThresholdIsPreset,
    workbuddyAppPath,
    workbuddyAutoRefresh,
    workbuddyAutoRefreshCustomMode,
    workbuddyAutoRefreshIsPreset,
    workbuddyQuotaAlertEnabled,
    workbuddyQuotaAlertThreshold,
    workbuddyQuotaAlertThresholdCustomMode,
    workbuddyQuotaAlertThresholdIsPreset,
    workbuddyShareSessionsOnSwitch,
    workbuddyAiShareSessionsOnSwitch,
    minimaxCodeAppPath,
    minimaxCodeAutoRefresh,
    minimaxCodeAutoRefreshCustomMode,
    minimaxCodeAutoRefreshIsPreset,
    minimaxCodeQuotaAlertEnabled,
    minimaxCodeQuotaAlertThreshold,
    minimaxCodeQuotaAlertThresholdCustomMode,
    minimaxCodeQuotaAlertThresholdIsPreset,
    setMinimaxCodeAppPath,
    setMinimaxCodeAutoRefresh,
    setMinimaxCodeAutoRefreshCustomMode,
    setMinimaxCodeQuotaAlertEnabled,
    setMinimaxCodeQuotaAlertThreshold,
    setMinimaxCodeQuotaAlertThresholdCustomMode,
    zcodeAppPath,
    zcodeAutoRefresh,
    zcodeAutoRefreshCustomMode,
    zcodeAutoRefreshIsPreset,
    zedAppPath,
    zedAutoRefresh,
    zedAutoRefreshCustomMode,
    zedAutoRefreshIsPreset,
    zedQuotaAlertEnabled,
    zedQuotaAlertThreshold,
    zedQuotaAlertThresholdCustomMode,
    zedQuotaAlertThresholdIsPreset,
  } = props;

  const { timeDisplayMode, setTimeDisplayMode } = useUiConfigStore();
  const renderWorkbuddySessionSharing = (international: boolean) => {
    const label = international
      ? 'settings.general.workbuddyAiShareSessionsOnSwitch'
      : 'settings.general.workbuddyShareSessionsOnSwitch';
    const description = international
      ? 'settings.general.workbuddyAiShareSessionsOnSwitchDesc'
      : 'settings.general.workbuddyShareSessionsOnSwitchDesc';
    const setEnabled = international
      ? setWorkbuddyAiShareSessionsOnSwitch
      : setWorkbuddyShareSessionsOnSwitch;
    return (
      <div className="settings-row">
        <div className="row-label">
          <div
            className="row-title"
            title={t(label)}
            style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            {t(label)}
          </div>
          <div className="row-desc">{t(description)}</div>
        </div>
        <div className="row-control">
          <label className="switch">
            <input
              type="checkbox"
              aria-label={t(label)}
              checked={international ? workbuddyAiShareSessionsOnSwitch : workbuddyShareSessionsOnSwitch}
              onChange={(event) => setEnabled(event.target.checked)}
            />
            <span className="slider" />
          </label>
        </div>
      </div>
    );
  };

  return (
          <>
          {(generalLoadFailed || updateSettingsLoadFailed) && (
            <div className="settings-load-error" role="alert">
              <AlertCircle size={16} />
              <span>{t('common.failed')}</span>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  if (generalLoadFailed) void loadGeneralConfig();
                  if (updateSettingsLoadFailed) void loadUpdateSettings();
                }}
              >
                <RefreshCw size={14} />
                {t('common.refresh')}
              </button>
            </div>
          )}
          <SettingsAccountTransferSection directoryEntryOnly />
          <AppBackgroundSettings />
          <fieldset
            className="settings-general-fieldset"
            disabled={!generalLoaded}
            aria-busy={!generalLoaded}
          >
            <div className="group-title">{t('settings.general.commonTitle', 'Chung')}</div>
            <div className="settings-group">
              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.language')}</div>
                  <div className="row-desc">{t('settings.general.languageDesc')}</div>
                </div>
                <div className="row-control">
                  <SettingsDropdown
                    value={language}
                    options={languageOptions.map((option) => ({
                      value: option.value,
                      label: option.label,
                    }))}
                    onChange={(nextValue) => setLanguage(normalizeLanguage(nextValue))}
                    ariaLabel={t('settings.general.language')}
                  />
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.theme')}</div>
                  <div className="row-desc">{t('settings.general.themeDesc')}</div>
                </div>
                <div className="row-control">
                  <SettingsDropdown
                    value={theme}
                    options={[
                      { value: 'light', label: t('settings.general.themeLight') },
                      { value: 'dark', label: t('settings.general.themeDark') },
                      { value: 'system', label: t('settings.general.themeSystem') },
                    ]}
                    onChange={setTheme}
                    ariaLabel={t('settings.general.theme')}
                  />
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">
                    {t('settings.general.uiEffectsMode', 'Hiệu ứng giao diện')}
                  </div>
                  <div className="row-desc">
                    {t(
                      'settings.general.uiEffectsModeDesc',
                      'Tối ưu (mặc định): giảm mờ kính nền & tạm dừng hoạt ảnh khi ẩn/khuất để nhẹ GPU; Đầy đủ: giữ nguyên 100% hiệu ứng cũ. Lưu ý: hình nền động GIF/video tiêu tốn GPU hơn ảnh tĩnh.'
                    )}
                  </div>
                </div>
                <div className="row-control">
                  <SettingsDropdown
                    value={uiPerfMode}
                    options={[
                      { value: 'optimized', label: t('settings.general.uiEffectsOptimized', 'Tối ưu (mặc định)') },
                      { value: 'full', label: t('settings.general.uiEffectsFull', 'Đầy đủ') },
                    ]}
                    onChange={(nextValue) => setUiPerfMode(nextValue as UiPerfMode)}
                    ariaLabel={t('settings.general.uiEffectsMode', 'Hiệu ứng giao diện')}
                  />
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">
                    {t('settings.general.reducedMotion', 'Giảm chuyển động')}
                  </div>
                  <div className="row-desc">
                    {t(
                      'settings.general.reducedMotionDesc',
                      'Giảm fade, chuyển modal, bóng, blur và cuộn mượt; chỉ giữ phản hồi tải cần thiết'
                    )}
                  </div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={reducedMotionEnabled}
                      onChange={(event) => setReducedMotionEnabled(event.target.checked)}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">
                    {t('settings.general.resourceSaver', 'Chế độ tiết kiệm tài nguyên')}
                  </div>
                  <div className="row-desc">
                    {t(
                      'settings.general.resourceSaverDesc',
                      'Giảm tần suất làm mới nền khi cửa sổ ẩn; dữ liệu có thể cập nhật chậm hơn'
                    )}
                  </div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={resourceSaverEnabled}
                      onChange={(event) => setResourceSaverEnabled(event.target.checked)}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.defaultTerminal', 'Terminal mặc định')}</div>
                  <div className="row-desc">{t('settings.general.defaultTerminalDesc', 'Terminal được sử dụng khi mở CLI')}</div>
                </div>
                <div className="row-control">
                  <SettingsDropdown
                    value={defaultTerminal}
                    options={terminalOptions.map((option) => ({
                      value: option.value,
                      label: option.label,
                    }))}
                    onChange={setDefaultTerminal}
                    ariaLabel={t('settings.general.defaultTerminal', 'Terminal mặc định')}
                  />
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.sideNavLayout', 'Bố cục thanh bên')}</div>
                  <div className="row-desc">{t('settings.general.sideNavLayoutDesc', 'Chuyển giữa bố cục thanh bên gốc và cổ điển')}</div>
                </div>
                <div className="row-control">
                  <SettingsDropdown
                    value={sideNavLayoutMode}
                    options={[
                      { value: 'original', label: t('settings.general.sideNavLayoutOriginal', 'Bố cục gốc') },
                      { value: 'classic', label: t('settings.general.sideNavLayoutClassic', 'Bố cục cổ điển') },
                    ]}
                    onChange={(nextValue) => setSideNavLayoutMode(nextValue as SideNavLayoutMode)}
                    ariaLabel={t('settings.general.sideNavLayout', 'Bố cục thanh bên')}
                  />
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.uiScale')}</div>
                  <div className="row-desc">{t('settings.general.uiScaleDesc')}</div>
                </div>
                <div className="row-control">
                  <SettingsDropdown
                    value={uiScale}
                    options={UI_SCALE_OPTIONS.map((value) => ({
                      value,
                      label: `${Math.round(Number.parseFloat(value) * 100)}%`,
                    }))}
                    onChange={setUiScale}
                    ariaLabel={t('settings.general.uiScale')}
                  />
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.closeBehavior')}</div>
                  <div className="row-desc">{t('settings.general.closeBehaviorDesc')}</div>
                </div>
                <div className="row-control">
                  <SettingsDropdown
                    value={closeBehavior}
                    options={[
                      { value: 'ask', label: t('settings.general.closeBehaviorAsk') },
                      {
                        value: 'minimize',
                        label: t(showTrayIcon ? 'settings.general.closeBehaviorMinimize' : 'closeDialog.minimizeWindow'),
                      },
                      { value: 'quit', label: t('settings.general.closeBehaviorQuit') },
                    ]}
                    onChange={(nextValue) => setCloseBehavior(nextValue as 'ask' | 'minimize' | 'quit')}
                    ariaLabel={t('settings.general.closeBehavior')}
                  />
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">
                    {t('settings.general.startupMinimized', 'Khởi động thu nhỏ')}
                  </div>
                  <div className="row-desc">
                    {t(
                      'settings.general.startupMinimizedDesc',
                      'Tự động thu nhỏ cửa sổ chính sau khi ứng dụng khởi động; khôi phục từ Dock, thanh tác vụ hoặc khay'
                    )}
                  </div>
                </div>
                <div className="row-control">
                  <SettingsDropdown
                    value={startupMinimized ? 'true' : 'false'}
                    options={[
                      { value: 'false', label: t('common.disable', 'Tắt') },
                      { value: 'true', label: t('common.enable', 'Bật') },
                    ]}
                    onChange={(nextValue) => setStartupMinimized(nextValue === 'true')}
                    ariaLabel={t('settings.general.startupMinimized', 'Khởi động thu nhỏ')}
                  />
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">
                    {t('settings.general.rememberMainWindowState', 'Ghi nhớ vị trí và kích thước cửa sổ')}
                  </div>
                  <div className="row-desc">
                    {t(
                      'settings.general.rememberMainWindowStateDesc',
                      'Khôi phục vị trí và kích thước sau khi khởi động lại hoặc mở từ khay; mặc định tắt'
                    )}
                  </div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={rememberMainWindowState}
                      onChange={(event) => setRememberMainWindowState(event.target.checked)}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.timeDisplayMode', 'Hiển thị thời gian')}</div>
                  <div className="row-desc">{t('settings.general.timeDisplayModeDesc', 'Thời gian trên thẻ và danh sách tài khoản. Mặc định là thời gian chuyển tài khoản')}</div>
                </div>
                <div className="row-control">
                  <SettingsDropdown
                    value={timeDisplayMode}
                    options={[
                      { value: 'switch', label: t('accounts.lastSwitchTime', 'Lần chuyển') },
                      { value: 'refresh', label: t('accounts.refreshTime', 'Lần làm mới') },
                    ]}
                    onChange={(nextValue) => setTimeDisplayMode(nextValue as 'switch' | 'refresh')}
                    ariaLabel={t('settings.general.timeDisplayMode', 'Hiển thị thời gian')}
                  />
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.autoUpdate')}</div>
                  <div className="row-desc">{t('settings.general.autoUpdateDesc')}</div>
                </div>
                <div className="row-control">
                  <SettingsDropdown
                    value={autoInstall ? 'true' : 'false'}
                    disabled={!autoInstallLoaded}
                    options={[
                      { value: 'false', label: t('settings.general.autoUpdateOff') },
                      { value: 'true', label: t('settings.general.autoUpdateOn') },
                    ]}
                    onChange={(nextValue) => {
                      autoInstallTouchedRef.current = true;
                      setAutoInstall(nextValue === 'true');
                    }}
                    ariaLabel={t('settings.general.autoUpdate')}
                  />
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.updateReminder')}</div>
                  <div className="row-desc">{t('settings.general.updateReminderDesc')}</div>
                </div>
                <div className="row-control">
                  <SettingsDropdown
                    value={updateRemindersEnabled ? 'true' : 'false'}
                    disabled={!updateRemindersLoaded}
                    options={[
                      { value: 'true', label: t('settings.general.updateReminderOn') },
                      { value: 'false', label: t('settings.general.updateReminderOff') },
                    ]}
                    onChange={(nextValue) => {
                      updateRemindersTouchedRef.current = true;
                      setUpdateRemindersEnabled(nextValue === 'true');
                    }}
                    ariaLabel={t('settings.general.updateReminder')}
                  />
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.showTrayIcon')}</div>
                  <div className="row-desc">{t('settings.general.showTrayIconDesc')}</div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      aria-label={t('settings.general.showTrayIcon')}
                      checked={showTrayIcon}
                      onChange={(event) => setShowTrayIcon(event.target.checked)}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>

              {isMacOS && (
                <>
                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">
                        {t('settings.general.hideDockIcon', 'Ẩn biểu tượng Dock (chỉ macOS)?')}
                      </div>
                      <div className="row-desc">
                        {t(
                          'settings.general.hideDockIconDesc',
                          'Điều khiển hiển thị biểu tượng Dock độc lập, không phụ thuộc vào hành vi thu nhỏ cửa sổ'
                        )}
                      </div>
                    </div>
                    <div className="row-control">
                      <SettingsDropdown
                        value={hideDockIcon ? 'true' : 'false'}
                        options={[
                          { value: 'false', label: t('settings.general.hideDockIconOff', 'Không (Hiện biểu tượng Dock)') },
                          { value: 'true', label: t('settings.general.hideDockIconOn', 'Có (Ẩn biểu tượng Dock)') },
                        ]}
                        onChange={(nextValue) => setHideDockIcon(nextValue === 'true')}
                        ariaLabel={t('settings.general.hideDockIcon', 'Ẩn biểu tượng Dock (chỉ macOS)?')}
                      />
                    </div>
                  </div>

                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">
                        {t('settings.general.trayIconStyle', 'Kiểu biểu tượng thanh menu (chỉ macOS)')}
                      </div>
                      <div className="row-desc">
                        {t(
                          'settings.general.trayIconStyleDesc',
                          'Chọn biểu tượng đơn sắc của hệ thống hoặc biểu tượng app gốc có màu'
                        )}
                      </div>
                    </div>
                    <div className="row-control">
                      <SettingsDropdown
                        value={trayIconStyle}
                        disabled={!showTrayIcon}
                        options={[
                          { value: 'template', label: t('settings.general.trayIconStyleTemplate', 'Biểu tượng đơn sắc') },
                          { value: 'color', label: t('settings.general.trayIconStyleColor', 'Biểu tượng màu') },
                        ]}
                        onChange={(nextValue) =>
                          setTrayIconStyle(nextValue === 'color' ? 'color' : 'template')
                        }
                        ariaLabel={t('settings.general.trayIconStyle', 'Kiểu biểu tượng thanh menu (chỉ macOS)')}
                      />
                    </div>
                  </div>

                  <MenuBarLeftClickSetting
                    opensMainWindow={menuBarLeftClickOpensMainWindow}
                    disabled={!showTrayIcon}
                    onChange={setMenuBarLeftClickOpensMainWindow}
                  />

                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">
                        {t('settings.general.menuBarQuota', 'Hạn mức trực tiếp trên thanh menu')}
                      </div>
                      <div className="row-desc">
                        {showTrayIcon && menuBarQuotaEnabled
                          ? t(
                              'settings.general.menuBarQuotaEnabledDesc',
                              'Đã bật · {{platform}} · Hạn mức có sẵn của tài khoản hiện tại',
                              {
                                platform:
                                  menuBarQuotaPlatformOptions.find(
                                    (option) => option.value === menuBarQuotaPlatform
                                  )?.label ?? menuBarQuotaPlatform,
                              }
                            )
                          : t(
                              'settings.general.menuBarQuotaDesc',
                              'Khi bật, hiển thị hạn mức còn lại của tài khoản hiện tại nền tảng đã chọn cạnh biểu tượng. Tùy chọn nền tảng trong hộp thoại.'
                            )}
                      </div>
                    </div>
                    <div className="row-control">
                      <SettingsDropdown
                        value={showTrayIcon && menuBarQuotaEnabled ? 'true' : 'false'}
                        disabled={!showTrayIcon}
                        options={[
                          { value: 'false', label: t('common.disable', 'Tắt') },
                          { value: 'true', label: t('common.enable', 'Bật') },
                        ]}
                        onChange={(nextValue) => {
                          if (nextValue === 'true') {
                            openMenuBarQuotaModal(menuBarQuotaEnabled ? 'edit' : 'enable');
                            return;
                          }
                          setMenuBarQuotaEnabled(false);
                        }}
                        ariaLabel={t('settings.general.menuBarQuota', 'Hạn mức trực tiếp trên thanh menu')}
                      />
                      {showTrayIcon && menuBarQuotaEnabled ? (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => openMenuBarQuotaModal('edit')}
                        >
                          {t('settings.general.menuBarQuotaConfigure', 'Cấu hình')}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </>
              )}

              <FloatingCardSettings
                startup={floatingCardShowOnStartup} onTop={floatingCardAlwaysOnTop}
                onStartupChange={setFloatingCardShowOnStartup} onTopChange={setFloatingCardAlwaysOnTop}
              />

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.appAutoLaunch')}</div>
                  <div className="row-desc">{t('settings.general.appAutoLaunchDesc')}</div>
                </div>
                <div className="row-control">
                  <SettingsDropdown
                    value={appAutoLaunchEnabled ? 'true' : 'false'}
                    options={[
                      { value: 'false', label: t('common.disable', 'Tắt') },
                      { value: 'true', label: t('common.enable', 'Bật') },
                    ]}
                    onChange={(nextValue) => setAppAutoLaunchEnabled(nextValue === 'true')}
                    ariaLabel={t('settings.general.appAutoLaunch')}
                  />
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">
                    {t('settings.general.tokenKeeper', 'Giữ auth')}
                  </div>
                  <div className="row-desc">
                    {t(
                      'settings.general.tokenKeeperDesc',
                      'Chỉ làm mới Token tài khoản theo từng nhóm nhỏ khi ủy quyền sắp hết hạn, giảm áp lực yêu cầu nền khi có nhiều tài khoản.',
                    )}
                  </div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={tokenKeeperEnabled}
                      onChange={(e) => setTokenKeeperEnabled(e.target.checked)}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">
                    {t('settings.general.autoImportFromLocal', 'Tự nhập tài khoản cục bộ')}
                  </div>
                  <div className="row-desc">
                    {t(
                      'settings.general.autoImportFromLocalDesc',
                      'Bật sẽ quét và nhập đăng nhập cục bộ ngay; sau đó tự nhập khi client chính thức đổi tài khoản. Có thể hỏi quyền keychain.',
                    )}
                    {autoImportScanStatus ? (
                      <div
                        className="row-desc-extra"
                        style={{
                          marginTop: 6,
                          opacity: autoImportScanBusy ? 0.9 : 1,
                        }}
                      >
                        {autoImportScanStatus}
                      </div>
                    ) : null}
                  </div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={autoImportFromLocalEnabled}
                      onChange={(e) => {
                        const enabled = e.target.checked;
                        setAutoImportFromLocalEnabled(enabled);
                        if (!enabled) {
                          // 作废进行中的扫描结果，避免关了之后又刷回完成文案
                          autoImportScanSeqRef.current += 1;
                          setAutoImportScanBusy(false);
                          setAutoImportScanStatus(
                            autoImportScanBusy
                              ? t(
                                  'settings.general.autoImportFromLocalScanCancelled',
                                  'Đã tắt; kết quả quét đang chạy sẽ bị bỏ qua',
                                )
                              : '',
                          );
                          return;
                        }
                        const scanSeq = ++autoImportScanSeqRef.current;
                        setAutoImportScanBusy(true);
                        setAutoImportScanStatus(
                          t(
                            'settings.general.autoImportFromLocalScanning',
                            'Đang quét tài khoản cục bộ… có thể tắt bất cứ lúc nào',
                          ),
                        );
                        void (async () => {
                          try {
                            // 等 patch 自动保存生效后再扫（debounce 300ms）
                            await new Promise((resolve) => window.setTimeout(resolve, 450));
                            if (autoImportScanSeqRef.current !== scanSeq) {
                              return;
                            }
                            const result = await invoke<{
                              scanned: number;
                              imported: number;
                              failed: number;
                              platforms: string[];
                            }>('scan_auto_local_import');
                            if (autoImportScanSeqRef.current !== scanSeq) {
                              return;
                            }
                            if (result.imported > 0) {
                              setAutoImportScanStatus(
                                t('settings.general.autoImportFromLocalScanDone', {
                                  imported: result.imported,
                                  scanned: result.scanned,
                                  defaultValue:
                                    'Xong: tìm {{scanned}}, đã nhập {{imported}}',
                                }),
                              );
                            } else if (result.failed > 0) {
                              setAutoImportScanStatus(
                                t(
                                  'settings.general.autoImportFromLocalScanPartial',
                                  'Xong: một số nền tảng lỗi',
                                ),
                              );
                            } else {
                              setAutoImportScanStatus(
                                t(
                                  'settings.general.autoImportFromLocalScanEmpty',
                                  'Xong: không có đăng nhập để nhập',
                                ),
                              );
                            }
                          } catch (err) {
                            if (autoImportScanSeqRef.current !== scanSeq) {
                              return;
                            }
                            console.error('Quét tự động nhập tài khoản trên máy thất bại:', err);
                            setAutoImportScanStatus(
                              t('settings.general.autoImportFromLocalScanFailed', {
                                error: String(err),
                                defaultValue: 'Quét thất bại: {{error}}',
                              }),
                            );
                          } finally {
                            if (autoImportScanSeqRef.current === scanSeq) {
                              setAutoImportScanBusy(false);
                            }
                          }
                        })();
                      }}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">
                    {t('settings.general.errorReporting')}
                  </div>
                  <div className="row-desc">
                    {t('settings.general.errorReportingDesc')}
                  </div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={errorReportingEnabled}
                      disabled={errorReportingSaving}
                      onChange={(e) => void handleErrorReportingEnabledChange(e.target.checked)}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>

              <FloatingCardShowSetting />

              <DataDirectorySetting />

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">
                    {t('settings.general.topRightAdVisible', 'Hiện quảng bá trên cùng')}
                  </div>
                  <div className="row-desc">
                    {t(
                      'settings.general.topRightAdVisibleDesc',
                      'Ẩn vị trí quảng bá trên cùng trong ứng dụng. Trang Nhà tài trợ không bị ảnh hưởng.'
                    )}
                  </div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={topRightAdVisible}
                      onChange={(e) => setTopRightAdVisible(e.target.checked)}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>

              <StartupPageSetting value={startupPage} onChange={setStartupPage} />

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">
                    {t('settings.general.themeColor', 'Gói màu')}
                  </div>
                  <div className="row-desc">
                    {t(
                      'settings.general.themeColorDesc',
                      'Chồng gói màu lên sáng/tối'
                    )}
                  </div>
                </div>
                <div className="row-control">
                  <ThemeColorSetting value={themeColor} onChange={setThemeColor} />
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">
                    {t('settings.general.externalNetwork', 'Cho phép mạng ngoài')}
                  </div>
                  <div className="row-desc">
                    {t(
                      'settings.general.externalNetworkDesc',
                      'Tắt: chặn WebDAV, usage OpenRouter, thông báo và kiểm tra cập nhật (tính năng local vẫn chạy).'
                    )}
                  </div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={externalNetworkEnabled}
                      onChange={(e) => setExternalNetworkEnabled(e.target.checked)}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">
                    {t('settings.general.webdavAllowedDomains', 'Danh sách domain WebDAV')}
                  </div>
                  <div className="row-desc">
                    {t(
                      'settings.general.webdavAllowedDomainsDesc',
                      'Cách nhau bằng dấu phẩy; trống = không giới hạn'
                    )}
                  </div>
                </div>
                <div className="row-control">
                  <input
                    className="settings-input"
                    value={webdavAllowedDomains}
                    onChange={(e) => setWebdavAllowedDomains(e.target.value)}
                    placeholder="example.com, dav.example.org"
                  />
                </div>
              </div>

              <ResetAppSetting />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <PlatformSettingsSection platformId={'antigravity'} order={platformSettingsOrder.antigravity}>
                <div className="group-title">{t('settings.general.antigravitySettingsTitle', 'Cài đặt Antigravity IDE')}</div>
                <div className="settings-group">
                  <GeneralPlatformProxySettings platform="antigravity" />
                  <div className="settings-row"><PlatformLaunchPathField target="antigravity_cli" /></div>
              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.autoRefresh')}</div>
                  <div className="row-desc">{t('settings.general.antigravityAutoRefreshDesc')}</div>
                </div>
                <div className="row-control">
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    {autoRefreshCustomMode ? (
                      <div className="settings-inline-input" style={{ minWidth: '120px', width: 'auto' }}>
                        <input
                          type="number"
                          min={1}
                          max={999}
                          className="settings-select settings-select--input-mode settings-select--with-unit"
                          value={autoRefresh}
                          placeholder={t('quickSettings.inputMinutes', 'Nhập số phút')}
                          onChange={(e) => setAutoRefresh(sanitizeNumberInput(e.target.value))}
                        onBlur={() => {
                          const normalized = normalizeNumberInput(autoRefresh, 1, 999);
                          setAutoRefresh(normalized);
                          setAutoRefreshCustomMode(false);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const normalized = normalizeNumberInput(autoRefresh, 1, 999);
                            setAutoRefresh(normalized);
                            setAutoRefreshCustomMode(false);
                          }
                        }}
                      />
                        <span className="settings-input-unit">{t('settings.general.minutes')}</span>
                      </div>
                    ) : (
                      <SettingsRefreshPresetDropdown
                        value={autoRefresh}
                        isPreset={autoRefreshIsPreset}
                        setValue={setAutoRefresh}
                        setCustomMode={setAutoRefreshCustomMode}
                        disabledNonPreset={hasActiveResetTasks}
                        ariaLabel={t('settings.general.autoRefresh')}
                      />
                    )}
                  </div>
                  
                  {hasActiveResetTasks && (
                    <div style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '8px',
                      padding: '12px',
                      marginTop: '8px',
                      background: 'rgba(59, 130, 246, 0.1)',
                      borderRadius: '8px',
                      fontSize: '13px',
                      color: 'var(--accent)',
                      lineHeight: '1.5'
                    }}>
                      <AlertCircle size={16} style={{ marginTop: '2px', flexShrink: 0 }} />
                      <span>{t('settings.general.refreshIntervalLimited')}</span>
                    </div>
                  )}
                </div>
              </div>

	              {renderCurrentAccountRefreshRow('antigravity')}
	              {renderAccountLevelRefreshConfig('antigravity')}

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">
                    {t(
                      'settings.general.antigravityLaunchOnSwitch',
                      'Khởi chạy Antigravity IDE khi chuyển',
                    )}
                  </div>
                  <div className="row-desc">
                    {t(
                      'antigravityLaunch.quickSwitchSetting',
                    )}
                  </div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={antigravityLaunchOnSwitch}
                      onChange={(e) => setAntigravityLaunchOnSwitch(e.target.checked)}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>

              <AntigravitySshSyncSettingsControl />
              <div className="settings-row"><PlatformLaunchPathField target="antigravity_legacy" /></div>
              <AntigravityCommonSettingsVisibility variant="general" />
              <AntigravityDesktopSettingsFields
                settings={antigravityDesktopSettings}
                variant="general"
                onChange={updates => setAntigravityDesktopSettings(current => ({ ...current, ...updates }))}
              />
              <p className="row-desc">{t('antigravityLaunch.desktopSettingsHint')}</p>
              <div className="settings-row"><PlatformLaunchPathField target="antigravity" /></div>

              {antigravitySeamlessSwitchUnlocked && (
                <div className="settings-row">
                  <div className="row-label">
                    <div className="row-title">
                      {t(
                        'settings.general.antigravityDualSwitchNoRestart',
                        'Chuyển đôi không cần khởi động lại'
                      )}
                    </div>
                    <div className="row-desc">
                      {t(
                        'settings.general.antigravityDualSwitchNoRestartDesc',
                        'Khi chuyển tài khoản, việc ghi dữ liệu cục bộ và chuyển đổi liền mạch qua tiện ích mở rộng được thực hiện trong một luồng, không cần khởi động lại Antigravity IDE.'
                      )}
                    </div>
                  </div>
                  <div className="row-control">
                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={antigravityDualSwitchNoRestartEnabled}
                        onChange={(e) =>
                          setAntigravityDualSwitchNoRestartEnabled(e.target.checked)
                        }
                      />
                      <span className="slider"></span>
                    </label>
                  </div>
                </div>
              )}

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('quickSettings.autoSwitch.enable', 'Tự động chuyển đổi')}</div>
                  <div className="row-desc">{t('quickSettings.autoSwitch.hint', 'Tự động chuyển khi các nhóm mô hình đang theo dõi chạm ngưỡng; nếu bật theo dõi credits, nó cũng sẽ kích hoạt khi credits còn lại thấp hơn ngưỡng.')}</div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={autoSwitchEnabled}
                      onChange={(e) => setAutoSwitchEnabled(e.target.checked)}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>
              {autoSwitchEnabled && (
                <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                  <div className="row-label">
                    <div className="row-title">{t('quickSettings.autoSwitch.threshold', 'Ngưỡng chuyển đổi')}</div>
                    <div className="row-desc">{t('quickSettings.autoSwitch.thresholdDesc', 'Tự động chuyển sẽ kích hoạt khi các nhóm mô hình đang theo dõi chạm ngưỡng phần trăm này')}</div>
                  </div>
                  <div className="row-control">
                    {autoSwitchThresholdCustomMode ? (
                      <div className="settings-inline-input">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          className="settings-select settings-select--input-mode settings-select--with-unit"
                          value={autoSwitchThreshold}
                          placeholder={t('quickSettings.inputPercent', 'Nhập phần trăm')}
                          onChange={(e) => setAutoSwitchThreshold(sanitizeNumberInput(e.target.value))}
                        onBlur={() => {
                          const normalized = normalizeNumberInput(autoSwitchThreshold, 0, 100);
                          setAutoSwitchThreshold(normalized);
                          setAutoSwitchThresholdCustomMode(false);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const normalized = normalizeNumberInput(autoSwitchThreshold, 0, 100);
                            setAutoSwitchThreshold(normalized);
                            setAutoSwitchThresholdCustomMode(false);
                          }
                        }}
                      />
                        <span className="settings-input-unit">%</span>
                      </div>
                    ) : (
                      <SettingsThresholdPresetDropdown
                        value={autoSwitchThreshold}
                        isPreset={autoSwitchThresholdIsPreset}
                        setValue={setAutoSwitchThreshold}
                        setCustomMode={setAutoSwitchThresholdCustomMode}
                      />
                    )}
                  </div>
                </div>
              )}
              {autoSwitchEnabled && (
                <div className="settings-row">
                  <div className="row-label">
                    <div className="row-title">{t('quickSettings.autoSwitch.windowThresholdsEnable')}</div>
                    <div className="row-desc">{t('quickSettings.autoSwitch.windowThresholdsHint')}</div>
                  </div>
                  <div className="row-control">
                    <label className="switch">
                      <input type="checkbox" checked={agWindowThresholdsEnabled}
                        aria-label={t('quickSettings.autoSwitch.windowThresholdsEnable')}
                        onChange={(event) => setAgWindowThresholdsEnabled(event.target.checked)} />
                      <span className="slider" />
                    </label>
                  </div>
                </div>
              )}
              {autoSwitchEnabled && agWindowThresholdsEnabled && ([
                ['fiveHourThreshold', agFiveHourThreshold, setAgFiveHourThreshold],
                ['weeklyThreshold', agWeeklyThreshold, setAgWeeklyThreshold],
              ] as const).map(([key, value, setValue]) => {
                const label = t(`quickSettings.autoSwitch.${key}`);
                return (
                  <div className="settings-row" key={key}>
                    <div className="row-label"><div className="row-title">{label}</div></div>
                    <div className="row-control settings-inline-input">
                      <input type="number" min={0} max={100} value={value} aria-label={label}
                        className="settings-select settings-select--input-mode settings-select--with-unit"
                        onChange={(event) => setValue(sanitizeNumberInput(event.target.value))}
                        onBlur={() => setValue(normalizeNumberInput(value || '5', 0, 100))} />
                      <span className="settings-input-unit">%</span>
                    </div>
                  </div>
                );
              })}
              {autoSwitchEnabled && <AntigravityAutoSwitchFamilySettings
                variant="general" config={agFamilySettings}
                onChange={(updates) => setAgFamilySettings((previous) => ({ ...previous, ...updates }))} />}
              {autoSwitchEnabled && (
                <div className="settings-row">
                  <div className="row-label">
                    <div className="row-title">
                      {t('quickSettings.autoSwitch.creditsEnable', 'Theo dõi credits')}
                    </div>
                    <div className="row-desc">
                      {t('quickSettings.autoSwitch.creditsThresholdDesc', 'Cũng tự động chuyển khi credits còn lại nhỏ hơn hoặc bằng giá trị này')}
                    </div>
                  </div>
                  <div className="row-control">
                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={autoSwitchCreditsEnabled}
                        onChange={(e) => setAutoSwitchCreditsEnabled(e.target.checked)}
                      />
                      <span className="slider"></span>
                    </label>
                  </div>
                </div>
              )}
              {autoSwitchEnabled && autoSwitchCreditsEnabled && (
                <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                  <div className="row-label">
                    <div className="row-title">
                      {t('quickSettings.autoSwitch.creditsThreshold', 'Ngưỡng credits')}
                    </div>
                    <div className="row-desc">
                      {t('quickSettings.autoSwitch.creditsThresholdDesc', 'Cũng tự động chuyển khi credits còn lại nhỏ hơn hoặc bằng giá trị này')}
                    </div>
                  </div>
                  <div className="row-control">
                    {autoSwitchCreditsThresholdCustomMode ? (
                      <div className="settings-inline-input">
                        <input
                          type="number"
                          min={0}
                          className="settings-select settings-select--input-mode"
                          value={autoSwitchCreditsThreshold}
                          placeholder={t('quickSettings.inputCredits', 'Nhập credits')}
                          onChange={(e) =>
                            setAutoSwitchCreditsThreshold(sanitizeNumberInput(e.target.value))
                          }
                          onBlur={() => {
                            const normalized = normalizeNumberInput(autoSwitchCreditsThreshold, 0);
                            setAutoSwitchCreditsThreshold(normalized);
                            setAutoSwitchCreditsThresholdCustomMode(false);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const normalized = normalizeNumberInput(autoSwitchCreditsThreshold, 0);
                              setAutoSwitchCreditsThreshold(normalized);
                              setAutoSwitchCreditsThresholdCustomMode(false);
                            }
                          }}
                        />
                      </div>
                    ) : (
                      <SettingsThresholdPresetDropdown
                        value={autoSwitchCreditsThreshold}
                        isPreset={autoSwitchCreditsThresholdIsPreset}
                        setValue={setAutoSwitchCreditsThreshold}
                        setCustomMode={setAutoSwitchCreditsThresholdCustomMode}
                        presets={['0', '5', '10', '20']}
                        defaultCustomValue="5"
                        unit=""
                      />
                    )}
                  </div>
                </div>
              )}
              {autoSwitchEnabled && (
                <div className="settings-row settings-row--align-start" style={{ animation: 'fadeUp 0.3s ease both' }}>
                  <div className="row-label">
                    <div className="row-title">
                      {t('settings.general.autoSwitchAccountScope')}
                    </div>
                    <div className="row-desc">
                      {t('settings.general.autoSwitchAccountScopeDesc')}
                    </div>
                  </div>
                  <div className="row-control row-control--grow">
                    <AutoSwitchAccountScopeSelector
                      mode={autoSwitchAccountScopeMode}
                      onModeChange={setAutoSwitchAccountScopeMode}
                      selectedAccountIds={autoSwitchSelectedAccountIds}
                      onSelectedAccountIdsChange={setAutoSwitchSelectedAccountIds}
                      accounts={antigravityScopeAccounts}
                      groups={antigravityAccountGroups}
                      typeOptions={antigravityScopeTypeOptions}
                      useDialog
                    />
                  </div>
                </div>
              )}

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('quickSettings.quotaAlert.enable', 'Bật cảnh báo hạn mức')}</div>
                  <div className="row-desc">{t('quickSettings.quotaAlert.hint', 'Khi hạn mức của bất kỳ mô hình nào trong tài khoản hiện tại thấp hơn ngưỡng, gửi thông báo hệ thống và hiển thị thao tác chuyển tài khoản nhanh trong ứng dụng.')}</div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={quotaAlertEnabled}
                      onChange={(e) => setQuotaAlertEnabled(e.target.checked)}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>
              {quotaAlertEnabled && (
                <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                  <div className="row-label">
                    <div className="row-title">{t('quickSettings.quotaAlert.threshold', 'Ngưỡng cảnh báo')}</div>
                    <div className="row-desc">{t('quickSettings.quotaAlert.thresholdDesc', 'Kích hoạt cảnh báo khi hạn mức của bất kỳ mô hình nào thấp hơn tỷ lệ này')}</div>
                  </div>
                  <div className="row-control">
                    {quotaAlertThresholdCustomMode ? (
                      <div className="settings-inline-input">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          className="settings-select settings-select--input-mode settings-select--with-unit"
                          value={quotaAlertThreshold}
                          placeholder={t('quickSettings.inputPercent', 'Nhập phần trăm')}
                          onChange={(e) => setQuotaAlertThreshold(sanitizeNumberInput(e.target.value))}
                          onBlur={() => {
                            const normalized = normalizeNumberInput(quotaAlertThreshold, 0, 100);
                            setQuotaAlertThreshold(normalized);
                            setQuotaAlertThresholdCustomMode(false);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const normalized = normalizeNumberInput(quotaAlertThreshold, 0, 100);
                              setQuotaAlertThreshold(normalized);
                              setQuotaAlertThresholdCustomMode(false);
                            }
                          }}
                        />
                        <span className="settings-input-unit">%</span>
                      </div>
                    ) : (
                      <SettingsThresholdPresetDropdown
                        value={quotaAlertThreshold}
                        isPreset={quotaAlertThresholdIsPreset}
                        setValue={setQuotaAlertThreshold}
                        setCustomMode={setQuotaAlertThresholdCustomMode}
                      />
                    )}
                  </div>
                </div>
              )}
            </div>

              </PlatformSettingsSection>

              <SettingsCodexPlatformPanel {...props} />

              <PlatformSettingsSection platformId={'claude_manager'} order={platformSettingsOrder.claude_manager}>
                <div className="group-title">
                  {t('settings.general.claudeSettingsTitle', 'Cài đặt Claude')}
                </div>
                <div className="settings-group">
                  <GeneralPlatformProxySettings platform="claude" />
                  <div className="settings-row"><PlatformLaunchPathField target="claude_cli" /></div>
                  {renderPlatformAutoRefreshRow({
                    title: t(
                      'settings.general.claudeAutoRefresh',
                      'Tự động làm mới hạn mức Claude',
                    ),
                    description: t(
                      'settings.general.claudeAutoRefreshDesc',
                      'Tự động làm mới bộ nhớ đệm hạn mức cho tài khoản Claude trong nền.',
                    ),
                    value: claudeAutoRefresh,
                    setValue: setClaudeAutoRefresh,
                    customMode: claudeAutoRefreshCustomMode,
                    setCustomMode: setClaudeAutoRefreshCustomMode,
                    isPreset: claudeAutoRefreshIsPreset,
                  })}
                  {renderCurrentAccountRefreshRow('claude')}
                  {renderAccountLevelRefreshConfig('claude')}
                  {(isMacOS || isWindows) && (
                    <div className="settings-row">
                      <div className="row-label">
                        <div className="row-title">{t('settings.general.claudeShareCodeSessionsOnSwitch')}</div>
                        <div className="row-desc">{t('settings.general.claudeShareCodeSessionsOnSwitchDesc')}</div>
                      </div>
                      <div className="row-control">
                        <label className="switch">
                          <input
                            type="checkbox"
                            aria-label={t('settings.general.claudeShareCodeSessionsOnSwitch')}
                            checked={claudeShareCodeSessionsOnSwitch}
                            onChange={(event) => setClaudeShareCodeSessionsOnSwitch(event.target.checked)}
                          />
                          <span className="slider" />
                        </label>
                      </div>
                    </div>
                  )}
                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">
                        {t(
                          'settings.general.claudeQuotaDisplayRemaining',
                          'Claude hiển thị % còn lại',
                        )}
                      </div>
                      <div className="row-desc">
                        {t(
                          'settings.general.claudeQuotaDisplayRemainingDesc',
                          'Mặc định % đã dùng. Bật = % còn lại. Tự chuyển và cảnh báo vẫn theo đã dùng.',
                        )}
                      </div>
                    </div>
                    <div className="row-control">
                      <label className="switch">
                        <input
                          type="checkbox"
                          checked={claudeQuotaDisplayRemaining}
                          onChange={(e) => {
                            const enabled = e.target.checked;
                            setClaudeQuotaDisplayRemaining(enabled);
                            setClaudeQuotaDisplayRemainingEnabled(enabled);
                          }}
                        />
                        <span className="slider" />
                      </label>
                    </div>
                  </div>
                  <div className="settings-row settings-row--align-start">
                    <div className="row-label">
                      <div className="row-title">
                        {t('settings.general.claudeAppPath', 'Mục tiêu khởi chạy Claude Desktop')}
                      </div>
                      <div className="row-desc">
                        {t(
                          'settings.general.claudeAppPathDesc',
                          'Hồ sơ mặc định có thể dùng mục tiêu Microsoft Store; hồ sơ đa phiên bản cần Claude.exe thật.',
                        )}
                      </div>
                    </div>
                    <div className="row-control row-control--grow settings-claude-launch-control">
                      <div className="settings-claude-launch-row">
                        <input
                          type="text"
                          className="settings-input settings-input--path"
                          value={claudeAppPath}
                          placeholder={t(
                            'quickSettings.claude.appTargetPlaceholder',
                            'Đường dẫn Claude.exe hoặc shell:AppsFolder\\...',
                          )}
                          onChange={(e) => setClaudeAppPath(e.target.value)}
                        />
                        <button
                          className="btn btn-secondary"
                          onClick={() => handlePickAppPath('claude')}
                          disabled={isAppPathResetDetecting('claude')}
                        >
                          {t('settings.general.codexPathSelect', 'Chọn')}
                        </button>
                        <button
                          className="btn btn-secondary"
                          onClick={() => handleResetAppPath('claude')}
                          disabled={isAppPathResetDetecting('claude')}
                        >
                          <RefreshCw
                            size={16}
                            className={isAppPathResetDetecting('claude') ? 'spin' : undefined}
                          />
                          {isAppPathResetDetecting('claude')
                            ? t('common.loading', 'Đang tải...')
                            : getResetLabelByTarget('claude')}
                        </button>
                      </div>
                      {claudeLaunchCandidates.length > 0 ? (
                        <div className="settings-claude-candidate-list">
                          {claudeLaunchCandidates.map((candidate) => (
                            <button
                              key={`${candidate.target_type}:${candidate.target}`}
                              type="button"
                              className={`settings-claude-candidate-item${
                                claudeAppPath.trim() === candidate.target ? ' selected' : ''
                              }`}
                              onClick={() => handleSelectClaudeLaunchCandidate(candidate)}
                            >
                              <div className="settings-claude-candidate-main">
                                <span>{candidate.label || 'Claude Desktop'}</span>
                                <span className="settings-claude-candidate-badge">
                                  {candidate.target_type === 'windows_app'
                                    ? t('appPath.missing.windowsApp', 'Microsoft Store')
                                    : 'EXE'}
                                </span>
                              </div>
                              <div className="settings-claude-candidate-target">
                                {candidate.target}
                              </div>
                              {!candidate.supports_multi_instance ? (
                                <div className="settings-claude-candidate-note">
                                  {t(
                                    'appPath.missing.defaultOnly',
                                    'Chỉ dành cho desktop mặc định; hãy chọn Claude.exe thật cho hồ sơ đa phiên bản.',
                                  )}
                                </div>
                              ) : null}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                  {renderPlatformQuotaAlertRows({
                    enabled: claudeQuotaAlertEnabled,
                    setEnabled: setClaudeQuotaAlertEnabled,
                    threshold: claudeQuotaAlertThreshold,
                    setThreshold: setClaudeQuotaAlertThreshold,
                    customMode: claudeQuotaAlertThresholdCustomMode,
                    setCustomMode: setClaudeQuotaAlertThresholdCustomMode,
                    isPreset: claudeQuotaAlertThresholdIsPreset,
                  })}
                </div>
              </PlatformSettingsSection>

              <PlatformSettingsSection platformId={'github-copilot'} order={platformSettingsOrder['github-copilot']}>
                <div className="group-title">{t('settings.general.githubCopilotSettingsTitle', 'Cài đặt GitHub Copilot')}</div>
                <div className="settings-group">
              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.ghcpAutoRefresh', 'Tự động làm mới quota GitHub Copilot')}</div>
                  <div className="row-desc">{t('settings.general.ghcpAutoRefreshDesc', 'Tần suất cập nhật nền')}</div>
                </div>
                <div className="row-control">
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    {ghcpAutoRefreshCustomMode ? (
                      <div className="settings-inline-input" style={{ minWidth: '120px', width: 'auto' }}>
                        <input
                          type="number"
                          min={1}
                          max={999}
                          className="settings-select settings-select--input-mode settings-select--with-unit"
                          value={ghcpAutoRefresh}
                          placeholder={t('quickSettings.inputMinutes', 'Nhập số phút')}
                          onChange={(e) => setGhcpAutoRefresh(sanitizeNumberInput(e.target.value))}
                        onBlur={() => {
                          const normalized = normalizeNumberInput(ghcpAutoRefresh, 1, 999);
                          setGhcpAutoRefresh(normalized);
                          setGhcpAutoRefreshCustomMode(false);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const normalized = normalizeNumberInput(ghcpAutoRefresh, 1, 999);
                            setGhcpAutoRefresh(normalized);
                            setGhcpAutoRefreshCustomMode(false);
                          }
                        }}
                      />
                        <span className="settings-input-unit">{t('settings.general.minutes')}</span>
                      </div>
                    ) : (
                      <SettingsRefreshPresetDropdown
                        value={ghcpAutoRefresh}
                        isPreset={ghcpAutoRefreshIsPreset}
                        setValue={setGhcpAutoRefresh}
                        setCustomMode={setGhcpAutoRefreshCustomMode}
                      />
                    )}
                  </div>
                </div>
              </div>

              {renderCurrentAccountRefreshRow('ghcp')}
              {renderAccountLevelRefreshConfig('ghcp')}

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.vscodeAppPath', 'Đường dẫn ứng dụng VS Code')}</div>
                  <div className="row-desc">{t('settings.general.vscodeAppPathDesc', 'Để trống để dùng đường dẫn mặc định')}</div>
                </div>
                <div className="row-control row-control--grow">
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flex: 1 }}>
                    <input
                      type="text"
                      className="settings-input settings-input--path"
                      value={vscodeAppPath}
                      placeholder={t('settings.general.vscodeAppPathPlaceholder', 'Đường dẫn mặc định')}
                      onChange={(e) => setVscodeAppPath(e.target.value)}
                    />
                    <button
                      className="btn btn-secondary"
                      onClick={() => handlePickAppPath('vscode')}
                      disabled={isAppPathResetDetecting('vscode')}
                    >
                      {t('settings.general.vscodePathSelect', 'Chọn')}
                    </button>
                    <button
                      className="btn btn-secondary"
                      onClick={() => handleResetAppPath('vscode')}
                      disabled={isAppPathResetDetecting('vscode')}
                    >
                      <RefreshCw size={16} className={isAppPathResetDetecting('vscode') ? 'spin' : undefined} />
                      {isAppPathResetDetecting('vscode')
                        ? t('common.loading', 'Đang tải...')
                        : getResetLabelByTarget('vscode')}
                    </button>
                  </div>
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('quickSettings.quotaAlert.enable', 'Bật cảnh báo hạn mức')}</div>
                  <div className="row-desc">{t('quickSettings.quotaAlert.hint', 'Khi hạn mức của bất kỳ mô hình nào trong tài khoản hiện tại thấp hơn ngưỡng, gửi thông báo hệ thống và hiển thị thao tác chuyển tài khoản nhanh trong ứng dụng.')}</div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={ghcpQuotaAlertEnabled}
                      onChange={(e) => setGhcpQuotaAlertEnabled(e.target.checked)}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>
              {ghcpQuotaAlertEnabled && (
                <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                  <div className="row-label">
                    <div className="row-title">{t('quickSettings.quotaAlert.threshold', 'Ngưỡng cảnh báo')}</div>
                    <div className="row-desc">{t('quickSettings.quotaAlert.thresholdDesc', 'Kích hoạt cảnh báo khi hạn mức của bất kỳ mô hình nào thấp hơn tỷ lệ này')}</div>
                  </div>
                  <div className="row-control">
                    {ghcpQuotaAlertThresholdCustomMode ? (
                      <div className="settings-inline-input">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          className="settings-select settings-select--input-mode settings-select--with-unit"
                          value={ghcpQuotaAlertThreshold}
                          placeholder={t('quickSettings.inputPercent', 'Nhập phần trăm')}
                          onChange={(e) => setGhcpQuotaAlertThreshold(sanitizeNumberInput(e.target.value))}
                          onBlur={() => {
                            const normalized = normalizeNumberInput(ghcpQuotaAlertThreshold, 0, 100);
                            setGhcpQuotaAlertThreshold(normalized);
                            setGhcpQuotaAlertThresholdCustomMode(false);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const normalized = normalizeNumberInput(ghcpQuotaAlertThreshold, 0, 100);
                              setGhcpQuotaAlertThreshold(normalized);
                              setGhcpQuotaAlertThresholdCustomMode(false);
                            }
                          }}
                        />
                        <span className="settings-input-unit">%</span>
                      </div>
                    ) : (
                      <SettingsThresholdPresetDropdown
                        value={ghcpQuotaAlertThreshold}
                        isPreset={ghcpQuotaAlertThresholdIsPreset}
                        setValue={setGhcpQuotaAlertThreshold}
                        setCustomMode={setGhcpQuotaAlertThresholdCustomMode}
                      />
                    )}
                  </div>
                </div>
              )}
            </div>

              </PlatformSettingsSection>

              <PlatformSettingsSection platformId={'windsurf'} order={platformSettingsOrder.windsurf}>
                <div className="group-title">{t('settings.general.windsurfSettingsTitle', 'Cài đặt Devin')}</div>
                <div className="settings-group">
                  <GeneralPlatformProxySettings platform="windsurf" />
              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.windsurfAutoRefresh', 'Tự động làm mới hạn mức Devin')}</div>
                  <div className="row-desc">{t('settings.general.windsurfAutoRefreshDesc', 'Tần suất cập nhật tự động dưới nền')}</div>
                </div>
                <div className="row-control">
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    {windsurfAutoRefreshCustomMode ? (
                      <div className="settings-inline-input" style={{ minWidth: '120px', width: 'auto' }}>
                        <input
                          type="number"
                          min={1}
                          max={999}
                          className="settings-select settings-select--input-mode settings-select--with-unit"
                          value={windsurfAutoRefresh}
                          placeholder={t('quickSettings.inputMinutes', 'Nhập số phút')}
                          onChange={(e) => setWindsurfAutoRefresh(sanitizeNumberInput(e.target.value))}
                        onBlur={() => {
                          const normalized = normalizeNumberInput(windsurfAutoRefresh, 1, 999);
                          setWindsurfAutoRefresh(normalized);
                          setWindsurfAutoRefreshCustomMode(false);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const normalized = normalizeNumberInput(windsurfAutoRefresh, 1, 999);
                            setWindsurfAutoRefresh(normalized);
                            setWindsurfAutoRefreshCustomMode(false);
                          }
                        }}
                      />
                        <span className="settings-input-unit">{t('settings.general.minutes')}</span>
                      </div>
                    ) : (
                      <SettingsRefreshPresetDropdown
                        value={windsurfAutoRefresh}
                        isPreset={windsurfAutoRefreshIsPreset}
                        setValue={setWindsurfAutoRefresh}
                        setCustomMode={setWindsurfAutoRefreshCustomMode}
                      />
                    )}
                  </div>
                </div>
              </div>

              {renderCurrentAccountRefreshRow('windsurf')}
              {renderAccountLevelRefreshConfig('windsurf')}

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.windsurfAppPath', 'Đường dẫn ứng dụng Devin')}</div>
                  <div className="row-desc">{t('settings.general.windsurfAppPathDesc', 'Để trống để dùng đường dẫn mặc định')}</div>
                </div>
                <div className="row-control row-control--grow">
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flex: 1 }}>
                    <input
                      type="text"
                      className="settings-input settings-input--path"
                      value={windsurfAppPath}
                      placeholder={t('settings.general.windsurfAppPathPlaceholder', 'Đường dẫn mặc định')}
                      onChange={(e) => setWindsurfAppPath(e.target.value)}
                    />
                    <button
                      className="btn btn-secondary"
                      onClick={() => handlePickAppPath('windsurf')}
                      disabled={isAppPathResetDetecting('windsurf')}
                    >
                      {t('settings.general.windsurfPathSelect', 'Chọn')}
                    </button>
                    <button
                      className="btn btn-secondary"
                      onClick={() => handleResetAppPath('windsurf')}
                      disabled={isAppPathResetDetecting('windsurf')}
                    >
                      <RefreshCw size={16} className={isAppPathResetDetecting('windsurf') ? 'spin' : undefined} />
                      {isAppPathResetDetecting('windsurf')
                        ? t('common.loading', 'Đang tải...')
                        : getResetLabelByTarget('windsurf')}
                    </button>
                  </div>
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('quickSettings.quotaAlert.enable', 'Bật cảnh báo hạn mức')}</div>
                  <div className="row-desc">{t('quickSettings.quotaAlert.hint', 'Khi hạn mức của bất kỳ mô hình nào trong tài khoản hiện tại thấp hơn ngưỡng, gửi thông báo hệ thống và hiển thị thao tác chuyển tài khoản nhanh trong ứng dụng.')}</div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={windsurfQuotaAlertEnabled}
                      onChange={(e) => setWindsurfQuotaAlertEnabled(e.target.checked)}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>
              {windsurfQuotaAlertEnabled && (
                <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                  <div className="row-label">
                    <div className="row-title">{t('quickSettings.quotaAlert.threshold', 'Ngưỡng cảnh báo')}</div>
                    <div className="row-desc">{t('quickSettings.quotaAlert.thresholdDesc', 'Kích hoạt cảnh báo khi hạn mức của bất kỳ mô hình nào thấp hơn tỷ lệ này')}</div>
                  </div>
                  <div className="row-control">
                    {windsurfQuotaAlertThresholdCustomMode ? (
                      <div className="settings-inline-input">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          className="settings-select settings-select--input-mode settings-select--with-unit"
                          value={windsurfQuotaAlertThreshold}
                          placeholder={t('quickSettings.inputPercent', 'Nhập phần trăm')}
                          onChange={(e) => setWindsurfQuotaAlertThreshold(sanitizeNumberInput(e.target.value))}
                          onBlur={() => {
                            const normalized = normalizeNumberInput(windsurfQuotaAlertThreshold, 0, 100);
                            setWindsurfQuotaAlertThreshold(normalized);
                            setWindsurfQuotaAlertThresholdCustomMode(false);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const normalized = normalizeNumberInput(windsurfQuotaAlertThreshold, 0, 100);
                              setWindsurfQuotaAlertThreshold(normalized);
                              setWindsurfQuotaAlertThresholdCustomMode(false);
                            }
                          }}
                        />
                        <span className="settings-input-unit">%</span>
                      </div>
                    ) : (
                      <SettingsThresholdPresetDropdown
                        value={windsurfQuotaAlertThreshold}
                        isPreset={windsurfQuotaAlertThresholdIsPreset}
                        setValue={setWindsurfQuotaAlertThreshold}
                        setCustomMode={setWindsurfQuotaAlertThresholdCustomMode}
                      />
                    )}
                  </div>
                </div>
              )}
            </div>

              </PlatformSettingsSection>

              <PlatformSettingsSection platformId={'kiro'} order={platformSettingsOrder.kiro}>
                <div className="group-title">{t('settings.general.kiroSettingsTitle', 'Cài đặt Kiro')}</div>
                <div className="settings-group">
                  <GeneralPlatformProxySettings platform="kiro" />
              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.kiroAutoRefresh', 'Hạn ngạch làm mới tự động của Kiro')}</div>
                  <div className="row-desc">{t('settings.general.kiroAutoRefreshDesc', 'Tần suất cập nhật nền')}</div>
                </div>
                <div className="row-control">
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    {kiroAutoRefreshCustomMode ? (
                      <div className="settings-inline-input" style={{ minWidth: '120px', width: 'auto' }}>
                        <input
                          type="number"
                          min={1}
                          max={999}
                          className="settings-select settings-select--input-mode settings-select--with-unit"
                          value={kiroAutoRefresh}
                          placeholder={t('quickSettings.inputMinutes', 'Nhập số phút')}
                          onChange={(e) => setKiroAutoRefresh(sanitizeNumberInput(e.target.value))}
                          onBlur={() => {
                            const normalized = normalizeNumberInput(kiroAutoRefresh, 1, 999);
                            setKiroAutoRefresh(normalized);
                            setKiroAutoRefreshCustomMode(false);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const normalized = normalizeNumberInput(kiroAutoRefresh, 1, 999);
                              setKiroAutoRefresh(normalized);
                              setKiroAutoRefreshCustomMode(false);
                            }
                          }}
                        />
                        <span className="settings-input-unit">{t('settings.general.minutes')}</span>
                      </div>
                    ) : (
                      <SettingsRefreshPresetDropdown
                        value={kiroAutoRefresh}
                        isPreset={kiroAutoRefreshIsPreset}
                        setValue={setKiroAutoRefresh}
                        setCustomMode={setKiroAutoRefreshCustomMode}
                      />
                    )}
                  </div>
                </div>
              </div>

              {renderCurrentAccountRefreshRow('kiro')}
              {renderAccountLevelRefreshConfig('kiro')}

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.kiroAppPath', 'Đường dẫn ứng dụng Kiro')}</div>
                  <div className="row-desc">{t('settings.general.kiroAppPathDesc', 'Để trống để sử dụng đường dẫn mặc định')}</div>
                </div>
                <div className="row-control row-control--grow">
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flex: 1 }}>
                    <input
                      type="text"
                      className="settings-input settings-input--path"
                      value={kiroAppPath}
                      placeholder={t('settings.general.kiroAppPathPlaceholder', 'Đường dẫn mặc định')}
                      onChange={(e) => setKiroAppPath(e.target.value)}
                    />
                    <button
                      className="btn btn-secondary"
                      onClick={() => handlePickAppPath('kiro')}
                      disabled={isAppPathResetDetecting('kiro')}
                    >
                      {t('settings.general.kiroPathSelect', 'Lựa chọn')}
                    </button>
                    <button
                      className="btn btn-secondary"
                      onClick={() => handleResetAppPath('kiro')}
                      disabled={isAppPathResetDetecting('kiro')}
                    >
                      <RefreshCw size={16} className={isAppPathResetDetecting('kiro') ? 'spin' : undefined} />
                      {isAppPathResetDetecting('kiro')
                        ? t('common.loading', 'Đang tải...')
                        : getResetLabelByTarget('kiro')}
                    </button>
                  </div>
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('quickSettings.quotaAlert.enable', 'Bật cảnh báo hạn mức')}</div>
                  <div className="row-desc">{t('quickSettings.quotaAlert.hint', 'Khi hạn mức của bất kỳ mô hình nào trong tài khoản hiện tại thấp hơn ngưỡng, gửi thông báo hệ thống và hiển thị thao tác chuyển tài khoản nhanh trong ứng dụng.')}</div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={kiroQuotaAlertEnabled}
                      onChange={(e) => setKiroQuotaAlertEnabled(e.target.checked)}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>
              {kiroQuotaAlertEnabled && (
                <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                  <div className="row-label">
                    <div className="row-title">{t('quickSettings.quotaAlert.threshold', 'Ngưỡng cảnh báo')}</div>
                    <div className="row-desc">{t('quickSettings.quotaAlert.thresholdDesc', 'Kích hoạt cảnh báo khi hạn mức của bất kỳ mô hình nào thấp hơn tỷ lệ này')}</div>
                  </div>
                  <div className="row-control">
                    {kiroQuotaAlertThresholdCustomMode ? (
                      <div className="settings-inline-input">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          className="settings-select settings-select--input-mode settings-select--with-unit"
                          value={kiroQuotaAlertThreshold}
                          placeholder={t('quickSettings.inputPercent', 'Nhập phần trăm')}
                          onChange={(e) => setKiroQuotaAlertThreshold(sanitizeNumberInput(e.target.value))}
                          onBlur={() => {
                            const normalized = normalizeNumberInput(kiroQuotaAlertThreshold, 0, 100);
                            setKiroQuotaAlertThreshold(normalized);
                            setKiroQuotaAlertThresholdCustomMode(false);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const normalized = normalizeNumberInput(kiroQuotaAlertThreshold, 0, 100);
                              setKiroQuotaAlertThreshold(normalized);
                              setKiroQuotaAlertThresholdCustomMode(false);
                            }
                          }}
                        />
                        <span className="settings-input-unit">%</span>
                      </div>
                    ) : (
                      <SettingsThresholdPresetDropdown
                        value={kiroQuotaAlertThreshold}
                        isPreset={kiroQuotaAlertThresholdIsPreset}
                        setValue={setKiroQuotaAlertThreshold}
                        setCustomMode={setKiroQuotaAlertThresholdCustomMode}
                      />
                    )}
                  </div>
                </div>
              )}
            </div>
              </PlatformSettingsSection>

              <PlatformSettingsSection platformId={'codebuddy'} order={platformSettingsOrder.codebuddy}>
                <div className="group-title">{t('settings.general.codebuddySettingsTitle', 'Cài đặt CodeBuddy')}</div>
                <div className="settings-group">
                  <div className="settings-row"><PlatformLaunchPathField target="codebuddy_cli" /></div>
              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.general.codebuddyAutoRefresh', 'Tự động làm mới hạn ngạch CodeBuddy')}</div>
                  <div className="row-desc">{t('settings.general.codebuddyAutoRefreshDesc', 'Tần suất tự động cập nhật nền')}</div>
                </div>
                <div className="row-control">
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    {codebuddyAutoRefreshCustomMode ? (
                      <div className="settings-inline-input" style={{ minWidth: '120px', width: 'auto' }}>
                        <input
                          type="number"
                          min={1}
                          max={999}
                          className="settings-select settings-select--input-mode settings-select--with-unit"
                          value={codebuddyAutoRefresh}
                          placeholder={t('quickSettings.inputMinutes', 'Nhập số phút')}
                          onChange={(e) => setCodebuddyAutoRefresh(sanitizeNumberInput(e.target.value))}
                          onBlur={() => {
                            const normalized = normalizeNumberInput(codebuddyAutoRefresh, 1, 999);
                            if (REFRESH_PRESET_VALUES.includes(normalized)) {
                              setCodebuddyAutoRefreshCustomMode(false);
                            }
                            setCodebuddyAutoRefresh(normalized);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const normalized = normalizeNumberInput(codebuddyAutoRefresh, 1, 999);
                              setCodebuddyAutoRefreshCustomMode(false);
                              setCodebuddyAutoRefresh(normalized);
                            }
                          }}
                        />
                        <span className="settings-input-unit">{t('settings.general.minutes')}</span>
                      </div>
                    ) : (
                      <SettingsRefreshPresetDropdown
                        value={codebuddyAutoRefresh}
                        isPreset={codebuddyAutoRefreshIsPreset}
                        setValue={setCodebuddyAutoRefresh}
                        setCustomMode={setCodebuddyAutoRefreshCustomMode}
                      />
                    )}
                  </div>
                </div>
              </div>

              {renderCurrentAccountRefreshRow('codebuddy')}
              {renderAccountLevelRefreshConfig('codebuddy')}

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">
                    {t('settings.general.codebuddyShareSessionsOnSwitch')}
                  </div>
                  <div className="row-desc">
                    {t('settings.general.codebuddyShareSessionsOnSwitchDesc')}
                  </div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={codebuddyShareSessionsOnSwitch}
                      onChange={(event) => setCodebuddyShareSessionsOnSwitch(event.target.checked)}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>

              <div className="settings-row"><PlatformLaunchPathField target="codebuddy" /></div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('quickSettings.quotaAlert.enable', 'Bật cảnh báo hạn mức')}</div>
                  <div className="row-desc">{t('quickSettings.quotaAlert.hint', 'Khi hạn mức của bất kỳ mô hình nào trong tài khoản hiện tại thấp hơn ngưỡng, gửi thông báo hệ thống và hiển thị thao tác chuyển tài khoản nhanh trong ứng dụng.')}</div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={codebuddyQuotaAlertEnabled}
                      onChange={(e) => setCodebuddyQuotaAlertEnabled(e.target.checked)}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>
              {codebuddyQuotaAlertEnabled && (
                <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                  <div className="row-label">
                    <div className="row-title">{t('quickSettings.quotaAlert.threshold', 'Ngưỡng cảnh báo')}</div>
                    <div className="row-desc">{t('quickSettings.quotaAlert.thresholdDesc', 'Kích hoạt cảnh báo khi hạn mức của bất kỳ mô hình nào thấp hơn tỷ lệ này')}</div>
                  </div>
                  <div className="row-control">
                    {codebuddyQuotaAlertThresholdCustomMode ? (
                      <div className="settings-inline-input">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          className="settings-select settings-select--input-mode settings-select--with-unit"
                          value={codebuddyQuotaAlertThreshold}
                          placeholder={t('quickSettings.inputPercent', 'Nhập phần trăm')}
                          onChange={(e) => setCodebuddyQuotaAlertThreshold(sanitizeNumberInput(e.target.value))}
                          onBlur={() => {
                            const normalized = normalizeNumberInput(codebuddyQuotaAlertThreshold, 0, 100);
                            if (THRESHOLD_PRESET_VALUES.includes(normalized)) {
                              setCodebuddyQuotaAlertThresholdCustomMode(false);
                            }
                            setCodebuddyQuotaAlertThreshold(normalized);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const normalized = normalizeNumberInput(codebuddyQuotaAlertThreshold, 0, 100);
                              setCodebuddyQuotaAlertThresholdCustomMode(false);
                              setCodebuddyQuotaAlertThreshold(normalized);
                            }
                          }}
                        />
                        <span className="settings-input-unit">%</span>
                      </div>
                    ) : (
                      <SettingsThresholdPresetDropdown
                        value={codebuddyQuotaAlertThreshold}
                        isPreset={codebuddyQuotaAlertThresholdIsPreset}
                        setValue={setCodebuddyQuotaAlertThreshold}
                        setCustomMode={setCodebuddyQuotaAlertThresholdCustomMode}
                      />
                    )}
                  </div>
                </div>
              )}
            </div>
              </PlatformSettingsSection>

              <PlatformSettingsSection platformId={'codebuddy_cn'} order={platformSettingsOrder.codebuddy_cn}>
                <div className="group-title">{t('settings.general.codebuddyCnSettingsTitle', 'Cài đặt CodeBuddy CN')}</div>
                <div className="settings-group">
                  <div className="settings-row"><PlatformLaunchPathField target="codebuddy_cli" /></div>
                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('settings.general.codebuddyCnAutoRefresh', 'Tự động làm mới hạn ngạch CodeBuddy CN')}</div>
                      <div className="row-desc">{t('settings.general.codebuddyCnAutoRefreshDesc', 'Tần suất tự động làm mới nền')}</div>
                    </div>
                    <div className="row-control">
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        {codebuddyCnAutoRefreshCustomMode ? (
                          <div className="settings-inline-input" style={{ minWidth: '120px', width: 'auto' }}>
                            <input
                              type="number"
                              min={1}
                              max={999}
                              className="settings-select settings-select--input-mode settings-select--with-unit"
                              value={codebuddyCnAutoRefresh}
                              placeholder={t('quickSettings.inputMinutes', 'Nhập số phút')}
                              onChange={(e) => setCodebuddyCnAutoRefresh(sanitizeNumberInput(e.target.value))}
                              onBlur={() => {
                                const normalized = normalizeNumberInput(codebuddyCnAutoRefresh, 1, 999);
                                if (REFRESH_PRESET_VALUES.includes(normalized)) {
                                  setCodebuddyCnAutoRefreshCustomMode(false);
                                }
                                setCodebuddyCnAutoRefresh(normalized);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const normalized = normalizeNumberInput(codebuddyCnAutoRefresh, 1, 999);
                                  setCodebuddyCnAutoRefreshCustomMode(false);
                                  setCodebuddyCnAutoRefresh(normalized);
                                }
                              }}
                            />
                            <span className="settings-input-unit">{t('settings.general.minutes')}</span>
                          </div>
                        ) : (
                          <SettingsRefreshPresetDropdown
                            value={codebuddyCnAutoRefresh}
                            isPreset={codebuddyCnAutoRefreshIsPreset}
                            setValue={setCodebuddyCnAutoRefresh}
                            setCustomMode={setCodebuddyCnAutoRefreshCustomMode}
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  {renderCurrentAccountRefreshRow('codebuddy_cn')}
                  {renderAccountLevelRefreshConfig('codebuddy_cn')}
                  {renderSessionSharingRow(
                    'CodeBuddy CN',
                    codebuddyCnShareSessionsOnSwitch,
                    setCodebuddyCnShareSessionsOnSwitch,
                    true,
                  )}

                  <div className="settings-row"><PlatformLaunchPathField target="codebuddy_cn" /></div>

                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('quickSettings.quotaAlert.enable', 'Bật cảnh báo hạn mức')}</div>
                      <div className="row-desc">{t('quickSettings.quotaAlert.hint', 'Khi hạn mức của bất kỳ mô hình nào trong tài khoản hiện tại thấp hơn ngưỡng, gửi thông báo hệ thống và hiển thị thao tác chuyển tài khoản nhanh trong ứng dụng.')}</div>
                    </div>
                    <div className="row-control">
                      <label className="switch">
                        <input
                          type="checkbox"
                          checked={codebuddyCnQuotaAlertEnabled}
                          onChange={(e) => setCodebuddyCnQuotaAlertEnabled(e.target.checked)}
                        />
                        <span className="slider"></span>
                      </label>
                    </div>
                  </div>
                  {codebuddyCnQuotaAlertEnabled && (
                    <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                      <div className="row-label">
                        <div className="row-title">{t('quickSettings.quotaAlert.threshold', 'Ngưỡng cảnh báo')}</div>
                        <div className="row-desc">{t('quickSettings.quotaAlert.thresholdDesc', 'Kích hoạt cảnh báo khi hạn mức của bất kỳ mô hình nào thấp hơn tỷ lệ này')}</div>
                      </div>
                      <div className="row-control">
                        {codebuddyCnQuotaAlertThresholdCustomMode ? (
                          <div className="settings-inline-input">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              className="settings-select settings-select--input-mode settings-select--with-unit"
                              value={codebuddyCnQuotaAlertThreshold}
                              placeholder={t('quickSettings.inputPercent', 'Nhập phần trăm')}
                              onChange={(e) => setCodebuddyCnQuotaAlertThreshold(sanitizeNumberInput(e.target.value))}
                              onBlur={() => {
                                const normalized = normalizeNumberInput(codebuddyCnQuotaAlertThreshold, 0, 100);
                                if (THRESHOLD_PRESET_VALUES.includes(normalized)) {
                                  setCodebuddyCnQuotaAlertThresholdCustomMode(false);
                                }
                                setCodebuddyCnQuotaAlertThreshold(normalized);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const normalized = normalizeNumberInput(codebuddyCnQuotaAlertThreshold, 0, 100);
                                  setCodebuddyCnQuotaAlertThresholdCustomMode(false);
                                  setCodebuddyCnQuotaAlertThreshold(normalized);
                                }
                              }}
                            />
                            <span className="settings-input-unit">%</span>
                          </div>
                        ) : (
                          <SettingsThresholdPresetDropdown
                            value={codebuddyCnQuotaAlertThreshold}
                            isPreset={codebuddyCnQuotaAlertThresholdIsPreset}
                            setValue={setCodebuddyCnQuotaAlertThreshold}
                            setCustomMode={setCodebuddyCnQuotaAlertThresholdCustomMode}
                          />
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </PlatformSettingsSection>

              <PlatformSettingsSection platformId={'qoder'} order={platformSettingsOrder.qoder}>
                <div className="group-title">{t('quickSettings.qoder.title', 'Cài đặt Qoder')}</div>
                <div className="settings-group">
                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('settings.general.qoderAutoRefresh', 'Tự động làm mới hạn ngạch Qoder')}</div>
                      <div className="row-desc">{t('settings.general.qoderAutoRefreshDesc', 'Tần suất tự động làm mới nền')}</div>
                    </div>
                    <div className="row-control">
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        {qoderAutoRefreshCustomMode ? (
                          <div className="settings-inline-input" style={{ minWidth: '120px', width: 'auto' }}>
                            <input
                              type="number"
                              min={1}
                              max={999}
                              className="settings-select settings-select--input-mode settings-select--with-unit"
                              value={qoderAutoRefresh}
                              placeholder={t('quickSettings.inputMinutes', 'Nhập số phút')}
                              onChange={(e) => setQoderAutoRefresh(sanitizeNumberInput(e.target.value))}
                              onBlur={() => {
                                const normalized = normalizeNumberInput(qoderAutoRefresh, 1, 999);
                                if (REFRESH_PRESET_VALUES.includes(normalized)) {
                                  setQoderAutoRefreshCustomMode(false);
                                }
                                setQoderAutoRefresh(normalized);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const normalized = normalizeNumberInput(qoderAutoRefresh, 1, 999);
                                  setQoderAutoRefreshCustomMode(false);
                                  setQoderAutoRefresh(normalized);
                                }
                              }}
                            />
                            <span className="settings-input-unit">{t('settings.general.minutes')}</span>
                          </div>
                        ) : (
                          <SettingsRefreshPresetDropdown
                            value={qoderAutoRefresh}
                            isPreset={qoderAutoRefreshIsPreset}
                            setValue={setQoderAutoRefresh}
                            setCustomMode={setQoderAutoRefreshCustomMode}
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  {renderCurrentAccountRefreshRow('qoder')}
                  {renderAccountLevelRefreshConfig('qoder')}

                  <QoderLaunchPathFields region="global" settingsRows />

                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('quickSettings.quotaAlert.enable', 'Bật cảnh báo hạn mức')}</div>
                      <div className="row-desc">{t('quickSettings.quotaAlert.hint', 'Khi hạn mức của bất kỳ mô hình nào trong tài khoản hiện tại thấp hơn ngưỡng, gửi thông báo hệ thống và hiển thị thao tác chuyển tài khoản nhanh trong ứng dụng.')}</div>
                    </div>
                    <div className="row-control">
                      <label className="switch">
                        <input
                          type="checkbox"
                          checked={qoderQuotaAlertEnabled}
                          onChange={(e) => setQoderQuotaAlertEnabled(e.target.checked)}
                        />
                        <span className="slider"></span>
                      </label>
                    </div>
                  </div>
                  {qoderQuotaAlertEnabled && (
                    <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                      <div className="row-label">
                        <div className="row-title">{t('quickSettings.quotaAlert.threshold', 'Ngưỡng cảnh báo')}</div>
                        <div className="row-desc">{t('quickSettings.quotaAlert.thresholdDesc', 'Kích hoạt cảnh báo khi hạn mức của bất kỳ mô hình nào thấp hơn tỷ lệ này')}</div>
                      </div>
                      <div className="row-control">
                        {qoderQuotaAlertThresholdCustomMode ? (
                          <div className="settings-inline-input">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              className="settings-select settings-select--input-mode settings-select--with-unit"
                              value={qoderQuotaAlertThreshold}
                              placeholder={t('quickSettings.inputPercent', 'Nhập phần trăm')}
                              onChange={(e) => setQoderQuotaAlertThreshold(sanitizeNumberInput(e.target.value))}
                              onBlur={() => {
                                const normalized = normalizeNumberInput(qoderQuotaAlertThreshold, 0, 100);
                                if (THRESHOLD_PRESET_VALUES.includes(normalized)) {
                                  setQoderQuotaAlertThresholdCustomMode(false);
                                }
                                setQoderQuotaAlertThreshold(normalized);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const normalized = normalizeNumberInput(qoderQuotaAlertThreshold, 0, 100);
                                  setQoderQuotaAlertThresholdCustomMode(false);
                                  setQoderQuotaAlertThreshold(normalized);
                                }
                              }}
                            />
                            <span className="settings-input-unit">%</span>
                          </div>
                        ) : (
                          <SettingsThresholdPresetDropdown
                            value={qoderQuotaAlertThreshold}
                            isPreset={qoderQuotaAlertThresholdIsPreset}
                            setValue={setQoderQuotaAlertThreshold}
                            setCustomMode={setQoderQuotaAlertThresholdCustomMode}
                          />
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </PlatformSettingsSection>

              <PlatformSettingsSection platformId={'qoder_cn'} order={platformSettingsOrder.qoder_cn}>
                <div className="group-title">{t('quickSettings.qoderCn.title', 'Cài đặt Qoder CN')}</div>
                <div className="settings-group">
                  {renderPlatformAutoRefreshRow({
                    title: t('settings.general.qoderCnAutoRefresh', 'Tự động làm mới hạn ngạch Qoder CN'),
                    description: t('settings.general.qoderAutoRefreshDesc', 'Tần suất tự động làm mới nền'),
                    value: qoderCnAutoRefresh,
                    setValue: setQoderCnAutoRefresh,
                    customMode: qoderCnAutoRefreshCustomMode,
                    setCustomMode: setQoderCnAutoRefreshCustomMode,
                    isPreset: qoderCnAutoRefreshIsPreset,
                  })}
                  {renderCurrentAccountRefreshRow('qoder_cn')}
                  {renderAccountLevelRefreshConfig('qoder_cn')}
                  {renderPlatformQuotaAlertRows({
                    enabled: qoderCnQuotaAlertEnabled,
                    setEnabled: setQoderCnQuotaAlertEnabled,
                    threshold: qoderCnQuotaAlertThreshold,
                    setThreshold: setQoderCnQuotaAlertThreshold,
                    customMode: qoderCnQuotaAlertThresholdCustomMode,
                    setCustomMode: setQoderCnQuotaAlertThresholdCustomMode,
                    isPreset: qoderCnQuotaAlertThresholdIsPreset,
                  })}
                  <QoderLaunchPathFields region="cn" settingsRows />
                </div>
              </PlatformSettingsSection>

              <PlatformSettingsSection platformId={'zcode'} order={platformSettingsOrder.zcode}>
                <div className="group-title">{t('quickSettings.zcode.title', 'Cài đặt ZCode')}</div>
                <div className="settings-group">
                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('settings.general.zcodeAutoRefresh', 'Tự động làm mới ZCode')}</div>
                      <div className="row-desc">{t('settings.general.zcodeAutoRefreshDesc', 'Khoảng làm mới hạn mức trong nền')}</div>
                    </div>
                    <div className="row-control">
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        {zcodeAutoRefreshCustomMode ? (
                          <div className="settings-inline-input" style={{ minWidth: '120px', width: 'auto' }}>
                            <input
                              type="number"
                              min={1}
                              max={999}
                              className="settings-select settings-select--input-mode settings-select--with-unit"
                              value={zcodeAutoRefresh}
                              placeholder={t('quickSettings.inputMinutes', 'Nhập số phút')}
                              onChange={(event) => setZcodeAutoRefresh(sanitizeNumberInput(event.target.value))}
                              onBlur={() => {
                                const normalized = normalizeNumberInput(zcodeAutoRefresh, 1, 999);
                                if (REFRESH_PRESET_VALUES.includes(normalized)) {
                                  setZcodeAutoRefreshCustomMode(false);
                                }
                                setZcodeAutoRefresh(normalized);
                              }}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                  event.preventDefault();
                                  const normalized = normalizeNumberInput(zcodeAutoRefresh, 1, 999);
                                  setZcodeAutoRefreshCustomMode(false);
                                  setZcodeAutoRefresh(normalized);
                                }
                              }}
                            />
                            <span className="settings-input-unit">{t('settings.general.minutes')}</span>
                          </div>
                        ) : (
                          <SettingsRefreshPresetDropdown
                            value={zcodeAutoRefresh}
                            isPreset={zcodeAutoRefreshIsPreset}
                            setValue={setZcodeAutoRefresh}
                            setCustomMode={setZcodeAutoRefreshCustomMode}
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  {renderCurrentAccountRefreshRow('zcode')}
                  {renderAccountLevelRefreshConfig('zcode')}

                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('settings.general.zcodeAppPath', 'Đường dẫn khởi chạy ZCode')}</div>
                      <div className="row-desc">{t('settings.general.zcodeAppPathDesc', 'Để trống để dùng đường dẫn mặc định')}</div>
                    </div>
                    <div className="row-control row-control--grow">
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flex: 1 }}>
                        <input
                          type="text"
                          className="settings-input settings-input--path"
                          value={zcodeAppPath}
                          placeholder={t('settings.general.codexAppPathPlaceholder', 'Đường dẫn mặc định')}
                          onChange={(event) => setZcodeAppPath(event.target.value)}
                        />
                        <button
                          className="btn btn-secondary"
                          onClick={() => setZcodeAppPath('')}
                          disabled={isAppPathResetDetecting('zcode') || !zcodeAppPath.trim()}
                        >
                          {t('common.clear', 'Xóa')}
                        </button>
                        <button
                          className="btn btn-secondary"
                          onClick={() => handlePickAppPath('zcode')}
                          disabled={isAppPathResetDetecting('zcode')}
                        >
                          {t('settings.general.codexPathSelect', 'Chọn')}
                        </button>
                        <button
                          className="btn btn-secondary"
                          onClick={() => handleResetAppPath('zcode')}
                          disabled={isAppPathResetDetecting('zcode')}
                        >
                          <RefreshCw size={16} className={isAppPathResetDetecting('zcode') ? 'spin' : undefined} />
                          {isAppPathResetDetecting('zcode')
                            ? t('common.loading', 'Đang tải...')
                            : getResetLabelByTarget('zcode')}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </PlatformSettingsSection>

              <SettingsT3codePlatformPanel {...props} />

              <PlatformSettingsSection platformId={'trae'} order={platformSettingsOrder.trae}>
                <div className="group-title">{t('quickSettings.trae.title', 'Cài đặt Trae')}</div>
                <div className="settings-group">
                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('settings.general.traeAutoRefresh', 'Tự động làm mới hạn ngạch Trae')}</div>
                      <div className="row-desc">{t('settings.general.traeAutoRefreshDesc', 'Tần suất tự động cập nhật nền')}</div>
                    </div>
                    <div className="row-control">
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        {traeAutoRefreshCustomMode ? (
                          <div className="settings-inline-input" style={{ minWidth: '120px', width: 'auto' }}>
                            <input
                              type="number"
                              min={1}
                              max={999}
                              className="settings-select settings-select--input-mode settings-select--with-unit"
                              value={traeAutoRefresh}
                              placeholder={t('quickSettings.inputMinutes', 'Nhập số phút')}
                              onChange={(e) => setTraeAutoRefresh(sanitizeNumberInput(e.target.value))}
                              onBlur={() => {
                                const normalized = normalizeNumberInput(traeAutoRefresh, 1, 999);
                                if (REFRESH_PRESET_VALUES.includes(normalized)) {
                                  setTraeAutoRefreshCustomMode(false);
                                }
                                setTraeAutoRefresh(normalized);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const normalized = normalizeNumberInput(traeAutoRefresh, 1, 999);
                                  setTraeAutoRefreshCustomMode(false);
                                  setTraeAutoRefresh(normalized);
                                }
                              }}
                            />
                            <span className="settings-input-unit">{t('settings.general.minutes')}</span>
                          </div>
                        ) : (
                          <SettingsRefreshPresetDropdown
                            value={traeAutoRefresh}
                            isPreset={traeAutoRefreshIsPreset}
                            setValue={setTraeAutoRefresh}
                            setCustomMode={setTraeAutoRefreshCustomMode}
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  {renderCurrentAccountRefreshRow('trae')}
                  {renderAccountLevelRefreshConfig('trae')}

                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('settings.general.traeAppPath', 'Đường dẫn khởi động Trae')}</div>
                      <div className="row-desc">{t('settings.general.traeAppPathDesc', 'Để trống để dùng đường dẫn mặc định')}</div>
                    </div>
                    <div className="row-control row-control--grow settings-claude-launch-control">
                      <div className="settings-claude-launch-row">
                        <input
                          type="text"
                          className="settings-input settings-input--path"
                          value={traeAppPath}
                          placeholder={t('settings.general.traeAppPathPlaceholder', 'Đường dẫn mặc định')}
                          onChange={(e) => setTraeAppPath(e.target.value)}
                        />
                        <button
                          className="btn btn-secondary"
                          onClick={() => handlePickAppPath('trae')}
                          disabled={isAppPathResetDetecting('trae')}
                        >
                          {t('settings.general.traePathSelect', 'Chọn')}
                        </button>
                        <button
                          className="btn btn-secondary"
                          onClick={() => handleResetAppPath('trae')}
                          disabled={isAppPathResetDetecting('trae')}
                        >
                          <RefreshCw size={16} className={isAppPathResetDetecting('trae') ? 'spin' : undefined} />
                          {isAppPathResetDetecting('trae')
                            ? t('common.loading', 'Đang tải...')
                            : getResetLabelByTarget('trae')}
                        </button>
                      </div>
                      {isWindows && traeLaunchCandidatesTarget === 'trae' && traeLaunchCandidates.length > 0 ? (
                        <div className="settings-claude-candidate-list">
                          {traeLaunchCandidates.map((candidate) => (
                            <button
                              key={`${candidate.target_type}:${candidate.target}`}
                              type="button"
                              className={`settings-claude-candidate-item${
                                traeAppPath.trim() === candidate.target ? ' selected' : ''
                              }`}
                              onClick={() => handleSelectTraeLaunchCandidate('trae', candidate)}
                            >
                              <div className="settings-claude-candidate-main">
                                <span>{candidate.label || 'Trae'}</span>
                                <span className="settings-claude-candidate-badge">EXE</span>
                              </div>
                              <div className="settings-claude-candidate-target">
                                {candidate.target}
                              </div>
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>

                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('quickSettings.quotaAlert.enable', 'Bật cảnh báo hạn mức')}</div>
                      <div className="row-desc">{t('quickSettings.quotaAlert.hint', 'Khi hạn mức của bất kỳ mô hình nào trong tài khoản hiện tại thấp hơn ngưỡng, gửi thông báo hệ thống và hiển thị thao tác chuyển tài khoản nhanh trong ứng dụng.')}</div>
                    </div>
                    <div className="row-control">
                      <label className="switch">
                        <input
                          type="checkbox"
                          checked={traeQuotaAlertEnabled}
                          onChange={(e) => setTraeQuotaAlertEnabled(e.target.checked)}
                        />
                        <span className="slider"></span>
                      </label>
                    </div>
                  </div>
                  {traeQuotaAlertEnabled && (
                    <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                      <div className="row-label">
                        <div className="row-title">{t('quickSettings.quotaAlert.threshold', 'Ngưỡng cảnh báo')}</div>
                        <div className="row-desc">{t('quickSettings.quotaAlert.thresholdDesc', 'Kích hoạt cảnh báo khi hạn mức của bất kỳ mô hình nào thấp hơn tỷ lệ này')}</div>
                      </div>
                      <div className="row-control">
                        {traeQuotaAlertThresholdCustomMode ? (
                          <div className="settings-inline-input">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              className="settings-select settings-select--input-mode settings-select--with-unit"
                              value={traeQuotaAlertThreshold}
                              placeholder={t('quickSettings.inputPercent', 'Nhập phần trăm')}
                              onChange={(e) => setTraeQuotaAlertThreshold(sanitizeNumberInput(e.target.value))}
                              onBlur={() => {
                                const normalized = normalizeNumberInput(traeQuotaAlertThreshold, 0, 100);
                                if (THRESHOLD_PRESET_VALUES.includes(normalized)) {
                                  setTraeQuotaAlertThresholdCustomMode(false);
                                }
                                setTraeQuotaAlertThreshold(normalized);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const normalized = normalizeNumberInput(traeQuotaAlertThreshold, 0, 100);
                                  setTraeQuotaAlertThresholdCustomMode(false);
                                  setTraeQuotaAlertThreshold(normalized);
                                }
                              }}
                            />
                            <span className="settings-input-unit">%</span>
                          </div>
                        ) : (
                          <SettingsThresholdPresetDropdown
                            value={traeQuotaAlertThreshold}
                            isPreset={traeQuotaAlertThresholdIsPreset}
                            setValue={setTraeQuotaAlertThreshold}
                            setCustomMode={setTraeQuotaAlertThresholdCustomMode}
                          />
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </PlatformSettingsSection>

              {renderTraeVariantSettingsGroup({
                target: 'trae_solo',
                order: platformSettingsOrder.trae_solo,
                titleKey: 'quickSettings.traeSolo.title',
                titleDefault: 'Cài đặt TraeWork',
                appPathTitleKey: 'settings.general.traeSoloAppPath',
                appPathTitleDefault: 'Đường dẫn khởi chạy TraeWork',
                autoRefresh: traeSoloAutoRefresh,
                setAutoRefresh: setTraeSoloAutoRefresh,
                autoRefreshCustomMode: traeSoloAutoRefreshCustomMode,
                setAutoRefreshCustomMode: setTraeSoloAutoRefreshCustomMode,
                autoRefreshIsPreset: traeSoloAutoRefreshIsPreset,
                quotaAlertEnabled: traeSoloQuotaAlertEnabled,
                setQuotaAlertEnabled: setTraeSoloQuotaAlertEnabled,
                quotaAlertThreshold: traeSoloQuotaAlertThreshold,
                setQuotaAlertThreshold: setTraeSoloQuotaAlertThreshold,
                quotaAlertThresholdCustomMode: traeSoloQuotaAlertThresholdCustomMode,
                setQuotaAlertThresholdCustomMode: setTraeSoloQuotaAlertThresholdCustomMode,
                quotaAlertThresholdIsPreset: traeSoloQuotaAlertThresholdIsPreset,
              })}

              {renderTraeVariantSettingsGroup({
                target: 'trae_cn',
                order: platformSettingsOrder.trae_cn,
                titleKey: 'quickSettings.traeCn.title',
                titleDefault: 'Cài đặt Trae CN',
                appPathTitleKey: 'settings.general.traeCnAppPath',
                appPathTitleDefault: 'Đường dẫn khởi chạy Trae CN',
                autoRefresh: traeCnAutoRefresh,
                setAutoRefresh: setTraeCnAutoRefresh,
                autoRefreshCustomMode: traeCnAutoRefreshCustomMode,
                setAutoRefreshCustomMode: setTraeCnAutoRefreshCustomMode,
                autoRefreshIsPreset: traeCnAutoRefreshIsPreset,
                quotaAlertEnabled: traeCnQuotaAlertEnabled,
                setQuotaAlertEnabled: setTraeCnQuotaAlertEnabled,
                quotaAlertThreshold: traeCnQuotaAlertThreshold,
                setQuotaAlertThreshold: setTraeCnQuotaAlertThreshold,
                quotaAlertThresholdCustomMode: traeCnQuotaAlertThresholdCustomMode,
                setQuotaAlertThresholdCustomMode: setTraeCnQuotaAlertThresholdCustomMode,
                quotaAlertThresholdIsPreset: traeCnQuotaAlertThresholdIsPreset,
              })}

              {renderTraeVariantSettingsGroup({
                target: 'trae_solo_cn',
                order: platformSettingsOrder.trae_solo_cn,
                titleKey: 'quickSettings.traeSoloCn.title',
                titleDefault: 'Cài đặt TraeWork CN',
                appPathTitleKey: 'settings.general.traeSoloCnAppPath',
                appPathTitleDefault: 'Đường dẫn khởi chạy TraeWork CN',
                autoRefresh: traeSoloCnAutoRefresh,
                setAutoRefresh: setTraeSoloCnAutoRefresh,
                autoRefreshCustomMode: traeSoloCnAutoRefreshCustomMode,
                setAutoRefreshCustomMode: setTraeSoloCnAutoRefreshCustomMode,
                autoRefreshIsPreset: traeSoloCnAutoRefreshIsPreset,
                quotaAlertEnabled: traeSoloCnQuotaAlertEnabled,
                setQuotaAlertEnabled: setTraeSoloCnQuotaAlertEnabled,
                quotaAlertThreshold: traeSoloCnQuotaAlertThreshold,
                setQuotaAlertThreshold: setTraeSoloCnQuotaAlertThreshold,
                quotaAlertThresholdCustomMode: traeSoloCnQuotaAlertThresholdCustomMode,
                setQuotaAlertThresholdCustomMode: setTraeSoloCnQuotaAlertThresholdCustomMode,
                quotaAlertThresholdIsPreset: traeSoloCnQuotaAlertThresholdIsPreset,
              })}

              <PlatformSettingsSection platformId={'workbuddy'} order={platformSettingsOrder.workbuddy}>
                <div className="group-title">{t('quickSettings.workbuddy.title', 'Cài đặt WorkBuddy')}</div>
                <div className="settings-group">
                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('settings.general.workbuddyAutoRefresh', 'Tự động làm mới hạn ngạch WorkBuddy')}</div>
                      <div className="row-desc">{t('settings.general.workbuddyAutoRefreshDesc', 'Tần suất tự động làm mới nền')}</div>
                    </div>
                    <div className="row-control">
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        {workbuddyAutoRefreshCustomMode ? (
                          <div className="settings-inline-input" style={{ minWidth: '120px', width: 'auto' }}>
                            <input
                              type="number"
                              min={1}
                              max={999}
                              className="settings-select settings-select--input-mode settings-select--with-unit"
                              value={workbuddyAutoRefresh}
                              placeholder={t('quickSettings.inputMinutes', 'Nhập số phút')}
                              onChange={(e) => setWorkbuddyAutoRefresh(sanitizeNumberInput(e.target.value))}
                              onBlur={() => {
                                const normalized = normalizeNumberInput(workbuddyAutoRefresh, 1, 999);
                                if (REFRESH_PRESET_VALUES.includes(normalized)) {
                                  setWorkbuddyAutoRefreshCustomMode(false);
                                }
                                setWorkbuddyAutoRefresh(normalized);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const normalized = normalizeNumberInput(workbuddyAutoRefresh, 1, 999);
                                  setWorkbuddyAutoRefreshCustomMode(false);
                                  setWorkbuddyAutoRefresh(normalized);
                                }
                              }}
                            />
                            <span className="settings-input-unit">{t('settings.general.minutes')}</span>
                          </div>
                        ) : (
                          <SettingsRefreshPresetDropdown
                            value={workbuddyAutoRefresh}
                            isPreset={workbuddyAutoRefreshIsPreset}
                            setValue={setWorkbuddyAutoRefresh}
                            setCustomMode={setWorkbuddyAutoRefreshCustomMode}
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  {renderCurrentAccountRefreshRow('workbuddy')}
                  {renderAccountLevelRefreshConfig('workbuddy')}

                  {renderWorkbuddySessionSharing(false)}

                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('settings.general.workbuddyAppPath')}</div>
                      <div className="row-desc">{t('settings.general.workbuddyAppPathDesc', 'Để trống để dùng đường dẫn mặc định')}</div>
                    </div>
                    <div className="row-control row-control--grow">
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flex: 1 }}>
                        <input
                          type="text"
                          className="settings-input settings-input--path"
                          value={workbuddyAppPath}
                          placeholder={t('settings.general.workbuddyAppPathPlaceholder', 'Đường dẫn mặc định')}
                          onChange={(e) => setWorkbuddyAppPath(e.target.value)}
                        />
                        <button
                          className="btn btn-secondary"
                          onClick={() => handlePickAppPath('workbuddy')}
                          disabled={isAppPathResetDetecting('workbuddy')}
                        >
                          {t('settings.general.workbuddyPathSelect', 'Chọn')}
                        </button>
                        <button
                          className="btn btn-secondary"
                          onClick={() => handleResetAppPath('workbuddy')}
                          disabled={isAppPathResetDetecting('workbuddy')}
                        >
                          <RefreshCw size={16} className={isAppPathResetDetecting('workbuddy') ? 'spin' : undefined} />
                          {isAppPathResetDetecting('workbuddy')
                            ? t('common.loading', 'Đang tải...')
                            : getResetLabelByTarget('workbuddy')}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('quickSettings.quotaAlert.enable', 'Bật cảnh báo hạn mức')}</div>
                      <div className="row-desc">{t('quickSettings.quotaAlert.hint', 'Khi hạn mức của bất kỳ mô hình nào trong tài khoản hiện tại thấp hơn ngưỡng, gửi thông báo hệ thống và hiển thị thao tác chuyển tài khoản nhanh trong ứng dụng.')}</div>
                    </div>
                    <div className="row-control">
                      <label className="switch">
                        <input
                          type="checkbox"
                          checked={workbuddyQuotaAlertEnabled}
                          onChange={(e) => setWorkbuddyQuotaAlertEnabled(e.target.checked)}
                        />
                        <span className="slider"></span>
                      </label>
                    </div>
                  </div>
                  {workbuddyQuotaAlertEnabled && (
                    <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                      <div className="row-label">
                        <div className="row-title">{t('quickSettings.quotaAlert.threshold', 'Ngưỡng cảnh báo')}</div>
                        <div className="row-desc">{t('quickSettings.quotaAlert.thresholdDesc', 'Kích hoạt cảnh báo khi hạn mức của bất kỳ mô hình nào thấp hơn tỷ lệ này')}</div>
                      </div>
                      <div className="row-control">
                        {workbuddyQuotaAlertThresholdCustomMode ? (
                          <div className="settings-inline-input">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              className="settings-select settings-select--input-mode settings-select--with-unit"
                              value={workbuddyQuotaAlertThreshold}
                              placeholder={t('quickSettings.inputPercent', 'Nhập phần trăm')}
                              onChange={(e) => setWorkbuddyQuotaAlertThreshold(sanitizeNumberInput(e.target.value))}
                              onBlur={() => {
                                const normalized = normalizeNumberInput(workbuddyQuotaAlertThreshold, 0, 100);
                                if (THRESHOLD_PRESET_VALUES.includes(normalized)) {
                                  setWorkbuddyQuotaAlertThresholdCustomMode(false);
                                }
                                setWorkbuddyQuotaAlertThreshold(normalized);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const normalized = normalizeNumberInput(workbuddyQuotaAlertThreshold, 0, 100);
                                  setWorkbuddyQuotaAlertThresholdCustomMode(false);
                                  setWorkbuddyQuotaAlertThreshold(normalized);
                                }
                              }}
                            />
                            <span className="settings-input-unit">%</span>
                          </div>
                        ) : (
                          <SettingsThresholdPresetDropdown
                            value={workbuddyQuotaAlertThreshold}
                            isPreset={workbuddyQuotaAlertThresholdIsPreset}
                            setValue={setWorkbuddyQuotaAlertThreshold}
                            setCustomMode={setWorkbuddyQuotaAlertThresholdCustomMode}
                          />
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </PlatformSettingsSection>

              <PlatformSettingsSection platformId="workbuddy_ai" order={platformSettingsOrder.workbuddy_ai}>
                <div className="group-title">{t('settings.general.workbuddyAiSettingsTitle')}</div>
                <div className="settings-group">
                  {renderWorkbuddySessionSharing(true)}
                  <div className="settings-row"><LaunchPathSettingsButton app="workbuddy_ai" /></div>
                </div>
              </PlatformSettingsSection>

              <PlatformSettingsSection platformId={'minimaxcode'} order={platformSettingsOrder.minimaxcode}>
                <div className="group-title">{t('quickSettings.minimaxCode.title', 'Cài đặt MiniMax Code')}</div>
                <div className="settings-group">
                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('settings.general.minimaxCodeAutoRefresh', 'Tự động làm mới hạn ngạch MiniMax Code')}</div>
                      <div className="row-desc">{t('settings.general.minimaxCodeAutoRefreshDesc', 'Tần suất tự động làm mới nền')}</div>
                    </div>
                    <div className="row-control">
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        {minimaxCodeAutoRefreshCustomMode ? (
                          <div className="settings-inline-input" style={{ minWidth: '120px', width: 'auto' }}>
                            <input
                              type="number"
                              min={1}
                              max={999}
                              className="settings-select settings-select--input-mode settings-select--with-unit"
                              value={minimaxCodeAutoRefresh}
                              placeholder={t('quickSettings.inputMinutes', 'Nhập số phút')}
                              onChange={(e) => setMinimaxCodeAutoRefresh(sanitizeNumberInput(e.target.value))}
                              onBlur={() => {
                                const normalized = normalizeNumberInput(minimaxCodeAutoRefresh, 1, 999);
                                if (REFRESH_PRESET_VALUES.includes(normalized)) {
                                  setMinimaxCodeAutoRefreshCustomMode(false);
                                }
                                setMinimaxCodeAutoRefresh(normalized);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const normalized = normalizeNumberInput(minimaxCodeAutoRefresh, 1, 999);
                                  setMinimaxCodeAutoRefreshCustomMode(false);
                                  setMinimaxCodeAutoRefresh(normalized);
                                }
                              }}
                            />
                            <span className="settings-input-unit">{t('settings.general.minutes')}</span>
                          </div>
                        ) : (
                          <SettingsRefreshPresetDropdown
                            value={minimaxCodeAutoRefresh}
                            isPreset={minimaxCodeAutoRefreshIsPreset}
                            setValue={setMinimaxCodeAutoRefresh}
                            setCustomMode={setMinimaxCodeAutoRefreshCustomMode}
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  {renderCurrentAccountRefreshRow('minimaxcode')}
                  {renderAccountLevelRefreshConfig('minimaxcode')}

                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('settings.general.minimaxCodeAppPath', 'Đường dẫn khởi động MiniMax Code')}</div>
                      <div className="row-desc">{t('settings.general.minimaxCodeAppPathDesc', 'Để trống để dùng đường dẫn mặc định')}</div>
                    </div>
                    <div className="row-control row-control--grow">
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flex: 1 }}>
                        <input
                          type="text"
                          className="settings-input settings-input--path"
                          value={minimaxCodeAppPath}
                          placeholder={t('settings.general.minimaxCodeAppPathPlaceholder', 'Đường dẫn mặc định')}
                          onChange={(e) => setMinimaxCodeAppPath(e.target.value)}
                        />
                        <button
                          className="btn btn-secondary"
                          onClick={() => handlePickAppPath('minimaxcode')}
                          disabled={isAppPathResetDetecting('minimaxcode')}
                        >
                          {t('settings.general.minimaxCodePathSelect', 'Chọn')}
                        </button>
                        <button
                          className="btn btn-secondary"
                          onClick={() => handleResetAppPath('minimaxcode')}
                          disabled={isAppPathResetDetecting('minimaxcode')}
                        >
                          <RefreshCw size={16} className={isAppPathResetDetecting('minimaxcode') ? 'spin' : undefined} />
                          {isAppPathResetDetecting('minimaxcode')
                            ? t('common.loading', 'Đang tải...')
                            : getResetLabelByTarget('minimaxcode')}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('quickSettings.quotaAlert.enable', 'Bật cảnh báo hạn mức')}</div>
                      <div className="row-desc">{t('quickSettings.quotaAlert.hint', 'Khi hạn mức của bất kỳ mô hình nào trong tài khoản hiện tại thấp hơn ngưỡng, gửi thông báo hệ thống và hiển thị thao tác chuyển tài khoản nhanh trong ứng dụng.')}</div>
                    </div>
                    <div className="row-control">
                      <label className="switch">
                        <input
                          type="checkbox"
                          checked={minimaxCodeQuotaAlertEnabled}
                          onChange={(e) => setMinimaxCodeQuotaAlertEnabled(e.target.checked)}
                        />
                        <span className="slider"></span>
                      </label>
                    </div>
                  </div>
                  {minimaxCodeQuotaAlertEnabled && (
                    <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                      <div className="row-label">
                        <div className="row-title">{t('quickSettings.quotaAlert.threshold', 'Ngưỡng cảnh báo')}</div>
                        <div className="row-desc">{t('quickSettings.quotaAlert.thresholdDesc', 'Kích hoạt cảnh báo khi hạn mức của bất kỳ mô hình nào thấp hơn tỷ lệ này')}</div>
                      </div>
                      <div className="row-control">
                        {minimaxCodeQuotaAlertThresholdCustomMode ? (
                          <div className="settings-inline-input">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              className="settings-select settings-select--input-mode settings-select--with-unit"
                              value={minimaxCodeQuotaAlertThreshold}
                              placeholder={t('quickSettings.inputPercent', 'Nhập phần trăm')}
                              onChange={(e) => setMinimaxCodeQuotaAlertThreshold(sanitizeNumberInput(e.target.value))}
                              onBlur={() => {
                                const normalized = normalizeNumberInput(minimaxCodeQuotaAlertThreshold, 0, 100);
                                if (THRESHOLD_PRESET_VALUES.includes(normalized)) {
                                  setMinimaxCodeQuotaAlertThresholdCustomMode(false);
                                }
                                setMinimaxCodeQuotaAlertThreshold(normalized);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const normalized = normalizeNumberInput(minimaxCodeQuotaAlertThreshold, 0, 100);
                                  setMinimaxCodeQuotaAlertThresholdCustomMode(false);
                                  setMinimaxCodeQuotaAlertThreshold(normalized);
                                }
                              }}
                            />
                            <span className="settings-input-unit">%</span>
                          </div>
                        ) : (
                          <SettingsThresholdPresetDropdown
                            value={minimaxCodeQuotaAlertThreshold}
                            isPreset={minimaxCodeQuotaAlertThresholdIsPreset}
                            setValue={setMinimaxCodeQuotaAlertThreshold}
                            setCustomMode={setMinimaxCodeQuotaAlertThresholdCustomMode}
                          />
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </PlatformSettingsSection>

              <PlatformSettingsSection platformId="gemini_desktop" order={platformSettingsOrder.gemini_desktop}>
                <div className="group-title">{`${t('nav.gemini')} ${t('nav.settings')}`}</div>
                <div className="settings-group"><GeminiDesktopSettingsPanel variant="general" /></div>
              </PlatformSettingsSection>

              <PlatformSettingsSection platformId={'zed'} order={platformSettingsOrder.zed}>
                <div className="group-title">{t('quickSettings.zed.title', 'Cài đặt Zed')}</div>
                <div className="settings-group">
                  <GeneralPlatformProxySettings platform="zed" />
                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('settings.general.zedAutoRefresh', 'Tự động làm mới hạn mức Zed')}</div>
                      <div className="row-desc">{t('settings.general.zedAutoRefreshDesc', 'Tần suất cập nhật nền')}</div>
                    </div>
                    <div className="row-control">
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        {zedAutoRefreshCustomMode ? (
                          <div className="settings-inline-input" style={{ minWidth: '120px', width: 'auto' }}>
                            <input
                              type="number"
                              min={1}
                              max={999}
                              className="settings-select settings-select--input-mode settings-select--with-unit"
                              value={zedAutoRefresh}
                              placeholder={t('quickSettings.inputMinutes', 'Nhập số phút')}
                              onChange={(e) => setZedAutoRefresh(sanitizeNumberInput(e.target.value))}
                              onBlur={() => {
                                const normalized = normalizeNumberInput(zedAutoRefresh, 1, 999);
                                setZedAutoRefresh(normalized);
                                setZedAutoRefreshCustomMode(false);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const normalized = normalizeNumberInput(zedAutoRefresh, 1, 999);
                                  setZedAutoRefresh(normalized);
                                  setZedAutoRefreshCustomMode(false);
                                }
                              }}
                            />
                            <span className="settings-input-unit">{t('settings.general.minutes')}</span>
                          </div>
                        ) : (
                          <SettingsRefreshPresetDropdown
                            value={zedAutoRefresh}
                            isPreset={zedAutoRefreshIsPreset}
                            setValue={setZedAutoRefresh}
                            setCustomMode={setZedAutoRefreshCustomMode}
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  {renderCurrentAccountRefreshRow('zed')}
                  {renderAccountLevelRefreshConfig('zed')}

                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('settings.general.zedAppPath', 'Đường dẫn khởi chạy Zed')}</div>
                      <div className="row-desc">{t('settings.general.zedAppPathDesc', 'Để trống để dùng đường dẫn mặc định')}</div>
                    </div>
                    <div className="row-control row-control--grow">
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flex: 1 }}>
                        <input
                          type="text"
                          className="settings-input settings-input--path"
                          value={zedAppPath}
                          placeholder={t('settings.general.zedAppPathPlaceholder', 'Đường dẫn mặc định')}
                          onChange={(e) => setZedAppPath(e.target.value)}
                        />
                        <button
                          className="btn btn-secondary"
                          onClick={() => handlePickAppPath('zed')}
                          disabled={isAppPathResetDetecting('zed')}
                        >
                          {t('settings.general.zedPathSelect', 'Chọn')}
                        </button>
                        <button
                          className="btn btn-secondary"
                          onClick={() => handleResetAppPath('zed')}
                          disabled={isAppPathResetDetecting('zed')}
                        >
                          <RefreshCw size={16} className={isAppPathResetDetecting('zed') ? 'spin' : undefined} />
                          {isAppPathResetDetecting('zed')
                            ? t('common.loading', 'Đang tải...')
                            : getResetLabelByTarget('zed')}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('quickSettings.quotaAlert.enable', 'Bật cảnh báo hạn mức')}</div>
                      <div className="row-desc">{t('quickSettings.quotaAlert.hint', 'Khi hạn mức của bất kỳ mô hình nào trong tài khoản hiện tại thấp hơn ngưỡng, gửi thông báo hệ thống và hiển thị thao tác chuyển tài khoản nhanh trong ứng dụng.')}</div>
                    </div>
                    <div className="row-control">
                      <label className="switch">
                        <input
                          type="checkbox"
                          checked={zedQuotaAlertEnabled}
                          onChange={(e) => setZedQuotaAlertEnabled(e.target.checked)}
                        />
                        <span className="slider"></span>
                      </label>
                    </div>
                  </div>
                  {zedQuotaAlertEnabled && (
                    <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                      <div className="row-label">
                        <div className="row-title">{t('quickSettings.quotaAlert.threshold', 'Ngưỡng cảnh báo')}</div>
                        <div className="row-desc">{t('quickSettings.quotaAlert.thresholdDesc', 'Kích hoạt cảnh báo khi hạn mức của bất kỳ mô hình nào thấp hơn tỷ lệ này')}</div>
                      </div>
                      <div className="row-control">
                        {zedQuotaAlertThresholdCustomMode ? (
                          <div className="settings-inline-input">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              className="settings-select settings-select--input-mode settings-select--with-unit"
                              value={zedQuotaAlertThreshold}
                              placeholder={t('quickSettings.inputPercent', 'Nhập phần trăm')}
                              onChange={(e) => setZedQuotaAlertThreshold(sanitizeNumberInput(e.target.value))}
                              onBlur={() => {
                                const normalized = normalizeNumberInput(zedQuotaAlertThreshold, 0, 100);
                                setZedQuotaAlertThreshold(normalized);
                                setZedQuotaAlertThresholdCustomMode(false);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const normalized = normalizeNumberInput(zedQuotaAlertThreshold, 0, 100);
                                  setZedQuotaAlertThreshold(normalized);
                                  setZedQuotaAlertThresholdCustomMode(false);
                                }
                              }}
                            />
                            <span className="settings-input-unit">%</span>
                          </div>
                        ) : (
                          <SettingsThresholdPresetDropdown
                            value={zedQuotaAlertThreshold}
                            isPreset={zedQuotaAlertThresholdIsPreset}
                            setValue={setZedQuotaAlertThreshold}
                            setCustomMode={setZedQuotaAlertThresholdCustomMode}
                          />
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </PlatformSettingsSection>

              <PlatformSettingsSection platformId={'cursor'} order={platformSettingsOrder.cursor}>
                <div className="group-title">{t('quickSettings.cursor.title', 'Cài đặt Cursor')}</div>
                <div className="settings-group">
                  <GeneralPlatformProxySettings platform="cursor" />
              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('quickSettings.cursorRefreshInterval', 'Tự động làm mới hạn mức')}</div>
                  <div className="row-desc">{t('settings.general.windsurfAutoRefreshDesc', 'Tần suất cập nhật tự động dưới nền')}</div>
                </div>
                <div className="row-control">
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    {cursorAutoRefreshCustomMode ? (
                      <div className="settings-inline-input" style={{ minWidth: '120px', width: 'auto' }}>
                        <input
                          type="number"
                          min={1}
                          max={999}
                          className="settings-select settings-select--input-mode settings-select--with-unit"
                          value={cursorAutoRefresh}
                          placeholder={t('quickSettings.inputMinutes', 'Nhập số phút')}
                          onChange={(e) => setCursorAutoRefresh(sanitizeNumberInput(e.target.value))}
                          onBlur={() => {
                            const normalized = normalizeNumberInput(cursorAutoRefresh, 1, 999);
                            setCursorAutoRefresh(normalized);
                            setCursorAutoRefreshCustomMode(false);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const normalized = normalizeNumberInput(cursorAutoRefresh, 1, 999);
                              setCursorAutoRefresh(normalized);
                              setCursorAutoRefreshCustomMode(false);
                            }
                          }}
                        />
                        <span className="settings-input-unit">{t('settings.general.minutes')}</span>
                      </div>
                    ) : (
                      <SettingsRefreshPresetDropdown
                        value={cursorAutoRefresh}
                        isPreset={cursorAutoRefreshIsPreset}
                        setValue={setCursorAutoRefresh}
                        setCustomMode={setCursorAutoRefreshCustomMode}
                      />
                    )}
                  </div>
                </div>
              </div>

              {renderCurrentAccountRefreshRow('cursor')}
              {renderAccountLevelRefreshConfig('cursor')}

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('quickSettings.cursor.appPath', 'Đường dẫn Cursor')}</div>
                  <div className="row-desc">{t('settings.general.codexAppPathDesc', 'Để trống để dùng đường dẫn mặc định')}</div>
                </div>
                <div className="row-control row-control--grow">
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flex: 1 }}>
                    <input
                      type="text"
                      className="settings-input settings-input--path"
                      value={cursorAppPath}
                      placeholder={t('settings.general.codexAppPathPlaceholder', 'Đường dẫn mặc định')}
                      onChange={(e) => setCursorAppPath(e.target.value)}
                    />
                    <button
                      className="btn btn-secondary"
                      onClick={() => handlePickAppPath('cursor')}
                      disabled={isAppPathResetDetecting('cursor')}
                    >
                      {t('settings.general.codexPathSelect', 'Chọn')}
                    </button>
                    <button
                      className="btn btn-secondary"
                      onClick={() => handleResetAppPath('cursor')}
                      disabled={isAppPathResetDetecting('cursor')}
                    >
                      <RefreshCw size={16} className={isAppPathResetDetecting('cursor') ? 'spin' : undefined} />
                      {isAppPathResetDetecting('cursor')
                        ? t('common.loading', 'Đang tải...')
                        : getResetLabelByTarget('cursor')}
                    </button>
                  </div>
                </div>
              </div>

              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('quickSettings.quotaAlert.enable', 'Bật cảnh báo hạn mức')}</div>
                  <div className="row-desc">{t('quickSettings.quotaAlert.hint', 'Khi hạn mức của bất kỳ mô hình nào trong tài khoản hiện tại thấp hơn ngưỡng, gửi thông báo hệ thống và hiển thị thao tác chuyển tài khoản nhanh trong ứng dụng.')}</div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={cursorQuotaAlertEnabled}
                      onChange={(e) => setCursorQuotaAlertEnabled(e.target.checked)}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>
              {cursorQuotaAlertEnabled && (
                <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                  <div className="row-label">
                    <div className="row-title">{t('quickSettings.quotaAlert.threshold', 'Ngưỡng cảnh báo')}</div>
                    <div className="row-desc">{t('quickSettings.quotaAlert.thresholdDesc', 'Kích hoạt cảnh báo khi hạn mức của bất kỳ mô hình nào thấp hơn tỷ lệ này')}</div>
                  </div>
                  <div className="row-control">
                    {cursorQuotaAlertThresholdCustomMode ? (
                      <div className="settings-inline-input">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          className="settings-select settings-select--input-mode settings-select--with-unit"
                          value={cursorQuotaAlertThreshold}
                          placeholder={t('quickSettings.inputPercent', 'Nhập phần trăm')}
                          onChange={(e) => setCursorQuotaAlertThreshold(sanitizeNumberInput(e.target.value))}
                          onBlur={() => {
                            const normalized = normalizeNumberInput(cursorQuotaAlertThreshold, 0, 100);
                            setCursorQuotaAlertThreshold(normalized);
                            setCursorQuotaAlertThresholdCustomMode(false);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const normalized = normalizeNumberInput(cursorQuotaAlertThreshold, 0, 100);
                              setCursorQuotaAlertThreshold(normalized);
                              setCursorQuotaAlertThresholdCustomMode(false);
                            }
                          }}
                        />
                        <span className="settings-input-unit">%</span>
                      </div>
                    ) : (
                      <SettingsThresholdPresetDropdown
                        value={cursorQuotaAlertThreshold}
                        isPreset={cursorQuotaAlertThresholdIsPreset}
                        setValue={setCursorQuotaAlertThreshold}
                        setCustomMode={setCursorQuotaAlertThresholdCustomMode}
                      />
                    )}
                  </div>
                </div>
              )}
            </div>
              </PlatformSettingsSection>
<PlatformSettingsSection platformId={'grok'} order={platformSettingsOrder.grok}>
                <div className="group-title">{t('quickSettings.grok.title', 'Cài đặt Grok CLI')}</div>
                <div className="settings-group">
                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('quickSettings.grok.cliPath', 'Đường dẫn CLI')}</div>
                      <div className="row-desc">
                        {grokCliStatus?.available
                          ? t('quickSettings.grok.cliDetected', 'Đã phát hiện: {{version}} · {{path}}', {
                              version: grokCliStatus.version || '--',
                              path: grokCliStatus.binaryPath || '--',
                            })
                          : t('quickSettings.grok.cliMissing', 'Không tìm thấy Grok CLI. Hãy nhập đường dẫn riêng.')}
                      </div>
                    </div>
                    <div className="row-control">
                      <input
                        className="settings-input settings-input--path"
                        value={grokCliPath}
                        placeholder={grokCliStatus?.binaryPath || '~/.grok/bin/grok'}
                        onChange={(event) => {
                          setGrokCliPath(event.target.value);
                          setGrokCliStatusError(null);
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => void saveGrokCliPath()}
                        disabled={grokCliSaving}
                      >
                        <Save size={14} />
                        {grokCliSaving ? t('common.loading', 'Đang tải...') : t('common.save', 'Lưu')}
                      </button>
                    </div>
                  </div>
                  {grokCliStatusError && <div className="form-error">{grokCliStatusError}</div>}

                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">
                        {t('quickSettings.grok.syncOfficialAuthOnSwitch', 'Đồng bộ đăng nhập chính thức')}
                      </div>
                      <div className="row-desc">
                        {t(
                          'quickSettings.grok.syncOfficialAuthOnSwitchDesc',
                          'Khi bật, việc chuyển tài khoản OAuth cho phiên bản mặc định sẽ ghi vào ~/.grok/auth.json chính thức. Khi tắt, một GROK_HOME riêng sẽ được dùng. API Key và các phiên bản bổ sung không ghi đè đăng nhập chính thức.',
                        )}
                      </div>
                    </div>
                    <div className="row-control">
                      <label className="switch">
                        <input
                          type="checkbox"
                          checked={grokSyncOfficialAuthOnSwitch}
                          onChange={(event) =>
                            setGrokSyncOfficialAuthOnSwitch(event.target.checked)
                          }
                        />
                        <span className="slider"></span>
                      </label>
                    </div>
                  </div>

                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">
                        {t(
                          'settings.general.grokOpencodeAuthOverwrite',
                          'Ghi đè đăng nhập OpenCode khi chuyển đổi Grok',
                        )}
                      </div>
                      <div className="row-desc">
                        {t(
                          'settings.general.grokOpencodeAuthOverwriteDesc',
                          'Khi tắt, chỉ chuyển Grok và OpenCode giữ nguyên trạng thái đăng nhập hiện tại',
                        )}
                      </div>
                    </div>
                    <div className="row-control">
                      <label className="switch">
                        <input
                          type="checkbox"
                          checked={grokOpencodeAuthOverwriteOnSwitch}
                          onChange={(event) => {
                            const enabled = event.target.checked;
                            setGrokOpencodeAuthOverwriteOnSwitch(enabled);
                            if (!enabled) {
                              setGrokOpencodeSyncOnSwitch(false);
                            }
                          }}
                        />
                        <span className="slider"></span>
                      </label>
                    </div>
                  </div>

                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">
                        {t('settings.general.grokOpencodeRestart', 'Khởi động lại OpenCode khi chuyển Grok')}
                      </div>
                      <div className="row-desc">
                        {grokOpencodeAuthOverwriteOnSwitch
                          ? t(
                              'settings.general.grokOpencodeRestartDesc',
                              'Sau khi ghi đè thông tin đăng nhập OpenCode, khởi động lại để áp dụng ngay',
                            )
                          : t(
                              'settings.general.grokOpencodeRestartRequiresOverwrite',
                              'Hãy bật "Ghi đè đăng nhập OpenCode khi chuyển đổi Grok" trước',
                            )}
                      </div>
                    </div>
                    <div className="row-control">
                      <label className="switch">
                        <input
                          type="checkbox"
                          checked={grokOpencodeSyncOnSwitch}
                          onChange={(event) => setGrokOpencodeSyncOnSwitch(event.target.checked)}
                          disabled={!grokOpencodeAuthOverwriteOnSwitch}
                        />
                        <span className="slider"></span>
                      </label>
                    </div>
                  </div>

                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('quickSettings.grokRefreshInterval', 'Tự động làm mới hạn ngạch')}</div>
                      <div className="row-desc">{t('settings.general.windsurfAutoRefreshDesc', 'Tần suất cập nhật tự động dưới nền')}</div>
                    </div>
                    <div className="row-control">
                      <div className="settings-inline-input">
                        <input
                          type="number"
                          min={-1}
                          max={999}
                          className="settings-select settings-select--input-mode settings-select--with-unit"
                          value={grokAutoRefresh}
                          onChange={(event) => {
                            if (/^-?\d*$/.test(event.target.value)) {
                              setGrokAutoRefresh(event.target.value);
                            }
                          }}
                          onBlur={() => setGrokAutoRefresh(normalizeNumberInput(grokAutoRefresh, -1, 999))}
                        />
                        <span className="settings-input-unit">{t('settings.general.minutes')}</span>
                      </div>
                    </div>
                  </div>

                  {renderCurrentAccountRefreshRow('grok')}
                  {renderAccountLevelRefreshConfig('grok')}

                  <div className="settings-row">
                    <div className="row-label">
                      <div className="row-title">{t('quickSettings.quotaAlert.enable', 'Bật cảnh báo hạn mức')}</div>
                      <div className="row-desc">{t('grok.quotaAlert.hint', 'Khi bất kỳ mục hạn mức nào của tài khoản hiện tại xuống dưới ngưỡng, hãy gửi thông báo hệ thống và hiển thị thao tác chuyển nhanh trong ứng dụng.')}</div>
                    </div>
                    <div className="row-control">
                      <label className="switch">
                        <input
                          type="checkbox"
                          checked={grokQuotaAlertEnabled}
                          onChange={(event) => setGrokQuotaAlertEnabled(event.target.checked)}
                        />
                        <span className="slider"></span>
                      </label>
                    </div>
                  </div>
                  {grokQuotaAlertEnabled && (
                    <div className="settings-row">
                      <div className="row-label">
                        <div className="row-title">{t('quickSettings.quotaAlert.threshold', 'Ngưỡng cảnh báo')}</div>
                        <div className="row-desc">{t('grok.quotaAlert.thresholdDesc', 'Kích hoạt cảnh báo khi bất kỳ mục hạn mức nào xuống dưới tỷ lệ này')}</div>
                      </div>
                      <div className="row-control">
                        <div className="settings-inline-input">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            className="settings-select settings-select--input-mode settings-select--with-unit"
                            value={grokQuotaAlertThreshold}
                            onChange={(event) => setGrokQuotaAlertThreshold(sanitizeNumberInput(event.target.value))}
                            onBlur={() => setGrokQuotaAlertThreshold(normalizeNumberInput(grokQuotaAlertThreshold, 0, 100))}
                          />
                          <span className="settings-input-unit">%</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </PlatformSettingsSection>
            </div>

          </fieldset>
          </>
        );
}
