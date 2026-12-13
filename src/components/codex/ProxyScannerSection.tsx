import { useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { open as openFileDialog, save as saveFileDialog } from '@tauri-apps/plugin-dialog';
import { readTextFile } from '@tauri-apps/plugin-fs';
import {
  Activity,
  CheckCircle2,
  ClipboardCopy,
  Code2,
  Download,
  FileUp,
  Globe2,
  Info,
  Play,
  PlusCircle,
  Radar,
  RefreshCw,
  Search,
  ShieldCheck,
  Sliders,
  Square,
  UploadCloud,
  X,
  Zap,
} from 'lucide-react';
import { useCodexProxyWorkspace } from './CodexProxyWorkspaceContext';
import { SingleSelectDropdown } from '../SingleSelectDropdown';
import { useToastState } from '../../hooks/useToastState';
import './ProxyScannerSection.css';

interface ScannedProxyResult {
  id: string;
  ip: string;
  port: number;
  protocol: string;
  proxyUrl: string;
  exitIp: string;
  ipv4: string | null;
  ipv6: string | null;
  hasDualStack: boolean;
  country: string;
  countryName: string;
  city: string;
  region: string;
  timezone: string;
  continent: string;
  latitude: string | null;
  longitude: string | null;
  asn: string | null;
  org: string;
  colo: string;
  httpProtocol: string;
  tlsVersion: string;
  tlsCipher: string;
  tcpMs: number;
  tlsMs: number;
  latencyMs: number;
  anonymity: string;
  realIpLeaked: boolean;
  source: string;
  alive: boolean;
  checkedAtMs: number;
}

interface ProxyScanProgressPayload {
  scanId: string;
  total: number;
  checked: number;
  live: number;
  dead: number;
  speedPerSec: number;
  etaSec: number;
  realIp: string;
}

interface ProxyScanBatchPayload {
  scanId: string;
  items: ScannedProxyResult[];
}

interface ProxyScanDonePayload {
  scanId: string;
  total: number;
  checked: number;
  live: number;
  cancelled: boolean;
  elapsedMs: number;
  realIp: string;
}

const EMILIA_WORKER_TEMPLATE = `export default {
  async fetch(request) {
    const cf = request.cf ?? {};
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    return new Response(JSON.stringify({
      ip,
      ipv4: ip.includes(".") ? ip : null,
      ipv6: ip.includes(":") ? ip : null,
      country: cf.country ?? null,
      city: cf.city ?? null,
      region: cf.region ?? null,
      timezone: cf.timezone ?? null,
      continent: cf.continent ?? null,
      latitude: cf.latitude ?? null,
      longitude: cf.longitude ?? null,
      asn: cf.asn ?? null,
      as_organization: cf.asOrganization ?? null,
      colo: cf.colo ?? null,
      http_protocol: cf.httpProtocol ?? null,
      tls_version: cf.tlsVersion ?? null,
      tls_cipher: cf.tlsCipher ?? null
    }, null, 2), { headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } });
  }
};`;

const PRIORITY_PRESETS: Record<string, string[]> = {
  asia: ['VN', 'SG', 'HK', 'JP', 'KR', 'ID', 'MY', 'TW'],
  sea: ['SG', 'VN', 'ID', 'MY', 'TH', 'HK'],
  global: ['US', 'GB', 'DE', 'SG', 'JP', 'NL', 'FR'],
};

function flagEmoji(code: string): string {
  const c = code.trim().toUpperCase();
  if (c.length !== 2) return '🌐';
  const a = c.charCodeAt(0);
  const b = c.charCodeAt(1);
  if (a < 65 || a > 90 || b < 65 || b > 90) return '🌐';
  return String.fromCodePoint(0x1f1e6 + (a - 65), 0x1f1e6 + (b - 65));
}

function latencyTier(ms: number): 'fast' | 'mid' | 'slow' {
  if (ms <= 90) return 'fast';
  if (ms <= 240) return 'mid';
  return 'slow';
}

export function ProxyScannerSection() {
  const { reloadCatalog, goSection } = useCodexProxyWorkspace();

  const [rawInput, setRawInput] = useState('');
  const [remoteUrl, setRemoteUrl] = useState('');
  const [mode, setMode] = useState<'emilia_cf' | 'http' | 'socks5' | 'auto'>('auto');
  const [freePoolSize, setFreePoolSize] = useState<number>(300);
  const [concurrency, setConcurrency] = useState(200);
  const [timeoutMs, setTimeoutMs] = useState(4500);
  const [workerUrlsText, setWorkerUrlsText] = useState('');
  const [excludeRules, setExcludeRules] = useState('');
  const [priorityPreset, setPriorityPreset] = useState<'asia' | 'sea' | 'global'>('asia');
  const [showCustomInput, setShowCustomInput] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showWorkerTemplate, setShowWorkerTemplate] = useState(false);

  // Live scan state
  const [scanning, setScanning] = useState(false);
  const activeScanIdRef = useRef<string | null>(null);
  const [progress, setProgress] = useState<ProxyScanProgressPayload>({
    scanId: '',
    total: 0,
    checked: 0,
    live: 0,
    dead: 0,
    speedPerSec: 0,
    etaSec: 0,
    realIp: '',
  });
  const [results, setResults] = useState<ScannedProxyResult[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [inspectItem, setInspectItem] = useState<ScannedProxyResult | null>(null);
  const [inspectBusy, setInspectBusy] = useState(false);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [notice, setNotice] = useToastState<{ text: string; tone: 'info' | 'error' } | null>(null, 'info');

  // Filters & sorting
  const [search, setSearch] = useState('');
  const [countryFilter, setCountryFilter] = useState('ALL');
  const [maxLatencyFilter, setMaxLatencyFilter] = useState<number>(0);
  const [sortBy, setSortBy] = useState<'latency' | 'priority' | 'country'>('priority');

  useEffect(() => {
    let unProgress: (() => void) | undefined;
    let unBatch: (() => void) | undefined;
    let unDone: (() => void) | undefined;

    void listen<ProxyScanProgressPayload>('proxy-scanner:progress', (evt) => {
      if (evt.payload.scanId !== activeScanIdRef.current) return;
      setProgress(evt.payload);
    }).then((fn) => {
      unProgress = fn;
    });

    void listen<ProxyScanBatchPayload>('proxy-scanner:batch', (evt) => {
      if (evt.payload.scanId !== activeScanIdRef.current) return;
      setResults((prev) => [...prev, ...evt.payload.items]);
    }).then((fn) => {
      unBatch = fn;
    });

    void listen<ProxyScanDonePayload>('proxy-scanner:done', (evt) => {
      if (evt.payload.scanId !== activeScanIdRef.current) return;
      setScanning(false);
      setProgress((prev) => ({
        ...prev,
        total: evt.payload.total,
        checked: evt.payload.checked,
        live: evt.payload.live,
        dead: evt.payload.checked - evt.payload.live,
        etaSec: 0,
        realIp: evt.payload.realIp || prev.realIp,
      }));
      const sec = (evt.payload.elapsedMs / 1000).toFixed(1);
      setNotice({
        text: evt.payload.cancelled
          ? `Đã dừng quét sau ${sec}s · Đã kiểm tra ${evt.payload.checked}/${evt.payload.total} · Tìm thấy ${evt.payload.live} proxy sống.`
          : `Hoàn tất quét ${evt.payload.total} proxy trong ${sec}s · Tìm thấy ${evt.payload.live} proxy sống!`,
        tone: 'info',
      });
    }).then((fn) => {
      unDone = fn;
    });

    return () => {
      unProgress?.();
      unBatch?.();
      unDone?.();
    };
  }, []);

  const countryStats = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of results) {
      const cc = r.country || '??';
      counts.set(cc, (counts.get(cc) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [results]);

  const latencySummary = useMemo(() => {
    if (results.length === 0) return { min: 0, avg: 0 };
    let min = Number.MAX_SAFE_INTEGER;
    let sum = 0;
    for (const r of results) {
      if (r.latencyMs < min) min = r.latencyMs;
      sum += r.latencyMs;
    }
    return { min, avg: Math.round(sum / results.length) };
  }, [results]);

  const filteredResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    const prio = PRIORITY_PRESETS[priorityPreset] ?? PRIORITY_PRESETS.asia;
    const prioRank = new Map<string, number>(prio.map((c, idx) => [c, idx]));

    const list = results.filter((r) => {
      if (countryFilter !== 'ALL' && (r.country || '??') !== countryFilter) return false;
      if (maxLatencyFilter > 0 && r.latencyMs > maxLatencyFilter) return false;
      if (!q) return true;
      return (
        r.ip.toLowerCase().includes(q) ||
        String(r.port).includes(q) ||
        r.country.toLowerCase().includes(q) ||
        r.countryName.toLowerCase().includes(q) ||
        r.city.toLowerCase().includes(q) ||
        r.org.toLowerCase().includes(q) ||
        r.colo.toLowerCase().includes(q) ||
        (r.asn ?? '').includes(q)
      );
    });

    list.sort((a, b) => {
      if (sortBy === 'latency') {
        return a.latencyMs - b.latencyMs;
      }
      if (sortBy === 'country') {
        return a.country.localeCompare(b.country) || a.latencyMs - b.latencyMs;
      }
      const ra = prioRank.get(a.country) ?? 999;
      const rb = prioRank.get(b.country) ?? 999;
      if (ra !== rb) return ra - rb;
      return a.latencyMs - b.latencyMs;
    });

    return list;
  }, [results, search, countryFilter, maxLatencyFilter, sortBy, priorityPreset]);

  const parsedWorkerUrls = useMemo(
    () =>
      workerUrlsText
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter((s) => s.startsWith('http://') || s.startsWith('https://')),
    [workerUrlsText],
  );

  const launchScanWithInput = async (inputPayload: string, bannerPrefix?: string) => {
    const scanId = `scan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    activeScanIdRef.current = scanId;
    setResults([]);
    setSelectedIds(new Set());
    setInspectItem(null);
    setCountryFilter('ALL');
    setNotice(null);
    setScanning(true);

    try {
      const started = await invoke<{ scanId: string; totalQueued: number; realIp: string }>(
        'proxy_scanner_start',
        {
          request: {
            scanId,
            rawInput: inputPayload,
            mode,
            concurrency,
            timeoutMs,
            workerUrls: parsedWorkerUrls,
            excludeRules,
            priorityCountries: PRIORITY_PRESETS[priorityPreset],
          },
        },
      );
      setProgress({
        scanId: started.scanId,
        total: started.totalQueued,
        checked: 0,
        live: 0,
        dead: 0,
        speedPerSec: 0,
        etaSec: 0,
        realIp: started.realIp,
      });
      if (bannerPrefix) {
        setNotice({
          text: `${bannerPrefix} — đang quét ${started.totalQueued} proxy với ${concurrency} luồng đồng thời...`,
          tone: 'info',
        });
      }
    } catch (err) {
      setScanning(false);
      activeScanIdRef.current = null;
      setNotice({ text: String(err), tone: 'error' });
    }
  };

  const handleAutoScanFreeProxies = async () => {
    if (scanning || busyMsg) return;
    setBusyMsg(`Đang thu thập ${freePoolSize}+ proxy miễn phí...`);
    setNotice(null);
    try {
      const harvested = await invoke<{
        rawList: string;
        totalFetched: number;
        sourcesSucceeded: number;
      }>('proxy_scanner_harvest_free', {
        mode: mode === 'emilia_cf' ? 'auto' : mode,
        maxCount: freePoolSize,
      });
      setRawInput(harvested.rawList);
      setBusyMsg('');
      await launchScanWithInput(
        harvested.rawList,
        `Đã thu thập tự động ${harvested.totalFetched} proxy miễn phí từ ${harvested.sourcesSucceeded} nguồn`,
      );
    } catch (err) {
      setBusyMsg('');
      setNotice({ text: String(err), tone: 'error' });
    }
  };

  const handleStartScan = async () => {
    if (!rawInput.trim()) {
      await handleAutoScanFreeProxies();
      return;
    }
    await launchScanWithInput(rawInput);
  };

  const handleStopScan = async () => {
    if (!activeScanIdRef.current) return;
    await invoke('proxy_scanner_stop', { scanId: activeScanIdRef.current });
  };

  const handleImportFile = async () => {
    try {
      const selected = await openFileDialog({
        multiple: false,
        filters: [{ name: 'Proxy List', extensions: ['txt', 'csv', 'list'] }],
      });
      if (typeof selected === 'string') {
        const text = await readTextFile(selected);
        setRawInput(text);
        const lineCount = text.split('\n').filter((l) => l.trim() && !l.trim().startsWith('#')).length;
        setNotice({ text: `Đã nạp ${lineCount} dòng từ tệp.`, tone: 'info' });
      }
    } catch (err) {
      setNotice({ text: String(err), tone: 'error' });
    }
  };

  const handleFetchUrl = async () => {
    if (!remoteUrl.trim()) return;
    setBusyMsg('Đang tải danh sách từ URL...');
    setNotice(null);
    try {
      const text = await invoke<string>('proxy_scanner_fetch_url', { url: remoteUrl.trim() });
      setRawInput(text);
      const lineCount = text.split('\n').filter((l) => l.trim() && !l.trim().startsWith('#')).length;
      setNotice({ text: `Đã tải thành công ${lineCount} dòng từ URL.`, tone: 'info' });
    } catch (err) {
      setNotice({ text: String(err), tone: 'error' });
    } finally {
      setBusyMsg(null);
    }
  };

  const handleDeepInspect = async (item: ScannedProxyResult) => {
    setInspectItem(item);
    setInspectBusy(true);
    try {
      const raw =
        item.protocol === 'CF-TLS'
          ? `${item.ip},${item.port},${item.country},${item.org}`
          : item.proxyUrl;
      const deep = await invoke<ScannedProxyResult>('proxy_scanner_check_single', {
        rawProxy: raw,
        mode: item.protocol === 'CF-TLS' ? 'emilia_cf' : item.protocol.toLowerCase(),
        workerUrls: parsedWorkerUrls,
        timeoutMs,
      });
      setInspectItem(deep);
      setResults((prev) => prev.map((r) => (r.id === item.id ? deep : r)));
    } catch (err) {
      setNotice({ text: `Kiểm tra lại thất bại: ${String(err)}`, tone: 'error' });
    } finally {
      setInspectBusy(false);
    }
  };

  const targetExportList = useMemo(() => {
    if (selectedIds.size > 0) {
      return filteredResults.filter((r) => selectedIds.has(r.id));
    }
    return filteredResults;
  }, [filteredResults, selectedIds]);

  const handleExport = async (format: 'emilia_csv' | 'ip_port' | 'json') => {
    if (targetExportList.length === 0) return;
    const content =
      format === 'json'
        ? JSON.stringify(targetExportList, null, 2)
        : format === 'ip_port'
          ? targetExportList.map((r) => `${r.ip}:${r.port}`).join('\n')
          : targetExportList
              .map((r) => `${r.ip},${r.port},${r.country || 'XX'},${r.org || 'Unknown'}`)
              .join('\n');

    try {
      const defaultName =
        format === 'json'
          ? 'scanned-proxies.json'
          : format === 'emilia_csv'
            ? 'Country-ALIVE.txt'
            : 'alive-ip-port.txt';
      const path = await saveFileDialog({ defaultPath: defaultName });
      if (path) {
        await invoke('save_text_file', { path, content });
        setNotice({
          text: `Đã xuất ${targetExportList.length} proxy ra ${path}.`,
          tone: 'info',
        });
      }
    } catch (err) {
      setNotice({ text: String(err), tone: 'error' });
    }
  };

  const handleImportToCatalog = async (items: ScannedProxyResult[]) => {
    if (items.length === 0) return;
    setBusyMsg('Đang nhập vào Kho Proxy AMD+...');
    setNotice(null);
    try {
      const lines = items
        .map((r) => {
          if (r.proxyUrl.includes('://')) return r.proxyUrl;
          const scheme = mode === 'socks5' ? 'socks5' : 'http';
          return `${scheme}://${r.ip}:${r.port}`;
        })
        .join('\n');
      const requestId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
              const rand = (Math.random() * 16) | 0;
              return (c === 'x' ? rand : (rand & 0x3) | 0x8).toString(16);
            });
      await invoke('codex_proxy_catalog_import', {
        requestId,
        name: `Quét Proxy (${items.length} sống · ${new Date().toLocaleTimeString()})`,
        input: lines,
        kind: 'manual',
        options: {
          resourceDirectory: '',
          rulesName: 'PROFILE',
          protocol: mode === 'socks5' ? 'socks5' : 'http',
          fallbackName: 'Quét Proxy',
          format: 'auto',
          skipInvalid: true,
          skipDuplicates: true,
        },
      });
      reloadCatalog();
      setNotice({
        text: `Đã thêm ${items.length} proxy sống vào Kho Proxy AMD+!`,
        tone: 'info',
      });
    } catch (err) {
      setNotice({
        text: `Không thể nhập trực tiếp vào Kho Proxy: ${String(err)}`,
        tone: 'error',
      });
    } finally {
      setBusyMsg(null);
    }
  };

  const pct =
    progress.total > 0 ? Math.min(100, Math.round((progress.checked / progress.total) * 100)) : 0;
  const liveRate =
    progress.checked > 0 ? ((progress.live / progress.checked) * 100).toFixed(1) : '0.0';

  return (
    <div className="ps-page">
      {/* Control Deck */}
      <section className="ps-card ps-deck">
        <div className="ps-deck-head">
          <div className="ps-deck-title">
            <span className={`ps-radar-orb${scanning ? ' is-scanning' : ''}`}>
              <Radar size={20} />
            </span>
            <div>
              <h2>Quét Proxy tốc độ cao</h2>
              <p>
                Tự động thu thập &amp; quét 150–1000+ proxy miễn phí cùng lúc (tới 500 luồng async
                Rust) để lọc ra proxy còn sống kèm đầy đủ GeoIP, ASN, độ trễ và kiểm tra rò rỉ IP.
              </p>
            </div>
          </div>

          <div className="ps-deck-actions">
            {scanning ? (
              <button type="button" className="btn btn-secondary" onClick={() => void handleStopScan()}>
                <Square size={14} />
                <span>Dừng quét</span>
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                disabled={Boolean(busyMsg)}
                onClick={() => void handleAutoScanFreeProxies()}
              >
                <Play size={14} />
                <span>
                  {busyMsg || `Quét ngay ${freePoolSize}+ Proxy miễn phí`}
                </span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setShowCustomInput((v) => !v)}
            >
              <FileUp size={14} />
              <span>{showCustomInput ? 'Ẩn danh sách riêng' : 'Danh sách riêng'}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setShowAdvanced((v) => !v)}
            >
              <Sliders size={14} />
              <span>{showAdvanced ? 'Ẩn nâng cao' : 'Nâng cao'}</span>
            </button>
          </div>
        </div>

        {/* Mode & Sliders */}
        <div className="ps-config-row">
          <div className="ps-mode-group" role="group" aria-label="Chế độ quét">
            {(
              [
                ['auto', 'Tự động (HTTP + SOCKS5)'],
                ['http', 'HTTP / HTTPS'],
                ['socks5', 'SOCKS5'],
                ['emilia_cf', 'CF Socket (3 tầng)'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                className={`ps-mode-btn${mode === m ? ' active' : ''}`}
                disabled={scanning}
                onClick={() => setMode(m)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="ps-slider-group">
            <label>
              <span>Số lượng miễn phí:</span>
              <SingleSelectDropdown
                variant="compact"
                className="ps-select"
                value={String(freePoolSize)}
                disabled={scanning}
                onChange={(v) => setFreePoolSize(Number(v))}
                options={[
                  { value: '150', label: '150+ proxy' },
                  { value: '300', label: '300+ proxy' },
                  { value: '500', label: '500+ proxy' },
                  { value: '1000', label: '1000+ proxy' },
                ]}
                ariaLabel="Số lượng proxy miễn phí"
              />
            </label>
            <label>
              <span>Luồng: <strong>{concurrency}</strong></span>
              <input
                type="range"
                min={10}
                max={500}
                step={10}
                value={concurrency}
                disabled={scanning}
                onChange={(e) => setConcurrency(Number(e.target.value))}
              />
            </label>
            <label>
              <span>Timeout: <strong>{(timeoutMs / 1000).toFixed(1)}s</strong></span>
              <input
                type="range"
                min={1000}
                max={15000}
                step={500}
                value={timeoutMs}
                disabled={scanning}
                onChange={(e) => setTimeoutMs(Number(e.target.value))}
              />
            </label>
            <label>
              <span>Ưu tiên quốc gia:</span>
              <SingleSelectDropdown
                variant="compact"
                className="ps-select"
                value={priorityPreset}
                onChange={(v) => setPriorityPreset(v as 'asia' | 'sea' | 'global')}
                options={[
                  { value: 'asia', label: 'Châu Á (VN→SG→HK→JP→KR)' },
                  { value: 'sea', label: 'Đông Nam Á (SG→VN→ID→MY)' },
                  { value: 'global', label: 'Quốc tế (US→GB→DE→SG→JP)' },
                ]}
                ariaLabel="Ưu tiên quốc gia"
              />
            </label>
          </div>
        </div>

        {/* Optional Custom Input Sources */}
        {showCustomInput && (
          <>
            <div className="ps-url-bar">
              <input
                type="text"
                className="ps-input"
                value={remoteUrl}
                placeholder="Dán URL danh sách proxy (.txt/.csv) tùy chọn..."
                onChange={(e) => setRemoteUrl(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={scanning || Boolean(busyMsg)}
                onClick={() => void handleFetchUrl()}
              >
                <UploadCloud size={14} />
                <span>Tải từ URL</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={scanning}
                onClick={() => void handleImportFile()}
              >
                <FileUp size={14} />
                <span>Nạp tệp .txt/.csv</span>
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={scanning || !rawInput.trim()}
                onClick={() => void handleStartScan()}
              >
                <Play size={13} />
                <span>Quét danh sách này</span>
              </button>
            </div>

            <textarea
              className="ps-textarea"
              rows={3}
              disabled={scanning}
              placeholder={`Dán danh sách proxy riêng tại đây (mỗi dòng 1 mục): IP:Port, http://ip:port, socks5://user:pass@ip:port...`}
              value={rawInput}
              onChange={(e) => setRawInput(e.target.value)}
            />
          </>
        )}

        {showAdvanced && (
          <div className="ps-advanced-grid">
            <div className="ps-adv-field">
              <div className="ps-adv-head">
                <label>Custom Cloudflare Worker URLs (Tùy chọn cho chế độ CF Socket)</label>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setShowWorkerTemplate((v) => !v)}
                >
                  <Code2 size={12} />
                  <span>{showWorkerTemplate ? 'Ẩn mã Worker' : 'Xem mẫu Worker'}</span>
                </button>
              </div>
              <textarea
                rows={2}
                className="ps-textarea"
                placeholder="https://your-worker.workers.dev (để trống sẽ dùng bộ kiểm tra mặc định)"
                value={workerUrlsText}
                onChange={(e) => setWorkerUrlsText(e.target.value)}
              />
            </div>
            <div className="ps-adv-field">
              <label>Luật loại trừ / giới hạn Quốc gia</label>
              <textarea
                rows={2}
                className="ps-textarea"
                placeholder={`CN,0   (chặn toàn bộ CN)\nUS,50  (tối đa 50 IP Mỹ)`}
                value={excludeRules}
                onChange={(e) => setExcludeRules(e.target.value)}
              />
            </div>
            {showWorkerTemplate && (
              <div className="ps-worker-code">
                <div className="ps-adv-head" style={{ marginBottom: 6 }}>
                  <strong>Mã nguồn Cloudflare Worker (deploy 1 phút để lấy đủ City/ASN/TLS Cipher)</strong>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      void writeText(EMILIA_WORKER_TEMPLATE);
                      setNotice({ text: 'Đã sao chép mã nguồn api_check_workers.js.', tone: 'info' });
                    }}
                  >
                    <ClipboardCopy size={12} />
                    <span>Copy Code</span>
                  </button>
                </div>
                <pre>{EMILIA_WORKER_TEMPLATE}</pre>
              </div>
            )}
          </div>
        )}
      </section>

      {notice && (
        <div className={`ps-banner ${notice.tone}`}>
          <span>{notice.text}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setNotice(null)}>
            <X size={13} />
          </button>
        </div>
      )}

      {/* Telemetry & Progress */}
      <section className="ps-card">
        <div className="ps-kpi-grid">
          <div className="ps-kpi">
            <span>Tiến độ quét</span>
            <strong>
              {progress.checked}/{progress.total} <small>({pct}%)</small>
            </strong>
          </div>
          <div className="ps-kpi is-live">
            <span>Proxy Sống (Live)</span>
            <strong>
              {progress.live} <small>({liveRate}%)</small>
            </strong>
          </div>
          <div className="ps-kpi">
            <span>Tốc độ quét</span>
            <strong>
              <Zap size={15} style={{ verticalAlign: 'middle', color: '#f59e0b' }} />{' '}
              {progress.speedPerSec} <small>IP/s</small>
            </strong>
          </div>
          <div className="ps-kpi">
            <span>Ping thấp nhất / TB</span>
            <strong>
              {latencySummary.min > 0 ? `${latencySummary.min}ms` : '—'}{' '}
              <small>/ {latencySummary.avg > 0 ? `${latencySummary.avg}ms` : '—'}</small>
            </strong>
          </div>
          <div className="ps-kpi">
            <span>IP Thật (Chống Leak)</span>
            <strong style={{ fontSize: 15 }}>
              <ShieldCheck size={14} style={{ verticalAlign: 'middle', color: '#38bdf8' }} />{' '}
              {progress.realIp || 'Chưa quét'}
            </strong>
          </div>
        </div>

        <div className="ps-progress-track">
          <div
            className={`ps-progress-fill${scanning ? ' is-anim' : ''}`}
            style={{ width: `${pct}%` }}
          />
        </div>

        {countryStats.length > 0 && (
          <div className="ps-country-bar">
            <button
              type="button"
              className={`ps-country-pill${countryFilter === 'ALL' ? ' active' : ''}`}
              onClick={() => setCountryFilter('ALL')}
            >
              <Globe2 size={12} />
              <span>Tất cả ({results.length})</span>
            </button>
            {countryStats.slice(0, 18).map(([cc, count]) => (
              <button
                key={cc}
                type="button"
                className={`ps-country-pill${countryFilter === cc ? ' active' : ''}`}
                onClick={() => setCountryFilter(countryFilter === cc ? 'ALL' : cc)}
              >
                <span>{flagEmoji(cc)}</span>
                <strong>{cc}</strong>
                <span>({count})</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Results Toolbar & Table */}
      <section className="ps-card">
        <div className="ps-results-toolbar">
          <div className="ps-search-box">
            <Search size={14} />
            <input
              type="text"
              placeholder="Lọc IP, tổ chức/ISP, thành phố, ASN, Colo..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="ps-toolbar-right">
            <SingleSelectDropdown
              variant="compact"
              className="ps-select"
              value={String(maxLatencyFilter)}
              onChange={(v) => setMaxLatencyFilter(Number(v))}
              options={[
                { value: '0', label: 'Mọi mức Ping' },
                { value: '100', label: 'Ping < 100ms' },
                { value: '250', label: 'Ping < 250ms' },
                { value: '500', label: 'Ping < 500ms' },
              ]}
              ariaLabel="Lọc theo mức Ping"
            />
            <SingleSelectDropdown
              variant="compact"
              className="ps-select"
              value={sortBy}
              onChange={(v) => setSortBy(v as 'latency' | 'priority' | 'country')}
              options={[
                { value: 'priority', label: 'Ưu tiên Quốc gia + Ping' },
                { value: 'latency', label: 'Ping thấp nhất' },
                { value: 'country', label: 'Quốc gia A-Z' },
              ]}
              ariaLabel="Sắp xếp kết quả"
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={targetExportList.length === 0}
              onClick={() => void handleExport('emilia_csv')}
            >
              <Download size={13} />
              <span>Xuất Country-ALIVE</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={targetExportList.length === 0}
              onClick={() => void handleExport('ip_port')}
            >
              <ClipboardCopy size={13} />
              <span>Xuất IP:Port</span>
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={targetExportList.length === 0 || Boolean(busyMsg)}
              onClick={() => void handleImportToCatalog(targetExportList)}
            >
              <PlusCircle size={13} />
              <span>
                Thêm {selectedIds.size > 0 ? selectedIds.size : targetExportList.length} vào Kho Proxy
              </span>
            </button>
          </div>
        </div>

        <div className="ps-main-split">
          <div className="ps-table-wrap">
            <table className="ps-table">
              <thead>
                <tr>
                  <th style={{ width: 32 }}>
                    <input
                      type="checkbox"
                      checked={
                        filteredResults.length > 0 &&
                        filteredResults.every((r) => selectedIds.has(r.id))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedIds(new Set(filteredResults.map((r) => r.id)));
                        } else {
                          setSelectedIds(new Set());
                        }
                      }}
                    />
                  </th>
                  <th>PROXY (IP:PORT)</th>
                  <th>QUỐC GIA / VỊ TRÍ</th>
                  <th>TỔ CHỨC / ASN</th>
                  <th>PING</th>
                  <th>TLS / COLO</th>
                  <th>ẨN DANH</th>
                  <th>NGUỒN</th>
                  <th>THAO TÁC</th>
                </tr>
              </thead>
              <tbody>
                {filteredResults.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="ps-empty-cell">
                      {scanning
                        ? 'Đang quét tốc độ cao, các proxy sống sẽ xuất hiện ngay tại đây...'
                        : 'Chưa có kết quả proxy sống. Hãy nhập danh sách hoặc bấm Tải từ URL rồi bắt đầu quét!'}
                    </td>
                  </tr>
                ) : (
                  filteredResults.slice(0, 300).map((r) => {
                    const tier = latencyTier(r.latencyMs);
                    const isSelected = selectedIds.has(r.id);
                    const isInspected = inspectItem?.id === r.id;
                    return (
                      <tr
                        key={r.id}
                        className={isInspected ? 'is-active' : undefined}
                        onClick={() => setInspectItem(r)}
                      >
                        <td onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={(e) => {
                              const next = new Set(selectedIds);
                              if (e.target.checked) next.add(r.id);
                              else next.delete(r.id);
                              setSelectedIds(next);
                            }}
                          />
                        </td>
                        <td>
                          <div className="ps-ip-cell">
                            <code>{r.ip}:{r.port}</code>
                            <span className="ps-proto-badge">{r.protocol}</span>
                          </div>
                        </td>
                        <td>
                          <span className="ps-country-cell">
                            {flagEmoji(r.country)} <strong>{r.country || '??'}</strong>
                            {r.city ? ` · ${r.city}` : r.countryName ? ` · ${r.countryName}` : ''}
                          </span>
                        </td>
                        <td className="ps-org-cell">
                          <div>{r.org || '—'}</div>
                          {r.asn && <small>AS{r.asn}</small>}
                        </td>
                        <td>
                          <span className={`ps-lat-pill ${tier}`}>{r.latencyMs}ms</span>
                        </td>
                        <td>
                          <div className="ps-tls-cell">
                            <span>{r.tlsVersion || 'TLS'}</span>
                            {r.colo && <small>{r.colo}</small>}
                          </div>
                        </td>
                        <td>
                          <span className={`ps-anon-pill ${r.realIpLeaked ? 'leak' : 'ok'}`}>
                            {r.realIpLeaked ? 'Leak IP' : r.anonymity}
                          </span>
                        </td>
                        <td>
                          <span className="ps-source-pill">{r.source}</span>
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <div className="ps-row-actions">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              title="Kiểm tra sâu & GeoIP"
                              onClick={() => void handleDeepInspect(r)}
                            >
                              <Info size={12} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              title="Copy IP:Port"
                              onClick={() => {
                                void writeText(`${r.ip}:${r.port}`);
                                setNotice({ text: `Đã sao chép ${r.ip}:${r.port}`, tone: 'info' });
                              }}
                            >
                              <ClipboardCopy size={12} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Full Proxy Information Inspector */}
          {inspectItem && (
            <aside className="ps-inspector">
              <div className="ps-inspector-head">
                <div>
                  <h3>
                    <CheckCircle2 size={15} style={{ color: '#10b981' }} />
                    <span>Chi tiết đầy đủ Proxy</span>
                  </h3>
                  <code>{inspectItem.ip}:{inspectItem.port}</code>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setInspectItem(null)}
                >
                  <X size={13} />
                </button>
              </div>

              <div className="ps-inspector-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={inspectBusy}
                  onClick={() => void handleDeepInspect(inspectItem)}
                >
                  <RefreshCw size={12} className={inspectBusy ? 'spin' : ''} />
                  <span>{inspectBusy ? 'Đang kiểm tra sâu...' : 'Quét sâu + GeoIP'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleImportToCatalog([inspectItem])}
                >
                  <PlusCircle size={12} />
                  <span>Thêm vào Kho</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    void writeText(JSON.stringify(inspectItem, null, 2));
                    setNotice({ text: 'Đã sao chép JSON chi tiết proxy.', tone: 'info' });
                  }}
                >
                  <ClipboardCopy size={12} />
                  <span>JSON</span>
                </button>
              </div>

              <div className="ps-detail-grid">
                <div className="ps-detail-row">
                  <span>Exit IP</span>
                  <strong>{inspectItem.exitIp}</strong>
                </div>
                <div className="ps-detail-row">
                  <span>Giao thức</span>
                  <strong>{inspectItem.protocol} ({inspectItem.httpProtocol || 'HTTP/1.1'})</strong>
                </div>
                <div className="ps-detail-row">
                  <span>Dual-Stack (IPv4/IPv6)</span>
                  <strong>{inspectItem.hasDualStack ? 'Có (IPv4 + IPv6)' : inspectItem.ipv4 ? 'IPv4' : 'IPv6'}</strong>
                </div>
                <div className="ps-detail-row">
                  <span>Quốc gia</span>
                  <strong>
                    {flagEmoji(inspectItem.country)} {inspectItem.countryName || inspectItem.country || '—'}
                  </strong>
                </div>
                <div className="ps-detail-row">
                  <span>Thành phố / Vùng</span>
                  <strong>
                    {[inspectItem.city, inspectItem.region].filter(Boolean).join(', ') || 'Bấm Quét sâu + GeoIP'}
                  </strong>
                </div>
                <div className="ps-detail-row">
                  <span>Múi giờ / Châu lục</span>
                  <strong>{[inspectItem.timezone, inspectItem.continent].filter(Boolean).join(' · ') || '—'}</strong>
                </div>
                <div className="ps-detail-row">
                  <span>Tọa độ</span>
                  <strong>
                    {inspectItem.latitude && inspectItem.longitude
                      ? `${inspectItem.latitude}, ${inspectItem.longitude}`
                      : '—'}
                  </strong>
                </div>
                <div className="ps-detail-row">
                  <span>ASN / Tổ chức (ISP)</span>
                  <strong>
                    {inspectItem.asn ? `AS${inspectItem.asn} · ` : ''}
                    {inspectItem.org || '—'}
                  </strong>
                </div>
                <div className="ps-detail-row">
                  <span>Cloudflare Colo</span>
                  <strong>{inspectItem.colo || '—'}</strong>
                </div>
                <div className="ps-detail-row">
                  <span>TLS / Cipher</span>
                  <strong>{[inspectItem.tlsVersion, inspectItem.tlsCipher].filter(Boolean).join(' · ') || '—'}</strong>
                </div>
                <div className="ps-detail-row">
                  <span>Độ trễ (TCP / TLS / Tổng)</span>
                  <strong>
                    <Activity size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                    {inspectItem.tcpMs}ms / {inspectItem.tlsMs}ms / {inspectItem.latencyMs}ms
                  </strong>
                </div>
                <div className="ps-detail-row">
                  <span>Ẩn danh &amp; Rò rỉ Real IP</span>
                  <strong style={{ color: inspectItem.realIpLeaked ? '#ef4444' : '#10b981' }}>
                    {inspectItem.realIpLeaked ? 'Cảnh báo: Trùng Real IP' : `${inspectItem.anonymity} · An toàn`}
                  </strong>
                </div>
                <div className="ps-detail-row">
                  <span>Nguồn xác thực</span>
                  <strong>{inspectItem.source}</strong>
                </div>
              </div>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ width: '100%', marginTop: 6 }}
                onClick={() => goSection('resources')}
              >
                Mở Kho Proxy đã lưu →
              </button>
            </aside>
          )}
        </div>
      </section>
    </div>
  );
}
