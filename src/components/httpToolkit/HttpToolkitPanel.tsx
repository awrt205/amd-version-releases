import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { save } from '@tauri-apps/plugin-dialog';
import {
  Activity,
  AlertTriangle,
  ArrowDownUp,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  Pause,
  Play,
  Radar,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  XCircle,
  Zap,
} from 'lucide-react';
import { subscribeTauriEvent } from '../../utils/tauriEventListener';
import {
  isMainWindowContentVisible,
  subscribeMainWindowContentVisibility,
} from '../../utils/mainWindowContentVisibility';
import { SingleSelectDropdown, type SingleSelectOption } from '../SingleSelectDropdown';
import { UsageSuperBarChart, type SuperBarSeries } from '../usage/UsageSuperBarChart';
import {
  clearHttpToolkitEntries,
  exportHttpToolkitHar,
  getHttpToolkitEntryDetail,
  installHttpToolkitCaCert,
  queryHttpToolkitEntries,
  setHttpToolkitCapture,
  uninstallHttpToolkitCaCert,
  type HttpEntryDetailResponse,
  type HttpEntrySummary,
  type HttpToolkitQueryResponse,
} from '../../services/httpToolkitService';
import { useAppPreloadStore } from '../../stores/useAppPreloadStore';
import { useToastState } from '../../hooks/useToastState';
import './HttpToolkitPanel.css';

type InspectorTab = 'overview' | 'request' | 'response' | 'diagnose';

const METHOD_OPTIONS: SingleSelectOption[] = [
  { value: 'ALL', label: 'Tất cả phương thức' },
  { value: 'POST', label: 'POST' },
  { value: 'GET', label: 'GET' },
  { value: 'RPC', label: 'Connect-RPC / gRPC' },
  { value: 'SSE', label: 'SSE / Stream' },
  { value: 'CONNECT', label: 'CONNECT (Tunnel)' },
  { value: 'PUT', label: 'PUT' },
  { value: 'DELETE', label: 'DELETE' },
];

const STATUS_OPTIONS: SingleSelectOption[] = [
  { value: 'all', label: 'Mọi trạng thái' },
  { value: 'ok', label: 'Đạt (2xx – 3xx)' },
  { value: 'error', label: 'Lỗi (4xx / 5xx / Mạng)' },
  { value: 'slow', label: 'Chậm (> 1,000 ms)' },
  { value: 'streaming', label: 'Đang Stream / SSE' },
];

const SOURCE_OPTIONS: SingleSelectOption[] = [
  { value: 'all', label: 'Tất cả nguồn bắt' },
  { value: 'antigravity_tap', label: 'Antigravity Native Tap' },
  { value: 'rust_proxy', label: 'Rust Proxy (:18080)' },
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 ms';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function formatClock(ms: number): string {
  if (!ms) return '--:--:--';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function isSensitiveHeader(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower === 'authorization' ||
    lower === 'cookie' ||
    lower === 'set-cookie' ||
    lower === 'proxy-authorization' ||
    lower.includes('token') ||
    lower.includes('api-key') ||
    lower.includes('secret')
  );
}

function maskHeaderValue(val: string): string {
  const trimmed = val.trim();
  if (trimmed.length <= 12) return '••••••••';
  return `${trimmed.slice(0, 8)}••••••${trimmed.slice(-4)}`;
}

function formatBodyDisplay(raw: string, prettyJson: boolean): string {
  if (!raw) return '';
  if (!prettyJson) return raw;
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2);
    } catch {
      return raw;
    }
  }
  // Nếu là SSE (`data: {...}`), thử định dạng đẹp từng dòng data JSON
  if (trimmed.includes('data:')) {
    return trimmed
      .split('\n')
      .map((line) => {
        if (!line.startsWith('data:')) return line;
        const payload = line.slice(5).trim();
        if (payload.startsWith('{') || payload.startsWith('[')) {
          try {
            return `data: ${JSON.stringify(JSON.parse(payload), null, 2)}`;
          } catch {
            return line;
          }
        }
        return line;
      })
      .join('\n');
  }
  return raw;
}

function statusClass(entry: HttpEntrySummary): 'ok' | 'warn' | 'err' | 'guard' {
  if (entry.protocol === 'TLS-Pinning-Guard') return 'guard';
  if (!entry.ok || entry.statusCode === 0 || entry.statusCode >= 500) return 'err';
  if (entry.statusCode >= 300) return 'warn';
  return 'ok';
}

function sourceBadgeLabel(source: string): string {
  if (source === 'antigravity_tap') return 'Antigravity Tap';
  if (source === 'rust_proxy_mitm') return 'Proxy MITM';
  if (source === 'rust_proxy_tunnel') return 'Proxy Tunnel';
  if (source === 'rust_proxy_http') return 'Proxy HTTP';
  return source;
}

export interface HttpToolkitPanelProps {
  isActive?: boolean;
}

export function HttpToolkitPanel({ isActive = true }: HttpToolkitPanelProps) {
  const preloadedSnapshot = useAppPreloadStore(
    (s) => s.httpToolkitSnapshot as HttpToolkitQueryResponse | null,
  );
  const setPreloadedSnapshot = useAppPreloadStore((s) => s.setHttpToolkitSnapshot);

  const [data, setDataLocal] = useState<HttpToolkitQueryResponse | null>(preloadedSnapshot);
  const setData = useCallback(
    (next: HttpToolkitQueryResponse) => {
      setDataLocal(next);
      setPreloadedSnapshot(next);
    },
    [setPreloadedSnapshot],
  );
  const [loading, setLoading] = useState(!preloadedSnapshot);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [notice, setNotice] = useToastState<{ kind: 'success' | 'error'; text: string } | null>(null, 'success');

  // Bộ lọc
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [proxyPortInput, setProxyPortInput] = useState(() =>
    preloadedSnapshot?.status?.proxyPort ? String(preloadedSnapshot.status.proxyPort) : '18080',
  );

  // Trình thanh tra (Inspector)
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<HttpEntryDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('overview');
  const [maskSecrets, setMaskSecrets] = useState(true);
  const [prettyJson, setPrettyJson] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;

  const fetchSnapshot = useCallback(async () => {
    try {
      const res = await queryHttpToolkitEntries({
        search: search.trim() || undefined,
        method: methodFilter,
        statusFilter,
        sourceFilter,
        limit: 300,
      });
      setData(res);
      if (res.status.proxyPort) {
        setProxyPortInput((prev) => (prev ? prev : String(res.status.proxyPort)));
      }
    } catch (err) {
      setNotice({ kind: 'error', text: `Không tải được dữ liệu HTTP ToolKit: ${String(err)}` });
    } finally {
      setLoading(false);
    }
  }, [search, methodFilter, statusFilter, sourceFilter, setData]);

  useEffect(() => {
    void fetchSnapshot();
  }, [fetchSnapshot]);

  // Đồng bộ tức thì khi quay trở lại giao diện HTTP ToolKit
  useEffect(() => {
    if (isActive && !pausedRef.current) {
      void fetchSnapshot();
    }
  }, [isActive, fetchSnapshot]);

  // Cập nhật tức thì khi có sự kiện Tauri từ lõi Rust (có debounce nhẹ khi ở nền) + polling thích ứng
  useEffect(() => {
    let debounceTimer: number | null = null;
    const unlisten = subscribeTauriEvent('http-toolkit:update', () => {
      if (pausedRef.current || !isActiveRef.current || !isMainWindowContentVisible()) return;
      if (debounceTimer !== null) return;
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        if (!pausedRef.current && isActiveRef.current && isMainWindowContentVisible()) {
          void fetchSnapshot();
        }
      }, 150);
    });

    // Only poll when HTTP ToolKit tab is actively visible AND main window is visible
    let timer: number | null = null;
    const startTimer = () => {
      if (timer !== null || !isActive) return;
      timer = window.setInterval(() => {
        if (!pausedRef.current && isMainWindowContentVisible()) {
          void fetchSnapshot();
        }
      }, 3000);
    };
    const stopTimer = () => {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };
    if (isActive && isMainWindowContentVisible()) {
      startTimer();
    }
    const unsubVis = subscribeMainWindowContentVisibility((visible) => {
      if (visible && isActive) {
        startTimer();
        if (!pausedRef.current) void fetchSnapshot();
      } else {
        stopTimer();
      }
    });

    return () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      unlisten();
      unsubVis();
      stopTimer();
    };
  }, [fetchSnapshot, isActive]);

  // Nạp chi tiết gói tin khi chọn dòng
  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    void getHttpToolkitEntryDetail(selectedId)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch(() => {
        if (!cancelled) setDetail(null);
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const showToast = useCallback((kind: 'success' | 'error', text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => {
      setNotice((curr) => (curr?.text === text ? null : curr));
    }, 5500);
  }, []);

  const copyText = useCallback(async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1600);
    } catch {
      showToast('error', 'Không sao chép được vào bảng nhớ tạm.');
    }
  }, [showToast]);

  const status = data?.status;
  const stats = data?.stats;
  const entries = data?.entries ?? [];

  const updateCapture = useCallback(
    async (next: { tapEnabled: boolean; proxyEnabled: boolean; deepMitm: boolean }) => {
      const parsedPort = Number.parseInt(proxyPortInput, 10);
      const validPort =
        Number.isFinite(parsedPort) && parsedPort >= 1024 && parsedPort <= 65535
          ? parsedPort
          : 18080;
      setBusyAction('capture');
      try {
        await setHttpToolkitCapture({
          tapEnabled: next.tapEnabled,
          proxyEnabled: next.proxyEnabled,
          deepMitm: next.deepMitm,
          proxyPort: validPort,
        });
        await fetchSnapshot();
        if (next.tapEnabled) {
          showToast(
            'success',
            'Đã bật Antigravity Native Tap — mọi yêu cầu HTTP/HTTPS/Connect-RPC/SSE của Antigravity sẽ đổ về trực tiếp.',
          );
        } else if (next.proxyEnabled) {
          showToast(
            'success',
            `Đã bật Embedded Rust Proxy tại http://127.0.0.1:${validPort}${next.deepMitm ? ' (Deep HTTPS MITM + Smart Pinning Guard)' : ' (TLS Passthrough)'}.`,
          );
        } else {
          showToast('success', 'Đã dừng thu thập lưu lượng HTTP ToolKit (0 độ trễ).');
        }
      } catch (err) {
        showToast('error', String(err));
      } finally {
        setBusyAction(null);
      }
    },
    [proxyPortInput, fetchSnapshot, showToast],
  );

  const handleToggleCa = useCallback(async () => {
    if (!status) return;
    setBusyAction('ca');
    try {
      const res = status.caInstalled
        ? await uninstallHttpToolkitCaCert()
        : await installHttpToolkitCaCert();
      await fetchSnapshot();
      showToast(res.ok ? 'success' : 'error', res.message);
    } catch (err) {
      showToast('error', String(err));
    } finally {
      setBusyAction(null);
    }
  }, [status, fetchSnapshot, showToast]);

  const handleClear = useCallback(async () => {
    setBusyAction('clear');
    try {
      await clearHttpToolkitEntries();
      setSelectedId(null);
      setDetail(null);
      await fetchSnapshot();
    } catch (err) {
      showToast('error', String(err));
    } finally {
      setBusyAction(null);
    }
  }, [fetchSnapshot, showToast]);

  const handleExportHar = useCallback(async () => {
    setBusyAction('har');
    try {
      const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const target = await save({
        title: 'Xuất nhật ký lưu lượng HTTP ToolKit (.har)',
        defaultPath: `amd-http-toolkit-${ts}.har`,
        filters: [{ name: 'HTTP Archive (HAR 1.2)', extensions: ['har', 'json'] }],
      });
      if (!target) return;
      const saved = await exportHttpToolkitHar(target);
      showToast('success', `Đã xuất chuẩn HAR 1.2 thành công tại: ${saved}`);
    } catch (err) {
      showToast('error', `Lỗi xuất HAR: ${String(err)}`);
    } finally {
      setBusyAction(null);
    }
  }, [showToast]);

  // Dữ liệu 2 đồ thị
  const trafficChart = useMemo(() => {
    const seriesList = data?.timeSeries ?? [];
    const labels = seriesList.map((b) => b.label);
    const series: SuperBarSeries[] = [
      {
        id: 'ok',
        label: 'Đạt (2xx)',
        color: '#10b981',
        colorEnd: '#34d399',
        values: seriesList.map((b) => b.okCount),
      },
      {
        id: 'warn',
        label: '3xx / Cảnh báo',
        color: '#f59e0b',
        colorEnd: '#fbbf24',
        values: seriesList.map((b) => b.warnCount),
      },
      {
        id: 'err',
        label: 'Lỗi (5xx / Mạng)',
        color: '#ef4444',
        colorEnd: '#f87171',
        values: seriesList.map((b) => b.errorCount),
      },
    ];
    return { labels, series };
  }, [data?.timeSeries]);

  const endpointChart = useMemo(() => {
    const tops = data?.topEndpoints ?? [];
    const labels = tops.map((e) =>
      e.endpoint.length > 22 ? `${e.endpoint.slice(0, 21)}…` : e.endpoint,
    );
    const tooltipLabels = tops.map(
      (e) => `${e.endpoint} (${e.count} lượt · ${formatBytes(e.totalBytes)})`,
    );
    const series: SuperBarSeries[] = [
      {
        id: 'avg',
        label: 'Trung bình (Avg ms)',
        color: '#3b82f6',
        colorEnd: '#60a5fa',
        values: tops.map((e) => Math.round(e.avgLatencyMs)),
      },
      {
        id: 'p95',
        label: 'Ngưỡng P95 (ms)',
        color: '#8b5cf6',
        colorEnd: '#a78bfa',
        values: tops.map((e) => e.p95LatencyMs),
      },
    ];
    return { labels, tooltipLabels, series };
  }, [data?.topEndpoints]);

  const maxRowDuration = useMemo(() => {
    let max = 1;
    for (const e of entries) {
      if (e.durationMs > max) max = e.durationMs;
    }
    return max;
  }, [entries]);

  const activeEntry = detail?.entry ?? null;
  const activeCurl = activeEntry
    ? maskSecrets
      ? detail?.curlMasked ?? ''
      : detail?.curlRaw ?? ''
    : '';

  const diagnosticItems = useMemo(() => {
    if (!activeEntry) return [];
    const list: Array<{ level: 'ok' | 'warn' | 'err'; title: string; detail: string }> = [];
    if (activeEntry.protocol === 'TLS-Pinning-Guard') {
      list.push({
        level: 'warn',
        title: 'Smart Pinning Guard đã kích hoạt',
        detail:
          activeEntry.errorMessage ||
          'Máy chủ đích bật TLS Certificate Pinning nên hệ thống đã tự chuyển sang Passthrough an toàn để không làm ngắt kết nối ứng dụng.',
      });
    } else if (activeEntry.ok) {
      list.push({
        level: 'ok',
        title: `Kết nối thành công (HTTP ${activeEntry.statusCode || 200})`,
        detail: `Phản hồi ổn định qua ${activeEntry.protocol}, TTFB ${formatMs(activeEntry.ttfbMs)}, tổng thời gian ${formatMs(activeEntry.durationMs)}.`,
      });
    } else {
      list.push({
        level: 'err',
        title: `Yêu cầu lỗi (${activeEntry.statusCode ? `HTTP ${activeEntry.statusCode}` : 'Lỗi tầng mạng / TLS'})`,
        detail:
          activeEntry.errorMessage ||
          'Máy chủ trả mã lỗi hoặc kết nối bị ngắt trước khi hoàn tất phản hồi.',
      });
    }

    if (activeEntry.durationMs >= 3000) {
      list.push({
        level: 'warn',
        title: 'Độ trễ cao (> 3 giây)',
        detail: activeEntry.isStreaming
          ? 'Đây là luồng Streaming / SSE (thời lượng dài theo thời gian sinh token AI).'
          : `TTFB chiếm ${formatMs(activeEntry.ttfbMs)} trên tổng ${formatMs(activeEntry.durationMs)}. Hãy kiểm tra proxy, mạng hoặc tải máy chủ đích.`,
      });
    }
    if (activeEntry.requestBytes + activeEntry.responseBytes >= 512 * 1024) {
      list.push({
        level: 'warn',
        title: 'Payload kích thước lớn',
        detail: `Tổng lưu lượng ${formatBytes(activeEntry.requestBytes + activeEntry.responseBytes)} (Gửi ${formatBytes(activeEntry.requestBytes)} · Nhận ${formatBytes(activeEntry.responseBytes)}).`,
      });
    }
    return list;
  }, [activeEntry]);

  return (
    <div className="httk-root">
      {/* Thanh điều khiển trung tâm */}
      <div className="httk-control-card">
        <div className="httk-control-head">
          <div className="httk-title-group">
            <div className="httk-title-icon">
              <Radar size={20} />
            </div>
            <div>
              <div className="httk-title-row">
                <h3>AMD+ HTTP ToolKit</h3>
                <span className="httk-badge-embedded">Nhúng 100% nội bộ · Zero External</span>
              </div>
              <p className="httk-subtitle">
                Giám sát trực tiếp lưu lượng API, Connect-RPC, SSE &amp; HTTPS của Antigravity Desktop theo thời gian thực với đồ thị tốc độ, tỷ lệ đạt/lỗi và trình thanh tra gói tin chuyên sâu.
              </p>
            </div>
          </div>

          <div className="httk-status-pills">
            <span className={`httk-pill ${status?.tapEnabled ? 'is-on' : 'is-off'}`}>
              <span className="httk-dot" />
              Antigravity Tap: {status?.tapEnabled ? 'Đang bắt' : 'Đang tắt'}
            </span>
            <span className={`httk-pill ${status?.proxyRunning ? 'is-on' : 'is-off'}`}>
              <span className="httk-dot" />
              Rust Proxy: {status?.proxyRunning ? `:${status.proxyPort}` : 'Tắt'}
            </span>
            <span className={`httk-pill ${status?.caInstalled ? 'is-on' : 'is-warn'}`}>
              {status?.caInstalled ? <ShieldCheck size={13} /> : <ShieldAlert size={13} />}
              Root CA: {status?.caInstalled ? 'Đã tin cậy' : 'Chưa cài'}
            </span>
          </div>
        </div>

        <div className="httk-toolbar">
          {/* Lớp 1: Antigravity Native Tap */}
          <button
            type="button"
            className={`httk-primary-toggle ${status?.tapEnabled ? 'is-active' : ''}`}
            disabled={busyAction !== null}
            onClick={() =>
              void updateCapture({
                tapEnabled: !status?.tapEnabled,
                proxyEnabled: Boolean(status?.proxyEnabled),
                deepMitm: Boolean(status?.deepMitm),
              })
            }
          >
            <Zap size={15} />
            <span>
              {status?.tapEnabled
                ? 'Đang bắt Antigravity (Bấm để dừng)'
                : 'Bắt Antigravity (Native Tap · 0 chứng chỉ)'}
            </span>
          </button>

          {/* Lớp 2: Embedded Rust Proxy + Deep MITM + Local Root CA */}
          <div className="httk-proxy-group">
            <button
              type="button"
              className={`httk-btn ${status?.proxyRunning ? 'is-active' : ''}`}
              disabled={busyAction !== null}
              onClick={() =>
                void updateCapture({
                  tapEnabled: Boolean(status?.tapEnabled),
                  proxyEnabled: !status?.proxyRunning,
                  deepMitm: Boolean(status?.deepMitm),
                })
              }
              title="Bật Embedded Rust HTTP/HTTPS Proxy để bắt thêm CLI / Trình duyệt / App ngoài"
            >
              <Server size={14} />
              <span>{status?.proxyRunning ? 'Tắt Proxy' : 'Bật Rust Proxy'}</span>
            </button>

            <input
              type="text"
              className="httk-port-input"
              value={proxyPortInput}
              onChange={(e) => setProxyPortInput(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
              disabled={Boolean(status?.proxyRunning)}
              title="Cổng lắng nghe Embedded Rust Proxy cục bộ"
              aria-label="Cổng Proxy"
            />

            <label
              className="httk-mitm-check"
              title="Giải mã nội dung HTTPS qua Proxy bằng Local Root CA (tự động bảo vệ host có TLS Pinning qua Smart Pinning Guard)"
            >
              <input
                type="checkbox"
                checked={Boolean(status?.deepMitm)}
                disabled={busyAction !== null}
                onChange={(e) =>
                  void updateCapture({
                    tapEnabled: Boolean(status?.tapEnabled),
                    proxyEnabled: Boolean(status?.proxyRunning),
                    deepMitm: e.target.checked,
                  })
                }
              />
              <span>Deep HTTPS MITM</span>
            </label>

            <button
              type="button"
              className={`httk-btn ${status?.caInstalled ? 'is-ca-ok' : 'is-ca-warn'}`}
              disabled={busyAction !== null}
              onClick={() => void handleToggleCa()}
              title={`Chứng chỉ cục bộ: ${status?.caCertPath ?? ''}`}
            >
              <ShieldCheck size={14} />
              <span>{status?.caInstalled ? 'Gỡ Root CA' : 'Cài Root CA 1 chạm'}</span>
            </button>
          </div>

          <div className="httk-actions-right">
            <button
              type="button"
              className={`httk-btn ${paused ? 'is-warn' : ''}`}
              onClick={() => setPaused((p) => !p)}
              title="Tạm dừng cuộn bảng để dễ soi gói tin"
            >
              {paused ? <Play size={14} /> : <Pause size={14} />}
              <span>{paused ? 'Tiếp tục UI' : 'Tạm dừng UI'}</span>
            </button>
            <button
              type="button"
              className="httk-btn"
              onClick={() => void fetchSnapshot()}
              title="Làm mới ngay"
            >
              <RefreshCw size={14} className={loading ? 'httk-spin' : ''} />
            </button>
            <button
              type="button"
              className="httk-btn"
              disabled={busyAction !== null || entries.length === 0}
              onClick={() => void handleExportHar()}
              title="Xuất toàn bộ bản ghi ra tệp chuẩn HAR 1.2"
            >
              <Download size={14} />
              <span>Xuất .har</span>
            </button>
            <button
              type="button"
              className="httk-btn is-danger"
              disabled={busyAction !== null || (status?.totalCaptured ?? 0) === 0}
              onClick={() => void handleClear()}
              title="Xóa toàn bộ bộ đệm gói tin hiện tại"
            >
              <Trash2 size={14} />
              <span>Xóa</span>
            </button>
          </div>
        </div>

        {/* Ghi chú hướng dẫn nhanh + Smart Pinning Guard */}
        <div className="httk-meta-strip">
          <span>
            <strong>Lớp 1 (Mặc định):</strong> Bật <em>Antigravity Native Tap</em> để bắt trực tiếp mọi HTTP/HTTPS/Connect-RPC/SSE ngay trong <code>amd-antigravity-runtime</code> (0 độ trễ khi tắt, không phá TLS pinning).
          </span>
          {status?.proxyRunning && (
            <span className="httk-proxy-hint">
              Proxy địa chỉ: <code>{status.proxyAddress}</code>
              <button
                type="button"
                className="httk-mini-copy"
                onClick={() => void copyText('proxyAddr', status.proxyAddress)}
              >
                {copiedKey === 'proxyAddr' ? <Check size={12} /> : <Copy size={12} />}
              </button>
            </span>
          )}
          {status && status.bypassedHosts.length > 0 && (
            <span className="httk-pinning-badge">
              <ShieldAlert size={13} />
              Smart Pinning Guard đang bảo vệ ({status.bypassedHosts.length}): {status.bypassedHosts.join(', ')}
            </span>
          )}
        </div>

        {notice && (
          <div className={`httk-notice ${notice.kind}`}>
            {notice.kind === 'success' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
            <span>{notice.text}</span>
          </div>
        )}
      </div>

      {/* 4 Thẻ KPI Realtime */}
      <div className="httk-kpi-grid">
        <div className="httk-kpi-card">
          <div className="httk-kpi-label">
            <Activity size={14} />
            <span>Tổng Request bắt được</span>
          </div>
          <div className="httk-kpi-value">{(stats?.totalRequests ?? 0).toLocaleString('vi-VN')}</div>
          <div className="httk-kpi-sub">
            <span className="is-ok">{stats?.okCount ?? 0} Đạt</span>
            <span>·</span>
            <span className="is-warn">{stats?.warnCount ?? 0} 3xx/4xx</span>
            <span>·</span>
            <span className="is-stream">{stats?.streamingCount ?? 0} Stream</span>
          </div>
        </div>

        <div className="httk-kpi-card">
          <div className="httk-kpi-label">
            <CheckCircle2 size={14} />
            <span>Tỷ lệ Đạt (Success Rate)</span>
          </div>
          <div className="httk-kpi-value">
            {(stats?.successRate ?? 100).toFixed(1)}%
          </div>
          <div className="httk-kpi-bar">
            <div
              className={`httk-kpi-bar-fill ${(stats?.successRate ?? 100) >= 95 ? 'ok' : (stats?.successRate ?? 100) >= 80 ? 'warn' : 'err'}`}
              style={{ width: `${Math.min(100, Math.max(0, stats?.successRate ?? 100))}%` }}
            />
          </div>
          <div className="httk-kpi-sub">
            <span className={(stats?.errorCount ?? 0) > 0 ? 'is-err' : ''}>
              {stats?.errorCount ?? 0} lượt lỗi 5xx / mạng
            </span>
          </div>
        </div>

        <div className="httk-kpi-card">
          <div className="httk-kpi-label">
            <Clock size={14} />
            <span>Tốc độ phản hồi (Latency)</span>
          </div>
          <div className="httk-kpi-value">{formatMs(stats?.avgLatencyMs ?? 0)}</div>
          <div className="httk-kpi-sub">
            <span>P95: <strong>{formatMs(stats?.p95LatencyMs ?? 0)}</strong></span>
            <span>·</span>
            <span>TTFB TB: <strong>{formatMs(stats?.avgTtfbMs ?? 0)}</strong></span>
          </div>
        </div>

        <div className="httk-kpi-card">
          <div className="httk-kpi-label">
            <ArrowDownUp size={14} />
            <span>Tổng dữ liệu truyền / nhận</span>
          </div>
          <div className="httk-kpi-value">
            {formatBytes((stats?.totalReqBytes ?? 0) + (stats?.totalResBytes ?? 0))}
          </div>
          <div className="httk-kpi-sub">
            <span>↑ Gửi: <strong>{formatBytes(stats?.totalReqBytes ?? 0)}</strong></span>
            <span>·</span>
            <span>↓ Nhận: <strong>{formatBytes(stats?.totalResBytes ?? 0)}</strong></span>
          </div>
        </div>
      </div>

      {/* 2 Đồ thị trực quan */}
      <div className="httk-charts-grid">
        <div className="httk-chart-box">
          <UsageSuperBarChart
            title="Lưu lượng API & Trạng thái Đạt / Lỗi"
            subtitle="Phân bổ theo mốc thời gian thực (2xx Đạt · 3xx/4xx Cảnh báo · 5xx/Mạng Lỗi)"
            labels={trafficChart.labels}
            series={trafficChart.series}
            formatValue={(v) => `${Math.round(v)} req`}
            defaultMode="stacked"
            height={275}
            emptyLabel="Chưa có gói tin nào. Hãy bật Antigravity Native Tap hoặc Rust Proxy để xem đồ thị trực tiếp."
          />
        </div>
        <div className="httk-chart-box">
          <UsageSuperBarChart
            title="Tốc độ xử lý theo Top Endpoints / RPC"
            subtitle="So sánh độ trễ trung bình (Avg) và ngưỡng 95% (P95)"
            labels={endpointChart.labels}
            tooltipLabels={endpointChart.tooltipLabels}
            series={endpointChart.series}
            formatValue={(v) => formatMs(v)}
            defaultMode="grouped"
            height={275}
            emptyLabel="Chưa có thống kê endpoint nào."
          />
        </div>
      </div>

      {/* Thanh bộ lọc */}
      <div className="httk-filter-bar">
        <div className="httk-search-wrap">
          <Search size={14} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo URL, host, RPC method (vd: SendUserCascadeMessage), mã 200/429/500..."
          />
        </div>
        <SingleSelectDropdown
          value={methodFilter}
          options={METHOD_OPTIONS}
          onChange={setMethodFilter}
          variant="compact"
          ariaLabel="Lọc theo phương thức"
        />
        <SingleSelectDropdown
          value={statusFilter}
          options={STATUS_OPTIONS}
          onChange={setStatusFilter}
          variant="compact"
          ariaLabel="Lọc theo trạng thái"
        />
        <SingleSelectDropdown
          value={sourceFilter}
          options={SOURCE_OPTIONS}
          onChange={setSourceFilter}
          variant="compact"
          ariaLabel="Lọc theo nguồn bắt"
        />
        <div className="httk-match-count">
          Hiển thị <strong>{entries.length}</strong> / {data?.totalMatched ?? 0}
        </div>
      </div>

      {/* Bố cục Master - Detail 2 cột */}
      <div className="httk-workspace">
        {/* Cột trái: Luồng gói tin trực tiếp */}
        <div className="httk-table-pane">
          <div className="httk-table-head">
            <span>Giờ</span>
            <span>TT</span>
            <span>Phương thức</span>
            <span>Đích đến / RPC Endpoint</span>
            <span className="is-right">↑ / ↓</span>
            <span className="is-right">Tốc độ</span>
          </div>
          <div className="httk-table-body">
            {entries.length === 0 ? (
              <div className="httk-empty-list">
                <Radar size={32} />
                <strong>Chưa ghi nhận yêu cầu mạng nào</strong>
                <p>
                  Bấm nút <strong>Bắt Antigravity (Native Tap)</strong> ở trên rồi thao tác hoặc gửi tin nhắn trên Antigravity Desktop — toàn bộ API, Connect-RPC, SSE và tốc độ sẽ xuất hiện tức thì tại đây.
                </p>
              </div>
            ) : (
              entries.map((item) => {
                const stCls = statusClass(item);
                const isSelected = selectedId === item.id;
                const barPct = Math.max(4, Math.min(100, (item.durationMs / maxRowDuration) * 100));
                const primaryLabel = item.rpcMethod
                  ? `${item.rpcMethod}`
                  : item.path || '/';
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`httk-row ${isSelected ? 'is-selected' : ''} is-${stCls}`}
                    onClick={() => setSelectedId(item.id)}
                  >
                    <span className="httk-col-time">{formatClock(item.startedAtMs)}</span>
                    <span className={`httk-status-pill is-${stCls}`}>
                      {item.statusCode > 0 ? item.statusCode : 'ERR'}
                    </span>
                    <span className="httk-col-method">
                      <span className={`httk-method-tag m-${item.method.toLowerCase()}`}>
                        {item.method}
                      </span>
                      <span className="httk-proto-mini">{item.protocol}</span>
                    </span>
                    <span className="httk-col-target">
                      <strong className="httk-target-main" title={item.url}>
                        {item.rpcMethod && <span className="httk-rpc-dot">RPC</span>}
                        {primaryLabel}
                      </strong>
                      <span className="httk-target-host">
                        {item.host} · {sourceBadgeLabel(item.source)}
                      </span>
                    </span>
                    <span className="httk-col-size is-right">
                      <span>↑{formatBytes(item.requestBytes)}</span>
                      <span>↓{formatBytes(item.responseBytes)}</span>
                    </span>
                    <span className="httk-col-lat is-right">
                      <strong>{formatMs(item.durationMs)}</strong>
                      <span className="httk-mini-waterfall">
                        <span
                          className={`httk-mini-waterfall-fill is-${stCls}`}
                          style={{ width: `${barPct}%` }}
                        />
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Cột phải: Inspector chi tiết */}
        <div className="httk-inspector-pane">
          {!selectedId ? (
            <div className="httk-inspector-empty">
              <Terminal size={28} />
              <strong>Chọn một dòng bên trái để thanh tra chi tiết</strong>
              <p>
                Xem đầy đủ Request/Response Headers, Payload JSON/SSE/Protobuf, sơ đồ thời gian Waterfall (TTFB vs Download), chẩn đoán lỗi và lệnh Copy cURL.
              </p>
            </div>
          ) : detailLoading || !activeEntry ? (
            <div className="httk-inspector-empty">
              <RefreshCw size={22} className="httk-spin" />
              <span>Đang tải chi tiết gói tin...</span>
            </div>
          ) : (
            <div className="httk-inspector-content">
              <div className="httk-inspector-top">
                <div className="httk-inspector-url-row">
                  <span className={`httk-method-tag m-${activeEntry.method.toLowerCase()}`}>
                    {activeEntry.method}
                  </span>
                  <span
                    className={`httk-status-pill is-${statusClass({
                      ...activeEntry,
                      contentType: '',
                    })}`}
                  >
                    {activeEntry.statusCode > 0
                      ? `${activeEntry.statusCode} ${activeEntry.statusText}`
                      : 'Lỗi kết nối'}
                  </span>
                  <span className="httk-proto-pill">{activeEntry.protocol}</span>
                </div>
                <div className="httk-inspector-url" title={activeEntry.url}>
                  {activeEntry.url}
                </div>
                <div className="httk-inspector-actions">
                  <button
                    type="button"
                    className="httk-btn-xs"
                    onClick={() => void copyText('url', activeEntry.url)}
                  >
                    {copiedKey === 'url' ? <Check size={12} /> : <Copy size={12} />}
                    <span>Copy URL</span>
                  </button>
                  <button
                    type="button"
                    className="httk-btn-xs"
                    onClick={() => void copyText('curl', activeCurl)}
                  >
                    {copiedKey === 'curl' ? <Check size={12} /> : <Terminal size={12} />}
                    <span>Copy cURL</span>
                  </button>
                  <button
                    type="button"
                    className={`httk-btn-xs ${!maskSecrets ? 'is-warn' : ''}`}
                    onClick={() => setMaskSecrets((m) => !m)}
                    title="Ẩn/hiện Authorization, Cookie, API Key trong Headers & cURL"
                  >
                    {maskSecrets ? <EyeOff size={12} /> : <Eye size={12} />}
                    <span>{maskSecrets ? 'Đang ẩn Token' : 'Đang hiện Token'}</span>
                  </button>
                  <button
                    type="button"
                    className={`httk-btn-xs ${prettyJson ? 'is-active' : ''}`}
                    onClick={() => setPrettyJson((p) => !p)}
                  >
                    <span>{prettyJson ? 'Pretty JSON' : 'Raw Text'}</span>
                  </button>
                </div>
              </div>

              {/* 4 Tab Inspector */}
              <div className="httk-insp-tabs">
                <button
                  type="button"
                  className={inspectorTab === 'overview' ? 'active' : ''}
                  onClick={() => setInspectorTab('overview')}
                >
                  Tổng quan &amp; Waterfall
                </button>
                <button
                  type="button"
                  className={inspectorTab === 'request' ? 'active' : ''}
                  onClick={() => setInspectorTab('request')}
                >
                  Request ({Object.keys(activeEntry.requestHeaders).length})
                </button>
                <button
                  type="button"
                  className={inspectorTab === 'response' ? 'active' : ''}
                  onClick={() => setInspectorTab('response')}
                >
                  Response ({Object.keys(activeEntry.responseHeaders).length})
                </button>
                <button
                  type="button"
                  className={inspectorTab === 'diagnose' ? 'active' : ''}
                  onClick={() => setInspectorTab('diagnose')}
                >
                  Chẩn đoán &amp; cURL
                </button>
              </div>

              <div className="httk-insp-body">
                {inspectorTab === 'overview' && (
                  <div className="httk-overview-tab">
                    {/* Waterfall Timing */}
                    <div className="httk-section-card">
                      <h4>Phân rã thời gian (Timing Waterfall)</h4>
                      <div className="httk-waterfall-bar">
                        {(() => {
                          const total = Math.max(1, activeEntry.durationMs);
                          const ttfb = Math.min(total, activeEntry.ttfbMs);
                          const dl = Math.max(0, total - ttfb);
                          const ttfbPct = (ttfb / total) * 100;
                          const dlPct = (dl / total) * 100;
                          return (
                            <>
                              <div
                                className="httk-wf-seg ttfb"
                                style={{ width: `${Math.max(4, ttfbPct)}%` }}
                                title={`TTFB (Chờ máy chủ): ${formatMs(ttfb)}`}
                              />
                              <div
                                className="httk-wf-seg download"
                                style={{ width: `${Math.max(dl > 0 ? 4 : 0, dlPct)}%` }}
                                title={`Nhận dữ liệu / Stream: ${formatMs(dl)}`}
                              />
                            </>
                          );
                        })()}
                      </div>
                      <div className="httk-waterfall-legend">
                        <span>
                          <i className="dot ttfb" /> TTFB (Chờ phản hồi đầu):{' '}
                          <strong>{formatMs(activeEntry.ttfbMs)}</strong>
                        </span>
                        <span>
                          <i className="dot download" /> Nhận tải / Stream:{' '}
                          <strong>
                            {formatMs(Math.max(0, activeEntry.durationMs - activeEntry.ttfbMs))}
                          </strong>
                        </span>
                        <span>
                          Tổng thời gian: <strong>{formatMs(activeEntry.durationMs)}</strong>
                        </span>
                      </div>
                    </div>

                    {/* Bảng siêu dữ liệu */}
                    <div className="httk-kv-table">
                      <div>
                        <span>Nguồn thu thập</span>
                        <strong>{sourceBadgeLabel(activeEntry.source)}</strong>
                      </div>
                      <div>
                        <span>Máy chủ (Host)</span>
                        <strong>{activeEntry.host || '—'}</strong>
                      </div>
                      <div>
                        <span>Đường dẫn / RPC</span>
                        <strong>{activeEntry.rpcMethod || activeEntry.path || '/'}</strong>
                      </div>
                      <div>
                        <span>Thời điểm bắt đầu</span>
                        <strong>{new Date(activeEntry.startedAtMs).toLocaleString('vi-VN')}</strong>
                      </div>
                      <div>
                        <span>Kích thước Request</span>
                        <strong>{formatBytes(activeEntry.requestBytes)}</strong>
                      </div>
                      <div>
                        <span>Kích thước Response</span>
                        <strong>{formatBytes(activeEntry.responseBytes)}</strong>
                      </div>
                      <div>
                        <span>Chế độ Stream</span>
                        <strong>{activeEntry.isStreaming ? 'Có (SSE / Streaming)' : 'Không'}</strong>
                      </div>
                      {activeEntry.errorMessage && (
                        <div className="is-err-row">
                          <span>Thông báo lỗi</span>
                          <strong>{activeEntry.errorMessage}</strong>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {inspectorTab === 'request' && (
                  <div className="httk-payload-tab">
                    <div className="httk-sub-head">
                      <h4>Request Headers ({Object.keys(activeEntry.requestHeaders).length})</h4>
                    </div>
                    <div className="httk-headers-list">
                      {Object.keys(activeEntry.requestHeaders).length === 0 ? (
                        <div className="httk-muted">Không có Request Headers.</div>
                      ) : (
                        Object.entries(activeEntry.requestHeaders).map(([k, v]) => (
                          <div key={k} className="httk-header-row">
                            <span className="httk-h-key">{k}</span>
                            <span className="httk-h-val">
                              {maskSecrets && isSensitiveHeader(k) ? maskHeaderValue(v) : v}
                            </span>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="httk-sub-head">
                      <h4>Request Body ({formatBytes(activeEntry.requestBytes)})</h4>
                      {activeEntry.requestBodyPreview && (
                        <button
                          type="button"
                          className="httk-btn-xs"
                          onClick={() =>
                            void copyText('reqBody', activeEntry.requestBodyPreview)
                          }
                        >
                          {copiedKey === 'reqBody' ? <Check size={12} /> : <Copy size={12} />}
                          <span>Sao chép</span>
                        </button>
                      )}
                    </div>
                    {activeEntry.requestBodyPreview ? (
                      <pre className="httk-code-box">
                        {formatBodyDisplay(activeEntry.requestBodyPreview, prettyJson)}
                      </pre>
                    ) : (
                      <div className="httk-muted">Yêu cầu không có dữ liệu thân (Body trống).</div>
                    )}
                  </div>
                )}

                {inspectorTab === 'response' && (
                  <div className="httk-payload-tab">
                    <div className="httk-sub-head">
                      <h4>Response Headers ({Object.keys(activeEntry.responseHeaders).length})</h4>
                    </div>
                    <div className="httk-headers-list">
                      {Object.keys(activeEntry.responseHeaders).length === 0 ? (
                        <div className="httk-muted">Không có Response Headers.</div>
                      ) : (
                        Object.entries(activeEntry.responseHeaders).map(([k, v]) => (
                          <div key={k} className="httk-header-row">
                            <span className="httk-h-key">{k}</span>
                            <span className="httk-h-val">
                              {maskSecrets && isSensitiveHeader(k) ? maskHeaderValue(v) : v}
                            </span>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="httk-sub-head">
                      <h4>Response Body ({formatBytes(activeEntry.responseBytes)})</h4>
                      {activeEntry.responseBodyPreview && (
                        <button
                          type="button"
                          className="httk-btn-xs"
                          onClick={() =>
                            void copyText('resBody', activeEntry.responseBodyPreview)
                          }
                        >
                          {copiedKey === 'resBody' ? <Check size={12} /> : <Copy size={12} />}
                          <span>Sao chép</span>
                        </button>
                      )}
                    </div>
                    {activeEntry.responseBodyPreview ? (
                      <pre className="httk-code-box">
                        {formatBodyDisplay(activeEntry.responseBodyPreview, prettyJson)}
                      </pre>
                    ) : (
                      <div className="httk-muted">Không có nội dung phản hồi hoặc phản hồi rỗng.</div>
                    )}
                  </div>
                )}

                {inspectorTab === 'diagnose' && (
                  <div className="httk-diagnose-tab">
                    <div className="httk-diag-list">
                      {diagnosticItems.map((item, idx) => (
                        <div key={idx} className={`httk-diag-card is-${item.level}`}>
                          {item.level === 'ok' ? (
                            <CheckCircle2 size={16} />
                          ) : item.level === 'warn' ? (
                            <AlertTriangle size={16} />
                          ) : (
                            <XCircle size={16} />
                          )}
                          <div>
                            <strong>{item.title}</strong>
                            <p>{item.detail}</p>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="httk-sub-head">
                      <h4>
                        Lệnh tái lập cURL ({maskSecrets ? 'Đã ẩn Token bảo mật' : 'Nguyên văn'})
                      </h4>
                      <button
                        type="button"
                        className="httk-btn-xs"
                        onClick={() => void copyText('curlBox', activeCurl)}
                      >
                        {copiedKey === 'curlBox' ? <Check size={12} /> : <Copy size={12} />}
                        <span>Sao chép cURL</span>
                      </button>
                    </div>
                    <pre className="httk-code-box">{activeCurl}</pre>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
