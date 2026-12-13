import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, BookOpen, CheckCircle2, ChevronLeft, Cpu, Layers, Sparkles, Wand2, X, Zap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Page } from '../types/navigation';
import type { Announcement, AnnouncementAction } from '../types/announcement';
import { useAnnouncementStore } from '../stores/useAnnouncementStore';
import { useEscCloseTopmost } from '../hooks/useEscClose';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';
import { useApiKeyFunCampaign } from '../hooks/useApiKeyFunCampaign';
import { APIKEY_FUN_CAMPAIGN, filterApiKeyFunCampaignAnnouncement, isApiKeyFunCampaignActive } from '../utils/apiKeyFunCampaign';
import './AnnouncementCenter.css';

interface AnnouncementCenterProps {
  onNavigate: (page: Page) => void;
  variant?: 'floating' | 'inline';
  trigger?: 'icon' | 'button';
}

interface AnnouncementSurfaceProps extends AnnouncementCenterProps {
  showTrigger: boolean;
  autoPopup: boolean;
  autoRefresh: boolean;
}

const ANNOUNCEMENT_BACKGROUND_REFRESH_INTERVAL_MS = 15 * 60 * 1000;

function hasBlockingOverlay(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  return Boolean(
    document.querySelector(
      '.modal-overlay, .close-dialog-overlay, .qs-overlay, .settings-account-scope-dialog-overlay, [aria-modal="true"]',
    ),
  );
}

const TAB_TARGET_PAGE_MAP: Partial<Record<string, Page>> = {
  dashboard: 'dashboard',
  overview: 'overview',
  'antigravity-ui-upgrade': 'antigravity-ui-upgrade',
  muse: 'muse',
  qwen: 'qwen',
  manual: 'manual',
  'handoff-mesh': 'handoff-mesh',
  codex: 'codex',
  'github-copilot': 'github-copilot',
  windsurf: 'windsurf',
  kiro: 'kiro',
  wakeup: 'wakeup',
  instances: 'instances',
  settings: 'settings',
};

const V2_RELEASE_LETTER_ID = 'amd-plus-v2-0-0-release-letter';

const V2_COMPARISON_ROWS: Array<{ aspect: string; v1: string; v2: string }> = [
  {
    aspect: 'Tối ưu Context & Token',
    v1: 'Chưa có lõi nén FTS5 cục bộ; phải thao tác thủ công và chưa đo Thuế Schema MCP.',
    v2: 'Lõi Rust SQLite FTS5 Zero-Overlap với agy-fast: tự chặn đọc lặp full/ranged, tự lập chỉ mục tệp >46KB/lockfile, tự ghi nhớ nhánh & chẩn đoán D1–D8.',
  },
  {
    aspect: 'Phân hệ Qwen AI & Muse AI',
    v1: 'Chưa tích hợp Qwen AI hay Muse AI.',
    v2: 'Tích hợp Qwen AI Studio (tự cài & gỡ 6 gói llama-server.exe + API Ollama/LM Studio/Qwen Cloud, Bộ nhớ FTS5, Skills, Đo tốc độ) và Muse AI trọn gói 7 tab đồng bộ 100%.',
  },
  {
    aspect: 'Keep-Alive & Tốc độ tải',
    v1: 'Chuyển tab tải lại từ đầu, dễ nháy trạng thái bật/tắt cấu hình và mất phiên làm việc.',
    v2: 'Giữ hoạt động nền (Keep-Alive) cho Muse, Qwen & HTTP ToolKit; prefetch khởi động + rê chuột và hydrate đồng bộ chống nháy trên tất cả các mục.',
  },
  {
    aspect: 'Desktop Pets HUD',
    v1: 'Hiển thị trạng thái & nhắc /compact thủ công khi đầy ngữ cảnh.',
    v2: 'Tự động nén & chuyển hội thoại mới (ngưỡng 75–90%): tự đợi AI xong lượt → nén Handoff Capsule → mở chat mới → tự điền & tự gửi chạy tiếp.',
  },
  {
    aspect: 'Đóng gói & Cập nhật Online',
    v1: 'Đồng bộ plugin/CLI thủ công, phải tải lại bản cài mới từ bên ngoài.',
    v2: 'Đơn tệp AMD+.exe nhúng 100% (Mihomo, CLI nâng cấp nóng, Plugins, 11+ Pets, Muse assets) kèm Update Online xác thực SHA-256 1 chạm ngay trong ứng dụng.',
  },
];

function ReleaseLetterV2Body({
  onJump,
}: {
  onJump: (page: Page) => void;
}) {
  return (
    <article className="amd-letter">
      <header className="amd-letter-hero">
        <div className="amd-letter-stamp">
          <Sparkles size={13} />
          <span>THƯ PHÁT HÀNH CHÍNH THỨC · PHIÊN BẢN 2.0.0</span>
        </div>
        <h3 className="amd-letter-headline">
          Chào mừng bạn đến với <span>AMD+ V2.0.0</span>
        </h3>
        <p className="amd-letter-salutation">
          Thân gửi người dùng đồng hành cùng AMD+,
        </p>
        <p className="amd-letter-lead">
          Sau quá trình thiết kế lại toàn bộ kiến trúc lõi và lắng nghe trực tiếp từng góp ý thực tế,
          chúng tôi chính thức ra mắt <strong>AMD+ V2.0.0</strong> — bản nâng cấp lớn nhất từ trước tới nay,
          tập trung vào 4 giá trị cốt lõi: <strong>tiết kiệm tối đa Token &amp; Context</strong>,{' '}
          <strong>tự động hóa liền mạch phiên làm việc AI</strong>, <strong>tích hợp trọn gói Muse AI</strong>{' '}
          và <strong>trải nghiệm gọn đẹp, đồng bộ 100% trong một tệp duy nhất</strong>.
        </p>
      </header>

      <section className="amd-letter-section">
        <h4 className="amd-letter-sec-title">
          <Zap size={15} /> 4 Nâng Cấp Đột Phá Trong AMD+ V2.0.0
        </h4>
        <div className="amd-letter-highlights">
          <div className="amd-letter-hl-card">
            <div className="amd-letter-hl-head">
              <Cpu size={15} />
              <strong>AMD+ Engine V2.0.0 — Tối Ưu Context &amp; Cache</strong>
            </div>
            <p>
              Lõi Rust SQLite FTS5 cộng sinh <strong>Zero-Overlap</strong> với <code>agy-fast</code>:
              tự chặn đọc lặp cả tệp nguyên lẫn khoảng dòng, tự lập chỉ mục FTS5 khi gặp tệp &gt;46KB/lockfile,
              tự ghi nhớ nhánh mã nguồn và cập nhật biểu đồ Prompt Cache + 14 ngày liên tục theo thời gian thực.
            </p>
          </div>

          <div className="amd-letter-hl-card">
            <div className="amd-letter-hl-head">
              <Wand2 size={15} />
              <strong>Phân Hệ Muse AI Trọn Gói 7 Tab</strong>
            </div>
            <p>
              Nhúng 100% nội bộ với giao diện đồng bộ AMD+: Studio Ảnh/Video/Hỏi đáp, Hàng chờ, Hàng loạt
              CSV/TXT, Thư viện kèm Extend Chains (1–6 bước), Tài khoản mã hóa DPAPI + Proxy riêng, Nhân viên
              7-Step Swap và cổng Local/LAN API + MCP 33 công cụ chuẩn OAuth 2.1.
            </p>
          </div>

          <div className="amd-letter-hl-card">
            <div className="amd-letter-hl-head">
              <Sparkles size={15} />
              <strong>Phân Hệ Qwen AI &amp; Cài Đặt 6 Gói llama-server.exe</strong>
            </div>
            <p>
              Khung chat Qwen AI đồng bộ 100% với AMD+ (Markdown, Thinking gập mở, đính kèm ảnh/tệp, Bộ nhớ FTS5,
              Skills, Đo tốc độ): hỗ trợ tự tải/cài đặt &amp; gỡ 6 gói <code>llama-server.exe</code> (Vulkan, CPU,
              CUDA 12.4/13.5, ROCm, SYCL) ngay trong app hoặc kết nối Ollama / LM Studio / Qwen Cloud API.
            </p>
          </div>

          <div className="amd-letter-hl-card">
            <div className="amd-letter-hl-head">
              <Layers size={15} />
              <strong>Keep-Alive Nền · Chống Nháy &amp; Update Online SHA-256</strong>
            </div>
            <p>
              Giữ nguyên phiên nền cho Muse, Qwen &amp; HTTP ToolKit khi đổi mục; prefetch &amp; hydrate đồng bộ chống
              nháy mọi trang; Desktop Pets tự nén &amp; chuyển hội thoại; đơn tệp <code>AMD+.exe</code> nhúng 100% kèm
              cập nhật trực tuyến xác thực SHA-256 ngay trong ứng dụng.
            </p>
          </div>
        </div>
      </section>

      <section className="amd-letter-section">
        <h4 className="amd-letter-sec-title">
          <CheckCircle2 size={15} /> So Sánh Trực Quan: AMD+ V1.0.0 vs AMD+ V2.0.0
        </h4>
        <div className="amd-letter-table-wrap">
          <table className="amd-letter-table">
            <thead>
              <tr>
                <th>Hạng mục</th>
                <th>AMD+ V1.0.0</th>
                <th>AMD+ V2.0.0 (Mới)</th>
              </tr>
            </thead>
            <tbody>
              {V2_COMPARISON_ROWS.map((row) => (
                <tr key={row.aspect}>
                  <td className="amd-letter-col-key">{row.aspect}</td>
                  <td className="amd-letter-col-v1">{row.v1}</td>
                  <td className="amd-letter-col-v2">{row.v2}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <footer className="amd-letter-footer">
        <div className="amd-letter-signoff">
          <p>
            Cảm ơn bạn đã tin tưởng và góp ý trong suốt chặng đường phát triển. Chúc bạn có những phiên
            làm việc mượt mà, tiết kiệm tối đa hạn mức và thật nhiều cảm hứng sáng tạo cùng <strong>AMD+ V2.0.0</strong>!
          </p>
          <div className="amd-letter-signature">
            <span className="amd-letter-sig-label">Trân trọng,</span>
            <strong className="amd-letter-sig-name">Đội ngũ phát triển AMD+</strong>
          </div>
        </div>

        <div className="amd-letter-quick-links">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => onJump('antigravity-ui-upgrade')}
          >
            <Sparkles size={14} /> Khám phá AMD+ Engine
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onJump('qwen')}
          >
            <Cpu size={14} /> Mở Qwen AI Chat
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onJump('muse')}
          >
            <Wand2 size={14} /> Mở Muse AI Studio
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onJump('manual')}
          >
            <BookOpen size={14} /> Đọc Sổ tay hướng dẫn
          </button>
        </div>
      </footer>
    </article>
  );
}

function isSafeUrl(url: string): boolean {
  if (!url) return false;
  return /^https?:\/\//i.test(url.trim());
}

function sanitizeTypeClass(type: string): string {
  return type.replace(/[^a-zA-Z0-9_-]/g, '');
}

function formatTimeAgo(
  value: string,
  translate: (key: string, fallback: string, options?: Record<string, unknown>) => string,
): string {
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) {
    return value;
  }

  const now = Date.now();
  const diffMs = Math.max(0, now - time);
  const diffMins = Math.floor(diffMs / 60_000);
  const diffHours = Math.floor(diffMs / 3_600_000);
  const diffDays = Math.floor(diffMs / 86_400_000);

  if (diffMins < 1) {
    return translate('announcement.timeAgo.justNow', 'Vừa xong');
  }
  if (diffMins < 60) {
    const text = translate('announcement.timeAgo.minutesAgo', '{count} phút trước', { count: diffMins });
    return text.replace('{count}', String(diffMins)).replace('{{count}}', String(diffMins));
  }
  if (diffHours < 24) {
    const text = translate('announcement.timeAgo.hoursAgo', '{count} giờ trước', { count: diffHours });
    return text.replace('{count}', String(diffHours)).replace('{{count}}', String(diffHours));
  }
  const text = translate('announcement.timeAgo.daysAgo', '{count} ngày trước', { count: diffDays });
  return text.replace('{count}', String(diffDays)).replace('{{count}}', String(diffDays));
}

function AnnouncementSurface({
  onNavigate,
  variant = 'floating',
  trigger = 'icon',
  showTrigger,
  autoPopup,
  autoRefresh,
}: AnnouncementSurfaceProps) {
  const { t } = useTranslation();
  const rawAnnouncementState = useAnnouncementStore((state) => state.state);
  const campaignActive = useApiKeyFunCampaign();
  const announcementState = useMemo(
    () => filterApiKeyFunCampaignAnnouncement(rawAnnouncementState, campaignActive),
    [rawAnnouncementState, campaignActive],
  );
  const loading = useAnnouncementStore((state) => state.loading);
  const fetchState = useAnnouncementStore((state) => state.fetchState);
  const markAsRead = useAnnouncementStore((state) => state.markAsRead);
  const markAllAsRead = useAnnouncementStore((state) => state.markAllAsRead);
  const translateText = (key: string, fallback: string, options?: Record<string, unknown>): string => {
    const raw = t(key, fallback, options) as unknown;
    return typeof raw === 'string' ? raw : fallback;
  };

  const [listOpen, setListOpen] = useState(false);
  const [detailAnnouncement, setDetailAnnouncement] = useState<Announcement | null>(null);
  const campaignDetailInactive = detailAnnouncement?.id === APIKEY_FUN_CAMPAIGN.id && !campaignActive;
  const [detailFromList, setDetailFromList] = useState(false);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const listDialog = useRef<HTMLDivElement>(null);
  const detailDialog = useRef<HTMLDivElement>(null);
  const imageDialog = useRef<HTMLDivElement>(null);
  useModalFocusTrap(listDialog, listOpen, true, !detailAnnouncement && !imagePreviewUrl);
  useModalFocusTrap(detailDialog, Boolean(detailAnnouncement), true, !imagePreviewUrl);
  useModalFocusTrap(imageDialog, Boolean(imagePreviewUrl));
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());
  const [handledPopupId, setHandledPopupId] = useState<string | null>(null);
  const [popupRetryRevision, setPopupRetryRevision] = useState(0);
  const refreshInFlightRef = useRef(false);
  const lastBackgroundRefreshAtRef = useRef(0);

  const refreshAnnouncements = useCallback(
    async (forceRefresh: boolean) => {
      if (refreshInFlightRef.current) {
        return;
      }
      refreshInFlightRef.current = true;
      try {
        await fetchState(forceRefresh);
      } finally {
        refreshInFlightRef.current = false;
      }
    },
    [fetchState],
  );

  useEffect(() => {
    if (!autoRefresh) {
      return;
    }

    lastBackgroundRefreshAtRef.current = Date.now();
    void refreshAnnouncements(false);

    const refreshIfDue = () => {
      if (document.visibilityState !== 'visible') {
        return;
      }
      const now = Date.now();
      if (
        now - lastBackgroundRefreshAtRef.current <
        ANNOUNCEMENT_BACKGROUND_REFRESH_INTERVAL_MS
      ) {
        return;
      }
      lastBackgroundRefreshAtRef.current = now;
      void refreshAnnouncements(true);
    };
    const handleLanguageChanged = () => {
      void refreshAnnouncements(false);
    };

    window.addEventListener('focus', refreshIfDue);
    window.addEventListener('general-language-updated', handleLanguageChanged);
    document.addEventListener('visibilitychange', refreshIfDue);
    const refreshTimer = window.setInterval(
      refreshIfDue,
      ANNOUNCEMENT_BACKGROUND_REFRESH_INTERVAL_MS,
    );

    return () => {
      window.removeEventListener('focus', refreshIfDue);
      window.removeEventListener('general-language-updated', handleLanguageChanged);
      document.removeEventListener('visibilitychange', refreshIfDue);
      window.clearInterval(refreshTimer);
    };
  }, [autoRefresh, refreshAnnouncements]);

  useEffect(() => {
    setFailedImages(new Set());
  }, [detailAnnouncement?.id]);

  useEffect(() => {
    if (!autoPopup) {
      return;
    }
    const popupAnnouncement = announcementState.popupAnnouncement;
    if (!popupAnnouncement) {
      return;
    }
    if (detailAnnouncement) {
      return;
    }
    if (handledPopupId === popupAnnouncement.id) {
      return;
    }

    if (hasBlockingOverlay()) {
      if (typeof MutationObserver === 'undefined' || !document.body) {
        return;
      }
      const observer = new MutationObserver(() => {
        if (!hasBlockingOverlay()) {
          observer.disconnect();
          setPopupRetryRevision((revision) => revision + 1);
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      return () => observer.disconnect();
    }

    setListOpen(false);
    setDetailFromList(false);
    setDetailAnnouncement(popupAnnouncement);
    setHandledPopupId(popupAnnouncement.id);
  }, [
    announcementState.popupAnnouncement,
    autoPopup,
    detailAnnouncement,
    handledPopupId,
    popupRetryRevision,
  ]);

  const unreadCount = announcementState.unreadIds.length;

  const parseAnnouncementTime = (value: string): number => {
    const timestamp = new Date(value).getTime();
    return Number.isFinite(timestamp) ? timestamp : 0;
  };

  const sortedAnnouncements = useMemo(
    () =>
      [...announcementState.announcements].sort(
        (a, b) => parseAnnouncementTime(b.createdAt) - parseAnnouncementTime(a.createdAt),
      ),
    [announcementState.announcements],
  );

  const closeDetail = async (reopenList = false) => {
    if (detailAnnouncement && announcementState.unreadIds.includes(detailAnnouncement.id)) {
      await markAsRead(detailAnnouncement.id);
    }
    setDetailAnnouncement(null);
    setDetailFromList(false);
    if (reopenList) {
      setListOpen(true);
    }
  };

  useEscCloseTopmost(!!detailAnnouncement && !imagePreviewUrl, () => void closeDetail(false), detailDialog);
  useEscCloseTopmost(listOpen && !detailAnnouncement && !imagePreviewUrl, () => setListOpen(false), listDialog);

  useEscCloseTopmost(Boolean(imagePreviewUrl), () => setImagePreviewUrl(null), imageDialog);

  const handleAnnouncementClick = async (announcement: Announcement) => {
    if (announcementState.unreadIds.includes(announcement.id)) {
      await markAsRead(announcement.id);
    }
    setDetailAnnouncement(announcement);
    setDetailFromList(true);
    setListOpen(false);
  };

  const runAction = async (action: AnnouncementAction) => {
    if (detailAnnouncement?.id === APIKEY_FUN_CAMPAIGN.id && !isApiKeyFunCampaignActive()) return;
    if (action.type === 'tab') {
      const targetPage = TAB_TARGET_PAGE_MAP[action.target];
      if (targetPage) {
        onNavigate(targetPage);
      }
      await closeDetail(false);
      return;
    }

    if (action.type === 'url') {
      await closeDetail(false);
      return;
    }

    if (action.type === 'command') {
      switch (action.target) {
        case 'update.check': {
          window.dispatchEvent(new CustomEvent('update-check-requested', { detail: { source: 'manual' } }));
          break;
        }
        case 'announcement.forceRefresh': {
          await fetchState(true);
          break;
        }
        case 'page.navigate': {
          const target = typeof action.arguments?.[0] === 'string' ? action.arguments[0] : '';
          const targetPage = target ? TAB_TARGET_PAGE_MAP[target] : undefined;
          if (targetPage) {
            onNavigate(targetPage);
          }
          break;
        }
        default:
          console.warn('[Announcement] Hành động lệnh không được hỗ trợ:', action.target);
      }
      await closeDetail(false);
    }
  };

  const currentTypeLabel = (type: string) => {
    if (type === 'feature') return t('announcement.type.feature', '✨ Tính năng mới');
    if (type === 'warning') return t('announcement.type.warning', '⚠️ Cảnh báo');
    if (type === 'urgent') return t('announcement.type.urgent', '🚨 Khẩn cấp');
    return t('announcement.type.info', 'ℹ️ Thông tin');
  };

  const renderInBody = (node: ReactNode) => {
    if (typeof document === 'undefined') {
      return node;
    }
    return createPortal(node, document.body);
  };

  return (
    <>
      {showTrigger ? (
        <div className={`announcement-center-anchor ${variant === 'inline' ? 'inline' : 'floating'}`}>
          <button
            className={trigger === 'button' ? 'announcement-trigger-btn' : 'announcement-bell-btn'}
            onClick={() => setListOpen(true)}
            title={t('announcement.title', 'Thông báo')}
          >
            <Bell size={16} />
            {trigger === 'button' ? (
              <span className="announcement-trigger-label">{t('announcement.title', 'Thông báo')}</span>
            ) : null}
            {unreadCount > 0 && (
              <span className={`announcement-bell-badge ${unreadCount === 0 ? 'is-hidden' : ''}`}>
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>
        </div>
      ) : null}

      {listOpen &&
        renderInBody(
          <div className="modal-overlay announcement-modal-overlay">
            <div ref={listDialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('announcement.title')} className="modal announcement-list-modal" onClick={(event) => event.stopPropagation()}>
              <div className="modal-header">
                <h2>{t('announcement.title', 'Thông báo')}</h2>
                <button className="modal-close" onClick={() => setListOpen(false)} aria-label={t('common.close', 'Đóng')}>
                  <X size={16} />
                </button>
              </div>
              <div className="modal-body announcement-list-body">
                <div className="announcement-toolbar">
                  <div className="announcement-toolbar-actions">
                    <button
                      className="announcement-toolbar-text-btn"
                      onClick={() => {
                        void markAllAsRead();
                      }}
                      disabled={unreadCount === 0}
                    >
                      {t('announcement.markAllRead', 'Đánh dấu tất cả đã đọc')}
                    </button>
                    <button
                      className="announcement-toolbar-text-btn"
                      onClick={() => {
                        void fetchState(true);
                      }}
                      disabled={loading}
                    >
                      {t('common.refresh', 'Làm mới')}
                    </button>
                  </div>
                </div>

                {sortedAnnouncements.length === 0 && (
                  <div className="announcement-empty">{t('announcement.empty', 'Không có thông báo')}</div>
                )}

                {sortedAnnouncements.map((announcement) => {
                  const unread = announcementState.unreadIds.includes(announcement.id);
                  return (
                    <button
                      key={announcement.id}
                      className={`announcement-list-item ${unread ? 'is-unread' : ''}`}
                      onClick={() => {
                        void handleAnnouncementClick(announcement);
                      }}
                    >
                      <div className="announcement-list-item-top">
                        <div className="announcement-title-meta">
                          <span className={`announcement-type-chip ${sanitizeTypeClass(String(announcement.type))}`}>
                            {currentTypeLabel(String(announcement.type))}
                          </span>
                          <strong className="announcement-item-title">{announcement.title}</strong>
                          {unread && <span className="announcement-unread-dot" />}
                        </div>
                        <span className="announcement-time">{formatTimeAgo(announcement.createdAt, translateText)}</span>
                      </div>
                      <p className="announcement-summary">{announcement.summary}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
        )}

      {detailAnnouncement &&
        renderInBody(
          <div className="modal-overlay announcement-modal-overlay">
            <div ref={detailDialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={detailAnnouncement.title} className={`modal announcement-detail-modal ${detailAnnouncement.id === V2_RELEASE_LETTER_ID ? 'is-release-letter' : ''}`} onClick={(event) => event.stopPropagation()}>
              <div className="modal-header">
                <div className="announcement-detail-header-left">
                  {detailFromList ? (
                    <button className="btn btn-secondary icon-only" onClick={() => {
                      void closeDetail(true);
                    }} title={t('common.back', 'Quay lại')} aria-label={t('common.back', 'Quay lại')}><ChevronLeft size={14} /></button>
                  ) : null}
                  <span className={`announcement-type-chip ${sanitizeTypeClass(String(detailAnnouncement.type))}`}>
                    {currentTypeLabel(String(detailAnnouncement.type))}
                  </span>
                  <h2 className="announcement-detail-header-title">{detailAnnouncement.title}</h2>
                </div>
                <button className="modal-close" onClick={() => void closeDetail(false)} aria-label={t('common.close', 'Đóng')}>
                  <X size={16} />
                </button>
              </div>

              <div className="modal-body announcement-detail-body">
                {detailAnnouncement.id === V2_RELEASE_LETTER_ID ? (
                  <ReleaseLetterV2Body
                    onJump={(page) => {
                      onNavigate(page);
                      void closeDetail(false);
                    }}
                  />
                ) : (
                  <>
                    <div className="announcement-detail-time">{formatTimeAgo(detailAnnouncement.createdAt, translateText)}</div>
                    <div className="announcement-detail-content">
                      {campaignDetailInactive ? t('apiKeyFun.campaign.inactive') : detailAnnouncement.content}
                    </div>
                  </>
                )}

                {detailAnnouncement.images && detailAnnouncement.images.length > 0 && (
                  <div className="announcement-images-grid">
                    {detailAnnouncement.images.map((image) => {
                      const imageKey = `${detailAnnouncement.id}-${image.url}`;
                      const imageFailed = failedImages.has(imageKey);
                      return (
                        <div key={imageKey} className="announcement-image-card">
                          {!imageFailed ? (
                            <img
                              src={image.url}
                              alt={image.alt || image.label || ''}
                              className="announcement-image"
                              onClick={() => {
                                if (isSafeUrl(image.url)) {
                                  setImagePreviewUrl(image.url);
                                }
                              }}
                              onError={() => {
                                setFailedImages((previous) => {
                                  const next = new Set(previous);
                                  next.add(imageKey);
                                  return next;
                                });
                              }}
                            />
                          ) : (
                            <div className="announcement-image-error">
                              {t('announcement.imageLoadFailed', 'Không thể tải hình ảnh')}
                            </div>
                          )}
                          {image.label ? <span>{image.label}</span> : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="modal-footer">
                <button className="btn btn-secondary" onClick={() => void closeDetail(false)}>
                  {detailAnnouncement.action ? t('announcement.later', 'Để sau') : t('announcement.gotIt', 'Đã hiểu')}
                </button>
                {detailAnnouncement.action && detailAnnouncement.action.type !== 'url' ? (
                  <button
                    className="btn btn-primary"
                    disabled={campaignDetailInactive}
                    onClick={() => {
                      void runAction(detailAnnouncement.action as AnnouncementAction);
                    }}
                  >
                    {(detailAnnouncement.action as AnnouncementAction).label || t('common.open', 'Mở')}
                  </button>
                ) : null}
              </div>
            </div>
          </div>,
        )}

      {imagePreviewUrl &&
        renderInBody(
          <div className="announcement-image-preview-overlay">
            <div ref={imageDialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={detailAnnouncement?.title || t('announcement.title')} className="announcement-image-preview-wrapper">
              <button
                type="button"
                className="announcement-image-preview-close"
                onClick={() => setImagePreviewUrl(null)}
                aria-label={t('common.close', 'Đóng')}
              >
                <X size={18} />
              </button>
              <img src={imagePreviewUrl} alt="preview" className="announcement-image-preview" />
            </div>
          </div>,
        )}
    </>
  );
}

export function AnnouncementCenter(props: AnnouncementCenterProps) {
  return (
    <AnnouncementSurface
      {...props}
      showTrigger
      autoPopup={false}
      autoRefresh={false}
    />
  );
}

export function AnnouncementHost({ onNavigate }: Pick<AnnouncementCenterProps, 'onNavigate'>) {
  return (
    <AnnouncementSurface
      onNavigate={onNavigate}
      showTrigger={false}
      autoPopup
      autoRefresh
    />
  );
}
