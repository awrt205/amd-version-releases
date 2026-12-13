import { HelpCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { openPageHandbook } from '../data/pageHandbooks';

interface ManualHelpIconButtonProps {
  className: string;
  onClick?: () => void;
  iconSize?: number;
  handbookId?: string;
  tabId?: string;
  tooltip?: string;
}

function openManualPage() {
  window.dispatchEvent(new CustomEvent('app-request-navigate', { detail: 'manual' }));
}

export function ManualHelpIconButton({
  className,
  onClick,
  iconSize = 16,
  handbookId,
  tabId,
  tooltip,
}: ManualHelpIconButtonProps) {
  const { t, i18n } = useTranslation();
  const isEn = (i18n.language || 'vi').toLowerCase().startsWith('en');
  const defaultTip = handbookId
    ? isEn
      ? 'Open detailed handbook for this page'
      : 'Mở Sổ tay hướng dẫn chi tiết cho mục này'
    : t('manual.navTitle', 'Sổ tay sử dụng');
  const label = tooltip || defaultTip;

  const handleClick = () => {
    if (handbookId) {
      openPageHandbook(handbookId, tabId);
      return;
    }
    if (onClick) {
      onClick();
      return;
    }
    openManualPage();
  };

  return (
    <button
      type="button"
      className={className}
      onClick={handleClick}
      title={label}
      data-amd-tip={label}
      aria-label={label}
    >
      <HelpCircle size={iconSize} />
    </button>
  );
}
