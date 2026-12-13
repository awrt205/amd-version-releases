import { invoke } from '@tauri-apps/api/core';

export interface FootprintChild {
  name: string;
  bytes: number;
}

export type FootprintKind = 'app' | 'data' | 'cache' | 'log' | 'component';

export interface FootprintItem {
  id: string;
  label: string;
  description: string;
  kind: FootprintKind;
  path: string | null;
  exists: boolean;
  bytes: number;
  fileCount: number;
  incomplete: boolean;
  cleanable: boolean;
  children: FootprintChild[];
}

export interface FootprintReport {
  scannedAtMs: number;
  totalBytes: number;
  diskAvailableBytes: number | null;
  diskTotalBytes: number | null;
  incomplete: boolean;
  items: FootprintItem[];
}

export function scanAppFootprint(): Promise<FootprintReport> {
  return invoke('app_footprint_scan');
}

export function openFootprintItem(id: string): Promise<void> {
  return invoke('app_footprint_open', { id });
}

export function clearFootprintItem(id: string): Promise<number> {
  return invoke('app_footprint_clear', { id });
}

export function formatBytes(bytes: number | null | undefined): string {
  const value = Number(bytes ?? 0);
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let index = 0;
  let current = value;
  while (current >= 1024 && index < units.length - 1) {
    current /= 1024;
    index += 1;
  }
  return `${current >= 100 || index === 0 ? Math.round(current) : current.toFixed(current >= 10 ? 1 : 2)} ${units[index]}`;
}
