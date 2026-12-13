import { Lock, Wrench, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import './EngineLockedOverlay.css';

export type EnginePatchStatus = 'patched' | 'needs_repair' | 'stock' | 'ide_unsupported' | 'not_found' | string | undefined;

export function isEngineReady(status: EnginePatchStatus): boolean {
  return status === 'patched';
}

/** Biểu tượng ổ khóa nhỏ cạnh tên tab/chức năng đang bị khóa do chưa kích hoạt AMD+ Engine. */
export function EngineTabLock() {
  return (
    <span className="engine-lock-tab-badge" title="Cần kích hoạt AMD+ Engine" aria-label="Đang khóa">
      <Lock size={12} />
    </span>
  );
}

interface EngineLockedOverlayProps {
  status: EnginePatchStatus;
  /** Tên nhóm chức năng bị khóa, hiển thị trong thông báo. */
  featureLabel: string;
  /** Có thể bấm kích hoạt ngay không (Antigravity hợp lệ, có Node, không bận). */
  canActivate: boolean;
  busy?: boolean;
  onActivate: (mode: 'install' | 'update') => void;
  children: ReactNode;
}

/**
 * Khóa toàn bộ vùng chức năng phụ thuộc AMD+ Engine cho đến khi Engine được kích hoạt.
 * Nội dung bên dưới được đặt `inert` nên không thể bấm/tab vào bất kỳ công tắc nào.
 */
export function EngineLockedOverlay({
  status,
  featureLabel,
  canActivate,
  busy = false,
  onActivate,
  children,
}: EngineLockedOverlayProps) {
  const locked = !isEngineReady(status);
  if (!locked) return <>{children}</>;

  const needsRepair = status === 'needs_repair';
  const unsupported = status === 'ide_unsupported' || status === 'not_found' || status == null;
  const title = needsRepair ? 'AMD+ Engine cần được vá lại' : 'Cần kích hoạt AMD+ Engine';
  const description = unsupported
    ? `Chưa phát hiện Antigravity Desktop hợp lệ. "${featureLabel}" sẽ mở khóa sau khi AMD+ Engine được kích hoạt trên Antigravity Desktop.`
    : needsRepair
      ? `Antigravity vừa cập nhật nên AMD+ Engine cần vá lại. "${featureLabel}" đang bị khóa để tránh lỗi cho đến khi vá xong.`
      : `"${featureLabel}" chỉ hoạt động khi AMD+ Engine đã được kích hoạt. Các chức năng bên dưới đang bị khóa.`;

  return (
    <div className="engine-lock-wrap is-locked">
      <div className="engine-lock-content" inert aria-disabled="true">
        {children}
      </div>
      <div className="engine-lock-overlay" role="region" aria-label={title}>
        <div className="engine-lock-card">
          <span className="engine-lock-icon" aria-hidden="true"><Lock size={22} /></span>
          <h3>{title}</h3>
          <p>{description}</p>
          {!unsupported ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canActivate || busy}
              onClick={() => onActivate(needsRepair ? 'update' : 'install')}
            >
              {needsRepair ? <Wrench size={15} /> : <Zap size={15} />}
              <span>
                {busy
                  ? 'Đang xử lý…'
                  : needsRepair
                    ? 'Vá lại AMD+ Engine'
                    : 'Kích hoạt AMD+ Engine'}
              </span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
