import { useState } from 'react';
import {
  CheckCircle2,
  Cookie,
  Globe,
  LogIn,
  MonitorPlay,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { museService } from '../../services/museService';
import type { MuseAccount, MuseProxy } from '../../types/muse';
import { SingleSelectDropdown } from '../SingleSelectDropdown';
import { J2TeamCookieImportTab } from '../J2TeamCookieImportTab';
import { MuseAvatar, getMuseAccountStatusMeta } from './MuseAvatar';

interface MuseAccountsViewProps {
  accounts: MuseAccount[];
  proxies: MuseProxy[];
  focusedAccountId: string | null;
  circuitBreakerOpen: boolean;
  onOpenBrowserTab: (accountId: string, takeover?: boolean) => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'danger') => void;
}

export function MuseAccountsView({
  accounts,
  proxies,
  focusedAccountId,
  circuitBreakerOpen,
  onOpenBrowserTab,
  onRefresh,
  onNotify,
}: MuseAccountsViewProps) {
  const [addOpen, setAddOpen] = useState(false);
  const [addTab, setAddTab] = useState<'manual' | 'j2team'>('manual');
  const [proxyOpen, setProxyOpen] = useState(false);
  const [quotaAccount, setQuotaAccount] = useState<MuseAccount | null>(null);
  const [quotaRaw, setQuotaRaw] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Add account state
  const [alias, setAlias] = useState('');
  const [proxyId, setProxyId] = useState('');
  const [cookiesRaw, setCookiesRaw] = useState('');
  const [maxConcurrent, setMaxConcurrent] = useState(10);

  // Add proxy state
  const [pLabel, setPLabel] = useState('');
  const [pScheme, setPScheme] = useState('http');
  const [pHost, setPHost] = useState('');
  const [pPort, setPPort] = useState(8080);
  const [pUser, setPUser] = useState('');
  const [pPass, setPPass] = useState('');

  const readyCount = accounts.filter((a) => a.state === 'ready' || a.state === 'busy').length;

  const handleAddAccount = async () => {
    if (!alias.trim()) return;
    setBusyId('add-acc');
    try {
      await museService.createAccount({
        alias: alias.trim(),
        proxyId: proxyId || null,
        cookiesRaw: cookiesRaw.trim() || null,
        maxConcurrent,
      });
      setAlias('');
      setProxyId('');
      setCookiesRaw('');
      setAddOpen(false);
      onNotify('Đã thêm tài khoản Muse mới.');
      await onRefresh();
    } catch (err) {
      onNotify(String(err), 'danger');
    } finally {
      setBusyId(null);
    }
  };

  const handleAddProxy = async () => {
    if (!pLabel.trim() || !pHost.trim()) return;
    setBusyId('add-proxy');
    try {
      await museService.createProxy({
        label: pLabel.trim(),
        scheme: pScheme,
        host: pHost.trim(),
        port: Number(pPort) || 8080,
        username: pUser.trim() || null,
        password: pPass.trim() || null,
      });
      setPLabel('');
      setPHost('');
      setPUser('');
      setPPass('');
      onNotify('Đã thêm Proxy cố định mới.');
      await onRefresh();
    } catch (err) {
      onNotify(String(err), 'danger');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div className="muse-topbar">
        <div>
          <h1 className="muse-page-title">Tài khoản</h1>
          <p className="muse-page-sub">
            {accounts.length} tài khoản · {readyCount} đang sẵn sàng nhận việc · {proxies.length}{' '}
            proxy cố định
          </p>
        </div>
        <div className="muse-actions-row">
          {circuitBreakerOpen && (
            <button
              type="button"
              className="muse-btn danger"
              onClick={async () => {
                await museService.resetCircuitBreaker();
                onNotify('Đã đặt lại Cầu dao ngắt mạch Muse.');
                await onRefresh();
              }}
            >
              <ShieldAlert size={14} /> Đặt lại Cầu dao
            </button>
          )}
          <button type="button" className="muse-btn" onClick={() => setProxyOpen(true)}>
            <Globe size={14} /> Quản lý Proxy ({proxies.length})
          </button>
          <button type="button" className="muse-btn primary" onClick={() => setAddOpen(true)}>
            <Plus size={15} /> Thêm tài khoản
          </button>
        </div>
      </div>

      <div className="muse-scroll">
        {accounts.length === 0 ? (
          <div className="muse-empty">
            <div className="muse-empty-icon">
              <Users size={24} />
            </div>
            <div style={{ fontWeight: 600, color: 'var(--m-ink)' }}>Chưa có tài khoản Muse nào</div>
            <div style={{ fontSize: 13, maxWidth: 440 }}>
              Thêm tài khoản đầu tiên, gán proxy cố định (tuỳ chọn) rồi đăng nhập qua cửa sổ
              WebView2 cô lập. Toàn bộ cookie được mã hoá Windows DPAPI cục bộ.
            </div>
            <button type="button" className="muse-btn primary" onClick={() => setAddOpen(true)}>
              <Plus size={15} /> Thêm tài khoản
            </button>
          </div>
        ) : (
          <div className="muse-acc-grid">
            {accounts.map((a) => {
              const st = getMuseAccountStatusMeta(a);
              const proxy = proxies.find((p) => p.id === a.proxyId) ?? null;
              const usedPct = a.quota?.weeklyUsedPercent ?? null;
              const isPaused = a.state === 'paused';
              const isFocused = focusedAccountId === a.id;
              return (
                <article
                  key={a.id}
                  className="muse-glass-card muse-acc-card"
                  style={
                    isFocused
                      ? { background: 'var(--bg-hover)' }
                      : undefined
                  }
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
                    <MuseAvatar
                      avatar={a.avatar}
                      alias={a.alias}
                      state={a.state}
                      runningJobs={a.runningJobs}
                      size={58}
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontSize: 16,
                          fontWeight: 700,
                          color: 'var(--m-ink)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {a.alias}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 5 }}>
                        <span className={`muse-pill ${st.tone}`}>
                          <span className="muse-pill-dot" />
                          {st.label}
                        </span>
                        <span
                          className={`muse-pill ${a.httpHealth === 'healthy' ? 'ok' : 'attention'}`}
                        >
                          <Zap size={11} /> Noise: {a.httpHealth}
                        </span>
                      </div>
                      {a.stateNote && (
                        <div style={{ fontSize: 12, color: 'var(--m-ink-2)', marginTop: 6 }}>
                          {a.stateNote}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Quota bar */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: 12,
                        color: 'var(--m-ink-2)',
                      }}
                    >
                      <span>
                        Hạn mức tuần{a.quota?.plan ? ` (${a.quota.plan})` : ''}:{' '}
                        <strong>
                          {usedPct !== null ? `${Math.round(usedPct)}% đã dùng` : 'Chưa cập nhật'}
                        </strong>
                      </span>
                      <button
                        type="button"
                        className="muse-btn ghost sm"
                        style={{ height: 22, padding: '0 6px' }}
                        onClick={() => {
                          setQuotaAccount(a);
                          setQuotaRaw('');
                        }}
                      >
                        Cập nhật Quota
                      </button>
                    </div>
                    <div className="muse-quota-bar">
                      <div
                        className={`muse-quota-fill${
                          (usedPct ?? 0) >= 95 ? ' danger' : (usedPct ?? 0) >= 80 ? ' warn' : ''
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, usedPct ?? 0))}%` }}
                      />
                    </div>
                  </div>

                  {/* Proxy & stats */}
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: 10,
                      fontSize: 12,
                      color: 'var(--m-ink-2)',
                    }}
                  >
                    <span>
                      Proxy:{' '}
                      <strong>
                        {proxy ? `${proxy.label} (${proxy.host}:${proxy.port})` : 'Trực tiếp'}
                      </strong>
                    </span>
                    <span>
                      Đang chạy: <strong>{a.runningJobs}/{a.maxConcurrent}</strong>
                    </span>
                    <span>
                      Hôm nay: <strong>{a.todayCount}</strong>
                    </span>
                  </div>

                  {/* Actions */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 'auto' }}>
                    <button
                      type="button"
                      className="muse-btn primary sm"
                      disabled={busyId === a.id}
                      onClick={() => {
                        onOpenBrowserTab(a.id, false);
                        onNotify(`Đã mở tab đăng nhập ${a.alias} ngay trong mục Trình duyệt.`);
                      }}
                    >
                      <LogIn size={12} /> Đăng nhập
                    </button>
                    <button
                      type="button"
                      className="muse-btn sm"
                      disabled={busyId === a.id}
                      onClick={async () => {
                        setBusyId(a.id);
                        try {
                          await museService.syncLoginCookies(a.id);
                          onNotify(`Đã đồng bộ & mã hoá DPAPI cookie cho ${a.alias}.`);
                          await onRefresh();
                        } catch (err) {
                          onNotify(String(err), 'danger');
                        } finally {
                          setBusyId(null);
                        }
                      }}
                    >
                      <CheckCircle2 size={12} /> Đồng bộ Cookie
                    </button>
                    <button
                      type="button"
                      className="muse-btn sm"
                      disabled={busyId === a.id}
                      onClick={async () => {
                        setBusyId(a.id);
                        try {
                          await museService.checkAccount(a.id, true);
                          onNotify(`Đã kiểm tra kênh Direct Noise cho ${a.alias}.`);
                          await onRefresh();
                        } catch (err) {
                          onNotify(String(err), 'danger');
                        } finally {
                          setBusyId(null);
                        }
                      }}
                    >
                      <RefreshCw size={12} /> Kiểm tra
                    </button>
                    <button
                      type="button"
                      className="muse-btn sm"
                      onClick={() => {
                        onOpenBrowserTab(a.id, true);
                        onNotify(`Đã mở tab Tiếp quản thủ công cho ${a.alias} trong mục Trình duyệt.`);
                      }}
                    >
                      <MonitorPlay size={12} /> Tiếp quản
                    </button>
                    <button
                      type="button"
                      className="muse-btn sm"
                      onClick={async () => {
                        await museService.updateAccountSettings({
                          accountId: a.id,
                          paused: !isPaused,
                        });
                        await onRefresh();
                      }}
                    >
                      {isPaused ? <Play size={12} /> : <Pause size={12} />}
                      {isPaused ? 'Chạy tiếp' : 'Tạm dừng'}
                    </button>
                    <button
                      type="button"
                      className="muse-btn danger sm"
                      onClick={async () => {
                        await museService.deleteAccount(a.id);
                        onNotify(`Đã xoá tài khoản ${a.alias}.`);
                        await onRefresh();
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal Thêm tài khoản */}
      {addOpen && (
        <div className="muse-backdrop" onClick={() => setAddOpen(false)}>
          <div className="muse-dialog wide" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>Thêm tài khoản Muse</h3>
              <button type="button" className="muse-icon-btn" onClick={() => setAddOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="add-tabs">
              <button
                type="button"
                className={`add-tab ${addTab === 'manual' ? 'active' : ''}`}
                onClick={() => setAddTab('manual')}
              >
                <Globe size={14} /> Thủ công / WebView2
              </button>
              <button
                type="button"
                className={`add-tab ${addTab === 'j2team' ? 'active' : ''}`}
                onClick={() => setAddTab('j2team')}
              >
                <Cookie size={14} /> J2TEAM Cookies
              </button>
            </div>
            {addTab === 'manual' ? (
              <>
                <input
                  className="muse-input"
                  placeholder="Tên bí danh (ví dụ: Account A)"
                  value={alias}
                  onChange={(e) => setAlias(e.target.value)}
                />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px', gap: 10 }}>
                  <SingleSelectDropdown
                    className="muse-dropdown muse-dropdown-full"
                    value={proxyId}
                    onChange={setProxyId}
                    ariaLabel="Chọn Proxy cho tài khoản Muse"
                    options={[
                      { value: '', label: 'Không dùng Proxy (IP trực tiếp)' },
                      ...proxies.map((p) => ({
                        value: p.id,
                        label: `${p.label} (${p.scheme}://${p.host}:${p.port})`,
                      })),
                    ]}
                  />
                  <input
                    className="muse-input"
                    type="number"
                    min={1}
                    max={20}
                    value={maxConcurrent}
                    onChange={(e) => setMaxConcurrent(Number(e.target.value) || 10)}
                    title="Số lượt song song tối đa"
                  />
                </div>
                <textarea
                  className="muse-textarea"
                  rows={3}
                  placeholder="Tuỳ chọn: dán chuỗi Cookie sẵn (hoặc bỏ trống rồi bấm Đăng nhập WebView2 sau)"
                  value={cookiesRaw}
                  onChange={(e) => setCookiesRaw(e.target.value)}
                />
                <div className="muse-actions-row" style={{ justifyContent: 'flex-end' }}>
                  <button type="button" className="muse-btn" onClick={() => setAddOpen(false)}>
                    Huỷ
                  </button>
                  <button
                    type="button"
                    className="muse-btn primary"
                    disabled={busyId === 'add-acc' || !alias.trim()}
                    onClick={() => void handleAddAccount()}
                  >
                    Tạo tài khoản
                  </button>
                </div>
              </>
            ) : (
              <J2TeamCookieImportTab
                platform="muse"
                onImportedAccounts={async () => {
                  onNotify('Đã nhập tài khoản Muse từ J2TEAM Cookies.');
                  await onRefresh();
                }}
                onSwitchToRecommendedTab={() => setAddTab('manual')}
                recommendedTabLabel="Thủ công / WebView2"
              />
            )}
          </div>
        </div>
      )}

      {/* Modal Quản lý Proxy */}
      {proxyOpen && (
        <div className="muse-backdrop" onClick={() => setProxyOpen(false)}>
          <div className="muse-dialog wide" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>Proxy cố định cho tài khoản Muse</h3>
              <button type="button" className="muse-icon-btn" onClick={() => setProxyOpen(false)}>
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 100px 1fr 90px', gap: 8 }}>
              <input
                className="muse-input"
                placeholder="Nhãn (VD: Proxy VN 1)"
                value={pLabel}
                onChange={(e) => setPLabel(e.target.value)}
              />
              <SingleSelectDropdown
                className="muse-dropdown muse-dropdown-full"
                variant="compact"
                value={pScheme}
                onChange={setPScheme}
                ariaLabel="Giao thức Proxy"
                options={[
                  { value: 'http', label: 'HTTP' },
                  { value: 'https', label: 'HTTPS' },
                  { value: 'socks5', label: 'SOCKS5' },
                ]}
              />
              <input
                className="muse-input"
                placeholder="Host / IP"
                value={pHost}
                onChange={(e) => setPHost(e.target.value)}
              />
              <input
                className="muse-input"
                type="number"
                value={pPort}
                onChange={(e) => setPPort(Number(e.target.value) || 8080)}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8 }}>
              <input
                className="muse-input"
                placeholder="Username (tuỳ chọn)"
                value={pUser}
                onChange={(e) => setPUser(e.target.value)}
              />
              <input
                className="muse-input"
                type="password"
                placeholder="Password (tuỳ chọn)"
                value={pPass}
                onChange={(e) => setPPass(e.target.value)}
              />
              <button
                type="button"
                className="muse-btn primary"
                disabled={busyId === 'add-proxy' || !pLabel.trim() || !pHost.trim()}
                onClick={() => void handleAddProxy()}
              >
                <Plus size={14} /> Thêm Proxy
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {proxies.map((p) => (
                <div
                  key={p.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 12px',
                    borderRadius: 12,
                    border: '1px solid var(--m-line)',
                    background: 'var(--m-canvas)',
                  }}
                >
                  <div>
                    <strong>{p.label}</strong>{' '}
                    <span className="muse-mono" style={{ fontSize: 12, color: 'var(--m-ink-2)' }}>
                      {p.scheme}://{p.host}:{p.port}
                    </span>
                    {p.exitIpMasked && (
                      <span style={{ marginLeft: 8, fontSize: 12, color: 'var(--m-ok-ink)' }}>
                        IP: {p.exitIpMasked} ({p.latencyMs ?? 0}ms)
                      </span>
                    )}
                  </div>
                  <div className="muse-actions-row">
                    <button
                      type="button"
                      className="muse-btn sm"
                      onClick={async () => {
                        try {
                          await museService.testProxy(p.id);
                          onNotify(`Đã kiểm tra Proxy ${p.label}.`);
                          await onRefresh();
                        } catch (err) {
                          onNotify(String(err), 'danger');
                        }
                      }}
                    >
                      Test
                    </button>
                    <button
                      type="button"
                      className="muse-btn danger sm"
                      onClick={async () => {
                        await museService.deleteProxy(p.id);
                        await onRefresh();
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal cập nhật Quota */}
      {quotaAccount && (
        <div className="muse-backdrop" onClick={() => setQuotaAccount(null)}>
          <div className="muse-dialog" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0, fontSize: 16 }}>
              Phân tích hạn mức Quota — {quotaAccount.alias}
            </h3>
            <textarea
              className="muse-textarea"
              rows={5}
              placeholder="Dán nội dung bảng Usage / Plan từ trang Muse (hệ thống tự tách % tuần, ngày reset và hạn mức bổ sung)…"
              value={quotaRaw}
              onChange={(e) => setQuotaRaw(e.target.value)}
            />
            <div className="muse-actions-row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="muse-btn" onClick={() => setQuotaAccount(null)}>
                Huỷ
              </button>
              <button
                type="button"
                className="muse-btn primary"
                disabled={!quotaRaw.trim()}
                onClick={async () => {
                  try {
                    await museService.parseAndSaveQuota(quotaAccount.id, quotaRaw);
                    onNotify(`Đã cập nhật Quota cho ${quotaAccount.alias}.`);
                    setQuotaAccount(null);
                    await onRefresh();
                  } catch (err) {
                    onNotify(String(err), 'danger');
                  }
                }}
              >
                Phân tích &amp; Lưu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
