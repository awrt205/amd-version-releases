import { createPortal } from 'react-dom';
import { AlertTriangle, Download, PackageOpen, X } from 'lucide-react';
import './ResourceInstallGuardModal.css';

export interface ResourceInstallGuardPrompt {
  title?: string;
  resourceName: string;
  description: string;
  actionLabel?: string;
  onInstall: () => void | Promise<void>;
}

interface ResourceInstallGuardModalProps {
  prompt: ResourceInstallGuardPrompt | null;
  busy?: boolean;
  onClose: () => void;
}

export function ResourceInstallGuardModal({
  prompt,
  busy = false,
  onClose,
}: ResourceInstallGuardModalProps) {
  if (!prompt || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="amd-resource-guard-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={prompt.title || 'Chưa cài đặt tài nguyên cần thiết'}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="amd-resource-guard-modal">
        <div className="amd-resource-guard-head">
          <span className="amd-resource-guard-icon" aria-hidden="true">
            <AlertTriangle size={20} />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3>{prompt.title || 'Chưa cài đặt tài nguyên cần thiết'}</h3>
            <p className="amd-resource-guard-sub">{prompt.description}</p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ padding: '4px 6px', minHeight: 28 }}
            disabled={busy}
            onClick={onClose}
            aria-label="Đóng"
          >
            <X size={14} />
          </button>
        </div>

        <div className="amd-resource-guard-missing">
          <PackageOpen size={16} style={{ color: 'var(--primary)', flexShrink: 0 }} />
          <span>
            Tài nguyên đang thiếu: <strong>{prompt.resourceName}</strong>
          </span>
        </div>

        <div className="amd-resource-guard-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy}
            onClick={onClose}
          >
            <span>Để sau</span>
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={() => {
              void Promise.resolve(prompt.onInstall()).finally(() => {
                onClose();
              });
            }}
          >
            <Download size={14} />
            <span>{busy ? 'Đang cài đặt...' : prompt.actionLabel || 'Cài đặt tài nguyên cần thiết'}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
