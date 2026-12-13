import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  BarChart3,
  BookOpen,
  ChevronDown,
  Compass,
  FileCode2,
  Globe2,
  KeyRound,
  Layers,
  LayoutGrid,
  Lightbulb,
  Puzzle,
  Rocket,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import {
  getAllPageHandbooks,
  normalizeHandbookSearch,
  type HandbookAction,
  type HandbookCategory,
} from '../data/pageHandbooks';
import { PageTitleStrip } from '../components/PageTitleStrip';
import { MuseIcon } from '../components/icons/MuseIcon';
import { QwenIcon } from '../components/icons/QwenIcon';
import type { Page } from '../types/navigation';

interface ManualPageProps {
  onNavigate: (page: Page) => void;
  onOpenPlatformLayout: () => void;
  focusSectionId?: string | null;
  onConsumeFocusSection?: () => void;
}

function getSectionIcon(id: string): ReactNode {
  switch (id) {
    case 'quick-start':
      return <Rocket size={18} />;
    case 'dashboard':
      return <Compass size={18} />;
    case 'overview':
    case 'antigravity-ui-upgrade':
      return <Sparkles size={18} />;
    case 'antigravity-usage':
      return <BarChart3 size={18} />;
    case 'antigravity-call-details':
      return <Activity size={18} />;
    case 'instances':
      return <LayoutGrid size={18} />;
    case 'wakeup':
      return <Rocket size={18} />;
    case 'verification':
    case '2fa':
      return <ShieldCheck size={18} />;
    case 'codex-api-service':
    case 'free-claude':
      return <Server size={18} />;
    case 'muse':
      return <MuseIcon size={18} />;
    case 'qwen':
      return <QwenIcon size={18} />;
    case 'proxy-management':
      return <Globe2 size={18} />;
    case 'handoff-mesh':
      return <ArrowRightLeft size={18} />;
    case 'skills-plugins':
      return <Puzzle size={18} />;
    case 'jailbreaks':
      return <FileCode2 size={18} />;
    case 'api-relay':
      return <KeyRound size={18} />;
    case 'settings':
      return <Settings size={18} />;
    case 'data-and-privacy':
      return <Lightbulb size={18} />;
    default:
      return <BookOpen size={18} />;
  }
}

export function ManualPage({
  onNavigate,
  onOpenPlatformLayout,
  focusSectionId,
  onConsumeFocusSection,
}: ManualPageProps) {
  const { t, i18n } = useTranslation();
  const isEn = (i18n.language || 'vi').toLowerCase().startsWith('en');
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | HandbookCategory>('all');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(['quick-start', 'dashboard', 'overview']),
  );

  const sections = useMemo(
    () => getAllPageHandbooks(i18n.language || 'vi'),
    [i18n.language],
  );

  useEffect(() => {
    if (!focusSectionId) return;
    setSelectedCategory('all');
    setQuery('');
    setExpandedIds((prev) => {
      const next = new Set(prev);
      next.add(focusSectionId);
      return next;
    });
    const rafId = window.requestAnimationFrame(() => {
      const targetEl = document.getElementById(`manual-section-${focusSectionId}`);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      onConsumeFocusSection?.();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [focusSectionId, onConsumeFocusSection]);

  const categoryTabs: Array<{ id: 'all' | HandbookCategory; label: string }> = useMemo(
    () => [
      { id: 'all', label: isEn ? 'All Topics' : 'Tất cả mục' },
      { id: 'getting-started', label: isEn ? 'Getting Started' : 'Bắt đầu nhanh' },
      { id: 'accounts', label: isEn ? 'AI Accounts' : 'Quản lý tài khoản' },
      { id: 'tools', label: isEn ? 'Advanced Tools' : 'Công cụ nâng cao' },
      { id: 'system', label: isEn ? 'System & Data' : 'Hệ thống & Dữ liệu' },
    ],
    [isEn],
  );

  const normalizedQuery = normalizeHandbookSearch(query);

  const filteredSections = useMemo(() => {
    return sections.filter((section) => {
      if (selectedCategory !== 'all' && section.category !== selectedCategory) {
        return false;
      }
      if (!normalizedQuery) return true;
      const payload = normalizeHandbookSearch(
        [
          section.title,
          section.tagline,
          section.overview,
          ...section.uiMap.map((a) => `${a.name} ${a.desc}`),
          ...section.steps,
          ...section.tips,
          ...section.troubleshooting.map((f) => `${f.issue} ${f.fix}`),
          ...section.keywords,
        ].join(' '),
      );
      return payload.includes(normalizedQuery);
    });
  }, [normalizedQuery, sections, selectedCategory]);

  const filteredIds = useMemo(
    () => filteredSections.map((section) => section.id),
    [filteredSections],
  );
  const allExpanded =
    filteredIds.length > 0 && filteredIds.every((id) => expandedIds.has(id));

  const toggleSection = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleToggleAll = () => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (allExpanded) {
        filteredIds.forEach((id) => next.delete(id));
      } else {
        filteredIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const handleAction = (action: HandbookAction) => {
    if (action.kind === 'layout') {
      onOpenPlatformLayout();
      return;
    }
    if (action.page) {
      onNavigate(action.page);
    }
  };

  return (
    <main className="main-content manual-page">
      <PageTitleStrip
        title={t('manual.title', 'Sổ tay sử dụng')}
        subtitle={t(
          'manual.subtitle',
          'Hướng dẫn chi tiết cho từng trang và từng tính năng trong AMD+: hiểu rõ mục đích, bản đồ nút bấm và thao tác từng bước.',
        )}
        handbookId="quick-start"
      />

      <section className="manual-toolbar">
        <div className="manual-search">
          <Search size={16} className="manual-search-icon" />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t(
              'manual.searchPlaceholder',
              'Tìm theo tên trang, tính năng hoặc từ khóa (vd: proxy, handoff, 2fa, thú cưng, instance...)',
            )}
            aria-label={t('manual.searchAria', 'Tìm trong sổ tay')}
          />
          {query && (
            <button
              type="button"
              className="manual-search-clear"
              onClick={() => setQuery('')}
              title={isEn ? 'Clear search' : 'Xóa từ khóa tìm kiếm'}
              aria-label={isEn ? 'Clear search' : 'Xóa từ khóa tìm kiếm'}
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="manual-toolbar-actions">
          <span className="manual-count">
            {t('manual.resultCount', {
              count: filteredSections.length,
              defaultValue: 'Tổng {{count}} mục',
            })}
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleToggleAll}
            disabled={filteredIds.length === 0}
            title={
              allExpanded
                ? t('manual.actions.collapseAll', 'Thu gọn tất cả')
                : t('manual.actions.expandAll', 'Mở rộng tất cả')
            }
          >
            {allExpanded
              ? t('manual.actions.collapseAll', 'Thu gọn tất cả')
              : t('manual.actions.expandAll', 'Mở rộng tất cả')}
          </button>
        </div>
      </section>

      <div className="manual-category-bar" role="tablist" aria-label={isEn ? 'Handbook categories' : 'Nhóm chủ đề sổ tay'}>
        {categoryTabs.map((cat) => {
          const count =
            cat.id === 'all'
              ? sections.length
              : sections.filter((s) => s.category === cat.id).length;
          const isActive = selectedCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`manual-category-pill${isActive ? ' active' : ''}`}
              title={`${cat.label} (${count})`}
              onClick={() => setSelectedCategory(cat.id)}
            >
              <span>{cat.label}</span>
              <span className="manual-category-count">{count}</span>
            </button>
          );
        })}
      </div>

      {filteredSections.length === 0 ? (
        <div className="empty-state manual-empty-state">
          <h3>{t('manual.empty.title', 'Không có nội dung phù hợp')}</h3>
          <p>{t('manual.empty.desc', 'Thử từ khóa khác như: proxy, handoff, 2fa, skill, instance, cài đặt.')}</p>
        </div>
      ) : (
        <section className="manual-sections">
          {filteredSections.map((section) => {
            const expanded = expandedIds.has(section.id);
            return (
              <article
                key={section.id}
                id={`manual-section-${section.id}`}
                className={`manual-card${expanded ? ' is-expanded' : ''}`}
              >
                <button
                  type="button"
                  className="manual-card-header"
                  aria-expanded={expanded}
                  title={
                    expanded
                      ? `${isEn ? 'Collapse' : 'Thu gọn'}: ${section.title}`
                      : `${isEn ? 'Expand' : 'Mở xem hướng dẫn'}: ${section.title}`
                  }
                  onClick={() => toggleSection(section.id)}
                >
                  <div className="manual-card-title-wrap">
                    <span className="manual-card-icon">{getSectionIcon(section.id)}</span>
                    <div className="manual-card-title-block">
                      <h3>{section.title}</h3>
                      <p>{section.tagline}</p>
                    </div>
                  </div>
                  <ChevronDown
                    size={18}
                    className={`manual-card-arrow${expanded ? ' expanded' : ''}`}
                  />
                </button>

                {expanded && (
                  <div className="manual-card-body">
                    <p className="manual-overview-text">{section.overview}</p>

                    <div className="manual-info-grid">
                      <div className="manual-info-block">
                        <h4>
                          <Layers size={14} />
                          <span>{isEn ? 'Key Areas & Controls' : 'Các khu vực & nút chính'}</span>
                        </h4>
                        <ul className="manual-uimap-list">
                          {section.uiMap.map((area, idx) => (
                            <li key={`${section.id}-ui-${idx}`}>
                              <strong>{area.name}:</strong> {area.desc}
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="manual-info-block">
                        <h4>
                          <span>{t('manual.blocks.steps', 'Hướng dẫn từng bước')}</span>
                        </h4>
                        <ol>
                          {section.steps.map((step, idx) => (
                            <li key={`${section.id}-step-${idx}`}>{step}</li>
                          ))}
                        </ol>
                      </div>

                      <div className="manual-info-block caution">
                        <h4>
                          <Wrench size={14} />
                          <span>{t('manual.blocks.cautions', 'Mẹo hay & Khắc phục lỗi')}</span>
                        </h4>
                        <ul>
                          {section.tips.map((tip, idx) => (
                            <li key={`${section.id}-tip-${idx}`}>{tip}</li>
                          ))}
                          {section.troubleshooting.map((faq, idx) => (
                            <li key={`${section.id}-faq-${idx}`} className="manual-faq-inline">
                              <AlertTriangle size={12} />
                              <span>
                                <strong>{faq.issue}:</strong> {faq.fix}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="manual-keywords">
                      {section.keywords.map((keyword) => (
                        <button
                          key={`${section.id}-kw-${keyword}`}
                          type="button"
                          className="manual-keyword-chip"
                          title={isEn ? `Filter by "${keyword}"` : `Lọc nhanh theo từ khóa "${keyword}"`}
                          onClick={() => setQuery(keyword)}
                        >
                          #{keyword}
                        </button>
                      ))}
                    </div>

                    {section.actions.length > 0 && (
                      <div className="manual-card-actions">
                        {section.actions.map((action) => (
                          <button
                            key={`${section.id}-${action.id}`}
                            type="button"
                            className={`btn btn-sm ${action.primary ? 'btn-primary' : 'btn-secondary'}`}
                            title={action.label}
                            onClick={() => handleAction(action)}
                          >
                            {action.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
}
