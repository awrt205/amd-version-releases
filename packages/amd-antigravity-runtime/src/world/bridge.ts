import type {
  AccountProfile,
  AmdLivePublishPayload,
  AmdLiveTelemetry,
  AmdSwarmGitCheckResult,
  AmdSwarmReadOptions,
  AmdSwarmSnapshot,
  BrowserPanelState,
  CatalogEntry,
  CatalogResult,
  ContentKind,
  ContentResult,
  DirectoryKey,
  GeminiConfig,
  GeminiKeyTest,
  GeminiStatus,
  HttpToolkitBodyReport,
  OverlayStatus,
  OverlaySurface,
  PetLibraryState,
  PetSprite,
  PluginStorageSnapshot,
  PresenceActivity,
  PresenceStatus,
  RuntimeState,
  SettingsPatch
} from "../protocol.js";

/**
 * The surface the preload exposes across the context bridge. Only JSON crosses
 * it — DOM nodes and live objects cannot be serialised between worlds, which is
 * exactly why plugins run in the page's own world instead of in the preload.
 */
export interface RuntimeBridge {
  getState(): Promise<RuntimeState>;
  setSettings(patch: SettingsPatch): Promise<RuntimeState>;
  openDirectory(key: DirectoryKey): Promise<string>;
  readStorage(): Promise<PluginStorageSnapshot>;
  writeStorage(pluginId: string, key: string, value: unknown): void;
  onStorageChanged?(listener: (snapshot: PluginStorageSnapshot) => void): void;
  toggleBuiltin?(kind: ContentKind, id: string, enable: boolean): Promise<RuntimeState>;
  telemetryRead?(conversationId?: string): Promise<AmdLiveTelemetry>;
  telemetryPublishLive?(payload: AmdLivePublishPayload): Promise<{ todayTokens: number; todayTurns: number }>;
  onTelemetryChanged?(listener: (snapshot: AmdLiveTelemetry) => void): void;
  swarmRead?(conversationId: string, options?: AmdSwarmReadOptions): Promise<AmdSwarmSnapshot>;
  swarmCheckGit?(workspacePath: string): Promise<AmdSwarmGitCheckResult>;
  langpackReadLocale?(locale: string): Promise<{ ok: boolean; locale: string; dict: Record<string, string>; exemptions: string[]; patterns?: Record<string, unknown> | null; contextOverrides?: Record<string, string> }>;
  langpackSyncAiRule?(locale: string, enabled: boolean): Promise<{ ok: boolean; path?: string }>;
  langpackTranslateDynamic?(locale: string, texts: readonly string[]): Promise<{ ok: boolean; translations: Record<string, string> }>;
  wallpaperReadFile?(fileName: string): Promise<{ ok: boolean; fileName?: string; mimeType?: string; sizeBytes?: number; url?: string; bytes?: Uint8Array; message?: string }>;
  wallpaperListFiles?(): Promise<{ ok: boolean; files: readonly { fileName: string; mimeType: string; sizeBytes: number; isAnimated: boolean }[] }>;
  importThemes(): Promise<ContentResult>;
  importThemeFolder(): Promise<ContentResult>;
  importPlugin(): Promise<ContentResult>;
  installThemeText(fileName: string, css: string): Promise<ContentResult>;
  removeItem(kind: ContentKind, id: string, label: string): Promise<ContentResult>;
  revealItem(kind: ContentKind, id: string): Promise<ContentResult>;
  fetchCatalog(force: boolean): Promise<CatalogResult>;
  installFromCatalog(entry: CatalogEntry): Promise<ContentResult>;
  presenceOpen(clientId: string): Promise<PresenceStatus>;
  presenceUpdate(activity: PresenceActivity | undefined): Promise<PresenceStatus>;
  presenceClose(): Promise<PresenceStatus>;
  onPresenceStatus(listener: (status: PresenceStatus) => void): void;
  geminiConfigure(config: GeminiConfig): Promise<GeminiStatus>;
  geminiRead(): Promise<GeminiStatus>;
  geminiTest(): Promise<GeminiKeyTest>;
  geminiSelectModel?(providerId: string, modelId: string, reasoningEffort?: string, sessionId?: string): Promise<GeminiStatus>;
  geminiRefreshModels?(force?: boolean): Promise<GeminiStatus>;
  providersRequest?(action: string, args?: Record<string, unknown>): Promise<unknown>;
  onGeminiStatus(listener: (status: GeminiStatus) => void): void;
  readAccount(): Promise<AccountProfile>;
  petsRead(owner: string): Promise<PetLibraryState>;
  petsLoad(owner: string, id: string): Promise<PetSprite>;
  petsPrepare(owner: string): Promise<{ skillPath: string; directory: string }>;
  petsOpenFolder(owner: string): Promise<void>;
  onPetsChanged(listener: () => void): void;
  browserRequest?(owner: string, action: string, args: Record<string, unknown>): Promise<unknown>;
  browserBounds?(owner: string, bounds: Record<string, unknown>): void;
  onBrowserState?(listener: (state: BrowserPanelState) => void): void;
  /** `owner` is the plugin id; the main process uses it to police who may close. */
  overlayOpen(owner: string, surface: OverlaySurface): Promise<OverlayStatus>;
  overlayClose(owner: string): Promise<OverlayStatus>;
  overlaySend(message: unknown): void;
  onOverlayStatus(listener: (status: OverlayStatus) => void): void;
  onOverlayMessage(listener: (message: unknown) => void): void;
  httpToolkitGetState?(): Promise<boolean>;
  onHttpToolkitState?(listener: (enabled: boolean) => void): void;
  httpToolkitReportBody?(report: HttpToolkitBodyReport): void;
  log(message: string): void;
  onStateChanged(listener: (state: RuntimeState) => void): void;
}

export const BRIDGE_GLOBAL = "__betterGravityBridge";

export function resolveBridge(): RuntimeBridge | undefined {
  return (globalThis as unknown as Record<string, RuntimeBridge | undefined>)[BRIDGE_GLOBAL];
}
