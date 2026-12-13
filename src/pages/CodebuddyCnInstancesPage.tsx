import { useTranslation } from 'react-i18next';
import { PlatformInstancesContent } from '../components/platform/PlatformInstancesContent';
import { useCodebuddyCnInstanceStore } from '../stores/useCodebuddyCnInstanceStore';
import { useCodebuddyCnAccountStore } from '../stores/useCodebuddyCnAccountStore';
import type { CodebuddyCnAccount } from '../types/codebuddy';
import {
  getCodebuddyAccountDisplayEmail,
  getCodebuddyPlanBadge,
  getCodebuddyUsage,
} from '../types/codebuddy';
import { usePlatformRuntimeSupport } from '../hooks/usePlatformRuntimeSupport';
import { DosageNotifyQuotaPreview } from '../components/platform/DosageNotifyQuotaPreview';

interface CodebuddyCnInstancesContentProps {
  accountsForSelect?: CodebuddyCnAccount[];
}

export function CodebuddyCnInstancesContent({
  accountsForSelect,
}: CodebuddyCnInstancesContentProps = {}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language || 'vi';
  const instanceStore = useCodebuddyCnInstanceStore();
  const { accounts: storeAccounts, fetchAccounts } = useCodebuddyCnAccountStore();
  const sourceAccounts = accountsForSelect ?? storeAccounts;
  const isSupportedPlatform = usePlatformRuntimeSupport('desktop');

  const renderCodebuddyCnQuotaPreview = (account: CodebuddyCnAccount) => {
    const usage = getCodebuddyUsage(account);
    return (
      <DosageNotifyQuotaPreview
        usage={usage}
        locale={locale}
        emptyText={t('instances.quota.empty', 'Không có hạn ngạch trong bộ nhớ đệm')}
        normalText={t('codebuddy.usageNormal', 'Bình thường')}
        abnormalText={t('codebuddy.usageAbnormal', 'Bất thường')}
        abnormalDisplay="detail"
      />
    );
  };

  return (
    <PlatformInstancesContent<CodebuddyCnAccount>
      instanceStore={instanceStore}
      accounts={sourceAccounts}
      fetchAccounts={fetchAccounts}
      renderAccountQuotaPreview={renderCodebuddyCnQuotaPreview}
      renderAccountBadge={(account) => {
        const planBadge = getCodebuddyPlanBadge(account);
        const normalizedClass = planBadge.toLowerCase();

        return (
          <div className="badge-group inline-flex items-center gap-1">
            <span className={`tier-badge account-picker-plan ${normalizedClass}`}>{planBadge}</span>
          </div>
        );
      }}
      getAccountSearchText={(account) => `${getCodebuddyAccountDisplayEmail(account)} ${getCodebuddyPlanBadge(account)}`}
      appType="codebuddy_cn"
      isSupported={isSupportedPlatform}
      unsupportedTitleKey="common.shared.instances.unsupported.title"
      unsupportedTitleDefault="Chưa hỗ trợ hệ thống hiện tại"
      unsupportedDescKey="codebuddyCn.instances.unsupported.descPlatform"
      unsupportedDescDefault="Chạy đa phiên bản ứng dụng CodeBuddy CN chỉ hỗ trợ macOS, Windows và Linux."
    />
  );
}
