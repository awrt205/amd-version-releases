import { useEffect, useState } from 'react';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import {
  Copy,
  KeyRound,
  Play,
  Plus,
  Server,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react';
import { museService } from '../../services/museService';
import type { MuseApiKeyRecord, MuseGatewayStatus } from '../../types/muse';
import { SingleSelectDropdown } from '../SingleSelectDropdown';

interface MuseSettingsViewProps {
  gateway: MuseGatewayStatus | null;
  apiKeys: MuseApiKeyRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'danger') => void;
}

export function MuseSettingsView({
  gateway,
  apiKeys,
  onRefresh,
  onNotify,
}: MuseSettingsViewProps) {
  const [port, setPort] = useState(gateway?.settings.port ?? 47821);
  const [accessMode, setAccessMode] = useState<'local' | 'lan'>(
    (gateway?.settings.accessMode as 'local' | 'lan') || 'local',
  );
  const [keyName, setKeyName] = useState('');
  const [keyScope, setKeyScope] = useState<'read' | 'generate' | 'staff'>('generate');
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [pairing, setPairing] = useState<{ code: string; expiresAtMs: number } | null>(null);

  useEffect(() => {
    if (gateway?.settings) {
      setPort(gateway.settings.port);
      setAccessMode((gateway.settings.accessMode as 'local' | 'lan') || 'local');
    }
  }, [gateway]);

  const running = Boolean(gateway?.running);
  const baseUrl = gateway?.baseUrl || `http://127.0.0.1:${port}`;
  const mcpUrl = gateway?.mcpUrl || `${baseUrl}/mcp`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div className="muse-topbar">
        <div>
          <h1 className="muse-page-title">API &amp; Cài đặt</h1>
          <p className="muse-page-sub">
            Cổng Local / LAN API, MCP Streamable HTTP (33 công cụ), OAuth 2.1 mã ghép đôi 6 chữ số
            và tài nguyên nhúng nội bộ
          </p>
        </div>
        <div className="muse-actions-row">
          <span className={`muse-pill ${running ? 'ok' : 'neutral'}`}>
            <span className="muse-pill-dot" />
            {running ? `Đang chạy · ${gateway?.bindAddr}` : 'Đang tắt'}
          </span>
          {running ? (
            <button
              type="button"
              className="muse-btn danger"
              onClick={async () => {
                await museService.stopGateway();
                onNotify('Đã dừng cổng API/MCP Muse.');
                await onRefresh();
              }}
            >
              <Square size={13} /> Dừng Gateway
            </button>
          ) : (
            <button
              type="button"
              className="muse-btn primary"
              onClick={async () => {
                try {
                  await museService.startGateway({
                    enabled: true,
                    port: Number(port) || 47821,
                    accessMode,
                    globalConcurrency: gateway?.settings.globalConcurrency ?? 40,
                    perAccountConcurrency: gateway?.settings.perAccountConcurrency ?? 10,
                    extendMaxSteps: gateway?.settings.extendMaxSteps ?? 6,
                    libraryDir: gateway?.settings.libraryDir ?? '',
                    ingressProvider: 'none',
                  });
                  onNotify(`Đã khởi chạy cổng API/MCP tại ${baseUrl}`);
                  await onRefresh();
                } catch (err) {
                  onNotify(String(err), 'danger');
                }
              }}
            >
              <Play size={13} /> Khởi chạy Gateway
            </button>
          )}
        </div>
      </div>

      <div className="muse-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingBottom: 16 }}>
        {/* Cấu hình mạng & Endpoint */}
        <section className="muse-glass-card" style={{ padding: 18 }}>
          <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 15 }}>
            <Server size={16} /> Máy chủ Local / LAN &amp; Endpoint MCP (33 công cụ)
          </strong>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '150px 220px 1fr',
              gap: 10,
              marginTop: 12,
              alignItems: 'center',
            }}
          >
            <div>
              <div style={{ fontSize: 11.5, color: 'var(--m-ink-3)', marginBottom: 4 }}>Cổng (Port)</div>
              <input
                className="muse-input muse-mono"
                type="number"
                value={port}
                onChange={(e) => setPort(Number(e.target.value) || 47821)}
              />
            </div>
            <div>
              <div style={{ fontSize: 11.5, color: 'var(--m-ink-3)', marginBottom: 4 }}>
                Phạm vi truy cập
              </div>
              <SingleSelectDropdown
                className="muse-dropdown muse-dropdown-full"
                value={accessMode}
                onChange={(v) => setAccessMode(v as 'local' | 'lan')}
                ariaLabel="Phạm vi truy cập máy chủ Muse"
                options={[
                  { value: 'local', label: 'Chỉ máy này (127.0.0.1)' },
                  { value: 'lan', label: 'Mạng nội bộ LAN (0.0.0.0)' },
                ]}
              />
            </div>
            <div>
              <div style={{ fontSize: 11.5, color: 'var(--m-ink-3)', marginBottom: 4 }}>
                MCP Streamable HTTP Endpoint
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="muse-input muse-mono" readOnly value={mcpUrl} />
                <button
                  type="button"
                  className="muse-btn sm"
                  onClick={async () => {
                    await writeText(mcpUrl);
                    onNotify('Đã sao chép địa chỉ MCP URL.');
                  }}
                >
                  <Copy size={13} /> Chép
                </button>
              </div>
            </div>
          </div>
          <div style={{ marginTop: 10, fontSize: 12, color: 'var(--m-ink-2)' }}>
            Kiến trúc mở sẵn trait <code className="muse-mono">MuseIngressProvider</code> cho
            Cloudflare Tunnel / Caddy ở phiên bản kế tiếp.
          </div>
        </section>

        {/* OAuth 2.1 Pairing + API Keys */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr', gap: 14 }}>
          <section className="muse-glass-card" style={{ padding: 18 }}>
            <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 15 }}>
              <ShieldCheck size={16} /> OAuth 2.1 PKCE — Mã ghép đôi 6 chữ số
            </strong>
            <p style={{ fontSize: 12.5, color: 'var(--m-ink-2)', margin: '8px 0 12px' }}>
              Tạo mã ghép đôi dùng một lần (hết hạn sau 10 phút) để kết nối thiết bị hoặc AI client
              qua OAuth 2.1 mà không cần dán API Key dài.
            </p>
            <button
              type="button"
              className="muse-btn primary sm"
              onClick={async () => {
                const res = await museService.generatePairingCode();
                setPairing(res);
                onNotify('Đã tạo mã ghép đôi 6 chữ số mới.');
              }}
            >
              Tạo mã ghép đôi 6 chữ số
            </button>
            {pairing && (
              <div
                style={{
                  marginTop: 12,
                  padding: '12px 14px',
                  borderRadius: 14,
                  background: 'var(--m-canvas-deep)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span
                  className="muse-mono"
                  style={{ fontSize: 24, fontWeight: 700, letterSpacing: '0.18em' }}
                >
                  {pairing.code}
                </span>
                <button
                  type="button"
                  className="muse-btn sm"
                  onClick={async () => {
                    await writeText(pairing.code);
                    onNotify('Đã sao chép mã ghép đôi.');
                  }}
                >
                  <Copy size={12} /> Chép
                </button>
              </div>
            )}
          </section>

          <section className="muse-glass-card" style={{ padding: 18 }}>
            <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 15 }}>
              <KeyRound size={16} /> Khóa API theo 3 cấp quyền ({apiKeys.length})
            </strong>
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <input
                className="muse-input"
                placeholder="Tên khóa (VD: Claude Code, Antigravity)"
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
              />
              <div style={{ width: 175 }}>
                <SingleSelectDropdown
                  className="muse-dropdown muse-dropdown-full"
                  variant="compact"
                  value={keyScope}
                  onChange={(v) => setKeyScope(v as 'read' | 'generate' | 'staff')}
                  ariaLabel="Quyền của API Key"
                  options={[
                    { value: 'read', label: 'read (chỉ đọc)' },
                    { value: 'generate', label: 'generate (tạo media)' },
                    { value: 'staff', label: 'staff (full 33 tools)' },
                  ]}
                />
              </div>
              <button
                type="button"
                className="muse-btn primary sm"
                disabled={!keyName.trim()}
                onClick={async () => {
                  const res = await museService.createApiKey(keyName.trim(), keyScope);
                  setCreatedKey(res.plaintextKey);
                  setKeyName('');
                  onNotify('Đã tạo khóa API mới (chỉ hiển thị một lần).');
                  await onRefresh();
                }}
              >
                <Plus size={13} /> Tạo
              </button>
            </div>

            {createdKey && (
              <div
                className="muse-banner info"
                style={{ marginTop: 10, marginBottom: 0, wordBreak: 'break-all' }}
              >
                <span className="muse-mono" style={{ fontSize: 12 }}>
                  {createdKey}
                </span>
                <button
                  type="button"
                  className="muse-btn sm"
                  onClick={async () => {
                    await writeText(createdKey);
                    onNotify('Đã sao chép API Key.');
                  }}
                >
                  <Copy size={12} /> Chép
                </button>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
              {apiKeys.map((k) => (
                <div
                  key={k.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '8px 10px',
                    borderRadius: 11,
                    border: '1px solid var(--m-line)',
                  }}
                >
                  <div style={{ fontSize: 12.5 }}>
                    <strong>{k.name}</strong> · <span className="muse-mono">{k.keyPrefix}…</span> ·{' '}
                    <span className="muse-pill neutral">{k.scope}</span>
                  </div>
                  <button
                    type="button"
                    className="muse-btn danger sm"
                    onClick={async () => {
                      await museService.revokeApiKey(k.id);
                      await onRefresh();
                    }}
                  >
                    <Trash2 size={12} /> Thu hồi
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
