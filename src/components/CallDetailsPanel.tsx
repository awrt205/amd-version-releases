import { useCallback, useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { RefreshCw } from 'lucide-react';
import { Usage3DChart, type Usage3DLayer } from './usage/Usage3DChart';
import { UsageSuperBarChart, type SuperBarSeries } from './usage/UsageSuperBarChart';
import { SingleSelectDropdown } from './SingleSelectDropdown';
import './CallDetailsPanel.css';

export interface CallDetailSessionOption {
  conversationId: string;
  title: string;
  runState: string;
  lastActiveAt: string;
}

export interface CallStepItem {
  id: string;
  conversationId: string;
  stepIndex: number;
  turnGroup: number;
  roleKind: 'main' | 'sub' | 'swarm' | string;
  roleTag: string;
  model: string;
  modelShort: string;
  speedTokPerSec: number | null;
  durationSec: number | null;
  contextTokens: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  contentTokens: number;
  cacheHitRate: number;
  costUsd: number;
  createdAt: string;
  createdAtMs: number;
  railPos: 'top' | 'mid' | 'bottom' | 'single' | string;
}

export interface CallSummaryRow {
  roleKind: string;
  roleTag: string;
  model: string;
  steps: number;
  avgSpeed: number | null;
  totalContext: number;
  totalThinking: number;
  totalContent: number;
  totalCache: number;
  cacheHitRate: number;
  costUsd: number;
}

export interface CallDetailsTotals {
  avgSpeed: number | null;
  totalContext: number;
  totalInput: number;
  totalCache: number;
  totalOutput: number;
  totalThinking: number;
  totalContent: number;
  cacheHitRate: number;
  costUsd: number;
}

export interface CallDetailsSnapshot {
  platform: string;
  conversationId: string;
  title: string;
  runState: string;
  sessions: CallDetailSessionOption[];
  availableModels: string[];
  availableRoles: string[];
  totalSteps: number;
  totals: CallDetailsTotals;
  steps: CallStepItem[];
  summaryRows: CallSummaryRow[];
}

const SWITCHABLE_PLATFORMS: Array<{ id: string; label: string }> = [
  { id: 'antigravity', label: 'Antigravity' },
  { id: 'codex', label: 'Codex' },
  { id: 'claude', label: 'Claude' },
  { id: 'gemini', label: 'Gemini' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'github-copilot', label: 'GitHub Copilot' },
  { id: 'windsurf', label: 'Windsurf' },
  { id: 'kiro', label: 'Kiro' },
  { id: 'trae', label: 'Trae' },
  { id: 'qoder', label: 'Qoder' },
  { id: 'codebuddy', label: 'CodeBuddy' },
  { id: 'zed', label: 'Zed' },
];

function fmtCompactTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 1 : 2).replace(/\.?0+$/, '')}k`;
  return String(Math.round(n));
}

function fmtUsd(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return '$0.000';
  if (v < 0.001) return `$${v.toFixed(4)}`;
  return `$${v.toFixed(3)}`;
}

function cacheClass(rate: number): string {
  if (rate >= 80) return 'cd-cache-high';
  if (rate >= 40) return 'cd-cache-mid';
  return 'cd-cache-low';
}

interface CallDetailsPanelProps {
  platform: string;
  showPlatformSwitcher?: boolean;
}

export function CallDetailsPanel({
  platform: initialPlatform,
  showPlatformSwitcher = false,
}: CallDetailsPanelProps) {
  const [platform, setPlatform] = useState<string>(initialPlatform);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [callMode, setCallMode] = useState<'steps' | 'summary'>('steps');
  const [vizMode, setVizMode] = useState<'both' | '3d' | 'bar' | 'none'>('both');
  const [vizMetric, setVizMetric] = useState<'tokens' | 'speed' | 'models'>('tokens');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [modelFilter, setModelFilter] = useState<string>('all');
  const [snapshot, setSnapshot] = useState<CallDetailsSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');

  useEffect(() => {
    setPlatform(initialPlatform);
    setSelectedSessionId('');
    setRoleFilter('all');
    setModelFilter('all');
  }, [initialPlatform]);

  const fetchSnapshot = useCallback(
    async (targetPlatform: string, convId?: string, silent = false) => {
      if (!silent) setLoading(true);
      setError('');
      try {
        const snap = await invoke<CallDetailsSnapshot>('get_call_details', {
          platform: targetPlatform,
          conversationId: convId || null,
        });
        setSnapshot(snap);
      } catch (cause) {
        setError(String(cause));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void fetchSnapshot(platform, selectedSessionId || undefined, false);
    const timer = window.setInterval(() => {
      void fetchSnapshot(platform, selectedSessionId || undefined, true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [platform, selectedSessionId, fetchSnapshot]);

  const filteredSteps = useMemo(() => {
    const list = snapshot?.steps ?? [];
    return list.filter((s) => {
      if (roleFilter !== 'all' && s.roleTag !== roleFilter) return false;
      if (modelFilter !== 'all' && s.modelShort !== modelFilter) return false;
      return true;
    });
  }, [snapshot?.steps, roleFilter, modelFilter]);

  const filteredSummaryRows = useMemo(() => {
    const list = snapshot?.summaryRows ?? [];
    return list.filter((r) => {
      if (roleFilter !== 'all' && r.roleTag !== roleFilter) return false;
      if (modelFilter !== 'all' && r.model !== modelFilter) return false;
      return true;
    });
  }, [snapshot?.summaryRows, roleFilter, modelFilter]);

  const isRunning = snapshot?.runState === 'RUN_STATE_RUNNING';

  const chartData = useMemo(() => {
    if (vizMetric === 'models') {
      const rows = filteredSummaryRows.slice(0, 14);
      const labels = rows.map((r) =>
        r.model.length > 14 ? `${r.model.slice(0, 13)}…` : r.model,
      );
      const tooltipLabels = rows.map((r) => `${r.roleTag} · ${r.model} (${r.steps} bước)`);
      const layers: Usage3DLayer[] = [
        { id: 'ctx', label: 'Ngữ cảnh', color: '#38bdf8', values: rows.map((r) => r.totalContext) },
        { id: 'think', label: 'Suy luận', color: '#a855f7', values: rows.map((r) => r.totalThinking) },
        { id: 'content', label: 'Chính văn', color: '#22c55e', values: rows.map((r) => r.totalContent) },
        { id: 'cache', label: 'Cache', color: '#f59e0b', values: rows.map((r) => r.totalCache) },
      ];
      return {
        labels,
        tooltipLabels,
        layers,
        formatValue: fmtCompactTokens,
        title3d: 'Sơ đồ 3D — Chi tiết gọi theo Mô hình',
        titleBar: 'Sơ đồ cột — So sánh Mô hình & Nguồn',
      };
    }

    const steps = filteredSteps.slice(-24);
    const labels = steps.map((s) => `#${s.stepIndex}`);
    const tooltipLabels = steps.map(
      (s) => `Bước #${s.stepIndex} · ${s.roleTag} · ${s.modelShort}`,
    );

    if (vizMetric === 'speed') {
      const layers: Usage3DLayer[] = [
        {
          id: 'speed',
          label: 'Tốc độ (tok/s)',
          color: '#4ade80',
          values: steps.map((s) => s.speedTokPerSec ?? 0),
        },
        {
          id: 'cacheRate',
          label: 'Cache Hit (%)',
          color: '#38bdf8',
          values: steps.map((s) => s.cacheHitRate),
        },
      ];
      return {
        labels,
        tooltipLabels,
        layers,
        formatValue: (v: number) => `${Math.round(v)}`,
        title3d: 'Sơ đồ 3D — Tốc độ (tok/s) & Cache (%) theo bước',
        titleBar: 'Sơ đồ cột — Hiệu năng từng bước gọi',
      };
    }

    const layers: Usage3DLayer[] = [
      { id: 'ctx', label: 'Ngữ cảnh', color: '#38bdf8', values: steps.map((s) => s.contextTokens) },
      { id: 'think', label: 'Suy luận', color: '#a855f7', values: steps.map((s) => s.thinkingTokens) },
      { id: 'content', label: 'Chính văn', color: '#22c55e', values: steps.map((s) => s.contentTokens) },
      { id: 'cache', label: 'Cache đọc', color: '#f59e0b', values: steps.map((s) => s.cacheReadTokens) },
    ];
    return {
      labels,
      tooltipLabels,
      layers,
      formatValue: fmtCompactTokens,
      title3d: 'Sơ đồ 3D — Phân lớp Token theo từng bước gọi',
      titleBar: 'Sơ đồ cột — Lưu lượng Token từng bước gọi',
    };
  }, [filteredSteps, filteredSummaryRows, vizMetric]);

  const barSeries: SuperBarSeries[] = useMemo(
    () => chartData.layers.map((l) => ({ ...l, colorEnd: l.color })),
    [chartData.layers],
  );

  return (
    <section className="call-details-panel">
      <div className="cd-section-head">
        <span className="cd-section-title">CHI TIẾT GỌI</span>
        <div className="cd-head-right">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void fetchSnapshot(platform, selectedSessionId || undefined, false)}
            disabled={loading}
          >
            <RefreshCw size={13} className={loading ? 'spin' : ''} />
            <span>Làm mới</span>
          </button>
          <span className={`cd-run-pill${isRunning ? ' is-live' : ''}`}>
            {isRunning ? 'Đang tạo · Chính' : 'Hoàn tất'}
          </span>
        </div>
      </div>

      {showPlatformSwitcher && (
        <div className="cd-platform-bar">
          {SWITCHABLE_PLATFORMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`cd-platform-chip${platform === item.id ? ' active' : ''}`}
              onClick={() => {
                setPlatform(item.id);
                setSelectedSessionId('');
                setRoleFilter('all');
                setModelFilter('all');
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      <div className="cd-session-row">
        <SingleSelectDropdown
          className="cd-session-select"
          variant="compact"
          value={snapshot?.conversationId ?? ''}
          onChange={(nextVal) => {
            setSelectedSessionId(nextVal);
            setRoleFilter('all');
            setModelFilter('all');
          }}
          options={
            snapshot && snapshot.sessions.length > 0
              ? snapshot.sessions.map((s, idx) => ({
                  value: s.conversationId,
                  label: idx === 0 ? `Mới nhất · ${s.title}` : s.title,
                }))
              : [{ value: '', label: snapshot?.title || 'Chưa có phiên ghi nhận' }]
          }
          ariaLabel="Chọn phiên làm việc"
        />
      </div>

      <div className="cd-toolbar">
        <div className="cd-seg-group">
          <button
            type="button"
            className={`cd-seg-btn${callMode === 'steps' ? ' active' : ''}`}
            onClick={() => setCallMode('steps')}
          >
            Xem theo bước · {filteredSteps.length}
          </button>
          <button
            type="button"
            className={`cd-seg-btn${callMode === 'summary' ? ' active' : ''}`}
            onClick={() => setCallMode('summary')}
          >
            Tổng hợp
          </button>
        </div>

        <div className="cd-filters">
          <SingleSelectDropdown
            className="cd-filter-select"
            variant="compact"
            value={roleFilter}
            onChange={(nextVal) => setRoleFilter(nextVal)}
            options={[
              { value: 'all', label: 'Tất cả nguồn' },
              ...(snapshot?.availableRoles ?? []).map((role) => ({ value: role, label: role })),
            ]}
            ariaLabel="Lọc theo nguồn"
          />

          <SingleSelectDropdown
            className="cd-filter-select"
            variant="compact"
            value={modelFilter}
            onChange={(nextVal) => setModelFilter(nextVal)}
            options={[
              { value: 'all', label: 'Tất cả mô hình' },
              ...(snapshot?.availableModels ?? []).map((model) => ({ value: model, label: model })),
            ]}
            ariaLabel="Lọc theo mô hình"
          />
        </div>
      </div>

      {error && (
        <div className="sp-error-banner" role="alert">
          {error}
        </div>
      )}

      {/* Biểu đồ trực quan Sơ đồ 3D & Sơ đồ cột siêu đẹp cho Chi tiết gọi */}
      <div className="usage-viz-studio" style={{ marginTop: 8, marginBottom: 14 }}>
        <div className="usage-viz-toolbar">
          <div className="cd-seg-group">
            <button
              type="button"
              className={`cd-seg-btn${vizMode === 'both' ? ' active' : ''}`}
              onClick={() => setVizMode('both')}
            >
              3D + Cột
            </button>
            <button
              type="button"
              className={`cd-seg-btn${vizMode === '3d' ? ' active' : ''}`}
              onClick={() => setVizMode('3d')}
            >
              Sơ đồ 3D
            </button>
            <button
              type="button"
              className={`cd-seg-btn${vizMode === 'bar' ? ' active' : ''}`}
              onClick={() => setVizMode('bar')}
            >
              Sơ đồ cột
            </button>
            <button
              type="button"
              className={`cd-seg-btn${vizMode === 'none' ? ' active' : ''}`}
              onClick={() => setVizMode('none')}
            >
              Ẩn biểu đồ
            </button>
          </div>

          {vizMode !== 'none' && (
            <div className="cd-seg-group">
              <button
                type="button"
                className={`cd-seg-btn${vizMetric === 'tokens' ? ' active' : ''}`}
                onClick={() => setVizMetric('tokens')}
              >
                Token / bước
              </button>
              <button
                type="button"
                className={`cd-seg-btn${vizMetric === 'speed' ? ' active' : ''}`}
                onClick={() => setVizMetric('speed')}
              >
                Tốc độ &amp; Cache
              </button>
              <button
                type="button"
                className={`cd-seg-btn${vizMetric === 'models' ? ' active' : ''}`}
                onClick={() => setVizMetric('models')}
              >
                Theo Mô hình
              </button>
            </div>
          )}
        </div>

        {vizMode !== 'none' && (
          <div className={`usage-viz-grid${vizMode === 'both' ? '' : ' single'}`}>
            {(vizMode === 'both' || vizMode === '3d') && (
              <Usage3DChart
                title={chartData.title3d}
                subtitle="Hiệu ứng truyền Electron 3D · Cập nhật trực tiếp theo phiên & mô hình"
                labels={chartData.labels}
                tooltipLabels={chartData.tooltipLabels}
                layers={chartData.layers}
                formatValue={chartData.formatValue}
                height={390}
                pipelineSummary={{
                  inputTokens: filteredSteps.reduce((s, st) => s + (st.inputTokens || 0), 0),
                  reasoningTokens: filteredSteps.reduce((s, st) => s + (st.thinkingTokens || 0), 0),
                  outputTokens: filteredSteps.reduce((s, st) => s + (st.outputTokens || 0), 0),
                  cacheReadTokens: filteredSteps.reduce((s, st) => s + (st.cacheReadTokens || 0), 0),
                  cacheWriteTokens: 0,
                  cacheTokens: filteredSteps.reduce((s, st) => s + (st.cacheReadTokens || 0), 0),
                  callsCount: filteredSteps.length,
                  avgSpeedTps: (() => {
                    const speeds = filteredSteps
                      .map((st) => st.speedTokPerSec)
                      .filter((v): v is number => typeof v === 'number' && v > 0);
                    return speeds.length > 0
                      ? speeds.reduce((a, b) => a + b, 0) / speeds.length
                      : 0;
                  })(),
                }}
              />
            )}
            {(vizMode === 'both' || vizMode === 'bar') && (
              <UsageSuperBarChart
                title={chartData.titleBar}
                subtitle="Chế độ Cột chồng / Cột nhóm / Xếp hạng"
                labels={chartData.labels}
                tooltipLabels={chartData.tooltipLabels}
                series={barSeries}
                formatValue={chartData.formatValue}
                defaultMode={vizMetric === 'speed' ? 'grouped' : vizMetric === 'models' ? 'ranking' : 'stacked'}
                height={300}
              />
            )}
          </div>
        )}
      </div>

      {callMode === 'summary' && snapshot && (
        <div className="cd-kpi-grid">
          <div className="cd-kpi-card">
            <div className="cd-kpi-label">Tổng số bước gọi</div>
            <div className="cd-kpi-value">{snapshot.totalSteps}</div>
            <div className="cd-kpi-sub">{snapshot.availableModels.length} mô hình đã dùng</div>
          </div>
          <div className="cd-kpi-card">
            <div className="cd-kpi-label">Tốc độ trung bình</div>
            <div className="cd-kpi-value" style={{ color: '#4ade80' }}>
              {snapshot.totals.avgSpeed !== null ? `${snapshot.totals.avgSpeed}` : '—'}
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}> tok/s</span>
            </div>
            <div className="cd-kpi-sub">Đầu ra {fmtCompactTokens(snapshot.totals.totalOutput)} token</div>
          </div>
          <div className="cd-kpi-card">
            <div className="cd-kpi-label">Tỉ lệ cache phiên</div>
            <div className="cd-kpi-value" style={{ color: '#38bdf8' }}>
              {snapshot.totals.cacheHitRate}%
            </div>
            <div className="cd-kpi-sub">Ngữ cảnh {fmtCompactTokens(snapshot.totals.totalContext)}</div>
          </div>
          <div className="cd-kpi-card">
            <div className="cd-kpi-label">Chi phí ước tính</div>
            <div className="cd-kpi-value">{fmtUsd(snapshot.totals.costUsd)}</div>
            <div className="cd-kpi-sub">
              Suy luận {fmtCompactTokens(snapshot.totals.totalThinking)} • Chính văn{' '}
              {fmtCompactTokens(snapshot.totals.totalContent)}
            </div>
          </div>
        </div>
      )}

      {callMode === 'steps' ? (
        <div className="cd-table-scroll">
          <table className="cd-table">
            <thead>
              <tr>
                <th>BƯỚC</th>
                <th>MÔ HÌNH</th>
                <th className="num">TỐC ĐỘ</th>
                <th className="num">THỜI GIAN</th>
                <th className="num">NGỮ CẢNH / SUY LUẬN / CHÍNH VĂN</th>
                <th className="num">CACHE</th>
                <th className="num">CHI PHÍ</th>
              </tr>
            </thead>
            <tbody>
              {filteredSteps.length === 0 ? (
                <tr>
                  <td colSpan={7} className="cd-empty-row">
                    {loading
                      ? 'Đang quét dữ liệu chi tiết gọi mô hình...'
                      : 'Chưa có bước gọi mô hình nào được ghi nhận cho ứng dụng AI này.'}
                  </td>
                </tr>
              ) : (
                filteredSteps.map((s) => {
                  const showTop = s.railPos === 'mid' || s.railPos === 'bottom';
                  const showBot = s.railPos === 'top' || s.railPos === 'mid';
                  const isMain = s.roleKind === 'main';
                  const showDot =
                    s.railPos === 'top' || s.railPos === 'bottom' || s.railPos === 'single';
                  const dotHollow = s.railPos !== 'top' && s.railPos !== 'bottom';
                  return (
                    <tr key={s.id}>
                      <td>
                        <div className="cd-step-cell">
                          <span className="cd-rail-box">
                            {showTop && <span className={`cd-rail-line-top${isMain ? ' blue' : ''}`} />}
                            {showBot && <span className={`cd-rail-line-bot${isMain ? ' blue' : ''}`} />}
                            {showDot && (
                              <span className={`cd-rail-dot${dotHollow ? ' hollow' : ''}`} />
                            )}
                          </span>
                          <span className={`cd-role-badge ${s.roleKind}`}>{s.roleTag}</span>
                          <span className="cd-step-num">#{s.stepIndex}</span>
                        </div>
                      </td>
                      <td className="cd-model-cell">{s.modelShort}</td>
                      <td className="num">
                        <span className={`cd-speed${s.speedTokPerSec === null ? ' muted' : ''}`}>
                          {s.speedTokPerSec !== null ? `${s.speedTokPerSec} tok/s` : '—'}
                        </span>
                      </td>
                      <td className="num">
                        {s.durationSec !== null ? `${s.durationSec}s` : '—'}
                      </td>
                      <td className="num">
                        {fmtCompactTokens(s.contextTokens)} / {fmtCompactTokens(s.thinkingTokens)} /{' '}
                        {fmtCompactTokens(s.contentTokens)}
                      </td>
                      <td className="num">
                        <span className={cacheClass(s.cacheHitRate)}>{s.cacheHitRate}%</span>
                      </td>
                      <td className="num">{fmtUsd(s.costUsd)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="cd-table-scroll">
          <table className="cd-table">
            <thead>
              <tr>
                <th>NGUỒN</th>
                <th>MÔ HÌNH</th>
                <th className="num">SỐ BƯỚC</th>
                <th className="num">TỐC ĐỘ TB</th>
                <th className="num">NGỮ CẢNH / SUY LUẬN / CHÍNH VĂN</th>
                <th className="num">CACHE</th>
                <th className="num">CHI PHÍ</th>
              </tr>
            </thead>
            <tbody>
              {filteredSummaryRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="cd-empty-row">
                    Chưa có dữ liệu tổng hợp.
                  </td>
                </tr>
              ) : (
                filteredSummaryRows.map((row) => (
                  <tr key={`${row.roleTag}:${row.model}`}>
                    <td>
                      <span className={`cd-role-badge ${row.roleKind}`}>{row.roleTag}</span>
                    </td>
                    <td className="cd-model-cell">{row.model}</td>
                    <td className="num">{row.steps}</td>
                    <td className="num">
                      <span className={`cd-speed${row.avgSpeed === null ? ' muted' : ''}`}>
                        {row.avgSpeed !== null ? `${row.avgSpeed} tok/s` : '—'}
                      </span>
                    </td>
                    <td className="num">
                      {fmtCompactTokens(row.totalContext)} / {fmtCompactTokens(row.totalThinking)} /{' '}
                      {fmtCompactTokens(row.totalContent)}
                    </td>
                    <td className="num">
                      <span className={cacheClass(row.cacheHitRate)}>{row.cacheHitRate}%</span>
                    </td>
                    <td className="num">{fmtUsd(row.costUsd)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
