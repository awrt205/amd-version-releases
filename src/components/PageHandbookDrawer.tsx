import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  BookOpen,
  Compass,
  ExternalLink,
  Layers,
  Lightbulb,
  ListChecks,
  Wrench,
  X,
} from 'lucide-react';
import {
  OPEN_HANDBOOK_EVENT,
  resolvePageHandbook,
  type HandbookAction,
  type HandbookEventDetail,
} from '../data/pageHandbooks';
import type { Page } from '../types/navigation';
import './PageHandbookDrawer.css';

interface PageHandbookDrawerProps {
  onNavigate: (page: Page) => void;
  onOpenPlatformLayout: () => void;
  onOpenFullManual: (focusSectionId?: string) => void;
}

export function PageHandbookDrawer({
  onNavigate,
  onOpenPlatformLayout,
  onOpenFullManual,
}: PageHandbookDrawerProps) {
  const { i18n } = useTranslation();
  const [request, setRequest] = useState<HandbookEventDetail | null>(null);
  const isEn = (i18n.language || 'vi').toLowerCase().startsWith('en');

  useEffect(() => {
    const handleOpen = (event: Event) => {
      const custom = event as CustomEvent<HandbookEventDetail>;
      const handbookId = custom.detail?.handbookId?.trim();
      if (!handbookId) return;
      setRequest({
        handbookId,
        tabId: custom.detail?.tabId,
      });
    };
    window.addEventListener(OPEN_HANDBOOK_EVENT, handleOpen as EventListener);
    return () => {
      window.removeEventListener(OPEN_HANDBOOK_EVENT, handleOpen as EventListener);
    };
  }, []);

  useEffect(() => {
    if (!request) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setRequest(null);
      }
    };
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [request]);

  const entry = useMemo(() => {
    if (!request) return null;
    return resolvePageHandbook(request.handbookId, i18n.language || 'vi', request.tabId);
  }, [request, i18n.language]);

  if (!request || !entry || typeof document === 'undefined') {
    return null;
  }

  const handleAction = (action: HandbookAction) => {
    setRequest(null);
    if (action.kind === 'layout') {
      onOpenPlatformLayout();
      return;
    }
    if (action.page) {
      onNavigate(action.page);
    }
  };

  return createPortal(
    <div
      className="amd-handbook-backdrop"
      role="presentation"
      onClick={() => setRequest(null)}
    >
      <aside
        className="amd-handbook-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="amd-handbook-drawer-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="amd-handbook-header">
          <div className="amd-handbook-header-badge">
            <BookOpen size={15} />
            <span>{isEn ? 'Page Handbook' : 'Sổ tay hướng dẫn mục này'}</span>
          </div>
          <button
            type="button"
            className="amd-handbook-close"
            onClick={() => setRequest(null)}
            title={isEn ? 'Close handbook (Esc)' : 'Đóng sổ tay (Esc)'}
            aria-label={isEn ? 'Close handbook' : 'Đóng sổ tay'}
          >
            <X size={16} />
          </button>
        </header>

        <div className="amd-handbook-hero">
          <h2 id="amd-handbook-drawer-title" className="amd-handbook-title">
            {entry.title}
          </h2>
          <p className="amd-handbook-tagline">{entry.tagline}</p>
        </div>

        <div className="amd-handbook-body">
          <section className="amd-handbook-section">
            <h3 className="amd-handbook-section-title">
              <Compass size={15} />
              <span>{isEn ? 'Purpose & Overview' : 'Mục đích & Tổng quan'}</span>
            </h3>
            <p className="amd-handbook-overview">{entry.overview}</p>
          </section>

          {entry.uiMap.length > 0 && (
            <section className="amd-handbook-section">
              <h3 className="amd-handbook-section-title">
                <Layers size={15} />
                <span>{isEn ? 'Key Areas & Controls' : 'Các khu vực & nút chính trên trang'}</span>
              </h3>
              <div className="amd-handbook-uimap">
                {entry.uiMap.map((area, idx) => (
                  <div key={`${entry.id}-ui-${idx}`} className="amd-handbook-uimap-item">
                    <strong>{area.name}</strong>
                    <p>{area.desc}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {entry.steps.length > 0 && (
            <section className="amd-handbook-section">
              <h3 className="amd-handbook-section-title">
                <ListChecks size={15} />
                <span>{isEn ? 'Step-by-Step Guide' : 'Hướng dẫn thao tác từng bước'}</span>
              </h3>
              <ol className="amd-handbook-steps">
                {entry.steps.map((step, idx) => (
                  <li key={`${entry.id}-step-${idx}`}>
                    <span className="amd-handbook-step-num">{idx + 1}</span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {entry.tips.length > 0 && (
            <section className="amd-handbook-section amd-handbook-section-tips">
              <h3 className="amd-handbook-section-title">
                <Lightbulb size={15} />
                <span>{isEn ? 'Tips & Best Practices' : 'Mẹo hay & Lưu ý quan trọng'}</span>
              </h3>
              <ul className="amd-handbook-list">
                {entry.tips.map((tip, idx) => (
                  <li key={`${entry.id}-tip-${idx}`}>{tip}</li>
                ))}
              </ul>
            </section>
          )}

          {entry.troubleshooting.length > 0 && (
            <section className="amd-handbook-section amd-handbook-section-faq">
              <h3 className="amd-handbook-section-title">
                <Wrench size={15} />
                <span>{isEn ? 'Quick Troubleshooting' : 'Khắc phục lỗi thường gặp'}</span>
              </h3>
              <div className="amd-handbook-faq-list">
                {entry.troubleshooting.map((item, idx) => (
                  <div key={`${entry.id}-faq-${idx}`} className="amd-handbook-faq-item">
                    <div className="amd-handbook-faq-q">
                      <AlertTriangle size={13} />
                      <span>{item.issue}</span>
                    </div>
                    <div className="amd-handbook-faq-a">{item.fix}</div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <footer className="amd-handbook-footer">
          <div className="amd-handbook-footer-links">
            {entry.actions.slice(0, 2).map((action) => (
              <button
                key={action.id}
                type="button"
                className="btn btn-secondary btn-sm"
                title={action.label}
                onClick={() => handleAction(action)}
              >
                <span>{action.label}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            title={
              isEn
                ? 'Open the complete searchable handbook page'
                : 'Mở trang Sổ tay sử dụng đầy đủ cho toàn bộ ứng dụng'
            }
            onClick={() => {
              const targetId = entry.id;
              setRequest(null);
              onOpenFullManual(targetId);
            }}
          >
            <ExternalLink size={14} />
            <span>{isEn ? 'Open Full Manual' : 'Mở toàn bộ Sổ tay'}</span>
          </button>
        </footer>
      </aside>
    </div>,
    document.body,
  );
}
