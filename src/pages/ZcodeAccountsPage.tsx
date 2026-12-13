import { useEffect, useMemo, useRef, useState } from 'react';
import { Plug, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  PlatformOverviewTabsHeader,
  type PlatformOverviewTab,
} from '../components/platform/PlatformOverviewTabsHeader';
import {
  CodebuddySuiteAccountsSharedView,
  type CodebuddySuiteAccountsPlatformConfig,
} from '../components/codebuddy-suite/CodebuddySuiteAccountsSharedView';
import { useProviderAccountsPage } from '../hooks/useProviderAccountsPage';
import * as zcodeService from '../services/zcodeService';
import * as codexService from '../services/codexService';
import { emitAccountsChanged } from '../utils/accountSyncEvents';
import { useZcodeAccountStore } from '../stores/useZcodeAccountStore';
import {
  getZcodeAccountDisplayEmail,
  getZcodePlanBadge,
  getZcodeQuotaGroups,
  getZcodeUsage,
  hasZcodeQuotaData,
  type ZcodeAccount,
} from '../types/zcode';
import { compareCurrentAccountFirst } from '../utils/currentAccountSort';
import { isInternationalZcodeAccount } from '../utils/proxyManagementNavigation';
import { ZcodeInstancesContent } from './ZcodeInstancesPage';

const FLOW_NOTICE_KEY = 'agtools.zcode.flow_notice_collapsed';

export function ZcodeAccountsPage() {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<PlatformOverviewTab>('overview');
  const [oauthProvider, setOauthProvider] = useState<zcodeService.ZcodeOAuthProvider>('zai');
  const [apiKeyProvider, setApiKeyProvider] = useState<zcodeService.ZcodeApiKeyProvider>('zai');
  const [codexBindingId, setCodexBindingId] = useState<string | null>(null);
  const store = useZcodeAccountStore();

  const page = useProviderAccountsPage<ZcodeAccount>({
    platformKey: 'zcode',
    oauthLogPrefix: 'ZcodeOAuth',
    flowNoticeCollapsedKey: FLOW_NOTICE_KEY,
    exportFilePrefix: 'zcode_accounts',
    oauthTabKeys: ['oauth'],
    store: {
      accounts: store.accounts,
      currentAccountId: store.currentAccountId,
      loading: store.loading,
      error: store.error,
      fetchAccounts: store.fetchAccounts,
      fetchCurrentAccountId: store.fetchCurrentAccountId,
      deleteAccounts: store.deleteAccounts,
      refreshToken: store.refreshToken,
      refreshAllTokens: store.refreshAllTokens,
      setCurrentAccountId: store.setCurrentAccountId,
      updateAccountTags: store.updateAccountTags,
    },
    oauthService: {
      startLogin: () => zcodeService.startZcodeOAuthLogin(oauthProvider),
      completeLogin: zcodeService.completeZcodeOAuthLogin,
      cancelLogin: zcodeService.cancelZcodeOAuthLogin,
      submitCallbackUrl: zcodeService.submitZcodeOAuthCallbackUrl,
      openAuthUrl: zcodeService.openZcodeOAuthWindow,
    },
    dataService: {
      importFromJson: zcodeService.importZcodeFromJson,
      importFromFile: zcodeService.importZcodeFromFile,
      importFromLocal: zcodeService.importZcodeFromLocal,
      addWithToken: (apiKey) => zcodeService.importZcodeApiKey(apiKey, apiKeyProvider),
      exportAccounts: zcodeService.exportZcodeAccounts,
      injectToVSCode: zcodeService.injectZcodeAccount,
    },
    getDisplayEmail: getZcodeAccountDisplayEmail,
    resolveOauthSuccessMessage: () => t('zcode.oauth.success', 'Đăng nhập OAuth ZCode thành công'),
  });

  const previousOauthProviderRef = useRef(oauthProvider);
  useEffect(() => {
    if (previousOauthProviderRef.current === oauthProvider) return;
    previousOauthProviderRef.current = oauthProvider;
    if (page.showAddModal && page.addTab === 'oauth') {
      page.handleRetryOauth();
    }
  }, [oauthProvider, page.addTab, page.handleRetryOauth, page.showAddModal]);

  const accountsForInstances = useMemo(
    () =>
      [...store.accounts].sort((left, right) => {
        const current = compareCurrentAccountFirst(left.id, right.id, store.currentAccountId);
        if (current !== 0) return current;
        const diff = right.created_at - left.created_at;
        return page.sortDirection === 'desc' ? diff : -diff;
      }),
    [page.sortDirection, store.accounts, store.currentAccountId],
  );

  const handleExposeToCodex = async (account: ZcodeAccount) => {
    if ((account.auth_mode !== 'api_key' && account.auth_mode !== 'oauth') || codexBindingId) return;
    setCodexBindingId(account.id);
    try {
      await codexService.addCodexAccountFromZcode(account.id);
      await emitAccountsChanged({ platformId: 'codex', reason: 'import' });
      page.setMessage({
        text: t('common.shared.exposeToCodex.success', 'Đã kết nối với Codex'),
        tone: 'success',
      });
    } catch (error) {
      const reason = String(error).replace(/^Error:\s*/, '');
      const messages: Record<string, string> = {
        ZCODE_START_PLAN_REQUIRED: t('zcode.exposeToCodex.startPlan'),
        ZCODE_BIGMODEL_PROJECT_API_KEY_REQUIRED: t('zcode.exposeToCodex.projectKey'),
        ZCODE_OAUTH_REAUTH_REQUIRED: t('zcode.exposeToCodex.signIn'),
      };
      page.setMessage({
        text: t('common.shared.exposeToCodex.failed', 'Không thể kết nối với Codex: {{error}}', {
          error: messages[reason] ?? reason,
        }),
        tone: 'error',
      });
    } finally {
      setCodexBindingId(null);
    }
  };

  const platformConfig: CodebuddySuiteAccountsPlatformConfig<ZcodeAccount> = {
    pageClassName: 'zcode-accounts-page',
    quickSettingsType: 'zcode',
    canUseAccountProxy: isInternationalZcodeAccount,
    searchPlaceholderKey: 'zcode.search',
    searchPlaceholderDefault: 'Tìm tài khoản ZCode...',
    flowNotice: {
      titleKey: 'zcode.flowNotice.title',
      titleDefault: 'Hướng dẫn quản lý tài khoản ZCode',
      descKey: 'zcode.flowNotice.desc',
      descDefault: 'Amdpit quản lý thông tin xác thực OAuth và API Key theo định dạng chính thức của ZCode, phục vụ chuyển tài khoản thực tế và gắn kết phiên bản.',
      permissionKey: 'zcode.flowNotice.permission',
      permissionDefault: 'Phạm vi cục bộ: ~/.zcode/v2/credentials.json, config.json, setting.json và thư mục phiên bản được quản lý.',
      networkKey: 'zcode.flowNotice.network',
      networkDefault: 'Phạm vi mạng: Các API OAuth, thông tin người dùng, gói đăng ký và hạn mức; không tải tài khoản lên dịch vụ Amdpit.',
    },
    noAccountsKey: 'zcode.empty',
    noAccountsDefault: 'Chưa có tài khoản ZCode',
    addAccountTitleKey: 'zcode.addAccount',
    addAccountTitleDefault: 'Thêm tài khoản ZCode',
    oauthDescKey: 'zcode.oauth.desc',
    oauthDescDefault: 'Sau khi đóng ZCode, hoàn tất đăng nhập trong cửa sổ ủy quyền Amdpit; callback sẽ do Amdpit tiếp nhận trực tiếp.',
    oauthFeatureCardClassName: 'zcode-oauth-feature-card',
    oauthFeatureTitleKey: 'zcode.oauth.title',
    oauthFeatureTitleDefault: 'ZCode OAuth',
    oauthFeatureItem1Key: 'zcode.oauth.item1',
    oauthFeatureItem1Default: 'Hỗ trợ đăng nhập chính thức Z.ai và BigModel.',
    oauthFeatureItem2Key: 'zcode.oauth.item2',
    oauthFeatureItem2Default: 'Sau khi ủy quyền sẽ tự động lưu tài khoản và làm mới hạn mức gói và mô hình.',
    oauthFeatureItem3Key: 'zcode.oauth.item3',
    oauthFeatureItem3Default: 'Tài khoản có thể dùng để chuyển đổi trên ứng dụng mặc định và gắn kết các phiên bản chạy song song.',
    oauthUrlInputPlaceholderKey: 'zcode.oauth.urlPlaceholder',
    oauthUrlInputPlaceholderDefault: 'Địa chỉ ủy quyền ZCode OAuth',
    oauthWaitingKey: 'zcode.oauth.waiting',
    oauthWaitingDefault: 'Đang chờ callback ZCode OAuth...',
    oauthOpenButtonKey: 'zcode.oauth.openWindow',
    oauthOpenButtonDefault: 'Mở cửa sổ ủy quyền',
    showOauthIncognitoOpenButton: true,
    tokenTabLabelKey: 'zcode.apiKey.tab',
    tokenTabLabelDefault: 'API Key',
    tokenDescKey: 'zcode.apiKey.desc',
    tokenDescDefault: 'Thêm Z.ai hoặc BigModel API Key được ZCode hỗ trợ chính thức. Khi chuyển tài khoản và chạy đa phiên bản sẽ ghi vào config.json tương ứng.',
    tokenInputPlaceholderKey: 'zcode.apiKey.placeholder',
    tokenInputPlaceholderDefault: 'Dán API Key',
    tokenSubmitLabelKey: 'zcode.apiKey.add',
    tokenSubmitLabelDefault: 'Thêm API Key',
    tokenInputSecret: true,
    importLocalDescKey: 'zcode.import.localDesc',
    importLocalDescDefault: 'Nhập tài khoản từ thông tin xác thực mã hóa của ZCode trên máy hoặc tệp JSON.',
    importLocalClientKey: 'zcode.import.localClient',
    importLocalClientDefault: 'Nhập từ ZCode trên máy',
    getDisplayEmail: getZcodeAccountDisplayEmail,
    getPlanBadge: getZcodePlanBadge,
    getSearchText: (account) =>
      [
        getZcodeAccountDisplayEmail(account),
        account.display_name,
        account.user_id,
        account.provider,
        getZcodePlanBadge(account),
      ]
        .filter(Boolean)
        .join(' '),
    getUsage: getZcodeUsage,
    getQuotaGroups: getZcodeQuotaGroups,
    hasQuotaData: (account) => hasZcodeQuotaData(account),
    renderCardActionExtra: (account) => account.auth_mode === 'api_key' || account.auth_mode === 'oauth' ? (
      <button
        type="button"
        className="card-action-btn"
        disabled={codexBindingId !== null}
        aria-busy={codexBindingId === account.id}
        aria-label={t('common.shared.exposeToCodex.action', 'Kết nối với Codex')}
        title={t('zcode.exposeToCodex.title', 'Kết nối qua cổng Native Rust mà không sao chép khóa API hoặc token OAuth của ZCode vào cấu hình Codex')}
        onClick={() => { void handleExposeToCodex(account); }}
      >
        {codexBindingId === account.id
          ? <RefreshCw size={14} className="loading-spinner" aria-hidden="true" />
          : <Plug size={14} aria-hidden="true" />}
      </button>
    ) : null,
    usagePrefix: 'zcode',
    quotaPrefix: 'zcode',
    tableUsageClassName: 'zcode-table-usage',
    showMfaQuickCode: false,
    tokenControl: (
      <div className="zcode-oauth-provider-control" role="group" aria-label={t('zcode.apiKey.provider', 'Dịch vụ Khóa API')}>
        <button
          type="button"
          className={`btn btn-secondary ${apiKeyProvider === 'zai' ? 'active' : ''}`}
          aria-pressed={apiKeyProvider === 'zai'}
          onClick={() => setApiKeyProvider('zai')}
        >
          Z.ai
        </button>
        <button
          type="button"
          className={`btn btn-secondary ${apiKeyProvider === 'bigmodel' ? 'active' : ''}`}
          aria-pressed={apiKeyProvider === 'bigmodel'}
          onClick={() => setApiKeyProvider('bigmodel')}
        >
          BigModel
        </button>
      </div>
    ),
    oauthProviderControl: (
      <div className="zcode-oauth-provider-control" role="group" aria-label={t('zcode.oauth.provider', 'Dịch vụ đăng nhập')}>
        <button
          type="button"
          className={`btn btn-secondary ${oauthProvider === 'zai' ? 'active' : ''}`}
          aria-pressed={oauthProvider === 'zai'}
          onClick={() => setOauthProvider('zai')}
        >
          Z.ai
        </button>
        <button
          type="button"
          className={`btn btn-secondary ${oauthProvider === 'bigmodel' ? 'active' : ''}`}
          aria-pressed={oauthProvider === 'bigmodel'}
          onClick={() => setOauthProvider('bigmodel')}
        >
          BigModel
        </button>
      </div>
    ),
  };

  return (
    <div className="ghcp-accounts-page zcode-accounts-page">
      <PlatformOverviewTabsHeader platform="zcode" active={activeTab} onTabChange={setActiveTab} />
      {activeTab === 'instances' ? (
        <ZcodeInstancesContent accountsForSelect={accountsForInstances} />
      ) : (
        <CodebuddySuiteAccountsSharedView
          accounts={store.accounts}
          loading={store.loading}
          page={page}
          platformConfig={platformConfig}
          onRefreshAccounts={() => void store.fetchAccounts()}
        />
      )}
    </div>
  );
}
