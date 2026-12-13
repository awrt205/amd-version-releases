/** Token 紧凑显示，与 CC Switch formatTokensShort 一致：中日文用万/亿，其他语言用 K/M/B。 */

export function formatSessionUsageCount(value: number): string {
  return Math.max(0, value || 0).toLocaleString("vi-VN");
}

export function formatSessionUsageTokensShort(
  value: number,
  _lang: string,
  compactDecimals: 1 | 2 = 1,
): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  const decimals = compactDecimals;
  if (value >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (value >= 1e3) return `${(value / 1e3).toFixed(decimals)}K`;
  return value.toLocaleString("vi-VN");
}

export function formatSessionUsageCostUsd(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value <= 0) {
    return "$0.0000";
  }
  return `$${value.toFixed(4)}`;
}

export const SESSION_USAGE_SUMMARY_PENDING = "—";

export type SessionUsageSummaryLoadState =
  | "scanning"
  | "updating"
  | "ready"
  | "failed";

export type SessionUsageSummaryStatus = "scanning" | "updating" | null;

export function hasTrustedSessionUsageCache(
  report?: { lastSyncedAt?: number | null } | null,
): boolean {
  return (
    typeof report?.lastSyncedAt === "number" &&
    Number.isFinite(report.lastSyncedAt) &&
    report.lastSyncedAt > 0
  );
}

export function resolveSessionUsageSummaryStatus(
  loadState: SessionUsageSummaryLoadState,
  hasTrustedCache: boolean,
): SessionUsageSummaryStatus {
  if (loadState === "scanning" && !hasTrustedCache) return "scanning";
  if (loadState === "updating" && hasTrustedCache) return "updating";
  return null;
}
