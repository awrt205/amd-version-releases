import { openUrl } from '@tauri-apps/plugin-opener';
import { Check, ChevronDown, Copy, ExternalLink, Eye, EyeOff, RefreshCw, X } from 'lucide-react';
import { useEffect, useId, useRef, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useEscCloseTopmost } from '../hooks/useEscClose';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
import {
  ANTIGRAVITY_ACCOUNT_NOTE_MAX_LENGTH,
  formatAntigravityMailPreviewTime,
  formatMfaRecordOption,
  type AntigravityAccountNoteFormState,
  type AntigravityAccountNoteMailPreviewState,
} from '../pages/antigravityAccountOverviewModel';
import { loadSavedMfaRecords } from '../services/mfaRecoveryService';
import { getMfaOtpToken, type MfaRecord } from '../utils/mfaVault';
import { ModalErrorMessage } from './ModalErrorMessage';

interface AccountNoteDialogProps {
  activeAccountNoteEmail: string;
  displayEmail: string;
  descriptionEmail?: string;
  activeAccountNoteForm: AntigravityAccountNoteFormState;
  accountNoteReadStatus: 'ready' | 'loading' | 'failed';
  accountNoteError: string | null;
  accountNoteErrorScrollKey?: number;
  accountNoteFieldError: string | null;
  accountNoteCopiedKey: string | null;
  accountNotePasswordVisible: boolean;
  accountNoteSecretVisible: boolean;
  accountNoteMfaPickerOpen: boolean;
  accountNoteOtpToken: string;
  accountNoteMailPreview: AntigravityAccountNoteMailPreviewState | null;
  accountNoteMailPreviewError: string | null;
  accountNoteMailPreviewLoading: boolean;
  closeAccountNoteModal: () => void;
  copyAccountNoteValue: (key: string, value: string) => Promise<void>;
  fetchAccountNoteMailPreviewForUrl: (url: string) => Promise<void>;
  handleSaveAccountNote: () => Promise<void>;
  mfaTimeRemaining: number;
  onEmailChange?: (value: string) => void;
  pendingOAuthEmailError?: string | null;
  retryAccountNoteRead: () => void;
  savedMfaRecords: MfaRecord[];
  savingAccountNote: boolean;
  setAccountNoteMfaPickerOpen: Dispatch<SetStateAction<boolean>>;
  setAccountNotePasswordVisible: Dispatch<SetStateAction<boolean>>;
  setAccountNoteSecretVisible: Dispatch<SetStateAction<boolean>>;
  setSavedMfaRecords: (records: MfaRecord[]) => void;
  updateEditingAccountNoteForm: (patch: Partial<AntigravityAccountNoteFormState>) => void;
  auxEmail?: { value: string; onChange: (value: string) => void };
  accountBadge?: ReactNode;
}

export function AccountNoteDialog({
  activeAccountNoteEmail,
  displayEmail,
  descriptionEmail = displayEmail,
  activeAccountNoteForm,
  accountNoteReadStatus,
  accountNoteError,
  accountNoteErrorScrollKey,
  accountNoteFieldError,
  accountNoteCopiedKey,
  accountNotePasswordVisible,
  accountNoteSecretVisible,
  accountNoteMfaPickerOpen,
  accountNoteOtpToken,
  accountNoteMailPreview,
  accountNoteMailPreviewError,
  accountNoteMailPreviewLoading,
  closeAccountNoteModal,
  copyAccountNoteValue,
  fetchAccountNoteMailPreviewForUrl,
  handleSaveAccountNote,
  mfaTimeRemaining,
  onEmailChange,
  pendingOAuthEmailError,
  retryAccountNoteRead,
  savedMfaRecords,
  savingAccountNote,
  setAccountNoteMfaPickerOpen,
  setAccountNotePasswordVisible,
  setAccountNoteSecretVisible,
  setSavedMfaRecords,
  updateEditingAccountNoteForm,
  auxEmail,
  accountBadge,
}: AccountNoteDialogProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const secretField = useRef<HTMLInputElement>(null);
  useModalScrollLock(true);
  useModalFocusTrap(dialogRef, true);
  useEscCloseTopmost(!savingAccountNote, closeAccountNoteModal, dialogRef);
  useEffect(() => {
    if (accountNoteFieldError) secretField.current?.focus();
  }, [accountNoteFieldError]);

  return createPortal(
    <div className="modal-overlay">
      <div
        ref={dialogRef}
        className="modal antigravity-account-note-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id={titleId}>
            {t('accounts.accountNote.title', 'Ghi chú tài khoản')}
          </h2>
          <button
            type="button"
            className="modal-close"
            onClick={closeAccountNoteModal}
            disabled={savingAccountNote}
            aria-label={t('common.close', 'Đóng')}
          >
            <X size={18} />
          </button>
        </div>
        <div className="modal-body antigravity-account-note-body">
          <ModalErrorMessage
            message={accountNoteError}
            scrollKey={accountNoteErrorScrollKey}
          />
          {accountNoteReadStatus === 'loading' && <p role="status">{t('common.loading')}</p>}
          {accountNoteReadStatus === 'ready' && <>
          <p className="antigravity-account-note-desc">
            {t('accounts.accountNote.desc', {
              account: descriptionEmail,
              defaultValue: 'Thêm mật khẩu, 2FA, URL email, điện thoại và ghi chú khác cho {{account}}.',
            })}
          </p>
          <div className="codex-account-note-field">
            <span>{t('common.shared.columns.email', 'E-mail')}</span>
            <div className="codex-account-note-readonly-row">
              {onEmailChange ? (
                <input
                  className="codex-account-note-input"
                  type="email"
                  value={activeAccountNoteEmail}
                  onChange={(event) => onEmailChange(event.target.value)}
                  placeholder={t('accounts.oauth.pendingEmailPlaceholder', 'Nhập email tài khoản Google')}
                  disabled={savingAccountNote}
                />
              ) : (
                <span className={`codex-account-note-readonly-value ${activeAccountNoteEmail ? '' : 'is-empty'}`} title={displayEmail}>
                  {displayEmail || '-'}
                </span>
              )}
              {accountBadge}
              <button type="button" className="codex-account-note-icon-btn" onClick={() => void copyAccountNoteValue('email', activeAccountNoteEmail)} disabled={savingAccountNote || !activeAccountNoteEmail} aria-label={t('common.copy', 'Sao chép')}>
                {accountNoteCopiedKey === 'email' ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
            {pendingOAuthEmailError ? <span className="codex-account-note-field-error">{pendingOAuthEmailError}</span> : null}
          </div>
          <label className="codex-account-note-field">
            <span>{t('accounts.accountNote.passwordLabel', 'Mật khẩu')}</span>
            <div className="codex-account-note-input-row">
              <input
                className="codex-account-note-input"
                type={accountNotePasswordVisible ? 'text' : 'password'}
                value={activeAccountNoteForm.accountPassword}
                onChange={(event) => updateEditingAccountNoteForm({ accountPassword: event.target.value })}
                placeholder={t('accounts.accountNote.passwordPlaceholder', 'Mật khẩu đăng nhập hoặc tạm thời')}
                disabled={savingAccountNote}
                autoFocus
              />
              <button
                type="button"
                className="codex-account-note-icon-btn"
                onClick={() => setAccountNotePasswordVisible((value) => !value)}
                disabled={savingAccountNote}
                aria-label={accountNotePasswordVisible ? t('accounts.accountNote.hide', 'Ẩn') : t('accounts.accountNote.show', 'Hiện')}
              >
                {accountNotePasswordVisible ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
              <button
                type="button"
                className="codex-account-note-icon-btn"
                onClick={() => void copyAccountNoteValue('password', activeAccountNoteForm.accountPassword)}
                disabled={savingAccountNote || !activeAccountNoteForm.accountPassword.trim()}
                aria-label={t('common.copy', 'Sao chép')}
              >
                {accountNoteCopiedKey === 'password' ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
          </label>
          <label className="codex-account-note-field">
            <span>{t('accounts.accountNote.twoFactorSecretLabel', 'Mã bí mật 2FA')}</span>
            <div className="codex-account-note-input-row">
              <input
                ref={secretField}
                aria-invalid={Boolean(accountNoteFieldError)}
                className={`codex-account-note-input ${accountNoteFieldError ? 'has-error' : ''}`}
                type={accountNoteSecretVisible ? 'text' : 'password'}
                value={activeAccountNoteForm.twoFactorSecret}
                onChange={(event) => updateEditingAccountNoteForm({ twoFactorSecret: event.target.value })}
                placeholder={t('accounts.accountNote.twoFactorSecretPlaceholder', 'Mã Base32 hoặc URI otpauth://')}
                disabled={savingAccountNote}
              />
              <button
                type="button"
                className="codex-account-note-icon-btn"
                onClick={() => {
                  setSavedMfaRecords(loadSavedMfaRecords())
                  setAccountNoteMfaPickerOpen((value) => !value)
                }}
                disabled={savingAccountNote || savedMfaRecords.length === 0}
                aria-label={t('mfaQuick.selectLabel', 'Chọn khóa 2FA')}
              >
                <ChevronDown size={14} />
              </button>
              <button
                type="button"
                className="codex-account-note-icon-btn"
                onClick={() => setAccountNoteSecretVisible((value) => !value)}
                disabled={savingAccountNote}
                aria-label={accountNoteSecretVisible ? t('accounts.accountNote.hide', 'Ẩn') : t('accounts.accountNote.show', 'Hiện')}
              >
                {accountNoteSecretVisible ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
              <button
                type="button"
                className="codex-account-note-icon-btn"
                onClick={() => void copyAccountNoteValue('twoFactorSecret', activeAccountNoteForm.twoFactorSecret)}
                disabled={savingAccountNote || !activeAccountNoteForm.twoFactorSecret.trim()}
                aria-label={t('common.copy', 'Sao chép')}
              >
                {accountNoteCopiedKey === 'twoFactorSecret' ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
            {accountNoteMfaPickerOpen && savedMfaRecords.length > 0 ? (
              <div className="codex-account-note-mfa-picker" role="listbox">
                {savedMfaRecords.map((record) => (
                  <button
                    key={record.id}
                    type="button"
                    className={`codex-account-note-mfa-option ${record.secret.trim() === activeAccountNoteForm.twoFactorSecret.trim() ? 'is-selected' : ''}`}
                    onClick={() => {
                      updateEditingAccountNoteForm({ twoFactorSecret: record.secret })
                      setAccountNoteMfaPickerOpen(false)
                    }}
                  >
                    <span className="codex-account-note-mfa-option__main">
                      <strong>{formatMfaRecordOption(record, t('mfaQuick.unnamedSecret', 'Khóa chưa đặt tên'))}</strong>
                      {record.remark?.trim() ? <em>{record.remark}</em> : null}
                    </span>
                    <span className="codex-account-note-mfa-option__side">
                      {getMfaOtpToken(record.secret) || '••••••'}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
            {accountNoteFieldError ? (
              <span className="codex-account-note-field-error">{accountNoteFieldError}</span>
            ) : activeAccountNoteForm.twoFactorSecret.trim() && accountNoteOtpToken ? (
              <div className="codex-account-note-otp-preview">
                <span>{t('accounts.accountNote.currentOtp', 'Mã hiện tại')}</span>
                <strong>{accountNoteOtpToken}</strong>
                <button
                  type="button"
                  className="codex-account-note-icon-btn"
                  onClick={() => void copyAccountNoteValue('otp', accountNoteOtpToken)}
                  aria-label={t('common.copy', 'Sao chép')}
                >
                  {accountNoteCopiedKey === 'otp' ? <Check size={14} /> : <Copy size={14} />}
                </button>
                <em>{t('accounts.accountNote.otpRemaining', { seconds: mfaTimeRemaining, defaultValue: '{{seconds}} giây' })}</em>
              </div>
            ) : null}
          </label>
          <label className="codex-account-note-field">
            <span>{t('accounts.accountNote.mailUrlLabel', 'URL email')}</span>
            <div className="codex-account-note-input-row">
              <input
                className="codex-account-note-input"
                type="url"
                value={activeAccountNoteForm.mailUrl}
                onChange={(event) => updateEditingAccountNoteForm({ mailUrl: event.target.value })}
                placeholder={t('accounts.accountNote.mailUrlPlaceholder', 'Nhập URL trang tra cứu email mở được')}
                disabled={savingAccountNote}
              />
              <button
                type="button"
                className="codex-account-note-icon-btn"
                onClick={() => void fetchAccountNoteMailPreviewForUrl(activeAccountNoteForm.mailUrl)}
                disabled={savingAccountNote || !activeAccountNoteForm.mailUrl.trim()}
                aria-label={t('accounts.accountNote.mailPreviewRefresh', 'Làm mới email')}
              >
                <RefreshCw size={14} className={accountNoteMailPreviewLoading ? 'loading-spinner' : ''} />
              </button>
              <button
                type="button"
                className="codex-account-note-icon-btn"
                onClick={() => void openUrl(activeAccountNoteForm.mailUrl.trim())}
                disabled={savingAccountNote || !activeAccountNoteForm.mailUrl.trim()}
                aria-label={t('accounts.accountNote.mailPreviewOpen', 'Mở trong trình duyệt')}
              >
                <ExternalLink size={14} />
              </button>
              <button
                type="button"
                className="codex-account-note-icon-btn"
                onClick={() => void copyAccountNoteValue('mailUrl', activeAccountNoteForm.mailUrl)}
                disabled={savingAccountNote || !activeAccountNoteForm.mailUrl.trim()}
                aria-label={t('common.copy', 'Sao chép')}
              >
                {accountNoteCopiedKey === 'mailUrl' ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
            {accountNoteMailPreviewLoading ? (
              <div className="codex-account-note-mail-preview is-loading">{t('accounts.accountNote.mailPreviewLoading', 'Đang đọc email...')}</div>
            ) : accountNoteMailPreviewError ? (
              <span className="codex-account-note-field-error">{accountNoteMailPreviewError}</span>
            ) : accountNoteMailPreview ? (
              <div className={`codex-account-note-mail-preview ${accountNoteMailPreview.status === 'changed' ? 'is-changed' : ''}`}>
                <div className="codex-account-note-mail-preview__code">
                  <span>{t('accounts.accountNote.mailPreviewCode', 'Mã email mới nhất')}</span>
                  <strong>{accountNoteMailPreview.code}</strong>
                  <button type="button" className="codex-account-note-icon-btn" onClick={() => void copyAccountNoteValue('mailCode', accountNoteMailPreview.code)} disabled={savingAccountNote} aria-label={t('common.copy', 'Sao chép')}>
                    {accountNoteCopiedKey === 'mailCode' ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                </div>
                <p title={accountNoteMailPreview.snippet}>{accountNoteMailPreview.snippet}</p>
                <em className={`codex-account-note-mail-preview__status status-${accountNoteMailPreview.status}`}>
                  {accountNoteMailPreview.status === 'changed'
                    ? t('accounts.accountNote.mailPreviewStatusChanged', { defaultValue: 'Mã mới · {{time}}', time: formatAntigravityMailPreviewTime(accountNoteMailPreview.fetchedAt) })
                    : accountNoteMailPreview.status === 'unchanged'
                      ? t('accounts.accountNote.mailPreviewStatusUnchanged', { defaultValue: 'Không đổi · {{time}}', time: formatAntigravityMailPreviewTime(accountNoteMailPreview.fetchedAt) })
                      : t('accounts.accountNote.mailPreviewStatusInitial', { defaultValue: 'Đã lấy lúc {{time}}', time: formatAntigravityMailPreviewTime(accountNoteMailPreview.fetchedAt) })}
                </em>
                {accountNoteMailPreview.truncated ? <em>{t('accounts.accountNote.mailPreviewTruncated', 'Nội dung đã bị cắt')}</em> : null}
              </div>
            ) : null}
          </label>
          <label className="codex-account-note-field">
            <span>{t('accounts.accountNote.phoneNumberLabel', 'Điện thoại')}</span>
            <div className="codex-account-note-input-row">
              <input
                className="codex-account-note-input"
                type="tel"
                value={activeAccountNoteForm.phoneNumber}
                onChange={(event) => updateEditingAccountNoteForm({ phoneNumber: event.target.value })}
                placeholder={t('accounts.accountNote.phoneNumberPlaceholder', 'Số điện thoại đã liên kết')}
                disabled={savingAccountNote}
              />
              <button
                type="button"
                className="codex-account-note-icon-btn"
                onClick={() => void copyAccountNoteValue('phoneNumber', activeAccountNoteForm.phoneNumber)}
                disabled={savingAccountNote || !activeAccountNoteForm.phoneNumber.trim()}
                aria-label={t('common.copy', 'Sao chép')}
              >
                {accountNoteCopiedKey === 'phoneNumber' ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
          </label>
          {auxEmail && (
            <label className="codex-account-note-field">
              <span>{t('geminiDesktop.auxEmailLabel')}</span>
              <div className="codex-account-note-input-row">
                <input className="codex-account-note-input" type="email" value={auxEmail.value}
                  disabled={savingAccountNote} onChange={(event) => auxEmail.onChange(event.target.value)} />
                <button type="button" className="codex-account-note-icon-btn"
                  onClick={() => void copyAccountNoteValue('auxEmail', auxEmail.value)}
                  disabled={savingAccountNote || !auxEmail.value.trim()} aria-label={t('common.copy')}>
                  {accountNoteCopiedKey === 'auxEmail' ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>
            </label>
          )}
          <label className="antigravity-account-note-field">
            <span>{t('accounts.accountNote.otherNoteLabel', 'Ghi chú khác')}</span>
            <textarea
              value={activeAccountNoteForm.note}
              onChange={(event) => updateEditingAccountNoteForm({ note: event.target.value })}
              placeholder={t('accounts.accountNote.placeholder', 'Ghi chú bàn giao, email khôi phục hoặc chi tiết tài khoản')}
              maxLength={ANTIGRAVITY_ACCOUNT_NOTE_MAX_LENGTH}
              rows={4}
              disabled={savingAccountNote}
            />
            <span className="antigravity-account-note-count">
              {activeAccountNoteForm.note.length}/{ANTIGRAVITY_ACCOUNT_NOTE_MAX_LENGTH}
            </span>
          </label>
          </>}
        </div>
        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={closeAccountNoteModal}
            disabled={savingAccountNote}
          >
            {t('common.cancel', 'Hủy')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={accountNoteReadStatus === 'failed' ? retryAccountNoteRead : () => void handleSaveAccountNote()}
            disabled={savingAccountNote || accountNoteReadStatus === 'loading'}
          >
            {savingAccountNote
              ? t('common.saving', 'Đang lưu...')
              : accountNoteReadStatus === 'failed' ? t('common.retry') : t('common.save', 'Lưu')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
