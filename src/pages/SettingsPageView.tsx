import { openProxyManagement } from '../utils/proxyManagementNavigation';
import { SingleSelectFilterDropdown } from '../components/SingleSelectFilterDropdown';
import { useEffect, useState } from 'react';
import { UnlockFireworksOverlay } from '../components/UnlockFireworksOverlay';
import { SettingsAccountTransferSection } from '../components/SettingsAccountTransferSection';
import { SettingsWebdavSyncSection } from '../components/SettingsWebdavSyncSection';
import { SettingsStorageOverviewSection } from '../components/SettingsStorageOverviewSection';
import { SettingsDesktopCliSection } from '../components/SettingsDesktopCliSection';
import { SettingsPerfMonitorPanel } from '../components/SettingsPerfMonitorPanel';
import { SettingsAboutShowcase } from '../components/SettingsAboutShowcase';
import { AntigravityMenuBarQuotaSelect } from '../components/AntigravityMenuBarQuotaSelect';
import { SingleSelectDropdown } from '../components/SingleSelectDropdown';
import './settings/Settings.css';
import { Save, AlertCircle, RefreshCw, X } from 'lucide-react';
import type { MenuBarQuotaPlatform, useSettingsPageController } from "./SettingsPage";
import { SettingsGeneralPanel } from "./SettingsGeneralPanel";
import { ManualHelpIconButton } from '../components/ManualHelpIconButton';


export type SettingsPageViewProps = ReturnType<typeof useSettingsPageController>;

/** 渲染 SettingsPage 的界面；业务状态与动作统一由 Controller 提供。 */
export function SettingsPageView(props: SettingsPageViewProps) {
  const {
    activeTab,
    actualPort,
    appVersion,
    defaultPort,
    generateReportToken,
    handleAboutAvatarTap,
    handleCloseMenuBarQuotaModal,
    handleCloseReleaseHistory,
    handleConfirmMenuBarQuotaModal,
    handleSaveNetworkConfig,
    menuBarQuotaDraftLayout,
    menuBarQuotaDraftPlatform,
    menuBarAntigravityAccounts,
    menuBarAntigravityMetricDraft,
    menuBarQuotaDraftShowPrefix,
    menuBarQuotaModalMode,
    menuBarQuotaModalOpen,
    menuBarQuotaPlatformOptions,
    needsRestart,
    networkSaving,
    openLink,
    reducedMotionEnabled,
    releaseHistoryError,
    releaseHistoryItems,
    releaseHistoryLoading,
    releaseHistoryOpen,
    releaseHistorySections,
    renderReleaseHistoryLine,
    reportActualPort,
    reportDefaultPort,
    reportEnabled,
    reportPort,
    reportRawPreviewUrl,
    reportRenderedPreviewUrl,
    reportToken,
    setActiveTab,
    setMenuBarQuotaDraftLayout,
    setMenuBarQuotaDraftPlatform,
    setMenuBarAntigravityMetricDraft,
    setMenuBarQuotaDraftShowPrefix,
    setReportEnabled,
    setReportPort,
    setReportToken,
    setWsEnabled,
    setWsPort,
    showUnlockFireworks,
    t,
    handleCheckUpdate,
    updateChecking,
    updateCheckMessage,
    wsEnabled,
    wsPort,
  } = props;
  const [dataVisited, setDataVisited] = useState(activeTab === 'data');
  useEffect(() => {
    if (activeTab === 'data') setDataVisited(true);
  }, [activeTab]);
  return (
    <main className="main-content">
      <div className="page-tabs-row settings-page-tabs-row">
        <div className="page-tabs-label">
          <span>{t('settings.title')}</span>
          <ManualHelpIconButton
            className="platform-header-help"
            handbookId="settings"
            tabId={activeTab}
          />
        </div>
        <div className="responsive-settings-navigation-select">
          <SingleSelectFilterDropdown
            value={activeTab}
            options={[
              { value: 'general', label: t('settings.tabs.general') },
              { value: 'network', label: t('settings.tabs.network') },
              { value: 'data', label: t('settings.tabs.data', 'Quản lý dữ liệu') },
              { value: 'performance', label: t('settings.tabs.performance', 'Giám sát hiệu năng') },
              { value: 'about', label: t('settings.tabs.about') },
            ]}
            ariaLabel={t('settings.title')}
            onChange={(value) => setActiveTab(value as typeof activeTab)}
          />
        </div>
        <div className="page-tabs filter-tabs">
          <button
            type="button"
            className={`filter-tab ${activeTab === 'general' ? 'active' : ''}`}
            title={t('settings.tabs.general')}
            onClick={() => setActiveTab('general')}
          >
            {t('settings.tabs.general')}
          </button>
          <button
            type="button"
            className={`filter-tab ${activeTab === 'network' ? 'active' : ''}`}
            title={t('settings.tabs.network')}
            onClick={() => setActiveTab('network')}
          >
            {t('settings.tabs.network')}
          </button>
          <button
            type="button"
            className={`filter-tab ${activeTab === 'data' ? 'active' : ''}`}
            title={t('settings.tabs.data', 'Quản lý dữ liệu')}
            onClick={() => setActiveTab('data')}
          >
            {t('settings.tabs.data', 'Quản lý dữ liệu')}
          </button>
          <button
            type="button"
            className={`filter-tab ${activeTab === 'performance' ? 'active' : ''}`}
            title={t('settings.tabs.performance', 'Giám sát hiệu năng')}
            onClick={() => setActiveTab('performance')}
          >
            {t('settings.tabs.performance', 'Giám sát hiệu năng')}
          </button>
          <button
            type="button"
            className={`filter-tab ${activeTab === 'about' ? 'active' : ''}`}
            title={t('settings.tabs.about')}
            onClick={() => setActiveTab('about')}
          >
            {t('settings.tabs.about')}
          </button>
        </div>
      </div>

      {/* 2. Content Area */}
      <div className="settings-container">
        <div className="settings-content">
        {/* === General Tab === */}
        {activeTab === 'general' && <SettingsGeneralPanel {...props} />}

        {(dataVisited || activeTab === 'data') && (
          <div hidden={activeTab !== 'data'}>
            <SettingsStorageOverviewSection />
            <SettingsAccountTransferSection />
            <SettingsWebdavSyncSection />
          </div>
        )}

        {/* === Performance Monitor Tab === */}
        {activeTab === 'performance' && <SettingsPerfMonitorPanel />}

        {/* === Network Tab === */}
        {activeTab === 'network' && (
          <>
            <div className="group-title">AMD+ API</div>
            <div className="settings-group">
              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.network.wsService')}</div>
                  <div className="row-desc">{t('settings.network.wsServiceDesc')}</div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input 
                      type="checkbox" 
                      checked={wsEnabled} 
                      onChange={(e) => setWsEnabled(e.target.checked)} 
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>

              {wsEnabled && (
                <>
                  <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                    <div className="row-label">
                      <div className="row-title">{t('settings.network.preferredPort')}</div>
                      <div className="row-desc">
                        {t('settings.network.preferredPortDesc', { port: defaultPort })}
                      </div>
                    </div>
                    <div className="row-control">
                      <input 
                        type="number" 
                        className="settings-input"
                        value={wsPort}
                        onChange={(e) => setWsPort(e.target.value)}
                        placeholder={String(defaultPort)}
                        min="1024"
                        max="65535"
                      />
                    </div>
                  </div>
                  
                  {actualPort && (
                    <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                      <div className="row-label">
                        <div className="row-title">{t('settings.network.currentPort')}</div>
                        <div className="row-desc">
                          {actualPort === parseInt(wsPort, 10) 
                            ? t('settings.network.portNormal')
                            : t('settings.network.portFallback')
                                .replace('{configured}', wsPort)
                                .replace('{actual}', String(actualPort))}
                        </div>
                      </div>
                      <div className="row-control">
                        <span style={{ 
                          fontFamily: 'var(--font-mono)', 
                          fontSize: '14px',
                          color: actualPort === parseInt(wsPort, 10) ? 'var(--accent)' : 'var(--warning, #f59e0b)'
                        }}>
                          ws://127.0.0.1:{actualPort}
                        </span>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="group-title">{t('settings.network.reportTitle')}</div>
            <div className="settings-group">
              <div className="settings-row">
                <div className="row-label">
                  <div className="row-title">{t('settings.network.reportService')}</div>
                  <div className="row-desc">{t('settings.network.reportServiceDesc')}</div>
                </div>
                <div className="row-control">
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={reportEnabled}
                      disabled={networkSaving}
                      onChange={(e) => setReportEnabled(e.target.checked)}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>

              {reportEnabled && (
                <>
                  <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                    <div className="row-label">
                      <div className="row-title">{t('settings.network.reportPort')}</div>
                      <div className="row-desc">
                        {t('settings.network.reportPortDesc', { port: reportDefaultPort })}
                      </div>
                    </div>
                    <div className="row-control">
                      <input
                        type="number"
                        className="settings-input"
                        value={reportPort}
                        disabled={networkSaving}
                        onChange={(e) => setReportPort(e.target.value)}
                        placeholder={String(reportDefaultPort)}
                        min="1024"
                        max="65535"
                      />
                    </div>
                  </div>

                  <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                    <div className="row-label">
                      <div className="row-title">{t('settings.network.reportToken')}</div>
                      <div className="row-desc">{t('settings.network.reportTokenDesc')}</div>
                    </div>
                    <div className="row-control" style={{ minWidth: '260px', display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <input
                        type="text"
                        className="settings-input"
                        value={reportToken}
                        disabled={networkSaving}
                        onChange={(e) => setReportToken(e.target.value)}
                        placeholder="change-this-token"
                      />
                      <button
                        className="btn btn-secondary"
                        onClick={() => setReportToken(generateReportToken())}
                        disabled={networkSaving}
                        type="button"
                      >
                        {t('settings.network.generateToken')}
                      </button>
                    </div>
                  </div>

                  {reportActualPort && (
                    <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                      <div className="row-label">
                        <div className="row-title">{t('settings.network.currentPort')}</div>
                        <div className="row-desc">
                          {reportActualPort === parseInt(reportPort, 10)
                            ? t('settings.network.portNormal')
                            : t('settings.network.portFallback', {
                                configured: reportPort,
                                actual: reportActualPort,
                              })}
                        </div>
                      </div>
                      <div className="row-control">
                        <span style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: '14px',
                          color: reportActualPort === parseInt(reportPort, 10) ? 'var(--accent)' : 'var(--warning, #f59e0b)',
                        }}>
                          {reportActualPort}
                        </span>
                      </div>
                    </div>
                  )}

                  {reportRawPreviewUrl && <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                    <div className="row-label">
                      <div className="row-title">{t('settings.network.reportUrlPreview')}</div>
                      <div className="row-desc">
                        {t('settings.network.reportUrlPreviewDesc')}
                      </div>
                    </div>
                    <div className="row-control">
                      <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                        alignItems: 'flex-start',
                        fontFamily: 'var(--font-mono)',
                        fontSize: '12px',
                        color: 'var(--text-secondary)',
                        wordBreak: 'break-all',
                      }}>
                        <a href={reportRawPreviewUrl} onClick={(event) => {
                          event.preventDefault();
                          openLink(reportRawPreviewUrl);
                        }}>{`${t('settings.network.reportUrlRaw')}: ${reportRawPreviewUrl}`}</a>
                        <a href={reportRenderedPreviewUrl} onClick={(event) => {
                          event.preventDefault();
                          openLink(reportRenderedPreviewUrl);
                        }}>{`${t('settings.network.reportUrlRendered')}: ${reportRenderedPreviewUrl}`}</a>
                      </div>
                    </div>
                  </div>}

                  <div className="settings-row" style={{ animation: 'fadeUp 0.3s ease both' }}>
                    <div className="row-label">
                      <div className="row-title">{t('settings.network.firewallHintTitle')}</div>
                      <div className="row-desc">{t('settings.network.firewallHint')}</div>
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="settings-group">
              <div className="settings-row">
                <div className="row-title">{t('settings.network.proxyTitle')}</div>
                <button type="button" className="btn btn-secondary" onClick={() => openProxyManagement({ section: 'global' })}>
                  {t('codex.proxy.management')}
                </button>
              </div>
            </div>

            {needsRestart && (
              <div style={{ 
                display: 'flex', 
                alignItems: 'center', 
                gap: '8px', 
                padding: '12px 16px',
                marginTop: '12px',
                background: 'rgba(245, 158, 11, 0.1)',
                borderRadius: '8px',
                color: 'var(--warning, #f59e0b)',
                fontSize: '14px'
              }}>
                <AlertCircle size={18} />
                {t('settings.network.restartRequired')}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '12px' }}>
                <button 
                  className="btn btn-primary" 
                  onClick={handleSaveNetworkConfig}
                  disabled={networkSaving}
                >
                    <Save size={16} /> {networkSaving ? t('common.saving') : t('settings.saveSettings')}
                </button>
            </div>
          </>
        )}

        {/* === About Tab === */}
        {activeTab === 'about' && (
          <div className="about-container" style={{ maxWidth: '100%' }}>
            <SettingsAboutShowcase
              appVersion={appVersion}
              showUnlockFireworks={showUnlockFireworks}
              updateCheckMessage={updateCheckMessage}
              updateChecking={updateChecking}
              onCheckUpdate={handleCheckUpdate}
              onAvatarTap={handleAboutAvatarTap}
            />

            <SettingsDesktopCliSection />
          </div>
        )}
        </div>
      </div>
      {menuBarQuotaModalOpen && (
        <div className="modal-overlay">
          <div
            className="modal settings-menu-bar-quota-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <h2>
                {t('settings.general.menuBarQuotaModalTitle', 'Hạn mức thanh menu')}
              </h2>
              <button
                type="button"
                className="modal-close"
                onClick={handleCloseMenuBarQuotaModal}
                aria-label={t('common.close', 'Đóng')}
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <p className="settings-menu-bar-quota-modal-desc">
                {t(
                  'settings.general.menuBarQuotaModalDesc',
                  'Theo tài khoản hiện tại của nền tảng đã chọn và hiển thị các kỳ hạn mức có sẵn. Hạn mức còn lại thấp nhất quyết định màu. Tài khoản Codex API Service / API Key luôn hiển thị nhãn API.'
                )}
              </p>
              <div className="settings-menu-bar-quota-modal-field">
                <span className="settings-menu-bar-quota-modal-label">
                  {t('settings.general.menuBarQuotaPlatform', 'Nền tảng tài khoản')}
                </span>
                <p className="settings-menu-bar-quota-modal-field-desc">
                  {t(
                    'settings.general.menuBarQuotaPlatformDesc',
                    'Dùng tài khoản đang dùng của nền tảng đó; cập nhật sau làm mới hoặc chuyển'
                  )}
                </p>
                <SingleSelectDropdown
                  className="settings-dropdown settings-menu-bar-quota-modal-select"
                  value={menuBarQuotaDraftPlatform}
                  options={menuBarQuotaPlatformOptions.map((option) => ({
                    value: option.value,
                    label: option.label,
                  }))}
                  onChange={(nextValue) =>
                    setMenuBarQuotaDraftPlatform(nextValue as MenuBarQuotaPlatform)
                  }
                  ariaLabel={t('settings.general.menuBarQuotaPlatform', 'Nền tảng tài khoản')}
                />
              </div>
              <div className="settings-menu-bar-quota-modal-field">
                <span className="settings-menu-bar-quota-modal-label">
                  {t('settings.general.menuBarQuotaLayout', 'Bố cục hạn mức')}
                </span>
                <p className="settings-menu-bar-quota-modal-field-desc">
                  {t(
                    'settings.general.menuBarQuotaLayoutDesc',
                    'Một dòng ngang dùng chữ lớn hơn. Hai dòng gọn hiển thị đồng thời hạn mức còn lại của cả hai kỳ và tiết kiệm không gian thanh menu. Khi chỉ có một kỳ, bố cục trở về một dòng ngang.'
                  )}
                </p>
                <SingleSelectDropdown
                  className="settings-dropdown settings-menu-bar-quota-modal-select"
                  value={menuBarQuotaDraftLayout}
                  options={[
                    { value: 'horizontal', label: t('settings.general.menuBarQuotaLayoutHorizontal', 'Một dòng ngang') },
                    { value: 'stacked', label: t('settings.general.menuBarQuotaLayoutStacked', 'Hai dòng gọn') },
                  ]}
                  onChange={(value) => setMenuBarQuotaDraftLayout(value === 'stacked' ? 'stacked' : 'horizontal')}
                  ariaLabel={t('settings.general.menuBarQuotaLayout', 'Bố cục hạn mức')}
                />
                <div className="settings-menu-bar-quota-previews">
                  {(['horizontal', 'stacked'] as const).map((layout) => (
                    <label
                      key={layout}
                      className={`settings-menu-bar-quota-preview${menuBarQuotaDraftLayout === layout ? ' is-selected' : ''}`}
                    >
                      <input
                        type="radio"
                        name="menu-bar-quota-layout"
                        value={layout}
                        checked={menuBarQuotaDraftLayout === layout}
                        onChange={() => setMenuBarQuotaDraftLayout(layout)}
                        aria-label={layout === 'horizontal'
                          ? t('settings.general.menuBarQuotaLayoutHorizontal', 'Một dòng ngang')
                          : t('settings.general.menuBarQuotaLayoutStacked', 'Hai dòng gọn')}
                      />
                      <div className="settings-menu-bar-quota-preview-bar" aria-hidden="true">
                        <span className="settings-menu-bar-quota-preview-icon" />
                        <span className={`settings-menu-bar-quota-preview-values ${layout}`}>
                          <span className="settings-menu-bar-quota-preview-window"><span>5h</span> <span>36%</span></span>
                          {layout === 'horizontal' && <span> · </span>}
                          <span className="settings-menu-bar-quota-preview-window"><span>{t('codex.localAccess.quotaPool.weeklyShort', 'Tuần')}</span> <span>64%</span></span>
                        </span>
                      </div>
                    </label>
                  ))}
                </div>
                <p className="settings-menu-bar-quota-modal-field-desc">
                  {t('settings.general.menuBarQuotaLayoutPreview', 'Minh họa bố cục với hạn mức ví dụ')}
                </p>
              </div>
              {menuBarQuotaDraftPlatform === 'antigravity' && (
                <div className="settings-menu-bar-quota-modal-field">
                  <span className="settings-menu-bar-quota-modal-label">
                    {t('settings.general.menuBarAntigravityMetric')}
                  </span>
                  <AntigravityMenuBarQuotaSelect
                    accounts={menuBarAntigravityAccounts}
                    value={menuBarAntigravityMetricDraft}
                    onChange={setMenuBarAntigravityMetricDraft}
                  />
                </div>
              )}
              <div className="settings-menu-bar-quota-modal-field">
                <span className="settings-menu-bar-quota-modal-label">
                  {t('settings.general.menuBarAccountPrefix', '4 ký tự đầu email')}
                </span>
                <p className="settings-menu-bar-quota-modal-field-desc">
                  {t(
                    'settings.general.menuBarAccountPrefixDesc',
                    'Chỉ tài khoản thường: tắt sẽ ẩn tiền tố email. Dịch vụ API Codex / API Key vẫn hiện nhãn API'
                  )}
                </p>
                <SingleSelectDropdown
                  className="settings-dropdown settings-menu-bar-quota-modal-select"
                  value={menuBarQuotaDraftShowPrefix ? 'true' : 'false'}
                  options={[
                    { value: 'true', label: t('common.enable', 'Bật') },
                    { value: 'false', label: t('common.disable', 'Tắt') },
                  ]}
                  onChange={(nextValue) => setMenuBarQuotaDraftShowPrefix(nextValue === 'true')}
                  ariaLabel={t('settings.general.menuBarAccountPrefix', '4 ký tự đầu email')}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleCloseMenuBarQuotaModal}
              >
                {t('common.cancel', 'Hủy')}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleConfirmMenuBarQuotaModal}
              >
                {menuBarQuotaModalMode === 'enable'
                  ? t('settings.general.menuBarQuotaConfirmEnable', 'Bật')
                  : t('common.save', 'Lưu')}
              </button>
            </div>
          </div>
        </div>
      )}
      {releaseHistoryOpen && (
        <div className="modal-overlay">
          <div className="modal settings-release-history-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <h2>{t('settings.about.releaseHistoryTitle', 'Ghi chú phát hành')}</h2>
              <button
                className="modal-close"
                onClick={handleCloseReleaseHistory}
                aria-label={t('common.close', 'Đóng')}
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body settings-release-history-body">
              {releaseHistoryLoading && (
                <div className="settings-release-history-state">
                  <RefreshCw size={14} className="spin" />
                  <span>{t('settings.about.releaseHistoryLoading', 'Đang tải ghi chú phát hành...')}</span>
                </div>
              )}
              {!releaseHistoryLoading && releaseHistoryError && (
                <div className="settings-release-history-state settings-release-history-state-error">
                  {t('settings.about.releaseHistoryLoadFailed', 'Không tải được: {{error}}', {
                    error: releaseHistoryError,
                  })}
                </div>
              )}
              {!releaseHistoryLoading && !releaseHistoryError && releaseHistoryItems.length === 0 && (
                <div className="settings-release-history-state">
                  {t('settings.about.releaseHistoryEmpty', 'Chưa có ghi chú phát hành')}
                </div>
              )}
              {!releaseHistoryLoading &&
                !releaseHistoryError &&
                releaseHistoryItems.map((item) => (
                  <article
                    key={`${item.version}-${item.date || 'unknown'}`}
                    className="settings-release-history-item"
                  >
                    <div className="settings-release-history-item-head">
                      <span className="settings-release-history-version">V{item.version}</span>
                      <div className="settings-release-history-item-meta">
                        {item.date ? (
                          <span className="settings-release-history-date">{item.date}</span>
                        ) : null}
                      </div>
                    </div>
                    <div className="settings-release-history-sections">
                      {releaseHistorySections.map((section) => {
                        const lines = item[section.key];
                        if (!Array.isArray(lines) || lines.length === 0) {
                          return null;
                        }
                        return (
                          <section key={`${item.version}-${section.key}`} className="settings-release-history-section">
                            <h3>{section.label}</h3>
                            <ul>
                              {lines.map((line, index) => (
                                <li key={`${item.version}-${section.key}-${index}`}>
                                  {renderReleaseHistoryLine(line)}
                                </li>
                              ))}
                            </ul>
                          </section>
                        );
                      })}
                    </div>
                  </article>
                ))}
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={handleCloseReleaseHistory}>
                {t('common.close', 'Đóng')}
              </button>
            </div>
          </div>
        </div>
      )}
      {showUnlockFireworks && !reducedMotionEnabled && (
        <UnlockFireworksOverlay />
      )}
    </main>
  );
}
