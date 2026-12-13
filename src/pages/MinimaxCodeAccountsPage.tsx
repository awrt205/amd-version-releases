import { useMemo, useState } from 'react';
import { MiniMaxCodeQuota } from '../components/minimax/MiniMaxCodeQuota';
import { PlatformOverviewTabsHeader, PlatformOverviewTab } from '../components/platform/PlatformOverviewTabsHeader';
import { MinimaxCodeInstancesContent } from './MinimaxCodeInstancesPage';
import { useMinimaxCodeAccountStore } from '../stores/useMinimaxCodeAccountStore';
import * as minimaxCodeService from '../services/minimaxCodeService';
import {
  MinimaxCodeAccount,
  getMinimaxCodeAccountDisplayEmail,
  getMinimaxCodePlanBadge,
  getMinimaxCodeUsage,
} from '../types/minimaxCode';
import { getMiniMaxCodeQuotaGroups, hasMiniMaxCodeQuotaData } from '../utils/minimaxCode/parser';
import { useProviderAccountsPage } from '../hooks/useProviderAccountsPage';
import { MinimaxCodeCheckinModal } from '../components/codebuddy-suite/CodebuddySuiteCheckinModal';
import { CodebuddySuiteAccountsSharedView, type CodebuddySuiteAccountsPlatformConfig } from '../components/codebuddy-suite/CodebuddySuiteAccountsSharedView';
import { compareCurrentAccountFirst } from '../utils/currentAccountSort';
import { isInternationalMinimaxCodeAccount } from '../utils/proxyManagementNavigation';

const MINIMAX_CODE_FLOW_NOTICE_COLLAPSED_KEY = 'agtools.minimaxcode.flow_notice_collapsed';

const minimaxCodePlatformConfig: CodebuddySuiteAccountsPlatformConfig<MinimaxCodeAccount> = {
  pageClassName: 'minimax-code-accounts-page',
  quickSettingsType: 'minimaxcode',
  canUseAccountProxy: isInternationalMinimaxCodeAccount,
  checkinModalTitleKey: 'minimaxCode.checkin.modalTitle',
  checkinModalTitleDefault: 'Điểm danh hằng ngày',
  searchPlaceholderKey: 'minimaxCode.search',
  searchPlaceholderDefault: 'Tìm tài khoản MiniMax Code...',
  flowNotice: {
    titleKey: 'minimaxCode.flowNotice.title',
    titleDefault: 'Hướng dẫn quản lý tài khoản MiniMax Code (nhấn để mở rộng/thu gọn)',
    descKey: 'minimaxCode.flowNotice.desc',
    descDefault: 'Quản lý đăng nhập cục bộ và chuyển tài khoản MiniMax Code.',
    permissionKey: 'minimaxCode.flowNotice.permission',
    permissionDefault: 'Đọc và ghi tệp đăng nhập chính thức của MiniMax Code; phiên bản mặc định và các phiên bản chạy song song dùng thư mục dữ liệu riêng.',
    networkKey: 'minimaxCode.flowNotice.network',
    networkDefault: 'Chỉ gọi API chính thức của MiniMax để lấy thông tin ủy quyền, tài khoản, gói và điểm; tệp đăng nhập cục bộ không bị tải lên.',
  },
  noAccountsKey: 'minimaxCode.noAccounts',
  noAccountsDefault: 'Chưa có tài khoản MiniMax Code',
  addAccountTitleKey: 'minimaxCode.addAccount',
  addAccountTitleDefault: 'Thêm tài khoản MiniMax Code',
  oauthDescKey: 'minimaxCode.oauthDesc',
  oauthDescDefault: 'Nhấn nút bên dưới để mở trang ủy quyền MiniMax Code trong trình duyệt.',
  oauthFeatureCardClassName: 'minimax-code-oauth-feature-card',
  oauthFeatureTitleKey: 'minimaxCode.oauthFeature.oauth.title',
  oauthFeatureTitleDefault: 'Chỉ ủy quyền thông tin đăng nhập IDE',
  oauthFeatureItem1Key: 'minimaxCode.oauthFeature.oauth.item1',
  oauthFeatureItem1Default: 'Sau khi hoàn tất OAuth trên trình duyệt, bạn có thể thêm tài khoản và dùng để chuyển đổi IDE.',
  oauthFeatureItem2Key: 'minimaxCode.oauthFeature.oauth.item2',
  oauthFeatureItem2Default: 'Số dư điểm',
  oauthFeatureItem3Key: 'minimaxCode.oauthFeature.oauth.item3',
  oauthFeatureItem3Default: 'Điểm đã mua · Điểm tặng',
  oauthUrlInputPlaceholderKey: 'minimaxCode.oauthUrlInputPlaceholder',
  oauthUrlInputPlaceholderDefault: 'Có thể nhập thủ công địa chỉ ủy quyền',
  oauthWaitingKey: 'minimaxCode.oauthWaiting',
  oauthWaitingDefault: 'Đang chờ hoàn tất ủy quyền...',
  tokenDescKey: 'minimaxCode.tokenDesc',
  tokenDescDefault: 'Dán access token của MiniMax Code:',
  importLocalDescKey: 'minimaxCode.import.localDesc',
  importLocalDescDefault: 'Hỗ trợ nhập dữ liệu tài khoản từ ứng dụng MiniMax Code trên máy hoặc tệp JSON.',
  importLocalClientKey: 'minimaxCode.import.localClient',
  importLocalClientDefault: 'Nhập từ MiniMax Code trên máy',
  getDisplayEmail: (account) => getMinimaxCodeAccountDisplayEmail(account),
  getPlanBadge: (account) => getMinimaxCodePlanBadge(account),
  getUsage: getMinimaxCodeUsage,
  getPlanBadgeClass: () => 'free',
  renderQuotaSection: (account, variant) => <MiniMaxCodeQuota account={account} compact={variant === 'table'} />,
  getQuotaGroups: (account, t) => getMiniMaxCodeQuotaGroups(account, t),
  hasQuotaData: (account, groups) => hasMiniMaxCodeQuotaData(account, groups),
  usagePrefix: 'minimaxCode',
  quotaPrefix: 'minimaxCode',
  tableUsageClassName: 'minimax-code-table-usage',
  CheckinModal: MinimaxCodeCheckinModal,
};

export function MinimaxCodeAccountsPage() {
  const [activeTab, setActiveTab] = useState<PlatformOverviewTab>('overview');
  const store = useMinimaxCodeAccountStore();

  const page = useProviderAccountsPage<MinimaxCodeAccount>({
    platformKey: 'MiniMax Code',
    oauthLogPrefix: 'MinimaxCodeOAuth',
    flowNoticeCollapsedKey: MINIMAX_CODE_FLOW_NOTICE_COLLAPSED_KEY,
    exportFilePrefix: 'minimax_code_accounts',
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
      startLogin: () => minimaxCodeService.startMinimaxCodeOAuthLogin(),
      completeLogin: minimaxCodeService.completeMinimaxCodeOAuthLogin,
      cancelLogin: minimaxCodeService.cancelMinimaxCodeOAuthLogin,
    },
    dataService: {
      importFromJson: minimaxCodeService.importMinimaxCodeFromJson,
      importFromLocal: minimaxCodeService.importMinimaxCodeFromLocal,
      addWithToken: minimaxCodeService.addMinimaxCodeAccountWithToken,
      exportAccounts: minimaxCodeService.exportMinimaxCodeAccounts,
      injectToVSCode: minimaxCodeService.injectMinimaxCodeToClient,
      openWebview: undefined,
    },
    getDisplayEmail: (account) => getMinimaxCodeAccountDisplayEmail(account),
  });

  const accountsForInstances = useMemo(
    () =>
      [...store.accounts].sort((a, b) => {
        const currentFirstDiff = compareCurrentAccountFirst(a.id, b.id, store.currentAccountId);
        if (currentFirstDiff !== 0) {
          return currentFirstDiff;
        }
        const diff = b.created_at - a.created_at;
        return page.sortDirection === 'desc' ? diff : -diff;
      }),
    [page.sortDirection, store.accounts, store.currentAccountId],
  );

  return (
    <div className={`ghcp-accounts-page ${minimaxCodePlatformConfig.pageClassName}`}>
      <PlatformOverviewTabsHeader
        platform="minimaxcode"
        active={activeTab}
        onTabChange={setActiveTab}
        tabs={['overview', 'instances']}
      />
      {activeTab === 'instances' ? (
        <MinimaxCodeInstancesContent accountsForSelect={accountsForInstances} />
      ) : (
        <CodebuddySuiteAccountsSharedView
          accounts={store.accounts}
          loading={store.loading}
          page={page}
          platformConfig={minimaxCodePlatformConfig}
          onRefreshAccounts={() => { store.fetchAccounts(); }}
        />
      )}
    </div>
  );
}
