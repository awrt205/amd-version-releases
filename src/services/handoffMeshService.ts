import { invoke } from '@tauri-apps/api/core';
import { type UnlistenFn } from '@tauri-apps/api/event';
import { listenSafely, subscribeTauriEvent } from '../utils/tauriEventListener';

export interface HandoffMeshSettings {
  watchdogEnabled: boolean;
  contextThresholdPercent: number;
  quotaThresholdPercent: number;
  pollIntervalSecs: number;
  compressionMode: 'hybrid' | 'local_only' | string;
  useLocalCodexApiService: boolean;
  llmEndpoint: string;
  llmModel: string;
  llmApiKey: string;
  syncWorkspaceFile: boolean;
  autoGitExclude: boolean;
}

export interface LiveSessionInfo {
  appKind: string;
  sessionId: string;
  title: string;
  workspacePath: string;
  workspaceName: string;
  model: string;
  latestContextTokens: number;
  contextLimitTokens: number;
  contextPercent: number;
  remainingQuotaPercent: number | null;
  turnCount: number;
  status: 'running' | 'idle' | string;
  health: 'ok' | 'warning' | 'critical' | string;
  lastActiveAtMs: number;
}

export interface HandoffSnapshot {
  id: string;
  workspaceKey: string;
  workspacePath: string;
  sourceApp: string;
  sourceSessionId: string | null;
  triggerReason: string;
  sourceContextTokens: number;
  sourceContextLimit: number;
  sourceContextPercent: number;
  compressedTokensEst: number;
  compressionMode: string;
  goal: string;
  completedWork: string[];
  keyFindings: string;
  nextSteps: string[];
  activeFiles: string[];
  gitBranch: string | null;
  gitStatusSummary: string;
  markdownCapsule: string;
  status: 'pending' | 'claimed' | 'archived' | string;
  claimedByApp: string | null;
  claimedAt: number | null;
  createdAt: number;
}

export interface MeshAgent {
  agentId: string;
  workspaceKey: string;
  workspacePath: string;
  appKind: string;
  role: string;
  status: string;
  contextPercent: number | null;
  lastHeartbeatAt: number;
}

export interface MeshArtifact {
  id: string;
  workspaceKey: string;
  workspacePath: string;
  authorApp: string;
  kind: string;
  title: string;
  contentMd: string;
  fileRefs: string[];
  tokensEst: number;
  createdAt: number;
}

export interface MeshTask {
  id: string;
  workspaceKey: string;
  workspacePath: string;
  fromApp: string;
  targetApp: string;
  title: string;
  instructions: string;
  artifactIds: string[];
  handoffId: string | null;
  priority: string;
  status: 'pending' | 'claimed' | 'in_progress' | 'completed' | 'failed' | string;
  claimedByApp: string | null;
  resultSummary: string | null;
  modifiedFiles: string[];
  createdAt: number;
  updatedAt: number;
}

export interface MeshFileLock {
  workspaceKey: string;
  workspacePath: string;
  filePath: string;
  ownerApp: string;
  ownerRole: string;
  acquiredAt: number;
  expiresAt: number;
}

export interface McpBridgeTargetStatus {
  id: string;
  name: string;
  detectedOnDisk: boolean;
  mcpConfigured: boolean;
  skillInstalled: boolean;
  configPath: string;
  skillPath: string | null;
  configFormat: 'json' | 'toml' | string;
}

export interface McpBridgeOverview {
  cliInstalled: boolean;
  cliPath: string | null;
  hostReady: boolean;
  targets: McpBridgeTargetStatus[];
}

export interface AiToolInstallStatus {
  id: string;
  name: string;
  cliName: string | null;
  cliInstalled: boolean;
  cliPath: string | null;
  ideInstalled: boolean;
  idePath: string | null;
  canDirectHandoff: boolean;
  directHandoffMode: string;
  missingReason: string | null;
  installCliCommand: string | null;
  installIdeCommand: string | null;
  downloadUrl: string;
  docsUrl: string;
  notesVi: string;
  notesEn: string;
}

export interface SystemPrerequisiteStatus {
  id: string;
  name: string;
  installed: boolean;
  path: string | null;
  installCommand: string | null;
  downloadUrl: string;
}

export interface HandoffMeshDashboardState {
  settings: HandoffMeshSettings;
  liveSessions: LiveSessionInfo[];
  snapshots: HandoffSnapshot[];
  agents: MeshAgent[];
  artifacts: MeshArtifact[];
  tasks: MeshTask[];
  fileLocks: MeshFileLock[];
  bridge: McpBridgeOverview;
  toolStatuses: AiToolInstallStatus[];
  prerequisites: SystemPrerequisiteStatus[];
}

export interface ContinueInAppResult {
  snapshotId: string;
  targetApp: string;
  launchMode: string;
  launched: boolean;
  resumePrompt: string;
  workspaceFilePath: string | null;
  resolvedCliPath?: string | null;
  terminalSessionId?: string | null;
  message: string;
}

export interface AutoHandoffCreatedEvent {
  snapshotId: string;
  sourceApp: string;
  workspacePath: string;
  triggerReason: string;
  sourceContextPercent: number;
  compressedTokensEst: number;
}

export interface ContextDoctorCheckItem {
  code: string;
  status: 'OK' | 'WARN' | 'FAIL' | string;
  message: string;
}

export interface McpServerTaxItem {
  appId: string;
  serverName: string;
  enabled: boolean;
  eagerToolsCount: number;
  estimatedSchemaTokensPerTurn: number;
  configPath: string;
}

export interface AppSchemaDietReport {
  appId: string;
  appName: string;
  configPath: string;
  detected: boolean;
  agyFastCoexisting: boolean;
  activeServers: number;
  totalEstimatedSchemaTokens: number;
  servers: McpServerTaxItem[];
  recommendations: string[];
}

export interface ContextSavingsStats {
  sourcesCount: number;
  chunksCount: number;
  eventsCount: number;
  checkpointsCount?: number;
  factsCount: number;
  bytesAvoided: number;
  bytesReturned: number;
  withoutContextModeBytes: number;
  savingsPercent: number;
  estimatedTokensSaved: number;
  duplicateReadsPrevented: number;
}

export interface ContextDailyPoint {
  date: string;
  rawTokens: number;
  compressedTokens: number;
  savedTokens: number;
  eventsCount: number;
}

export interface ContextCategoryPoint {
  category: string;
  eventsCount: number;
  rawTokens: number;
  compressedTokens: number;
  savedTokens: number;
}

export interface ContextRecentEvent {
  id: number;
  createdTs: number;
  category: string;
  summary: string;
  rawTokens: number;
  compressedTokens: number;
  savedTokens: number;
  savingsPercent: number;
}

export interface ContextAnalyticsReport {
  stats: ContextSavingsStats;
  projectsScanned: number;
  dailySeries: ContextDailyPoint[];
  categoryBreakdown: ContextCategoryPoint[];
  recentEvents: ContextRecentEvent[];
}

export interface ContextDoctorReport {
  engineVersion: string;
  agyFastCoexisting: boolean;
  autoSynced: boolean;
  projectKey: string;
  gitBranch: string;
  dbPath: string;
  checks: ContextDoctorCheckItem[];
  schemaDiet: AppSchemaDietReport[];
  analytics: ContextAnalyticsReport;
}

export const handoffMeshService = {
  getDashboardState: () => invoke<HandoffMeshDashboardState>('handoff_get_dashboard_state'),
  saveSettings: (settings: HandoffMeshSettings) =>
    invoke<HandoffMeshSettings>('handoff_save_settings', { settings }),
  scanLiveSessions: () => invoke<LiveSessionInfo[]>('handoff_scan_live_sessions'),
  createManualSnapshot: (params: {
    workspacePath: string;
    sourceApp: string;
    sourceSessionId?: string | null;
    sourceContextTokens?: number;
    sourceContextLimit?: number;
    sourceContextPercent?: number;
    customNote?: string | null;
  }) => invoke<HandoffSnapshot>('handoff_create_manual_snapshot', params),
  deleteSnapshot: (snapshotId: string) =>
    invoke<boolean>('handoff_delete_snapshot', { snapshotId }),
  continueInApp: (
    snapshotId: string,
    targetApp: string,
    launchMode: 'clipboard' | 'cli' | 'in_app' | 'ide' = 'clipboard',
  ) =>
    invoke<ContinueInAppResult>('handoff_continue_in_app', {
      snapshotId,
      targetApp,
      launchMode,
    }),
  createTask: (payload: {
    workspacePath: string;
    fromApp: string;
    targetApp: string;
    title: string;
    instructions: string;
    artifactIds?: string[];
    handoffId?: string | null;
    priority?: string;
  }) => invoke<MeshTask>('mesh_create_task_from_ui', { payload }),
  createArtifact: (payload: {
    workspacePath: string;
    authorApp: string;
    kind: string;
    title: string;
    contentMd: string;
    fileRefs?: string[];
  }) => invoke<MeshArtifact>('mesh_create_artifact_from_ui', { payload }),
  updateTaskStatus: (taskId: string, agentApp: string, status: string, resultSummary?: string) =>
    invoke<MeshTask>('mesh_update_task_status_from_ui', {
      taskId,
      agentApp,
      status,
      resultSummary: resultSummary ?? null,
    }),
  deleteTask: (taskId: string) => invoke<boolean>('mesh_delete_task', { taskId }),
  deleteArtifact: (artifactId: string) => invoke<boolean>('mesh_delete_artifact', { artifactId }),
  forceReleaseLock: (workspacePath: string, filePath: string) =>
    invoke<boolean>('mesh_force_release_lock', { workspacePath, filePath }),
  getBridgeOverview: () => invoke<McpBridgeOverview>('mcp_bridge_get_overview'),
  connectBridgeTarget: (targetId: string) =>
    invoke<McpBridgeOverview>('mcp_bridge_connect_target', { targetId }),
  disconnectBridgeTarget: (targetId: string) =>
    invoke<McpBridgeOverview>('mcp_bridge_disconnect_target', { targetId }),
  getContextDoctor: (workspacePath?: string, cleanAgyCache = false, appId?: string) =>
    invoke<ContextDoctorReport>('context_engine_get_doctor', {
      workspacePath: workspacePath?.trim() || null,
      cleanAgyCache,
      appId: appId?.trim() || null,
    }),
  installContextPluginV2: () =>
    invoke<string>('context_engine_install_v2_plugin'),
  uninstallContextPluginV2: () =>
    invoke<boolean>('context_engine_uninstall_v2_plugin'),

  onMeshUpdated: (cb: (kind: string) => void): Promise<UnlistenFn> =>
    listenSafely<{ kind?: string }>('handoff-mesh:updated', (event) => {
      cb(event.payload?.kind ?? 'all');
    }),

  onAutoHandoffCreated: (cb: (payload: AutoHandoffCreatedEvent) => void): Promise<UnlistenFn> =>
    listenSafely<AutoHandoffCreatedEvent>('handoff-mesh:auto-handoff-created', (event) => {
      if (event.payload) cb(event.payload);
    }),

  subscribeMeshUpdated: (cb: (kind: string) => void): UnlistenFn =>
    subscribeTauriEvent<{ kind?: string }>('handoff-mesh:updated', (event) => {
      cb(event.payload?.kind ?? 'all');
    }),

  subscribeAutoHandoffCreated: (cb: (payload: AutoHandoffCreatedEvent) => void): UnlistenFn =>
    subscribeTauriEvent<AutoHandoffCreatedEvent>('handoff-mesh:auto-handoff-created', (event) => {
      if (event.payload) cb(event.payload);
    }),
};
