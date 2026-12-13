export type MuseQuotaTier =
  | 'ok'
  | 'low'
  | 'additional'
  | 'weekly_full'
  | 'exhausted'
  | 'unknown';

export interface MuseQuota {
  plan?: string | null;
  weeklyUsedPercent?: number | null;
  weeklyResetsOn?: string | null;
  weeklyResetAtMs?: number | null;
  additionalUsedPercent?: number | null;
  additionalRemainingLabel?: string | null;
  additionalRemainingApprox?: number | null;
  additionalExpiryLabel?: string | null;
  tier?: MuseQuotaTier | null;
  readAtMs?: number | null;
  lastError?: string | null;
}

export interface MuseProxy {
  id: string;
  label: string;
  scheme: 'http' | 'https' | 'socks5' | string;
  host: string;
  port: number;
  username?: string | null;
  hasAuth: boolean;
  health: 'unknown' | 'ok' | 'error' | string;
  exitIpMasked?: string | null;
  country?: string | null;
  latencyMs?: number | null;
  lastTestedAtMs?: number | null;
  lastError?: string | null;
  createdAtMs: number;
}

export interface MuseAccount {
  id: string;
  alias: string;
  avatar: number;
  state: string;
  stateNote?: string | null;
  stateUntilMs?: number | null;
  proxyId?: string | null;
  vmId?: string | null;
  endpointUrl?: string | null;
  vmState?: string | null;
  httpHealth: 'healthy' | 'degraded' | 'down' | string;
  hasCookies: boolean;
  quota: MuseQuota;
  todayCount: number;
  maxConcurrent: number;
  runningJobs: number;
  execMode: string;
  mediaWhenStaffed: boolean;
  employeeId?: string | null;
  tags: string[];
  lastActiveAtMs?: number | null;
  createdAtMs: number;
}

export interface MuseJob {
  id: string;
  kind: 'image' | 'video' | 'chat' | 'video_extend' | string;
  prompt: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'needs_review' | string;
  accountId?: string | null;
  accountAlias?: string | null;
  conversationId?: string | null;
  museSessionId?: string | null;
  idempotencyKey?: string | null;
  batchId?: string | null;
  batchName?: string | null;
  extendChainId?: string | null;
  stepIndex?: number | null;
  responseText?: string | null;
  errorMessage?: string | null;
  assetIds: string[];
  referencePaths: string[];
  createdAtMs: number;
  startedAtMs?: number | null;
  finishedAtMs?: number | null;
}

/** Muse › Studio (AMD+ Studio). */
export interface MuseStudioBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MuseStudioStatus {
  editorRunning: boolean;
  editorProject?: string | null;
  rendering: boolean;
}

export interface MuseStudioProject {
  path: string;
  name: string;
  sizeBytes: number;
  modifiedAtMs: number;
}

export interface MuseStudioRenderResult {
  outputPath: string;
  assetId?: string | null;
}

export interface MuseAsset {
  id: string;
  jobId: string;
  accountId?: string | null;
  conversationId?: string | null;
  extendChainId?: string | null;
  kind: 'image' | 'video' | 'file' | string;
  filename: string;
  mimeType: string;
  localPath: string;
  sizeBytes: number;
  durationMs?: number | null;
  missing?: boolean;
  favorite: boolean;
  createdAtMs: number;
}

export interface MuseExtendChain {
  id: string;
  sourceAssetId: string;
  boundAccountId: string;
  conversationId: string;
  mode: 'auto' | 'directive' | string;
  directive?: string | null;
  targetSteps: number;
  completedSteps: number;
  status: string;
  assetIds: string[];
  lastError?: string | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MuseEmployee {
  id: string;
  handle: string;
  name: string;
  role: string;
  accountId?: string | null;
  accountAlias?: string | null;
  autoSwap: boolean;
  filesCount: number;
  snapshotsCount: number;
  lastSyncedAtMs?: number | null;
  createdAtMs: number;
}

export interface MuseEmployeeFile {
  path: string;
  sha256: string;
  sizeBytes: number;
  updatedAtMs: number;
  readonlyConfig: boolean;
}

export interface MuseEmployeeSnapshot {
  id: string;
  employeeId: string;
  kind: string;
  note: string;
  filesCount: number;
  totalBytes: number;
  createdAtMs: number;
}

export interface MuseEmployeeSwap {
  id: string;
  employeeId: string;
  fromAccountId?: string | null;
  toAccountId: string;
  mode: 'merge' | 'clean' | string;
  status: string;
  currentStep: number;
  stepLabel: string;
  targetBackupSnapshotId?: string | null;
  filesWritten: number;
  filesDeleted: number;
  errorMessage?: string | null;
  createdAtMs: number;
  finishedAtMs?: number | null;
}

export interface MuseEmployeeTask {
  code: string;
  employeeId: string;
  employeeHandle: string;
  title: string;
  status: string;
  accountId?: string | null;
  museSessionId?: string | null;
  carried: boolean;
  turnsCount: number;
  lastReply?: string | null;
  lastError?: string | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MuseTaskTurn {
  id: number;
  taskCode: string;
  role: string;
  content: string;
  assetIds: string[];
  createdAtMs: number;
}

export interface MuseApiKeyRecord {
  id: string;
  name: string;
  keyPrefix: string;
  scope: 'read' | 'generate' | 'staff' | string;
  revoked: boolean;
  lastUsedAtMs?: number | null;
  createdAtMs: number;
}

export interface MuseGatewaySettings {
  enabled: boolean;
  port: number;
  accessMode: 'local' | 'lan' | string;
  globalConcurrency: number;
  perAccountConcurrency: number;
  extendMaxSteps: number;
  libraryDir: string;
  ingressProvider: string;
}

export interface MuseGatewayStatus {
  running: boolean;
  bindAddr: string;
  baseUrl: string;
  mcpUrl: string;
  oauthDiscoveryUrl: string;
  activePairingCode?: string | null;
  pairingExpiresAtMs?: number | null;
  ingressProvider: string;
  settings: MuseGatewaySettings;
}

export interface MuseDashboardState {
  accounts: MuseAccount[];
  proxies: MuseProxy[];
  jobs: MuseJob[];
  assets: MuseAsset[];
  extendChains: MuseExtendChain[];
  employees: MuseEmployee[];
  tasks: MuseEmployeeTask[];
  apiKeys: MuseApiKeyRecord[];
  gateway: MuseGatewayStatus;
  circuitBreakerOpen: boolean;
}
