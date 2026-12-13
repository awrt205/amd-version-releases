import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ManualHelpIconButton } from '../ManualHelpIconButton';

interface Props {
  title: string;
  titleId: string;
  description: string;
  icon: ReactNode;
  onBack: () => void;
  handbookId?: string;
}

/** Shared visual scale for the dedicated tools under Codex's More navigation. */
export function CodexToolPageHeader({ title, titleId, description, icon: _icon, onBack, handbookId = 'codex' }: Props) {
  const { t } = useTranslation();
  return <header className="codex-tool-header">
    <button
      type="button"
      className="btn btn-secondary codex-tool-back"
      title={t('codex.proxy.backToAccounts')}
      onClick={onBack}
    >
      <ArrowLeft size={15} />{t('codex.proxy.backToAccounts')}
    </button>
    <div className="codex-tool-heading">
      <div>
        <div className="page-top-strip-left">
          <h1 id={titleId} className="page-top-strip-label">{title}</h1>
          <ManualHelpIconButton className="platform-header-help" handbookId={handbookId} />
        </div>
        <p>{description}</p>
      </div>
    </div>
    <div className="codex-tool-header-art" aria-hidden="true"><i /><i /><i /><span /></div>
  </header>;
}
