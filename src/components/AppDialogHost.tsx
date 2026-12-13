import { AlertTriangle, CheckCircle2, Info, Trash2, XCircle } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppDialogStore, type AppDialogKind } from '../stores/useAppDialogStore';
import { useEscCloseTopmost } from '../hooks/useEscClose';
import { useEnterConfirm } from '../hooks/useEnterConfirm';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';
import './AppDialogHost.css';

function KindIcon({ kind }: { kind: AppDialogKind }) {
  switch (kind) {
    case 'danger':
      return <Trash2 size={20} />;
    case 'warning':
      return <AlertTriangle size={20} />;
    case 'success':
      return <CheckCircle2 size={20} />;
    case 'error':
      return <XCircle size={20} />;
    default:
      return <Info size={20} />;
  }
}

/**
 * Hiển thị hàng đợi hộp thoại `appConfirm`/`appAlert` bằng giao diện và font của app.
 * Chỉ render hộp thoại đầu hàng đợi; các hộp thoại sau hiển thị lần lượt.
 */
export function AppDialogHost() {
  const { t } = useTranslation();
  const current = useAppDialogStore((state) => state.queue[0] ?? null);
  const settle = useAppDialogStore((state) => state.settle);
  const dialogRef = useRef<HTMLDivElement>(null);
  const okButtonRef = useRef<HTMLButtonElement>(null);
  const open = current !== null;

  const handleCancel = useCallback(() => {
    if (current) settle(current.id, false);
  }, [current, settle]);

  const handleOk = useCallback(() => {
    if (current) settle(current.id, true);
  }, [current, settle]);

  useEscCloseTopmost(open, handleCancel, dialogRef);
  useEnterConfirm(open, handleOk, { dialog: dialogRef });
  useModalFocusTrap(dialogRef, open);

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => okButtonRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [open, current?.id]);

  if (!current) return null;

  const isConfirm = current.mode === 'confirm';
  const okLabel = current.okLabel || (isConfirm ? t('common.confirm', 'Xác nhận') : t('common.ok', 'Đồng ý'));
  const cancelLabel = current.cancelLabel || t('common.cancel', 'Hủy');
  const okClass = current.kind === 'danger' || current.kind === 'error' ? 'btn btn-danger' : 'btn btn-primary';

  return (
    <div
      className="modal-overlay app-dialog-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && isConfirm) handleCancel();
      }}
    >
      <div
        ref={dialogRef}
        className={`modal app-dialog app-dialog-${current.kind}`}
        role={isConfirm ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby={`app-dialog-title-${current.id}`}
        aria-describedby={`app-dialog-message-${current.id}`}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="app-dialog-head">
          <span className="app-dialog-icon" aria-hidden="true">
            <KindIcon kind={current.kind} />
          </span>
          <div className="app-dialog-texts">
            <h2 id={`app-dialog-title-${current.id}`} className="app-dialog-title">{current.title}</h2>
            <p id={`app-dialog-message-${current.id}`} className="app-dialog-message">{current.message}</p>
          </div>
        </div>
        <div className="app-dialog-footer">
          {isConfirm && (
            <button type="button" className="btn btn-secondary" onClick={handleCancel}>
              {cancelLabel}
            </button>
          )}
          <button ref={okButtonRef} type="button" className={okClass} onClick={handleOk}>
            {okLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
