import { useState } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { AlertTriangle, RotateCcw, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

async function clearBrowserStorage(): Promise<void> {
  try {
    window.localStorage.clear();
  } catch {
    // ignore storage access failures
  }
  try {
    window.sessionStorage.clear();
  } catch {
    // ignore storage access failures
  }
  try {
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((key) => window.caches.delete(key)));
    }
  } catch {
    // ignore cache storage failures
  }
  try {
    if ('indexedDB' in window && typeof window.indexedDB.databases === 'function') {
      const dbs = await window.indexedDB.databases();
      await Promise.all(
        dbs
          .map((db) => db.name)
          .filter((name): name is string => Boolean(name))
          .map(
            (name) =>
              new Promise<void>((resolve) => {
                const req = window.indexedDB.deleteDatabase(name);
                req.onsuccess = () => resolve();
                req.onerror = () => resolve();
                req.onblocked = () => resolve();
              }),
          ),
      );
    }
  } catch {
    // ignore indexedDB failures
  }
}

export function ResetAppSetting() {
  const { t } = useTranslation();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleConfirmReset = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await clearBrowserStorage();
      await invoke('reset_app_data');
      try {
        window.localStorage.clear();
        window.sessionStorage.clear();
      } catch {
        // ignore
      }
    } catch (reason) {
      setError(String(reason));
      setBusy(false);
    }
  };

  return (
    <>
      <div className="settings-row settings-reset-app">
        <div className="row-label">
          <div className="row-title">
            {t('settings.general.resetApp', 'Đặt lại ứng dụng')}
          </div>
          <div className="row-desc">
            {t(
              'settings.general.resetAppDesc',
              'Xóa sạch toàn bộ dữ liệu ứng dụng (tài khoản, cài đặt, cấu hình, bộ nhớ đệm) và quay về trạng thái mặc định.',
            )}
          </div>
          {error && (
            <div className="settings-app-path-error" role="alert">
              {error}
            </div>
          )}
        </div>
        <div className="row-control">
          <button
            type="button"
            className="btn-reset-app-danger"
            disabled={busy}
            onClick={() => {
              setError('');
              setConfirmOpen(true);
            }}
          >
            <RotateCcw size={16} />
            <span>{t('settings.general.resetAppAction', 'Đặt lại ứng dụng')}</span>
          </button>
        </div>
      </div>

      {confirmOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="modal-overlay"
            style={{ zIndex: 10050 }}
            onClick={() => {
              if (!busy) setConfirmOpen(false);
            }}
          >
            <div
              className="modal"
              role="dialog"
              aria-modal="true"
              style={{ maxWidth: 460 }}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="modal-header">
                <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <AlertTriangle size={18} style={{ color: '#ef4444', flexShrink: 0 }} />
                  <span>{t('settings.general.resetAppConfirmTitle', 'Đặt lại ứng dụng')}</span>
                </h2>
                <button
                  type="button"
                  className="modal-close"
                  disabled={busy}
                  onClick={() => setConfirmOpen(false)}
                  aria-label={t('common.close', 'Đóng')}
                >
                  <X size={16} />
                </button>
              </div>
              <div className="modal-body">
                <p style={{ margin: 0, lineHeight: 1.6, color: 'var(--text-secondary)', fontSize: 14 }}>
                  {t(
                    'settings.general.resetAppConfirmDesc',
                    'Thao tác này sẽ xóa vĩnh viễn toàn bộ dữ liệu của AMD+ bao gồm tài khoản đã lưu, nhóm, thẻ, cài đặt, bộ nhớ đệm và khôi phục về mặc định ban đầu. Ứng dụng sẽ tự động khởi động lại sau khi hoàn tất.',
                  )}
                </p>
                {error && (
                  <div className="settings-app-path-error" role="alert" style={{ marginTop: 12 }}>
                    {error}
                  </div>
                )}
              </div>
              <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() => setConfirmOpen(false)}
                >
                  {t('common.cancel', 'Hủy')}
                </button>
                <button
                  type="button"
                  className="btn-reset-app-danger"
                  disabled={busy}
                  onClick={() => void handleConfirmReset()}
                >
                  <RotateCcw size={15} />
                  <span>
                    {busy
                      ? t('settings.general.resetAppBusy', 'Đang đặt lại...')
                      : t('settings.general.resetAppConfirmAction', 'Xác nhận đặt lại')}
                  </span>
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
