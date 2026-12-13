export type QwenMode = 'local' | 'api';
export type QwenEffort = 'off' | 'low' | 'high' | 'xhigh';
export type QwenMemoryDrawer = 'ho-so' | 'du-an' | 'viec-hen';
export type QwenMemoryStatus = 'that' | 'cho' | 'sap-quen';

export interface QwenConfig {
  mode: QwenMode | string;
  assistantName: string;
  userName: string;
  workdir: string;
  llamaDir: string;
  modelPath: string;
  mmprojPath: string;
  port: number;
  ctx: number;
  nCpuMoe: number;
  moeCacheMib: number;
  threads: number;
  defaultEffort: QwenEffort | string;
  systemPrompt: string;
  apiBaseUrl: string;
  apiKey: string;
  apiModel: string;
}

export interface QwenHardwareInfo {
  gpu: string | null;
  vramMib: number;
  vramGib: number;
  driver: string | null;
  cuda: string | null;
  ramGib: number;
  physicalCores: number;
  logicalCores: number;
  recommendedThreads: number;
  recommendedCtx: number;
  recommendedMoeCacheMib: number;
  diskFreeGib: number;
  fitsQwen435b: boolean;
}

export interface QwenServerStatus {
  mode: string;
  running: boolean;
  ready: boolean;
  loading: boolean;
  owned: boolean;
  endpoint: string;
  modelLabel: string;
  needsSetup: boolean;
  error: string | null;
}

export interface QwenProject {
  id: number;
  name: string;
  instructions: string;
  folder: string;
  conversationCount: number;
}

export interface QwenConversation {
  id: number;
  title: string;
  projectId: number | null;
  summary: string;
  updated: number;
  snippet?: string | null;
}

export interface QwenMessage {
  id: number;
  convId: number;
  role: 'user' | 'assistant' | string;
  content: string;
  reasoning: string | null;
  tokS: number | null;
  created: number;
}

export interface QwenMemoryItem {
  id: number;
  text: string;
  drawer: QwenMemoryDrawer | string;
  status: QwenMemoryStatus | string;
  dueDate: string | null;
  source: string;
  created: number;
}

export interface QwenSkillItem {
  slug: string;
  name: string;
  description: string;
  steps: string;
  enabled: boolean;
  used: number;
  updated: number;
}

export interface QwenUsageSummary {
  totalTokens: number;
  todayTokens: number;
  totalPromptTokens: number;
  totalGenTokens: number;
}

export interface QwenBenchmarkRecord {
  id: number;
  created: number;
  genTokS: number;
  promptTokS: number;
  vramMb: number;
  ramGb: number;
  note: string;
}

export interface QwenDashboardState {
  config: QwenConfig;
  server: QwenServerStatus;
  projects: QwenProject[];
  conversations: QwenConversation[];
  memories: QwenMemoryItem[];
  skills: QwenSkillItem[];
  usage: QwenUsageSummary;
  benchmarks: QwenBenchmarkRecord[];
}

export interface QwenStreamEventPayload {
  streamId: string;
  convId: number;
  contentDelta: string;
  reasoningDelta: string;
  tokPerSec: number | null;
  promptTokens: number;
  genTokens: number;
  memoriesUsed: string[];
  done: boolean;
  error: string | null;
}

export interface QwenChatSendResponse {
  convId: number;
  content: string;
  reasoning: string | null;
  tokPerSec: number | null;
  promptTokens: number;
  genTokens: number;
  estContextTokens: number;
  memoriesUsed: string[];
}

export type QwenLlamaVariant = 'vulkan' | 'cpu' | 'cuda12' | 'cuda13' | 'rocm' | 'sycl';

export interface QwenLlamaEngineItem {
  variant: QwenLlamaVariant | string;
  label: string;
  badge: string;
  description: string;
  approxSize: string;
  recommended: boolean;
  installed: boolean;
  active: boolean;
  releaseTag: string | null;
  installDir: string;
  diskBytes: number;
  installedAt: number | null;
}

export interface QwenLlamaInstallStatus {
  phase: 'idle' | 'resolving' | 'downloading' | 'extracting' | 'completed' | 'error' | 'cancelled' | string;
  variant: string | null;
  releaseTag: string | null;
  assetName: string | null;
  stepIndex: number;
  stepTotal: number;
  receivedBytes: number;
  totalBytes: number | null;
  percent: number;
  installedDir: string | null;
  message: string;
  error: string | null;
}

export interface QwenLlamaEnginesOverview {
  activeDir: string;
  activeVariant: string | null;
  customDirReady: boolean;
  recommendedVariant: string;
  gpuLabel: string | null;
  engines: QwenLlamaEngineItem[];
  installStatus: QwenLlamaInstallStatus;
}

export interface QwenLocalModelFile {
  path: string;
  fileName: string;
  parentDir: string;
  sizeBytes: number;
  isMmproj: boolean;
  active: boolean;
  companionMmproj: string | null;
}

export interface QwenQuickModelPreset {
  id: string;
  label: string;
  badge: string;
  description: string;
  fileName: string;
  approxSize: string;
  minRamGib: number;
  recommended: boolean;
  installed: boolean;
  installedPath: string | null;
}

export interface QwenModelDownloadStatus {
  phase: 'idle' | 'downloading' | 'completed' | 'error' | 'cancelled' | string;
  presetId: string | null;
  fileName: string | null;
  receivedBytes: number;
  totalBytes: number | null;
  percent: number;
  savedPath: string | null;
  message: string;
  error: string | null;
}

export interface QwenLocalModelsOverview {
  activeModelPath: string;
  activeMmprojPath: string;
  managedModelsDir: string;
  models: QwenLocalModelFile[];
  mmprojFiles: QwenLocalModelFile[];
  presets: QwenQuickModelPreset[];
  downloadStatus: QwenModelDownloadStatus;
}
