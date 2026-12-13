import type { Page } from '../types/navigation';
import { useAppPreloadStore } from '../stores/useAppPreloadStore';

type ChunkLoader = () => Promise<unknown>;

const PAGE_CHUNK_LOADERS: Partial<Record<Page, ChunkLoader>> = {
  dashboard: () => import('../pages/DashboardPage'),
  'api-relay': () => import('../pages/ApiKeyFunPage'),
  overview: () => import('../pages/AccountsPage'),
  'gemini-desktop': () => import('../pages/GeminiDesktopPage'),
  'antigravity-usage': () => import('../pages/AntigravityTokenUsagePage'),
  'antigravity-call-details': () => import('../pages/AntigravityCallDetailsPage'),
  'antigravity-ui-upgrade': () => import('../pages/AntigravityUiUpgradePage'),
  codex: () => import('../pages/CodexAccountsPage'),
  'codex-api-service': () => import('../pages/CodexApiServicePage'),
  claude: () => import('../pages/ClaudeAccountsPage'),
  'claude-cli': () => import('../pages/ClaudeAccountsPage'),
  'free-claude': () => import('../pages/FreeClaudePage'),
  muse: () => import('../pages/MusePage'),
  qwen: () => import('../pages/QwenPage'),
  'github-copilot': () => import('../pages/GitHubCopilotAccountsPage'),
  windsurf: () => import('../pages/WindsurfAccountsPage'),
  kiro: () => import('../pages/KiroAccountsPage'),
  cursor: () => import('../pages/CursorAccountsPage'),
  grok: () => import('../pages/GrokAccountsPage'),
  codebuddy: () => import('../pages/CodebuddyAccountsPage'),
  'codebuddy-cn': () => import('../pages/CodebuddyCnAccountsPage'),
  qoder: () => import('../pages/QoderAccountsPage'),
  'qoder-cn': () => import('../pages/QoderCnAccountsPage'),
  zcode: () => import('../pages/ZcodeAccountsPage'),
  t3code: () => import('../pages/T3codeAccountsPage'),
  trae: () => import('../pages/TraeAccountsPage'),
  'trae-solo': () => import('../pages/TraeAccountsPage'),
  'trae-cn': () => import('../pages/TraeAccountsPage'),
  'trae-solo-cn': () => import('../pages/TraeAccountsPage'),
  workbuddy: () => import('../pages/WorkbuddyAccountsPage'),
  workbuddy_ai: () => import('../pages/WorkbuddyAiAccountsPage'),
  minimaxcode: () => import('../pages/MinimaxCodeAccountsPage'),
  zed: () => import('../pages/ZedAccountsPage'),
  instances: () => import('../pages/InstancesPage'),
  wakeup: () => import('../pages/WakeupTasksPage'),
  verification: () => import('../pages/WakeupVerificationPage'),
  'proxy-management': () => import('../pages/ProxyManagementPage'),
  'handoff-mesh': () => import('../pages/HandoffMeshPage'),
  'skills-plugins': () => import('../pages/SkillsPluginsPage'),
  jailbreaks: () => import('../pages/JailbreaksPage'),
  '2fa': () => import('../pages/TwoFactorAuthPage'),
  manual: () => import('../pages/ManualPage'),
  settings: () => import('../pages/SettingsPage'),
  'activity-history': () => import('../pages/ActivityHistoryPage'),
  'system-logs': () => import('../pages/SystemLogsPage'),
  'storage-usage': () => import('../pages/StorageUsagePage'),
};

const CORE_PRELOAD_PAGES: Page[] = [
  'dashboard',
  'overview',
  'antigravity-ui-upgrade',
  'handoff-mesh',
  'antigravity-usage',
  'skills-plugins',
  'settings',
  'codex',
  'claude',
  'free-claude',
];

const preloadedChunkPromises = new Map<Page, Promise<unknown>>();
let idlePreloadStarted = false;

export function preloadPageChunk(page: Page): Promise<unknown> {
  const existing = preloadedChunkPromises.get(page);
  if (existing) {
    return existing;
  }
  const loader = PAGE_CHUNK_LOADERS[page];
  if (!loader) {
    return Promise.resolve();
  }
  const task = loader().catch(() => undefined);
  preloadedChunkPromises.set(page, task);
  return task;
}

export function preloadPageIntent(page: Page): void {
  void preloadPageChunk(page);
  void useAppPreloadStore.getState().preloadForPage(page);
}

/**
 * Memory-conscious idle chunk preloader: only preloads core frequently visited pages
 * (instead of eagerly loading all 39 page bundles into V8 heap on startup). All other
 * pages still preload instantaneously on hover via `preloadPageIntent`.
 */
export function preloadAllPageChunksInIdle(): void {
  if (idlePreloadStarted || typeof window === 'undefined') {
    return;
  }
  idlePreloadStarted = true;

  const queue: Page[] = [...CORE_PRELOAD_PAGES];
  let cursor = 0;

  const runBatch = () => {
    const slice = queue.slice(cursor, cursor + 3);
    cursor += 3;
    for (const page of slice) {
      void preloadPageChunk(page);
    }
    if (cursor < queue.length) {
      scheduleNext();
    }
  };

  const scheduleNext = () => {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(() => runBatch(), { timeout: 1500 });
    } else {
      window.setTimeout(runBatch, 180);
    }
  };

  window.setTimeout(runBatch, 220);
}
