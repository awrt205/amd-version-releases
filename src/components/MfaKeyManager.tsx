import { Check, Copy, Eye, EyeOff, KeyRound, Pencil, Plus, Save, Search, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { appConfirm } from '../utils/appDialog';
import {
  createMfaRecordId,
  dedupeMfaRecordsBySecret,
  getMfaOtpToken,
  parseMfaCredentialInput,
  splitMfaAccountName,
  toMfaSecretIdentity,
  type MfaRecord,
} from '../utils/mfaVault';
import './MfaKeyManager.css';

interface MfaKeyManagerProps {
  records: MfaRecord[];
  timeRemaining: number;
  copiedId: string | null;
  onCopy: (id: string, text: string) => void;
  /** Ghi danh sách khóa đã lưu (dùng chung kho lưu trữ của tab "Đã lưu"). */
  onChangeSaved: (update: (latest: MfaRecord[]) => MfaRecord[]) => Promise<boolean>;
}

function composeAccountName(issuer: string, account: string): string {
  const issuerPart = issuer.trim();
  const accountPart = account.trim();
  if (issuerPart && accountPart) return `${issuerPart}:${accountPart}`;
  return accountPart || issuerPart;
}

function maskSecret(secret: string): string {
  const clean = secret.replace(/\s+/g, '');
  if (clean.length <= 8) return '•'.repeat(clean.length);
  return `${clean.slice(0, 4)}${'•'.repeat(Math.min(16, clean.length - 8))}${clean.slice(-4)}`;
}

function formatCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

/** Tab "Quản lý khóa": thêm khóa thủ công, sửa tên/nhà phát hành/ghi chú và xóa khóa đã lưu. */
export function MfaKeyManager({ records, timeRemaining, copiedId, onCopy, onChangeSaved }: MfaKeyManagerProps) {
  const [issuer, setIssuer] = useState('');
  const [account, setAccount] = useState('');
  const [secret, setSecret] = useState('');
  const [remark, setRemark] = useState('');
  const [formError, setFormError] = useState('');
  const [formNotice, setFormNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editIssuer, setEditIssuer] = useState('');
  const [editAccount, setEditAccount] = useState('');
  const [editRemark, setEditRemark] = useState('');

  const parsedPreview = useMemo(() => (secret.trim() ? parseMfaCredentialInput(secret) : null), [secret]);
  // timeRemaining thay đổi mỗi giây → mã xem trước luôn cập nhật.
  const previewCode = useMemo(
    () => (parsedPreview ? getMfaOtpToken(secret.trim()) : ''),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [parsedPreview, secret, timeRemaining],
  );

  const visible = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    const list = [...records].sort((a, b) => b.time - a.time);
    if (!term) return list;
    return list.filter((record) =>
      record.accountName.toLocaleLowerCase().includes(term)
      || (record.remark ?? '').toLocaleLowerCase().includes(term));
  }, [records, search]);

  const resetForm = () => {
    setIssuer('');
    setAccount('');
    setSecret('');
    setRemark('');
    setFormError('');
  };

  const handleAdd = async () => {
    setFormNotice('');
    const parsed = parseMfaCredentialInput(secret);
    if (!parsed) {
      setFormError('Khóa bí mật không hợp lệ. Nhập chuỗi Base32 (A–Z, 2–7) hoặc đường dẫn otpauth://totp/…');
      return;
    }
    const accountName = composeAccountName(issuer, account) || parsed.accountName;
    if (!accountName) {
      setFormError('Vui lòng nhập Tên tài khoản hoặc Nhà phát hành để dễ nhận biết khóa.');
      return;
    }
    const identity = toMfaSecretIdentity(parsed.secret);
    const existing = records.find((record) => toMfaSecretIdentity(record.secret) === identity);
    if (existing) {
      const confirmed = await appConfirm(
        `Khóa này đã được lưu với tên "${existing.accountName || '(chưa đặt tên)'}".\nCập nhật tên và ghi chú theo thông tin mới?`,
        { title: 'Khóa đã tồn tại', kind: 'warning', okLabel: 'Cập nhật' },
      );
      if (!confirmed) return;
    }
    setSaving(true);
    setFormError('');
    const ok = await onChangeSaved((latest) => {
      const index = latest.findIndex((record) => toMfaSecretIdentity(record.secret) === identity);
      if (index >= 0) {
        const next = [...latest];
        next[index] = { ...next[index], accountName, remark: remark.trim() || next[index].remark || '' };
        return next;
      }
      return dedupeMfaRecordsBySecret([
        { id: createMfaRecordId(), accountName, secret: parsed.secret, remark: remark.trim(), time: Date.now() },
        ...latest,
      ]);
    });
    setSaving(false);
    if (ok) {
      resetForm();
      setFormNotice(existing ? `Đã cập nhật khóa "${accountName}".` : `Đã thêm khóa "${accountName}".`);
    }
  };

  const startEdit = (record: MfaRecord) => {
    const { issuer: currentIssuer, account: currentAccount } = splitMfaAccountName(record.accountName);
    setEditingId(record.id);
    setEditIssuer(currentIssuer);
    setEditAccount(currentAccount);
    setEditRemark(record.remark ?? '');
  };

  const saveEdit = async (record: MfaRecord) => {
    const accountName = composeAccountName(editIssuer, editAccount);
    const identity = toMfaSecretIdentity(record.secret);
    const ok = await onChangeSaved((latest) => latest.map((item) => (
      toMfaSecretIdentity(item.secret) === identity
        ? { ...item, accountName, remark: editRemark.trim() }
        : item
    )));
    if (ok) setEditingId(null);
  };

  const handleDelete = async (record: MfaRecord) => {
    const confirmed = await appConfirm(
      `Khóa "${record.accountName || maskSecret(record.secret)}" sẽ bị xóa vĩnh viễn khỏi máy và không thể khôi phục.`,
      { title: 'Xóa khóa', kind: 'danger', okLabel: 'Xóa khóa' },
    );
    if (!confirmed) return;
    const identity = toMfaSecretIdentity(record.secret);
    const ok = await onChangeSaved((latest) => latest.filter((item) => toMfaSecretIdentity(item.secret) !== identity));
    if (ok && editingId === record.id) setEditingId(null);
  };

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="mfa-key-manager">
      <section className="mfa-key-form" aria-label="Thêm khóa">
        <div className="mfa-key-form-head">
          <span className="mfa-key-form-icon"><KeyRound size={18} /></span>
          <div>
            <h3>Thêm khóa mới</h3>
            <p>Lưu khóa bí mật 2FA để lấy mã 6 số nhanh. Khóa chỉ lưu cục bộ trên máy này.</p>
          </div>
        </div>
        <div className="mfa-key-form-grid">
          <label>
            <span>Nhà phát hành</span>
            <input value={issuer} maxLength={80} placeholder="VD: Google, GitHub…"
              autoComplete="off" spellCheck={false} onChange={(e) => setIssuer(e.target.value)} />
          </label>
          <label>
            <span>Tên tài khoản</span>
            <input value={account} maxLength={120} placeholder="VD: email@domain.com"
              autoComplete="off" spellCheck={false} onChange={(e) => setAccount(e.target.value)} />
          </label>
          <label className="is-wide">
            <span>Khóa bí mật <em>*</em></span>
            <input value={secret} placeholder="Base32 hoặc otpauth://totp/…"
              className="is-mono" autoComplete="off" spellCheck={false}
              onChange={(e) => { setSecret(e.target.value); setFormError(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter') void handleAdd(); }} />
          </label>
          <label className="is-wide">
            <span>Ghi chú</span>
            <input value={remark} maxLength={200} placeholder="Tùy chọn"
              autoComplete="off" onChange={(e) => setRemark(e.target.value)} />
          </label>
        </div>
        <div className="mfa-key-form-footer">
          <div className="mfa-key-preview">
            {parsedPreview && previewCode ? (
              <>
                <span>Mã hiện tại</span>
                <strong>{formatCode(previewCode)}</strong>
                <small>{timeRemaining}s</small>
              </>
            ) : secret.trim() ? (
              <span className="is-invalid">Khóa chưa hợp lệ</span>
            ) : (
              <span>Nhập khóa để xem trước mã</span>
            )}
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={resetForm} disabled={saving}>
            Làm trống
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleAdd()}
            disabled={saving || !secret.trim()}>
            <Plus size={14} /> {saving ? 'Đang lưu…' : 'Thêm khóa'}
          </button>
        </div>
        {formError ? <div className="mfa-key-alert is-error" role="alert">{formError}</div> : null}
        {formNotice ? <div className="mfa-key-alert is-success">{formNotice}</div> : null}
      </section>

      <section className="mfa-key-list-section" aria-label="Danh sách khóa">
        <div className="mfa-key-list-head">
          <h3>Khóa đã lưu <span>{records.length}</span></h3>
          <label className="mfa-key-search">
            <Search size={15} />
            <input type="search" value={search} placeholder="Tìm theo tên, nhà phát hành, ghi chú…"
              autoComplete="off" onChange={(e) => setSearch(e.target.value)} />
          </label>
        </div>

        {visible.length === 0 ? (
          <div className="mfa-key-empty">
            <KeyRound size={26} />
            <p>{records.length === 0 ? 'Chưa có khóa nào. Thêm khóa ở biểu mẫu phía trên.' : 'Không có khóa khớp tìm kiếm.'}</p>
          </div>
        ) : (
          <ul className="mfa-key-list">
            {visible.map((record) => {
              const { issuer: recIssuer, account: recAccount } = splitMfaAccountName(record.accountName);
              const code = getMfaOtpToken(record.secret);
              const revealed = revealedIds.has(record.id);
              const editing = editingId === record.id;
              return (
                <li key={record.id} className={`mfa-key-card${editing ? ' is-editing' : ''}`}>
                  <span className="mfa-key-avatar">{(recIssuer || recAccount || '?').charAt(0).toUpperCase()}</span>
                  {editing ? (
                    <div className="mfa-key-edit">
                      <input value={editIssuer} placeholder="Nhà phát hành" autoComplete="off"
                        onChange={(e) => setEditIssuer(e.target.value)} />
                      <input value={editAccount} placeholder="Tên tài khoản" autoComplete="off"
                        onChange={(e) => setEditAccount(e.target.value)} />
                      <input value={editRemark} placeholder="Ghi chú" autoComplete="off"
                        onChange={(e) => setEditRemark(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') void saveEdit(record); }} />
                    </div>
                  ) : (
                    <div className="mfa-key-info">
                      <div className="mfa-key-name">
                        {recIssuer ? <span className="mfa-key-issuer">{recIssuer}</span> : null}
                        <strong>{recAccount || '(chưa đặt tên)'}</strong>
                      </div>
                      <div className="mfa-key-secret">
                        <code>{revealed ? record.secret : maskSecret(record.secret)}</code>
                        {record.remark ? <span className="mfa-key-remark">{record.remark}</span> : null}
                      </div>
                    </div>
                  )}
                  <button type="button" className="mfa-key-code" title="Sao chép mã"
                    onClick={() => code && onCopy(`key-code-${record.id}`, code)} disabled={!code}>
                    {copiedId === `key-code-${record.id}` ? <Check size={14} /> : null}
                    {code ? formatCode(code) : '— — —'}
                  </button>
                  <div className="mfa-key-actions">
                    {editing ? (
                      <>
                        <button type="button" className="action-btn" title="Lưu" onClick={() => void saveEdit(record)}>
                          <Save size={16} />
                        </button>
                        <button type="button" className="action-btn" title="Hủy" onClick={() => setEditingId(null)}>
                          <X size={16} />
                        </button>
                      </>
                    ) : (
                      <>
                        <button type="button" className="action-btn" title={revealed ? 'Ẩn khóa' : 'Hiện khóa'}
                          onClick={() => toggleReveal(record.id)}>
                          {revealed ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                        <button type="button" className="action-btn" title="Sao chép khóa bí mật"
                          onClick={() => onCopy(`key-secret-${record.id}`, record.secret)}>
                          {copiedId === `key-secret-${record.id}` ? <Check size={16} /> : <Copy size={16} />}
                        </button>
                        <button type="button" className="action-btn" title="Sửa" onClick={() => startEdit(record)}>
                          <Pencil size={16} />
                        </button>
                        <button type="button" className="action-btn is-danger" title="Xóa khóa"
                          onClick={() => void handleDelete(record)}>
                          <Trash2 size={16} />
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
