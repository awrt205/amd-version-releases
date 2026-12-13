import { invoke } from '@tauri-apps/api/core';
import type {
  MuseAccount,
  MuseApiKeyRecord,
  MuseDashboardState,
  MuseEmployee,
  MuseEmployeeFile,
  MuseEmployeeSnapshot,
  MuseEmployeeSwap,
  MuseEmployeeTask,
  MuseExtendChain,
  MuseGatewaySettings,
  MuseGatewayStatus,
  MuseJob,
  MuseProxy,
  MuseStudioBounds,
  MuseStudioProject,
  MuseStudioRenderResult,
  MuseStudioStatus,
  MuseTaskTurn,
} from '../types/muse';

export const museService = {
  getDashboardState: () => invoke<MuseDashboardState>('muse_get_dashboard_state'),

  // Tab 1: Accounts, Proxies & Quota
  createProxy: (params: {
    label: string;
    scheme: string;
    host: string;
    port: number;
    username?: string | null;
    password?: string | null;
  }) => invoke<MuseProxy>('muse_create_proxy', params),
  deleteProxy: (proxyId: string) => invoke<boolean>('muse_delete_proxy', { proxyId }),
  testProxy: (proxyId: string) => invoke<MuseProxy>('muse_test_proxy', { proxyId }),

  createAccount: (params: {
    alias: string;
    proxyId?: string | null;
    cookiesRaw?: string | null;
    maxConcurrent?: number | null;
    tags?: string[] | null;
  }) => invoke<MuseAccount>('muse_create_account', params),
  updateAccountCookies: (accountId: string, cookiesRaw: string) =>
    invoke<MuseAccount>('muse_update_account_cookies', { accountId, cookiesRaw }),
  updateAccountSettings: (params: {
    accountId: string;
    alias?: string | null;
    proxyId?: string | null;
    maxConcurrent?: number | null;
    mediaWhenStaffed?: boolean | null;
    paused?: boolean | null;
    tags?: string[] | null;
  }) => invoke<MuseAccount>('muse_update_account_settings', params),
  deleteAccount: (accountId: string) => invoke<boolean>('muse_delete_account', { accountId }),
  checkAccount: (accountId: string, wake = true) =>
    invoke<MuseAccount>('muse_check_account', { accountId, wake }),
  openLoginWindow: (
    accountId: string,
    takeover = false,
    bounds?: { x: number; y: number; width: number; height: number },
  ) =>
    invoke<string>('muse_open_login_window', {
      accountId,
      takeover,
      bounds: bounds ?? null,
    }),
  setBrowserBounds: (
    accountId: string,
    bounds: { x: number; y: number; width: number; height: number },
    visible = true,
  ) => invoke<boolean>('muse_browser_set_bounds', { accountId, bounds, visible }),
  hideAllBrowserTabs: () => invoke<boolean>('muse_browser_hide_all'),
  closeBrowserTab: (accountId: string) =>
    invoke<boolean>('muse_browser_close_tab', { accountId }),
  navigateBrowserTab: (accountId: string, action: 'reload' | 'back' | 'forward' | 'home') =>
    invoke<boolean>('muse_browser_navigate', { accountId, action }),
  syncLoginCookies: (accountId: string) =>
    invoke<MuseAccount>('muse_sync_login_cookies', { accountId }),
  parseAndSaveQuota: (accountId: string, dialogText: string) =>
    invoke<MuseAccount>('muse_parse_and_save_quota', { accountId, dialogText }),
  resetCircuitBreaker: () => invoke<boolean>('muse_reset_circuit_breaker'),

  // Tab 2: Studio, Queue, Extend Chains, Batch & Library
  submitJob: (params: {
    kind: string;
    prompt: string;
    accountId?: string | null;
    conversationId?: string | null;
    idempotencyKey?: string | null;
    referencePaths?: string[] | null;
  }) => invoke<MuseJob>('muse_submit_job', params),
  submitBatch: (params: {
    kind: string;
    prompts: string[];
    accountId?: string | null;
    batchName?: string | null;
  }) => invoke<MuseJob[]>('muse_submit_batch', params),
  cancelJob: (jobId: string) => invoke<boolean>('muse_cancel_job', { jobId }),
  clearStudioChat: (accountId?: string | null) =>
    invoke<number>('muse_clear_studio_chat', { accountId: accountId ?? null }),
  retryJob: (jobId: string) => invoke<MuseJob>('muse_retry_job', { jobId }),
  startExtendChain: (params: {
    sourceAssetId: string;
    mode: 'auto' | 'directive';
    directive?: string | null;
    targetSteps: number;
  }) => invoke<MuseExtendChain>('muse_start_extend_chain', params),
  toggleAssetFavorite: (assetId: string, favorite: boolean) =>
    invoke<boolean>('muse_toggle_asset_favorite', { assetId, favorite }),
  deleteAsset: (assetId: string) => invoke<boolean>('muse_delete_asset', { assetId }),
  rescanLibrary: () =>
    invoke<{ available: number; missing: number }>('muse_rescan_library'),
  syncRemoteMedia: (accountId?: string | null) =>
    invoke<{
      accountsChecked: number;
      importedCount: number;
      skippedExisting: number;
      errors: string[];
    }>('muse_sync_remote_media', { accountId: accountId ?? null }),
  openAssetFolder: (assetId: string) => invoke<boolean>('muse_open_asset_folder', { assetId }),

  // Tab 3: AI Employees, CAS Snapshots, ZIP, 7-Step Swap & V-0001 Tasks
  createEmployee: (params: {
    handle: string;
    name: string;
    role: string;
    accountId?: string | null;
    autoSwap?: boolean;
  }) => invoke<MuseEmployee>('muse_create_employee', params),
  deleteEmployee: (employeeId: string) =>
    invoke<boolean>('muse_delete_employee', { employeeId }),
  listEmployeeFiles: (employeeId: string) =>
    invoke<MuseEmployeeFile[]>('muse_list_employee_files', { employeeId }),
  readEmployeeFile: (employeeId: string, path: string) =>
    invoke<{ path: string; content: string; sha256: string }>('muse_read_employee_file', {
      employeeId,
      path,
    }),
  writeEmployeeFile: (
    employeeId: string,
    path: string,
    content: string,
    expectedBaseSha256?: string | null,
  ) =>
    invoke<MuseEmployeeFile>('muse_write_employee_file', {
      employeeId,
      path,
      content,
      expectedBaseSha256: expectedBaseSha256 ?? null,
    }),
  listEmployeeSnapshots: (employeeId: string) =>
    invoke<MuseEmployeeSnapshot[]>('muse_list_employee_snapshots', { employeeId }),
  createEmployeeSnapshot: (employeeId: string, note?: string | null) =>
    invoke<MuseEmployeeSnapshot>('muse_create_employee_snapshot', { employeeId, note: note ?? null }),
  restoreEmployeeSnapshot: (employeeId: string, snapshotId: string) =>
    invoke<number>('muse_restore_employee_snapshot', { employeeId, snapshotId }),
  runEmployeeSwap: (employeeId: string, toAccountId: string, mode: 'merge' | 'clean' = 'merge') =>
    invoke<MuseEmployeeSwap>('muse_run_employee_swap', { employeeId, toAccountId, mode }),
  listEmployeeSwaps: (employeeId: string) =>
    invoke<MuseEmployeeSwap[]>('muse_list_employee_swaps', { employeeId }),
  exportEmployeeZip: (employeeId: string, destPath: string) =>
    invoke<string>('muse_export_employee_zip', { employeeId, destPath }),
  importEmployeeZip: (zipPath: string) =>
    invoke<MuseEmployee>('muse_import_employee_zip', { zipPath }),
  createEmployeeTask: (employeeRef: string, title: string, instructions: string) =>
    invoke<MuseEmployeeTask>('muse_create_employee_task', { employeeRef, title, instructions }),
  replyEmployeeTask: (taskCode: string, message: string) =>
    invoke<MuseEmployeeTask>('muse_reply_employee_task', { taskCode, message }),
  listTaskTurns: (taskCode: string) =>
    invoke<MuseTaskTurn[]>('muse_list_task_turns', { taskCode }),

  // Tab 4: API & MCP Gateway
  startGateway: (settings: MuseGatewaySettings) =>
    invoke<MuseGatewayStatus>('muse_start_gateway', { settings }),
  stopGateway: () => invoke<MuseGatewayStatus>('muse_stop_gateway'),
  generatePairingCode: () =>
    invoke<{ code: string; expiresAtMs: number }>('muse_generate_pairing_code'),
  createApiKey: (name: string, scope: 'read' | 'generate' | 'staff') =>
    invoke<{ record: MuseApiKeyRecord; plaintextKey: string }>('muse_create_api_key', {
      name,
      scope,
    }),
  revokeApiKey: (keyId: string) => invoke<boolean>('muse_revoke_api_key', { keyId }),

  // Tab Studio: AMD+ Studio (trình dựng video nhúng trực tiếp trong cửa sổ chính AMD+.exe)
  studioStatus: () => invoke<MuseStudioStatus>('muse_studio_status'),
  studioListProjects: () => invoke<MuseStudioProject[]>('muse_studio_list_projects'),
  studioOpen: (projectPath?: string | null, bounds?: MuseStudioBounds | null) =>
    invoke<MuseStudioStatus>('muse_studio_open', {
      projectPath: projectPath ?? null,
      bounds: bounds ?? null,
    }),
  studioSetBounds: (bounds: MuseStudioBounds, visible = true) =>
    invoke<boolean>('muse_studio_set_bounds', { bounds, visible }),
  studioHide: () => invoke<boolean>('muse_studio_hide'),
  studioClose: () => invoke<MuseStudioStatus>('muse_studio_close'),
  studioNewProjectFromAssets: (assetIds: string[], name?: string | null) =>
    invoke<MuseStudioProject>('muse_studio_new_project_from_assets', {
      assetIds,
      name: name ?? null,
    }),
  studioFrame: (projectPath: string, atSeconds?: number | null) =>
    invoke<string>('muse_studio_frame', { projectPath, atSeconds: atSeconds ?? null }),
  studioRender: (projectPath: string, format: 'mp4' | 'mov' | 'webm' = 'mp4') =>
    invoke<MuseStudioRenderResult>('muse_studio_render', {
      projectPath,
      format,
      template: null,
    }),
};
