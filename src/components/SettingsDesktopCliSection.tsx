import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Download, Loader2, RefreshCw, Terminal, Trash2 } from 'lucide-react';
import { appConfirm } from '../utils/appDialog';
import '../styles/pages/codex-proxy-engine.css';

interface CliStatus {
  supported: boolean;
  bundled: boolean;
  installed: boolean;
  updateAvailable: boolean;
  onPath: boolean | null;
  canAddToPath: boolean;
  hostReady: boolean;
  installPath: string | null;
  shadowedBy: string | null;
  verificationCommand: string | null;
  skillCommand: string | null;
  version?: string;
  installedVersion?: string | null;
  archiveBytes?: number | null;
  jobId?: string | null;
  phase?: string;
  receivedBytes?: number;
  totalBytes?: number | null;
  error?: string | null;
}

type CliAction = 'desktop_cli_status' | 'desktop_cli_install' | 'desktop_cli_install_cancel' | 'desktop_cli_add_to_path' | 'desktop_cli_uninstall';
type McpConfigFormat = 'codex' | 'json';
type ExportAction = 'verify' | McpConfigFormat | 'skill' | 'skillPrompt' | 'mcpPrompt' | 'setupPrompt';

const BUSY_PHASES = new Set(['preparing', 'extracting', 'verifying', 'checking', 'installing']);
const sizeLabel = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MiB`;

export function SettingsDesktopCliSection() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<CliStatus>();
  const [busy, setBusy] = useState(true);
  const [action, setAction] = useState<CliAction | null>(null);
  const [error, setError] = useState('');
  const [completed, setCompleted] = useState<ExportAction>();
  const pollRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const active = Boolean(status?.phase && BUSY_PHASES.has(status.phase));

  useEffect(() => {
    let mounted = true;
    const poll = async () => {
      try {
        const result = await invoke<CliStatus>('desktop_cli_status');
        if (!mounted) return;
        setStatus(result);
        if (result.phase && BUSY_PHASES.has(result.phase)) {
          pollRef.current = setTimeout(() => void poll(), 250);
        }
      } catch (cause) {
        if (mounted) setError(String(cause));
      } finally {
        if (mounted) setBusy(false);
      }
    };
    void poll();
    return () => {
      mounted = false;
      if (pollRef.current) clearTimeout(pollRef.current);
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const next = await invoke<CliStatus>('desktop_cli_status');
        if (cancelled) return;
        setStatus(next);
        if (next.phase && BUSY_PHASES.has(next.phase)) {
          pollRef.current = setTimeout(() => void tick(), 250);
        }
      } catch (cause) {
        if (!cancelled) setError(String(cause));
      }
    };
    pollRef.current = setTimeout(() => void tick(), 250);
    return () => {
      cancelled = true;
      if (pollRef.current) clearTimeout(pollRef.current);
    };
  }, [active, status?.jobId]);

  if (status && !status.supported) return null;

  async function run(nextAction: CliAction) {
    if (nextAction === 'desktop_cli_uninstall') {
      const confirmed = await appConfirm(
        `amdpit-cli sẽ bị gỡ khỏi máy${status?.installPath ? `:\n${status.installPath}` : ''}\nThư mục cài cũng được gỡ khỏi PATH. Các tích hợp MCP/Skill dùng amdpit-cli sẽ ngừng hoạt động cho đến khi cài lại.`,
        { title: 'Gỡ cài đặt Desktop CLI', kind: 'danger', okLabel: 'Gỡ cài đặt' },
      );
      if (!confirmed) return;
    }
    setBusy(true);
    setAction(nextAction);
    setError('');
    setCompleted(undefined);
    try {
      const payload =
        nextAction === 'desktop_cli_install_cancel'
          ? { jobId: status?.jobId ?? null }
          : undefined;
      const result = await invoke<CliStatus>(nextAction, payload);
      setStatus(result);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setAction(null);
      setBusy(false);
    }
  }

  async function exportIntegration(exportAction: ExportAction) {
    setError('');
    setCompleted(undefined);
    setBusy(true);
    try {
      if (exportAction === 'skill') {
        if (!await invoke<boolean>('desktop_cli_export_skill')) return;
      } else if (exportAction === 'skillPrompt') {
        if (!status?.skillCommand) return;
        await writeText(`${t('settings.commandLine.skillPrompt')}\n\n${status.skillCommand}`);
      } else if (exportAction === 'mcpPrompt' || exportAction === 'setupPrompt') {
        if (exportAction === 'setupPrompt' && !status?.skillCommand) return;
        const config = await invoke<string>('desktop_cli_mcp_config', { format: 'json' });
        const mcpPrompt = `${t('settings.commandLine.mcpPrompt')}\n\n${config}`;
        await writeText(exportAction === 'setupPrompt'
          ? `${t('settings.commandLine.skillPrompt')}\n\n${status?.skillCommand}\n\n${mcpPrompt}`
          : mcpPrompt);
      } else {
        const text = exportAction === 'verify'
          ? status?.verificationCommand
          : await invoke<string>('desktop_cli_mcp_config', { format: exportAction });
        if (!text) return;
        await writeText(text);
      }
      setCompleted(exportAction);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  }

  const showAddPath = status?.installed && status.onPath !== true && status.canAddToPath && !status.shadowedBy;
  const verificationCommand = status?.verificationCommand;
  const canCopyMcp = status?.installed && !status.updateAvailable && !active;
  const ready = Boolean(status?.installed && !status.updateAvailable && !active);
  const phase = status?.phase ?? 'idle';
  const percent =
    status?.totalBytes && status.totalBytes > 0
      ? Math.min(100, Math.max(0, ((status.receivedBytes ?? 0) / status.totalBytes) * 100))
      : undefined;

  const phaseLabel = (() => {
    if (!status) return t('common.loading');
    if (phase === 'extracting') return t('settings.commandLine.phaseExtracting', 'Đang trích xuất từ AMD+');
    if (phase === 'verifying') return t('settings.commandLine.phaseVerifying', 'Đang xác thực SHA-256');
    if (phase === 'checking') return t('settings.commandLine.phaseChecking', 'Kiểm tra lần chạy đầu');
    if (phase === 'installing' || phase === 'preparing') return t('settings.commandLine.phaseInstalling', 'Đang cài đặt');
    if (phase === 'cancelled') return t('codex.proxy.engine.cancelled');
    if (phase === 'failed') return t('common.failed');
    if (status.updateAvailable) return t('settings.commandLine.update');
    return status.installed ? t('codex.proxy.engine.ready') : t('codex.proxy.engine.missing');
  })();

  const displayError =
    error ||
    (phase === 'failed' && status?.error
      ? t('settings.commandLine.error', { error: status.error })
      : '');

  return (
    <section className="codex-proxy-engine-card settings-desktop-cli" aria-labelledby="settings-desktop-cli-title">
      <div className="codex-proxy-engine-heading">
        <span className="codex-proxy-engine-icon"><Terminal size={20} /></span>
        <div>
          <h2 id="settings-desktop-cli-title">{t('settings.commandLine.title')}</h2>
          <p>{t('settings.commandLine.description')}</p>
        </div>
        <span className={`codex-proxy-engine-badge${ready ? ' is-ready' : ''}`}>
          {active ? <Loader2 size={13} className="spin" /> : ready ? <CheckCircle2 size={13} /> : null}
          {phaseLabel}
        </span>
      </div>

      <div className="codex-proxy-engine-body">
        <div className="codex-proxy-engine-info">
          {status && (
            <div className="codex-proxy-engine-version">
              <strong>amdpit-cli V{status.version || '2.0.0'}</strong>
              {typeof status.archiveBytes === 'number' && status.archiveBytes > 0 && (
                <span title="Dung lượng chiếm trên ổ đĩa sau khi cài">
                  {status.installed ? 'Đang chiếm' : 'Cần'} {sizeLabel(status.archiveBytes)}
                </span>
              )}
              <span>
                {status.installed
                  ? status.onPath === true
                    ? t('settings.commandLine.onPath')
                    : status.onPath === false
                      ? t('settings.commandLine.offPath')
                      : t('settings.commandLine.pathUnknown')
                  : status.bundled
                    ? t('settings.commandLine.notInstalled')
                    : t('settings.commandLine.notBundled')}
              </span>
              <span>
                {status.hostReady
                  ? t('settings.commandLine.hostReady')
                  : t('settings.commandLine.hostUnavailable')}
              </span>
            </div>
          )}
          <p>{t('settings.commandLine.embeddedNote', 'Tích hợp sẵn trực tiếp bên trong AMD+ V2.0.0. Giải nén, xác thực SHA-256 và cài đặt hoàn toàn nội bộ.')}</p>
          {status?.installed && status.installPath && (
            <code title={status.installPath}>{status.installPath}</code>
          )}
          {status?.shadowedBy && (
            <p title={t('settings.commandLine.shadowed', { path: status.shadowedBy })}>
              {t('settings.commandLine.shadowed', { path: status.shadowedBy })}
            </p>
          )}
        </div>

        <div className="codex-proxy-engine-actions">
          {active ? (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={action === 'desktop_cli_install_cancel' || phase === 'installing'}
              onClick={() => void run('desktop_cli_install_cancel')}
            >
              {action === 'desktop_cli_install_cancel' ? t('common.cancelling') : t('common.cancel')}
            </button>
          ) : (
            <>
              {status?.bundled && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => void run('desktop_cli_install')}
                >
                  {action === 'desktop_cli_install' ? <Loader2 size={15} className="spin" /> : <Download size={15} />}
                  {status.updateAvailable
                    ? t('settings.commandLine.update')
                    : status.installed
                      ? t('codex.proxy.engine.repair')
                      : t('settings.commandLine.install')}
                </button>
              )}
              {showAddPath && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() => void run('desktop_cli_add_to_path')}
                >
                  {t('settings.commandLine.addToPath')}
                </button>
              )}
              {status?.installed && (
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={busy}
                  onClick={() => void run('desktop_cli_uninstall')}
                >
                  {action === 'desktop_cli_uninstall' ? <Loader2 size={15} className="spin" /> : <Trash2 size={15} />}
                  Gỡ cài đặt
                </button>
              )}
            </>
          )}
          <button
            type="button"
            className="btn btn-secondary icon-only"
            title={t('common.refresh')}
            aria-label={t('common.refresh')}
            disabled={busy && !active}
            onClick={() => void run('desktop_cli_status')}
          >
            <RefreshCw size={15} className={busy && !active ? 'spin' : undefined} />
          </button>
        </div>
      </div>

      {active && (
        <div className="codex-proxy-engine-progress" role="status">
          <div>
            <span>{phaseLabel}</span>
            <span>
              {sizeLabel(status?.receivedBytes ?? 0)}
              {status?.totalBytes ? ` / ${sizeLabel(status.totalBytes)}` : ''}
            </span>
          </div>
          <progress
            max={100}
            value={phase === 'extracting' ? percent : undefined}
            aria-label={phaseLabel}
          />
          <p>{t('codex.proxy.engine.background')}</p>
        </div>
      )}

      {displayError && (
        <div className="codex-proxy-engine-error" role="alert">
          <span>{displayError}</span>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={() => void run('desktop_cli_status')}
          >
            {t('common.refresh')}
          </button>
        </div>
      )}

      {verificationCommand && (
        <div className="settings-row settings-desktop-cli-verify" style={{ padding: '12px 20px', borderTop: '1px solid var(--border)' }}>
          <div className="settings-desktop-cli-info">
            <p className="row-desc">{t('settings.commandLine.verify')}</p>
            <code className="settings-desktop-cli-text" title={verificationCommand}>{verificationCommand}</code>
          </div>
          <button className="btn btn-sm btn-secondary" type="button" disabled={busy || active} onClick={() => void exportIntegration('verify')}>
            {completed === 'verify' ? t('common.copied') : t('common.copy')}
          </button>
        </div>
      )}

      {status && (
        <div className="settings-row settings-desktop-cli-integration" style={{ padding: '12px 20px', borderTop: '1px solid var(--border)' }}>
          <div className="settings-desktop-cli-info">
            <p className="row-title">{t('settings.commandLine.aiSetup')}</p>
          </div>
          <div className="settings-desktop-cli-actions">
            <button className="btn btn-sm btn-primary" type="button" disabled={busy || !canCopyMcp || !status.skillCommand} onClick={() => void exportIntegration('setupPrompt')}>
              {completed === 'setupPrompt' ? t('common.copied') : t('settings.commandLine.copySetupPrompt')}
            </button>
            <button className="btn btn-sm btn-secondary" type="button" disabled={busy || !canCopyMcp} onClick={() => void exportIntegration('codex')}>
              {completed === 'codex' ? t('common.copied') : t('settings.commandLine.copyCodexMcp')}
            </button>
            <button className="btn btn-sm btn-secondary" type="button" disabled={busy || !canCopyMcp} onClick={() => void exportIntegration('json')}>
              {completed === 'json' ? t('common.copied') : t('settings.commandLine.copyJsonMcp')}
            </button>
            <button className="btn btn-sm btn-secondary" type="button" disabled={busy || active} onClick={() => void exportIntegration('skill')}>
              {completed === 'skill' ? t('settings.commandLine.skillExported') : t('settings.commandLine.exportSkill')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
