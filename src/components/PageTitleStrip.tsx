import type { ReactNode } from 'react';
import { ManualHelpIconButton } from './ManualHelpIconButton';

interface PageTitleStripProps {
  title: ReactNode;
  titleId?: string;
  subtitle?: ReactNode;
  handbookId: string;
  tabId?: string;
  badge?: ReactNode;
  rightSlot?: ReactNode;
  className?: string;
}

/**
 * Unified gradient page title strip matching the standard AMD+ page header
 * (`Quản lý tài khoản (?)`) with a contextual handbook trigger on every page.
 */
export function PageTitleStrip({
  title,
  titleId,
  subtitle,
  handbookId,
  tabId,
  badge,
  rightSlot,
  className = '',
}: PageTitleStripProps) {
  return (
    <header className={`amd-unified-page-header${className ? ` ${className}` : ''}`}>
      <div className="page-top-strip amd-unified-page-strip">
        <div className="page-top-strip-left">
          <h1 id={titleId} className="page-top-strip-label">
            {title}
          </h1>
          <ManualHelpIconButton
            className="platform-header-help"
            handbookId={handbookId}
            tabId={tabId}
          />
          {badge}
        </div>
        {rightSlot ? <div className="amd-unified-page-actions">{rightSlot}</div> : null}
      </div>
      {subtitle ? <p className="amd-page-strip-subtitle">{subtitle}</p> : null}
    </header>
  );
}
