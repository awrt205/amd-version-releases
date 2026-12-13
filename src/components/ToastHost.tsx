import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useToastStore, type ToastItem, type ToastKind } from '../stores/useToastStore';
import './ToastHost.css';

const KIND_TITLE: Record<ToastKind, string> = {
  success: 'Thành công',
  info: 'Thông báo',
  warning: 'Cảnh báo',
  error: 'Có lỗi xảy ra',
};

function KindIcon({ kind }: { kind: ToastKind }) {
  switch (kind) {
    case 'success':
      return <CheckCircle2 size={18} />;
    case 'warning':
      return <AlertTriangle size={18} />;
    case 'error':
      return <XCircle size={18} />;
    default:
      return <Info size={18} />;
  }
}

const EXIT_ANIMATION_MS = 220;

function ToastCard({ item }: { item: ToastItem }) {
  const dismiss = useToastStore((state) => state.dismiss);
  const [leaving, setLeaving] = useState(false);
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(item.duration);
  const startedAtRef = useRef(0);

  // Khi gộp thông báo trùng (revision tăng) → chạy lại thời gian từ đầu.
  useEffect(() => {
    remainingRef.current = item.duration;
    setLeaving(false);
  }, [item.revision, item.duration]);

  useEffect(() => {
    if (paused || leaving) return;
    startedAtRef.current = Date.now();
    const timer = window.setTimeout(() => setLeaving(true), remainingRef.current);
    return () => {
      window.clearTimeout(timer);
      remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
    };
  }, [paused, leaving, item.revision]);

  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => dismiss(item.id), EXIT_ANIMATION_MS);
    return () => window.clearTimeout(timer);
  }, [leaving, dismiss, item.id]);

  return (
    <div
      className={`app-toast app-toast-${item.kind}${leaving ? ' is-leaving' : ''}${paused ? ' is-paused' : ''}`}
      role={item.kind === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <span className="app-toast-icon" aria-hidden="true"><KindIcon kind={item.kind} /></span>
      <div className="app-toast-body">
        <div className="app-toast-title">
          <span>{item.title ?? KIND_TITLE[item.kind]}</span>
          {item.count > 1 ? <span className="app-toast-count">×{item.count}</span> : null}
        </div>
        <div className="app-toast-message">{item.message}</div>
      </div>
      <button type="button" className="app-toast-close" aria-label="Đóng thông báo" onClick={() => setLeaving(true)}>
        <X size={14} />
      </button>
      <span
        key={item.revision}
        className="app-toast-progress"
        style={{ animationDuration: `${item.duration}ms` }}
        aria-hidden="true"
      />
    </div>
  );
}

/** Vùng hiển thị toast góc trên bên phải, nằm trên mọi modal. */
export function ToastHost() {
  const toasts = useToastStore((state) => state.toasts);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="app-toast-region" aria-live="polite">
      {toasts.map((item) => <ToastCard key={item.id} item={item} />)}
    </div>,
    document.body,
  );
}
