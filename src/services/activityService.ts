import { invoke } from '@tauri-apps/api/core';

export const ACTIVITY_APPENDED_EVENT = 'activity-log-appended';

export type ActivityStatus = 'success' | 'failed' | 'info';

export interface ActivityEntry {
  id: string;
  ts: number;
  category: string;
  action: string;
  platform?: string;
  target?: string;
  status: ActivityStatus | string;
  detail?: string;
  source?: string;
  durationMs?: number;
}

export interface ActivityQuery {
  from?: number | null;
  to?: number | null;
  category?: string | null;
  status?: string | null;
  platform?: string | null;
  search?: string | null;
  offset?: number;
  limit?: number;
}

export interface ActivityPage {
  items: ActivityEntry[];
  total: number;
  hasMore: boolean;
}

export interface ActivityStats {
  today: number;
  last7Days: number;
  failed7Days: number;
  install7Days: number;
  totalFiles: number;
  totalBytes: number;
  byCategory: Array<[string, number]>;
  byPlatform: Array<[string, number]>;
  directory: string;
}

export function listActivity(query: ActivityQuery): Promise<ActivityPage> {
  return invoke('activity_list', { query });
}

export function getActivityStats(): Promise<ActivityStats> {
  return invoke('activity_stats');
}

export function clearActivity(before?: number | null): Promise<number> {
  return invoke('activity_clear', { before: before ?? null });
}

export function exportActivity(path: string, query: ActivityQuery): Promise<number> {
  return invoke('activity_export', { path, query });
}

export function openActivityDirectory(): Promise<void> {
  return invoke('activity_open_directory');
}

/** Ghi một hoạt động có ngữ cảnh rõ ràng từ giao diện (lỗi được bỏ qua để không ảnh hưởng luồng chính). */
export function recordActivity(entry: {
  category: string;
  action: string;
  status?: ActivityStatus;
  platform?: string;
  target?: string;
  detail?: string;
}): void {
  void invoke('activity_record', {
    category: entry.category,
    action: entry.action,
    status: entry.status ?? 'info',
    platform: entry.platform ?? null,
    target: entry.target ?? null,
    detail: entry.detail ?? null,
  }).catch(() => undefined);
}
