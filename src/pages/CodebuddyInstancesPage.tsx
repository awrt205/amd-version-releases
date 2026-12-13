import { useTranslation } from 'react-i18next';
import { PlatformInstancesContent } from '../components/platform/PlatformInstancesContent';
import { useCodebuddyInstanceStore } from '../stores/useCodebuddyInstanceStore';
import { useCodebuddyAccountStore } from '../stores/useCodebuddyAccountStore';
import type { CodebuddyAccount } from '../types/codebuddy';
import {
  getCodebuddyAccountDisplayEmail,
  getCodebuddyPlanBadge,
  getCodebuddyUsage,
} from '../types/codebuddy';
import { usePlatformRuntimeSupport } from '../hooks/usePlatformRuntimeSupport';
import { DosageNotifyQuotaPreview } from '../components/platform/DosageNotifyQuotaPreview';

interface CodebuddyInstancesContentProps {
  accountsForSelect?: CodebuddyAccount[];
}

export function CodebuddyInstancesContent({
  accountsForSelect,
}: CodebuddyInstancesContentProps = {}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language || 'vi';
  const instanceStore = useCodebuddyInstanceStore();
  const { accounts: storeAccounts, fetchAccounts } = useCodebuddyAccountStore();
  const sourceAccounts = accountsForSelect ?? storeAccounts;
  const isSupportedPlatform = usePlatformRuntimeSupport('desktop');

  const renderCodebuddyQuotaPreview = (account: CodebuddyAccount) => {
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
    <PlatformInstancesContent<CodebuddyAccount>
      instanceStore={instanceStore}
      accounts={sourceAccounts}
      fetchAccounts={fetchAccounts}
      renderAccountQuotaPreview={renderCodebuddyQuotaPreview}
      renderAccountBadge={(account) => {
        const planBadge = getCodebuddyPlanBadge(account);
        const normalizedClass = planBadge.toLowerCase();
        return <span className={`tier-badge account-picker-plan ${normalizedClass}`}>{planBadge}</span>;
      }}
      getAccountSearchText={(account) => `${getCodebuddyAccountDisplayEmail(account)} ${getCodebuddyPlanBadge(account)}`}
      appType="codebuddy"
      isSupported={isSupportedPlatform}
      unsupportedTitleKey="common.shared.instances.unsupported.title"
      unsupportedTitleDefault="Chưa hỗ trợ hệ thống hiện tại"
      unsupportedDescKey="codebuddy.instances.unsupported.descPlatform"
      unsupportedDescDefault="Chạy đa phiên bản ứng dụng CodeBuddy chỉ hỗ trợ macOS, Windows và Linux."
    />
  );
}
