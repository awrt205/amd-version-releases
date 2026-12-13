import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Layers,
  RefreshCw,
  ShieldCheck,
  Download,
  Sparkles,
  Trash2,
  Wrench,
  Zap,
} from 'lucide-react';
import { handoffMeshService } from '../../services/handoffMeshService';
import { appConfirm } from '../../utils/appDialog';
import {
  useContextEngineStore,
} from '../../stores/useContextEngineStore';
import { UsageSuperBarChart, type SuperBarSeries } from '../usage/UsageSuperBarChart';
import { ByokApiUsageCard } from '../usage/ByokApiUsageCard';
import { useToastState } from '../../hooks/useToastState';
import './ContextEngineV2Panel.css';

interface Props {
  /** Mã ứng dụng AI để chỉ hiển thị đúng AI đó (VD: 'antigravity', 'codex', 'claude', 'cursor', 'gemini', 'github-copilot', 'windsurf', 'kiro'). */
  appId?: string;
  /** Tên hiển thị thân thiện của AI hiện tại. */
  appLabel?: string;
  /** Khóa nền tảng dùng để đọc lịch sử Chi tiết gọi & Prompt Cache (`get_call_details`). */
  callDetailsPlatform?: string;
  workspacePath?: string;
  isActive?: boolean;
}

function formatCompactTokens(value: number): string {
  const n = Math.max(0, Math.round(value));
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}`;
  return isoDate;
}

function formatTimeStamp(tsSec: number): string {
  if (!tsSec) return '—';
  return new Date(tsSec * 1000).toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  });
}

const CATEGORY_LABELS: Record<string, string> = {
  cmd_compress: 'Nén log lệnh',
  data_compress: 'Nén dữ liệu/log',
  index: 'Chỉ mục FTS5',
  ctx_index: 'Chỉ mục FTS5',
  ctx_search: 'Truy vấn FTS5',
  ctx_sandbox_run: 'Nén Log/Lệnh',
  sandbox: 'Nén Log/Lệnh',
  web_fetch: 'Nén Trang Web',
  dup_read_blocked: 'Chặn đọc lặp',
  blackhole_guard: 'Chặn tệp rác/lock',
  large_read_guard: 'Chặn đọc nguyên tệp >46KB',
  multimodal_guard: 'Bảo vệ KV-cache ảnh >150K',
  post_compact: 'Khôi phục /compact',
  compaction: 'Chốt điểm /compact',
  fact_saved: 'Ghi nhớ nhánh',
  edit: 'Chỉnh sửa tệp',
  cmd: 'Thực thi lệnh',
  tool: 'Gọi công cụ',
  toolerr: 'Lỗi công cụ',
};

const LIVE_REFRESH_INTERVAL_MS = 12_000;

export function ContextEngineV2Panel({
  appId = 'antigravity',
  appLabel = 'Antigravity',
  callDetailsPlatform,
  workspacePath,
  isActive = true,
}: Props) {
  const storeKey = appId.trim().toLowerCase() || 'antigravity';
  const entry = useContextEngineStore((s) => s.entries[storeKey]);
  const refreshStore = useContextEngineStore((s) => s.refresh);

  const report = entry?.report ?? null;
  const callDetails = entry?.callDetails ?? null;
  const agUsage = entry?.agUsage ?? null;
  const loading = entry?.refreshing ?? false;
  const error = entry?.error ?? null;
  const lastUpdatedAt = entry?.lastUpdatedAt ?? 0;

  const [savingsChartMode, setSavingsChartMode] = useState<'combined' | 'fts5'>('combined');
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [notice, setNotice] = useToastState<string | null>(null, 'success');

  const resolvedCallPlatform = callDetailsPlatform || storeKey;
  const [pluginBusy, setPluginBusy] = useState(false);
  const [pluginError, setPluginError] = useToastState<string | null>(null, 'error');

  const loadData = useCallback(
    async (cleanAgyCache = false, force = false) => {
      await refreshStore({
        appId: storeKey,
        callDetailsPlatform: resolvedCallPlatform,
        workspacePath,
        cleanAgyCache,
        force,
      });
      if (cleanAgyCache) {
        setNotice(
          `Đã quét chẩn đoán D1–D8, làm mới thống kê và dọn cache schema MCP cũ cho ${appLabel}.`,
        );
      }
    },
    [refreshStore, storeKey, resolvedCallPlatform, workspacePath, appLabel],
  );

  const handleInstallPlugin = async () => {
    setPluginBusy(true);
    setPluginError(null);
    try {
      const dir = await handoffMeshService.installContextPluginV2();
      setNotice(`Đã cài plugin AMD+ Context & Mesh V2 vào ${dir}. Khởi động lại Antigravity để áp dụng.`);
      await loadData(false, true);
    } catch (cause) {
      setPluginError(String(cause));
    } finally {
      setPluginBusy(false);
    }
  };

  const handleUninstallPlugin = async () => {
    const confirmed = await appConfirm(
      'Plugin AMD+ Context & Mesh V2 sẽ bị gỡ khỏi Antigravity (~/.gemini/config/plugins/amd-plus) và không tự cài lại cho đến khi bạn bấm "Cài plugin".\nKhởi động lại Antigravity sau khi gỡ để áp dụng.',
      { title: 'Gỡ cài đặt plugin Context V2', kind: 'danger', okLabel: 'Gỡ cài đặt' },
    );
    if (!confirmed) return;
    setPluginBusy(true);
    setPluginError(null);
    try {
      const existed = await handoffMeshService.uninstallContextPluginV2();
      setNotice(existed ? 'Đã gỡ plugin AMD+ Context & Mesh V2 khỏi Antigravity.' : 'Plugin Context V2 chưa được cài; đã tắt tự cài lại ngầm.');
      await loadData(false, true);
    } catch (cause) {
      setPluginError(String(cause));
    } finally {
      setPluginBusy(false);
    }
  };

  // Tải tức thì từ store (nếu đã prefetch) + cập nhật nền chỉ khi panel đang hiển thị
  useEffect(() => {
    if (!isActive) return;
    void loadData(false, false);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadData(false, true);
      }
    }, LIVE_REFRESH_INTERVAL_MS);
    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void loadData(false, true);
      }
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [loadData, isActive]);

  const stats = report?.analytics?.stats;
  const dailySeries = report?.analytics?.dailySeries ?? [];
  const recentEvents = report?.analytics?.recentEvents ?? [];
  const scopedApps = report?.schemaDiet ?? [];
  const primaryApp = scopedApps[0] ?? null;

  // Tổng hợp dữ liệu Prompt Cache thực tế từ Chi tiết gọi + lịch sử 30 ngày của đúng AI này
  const cacheSummary = useMemo(() => {
    const totals = callDetails?.totals;
    const steps = callDetails?.steps ?? [];
    const agExact = agUsage?.summary?.kpi?.exact;
    const totalCacheRead =
      agExact && (agExact.cacheReadTokens ?? 0) > (totals?.totalCache ?? 0)
        ? (agExact.cacheReadTokens ?? 0)
        : (totals?.totalCache ?? 0);
    const totalInput =
      agExact && (agExact.inputTokens ?? 0) > 0
        ? (agExact.inputTokens ?? 0)
        : (totals?.totalInput ?? 0);
    const totalContext =
      agExact && (agExact.cacheReadTokens ?? 0) + (agExact.inputTokens ?? 0) > (totals?.totalContext ?? 0)
        ? (agExact.cacheReadTokens ?? 0) + (agExact.inputTokens ?? 0)
        : (totals?.totalContext ?? totalCacheRead + totalInput);
    const uncachedInput = totalInput;
    const cacheHitRate =
      totalContext > 0
        ? (totalCacheRead / totalContext) * 100
        : totals && Number.isFinite(totals.cacheHitRate)
          ? totals.cacheHitRate
          : 0;
    // `steps` từ call_details xếp mới nhất trước -> đảo ngược 20 bước gần nhất theo đúng trục thời gian
    const recentSteps = steps.slice(0, 20).reverse();
    return {
      totalSteps: agUsage?.summary?.kpi?.totalTurns ?? callDetails?.totalSteps ?? steps.length,
      totalCacheRead,
      totalInput,
      totalContext,
      uncachedInput,
      cacheHitRate,
      cacheSavingsUsd: agUsage?.summary?.kpi?.cacheSavingsUsd ?? 0,
      costUsd: totals?.costUsd ?? 0,
      recentSteps,
    };
  }, [callDetails, agUsage]);

  // Biểu đồ 1: Hiệu quả Giảm Token & Nén Ngữ Cảnh (14 ngày) — 100% dữ liệu thật
  const savingsChartData = useMemo(() => {
    if (savingsChartMode === 'fts5') {
      const labels = dailySeries.map((d) => formatShortDate(d.date));
      const tooltipLabels = dailySeries.map((d) => `${d.date} (${d.eventsCount} lượt tối ưu FTS5/Hook)`);
      const series: SuperBarSeries[] = [
        {
          id: 'saved',
          label: 'Token đã tiết kiệm (FTS5/Hook)',
          color: '#10b981',
          colorEnd: '#059669',
          values: dailySeries.map((d) => d.savedTokens),
        },
        {
          id: 'compressed',
          label: 'Token sau nén',
          color: '#3b82f6',
          colorEnd: '#2563eb',
          values: dailySeries.map((d) => d.compressedTokens),
        },
      ];
      return { labels, tooltipLabels, series };
    }

    // Chế độ Tổng hợp (Cache + FTS5/Hooks): ghép dữ liệu thật từng ngày từ Prompt Cache & SQLite FTS5
    const merged = new Map<
      string,
      { cacheSaved: number; ftsSaved: number; uncached: number; turns: number; events: number }
    >();

    for (const d of dailySeries) {
      const cur = merged.get(d.date) ?? {
        cacheSaved: 0,
        ftsSaved: 0,
        uncached: 0,
        turns: 0,
        events: 0,
      };
      cur.ftsSaved += d.savedTokens;
      cur.events += d.eventsCount;
      merged.set(d.date, cur);
    }

    const heatmap = agUsage?.summary?.heatmap ?? [];
    if (heatmap.length > 0) {
      for (const h of heatmap) {
        if (h.totalTokens <= 0 && h.cacheTokens <= 0 && h.turnCount <= 0) continue;
        const cur = merged.get(h.date) ?? {
          cacheSaved: 0,
          ftsSaved: 0,
          uncached: 0,
          turns: 0,
          events: 0,
        };
        cur.cacheSaved += h.cacheTokens;
        cur.uncached += h.inputTokens;
        cur.turns += h.turnCount;
        merged.set(h.date, cur);
      }
    } else {
      // Các AI khác (Codex / Claude / Cursor / Gemini...): gom trực tiếp theo ngày từ callDetails.steps
      for (const s of callDetails?.steps ?? []) {
        const day = s.createdAt ? s.createdAt.slice(0, 10) : '';
        if (!day) continue;
        const cur = merged.get(day) ?? {
          cacheSaved: 0,
          ftsSaved: 0,
          uncached: 0,
          turns: 0,
          events: 0,
        };
        cur.cacheSaved += s.cacheReadTokens;
        cur.uncached += s.inputTokens;
        cur.turns += 1;
        merged.set(day, cur);
      }
    }

    const sortedDays = Array.from(merged.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14);

    const labels = sortedDays.map(([date]) => formatShortDate(date));
    const tooltipLabels = sortedDays.map(([date, v]) => {
      const parts: string[] = [];
      if (v.turns > 0) parts.push(`${v.turns} lượt gọi`);
      if (v.events > 0) parts.push(`${v.events} lượt nén FTS5/Hook`);
      return parts.length > 0 ? `${date} · ${parts.join(' · ')}` : date;
    });

    const series: SuperBarSeries[] = [
      {
        id: 'cache_saved',
        label: 'Tiết kiệm Prompt Cache',
        color: '#14b8a6',
        colorEnd: '#0d9488',
        values: sortedDays.map(([, v]) => v.cacheSaved),
      },
      {
        id: 'fts_saved',
        label: 'Tiết kiệm Nén FTS5 & Hook',
        color: '#10b981',
        colorEnd: '#059669',
        values: sortedDays.map(([, v]) => v.ftsSaved),
      },
      {
        id: 'uncached',
        label: 'Input mới (Chưa cache)',
        color: '#3b82f6',
        colorEnd: '#2563eb',
        values: sortedDays.map(([, v]) => v.uncached),
      },
    ];
    return { labels, tooltipLabels, series };
  }, [dailySeries, agUsage, callDetails, savingsChartMode]);

  // Biểu đồ 2: Sơ đồ Prompt Cache theo từng bước gọi gần nhất của AI này
  const cacheChartData = useMemo(() => {
    const steps = cacheSummary.recentSteps;
    const labels = steps.map((s) => `#${s.stepIndex}`);
    const tooltipLabels = steps.map(
      (s) => `Bước #${s.stepIndex} · ${s.modelShort} · Cache ${s.cacheHitRate.toFixed(1)}%`,
    );
    const series: SuperBarSeries[] = [
      {
        id: 'cache_read',
        label: 'Cache Hit (Tái sử dụng)',
        color: '#14b8a6',
        colorEnd: '#0d9488',
        values: steps.map((s) => s.cacheReadTokens),
      },
      {
        id: 'uncached_input',
        label: 'Input mới (Chưa Cache)',
        color: '#f59e0b',
        colorEnd: '#d97706',
        values: steps.map((s) => s.inputTokens),
      },
      {
        id: 'output',
        label: 'Output sinh ra',
        color: '#6366f1',
        colorEnd: '#4f46e5',
        values: steps.map((s) => s.outputTokens),
      },
    ];
    return { labels, tooltipLabels, series };
  }, [cacheSummary.recentSteps]);

  const totalTokensSavedCombined =
    (stats?.estimatedTokensSaved ?? 0) + cacheSummary.totalCacheRead;
  const mcpTaxTokens = scopedApps.reduce((acc, a) => acc + a.totalEstimatedSchemaTokens, 0);
  const mcpServerCount = scopedApps.reduce((acc, a) => acc + a.activeServers, 0);
  const mcpSeverity =
    mcpTaxTokens >= 15000 ? 'critical' : mcpTaxTokens >= 8000 ? 'warning' : 'ok';

  return (
    <section className="ce2-panel">
      {/* Header gọn đẹp — KHÔNG còn nút Đồng bộ thủ công, tự động đồng bộ ngầm */}
      <div className="ce2-header">
        <div>
          <h2 className="ce2-title">
            <Sparkles size={16} />
            AMD+ Engine V2.0.0 — Tối Ưu Context &amp; Cache ({appLabel})
          </h2>
          <p className="ce2-subtitle">
            Theo dõi trực tiếp hiệu quả nén ngữ cảnh, số token &amp; context tiết kiệm được, sơ đồ
            Prompt Cache và Thuế Schema MCP của riêng <strong>{appLabel}</strong>.
          </p>
        </div>

        <div className="ce2-actions">
          <span
            className="ce2-pill ok"
            title="Tự động cập nhật dữ liệu mới mỗi 12 giây và mỗi khi quay lại cửa sổ AMD+"
          >
            <span className={`ce2-live-dot ${loading ? 'syncing' : ''}`} />
            {lastUpdatedAt > 0
              ? `Trực tiếp · ${new Date(lastUpdatedAt).toLocaleTimeString('vi-VN', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}`
              : 'Đang nạp trực tiếp...'}
          </span>
          <span className="ce2-pill info">
            <CheckCircle2 size={13} />
            {report?.autoSynced ? 'Tự động đồng bộ V2.0.0' : 'Đang kiểm tra V2.0.0'}
          </span>
          {appId === 'antigravity' && (
            <span className={`ce2-pill ${report?.agyFastCoexisting ? 'ok' : 'warning'}`}>
              <ShieldCheck size={13} />
              {report?.agyFastCoexisting ? 'Co-op agy-fast: Zero-Overlap' : 'Chế độ Độc lập'}
            </span>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={loading}
            onClick={() => void loadData(true, true)}
          >
            <Wrench size={13} />
            Dọn Cache &amp; Quét lại
          </button>
          {appId === 'antigravity' && report && (
            report.autoSynced ? (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={loading || pluginBusy}
                onClick={() => void handleUninstallPlugin()}
                title="Gỡ plugin AMD+ Context & Mesh V2 khỏi Antigravity"
              >
                <Trash2 size={13} />
                {pluginBusy ? 'Đang gỡ…' : 'Gỡ plugin'}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={loading || pluginBusy}
                onClick={() => void handleInstallPlugin()}
                title="Cài plugin AMD+ Context & Mesh V2 vào Antigravity"
              >
                <Download size={13} />
                {pluginBusy ? 'Đang cài…' : 'Cài plugin'}
              </button>
            )
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={loading}
            onClick={() => void loadData(false, true)}
            title="Làm mới thống kê ngay"
          >
            <RefreshCw size={14} className={loading ? 'ce2-spin' : ''} />
          </button>
        </div>
      </div>

      {notice && (
        <div className="ce2-notice info">
          <CheckCircle2 size={14} />
          <span>{notice}</span>
        </div>
      )}
      {error && <div className="ce2-notice error">{error}</div>}
      {pluginError && <div className="ce2-notice error">{pluginError}</div>}

      {/* 4 Thẻ KPI chuẩn Mức dùng phiên */}
      <div className="ce2-kpi-grid">
        <div className="ce2-kpi-card">
          <div className="ce2-kpi-head">
            <span>Token đã tiết kiệm</span>
            <Zap size={14} style={{ color: 'var(--success)' }} />
          </div>
          <div className="ce2-kpi-value">{formatCompactTokens(totalTokensSavedCombined)}</div>
          <div className="ce2-kpi-sub">
            Nén Context: <strong>{formatCompactTokens(stats?.estimatedTokensSaved ?? 0)}</strong> (
            {(stats?.savingsPercent ?? 0).toFixed(1)}%) · Cache Hit:{' '}
            <strong>{formatCompactTokens(cacheSummary.totalCacheRead)}</strong>
          </div>
        </div>

        <div className="ce2-kpi-card">
          <div className="ce2-kpi-head">
            <span>Context đã nén &amp; giải phóng</span>
            <Database size={14} style={{ color: 'var(--primary)' }} />
          </div>
          <div className="ce2-kpi-value">{formatBytes(stats?.bytesAvoided ?? 0)}</div>
          <div className="ce2-kpi-sub">
            Chặn đọc lặp: <strong>{stats?.duplicateReadsPrevented ?? 0}</strong> lượt · Kho FTS5:{' '}
            <strong>{stats?.sourcesCount ?? 0}</strong> nguồn ({stats?.factsCount ?? 0} ghi nhớ)
          </div>
        </div>

        <div className="ce2-kpi-card">
          <div className="ce2-kpi-head">
            <span>Hiệu suất Prompt Cache ({appLabel})</span>
            <Activity size={14} style={{ color: 'var(--accent)' }} />
          </div>
          <div className="ce2-kpi-value">{cacheSummary.cacheHitRate.toFixed(1)}%</div>
          <div className="ce2-bar-track" title="Tỷ lệ tái sử dụng Cache vs Input mới">
            <div
              className="ce2-bar-seg"
              style={{
                width: `${Math.min(100, Math.max(0, cacheSummary.cacheHitRate))}%`,
                background: 'var(--accent, #14b8a6)',
              }}
            />
            <div
              className="ce2-bar-seg"
              style={{
                width: `${Math.max(0, 100 - Math.min(100, cacheSummary.cacheHitRate))}%`,
                background: 'var(--warning, #f59e0b)',
                opacity: 0.45,
              }}
            />
          </div>
          <div className="ce2-kpi-sub">
            {cacheSummary.totalSteps} bước gọi · Context phiên:{' '}
            <strong>{formatCompactTokens(cacheSummary.totalContext)}</strong> tok
          </div>
        </div>

        <div className="ce2-kpi-card">
          <div className="ce2-kpi-head">
            <span>Thuế Schema MCP ({appLabel})</span>
            <Layers size={14} style={{ color: 'var(--warning)' }} />
          </div>
          <div className="ce2-kpi-value">~{formatCompactTokens(mcpTaxTokens)} tok</div>
          <div className="ce2-kpi-sub">
            <span className={`ce2-pill ${mcpSeverity}`} style={{ padding: '1px 7px' }}>
              {mcpServerCount} MCP đang bật
            </span>{' '}
            {primaryApp?.recommendations?.[0]
              ? primaryApp.recommendations[0]
              : 'Mức thuế schema khỏe mạnh (<=8K tok/lượt).'}
          </div>
        </div>
      </div>

      {/* 2 Biểu đồ trực quan chuẩn UsageSuperBarChart giống Mức dùng phiên & Chi tiết gọi */}
      <div className="ce2-charts-grid">
        <UsageSuperBarChart
          title={`Sơ đồ Prompt Cache — ${appLabel}`}
          subtitle="Phân bổ Cache Hit (tái sử dụng), Input mới chưa cache và Output theo từng bước gọi gần nhất"
          labels={cacheChartData.labels}
          tooltipLabels={cacheChartData.tooltipLabels}
          series={cacheChartData.series}
          formatValue={(v) => `${formatCompactTokens(v)} tok`}
          defaultMode="stacked"
          emptyLabel={`Chưa có dữ liệu bước gọi gần đây cho ${appLabel}. Hãy sử dụng ${appLabel} để biểu đồ Cache tự cập nhật.`}
          height={295}
        />

        <div className="ce2-chart-box">
          <div className="ce2-chart-switcher">
            <button
              type="button"
              className={`ce2-switch-btn ${savingsChartMode === 'combined' ? 'active' : ''}`}
              onClick={() => setSavingsChartMode('combined')}
            >
              Tổng hợp (Cache + FTS5)
            </button>
            <button
              type="button"
              className={`ce2-switch-btn ${savingsChartMode === 'fts5' ? 'active' : ''}`}
              onClick={() => setSavingsChartMode('fts5')}
            >
              Chỉ Nén FTS5 &amp; Hook ({stats?.eventsCount ?? 0})
            </button>
          </div>
          <UsageSuperBarChart
            title="Hiệu quả Nén Ngữ Cảnh & Giảm Token (14 ngày)"
            subtitle={
              savingsChartMode === 'combined'
                ? `Dữ liệu thực tế 14 ngày của ${appLabel}: Prompt Cache + ${report?.analytics?.projectsScanned ?? 0} kho SQLite FTS5 & Hooks`
                : `Tổng hợp từ ${report?.analytics?.projectsScanned ?? 0} kho SQLite FTS5 & Hooks cục bộ (Token tiết kiệm vs Token sau nén)`
            }
            labels={savingsChartData.labels}
            tooltipLabels={savingsChartData.tooltipLabels}
            series={savingsChartData.series}
            formatValue={(v) => `${formatCompactTokens(v)} tok`}
            defaultMode="stacked"
            emptyLabel={
              savingsChartMode === 'fts5'
                ? 'Chưa phát sinh sự kiện chặn/nén FTS5 nào. Khi AI gọi ctx_index / ctx_search / sandbox hoặc Hook chặn đọc lặp / tệp >46KB, biểu đồ sẽ hiển thị ngay.'
                : `Chưa có dữ liệu tối ưu trong 14 ngày gần đây cho ${appLabel}.`
            }
            height={295}
          />
        </div>
      </div>

      {/* Chi tiết Thuế Schema MCP riêng cho AI đang xem (chỉ 1 AI, không hiện tràn lan AI khác) */}
      {scopedApps.length > 0 && (
        <div className="ce2-card">
          <div className="ce2-card-row">
            <span className="ce2-card-title">
              <Layers size={15} /> Chi tiết Máy chủ MCP &amp; Thuế Schema của {appLabel}
            </span>
            <span className={`ce2-pill ${mcpSeverity}`}>
              ~{mcpTaxTokens.toLocaleString()} tok/lượt · {mcpServerCount} máy chủ MCP
            </span>
          </div>
          {scopedApps.map((app) => (
            <div key={app.appId} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="ce2-card-msg">
                Cấu hình: <code className="ce2-mono">{app.configPath}</code>{' '}
                {app.detected ? '(Đã phát hiện trên máy)' : '(Chưa phát hiện tệp cấu hình)'}
              </div>
              {app.servers.length > 0 && (
                <div className="ce2-diag-strip">
                  {app.servers.map((srv) => (
                    <span
                      key={`${app.appId}:${srv.serverName}`}
                      className={`ce2-pill ${srv.enabled ? 'info' : 'warning'}`}
                    >
                      {srv.serverName}: ~{formatCompactTokens(srv.estimatedSchemaTokensPerTurn)}{' '}
                      tok ({srv.eagerToolsCount} tools)
                    </span>
                  ))}
                </div>
              )}
              {app.recommendations.map((rec, i) => (
                <div key={i} className="ce2-card-msg">
                  • {rec}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Bảng Nhật ký hoạt động tối ưu gần đây */}
      <div className="ce2-card">
        <div className="ce2-card-row">
          <span className="ce2-card-title">
            <Activity size={15} /> Nhật ký Hoạt động Tối ưu Ngữ cảnh gần đây ({recentEvents.length})
            {(stats?.checkpointsCount ?? 0) > 0 && (
              <span className="ce2-pill info" style={{ marginLeft: 4 }}>
                Dấu mốc /compact: {stats?.checkpointsCount} bước
              </span>
            )}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowDiagnostics((v) => !v)}
          >
            {showDiagnostics ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            Chẩn đoán hệ thống D1–D8 ({report?.checks.length ?? 0})
          </button>
        </div>

        {showDiagnostics && report && (
          <div className="ce2-grid">
            {report.checks.map((c) => (
              <div
                key={c.code}
                className="ce2-card"
                style={{ padding: '10px 12px', background: 'var(--bg-tertiary)' }}
              >
                <div>
                  <span
                    className={`ce2-pill ${
                      c.status === 'OK' ? 'ok' : c.status === 'WARN' ? 'warning' : 'critical'
                    }`}
                  >
                    {c.code} · {c.status}
                  </span>
                </div>
                <div className="ce2-card-msg">{c.message}</div>
              </div>
            ))}
          </div>
        )}

        {recentEvents.length === 0 ? (
          <div className="ce2-card-msg">
            Chưa ghi nhận lượt nén ngữ cảnh nào. Bộ tối ưu đang ở chế độ sẵn sàng và sẽ tự ghi nhận
            khi {appLabel} xử lý log lớn, tài liệu web hoặc ngăn đọc lặp tệp.
          </div>
        ) : (
          <div className="ce2-table-wrap">
            <table className="ce2-table">
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Loại tối ưu</th>
                  <th>Nội dung / Nguồn</th>
                  <th>Gốc → Sau nén</th>
                  <th>Tiết kiệm</th>
                </tr>
              </thead>
              <tbody>
                {recentEvents.map((ev) => (
                  <tr key={`${ev.createdTs}-${ev.id}`}>
                    <td className="ce2-mono">{formatTimeStamp(ev.createdTs)}</td>
                    <td>
                      <span className="ce2-pill info">
                        {CATEGORY_LABELS[ev.category] ?? ev.category}
                      </span>
                    </td>
                    <td>{ev.summary}</td>
                    <td className="ce2-mono">
                      {formatCompactTokens(ev.rawTokens)} →{' '}
                      {formatCompactTokens(ev.compressedTokens)} tok
                    </td>
                    <td>
                      <span className="ce2-pill ok">
                        -{formatCompactTokens(ev.savedTokens)} ({ev.savingsPercent.toFixed(1)}%)
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {appId === 'antigravity' && <ByokApiUsageCard compact />}
    </section>
  );
}
