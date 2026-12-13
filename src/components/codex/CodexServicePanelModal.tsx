import { Copy, Eye, EyeOff, X } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

export interface CodexServicePanelMetricItem {
  key: string;
  label: string;
  value: string;
  meta?: string;
  rawKey?: string;
}

export interface CodexServicePanelActionItem {
  key: string;
  label: string;
  variant?: "primary" | "secondary";
  icon?: ReactNode;
  disabled?: boolean;
  onClick: () => void;
}

interface CodexServicePanelModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  baseUrl: string;
  apiKeyDisplay: string;
  rawApiKey?: string;
  apiKeyVisible?: boolean;
  onClose: () => void;
  onToggleApiKeyVisible?: () => void;
  coreMetrics: CodexServicePanelMetricItem[];
  detailMetrics: CodexServicePanelMetricItem[];
  actions: CodexServicePanelActionItem[];
  connectionExtra?: ReactNode;
  emptyDetailText?: string;
}

export function CodexServicePanelModal({
  open,
  title,
  subtitle,
  baseUrl,
  apiKeyDisplay,
  rawApiKey,
  apiKeyVisible = false,
  onClose,
  onToggleApiKeyVisible,
  coreMetrics,
  detailMetrics,
  actions,
  connectionExtra,
  emptyDetailText,
}: CodexServicePanelModalProps) {
  const { t } = useTranslation();
  if (!open) return null;

  return (
    <div className="modal-overlay">
      <div
        className="modal-content amdpit-api-panel-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header amdpit-api-panel-header">
          <div>
            <h2>{title}</h2>
            {subtitle ? (
              <span className="amdpit-api-panel-subtitle">{subtitle}</span>
            ) : null}
          </div>
          <button
            className="modal-close"
            onClick={onClose}
            aria-label={t("common.close", "Đóng")}
          >
            <X />
          </button>
        </div>

        <div className="amdpit-api-panel-body">
          <section className="amdpit-api-connection-card">
            <div className="amdpit-api-connection-row">
              <span>{t("codex.localAccess.baseUrl", "Địa chỉ")}</span>
              <code title={baseUrl}>{baseUrl}</code>
              <button
                type="button"
                className="folder-icon-btn amdpit-api-icon-btn"
                onClick={() =>
                  void navigator.clipboard.writeText(baseUrl).catch(() => {})
                }
                title={t("common.copy", "Sao chép")}
              >
                <Copy size={14} />
              </button>
            </div>
            <div className="amdpit-api-connection-row">
              <span>{t("codex.localAccess.apiKey", "Khóa")}</span>
              <code title={apiKeyVisible ? rawApiKey || "" : ""}>
                {apiKeyDisplay}
              </code>
              <div className="amdpit-api-connection-actions">
                {onToggleApiKeyVisible ? (
                  <button
                    type="button"
                    className="folder-icon-btn amdpit-api-icon-btn"
                    onClick={onToggleApiKeyVisible}
                    title={
                      apiKeyVisible
                        ? t("codex.localAccess.hideKey", "Ẩn khóa")
                        : t("codex.localAccess.showKey", "Hiện khóa")
                    }
                  >
                    {apiKeyVisible ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="folder-icon-btn amdpit-api-icon-btn"
                  onClick={() =>
                    void navigator.clipboard.writeText(rawApiKey || "").catch(() => {})
                  }
                  title={t("common.copy", "Sao chép")}
                  disabled={!rawApiKey}
                >
                  <Copy size={14} />
                </button>
              </div>
            </div>
            {connectionExtra}
          </section>

          {coreMetrics.length > 0 && <section className="amdpit-api-summary-grid compact">
            {coreMetrics.map((item) => (
              <div
                className="amdpit-api-stat-card amdpit-api-stat-card-center"
                key={item.key}
              >
                <span className="amdpit-api-card-label">{item.label}</span>
                <strong>{item.value}</strong>
                {item.meta ? <small>{item.meta}</small> : null}
              </div>
            ))}
          </section>}

          <section className="amdpit-api-panel-section">
            <div className="amdpit-api-section-head">
              <strong>
                {t("codex.modelProviders.usage.rawFields", "Dữ liệu dịch vụ")}
              </strong>
            </div>
            <div className="amdpit-api-usage-card-grid">
              {detailMetrics.length > 0 ? (
                detailMetrics.map((item) => (
                  <div className="amdpit-api-usage-card" key={item.key}>
                    <span className="amdpit-api-card-label">{item.label}</span>
                    <strong>{item.value}</strong>
                    {item.rawKey ? <small>{item.rawKey}</small> : null}
                  </div>
                ))
              ) : (
                <div className="amdpit-api-empty-row">
                  {emptyDetailText || t("codex.amdpitApi.noStats", "Chưa có thống kê")}
                </div>
              )}
            </div>
          </section>
        </div>

        <div className="modal-footer amdpit-api-panel-footer">
          {actions.map((action) => (
            <button
              key={action.key}
              className={`btn ${action.variant === "primary" ? "btn-primary" : "btn-secondary"}`}
              onClick={action.onClick}
              disabled={action.disabled}
            >
              {action.icon}
              {action.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
