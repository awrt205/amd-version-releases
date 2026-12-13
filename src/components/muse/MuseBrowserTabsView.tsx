import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { museService } from '../../services/museService';
import type { MuseAccount } from '../../types/muse';
import { MuseAvatar, getMuseAccountStatusMeta } from './MuseAvatar';

interface MuseBrowserTabsViewProps {
  accounts: MuseAccount[];
  openTabIds: string[];
  activeTabId: string | null;
  takeoverAccountId: string | null;
  suspended?: boolean;
  onSelectTab: (accountId: string) => void;
  onOpenTab: (accountId: string, takeover?: boolean) => void;
  onCloseTab: (accountId: string) => void;
  onClearTakeoverFlag: () => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'danger') => void;
}

export function MuseBrowserTabsView({
  accounts,
  openTabIds,
  activeTabId,
  takeoverAccountId,
  suspended = false,
  onSelectTab,
  onOpenTab,
  onCloseTab,
  onClearTakeoverFlag,
  onRefresh,
  onNotify,
}: MuseBrowserTabsViewProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const activeAccount = activeTabId ? accById.get(activeTabId) ?? null : null;

  // Đo chính xác kích thước khả dụng trong cửa sổ chính (không bao giờ tràn hoặc bị cắt đáy)
  const measureBounds = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const x = Math.max(0, Math.round(r.left));
    const y = Math.max(0, Math.round(r.top));
    const width = Math.max(240, Math.floor(Math.min(r.width, window.innerWidth - x - 10)));
    const height = Math.max(240, Math.floor(window.innerHeight - y - 10));
    if (Math.abs(r.height - height) > 2) {
      el.style.height = `${height}px`;
    }
    return { x, y, width, height };
  }, []);

  // Mở hoặc hiển thị đúng WebView2 con cho tab đang chọn; tự ẩn khi mở bộ chọn/modal
  useEffect(() => {
    if (suspended || pickerOpen || !activeTabId) {
      if (viewportRef.current) {
        viewportRef.current.style.height = '';
      }
      void museService.hideAllBrowserTabs().catch(() => undefined);
      return;
    }

    let cancelled = false;
    const syncActiveTab = async () => {
      const bounds = measureBounds();
      if (!bounds || cancelled) return;
      const isTakeover = takeoverAccountId === activeTabId;
      try {
        await museService.openLoginWindow(activeTabId, isTakeover, bounds);
        if (isTakeover) onClearTakeoverFlag();
      } catch (err) {
        if (!cancelled) onNotify(String(err), 'danger');
      }
    };

    const raf = window.requestAnimationFrame(() => {
      void syncActiveTab();
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
    };
  }, [
    activeTabId,
    suspended,
    pickerOpen,
    takeoverAccountId,
    measureBounds,
    onClearTakeoverFlag,
    onNotify,
  ]);

  // Đồng bộ tọa độ WebView2 con theo kích thước cửa sổ thực tế (ResizeObserver + window resize)
  useEffect(() => {
    if (suspended || pickerOpen || !activeTabId) return;
    const el = viewportRef.current;
    if (!el) return;

    let rafId = 0;
    const pushBounds = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        const b = measureBounds();
        if (b) {
          void museService.setBrowserBounds(activeTabId, b, true).catch(() => undefined);
        }
      });
    };

    const ro = new ResizeObserver(pushBounds);
    ro.observe(el);
    window.addEventListener('resize', pushBounds);
    window.addEventListener('scroll', pushBounds, true);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('resize', pushBounds);
      window.removeEventListener('scroll', pushBounds, true);
    };
  }, [activeTabId, suspended, pickerOpen, measureBounds]);

  // Luôn ẩn toàn bộ WebView2 con khi rời khỏi tab Trình duyệt
  useEffect(() => {
    return () => {
      void museService.hideAllBrowserTabs().catch(() => undefined);
    };
  }, []);

  const handleSyncCookies = async () => {
    if (!activeAccount || busyAction) return;
    setBusyAction('sync');
    try {
      const updated = await museService.syncLoginCookies(activeAccount.id);
      if (updated.state === 'ready' || updated.state === 'busy') {
        onNotify(
          `Đã đồng bộ Cookie & xác thực phiên thành công cho ${activeAccount.alias} (Sẵn sàng).`,
        );
      } else {
        onNotify(
          `Đã lưu Cookie cho ${activeAccount.alias}, trạng thái hiện tại: ${updated.state}${updated.stateNote ? ` — ${updated.stateNote}` : ''}`,
          updated.state === 'needs_login' || updated.state === 'checkpoint' ? 'danger' : 'info',
        );
      }
      await onRefresh();
    } catch (err) {
      onNotify(String(err), 'danger');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCheckSession = async () => {
    if (!activeAccount || busyAction) return;
    setBusyAction('check');
    try {
      const updated = await museService.checkAccount(activeAccount.id, true);
      onNotify(
        `Phiên ${activeAccount.alias}: ${updated.state}${updated.vmState ? ` (VM: ${updated.vmState})` : ''}`,
        updated.state === 'ready' || updated.state === 'busy' ? 'info' : 'danger',
      );
      await onRefresh();
    } catch (err) {
      onNotify(String(err), 'danger');
    } finally {
      setBusyAction(null);
    }
  };

  const handleNav = async (action: 'back' | 'reload') => {
    if (!activeAccount) return;
    try {
      await museService.navigateBrowserTab(activeAccount.id, action);
    } catch (err) {
      onNotify(String(err), 'danger');
    }
  };

  const handleCloseOneTab = async (accountId: string) => {
    try {
      await museService.closeBrowserTab(accountId);
    } catch {
      // Ignore already closed webview
    }
    onCloseTab(accountId);
  };

  return (
    <div className="muse-chrome-shell">
      {/* Duy nhất 1 thanh Chrome Tab Bar gọn (đã ẩn hoàn toàn thanh địa chỉ để tối đa không gian hiển thị) */}
      <div className="muse-chrome-tabstrip">
        <div className="muse-chrome-tabs-list" role="tablist" aria-label="Các tab tài khoản Muse">
          {openTabIds.map((id) => {
            const acc = accById.get(id);
            if (!acc) return null;
            const st = getMuseAccountStatusMeta(acc);
            const isActive = id === activeTabId;
            return (
              <div
                key={id}
                role="tab"
                aria-selected={isActive}
                className={`muse-chrome-tab${isActive ? ' active' : ''}`}
                onClick={() => {
                  setPickerOpen(false);
                  onSelectTab(id);
                }}
                title={`${acc.alias} — ${st.label}`}
              >
                <MuseAvatar
                  avatar={acc.avatar}
                  alias={acc.alias}
                  state={acc.state}
                  runningJobs={acc.runningJobs}
                  size={17}
                  showStatus={false}
                />
                <span className="muse-chrome-tab-title">{acc.alias}</span>
                <span className="muse-live-dot" style={{ background: st.dotColor }} />
                <button
                  type="button"
                  className="muse-chrome-tab-close"
                  aria-label={`Đóng tab ${acc.alias}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleCloseOneTab(id);
                  }}
                >
                  <X size={12} />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            className={`muse-chrome-newtab-btn${pickerOpen ? ' active' : ''}`}
            onClick={() => setPickerOpen((v) => !v)}
            title="Mở thêm tab tài khoản Muse"
          >
            <Plus size={13} />
            <span>Mở tab</span>
          </button>
        </div>

        {/* Nút thao tác nhanh đồng bộ chuẩn Antigravity ngay góc phải thanh tab */}
        <div className="muse-chrome-tabstrip-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm icon-only"
            disabled={!activeAccount}
            onClick={() => void handleNav('back')}
            title="Quay lại"
          >
            <ArrowLeft size={13} />
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm icon-only"
            disabled={!activeAccount}
            onClick={() => void handleNav('reload')}
            title="Tải lại trang Muse"
          >
            <RefreshCw size={13} />
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!activeAccount || busyAction !== null}
            onClick={() => void handleSyncCookies()}
            title="Đọc toàn bộ cookie HttpOnly từ tab hiện tại, mã hóa DPAPI và xác thực phiên ngay"
          >
            {busyAction === 'sync' ? (
              <Loader2 size={13} style={{ animation: 'muse-spin 1s linear infinite' }} />
            ) : (
              <CheckCircle2 size={13} />
            )}
            <span>Đồng bộ Cookie</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!activeAccount || busyAction !== null}
            onClick={() => void handleCheckSession()}
            title="Kiểm tra phiên đăng nhập và đánh thức máy chạy Muse"
          >
            {busyAction === 'check' ? (
              <Loader2 size={13} style={{ animation: 'muse-spin 1s linear infinite' }} />
            ) : (
              <ShieldCheck size={13} />
            )}
            <span>Kiểm tra phiên</span>
          </button>
        </div>
      </div>

      {/* Khu vực nội dung WebView2 con nhúng toàn chiều cao cửa sổ */}
      <div className="muse-chrome-viewport" ref={viewportRef}>
        {pickerOpen ? (
          <div className="muse-chrome-picker">
            <div className="muse-chrome-picker-head">
              <div>
                <strong>Chọn tài khoản Muse để mở tab mới</strong>
                <p>
                  Mỗi tab chạy trong hồ sơ WebView2 &amp; cookie độc lập ngay trong cửa sổ chính
                  AMD+.
                </p>
              </div>
              {activeAccount && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setPickerOpen(false)}
                >
                  Quay lại tab đang mở
                </button>
              )}
            </div>
            {accounts.length === 0 ? (
              <div className="muse-empty">
                <div>Chưa có tài khoản Muse nào. Hãy thêm tài khoản ở mục Tổng quan tài khoản.</div>
              </div>
            ) : (
              <div className="muse-chrome-picker-grid">
                {accounts.map((acc) => {
                  const st = getMuseAccountStatusMeta(acc);
                  const alreadyOpen = openTabIds.includes(acc.id);
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      className="muse-chrome-picker-item"
                      onClick={() => {
                        setPickerOpen(false);
                        onOpenTab(acc.id, false);
                      }}
                    >
                      <MuseAvatar
                        avatar={acc.avatar}
                        alias={acc.alias}
                        state={acc.state}
                        runningJobs={acc.runningJobs}
                        size={34}
                      />
                      <div style={{ textAlign: 'left', minWidth: 0, flex: 1 }}>
                        <div className="muse-chrome-picker-name">{acc.alias}</div>
                        <div className="muse-chrome-picker-meta">
                          {st.label} {alreadyOpen ? '· Đang mở tab' : ''}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : !activeAccount ? (
          <div className="muse-chrome-empty">
            <Globe size={30} />
            <strong>Chưa có tab tài khoản Muse nào đang mở</strong>
            <p>
              Chọn một tài khoản bên dưới (hoặc bấm <strong>Đăng nhập</strong> ở mục Tổng quan tài
              khoản) để mở trực tiếp tại đây dạng tab kiểu Chrome.
            </p>
            <div className="muse-chrome-quick-list">
              {accounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onOpenTab(acc.id, false)}
                >
                  <MuseAvatar
                    avatar={acc.avatar}
                    alias={acc.alias}
                    state={acc.state}
                    runningJobs={acc.runningJobs}
                    size={18}
                    showStatus={false}
                  />
                  <span>{acc.alias}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="muse-chrome-loading-hint">
            <Loader2 size={18} style={{ animation: 'muse-spin 1s linear infinite' }} />
            <span>Đang gắn phiên Muse ({activeAccount.alias}) vào tab…</span>
          </div>
        )}
      </div>
    </div>
  );
}
