import { isPlatformAvailable } from './platform';

export type Page =
  | 'dashboard'
  | 'manual'
  | 'api-relay'
  | 'overview'
  | 'gemini-desktop'
  | 'antigravity-usage'
  | 'antigravity-call-details'
  | 'antigravity-ui-upgrade'
  | 'codex'
  | 'claude'
  | 'claude-cli'
  | 'free-claude'
  | 'codex-api-service'
  | 'zed'
  | 'github-copilot'
  | 'windsurf'
  | 'kiro'
  | 'cursor'
  | 'grok'
  | 'codebuddy'
  | 'codebuddy-cn'
  | 'qoder'
  | 'qoder-cn'
  | 'zcode'
  | 't3code'
  | 'trae'
  | 'trae-solo'
  | 'trae-cn'
  | 'trae-solo-cn'
  | 'workbuddy'
  | 'workbuddy_ai'
  | 'minimaxcode'
  | 'muse'
  | 'qwen'
  | 'codex-instances'
  | 'instances'
  | 'accounts'
  | 'wakeup'
  | 'verification'
  | 'proxy-management'
  | 'handoff-mesh'
  | 'skills-plugins'
  | 'jailbreaks'
  | '2fa'
  | 'activity-history'
  | 'system-logs'
  | 'storage-usage'
  | 'settings';

/** Pages that tray / floating-card restore may navigate to after main-window recreate. */
export const MAIN_WINDOW_NAVIGABLE_PAGES: readonly Page[] = [
  'dashboard',
  'manual',
  'api-relay',
  'overview',
  'gemini-desktop',
  'antigravity-usage',
  'antigravity-call-details',
  'antigravity-ui-upgrade',
  'codex',
  'claude',
  'claude-cli',
  'free-claude',
  'codex-api-service',
  'zed',
  'github-copilot',
  'windsurf',
  'kiro',
  'cursor',
  'grok',
  'codebuddy',
  'codebuddy-cn',
  'qoder',
  'qoder-cn',
  'zcode',
  't3code',
  'trae',
  'trae-solo',
  'trae-cn',
  'trae-solo-cn',
  'workbuddy',
  'workbuddy_ai',
  'minimaxcode',
  'muse',
  'qwen',
  'proxy-management',
  'handoff-mesh',
  'skills-plugins',
  'jailbreaks',
  '2fa',
  'activity-history',
  'system-logs',
  'storage-usage',
  'settings',
] as const;

export function isMainWindowNavigablePage(page: string): page is Page {
  return isPageAvailable(page) && (MAIN_WINDOW_NAVIGABLE_PAGES as readonly string[]).includes(page);
}

export function isPageAvailable(page: string): boolean {
  return page !== 'gemini-desktop' || isPlatformAvailable('gemini_desktop');
}
