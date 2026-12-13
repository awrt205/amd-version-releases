import './WorkbuddyCodexNativeModal.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, RefreshCw, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useEscCloseTopmost } from '../../hooks/useEscClose';
import { ModalErrorMessage, useModalErrorState } from '../ModalErrorMessage';
import { SingleSelectDropdown } from '../SingleSelectDropdown';
import * as codexService from '../../services/codexService';
import type { CodexWorkbuddyDelegateCatalog, CodexWorkbuddyDelegateProfile } from '../../types/codex';
import { getWorkbuddyAccountDisplayEmail, type WorkbuddyAccount } from '../../types/workbuddy';
import { buildWorkbuddyAccountPresentation } from '../../presentation/platformAccountPresentation';

interface Props {
  accounts: WorkbuddyAccount[];
  initialAccountId?: string | null;
  onClose: () => void;
}

/** A fixed-source opt-in. The legacy text-only account action is unchanged. */
export function WorkbuddyCodexNativeModal({ accounts, initialAccountId, onClose }: Props) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  const active = useRef(true);
  const [accountId, setAccountId] = useState(initialAccountId ?? accounts[0]?.id ?? '');
  const [catalog, setCatalog] = useState<CodexWorkbuddyDelegateCatalog | null>(null);
  const [modelId, setModelId] = useState('');
  const [effort, setEffort] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [profiles, setProfiles] = useState<CodexWorkbuddyDelegateProfile[]>([]);
  const [revokedProfileIds, setRevokedProfileIds] = useState<Set<string>>(() => new Set());
  const selectedExists = accounts.some((account) => account.id === accountId);
  const error = useModalErrorState();
  const close = () => { if (!busy) onClose(); };
  useEscCloseTopmost(true, close, dialog);

  const describeError = (value: unknown) => {
    const code = String(value);
    const keyErrorPrefix = 'WORKBUDDY_DELEGATE_KEY_ERROR: ';
    if (code.startsWith(keyErrorPrefix)) return code.slice(keyErrorPrefix.length);
    if (code.includes('NATIVE_SERVICE_REQUIRED')) return t('workbuddy.nativeCodex.nativeRequired', 'Trước tiên, hãy tạo và bật dịch vụ Native Rust trên trang dịch vụ API. Chế độ sẽ không tự động thay đổi.');
    if (code.includes('ENTERPRISE_UNSUPPORTED')) return t('workbuddy.nativeCodex.enterpriseUnsupported', 'Phiên bản đầu tiên chưa bảo đảm ràng buộc chính xác với bên thuê doanh nghiệp; chỉ hỗ trợ tài khoản WorkBuddy cá nhân.');
    if (code.includes('KEY_REVOKED_FILES_PRESERVED')) return t('workbuddy.nativeCodex.revokedFilesPreserved', 'Key chuyên dụng đã được thu hồi. Các tệp cấu hình đã bị sửa đổi hoặc không thể dọn dẹp an toàn, nên toàn bộ tệp đã sửa và dữ liệu phiên đều được giữ lại. Bạn có thể kiểm tra tệp rồi thử khôi phục lại.');
    if (code.includes('PROFILE_NOT_OWNED')) return t('workbuddy.nativeCodex.notOwned', 'Bằng chứng sở hữu cấu hình không khớp với Key chuyên dụng. Không có Key nào bị thay đổi. Hãy kiểm tra dấu xác nhận quyền sở hữu trong thư mục cấu hình.');
    if (code.includes('PROFILE_CHANGED')) return t('workbuddy.nativeCodex.profileChanged', 'Cấu hình độc lập này đã bị sửa đổi. Chương trình sẽ không ghi đè thay đổi của bạn.');
    if (code.includes('MODEL_OR_EFFORT_UNAVAILABLE')) return t('workbuddy.nativeCodex.selectionChanged', 'Mô hình hoặc mức suy luận không còn khả dụng. Hãy tải lại danh mục và chọn lại.');
    if (code.includes('SOURCE_UNAVAILABLE')) return t('workbuddy.nativeCodex.sourceUnavailable', 'Tài khoản nguồn WorkBuddy này không khả dụng. Hãy kiểm tra trạng thái đăng nhập. Hệ thống sẽ không thử tài khoản khác.');
    return t('workbuddy.nativeCodex.operationFailed', 'Thao tác thất bại. Hãy kiểm tra WorkBuddy CLI đã được cài đặt và tài khoản còn hợp lệ, rồi tải lại danh mục.');
  };

  const refreshProfiles = async () => {
    try {
      const result = await codexService.listCodexWorkbuddyDelegateProfiles();
      if (active.current) setProfiles(result);
    } catch (cause) { if (active.current) error.report(describeError(cause)); }
  };

  const loadCatalog = async (source: string, selectedModel?: string) => {
    const sequence = ++request.current;
    error.clear();
    setLoading(true);
    setEffort('');
    try {
      const result = await codexService.getCodexWorkbuddyDelegateCatalog(source, selectedModel);
      if (!active.current || request.current !== sequence) return;
      setCatalog(result);
      setModelId(result.currentModelId);
      // This is a visible initial selection from the exact model's live options,
      // not a translation of an unsupported user-selected effort.
      setEffort(result.currentReasoningEffort && result.reasoningEfforts.includes(result.currentReasoningEffort)
        ? result.currentReasoningEffort : result.reasoningEfforts[0] ?? '');
    } catch (cause) {
      if (active.current && request.current === sequence) {
        setCatalog(null);
        error.report(describeError(cause));
      }
    } finally {
      if (active.current && request.current === sequence) setLoading(false);
    }
  };

  useEffect(() => {
    active.current = true;
    void refreshProfiles();
    return () => { active.current = false; request.current += 1; };
  }, []);

  useEffect(() => {
    setCatalog(null);
    setModelId('');
    setEffort('');
    if (accountId && selectedExists) void loadCatalog(accountId);
    else setLoading(false);
    return () => { request.current += 1; };
  }, [accountId, selectedExists]);

  const create = async () => {
    if (busy || loading || !accountId || !modelId || !effort) return;
    setBusy(true);
    error.clear();
    try {
      const profile = await codexService.createCodexWorkbuddyDelegateProfile(accountId, modelId, effort);
      if (active.current) setProfiles((current) => [...current, profile]);
    } catch (cause) {
      if (active.current) {
        error.report(describeError(cause));
        // A service-start error may follow a committed isolated profile. Keep
        // the managed restore entry reachable instead of hiding the transaction.
        void refreshProfiles();
      }
    } finally { if (active.current) setBusy(false); }
  };

  const restore = async (profile: CodexWorkbuddyDelegateProfile) => {
    if (busy) return;
    setBusy(true);
    error.clear();
    try {
      await codexService.restoreCodexWorkbuddyDelegateProfile(profile.id);
      if (active.current) setProfiles((current) => current.filter((item) => item.id !== profile.id));
    } catch (cause) {
      if (active.current) {
        if (String(cause).includes('KEY_REVOKED_FILES_PRESERVED')) {
          setRevokedProfileIds((current) => new Set([...current, profile.id]));
        }
        error.report(describeError(cause));
      }
    }
    finally { if (active.current) setBusy(false); }
  };

  const selected = accounts.find((account) => account.id === accountId);
  const enterprise = Boolean(selected?.enterprise_id);
  const planBadges = useMemo(() => {
    const map = new Map<string, { label: string; className: string }>();
    for (const account of accounts) {
      const { planLabel, planClass } = buildWorkbuddyAccountPresentation(account, t);
      if (planLabel) {
        map.set(account.id, { label: planLabel, className: planClass });
      }
    }
    return map;
  }, [accounts, t]);
  const accountOptions = useMemo(
    () =>
      accounts.map((account) => {
        const badge = planBadges.get(account.id);
        return {
          value: account.id,
          label: getWorkbuddyAccountDisplayEmail(account),
          badge: badge ? (
            <span className={`tier-badge account-picker-plan ${badge.className}`}>{badge.label}</span>
          ) : undefined,
        };
      }),
    [accounts, planBadges],
  );
  const modelOptions = useMemo(
    () =>
      (catalog?.models ?? []).map((model) => ({
        value: model.id,
        label: `${model.name} (${model.id})`,
      })),
    [catalog],
  );
  const effortOptions = useMemo(
    () =>
      (catalog?.reasoningEfforts ?? []).map((value) => ({
        value,
        label: value,
      })),
    [catalog],
  );
  const sourceUnavailable = (source?: WorkbuddyAccount) => !source
    || Boolean(source.enterprise_id)
    || (source.expires_at != null && source.expires_at <= Date.now())
    || (source.status != null && !['normal', 'active', 'ok'].includes(source.status));
  return createPortal(
    <div className="modal-overlay">
      <div ref={dialog} className="modal modal-content workbuddy-codex-native-modal" role="dialog" aria-modal="true" aria-labelledby="workbuddy-native-codex-title">
        <div className="modal-header">
          <h2 id="workbuddy-native-codex-title">{t('workbuddy.nativeCodex.title', 'WorkBuddy → Codex — cầu nối công cụ gốc')}</h2>
          <button type="button" className="modal-close" disabled={busy} onClick={close} aria-label={t('common.close', 'Đóng')}><X size={18} /></button>
        </div>
        <div className="modal-body">
          <p>{t('workbuddy.nativeCodex.scope', 'Tạo Key cục bộ chuyên dụng gắn với một tài khoản nguồn cố định và CODEX_HOME độc lập. Codex tự thực thi công cụ. Mã thông báo WorkBuddy không được ghi vào cấu hình Codex; thông tin đăng nhập mặc định và Key chính của dịch vụ API cũng không bị thay đổi.')}</p>
          <ModalErrorMessage message={error.message} scrollKey={error.scrollKey} />
          <div className="form-group">
            <span className="workbuddy-codex-native-field-label">{t('workbuddy.nativeCodex.account', 'Tài khoản nguồn WorkBuddy')}</span>
            <SingleSelectDropdown
              className="workbuddy-codex-native-select"
              ariaLabel={t('workbuddy.nativeCodex.account', 'Tài khoản nguồn WorkBuddy')}
              value={selectedExists ? accountId : ''}
              placeholder={t('workbuddy.nativeCodex.noSourceSelected', 'Chưa có tài khoản nguồn khả dụng; bạn vẫn có thể quản lý các cấu hình đã tạo')}
              options={accountOptions}
              disabled={busy || loading || accounts.length === 0}
              onChange={(nextAccountId) => setAccountId(nextAccountId)}
            />
          </div>
          {enterprise && <p role="note">{t('workbuddy.nativeCodex.enterpriseUnsupported', 'Phiên bản đầu tiên chưa bảo đảm ràng buộc chính xác với bên thuê doanh nghiệp; chỉ hỗ trợ tài khoản WorkBuddy cá nhân.')}</p>}
          <div className="form-group">
            <span className="workbuddy-codex-native-field-label">{t('workbuddy.nativeCodex.model', 'Mô hình hiện có của CLI')}</span>
            <SingleSelectDropdown
              className="workbuddy-codex-native-select"
              ariaLabel={t('workbuddy.nativeCodex.model', 'Mô hình hiện có của CLI')}
              value={modelId}
              placeholder={loading ? t('common.loading', 'Đang tải...') : t('workbuddy.nativeCodex.readCatalog', 'Hãy tải danh mục hiện tại')}
              options={modelOptions}
              disabled={busy || loading || !catalog}
              onChange={(nextModel) => {
                setModelId(nextModel);
                void loadCatalog(accountId, nextModel);
              }}
            />
          </div>
          <div className="form-group">
            <span className="workbuddy-codex-native-field-label">{t('workbuddy.nativeCodex.effort', 'Mức suy luận')}</span>
            <SingleSelectDropdown
              className="workbuddy-codex-native-select"
              ariaLabel={t('workbuddy.nativeCodex.effort', 'Mức suy luận')}
              value={effort}
              placeholder="—"
              options={effortOptions}
              disabled={busy || loading || !catalog}
              onChange={(nextEffort) => setEffort(nextEffort)}
            />
          </div>
          <p className="help-text">{t('workbuddy.nativeCodex.metadataOnly', 'Việc tải danh mục chỉ khởi tạo CLI, không gửi lời nhắc đến mô hình. Mô hình và mức suy luận sẽ được kiểm tra lại trước khi tạo. Nếu tài khoản nguồn mất hiệu lực, hệ thống báo lỗi ngay và không chuyển sang tài khoản khác. Chỉ hỗ trợ HTTP Responses. Tìm kiếm web (web_search) đã bị tắt trong cấu hình độc lập; không hỗ trợ hình ảnh, các công cụ được lưu trữ khác, compact hoặc WebSocket.')}</p>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy || loading || !accountId || !selectedExists} onClick={() => { void loadCatalog(accountId, modelId || undefined); }}>
            {loading ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}{t('workbuddy.nativeCodex.refreshCatalog', 'Tải lại danh mục')}
          </button>
          {profiles.map((profile) => {
            const source = accounts.find((account) => account.id === profile.workbuddyAccountId);
            const sourceBadge = source ? planBadges.get(source.id) : undefined;
            const sourceLabel = source ? getWorkbuddyAccountDisplayEmail(source) : profile.workbuddyAccountId;
            const revoked = revokedProfileIds.has(profile.id);
            return <section key={profile.id} style={{ marginTop: 20 }} aria-label={t('workbuddy.nativeCodex.managedProfile', 'Cấu hình độc lập đã tạo')}>
              <strong>{profile.publicModel} · {profile.reasoningEffort}</strong>
              <p className="workbuddy-codex-native-profile-source">
                <span>{t('workbuddy.nativeCodex.profileSource', 'Tài khoản nguồn: ')}</span>
                <span className="workbuddy-codex-native-source-email" title={sourceLabel}>{sourceLabel}</span>
                {sourceBadge && (
                  <span className={`tier-badge account-picker-plan ${sourceBadge.className}`}>
                    {sourceBadge.label}
                  </span>
                )}
              </p>
              {!source && <p role="note">{t('workbuddy.nativeCodex.profileSourceMissing', 'Tài khoản nguồn đã bị xóa; bạn vẫn có thể thu hồi Key chuyên dụng và khôi phục cấu hình độc lập.')}</p>}
              {source && sourceUnavailable(source) && <p role="note">{t('workbuddy.nativeCodex.profileSourceUnavailable', 'Tài khoản nguồn hiện không khả dụng. Việc thu hồi và khôi phục không phụ thuộc vào trạng thái đăng nhập của tài khoản nguồn.')}</p>}
              {revoked
                ? <p role="status">{t('workbuddy.nativeCodex.revokedFilesPreserved', 'Key chuyên dụng đã được thu hồi. Các tệp cấu hình đã bị sửa đổi hoặc không thể dọn dẹp an toàn, nên toàn bộ tệp đã sửa và dữ liệu phiên đều được giữ lại. Bạn có thể kiểm tra tệp rồi thử khôi phục lại.')}</p>
                : <>
                  <p>{t('workbuddy.nativeCodex.launchHelp', 'Trong terminal, chuyển đến thư mục dự án rồi chạy lệnh bên dưới. Cấu hình này chỉ áp dụng cho lần khởi chạy Codex đó.')}</p>
                  <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', userSelect: 'text' }}>{profile.launchCommand}</pre>
                </>}
              <p className="help-text">{profile.profileDir}</p>
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => { void restore(profile); }}>
                {revoked ? t('workbuddy.nativeCodex.retryRestore', 'Thử khôi phục lại (Key đã thu hồi)') : t('workbuddy.nativeCodex.restore', 'Thu hồi Key chuyên dụng và khôi phục cấu hình này')}
              </button>
            </section>;
          })}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={close}>{t('common.close', 'Đóng')}</button>
          <button type="button" className="btn btn-primary" disabled={busy || loading || enterprise || !accountId || !modelId || !effort} onClick={() => { void create(); }}>
            {busy && <Loader2 size={14} className="spin" />}{t('workbuddy.nativeCodex.create', 'Tạo Key chuyên dụng và cấu hình độc lập')}
          </button>
        </div>
      </div>
    </div>, document.body,
  );
}
