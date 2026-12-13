import { useId, useMemo, useState } from 'react';
import { BarChart3, Layers, ListOrdered } from 'lucide-react';
import './UsageSuperBarChart.css';

export interface SuperBarSeries {
  id: string;
  label: string;
  color: string;
  colorEnd?: string;
  values: number[];
}

export type SuperBarMode = 'stacked' | 'grouped' | 'ranking';

export interface UsageSuperBarChartProps {
  title: string;
  subtitle?: string;
  labels: string[];
  tooltipLabels?: string[];
  series: SuperBarSeries[];
  formatValue: (value: number) => string;
  defaultMode?: SuperBarMode;
  emptyLabel?: string;
  height?: number;
}

const VIEW_W = 760;
const VIEW_H = 265;
const PAD = { top: 24, right: 16, bottom: 38, left: 60 };

export function UsageSuperBarChart({
  title,
  subtitle,
  labels,
  tooltipLabels,
  series,
  formatValue,
  defaultMode = 'stacked',
  emptyLabel = 'Chưa có dữ liệu để vẽ sơ đồ cột.',
  height = 330,
}: UsageSuperBarChartProps) {
  const uid = useId().replace(/:/g, '');
  const [mode, setMode] = useState<SuperBarMode>(defaultMode);
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const maxBars = 28;
  const sliceStart = Math.max(0, labels.length - maxBars);
  const visLabels = useMemo(() => labels.slice(sliceStart), [labels, sliceStart]);
  const visTooltips = useMemo(
    () => (tooltipLabels ? tooltipLabels.slice(sliceStart) : visLabels),
    [tooltipLabels, sliceStart, visLabels],
  );
  const activeSeries = useMemo(
    () =>
      series
        .filter((s) => !hiddenIds.includes(s.id))
        .map((s) => ({ ...s, values: s.values.slice(sliceStart) })),
    [series, hiddenIds, sliceStart],
  );

  const { totals, maxVal, avgVal, hasData } = useMemo(() => {
    const count = visLabels.length;
    if (count === 0 || activeSeries.length === 0) {
      return { totals: [] as number[], maxVal: 0, avgVal: 0, hasData: false };
    }
    const barTotals = Array.from({ length: count }, (_, i) =>
      activeSeries.reduce((acc, s) => acc + Math.max(0, s.values[i] ?? 0), 0),
    );
    let peak = 0;
    if (mode === 'grouped') {
      for (const s of activeSeries) {
        for (let i = 0; i < count; i++) {
          const v = Math.max(0, s.values[i] ?? 0);
          if (v > peak) peak = v;
        }
      }
    } else {
      for (const t of barTotals) {
        if (t > peak) peak = t;
      }
    }
    const nonZero = barTotals.filter((t) => t > 0);
    const avg =
      nonZero.length > 0 ? nonZero.reduce((a, b) => a + b, 0) / nonZero.length : 0;
    return {
      totals: barTotals,
      maxVal: peak,
      avgVal: avg,
      hasData: peak > 0,
    };
  }, [visLabels, activeSeries, mode]);

  const rankedItems = useMemo(() => {
    return visLabels
      .map((label, idx) => ({
        idx,
        label,
        tooltipLabel: visTooltips[idx] ?? label,
        total: totals[idx] ?? 0,
        breakdown: activeSeries.map((s) => ({
          id: s.id,
          label: s.label,
          color: s.color,
          value: Math.max(0, s.values[idx] ?? 0),
        })),
      }))
      .filter((r) => r.total > 0)
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);
  }, [visLabels, visTooltips, totals, activeSeries]);

  const toggleSeries = (id: string) => {
    setHiddenIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (series.length - prev.length <= 1) return prev;
      return [...prev, id];
    });
  };

  const plotW = VIEW_W - PAD.left - PAD.right;
  const plotH = VIEW_H - PAD.top - PAD.bottom;
  const baseY = PAD.top + plotH;
  const niceMax = maxVal > 0 ? maxVal * 1.12 : 1;
  const yTicks = [1, 0.66, 0.33, 0].map((f) => ({
    y: PAD.top + (1 - f) * plotH,
    value: niceMax * f,
  }));
  const avgY =
    avgVal > 0 && mode !== 'grouped'
      ? baseY - (avgVal / niceMax) * plotH
      : null;

  const slotW = visLabels.length > 0 ? plotW / visLabels.length : plotW;
  const barW = Math.min(34, Math.max(8, slotW * 0.64));
  const xStep = Math.max(1, Math.ceil(visLabels.length / 8));

  return (
    <div className="super-bar-card">
      <div className="super-bar-head">
        <div className="super-bar-title-block">
          <h3 className="super-bar-title">
            <BarChart3 size={15} />
            <span>{title}</span>
          </h3>
          {subtitle && <span className="super-bar-subtitle">{subtitle}</span>}
        </div>
        <div className="super-bar-mode-group" role="group">
          <button
            type="button"
            className={`super-bar-mode-btn${mode === 'stacked' ? ' active' : ''}`}
            onClick={() => setMode('stacked')}
          >
            <Layers size={12} />
            <span>Cột chồng</span>
          </button>
          <button
            type="button"
            className={`super-bar-mode-btn${mode === 'grouped' ? ' active' : ''}`}
            onClick={() => setMode('grouped')}
          >
            <BarChart3 size={12} />
            <span>Cột nhóm</span>
          </button>
          <button
            type="button"
            className={`super-bar-mode-btn${mode === 'ranking' ? ' active' : ''}`}
            onClick={() => setMode('ranking')}
          >
            <ListOrdered size={12} />
            <span>Xếp hạng</span>
          </button>
        </div>
      </div>

      <div className="super-bar-legend">
        {series.map((s) => {
          const isHidden = hiddenIds.includes(s.id);
          return (
            <button
              key={s.id}
              type="button"
              className={`super-bar-legend-pill${isHidden ? ' is-hidden' : ''}`}
              onClick={() => toggleSeries(s.id)}
            >
              <span className="super-bar-dot" style={{ background: s.color }} />
              <span>{s.label}</span>
            </button>
          );
        })}
        {avgVal > 0 && mode !== 'ranking' && (
          <span className="super-bar-avg-badge">TB: {formatValue(avgVal)}</span>
        )}
      </div>

      <div className="super-bar-stage" style={{ minHeight: height }}>
        {!hasData ? (
          <div className="super-bar-empty">{emptyLabel}</div>
        ) : mode === 'ranking' ? (
          <div className="super-bar-ranking-list">
            {rankedItems.map((item, rank) => {
              const pct = Math.max(3, (item.total / (rankedItems[0]?.total || 1)) * 100);
              return (
                <div key={item.idx} className="super-bar-rank-row">
                  <div className="super-bar-rank-head">
                    <span className="super-bar-rank-label">
                      <span className="super-bar-rank-num">#{rank + 1}</span>
                      <span title={item.tooltipLabel}>{item.tooltipLabel}</span>
                    </span>
                    <strong>{formatValue(item.total)}</strong>
                  </div>
                  <div className="super-bar-rank-track">
                    <div className="super-bar-rank-bar" style={{ width: `${pct}%` }}>
                      {item.breakdown.map((seg) => {
                        const segPct = item.total > 0 ? (seg.value / item.total) * 100 : 0;
                        if (segPct <= 0) return null;
                        return (
                          <div
                            key={seg.id}
                            className="super-bar-rank-seg"
                            style={{
                              width: `${segPct}%`,
                              background: seg.color,
                            }}
                            title={`${seg.label}: ${formatValue(seg.value)}`}
                          />
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="super-bar-svg-wrap">
            <svg
              className="super-bar-svg"
              viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
              role="img"
              aria-label={title}
            >
              <defs>
                {activeSeries.map((s) => (
                  <linearGradient
                    key={s.id}
                    id={`${uid}-grad-${s.id}`}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="0%" stopColor={s.color} stopOpacity="1" />
                    <stop
                      offset="100%"
                      stopColor={s.colorEnd ?? s.color}
                      stopOpacity="0.62"
                    />
                  </linearGradient>
                ))}
              </defs>

              {yTicks.map((tick, idx) => (
                <g key={idx}>
                  <line
                    className="super-bar-grid"
                    x1={PAD.left}
                    x2={PAD.left + plotW}
                    y1={tick.y}
                    y2={tick.y}
                  />
                  <text
                    className="super-bar-axis-text"
                    x={PAD.left - 8}
                    y={tick.y + 3.5}
                    textAnchor="end"
                  >
                    {tick.value === 0 ? '0' : formatValue(tick.value)}
                  </text>
                </g>
              ))}

              {avgY !== null && (
                <g>
                  <line
                    className="super-bar-avg-line"
                    x1={PAD.left}
                    x2={PAD.left + plotW}
                    y1={avgY}
                    y2={avgY}
                  />
                </g>
              )}

              {visLabels.map((label, idx) => {
                const slotCenter = PAD.left + idx * slotW + slotW / 2;
                const isHover = hoverIdx === idx;
                const colTotal = totals[idx] ?? 0;

                let runningY = baseY;
                const subBarW =
                  activeSeries.length > 0
                    ? Math.max(4, (barW - (activeSeries.length - 1) * 2) / activeSeries.length)
                    : barW;
                const groupStartX = slotCenter - barW / 2;

                return (
                  <g
                    key={idx}
                    className={`super-bar-col${isHover ? ' is-hovered' : ''}`}
                    onMouseEnter={() => setHoverIdx(idx)}
                    onMouseLeave={() => setHoverIdx(null)}
                  >
                    <rect
                      x={PAD.left + idx * slotW}
                      y={PAD.top}
                      width={slotW}
                      height={plotH}
                      fill={isHover ? 'rgba(99, 102, 241, 0.08)' : 'transparent'}
                      rx="6"
                    />

                    {mode === 'stacked'
                      ? activeSeries.map((s) => {
                          const v = Math.max(0, s.values[idx] ?? 0);
                          if (v <= 0) return null;
                          const h = Math.max(2, (v / niceMax) * plotH);
                          runningY -= h;
                          return (
                            <rect
                              key={s.id}
                              x={slotCenter - barW / 2}
                              y={runningY}
                              width={barW}
                              height={h}
                              rx="4"
                              fill={`url(#${uid}-grad-${s.id})`}
                              className="super-bar-rect"
                            />
                          );
                        })
                      : activeSeries.map((s, sIdx) => {
                          const v = Math.max(0, s.values[idx] ?? 0);
                          if (v <= 0) return null;
                          const h = Math.max(2, (v / niceMax) * plotH);
                          const rx = groupStartX + sIdx * (subBarW + 2);
                          return (
                            <rect
                              key={s.id}
                              x={rx}
                              y={baseY - h}
                              width={subBarW}
                              height={h}
                              rx="3"
                              fill={`url(#${uid}-grad-${s.id})`}
                              className="super-bar-rect"
                            />
                          );
                        })}

                    {colTotal === maxVal && maxVal > 0 && mode === 'stacked' && (
                      <text
                        className="super-bar-peak-label"
                        x={slotCenter}
                        y={Math.max(12, runningY - 6)}
                        textAnchor="middle"
                      >
                        {formatValue(colTotal)}
                      </text>
                    )}

                    {(idx % xStep === 0 || idx === visLabels.length - 1) && (
                      <text
                        className="super-bar-axis-text"
                        x={slotCenter}
                        y={VIEW_H - 12}
                        textAnchor="middle"
                      >
                        {label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>

            {hoverIdx !== null && (
              <div
                className="super-bar-tooltip"
                style={{
                  left:
                    hoverIdx > visLabels.length * 0.58
                      ? undefined
                      : `${Math.min(72, ((PAD.left + hoverIdx * slotW + slotW / 2) / VIEW_W) * 100 + 2)}%`,
                  right:
                    hoverIdx > visLabels.length * 0.58
                      ? `${Math.min(72, (1 - (PAD.left + hoverIdx * slotW + slotW / 2) / VIEW_W) * 100 + 2)}%`
                      : undefined,
                }}
              >
                <div className="super-bar-tt-head">{visTooltips[hoverIdx]}</div>
                {activeSeries.map((s) => (
                  <div key={s.id} className="super-bar-tt-row">
                    <span className="super-bar-tt-name">
                      <span className="super-bar-dot" style={{ background: s.color }} />
                      {s.label}
                    </span>
                    <strong>{formatValue(Math.max(0, s.values[hoverIdx] ?? 0))}</strong>
                  </div>
                ))}
                {activeSeries.length > 1 && (
                  <div className="super-bar-tt-total">
                    <span>Tổng</span>
                    <strong>{formatValue(totals[hoverIdx] ?? 0)}</strong>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
