import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useProgressStore } from '../stores/useProgressStore';
import './ProgressHost.css';

/** Chỉ hiện popup nếu tác vụ kéo dài hơn ngưỡng này (tránh nháy với thao tác rất nhanh). */
const SHOW_DELAY_MS = 250;

/** Popup thanh tiến trình nổi giữa màn hình; tự ẩn khi không còn tác vụ nào đang chạy. */
export function ProgressHost() {
  const entries = useProgressStore((state) => state.entries);
  const current = entries[entries.length - 1] ?? null;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!current) {
      setVisible(false);
      return;
    }
    const elapsed = Date.now() - current.startedAt;
    if (elapsed >= SHOW_DELAY_MS) {
      setVisible(true);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), SHOW_DELAY_MS - elapsed);
    return () => window.clearTimeout(timer);
  }, [current]);

  if (!current || !visible || typeof document === 'undefined') return null;
  const determinate = typeof current.percent === 'number' && Number.isFinite(current.percent);
  const percent = determinate ? Math.max(0, Math.min(100, current.percent as number)) : 0;

  return createPortal(
    <div className="app-progress-overlay" role="presentation">
      <div className="app-progress-card" role="status" aria-live="polite" aria-busy="true">
        <span className="app-progress-icon" aria-hidden="true"><Loader2 size={20} className="app-progress-spin" /></span>
        <div className="app-progress-body">
          <div className="app-progress-title">
            <span>Đang xử lý</span>
            {entries.length > 1 ? <span className="app-progress-count">{entries.length} tác vụ</span> : null}
            {determinate ? <span className="app-progress-percent">{Math.round(percent)}%</span> : null}
          </div>
          <div className="app-progress-text">{current.text}</div>
          <div className={`app-progress-track${determinate ? '' : ' is-indeterminate'}`}>
            <div className="app-progress-fill" style={determinate ? { width: `${percent}%` } : undefined} />
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
