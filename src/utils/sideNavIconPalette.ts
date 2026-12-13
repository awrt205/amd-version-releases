import type { PlatformId } from '../types/platform';

/**
 * Bảng màu ô icon vuông của thanh bên.
 * - Nền tảng AI: nền sáng pha màu thương hiệu để logo gốc (nhiều màu) vẫn rõ nét.
 * - Tiện ích / Hệ thống: gradient đậm + icon trắng.
 */
export interface SideNavTilePalette {
  /** Nền ô (CSS background). */
  background: string;
  /** Màu viền/ánh sáng nhấn khi đang chọn. */
  accent: string;
  /** `light`: logo màu trên nền sáng; `solid`: icon trắng trên nền đậm. */
  tone: 'light' | 'solid';
}

function light(from: string, to: string, accent: string): SideNavTilePalette {
  return { background: `linear-gradient(140deg, ${from} 0%, ${to} 100%)`, accent, tone: 'light' };
}

function solid(from: string, to: string, accent = from): SideNavTilePalette {
  return { background: `linear-gradient(140deg, ${from} 0%, ${to} 100%)`, accent, tone: 'solid' };
}

const PLATFORM_PALETTE: Record<PlatformId, SideNavTilePalette> = {
  antigravity: light('#eef2ff', '#dbeafe', '#6366f1'),
  antigravity_ide: light('#ede9fe', '#dbeafe', '#7c3aed'),
  gemini_desktop: light('#e0f2fe', '#fce7f3', '#8b5cf6'),
  codex: light('#f8fafc', '#e2e8f0', '#0f172a'),
  codex_api_service: light('#ecfdf5', '#e2e8f0', '#10b981'),
  claude_manager: light('#fff7ed', '#fde4d3', '#d97757'),
  free_claude: light('#fff7ed', '#fef3c7', '#ea580c'),
  zed: light('#eff6ff', '#e0e7ff', '#2563eb'),
  'github-copilot': light('#f1f5f9', '#e2e8f0', '#334155'),
  windsurf: light('#ecfeff', '#ccfbf1', '#0d9488'),
  kiro: light('#f5f3ff', '#ede9fe', '#7c3aed'),
  cursor: light('#f8fafc', '#e5e7eb', '#111827'),
  grok: light('#f8fafc', '#e5e7eb', '#111827'),
  codebuddy: light('#eef2ff', '#e0f2fe', '#4f46e5'),
  codebuddy_cn: light('#eef2ff', '#e0f2fe', '#4f46e5'),
  qoder: light('#ecfdf5', '#d1fae5', '#059669'),
  qoder_cn: light('#ecfdf5', '#d1fae5', '#059669'),
  zcode: light('#eff6ff', '#dbeafe', '#1d4ed8'),
  t3code: light('#fdf4ff', '#f3e8ff', '#a21caf'),
  trae: light('#fef2f2', '#fee2e2', '#dc2626'),
  trae_solo: light('#fef2f2', '#ffe4e6', '#e11d48'),
  trae_cn: light('#fef2f2', '#fee2e2', '#dc2626'),
  trae_solo_cn: light('#fef2f2', '#ffe4e6', '#e11d48'),
  workbuddy: light('#f0f9ff', '#e0f2fe', '#0284c7'),
  workbuddy_ai: light('#f0f9ff', '#e0f2fe', '#0284c7'),
  minimaxcode: light('#fff1f2', '#ffe4e6', '#e11d48'),
  muse: light('#fdf2f8', '#fce7f3', '#db2777'),
  qwen: light('#f5f3ff', '#e0e7ff', '#6d28d9'),
};

export const API_RELAY_TILE_PALETTE: SideNavTilePalette = light('#fffbeb', '#fef3c7', '#d97706');
export const MORE_TILE_PALETTE: SideNavTilePalette = solid('#64748b', '#475569');

export type SideNavToolKey =
  | 'dashboard'
  | 'handoff-mesh'
  | 'skills-plugins'
  | 'jailbreaks'
  | 'proxy-management'
  | '2fa'
  | 'activity-history'
  | 'system-logs'
  | 'storage-usage'
  | 'settings'
  | 'update';

export const TOOL_TILE_PALETTE: Record<SideNavToolKey, SideNavTilePalette> = {
  dashboard: solid('#3b82f6', '#2563eb'),
  'handoff-mesh': solid('#8b5cf6', '#6d28d9'),
  'skills-plugins': solid('#f59e0b', '#ea580c'),
  jailbreaks: solid('#f43f5e', '#be123c'),
  'proxy-management': solid('#10b981', '#047857'),
  '2fa': solid('#eab308', '#ca8a04'),
  'activity-history': solid('#6366f1', '#4338ca'),
  'system-logs': solid('#14b8a6', '#0f766e'),
  'storage-usage': solid('#0ea5e9', '#0369a1'),
  settings: solid('#64748b', '#334155'),
  update: solid('#22c55e', '#15803d'),
};

const FALLBACK_PLATFORM_PALETTE = light('#f8fafc', '#e2e8f0', '#64748b');

export function getPlatformTilePalette(platformId: PlatformId | null | undefined): SideNavTilePalette {
  if (!platformId) return FALLBACK_PLATFORM_PALETTE;
  return PLATFORM_PALETTE[platformId] ?? FALLBACK_PLATFORM_PALETTE;
}
