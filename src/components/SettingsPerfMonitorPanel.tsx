import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
  Cpu,
  HardDrive,
  MemoryStick,
  RefreshCw,
  RotateCcw,
  Server,
} from 'lucide-react';
import { SingleSelectDropdown } from './SingleSelectDropdown';
import {
  getLongTaskSnapshot,
  installLongTaskMonitor,
  resetLongTaskStats,
  subscribeLongTasks,
} from '../utils/longTaskMonitor';
import { subscribeUiTick } from '../utils/uiTicker';
import './SettingsPerfMonitorPanel.css';

interface TaskStatDto {
  name: string;
  runs: number;
  skipped: number;
  lastMs: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  totalMs: number;
  pctTotal: number;
  lastAt: number;
}

interface HostMetricsDto {
  pid: number;
  uptimeSecs: number;
  cpuCores: number;
  rssBytes: number;
  peakRssBytes: number;
  privateBytes: number;
  pageFaults: number;
  cpuPercent: number;
  cpuUserMs: number;
  cpuKernelMs: number;
  diskReadBytes: number;
  diskWriteBytes: number;
  diskReadOps: number;
  diskWriteOps: number;
  diskReadKbps: number;
  diskWriteKbps: number;
  handleCount: number;
  threadCount: number;
  mainWindowVisible: boolean;
  resourceSaverEnabled: boolean;
}

interface ChildProcessDto {
  pid: number;
  parentPid: number | null;
  name: string;
  group: string;
  rssBytes: number;
  virtualBytes: number;
  cpuPercent: number;
  diskReadBytes: number;
  diskWriteBytes: number;
}

interface ProcessTreeSummaryDto {
  totalProcesses: number;
  webviewProcesses: number;
  sidecarProcesses: number;
  totalRssBytes: number;
  webviewRssBytes: number;
  sidecarRssBytes: number;
  totalCpuPercent: number;
  processes: ChildProcessDto[];
}

interface ThreadMetricDto {
  tid: number;
  name: string;
  cpuUserMs: number;
  cpuKernelMs: number;
  cpuTotalMs: number;
  cpuPercent: number;
}

interface TokioWorkerDto {
  index: number;
  parkCount: number;
  busyDurationMs: number;
}

interface TokioRuntimeDto {
  numWorkers: number;
  numAliveTasks: number;
  globalQueueDepth: number;
  workers: TokioWorkerDto[];
}

interface PerfHistoryPoint {
  timestampMs: number;
  hostRssMb: number;
  privateMb: number;
  totalRssMb: number | null;
  cpuPercent: number;
  diskWriteKbps: number;
  handles: number;
  threads: number;
}

interface PerfSnapshot {
  capturedAtMs: number;
  host: HostMetricsDto;
  processTree: ProcessTreeSummaryDto;
  tasks: TaskStatDto[];
  topThreads: ThreadMetricDto[];
  tokioRuntime: TokioRuntimeDto | null;
  history: PerfHistoryPoint[];
}

interface FrontendMemorySample {
  jsHeapUsedMb: number | null;
  jsHeapTotalMb: number | null;
  domNodes: number;
}

function formatMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

function formatDuration(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}g ${m}p ${rem}s`;
  if (m > 0) return `${m}p ${rem}s`;
  return `${rem}s`;
}

function formatTime(ms: number): string {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleTimeString('vi-VN', { hour12: false });
  } catch {
    return '—';
  }
}

function readFrontendMemorySample(): FrontendMemorySample {
  const perfMem = (performance as unknown as {
    memory?: { usedJSHeapSize?: number; totalJSHeapSize?: number };
  }).memory;
  const jsHeapUsedMb =
    typeof perfMem?.usedJSHeapSize === 'number'
      ? Math.round((perfMem.usedJSHeapSize / (1024 * 1024)) * 10) / 10
      : null;
  const jsHeapTotalMb =
    typeof perfMem?.totalJSHeapSize === 'number'
      ? Math.round((perfMem.totalJSHeapSize / (1024 * 1024)) * 10) / 10
      : null;
  const domNodes =
    typeof document !== 'undefined' ? document.getElementsByTagName('*').length : 0;
  return { jsHeapUsedMb, jsHeapTotalMb, domNodes };
}

function groupBadgeLabel(group: string): string {
  switch (group) {
    case 'host':
      return 'Host';
    case 'webview':
      return 'WebView2';
    case 'sidecar':
      return 'Sidecar';
    default:
      return 'Tiến trình con';
  }
}

function TrendSparkline({
  values,
  unit,
  color,
  label,
}: {
  values: number[];
  unit: string;
  color: string;
  label: string;
}) {
  const width = 320;
  const height = 74;
  const pad = 6;

  const stats = useMemo(() => {
    if (values.length === 0) {
      return { min: 0, max: 0, latest: 0, path: '', area: '' };
    }
    const min = Math.min(...values);
    const max = Math.max(...values);
    const latest = values[values.length - 1];
    const span = Math.max(max - min, 0.1);
    const stepX = values.length > 1 ? (width - pad * 2) / (values.length - 1) : 0;
    const pts = values.map((v, idx) => {
      const x = pad + idx * stepX;
      const y = height - pad - ((v - min) / span) * (height - pad * 2);
      return [x, y] as const;
    });
    const path = pts
      .map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
      .join(' ');
    const area =
      pts.length > 1
        ? `${path} L${pts[pts.length - 1][0].toFixed(1)},${(height - pad).toFixed(1)} L${pts[0][0].toFixed(1)},${(height - pad).toFixed(1)} Z`
        : '';
    return { min, max, latest, path, area };
  }, [values]);

  return (
    <div className="perf-sparkline-card">
      <div className="perf-sparkline-head">
        <span className="perf-sparkline-label">{label}</span>
        <span className="perf-sparkline-latest" style={{ color }}>
          {stats.latest.toFixed(1)} {unit}
        </span>
      </div>
      <svg
        className="perf-sparkline-svg"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={label}
      >
        {stats.area && <path d={stats.area} fill={color} fillOpacity="0.12" />}
        {stats.path && (
          <path d={stats.path} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" />
        )}
      </svg>
      <div className="perf-sparkline-foot">
        <span>Thấp nhất: {stats.min.toFixed(1)} {unit}</span>
        <span>Đỉnh: {stats.max.toFixed(1)} {unit}</span>
        <span>{values.length} mẫu</span>
      </div>
    </div>
  );
}

export function SettingsPerfMonitorPanel() {
  const [snapshot, setSnapshot] = useState<PerfSnapshot | null>(null);
  const [frontendMem, setFrontendMem] = useState<FrontendMemorySample>(() =>
    readFrontendMemorySample(),
  );
  const [longTasks, setLongTasks] = useState(() => getLongTaskSnapshot());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [autoRefreshSec, setAutoRefreshSec] = useState<number>(0);
  const [copied, setCopied] = useState(false);
  const [showThreads, setShowThreads] = useState(false);
  const inFlightRef = useRef(false);

  const fetchSnapshot = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    setError('');
    try {
      const data = await invoke<PerfSnapshot>('get_perf_stats');
      setSnapshot(data);
      setFrontendMem(readFrontendMemorySample());
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    installLongTaskMonitor();
    setLongTasks(getLongTaskSnapshot());
    return subscribeLongTasks(() => setLongTasks(getLongTaskSnapshot()));
  }, []);

  useEffect(() => {
    void fetchSnapshot();
  }, [fetchSnapshot]);

  useEffect(() => {
    if (autoRefreshSec <= 0) return;
    return subscribeUiTick(() => {
      void fetchSnapshot();
    }, autoRefreshSec);
  }, [autoRefreshSec, fetchSnapshot]);

  const handleReset = useCallback(async () => {
    try {
      await invoke('reset_perf_stats');
      resetLongTaskStats();
      await fetchSnapshot();
    } catch (err) {
      setError(String(err));
    }
  }, [fetchSnapshot]);

  const handleCopyReport = useCallback(async () => {
    if (!snapshot) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      frontend: frontendMem,
      longTasks,
      ...snapshot,
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch (err) {
      setError(`Không thể sao chép báo cáo: ${String(err)}`);
    }
  }, [frontendMem, snapshot]);

  const ramHistory = useMemo(
    () => (snapshot?.history ?? []).map((p) => p.totalRssMb ?? p.hostRssMb),
    [snapshot?.history],
  );
  const cpuHistory = useMemo(
    () => (snapshot?.history ?? []).map((p) => p.cpuPercent),
    [snapshot?.history],
  );

  return (
    <div className="perf-monitor-panel">
      <div className="perf-monitor-toolbar">
        <div className="perf-monitor-toolbar-title">
          <Activity size={18} />
          <div>
            <h3>Giám sát hiệu năng &amp; tài nguyên</h3>
            <p>
              Theo dõi chi tiết RAM, CPU, Disk I/O, cây tiến trình WebView2, điểm nóng tác vụ nền
              (P95) và Top OS Threads. Chỉ quét tiến trình con khi bạn mở tab hoặc bấm làm mới.
            </p>
          </div>
        </div>
        <div className="perf-monitor-toolbar-actions">
          <div className="perf-monitor-interval">
            <span>Tự làm mới:</span>
            <SingleSelectDropdown
              variant="compact"
              className="settings-dropdown"
              menuWidth={180}
              ariaLabel="Chu kỳ tự động làm mới"
              value={String(autoRefreshSec)}
              onChange={(val) => setAutoRefreshSec(Number(val))}
              options={[
                { value: '0', label: 'Tắt (thủ công)' },
                { value: '3', label: 'Mỗi 3 giây' },
                { value: '5', label: 'Mỗi 5 giây' },
                { value: '10', label: 'Mỗi 10 giây' },
              ]}
            />
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void fetchSnapshot()}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            Làm mới
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void handleReset()}
            disabled={loading}
            title="Đặt lại bộ đếm tác vụ và lịch sử phiên"
          >
            <RotateCcw size={14} />
            Đặt lại
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleCopyReport()}
            disabled={!snapshot}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'Đã sao chép JSON' : 'Xuất JSON'}
          </button>
        </div>
      </div>

      {error && <div className="perf-monitor-error">{error}</div>}

      {snapshot && (
        <>
          <div className="perf-kpi-grid">
            <div className="perf-kpi-card">
              <div className="perf-kpi-head">
                <MemoryStick size={15} />
                <span>Tổng RAM toàn app</span>
              </div>
              <div className="perf-kpi-value">{formatMb(snapshot.processTree.totalRssBytes)}</div>
              <div className="perf-kpi-sub">
                Host: {formatMb(snapshot.host.rssBytes)} (Đỉnh {formatMb(snapshot.host.peakRssBytes)})
              </div>
              <div className="perf-kpi-sub">
                WebView2 ({snapshot.processTree.webviewProcesses}): {formatMb(snapshot.processTree.webviewRssBytes)}
                {snapshot.processTree.sidecarProcesses > 0
                  ? ` · Sidecar (${snapshot.processTree.sidecarProcesses}): ${formatMb(snapshot.processTree.sidecarRssBytes)}`
                  : ''}
              </div>
            </div>

            <div className="perf-kpi-card">
              <div className="perf-kpi-head">
                <Cpu size={15} />
                <span>CPU sử dụng ({snapshot.host.cpuCores} luồng)</span>
              </div>
              <div className="perf-kpi-value">
                {snapshot.processTree.totalCpuPercent.toFixed(1)}%
              </div>
              <div className="perf-kpi-sub">
                Host AMD+: {snapshot.host.cpuPercent.toFixed(1)}% (User {(snapshot.host.cpuUserMs / 1000).toFixed(1)}s · Kernel {(snapshot.host.cpuKernelMs / 1000).toFixed(1)}s)
              </div>
              <div className="perf-kpi-sub">
                Private Commit: {formatMb(snapshot.host.privateBytes)} · Uptime: {formatDuration(snapshot.host.uptimeSecs)}
              </div>
            </div>

            <div className="perf-kpi-card">
              <div className="perf-kpi-head">
                <HardDrive size={15} />
                <span>Đọc / Ghi đĩa (Host)</span>
              </div>
              <div className="perf-kpi-value">
                {formatMb(snapshot.host.diskWriteBytes)} ghi
              </div>
              <div className="perf-kpi-sub">
                Đọc: {formatMb(snapshot.host.diskReadBytes)} ({snapshot.host.diskReadOps.toLocaleString()} lượt)
              </div>
              <div className="perf-kpi-sub">
                Ghi: {snapshot.host.diskWriteOps.toLocaleString()} lượt · Tốc độ: {snapshot.host.diskWriteKbps.toFixed(1)} KB/s
              </div>
            </div>

            <div className="perf-kpi-card">
              <div className="perf-kpi-head">
                <Server size={15} />
                <span>Sức khỏe Runtime &amp; UI</span>
              </div>
              <div className="perf-kpi-value">
                {snapshot.host.threadCount} threads · {snapshot.host.handleCount} handles
              </div>
              <div className="perf-kpi-sub">
                {snapshot.tokioRuntime
                  ? `Tokio: ${snapshot.tokioRuntime.numWorkers} workers · ${snapshot.tokioRuntime.numAliveTasks} tasks · queue ${snapshot.tokioRuntime.globalQueueDepth}`
                  : 'Tokio runtime: —'}
              </div>
              <div className="perf-kpi-sub">
                JS Heap: {frontendMem.jsHeapUsedMb !== null ? `${frontendMem.jsHeapUsedMb} / ${frontendMem.jsHeapTotalMb ?? '?'} MB` : 'N/A'} · DOM: {frontendMem.domNodes.toLocaleString()} nodes
              </div>
              <div className="perf-kpi-sub">
                Long Task (&gt;50ms): {longTasks.totalCount} lượt{longTasks.maxDurationMs > 0 ? ` · Đỉnh ${longTasks.maxDurationMs.toFixed(1)} ms` : ''}
              </div>
            </div>
          </div>

          <div className="perf-sparkline-grid">
            <TrendSparkline
              label="Xu hướng RAM phiên hiện tại (mỗi 60s)"
              values={ramHistory}
              unit="MB"
              color="var(--accent, #3b82f6)"
            />
            <TrendSparkline
              label="Xu hướng CPU Host phiên hiện tại"
              values={cpuHistory}
              unit="%"
              color="#10b981"
            />
          </div>

          <div className="group-title">
            Cây tiến trình AMD+ ({snapshot.processTree.totalProcesses} tiến trình · PID gốc {snapshot.host.pid})
          </div>
          <div className="settings-group perf-table-wrap">
            <table className="perf-table">
              <thead>
                <tr>
                  <th>Tiến trình</th>
                  <th>Nhóm</th>
                  <th>PID</th>
                  <th className="num">RAM (RSS)</th>
                  <th className="num">CPU (%)</th>
                  <th className="num">Đọc đĩa</th>
                  <th className="num">Ghi đĩa</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.processTree.processes.map((proc) => (
                  <tr key={proc.pid}>
                    <td className="mono">{proc.name}</td>
                    <td>
                      <span className={`perf-badge perf-badge--${proc.group}`}>
                        {groupBadgeLabel(proc.group)}
                      </span>
                    </td>
                    <td className="mono">{proc.pid}</td>
                    <td className="num mono">{formatMb(proc.rssBytes)}</td>
                    <td className="num mono">{proc.cpuPercent.toFixed(1)}%</td>
                    <td className="num mono">{formatMb(proc.diskReadBytes)}</td>
                    <td className="num mono">{formatMb(proc.diskWriteBytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="group-title">
            Điểm nóng tác vụ nền (P50 / P95 — phong cách hotpath)
          </div>
          <div className="settings-group perf-table-wrap">
            <table className="perf-table">
              <thead>
                <tr>
                  <th>Tác vụ</th>
                  <th className="num">Số lần</th>
                  <th className="num">Bỏ qua</th>
                  <th className="num">Gần nhất</th>
                  <th className="num">TB</th>
                  <th className="num">P95</th>
                  <th className="num">Lớn nhất</th>
                  <th className="num">Tổng</th>
                  <th className="num">% Tổng</th>
                  <th className="num">Lần cuối</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.tasks.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="perf-empty">
                      Chưa có tác vụ nền nào được ghi nhận kể từ khi khởi động/đặt lại.
                    </td>
                  </tr>
                ) : (
                  snapshot.tasks.map((task) => (
                    <tr key={task.name}>
                      <td className="mono">{task.name}</td>
                      <td className="num mono">{task.runs.toLocaleString()}</td>
                      <td className="num mono">{task.skipped.toLocaleString()}</td>
                      <td className="num mono">{task.lastMs} ms</td>
                      <td className="num mono">{task.avgMs.toFixed(1)} ms</td>
                      <td className="num mono">{task.p95Ms.toFixed(1)} ms</td>
                      <td className="num mono">{task.maxMs} ms</td>
                      <td className="num mono">{task.totalMs.toLocaleString()} ms</td>
                      <td className="num mono">{task.pctTotal.toFixed(1)}%</td>
                      <td className="num mono">{formatTime(task.lastAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="group-title">
            Cảnh báo Long Task UI (&gt; 50 ms) — {longTasks.totalCount} lượt (đỉnh {longTasks.maxDurationMs.toFixed(1)} ms)
          </div>
          <div className="settings-group perf-table-wrap">
            <table className="perf-table">
              <thead>
                <tr>
                  <th>Thời điểm</th>
                  <th>Trang</th>
                  <th>Nguồn</th>
                  <th className="num">Thời lượng</th>
                </tr>
              </thead>
              <tbody>
                {longTasks.recent.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="perf-empty">
                      {longTasks.supported
                        ? 'Chưa ghi nhận tác vụ giao diện nào vượt ngưỡng 50 ms.'
                        : 'Trình duyệt/WebView hiện tại không hỗ trợ PerformanceObserver(longtask).'}
                    </td>
                  </tr>
                ) : (
                  longTasks.recent.slice(0, 20).map((lt) => (
                    <tr key={lt.id}>
                      <td className="mono">{formatTime(lt.atMs)}</td>
                      <td className="mono">{lt.page}</td>
                      <td className="mono">{lt.name}</td>
                      <td className="num mono">{lt.durationMs.toFixed(1)} ms</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="perf-collapsible-header">
            <button
              type="button"
              className="perf-collapsible-btn"
              onClick={() => setShowThreads((prev) => !prev)}
            >
              {showThreads ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              <span>
                Chi tiết Top OS Threads ({snapshot.topThreads.length}) &amp; Tokio Workers (
                {snapshot.tokioRuntime?.numWorkers ?? 0})
              </span>
            </button>
            <span className="perf-captured-at">
              Cập nhật lúc {formatTime(snapshot.capturedAtMs)}
            </span>
          </div>

          {showThreads && (
            <div className="settings-group perf-table-wrap">
              <table className="perf-table">
                <thead>
                  <tr>
                    <th>Tên luồng</th>
                    <th>TID</th>
                    <th className="num">CPU (%)</th>
                    <th className="num">User</th>
                    <th className="num">Kernel</th>
                    <th className="num">Tổng CPU</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.topThreads.map((th) => (
                    <tr key={th.tid}>
                      <td className="mono">{th.name}</td>
                      <td className="mono">{th.tid}</td>
                      <td className="num mono">{th.cpuPercent.toFixed(2)}%</td>
                      <td className="num mono">{th.cpuUserMs.toLocaleString()} ms</td>
                      <td className="num mono">{th.cpuKernelMs.toLocaleString()} ms</td>
                      <td className="num mono">{th.cpuTotalMs.toLocaleString()} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {snapshot.tokioRuntime && snapshot.tokioRuntime.workers.length > 0 && (
                <div className="perf-tokio-workers">
                  {snapshot.tokioRuntime.workers.map((w) => (
                    <div key={w.index} className="perf-tokio-chip">
                      <span>Worker #{w.index}</span>
                      <span className="mono">
                        busy {w.busyDurationMs.toLocaleString()} ms · park{' '}
                        {w.parkCount.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
