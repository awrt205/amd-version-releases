import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Copy,
  Info,
  MailCheck,
  ShieldAlert,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { SingleSelectDropdown, type SingleSelectOption } from "../../SingleSelectDropdown";
import { useEscCloseTopmost } from "../../../hooks/useEscClose";
import type {
  EmailCheckResult,
  InviteSubmissionSummary,
  TeamMember,
  TeamMutationCapabilities,
} from "../../../types/codexTeam";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function formatVnTime(iso?: string | null): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatRoleLabel(role?: string | null): string {
  switch ((role || "").trim().toLowerCase()) {
    case "account-owner":
      return "Owner";
    case "account-admin":
      return "Admin";
    case "standard-user":
      return "Member";
    default:
      return role || "—";
  }
}

export function formatSeatLabel(seat?: string | null): string {
  switch ((seat || "").trim().toLowerCase()) {
    case "default":
      return "Standard";
    case "prolite":
      return "Premium";
    case "usage_based":
      return "Usage-based";
    case "automation":
      return "Automation";
    default:
      return seat || "—";
  }
}

export function formatEmailStatusMeta(res?: EmailCheckResult | null): {
  badgeClass: string;
  label: string;
  tooltip: string;
} {
  if (!res) {
    return {
      badgeClass: "unchecked",
      label: "⚪ Chưa kiểm",
      tooltip: "Bấm 'Kiểm tra email' để hỏi máy chủ thư (SMTP RCPT, không gửi thư).",
    };
  }
  const suffix = res.smtpCode
    ? ` [SMTP ${res.smtpCode}${res.enhancedCode ? ` ${res.enhancedCode}` : ""}]`
    : "";
  const estimate = " (Kết quả ước lượng từ máy chủ thư.)";
  switch (res.status) {
    case "live":
      return {
        badgeClass: "live",
        label: "🟢 Live",
        tooltip: `${res.reason}${suffix}${estimate}`,
      };
    case "die_not_found":
      return {
        badgeClass: "die",
        label: "🔴 Die (không tồn tại)",
        tooltip: `${res.reason}${suffix}`,
      };
    case "die_disabled":
      return {
        badgeClass: "die",
        label: "🔴 Die (vô hiệu hóa)",
        tooltip: `${res.reason}${suffix}`,
      };
    case "die_no_mx":
      return {
        badgeClass: "die",
        label: "🔴 Die (không MX)",
        tooltip: `${res.reason}${suffix}`,
      };
    default:
      return {
        badgeClass: "unknown",
        label: "🟡 Không xác định",
        tooltip: `${res.reason}${suffix}${estimate}`,
      };
  }
}

export interface TeamActionConfirmConfig {
  title: string;
  description: string;
  detailNote?: string;
  tone: "info" | "warning" | "danger";
  confirmLabel: string;
  requireDoubleStep?: boolean;
  onConfirm: () => Promise<void>;
}

/** Sleek in-app confirmation modal matching AMD+ dialog style (replaces native OS MessageBox). */
export function CodexTeamActionConfirmModal(props: {
  config: TeamActionConfirmConfig;
  busy: boolean;
  onClose: () => void;
}) {
  const { config, busy, onClose } = props;
  const [step, setStep] = useState<1 | 2>(1);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useEscCloseTopmost(true, () => {
    if (!busy) onClose();
  }, dialogRef);

  const isSecondStepNeeded = Boolean(config.requireDoubleStep) && step === 1;

  return (
    <div className="codex-team-submodal-backdrop" onClick={() => !busy && onClose()}>
      <div
        ref={dialogRef}
        className="codex-team-submodal"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="codex-team-submodal-header">
          <div className="codex-team-submodal-title">
            {config.tone === "danger" ? (
              <ShieldAlert size={18} className="codex-team-danger-icon" />
            ) : config.tone === "warning" ? (
              <AlertTriangle size={18} className="codex-team-warn-icon" />
            ) : (
              <Info size={18} className="codex-team-info-icon" />
            )}
            <h3>
              {config.title}
              {config.requireDoubleStep ? ` (Bước ${step}/2)` : ""}
            </h3>
          </div>
          <button
            type="button"
            className="modal-close"
            disabled={busy}
            onClick={onClose}
            aria-label="Đóng"
          >
            <X size={16} />
          </button>
        </div>
        <div className="codex-team-submodal-body">
          <p style={{ margin: 0 }}>{config.description}</p>
          {config.detailNote && (
            <div className={`codex-team-inline-alert ${config.tone === "danger" ? "err" : "warn"}`}>
              {config.detailNote}
            </div>
          )}
          {config.requireDoubleStep && step === 2 && (
            <div className="codex-team-inline-alert warn">
              Xác nhận lần cuối: hành động này sẽ áp dụng ngay trên OpenAI và không tự hoàn tác.
            </div>
          )}
        </div>
        <div className="codex-team-submodal-footer">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            Hủy
          </button>
          {isSecondStepNeeded ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => setStep(2)}
            >
              Tiếp tục (1/2)
            </button>
          ) : (
            <button
              type="button"
              className={config.tone === "danger" ? "btn btn-danger" : "btn btn-primary"}
              disabled={busy}
              onClick={() => void config.onConfirm()}
            >
              {busy ? "Đang xử lý..." : config.confirmLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function CodexTeamFirstUseWarning(props: {
  onAcknowledge: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useEscCloseTopmost(true, props.onClose, dialogRef);

  return (
    <div className="codex-team-submodal-backdrop">
      <div ref={dialogRef} className="codex-team-submodal" role="dialog" aria-modal="true">
        <div className="codex-team-submodal-header">
          <div className="codex-team-submodal-title">
            <AlertTriangle size={18} className="codex-team-warn-icon" />
            <h3>{t("codex.teamMembers.warning.title", "Lưu ý trước khi quản lý thành viên Team")}</h3>
          </div>
          <button type="button" className="modal-close" onClick={props.onClose} aria-label="Đóng">
            <X size={16} />
          </button>
        </div>
        <div className="codex-team-submodal-body">
          <ul className="codex-team-warning-list">
            <li>
              {t(
                "codex.teamMembers.warning.internalApi",
                "OpenAI không cung cấp API công khai cho gói Business (SCIM chỉ có ở Enterprise/Edu). Tính năng này gọi trực tiếp API nội bộ mà trang quản trị của OpenAI đang dùng — OpenAI có thể thay đổi bất cứ lúc nào.",
              )}
            </li>
            <li>
              {t(
                "codex.teamMembers.warning.manualOnly",
                "Mọi thao tác thay đổi dữ liệu đều do bạn chủ động bấm và xác nhận. Không có tác vụ nền tự động chạy.",
              )}
            </li>
            <li>
              {t(
                "codex.teamMembers.warning.billing",
                "Lưu ý chi phí: gỡ thành viên sẽ thu hồi quyền truy cập ngay lập tức, nhưng ghế vẫn bị tính phí cho tới khi Owner giảm số ghế trong mục Manage seats trên trang chính thức. Các thao tác mua thêm hoặc đổi ghế Premium không thực hiện trong ứng dụng.",
              )}
            </li>
            <li>
              {t(
                "codex.teamMembers.warning.privacy",
                "Danh sách thành viên và kết quả kiểm tra email chỉ giữ trong RAM (tự xóa khi đóng panel), không tự ghi email xuống đĩa.",
              )}
            </li>
          </ul>
        </div>
        <div className="codex-team-submodal-footer">
          <button type="button" className="btn btn-primary" onClick={props.onAcknowledge}>
            {t("codex.teamMembers.warning.confirm", "Tôi đã hiểu, tiếp tục")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function CodexTeamInviteDialog(props: {
  capabilities: TeamMutationCapabilities;
  busy: boolean;
  error: string | null;
  summary: InviteSubmissionSummary | null;
  onSubmit: (emails: string[], role: string, seatType: string | null) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [rawText, setRawText] = useState("");
  const [role, setRole] = useState("standard-user");
  const [seatType, setSeatType] = useState("default");
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useEscCloseTopmost(true, () => {
    if (!props.busy) props.onClose();
  }, dialogRef);

  const roleOptions = useMemo<SingleSelectOption[]>(() => {
    const base: SingleSelectOption[] = [{ value: "standard-user", label: "Member (standard-user)" }];
    if (props.capabilities.canChooseInviteRole) {
      base.push({ value: "account-admin", label: "Admin (account-admin)" });
    }
    return base;
  }, [props.capabilities.canChooseInviteRole]);

  const seatOptions = useMemo<SingleSelectOption[]>(() => {
    const base: SingleSelectOption[] = [{ value: "default", label: "Standard (default)" }];
    if (props.capabilities.canChooseInviteSeat) {
      base.push({ value: "usage_based", label: "Usage-based" });
    }
    return base;
  }, [props.capabilities.canChooseInviteSeat]);

  const parsed = useMemo(() => {
    const tokens = rawText
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const seen = new Set<string>();
    const valid: string[] = [];
    const invalid: string[] = [];
    let duplicates = 0;
    for (const tok of tokens) {
      if (tok.length > 512 || !EMAIL_RE.test(tok)) {
        invalid.push(tok);
        continue;
      }
      const lower = tok.toLowerCase();
      if (seen.has(lower)) {
        duplicates += 1;
      } else {
        seen.add(lower);
        valid.push(lower);
      }
    }
    return { valid, invalid, duplicates };
  }, [rawText]);

  const handleSubmit = async () => {
    if (parsed.valid.length === 0 || props.busy) return;
    const effectiveRole = props.capabilities.canChooseInviteRole ? role : "standard-user";
    const effectiveSeat = props.capabilities.canChooseInviteSeat ? seatType : null;
    await props.onSubmit(parsed.valid, effectiveRole, effectiveSeat);
  };

  return (
    <div className="codex-team-submodal-backdrop" onClick={() => !props.busy && props.onClose()}>
      <div
        ref={dialogRef}
        className="codex-team-submodal codex-team-submodal--wide"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="codex-team-submodal-header">
          <div className="codex-team-submodal-title">
            <UserPlus size={18} className="codex-team-info-icon" />
            <h3>{t("codex.teamMembers.invite.title", "Mời thành viên vào Team")}</h3>
          </div>
          <button
            type="button"
            className="modal-close"
            disabled={props.busy}
            onClick={props.onClose}
            aria-label="Đóng"
          >
            <X size={16} />
          </button>
        </div>

        <div className="codex-team-submodal-body">
          <div>
            <label className="codex-team-field-label">
              {t("codex.teamMembers.invite.emailsLabel", "Danh sách email (ngăn cách bằng dấu phẩy hoặc xuống dòng)")}
            </label>
            <textarea
              className="codex-team-textarea"
              rows={5}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="user1@gmail.com&#10;user2@company.com"
              disabled={props.busy}
            />
          </div>
          <div className="codex-team-parse-stats">
            <span className="ok">Hợp lệ: {parsed.valid.length}</span>
            {parsed.duplicates > 0 && <span className="warn">Trùng đã bỏ: {parsed.duplicates}</span>}
            {parsed.invalid.length > 0 && (
              <span className="err">Sai định dạng: {parsed.invalid.length}</span>
            )}
          </div>
          {parsed.invalid.length > 0 && (
            <div className="codex-team-inline-alert warn">
              Email sai định dạng: {parsed.invalid.slice(0, 6).join(", ")}
              {parsed.invalid.length > 6 ? ` (+${parsed.invalid.length - 6})` : ""}
            </div>
          )}

          <div className="codex-team-form-grid">
            <div>
              <label className="codex-team-field-label">Vai trò</label>
              <SingleSelectDropdown
                variant="compact"
                ariaLabel="Chọn vai trò mời"
                value={props.capabilities.canChooseInviteRole ? role : "standard-user"}
                options={roleOptions}
                disabled={!props.capabilities.canChooseInviteRole || props.busy}
                onChange={setRole}
              />
            </div>
            <div>
              <label className="codex-team-field-label">Loại ghế</label>
              <SingleSelectDropdown
                variant="compact"
                ariaLabel="Chọn loại ghế mời"
                value={props.capabilities.canChooseInviteSeat ? seatType : "default"}
                options={seatOptions}
                disabled={!props.capabilities.canChooseInviteSeat || props.busy}
                onChange={setSeatType}
              />
            </div>
          </div>

          {!props.capabilities.canChooseInviteSeat && (
            <p className="codex-team-muted-note">
              Vai trò Admin chỉ mời được Member với loại ghế mặc định (không mua thêm ghế).
            </p>
          )}

          {props.error && <div className="codex-team-inline-alert err">{props.error}</div>}

          {props.summary && (
            <div className="codex-team-invite-summary">
              <div className="codex-team-summary-group ok">
                <strong>Đã mời ({props.summary.invitedEmails.length}):</strong>{" "}
                {props.summary.invitedEmails.length > 0
                  ? props.summary.invitedEmails.join(", ")
                  : "—"}
              </div>
              <div className="codex-team-summary-group warn">
                <strong>Đã là thành viên ({props.summary.alreadyMemberEmails.length}):</strong>{" "}
                {props.summary.alreadyMemberEmails.length > 0
                  ? props.summary.alreadyMemberEmails.join(", ")
                  : "—"}
              </div>
              <div className="codex-team-summary-group err">
                <strong>Lỗi ({props.summary.erroredEmails.length}):</strong>{" "}
                {props.summary.erroredEmails.length > 0
                  ? props.summary.erroredEmails
                      .map((e) => `${e.email_address} (${e.error})`)
                      .join("; ")
                  : "—"}
              </div>
            </div>
          )}
        </div>

        <div className="codex-team-submodal-footer">
          <button type="button" className="btn btn-secondary" disabled={props.busy} onClick={props.onClose}>
            Đóng
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={parsed.valid.length === 0 || props.busy}
            onClick={() => void handleSubmit()}
          >
            {props.busy ? "Đang gửi lời mời..." : `Gửi lời mời (${parsed.valid.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}

export function CodexTeamRemoveDialog(props: {
  mode: "single" | "bulk";
  singleMember?: TeamMember | null;
  bulkEmails?: string[];
  busy: boolean;
  error: string | null;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const [confirmInput, setConfirmInput] = useState("");
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useEscCloseTopmost(true, () => {
    if (!props.busy) props.onClose();
  }, dialogRef);

  const expectedText =
    props.mode === "single"
      ? (props.singleMember?.email || "").trim()
      : String(props.bulkEmails?.length ?? 0);

  const isMatched =
    props.mode === "single"
      ? confirmInput.trim().toLowerCase() === expectedText.toLowerCase() && expectedText.length > 0
      : confirmInput.trim() === expectedText && Number(expectedText) > 0;

  return (
    <div className="codex-team-submodal-backdrop" onClick={() => !props.busy && props.onClose()}>
      <div
        ref={dialogRef}
        className="codex-team-submodal"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="codex-team-submodal-header">
          <div className="codex-team-submodal-title">
            <ShieldAlert size={18} className="codex-team-danger-icon" />
            <h3>
              {props.mode === "single"
                ? "Xác nhận gỡ thành viên"
                : `Xác nhận gỡ hàng loạt (${props.bulkEmails?.length ?? 0} thành viên)`}
            </h3>
          </div>
          <button
            type="button"
            className="modal-close"
            disabled={props.busy}
            onClick={props.onClose}
            aria-label="Đóng"
          >
            <X size={16} />
          </button>
        </div>
        <div className="codex-team-submodal-body">
          <div className="codex-team-inline-alert warn">
            Người bị gỡ sẽ mất quyền truy cập ngay lập tức, nhưng{" "}
            <strong>ghế vẫn bị tính phí cho tới khi Owner bỏ ghế trong Manage seats</strong>.
          </div>

          {props.mode === "single" && props.singleMember ? (
            <p style={{ margin: 0 }}>
              Nhập lại chính xác email <code>{props.singleMember.email}</code> để xác nhận gỡ:
            </p>
          ) : (
            <>
              <div className="codex-team-bulk-preview">
                {(props.bulkEmails || []).slice(0, 12).map((em) => (
                  <span key={em} className="codex-team-chip">
                    {em}
                  </span>
                ))}
                {(props.bulkEmails?.length ?? 0) > 12 && (
                  <span className="codex-team-chip">+{(props.bulkEmails?.length ?? 0) - 12} khác</span>
                )}
              </div>
              <p style={{ margin: 0 }}>
                Nhập chính xác số lượng <code>{expectedText}</code> để xác nhận gửi tác vụ gỡ hàng loạt:
              </p>
            </>
          )}

          <input
            type="text"
            className="codex-team-input"
            value={confirmInput}
            onChange={(e) => setConfirmInput(e.target.value)}
            placeholder={expectedText}
            disabled={props.busy}
          />
          {props.error && <div className="codex-team-inline-alert err">{props.error}</div>}
        </div>
        <div className="codex-team-submodal-footer">
          <button type="button" className="btn btn-secondary" disabled={props.busy} onClick={props.onClose}>
            Hủy
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={!isMatched || props.busy}
            onClick={() => void props.onConfirm()}
          >
            <Trash2 size={14} />
            {props.busy ? "Đang gỡ..." : "Xác nhận gỡ"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function CodexTeamMemberDetailDrawer(props: {
  member: TeamMember;
  emailCheck?: EmailCheckResult | null;
  capabilities: TeamMutationCapabilities;
  isSelf: boolean;
  checkingEmail: boolean;
  onCopyEmail: (email: string) => void;
  onCheckEmail: (email: string) => void;
  onChangeRole: (member: TeamMember, newRole: string) => void;
  onChangeSeat: (member: TeamMember, newSeat: string) => void;
  onRemove: (member: TeamMember) => void;
  onClose: () => void;
}) {
  const { member, emailCheck, capabilities } = props;
  const emailMeta = formatEmailStatusMeta(emailCheck);
  const managedLock = member.is_scim_managed || member.is_tenant_managed;
  const drawerRef = useRef<HTMLDivElement | null>(null);
  useEscCloseTopmost(true, props.onClose, drawerRef);

  const drawerRoleOptions = useMemo<SingleSelectOption[]>(() => {
    const opts: SingleSelectOption[] = [
      { value: "standard-user", label: "Member (standard-user)" },
      { value: "account-admin", label: "Admin (account-admin)" },
    ];
    if (member.role === "account-owner") {
      opts.push({ value: "account-owner", label: "Owner (account-owner)" });
    }
    return opts;
  }, [member.role]);

  const drawerSeatOptions = useMemo<SingleSelectOption[]>(() => {
    const opts: SingleSelectOption[] = [
      { value: "default", label: "Standard (default)" },
      { value: "usage_based", label: "Usage-based" },
    ];
    if (member.seat_type === "prolite") {
      opts.push({ value: "prolite", label: "Premium (đổi trên trang chính thức)", disabled: true });
    }
    return opts;
  }, [member.seat_type]);

  return (
    <div className="codex-team-drawer-backdrop" onClick={props.onClose}>
      <div
        ref={drawerRef}
        className="codex-team-drawer"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="codex-team-submodal-header">
          <div>
            <h3 style={{ margin: 0, fontSize: 15 }}>{member.name || member.email}</h3>
            <div className="codex-team-drawer-sub">
              <span>{member.email}</span>
              <button
                type="button"
                className="codex-team-icon-btn"
                onClick={() => props.onCopyEmail(member.email)}
                title="Sao chép email"
              >
                <Copy size={13} />
              </button>
            </div>
          </div>
          <button type="button" className="modal-close" onClick={props.onClose} aria-label="Đóng">
            <X size={16} />
          </button>
        </div>

        <div className="codex-team-drawer-body">
          <div className="codex-team-kv-grid">
            <div><span>Vai trò</span><strong>{formatRoleLabel(member.role)}</strong></div>
            <div>
              <span>Loại ghế</span>
              <strong>
                {formatSeatLabel(member.seat_type)}
                {member.pending_seat_type ? ` → ${formatSeatLabel(member.pending_seat_type)} (đang chờ)` : ""}
              </strong>
            </div>
            <div><span>Ghế thu hồi được</span><strong>{member.reclaimable_seat_type ? formatSeatLabel(member.reclaimable_seat_type) : "—"}</strong></div>
            <div><span>Dùng thử</span><strong>{member.is_trial ? "Trial" : "Không"} {member.trial_state ? JSON.stringify(member.trial_state) : ""}</strong></div>
            <div><span>Nguồn vào</span><strong>{member.creation_source || "—"}{managedLock ? " · Quản lý bởi SCIM/Tenant" : ""}</strong></div>
            <div><span>Ngày vào (VN)</span><strong>{formatVnTime(member.created_time)}</strong></div>
            <div><span>Xác minh email</span><strong>{member.verified_email === false ? "Chưa xác minh" : member.verified_email === true ? "Đã xác minh" : "—"}</strong></div>
            <div><span>Trạng thái ChatGPT</span><strong>{member.deactivated_time ? `Vô hiệu hóa (${formatVnTime(member.deactivated_time)})` : "Hoạt động"}</strong></div>
            <div><span>Hạn mức (credit_limits)</span><code>{member.credit_limits != null ? JSON.stringify(member.credit_limits) : "—"}</code></div>
            <div><span>Mức dùng tháng trước</span><code>{member.last_month_usage != null ? JSON.stringify(member.last_month_usage) : "—"}</code></div>
            <div><span>User ID</span><code>{member.id || "—"}</code></div>
            <div><span>Account User ID</span><code>{member.account_user_id || "—"}</code></div>
          </div>

          <div className="codex-team-email-detail-box">
            <div className="codex-team-email-detail-head">
              <strong>Trạng thái Email (SMTP)</strong>
              <button
                type="button"
                className="btn btn-secondary compact"
                disabled={props.checkingEmail}
                onClick={() => props.onCheckEmail(member.email)}
              >
                <MailCheck size={13} />
                {props.checkingEmail ? "Đang kiểm..." : "Kiểm tra email"}
              </button>
            </div>
            <div className={`codex-team-email-pill ${emailMeta.badgeClass}`}>{emailMeta.label}</div>
            {emailCheck && (
              <div className="codex-team-email-raw">
                <div>Lý do: {emailCheck.reason}</div>
                <div>
                  Mã SMTP: <code>{emailCheck.smtpCode ?? "—"}</code> · Enhanced:{" "}
                  <code>{emailCheck.enhancedCode ?? "—"}</code> · MX: <code>{emailCheck.mx ?? "—"}</code>
                </div>
                <div>Kiểm lúc: {formatVnTime(emailCheck.checkedAt)}{emailCheck.fromCache ? " (RAM cache)" : ""}</div>
              </div>
            )}
          </div>

          <div className="codex-team-drawer-actions">
            {capabilities.canChangeRole && !managedLock && !props.isSelf && (
              <div className="codex-team-action-row">
                <label>Đổi vai trò</label>
                <SingleSelectDropdown
                  variant="compact"
                  ariaLabel="Đổi vai trò thành viên"
                  value={member.role}
                  options={drawerRoleOptions}
                  onChange={(val) => props.onChangeRole(member, val)}
                />
              </div>
            )}
            {capabilities.canChangeSeat && !managedLock && (
              <div className="codex-team-action-row">
                <label>Đổi loại ghế</label>
                <SingleSelectDropdown
                  variant="compact"
                  ariaLabel="Đổi loại ghế thành viên"
                  value={member.seat_type || "default"}
                  options={drawerSeatOptions}
                  onChange={(val) => props.onChangeSeat(member, val)}
                />
              </div>
            )}
            {capabilities.canRemoveMember && !managedLock && !props.isSelf && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => props.onRemove(member)}
              >
                <Trash2 size={14} />
                Gỡ thành viên khỏi workspace
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
