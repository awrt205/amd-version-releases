import { OverviewTabsHeader } from '../components/OverviewTabsHeader';
import { CallDetailsPanel } from '../components/CallDetailsPanel';
import { Page } from '../types/navigation';

interface AntigravityCallDetailsPageProps {
  onNavigate?: (page: Page) => void;
}

export function AntigravityCallDetailsPage({ onNavigate }: AntigravityCallDetailsPageProps) {
  return (
    <main className="main-content accounts-page">
      <OverviewTabsHeader
        active="antigravity-call-details"
        onNavigate={onNavigate}
        subtitle="Chi tiết gọi mô hình theo từng bước"
        onOpenManual={() => onNavigate?.('manual')}
      />
      <div style={{ marginTop: 12 }}>
        <CallDetailsPanel platform="antigravity" showPlatformSwitcher />
      </div>
    </main>
  );
}
