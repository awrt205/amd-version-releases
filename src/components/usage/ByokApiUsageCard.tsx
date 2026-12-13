import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Cpu, RefreshCw } from 'lucide-react';
import { useAppPreloadStore } from '../../stores/useAppPreloadStore';

interface ByokProviderUsageRow {
  providerId: string;
  providerLabel: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  cachedTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  avgLatencyMs: number;
  lastUsedAtMs: number;
}

interface ByokModelUsageRow {
  providerId: string;
  providerLabel: string;
  modelId: string;
  displayName: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  cachedTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  avgLatencyMs: number;
  lastUsedAtMs: number;
}

interface ByokProviderQuotaSnapshot {
  providerId: string;
  providerLabel: string;
  requestsLimit?: number | null;
  requestsRemaining?: number | null;
  requestsRemainingPct: number;
  requestsResetText?: string | null;
  tokensLimit?: number | null;
  tokensRemaining?: number | null;
  tokensRemainingPct: number;
  tokensResetText?: string | null;
  todayRequests: number;
  todayTokens: number;
  updatedAtMs: number;
}

interface ByokTokenUsageSummary {
  days: number | null;
  totalRequests: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalThinkingTokens: number;
  totalCachedTokens: number;
  totalTokens: number;
  totalEstimatedCostUsd: number;
  byProvider: ByokProviderUsageRow[];
  byModel: ByokModelUsageRow[];
  providerQuotas?: ByokProviderQuotaSnapshot[];
}

function formatCompactTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString('vi-VN');
}

function QuotaRing({ pct }: { pct: number }) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const r = 7;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped / 100);
  const stroke = clamped <= 15 ? '#f87171' : clamped <= 40 ? '#facc15' : '#4ade80';
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" style={{ transform: 'rotate(-90deg)', flexShrink: 0 }}>
      <circle cx="9" cy="9" r={r} fill="none" stroke="rgba(148,163,184,0.28)" strokeWidth="2" />
      <circle
        cx="9"
        cy="9"
        r={r}
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={c.toFixed(2)}
        strokeDashoffset={offset.toFixed(2)}
      />
    </svg>
  );
}

export function ByokApiUsageCard({ compact = false }: { compact?: boolean }) {
  const preloaded = useAppPreloadStore(
    (s) => s.byokTokenUsage as ByokTokenUsageSummary | null,
  );
  const setPreloaded = useAppPreloadStore((s) => s.setByokTokenUsage);

  const [days, setDays] = useState<number | null>(30);
  const [loading, setLoading] = useState<boolean>(false);
  const [data, setData] = useState<ByokTokenUsageSummary | null>(() => preloaded);

  useEffect(() => {
    if (days === 30 && preloaded) {
      setData(preloaded);
    }
  }, [days, preloaded]);

  const fetchUsage = useCallback(
    async (targetDays: number | null, silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await invoke<ByokTokenUsageSummary>('antigravity_get_byok_token_usage', {
          days: targetDays,
        });
        setData(res);
        if (targetDays === 30) setPreloaded(res);
      } catch {
        // Giữ dữ liệu hiện tại nếu không đọc được nhật ký
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [setPreloaded],
  );

  useEffect(() => {
    void fetchUsage(days, Boolean(data));
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchUsage(days, true);
      }
    }, 15_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, fetchUsage]);

  const quotas = data?.providerQuotas ?? [];

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        padding: compact ? '14px 16px' : '16px 18px',
        borderRadius: 14,
        background: 'var(--bg-card)',
        border: '1px solid var(--border)',
        marginTop: compact ? 12 : 16,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Cpu size={16} style={{ color: 'var(--primary)' }} />
          <div>
            <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
              Mức sử dụng &amp; Hạn mức API mở rộng (Groq / Gemini BYOK / OpenAI-Compatible)
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
              Theo dõi hạn mức còn lại theo thời gian thực và tổng token tiêu hao trực tiếp từ AMD+ Engine.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {(
            [
              [7, '7 ngày'],
              [30, '30 ngày'],
              [null, 'Tất cả'],
            ] as const
          ).map(([d, lbl]) => (
            <button
              key={lbl}
              type="button"
              className={`btn btn-sm ${days === d ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setDays(d)}
            >
              {lbl}
            </button>
          ))}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={loading}
            onClick={() => void fetchUsage(days, false)}
          >
            <RefreshCw size={13} className={loading ? 'spin' : ''} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {/* Live Rate-Limit Quotas (Groq / OpenAI-Compatible) — mirrors Gemini Quota tracking */}
      {quotas.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: 10,
          }}
        >
          {quotas.map((q) => (
            <div
              key={q.providerId}
              style={{
                padding: '11px 14px',
                borderRadius: 12,
                background: 'var(--bg-tertiary)',
                border: '1px solid var(--border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: 13,
                  fontWeight: 700,
                  color: 'var(--text-primary)',
                }}
              >
                <span>Mô hình {q.providerLabel}</span>
                {q.todayTokens > 0 && (
                  <span style={{ fontSize: 11.5, fontWeight: 500, color: 'var(--text-secondary)' }}>
                    Hôm nay: {q.todayRequests} lượt · {formatCompactTokens(q.todayTokens)} tok
                  </span>
                )}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  fontSize: 12.5,
                  color: 'var(--text-secondary)',
                }}
              >
                <div>
                  <div>Hạn mức ngày</div>
                  {q.requestsResetText && (
                    <div style={{ fontSize: 11, opacity: 0.78 }}>
                      Đặt lại sau {q.requestsResetText}
                    </div>
                  )}
                </div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-primary)', fontWeight: 600 }}>
                  <span>Còn {q.requestsRemainingPct}%</span>
                  <QuotaRing pct={q.requestsRemainingPct} />
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  fontSize: 12.5,
                  color: 'var(--text-secondary)',
                }}
              >
                <div>
                  <div>Hạn mức phút</div>
                  {q.tokensResetText && (
                    <div style={{ fontSize: 11, opacity: 0.78 }}>
                      Đặt lại sau {q.tokensResetText}
                    </div>
                  )}
                </div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-primary)', fontWeight: 600 }}>
                  <span>Còn {q.tokensRemainingPct}%</span>
                  <QuotaRing pct={q.tokensRemainingPct} />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {!data || data.totalRequests === 0 ? (
        <div
          style={{
            padding: '14px 16px',
            borderRadius: 10,
            background: 'var(--bg-tertiary)',
            border: '1px dashed var(--border)',
            fontSize: 12.5,
            color: 'var(--text-secondary)',
          }}
        >
          Chưa có lượt gọi nào qua Khóa API mở rộng (Groq / Gemini BYOK / OpenAI-Compatible) trong
          khoảng thời gian đã chọn. Sau khi nhập khóa API trực tiếp trong Antigravity → Cài đặt → Mô
          hình → Khóa API và trò chuyện, hạn mức và số token tiêu hao sẽ tự động cập nhật tại đây.
        </div>
      ) : (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: 10,
            }}
          >
            {[
              {
                label: 'Tổng Token',
                val: formatCompactTokens(data.totalTokens),
                sub: `${data.totalRequests.toLocaleString('vi-VN')} lượt gọi`,
              },
              {
                label: 'Đầu vào (Input)',
                val: formatCompactTokens(data.totalInputTokens),
                sub:
                  data.totalCachedTokens > 0
                    ? `Cache: ${formatCompactTokens(data.totalCachedTokens)}`
                    : 'Prompt tokens',
              },
              {
                label: 'Đầu ra (Output)',
                val: formatCompactTokens(data.totalOutputTokens),
                sub:
                  data.totalThinkingTokens > 0
                    ? `Thinking: ${formatCompactTokens(data.totalThinkingTokens)}`
                    : 'Completion tokens',
              },
              {
                label: 'Chi phí ước tính',
                val: `$${data.totalEstimatedCostUsd.toFixed(4)}`,
                sub: `${data.byProvider.length} nhà cung cấp · ${data.byModel.length} mô hình`,
              },
            ].map((kpi) => (
              <div
                key={kpi.label}
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'var(--bg-tertiary)',
                  border: '1px solid var(--border)',
                }}
              >
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{kpi.label}</div>
                <div
                  style={{
                    fontSize: 17,
                    fontWeight: 800,
                    color: 'var(--text-primary)',
                    marginTop: 2,
                  }}
                >
                  {kpi.val}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                  {kpi.sub}
                </div>
              </div>
            ))}
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: 12.5,
              }}
            >
              <thead>
                <tr
                  style={{
                    borderBottom: '1px solid var(--border)',
                    color: 'var(--text-secondary)',
                    textAlign: 'left',
                  }}
                >
                  <th style={{ padding: '7px 8px' }}>Nhà cung cấp</th>
                  <th style={{ padding: '7px 8px' }}>Mô hình</th>
                  <th style={{ padding: '7px 8px', textAlign: 'right' }}>Lượt</th>
                  <th style={{ padding: '7px 8px', textAlign: 'right' }}>Input</th>
                  <th style={{ padding: '7px 8px', textAlign: 'right' }}>Output</th>
                  <th style={{ padding: '7px 8px', textAlign: 'right' }}>Thinking</th>
                  <th style={{ padding: '7px 8px', textAlign: 'right' }}>Tổng Token</th>
                  <th style={{ padding: '7px 8px', textAlign: 'right' }}>Độ trễ TB</th>
                  <th style={{ padding: '7px 8px', textAlign: 'right' }}>Ước tính</th>
                </tr>
              </thead>
              <tbody>
                {data.byModel.map((row) => (
                  <tr
                    key={`${row.providerId}:${row.modelId}`}
                    style={{ borderBottom: '1px solid var(--border)' }}
                  >
                    <td style={{ padding: '7px 8px', fontWeight: 600 }}>{row.providerLabel}</td>
                    <td style={{ padding: '7px 8px' }} title={row.modelId}>
                      {row.displayName}
                    </td>
                    <td style={{ padding: '7px 8px', textAlign: 'right' }}>
                      {row.requests.toLocaleString('vi-VN')}
                    </td>
                    <td style={{ padding: '7px 8px', textAlign: 'right' }}>
                      {formatCompactTokens(row.inputTokens)}
                    </td>
                    <td style={{ padding: '7px 8px', textAlign: 'right' }}>
                      {formatCompactTokens(row.outputTokens)}
                    </td>
                    <td style={{ padding: '7px 8px', textAlign: 'right' }}>
                      {formatCompactTokens(row.thinkingTokens)}
                    </td>
                    <td style={{ padding: '7px 8px', textAlign: 'right', fontWeight: 700 }}>
                      {formatCompactTokens(row.totalTokens)}
                    </td>
                    <td style={{ padding: '7px 8px', textAlign: 'right' }}>
                      {row.avgLatencyMs > 0 ? `${(row.avgLatencyMs / 1000).toFixed(2)}s` : '—'}
                    </td>
                    <td style={{ padding: '7px 8px', textAlign: 'right' }}>
                      ${row.estimatedCostUsd.toFixed(4)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
