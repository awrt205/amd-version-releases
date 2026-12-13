/**
 * The Multi-Provider AI & Gemini Translator Coordinator.
 *
 * Assembles:
 *  - DPAPI `KeyVault` (`electron.safeStorage`) for encrypted API key storage
 *  - `ProviderInstanceStore` (Wave-1 presets + unlimited Custom providers + legacy migration)
 *  - `CapabilityStore` (4-tier T1..T4 model capabilities + 14d persistent cache)
 *  - `ReasoningLedger` (`byok-session-ledger.jsonl`) for cross-model session continuity
 *  - `ProviderIconResolver` (official built-in Wave-1 icons + safe auto-fetch for custom)
 *  - Loopback HTTPS `GeminiProxy` & `spawn` endpoint hook (`--cloud_code_endpoint`)
 */

import fs from "node:fs";
import path from "node:path";
import type {
  ExternalModelSummary,
  GeminiConfig,
  GeminiCounts,
  GeminiKeyTest,
  GeminiPhase,
  GeminiStatus,
  ProviderInstanceStatus,
  ReasoningEffortLevel
} from "../../protocol.js";
import { logger } from "../logger.js";
import { AuditLog, ByokUsageLog, type ByokUsageRecord } from "./audit.js";
import { CapabilityStore } from "./capabilities.js";
import {
  certificateFiles,
  checkTrust,
  installTrust,
  loadOrMint,
  readTrustRecord,
  removeTrust,
  type CertificateFiles,
  type CertificateMaterial,
  type TrustState
} from "./certificate.js";
import { installEndpointHook } from "./endpoint.js";
import { ProviderIconResolver } from "./icon-resolver.js";
import { KeyVault } from "./key-vault.js";
import { ProviderInstanceStore, type UpsertProviderInput } from "./provider-store.js";
import {
  ExternalModelCatalog,
  type CatalogDisplayMode
} from "./providers.js";
import {
  GeminiProxy,
  probeExternalProvider,
  probeKey,
  runDeepProbeForProviderModel,
  type ProxySettings
} from "./proxy.js";
import {
  getProviderPreset,
  listProviderPresets,
  validateProviderBaseUrlNotice,
  type ContinuityConfig
} from "./registry.js";
import { ReasoningLedger } from "./session-continuity.js";
import { GOOGLE_BASE, ModelRegistry, parseBaseUrl } from "./translate.js";

const NO_COUNTS: GeminiCounts = { translated: 0, passedThrough: 0, failed: 0 };
const RESTART_PROMPT = "Restart Antigravity to send its chat through your key.";
const WINDOWS_ONLY = "The certificate can only be installed on Windows.";

interface Preferences extends ProxySettings {
  readonly audit: boolean;
}

const VALID_EFFORTS = new Set<ReasoningEffortLevel>(["none", "minimal", "low", "medium", "high", "xhigh", "max"]);

function normalizeEffort(raw: string | undefined): ReasoningEffortLevel | undefined {
  if (!raw) return undefined;
  const lower = raw.trim().toLowerCase() as ReasoningEffortLevel;
  return VALID_EFFORTS.has(lower) ? lower : undefined;
}

export class GeminiTranslator {
  private readonly files: CertificateFiles;
  private readonly registry = new ModelRegistry();
  private readonly externalCatalog = new ExternalModelCatalog();
  private readonly vault: KeyVault;
  private readonly instanceStore: ProviderInstanceStore;
  private readonly capabilities: CapabilityStore;
  private readonly ledger = new ReasoningLedger();
  private readonly iconResolver: ProviderIconResolver;
  private readonly audit = new AuditLog();
  private readonly usageLog = new ByokUsageLog();
  private readonly listeners = new Set<(status: GeminiStatus) => void>();

  private preferences: Preferences;
  private material: CertificateMaterial | undefined;
  private proxy: GeminiProxy | undefined;
  private unhook: (() => void) | undefined;

  private armed = false;
  private trusted = false;
  private problem: string | undefined;
  private trustProblem: string | undefined;
  private suspended = false;
  private routed = false;
  private latest: GeminiStatus = { phase: "off", keyed: false, trusted: false, restartRequired: false, counts: NO_COUNTS };
  private refreshTimer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly directory: string,
    private readonly platform: string = process.platform,
    private readonly onByokUsage?: (usage: ByokUsageRecord) => void,
    private readonly onScrubLegacyKeys?: (keys: readonly string[]) => void
  ) {
    this.files = certificateFiles(directory);
    this.vault = new KeyVault(directory);
    this.instanceStore = new ProviderInstanceStore(directory);
    this.capabilities = new CapabilityStore(directory);
    this.iconResolver = new ProviderIconResolver(directory);
    this.preferences = {
      apiKey: "",
      base: GOOGLE_BASE,
      externalProviders: this.instanceStore.toExternalProviderConfigs(this.vault),
      catalogMode: "append",
      stream: true,
      thoughts: true,
      bypass: false,
      audit: false,
      continuity: this.instanceStore.getContinuity()
    };
  }

  private refreshPreferencesFromStore(config?: GeminiConfig): void {
    const src = config ?? {};
    const flag = (v: unknown, fb: boolean) => (typeof v === "boolean" ? v : fb);
    const text = (v: unknown, fb: string) => (typeof v === "string" ? v.trim() : fb);
    const catalogMode: CatalogDisplayMode =
      src.catalogMode === "only_external" || src.catalogMode === "append"
        ? src.catalogMode
        : this.preferences.catalogMode;

    this.preferences = {
      apiKey: text(src.apiKey, this.preferences.apiKey),
      base: typeof src.baseUrl === "string" ? parseBaseUrl(src.baseUrl) : this.preferences.base,
      externalProviders: this.instanceStore.toExternalProviderConfigs(this.vault),
      catalogMode,
      stream: flag(src.stream, this.preferences.stream),
      thoughts: flag(src.thoughts, this.preferences.thoughts),
      bypass: flag(src.bypass, this.preferences.bypass),
      audit: flag(src.audit, this.preferences.audit),
      continuity: this.instanceStore.getContinuity()
    };
  }

  arm(config: GeminiConfig | undefined): void {
    const mig = this.instanceStore.migrateFromLegacyConfig(config, this.vault);
    if (mig.scrubbedLegacyKeys.length > 0) {
      try {
        this.onScrubLegacyKeys?.(mig.scrubbedLegacyKeys);
      } catch {
        // Non-fatal
      }
    }
    this.refreshPreferencesFromStore(config);
    this.externalCatalog.hydrateFromDisk(this.directory, this.preferences.externalProviders);
    this.ledger.open(this.directory);
    this.audit.open(this.directory);
    this.usageLog.open(this.directory);
    this.audit.setEnabled(this.preferences.audit);
    if (this.armed) return;
    this.armed = true;

    try {
      const material = loadOrMint(this.files);
      this.material = material;
      this.trusted = readTrustRecord(this.files)?.thumbprint === material.thumbprint;
      logger.info(`gemini: authority ${material.thumbprint}${this.trusted ? " (trusted)" : " (not yet trusted)"}`);
    } catch (error) {
      this.problem = "The certificate could not be created.";
      logger.error("gemini: the certificate could not be created.", error);
      this.publish();
      return;
    }

    this.unhook = installEndpointHook({
      endpoint: () => this.endpoint(),
      onSpawn: (endpoint) => {
        this.routed = endpoint !== undefined;
        this.publish();
      }
    });

    void this.start();
    void this.reconcileTrust();
  }

  private async start(): Promise<void> {
    const material = this.material;
    if (material === undefined) return;

    const proxy = new GeminiProxy({
      directory: this.directory,
      material,
      registry: this.registry,
      externalCatalog: this.externalCatalog,
      capabilities: this.capabilities,
      ledger: this.ledger,
      audit: this.audit,
      usageLog: this.usageLog,
      settings: () => this.serving(),
      onActivity: () => this.publish(),
      ...(this.onByokUsage ? { onByokUsage: this.onByokUsage } : {})
    });

    try {
      await proxy.listen();
      this.proxy = proxy;
      this.problem = undefined;
      if (!this.suspended && !this.preferences.bypass) {
        void proxy.warmup(this.preferences);
      }
      this.ensureAutoRefreshTimer();
    } catch (error) {
      this.problem = "A local port could not be opened for the translator.";
      logger.error("gemini: a local port could not be opened for the translator.", error);
    }
    this.publish();
  }

  private endpoint(): string | undefined {
    const port = this.proxy?.port;
    if (!this.armed || port === undefined || !this.trusted) return undefined;
    return `https://127.0.0.1:${port}`;
  }

  private async reconcileTrust(): Promise<void> {
    const material = this.material;
    if (material === undefined) return;

    let state: TrustState;
    try {
      state = await checkTrust(material.thumbprint, this.platform);
    } catch (error) {
      logger.error("gemini: the certificate store could not be read.", error);
      return;
    }

    if (state === "unsupported") {
      if (this.trusted) return;
      this.trustProblem = WINDOWS_ONLY;
      logger.info(`gemini: ${WINDOWS_ONLY}`);
      this.publish();
      return;
    }

    if (state === "untrusted") {
      const outcome = await installTrust(this.files, material.thumbprint, this.platform);
      state = outcome.state;
      logger.info(`gemini: ${outcome.message}`);
      this.trustProblem = state === "trusted" ? undefined : outcome.message;
    } else {
      this.trustProblem = undefined;
    }

    const trusted = state === "trusted";
    if (trusted !== this.trusted) {
      this.trusted = trusted;
      logger.info(
        trusted
          ? "gemini: the authority is in the store."
          : "gemini: the authority is not in the store, so chat was left with Google."
      );
    }
    this.publish();
  }

  async retire(): Promise<void> {
    if (this.armed) return;
    const record = readTrustRecord(this.files);
    if (record === undefined) return;
    const outcome = await removeTrust(this.files, record.thumbprint, this.platform);
    this.trusted = outcome.state === "trusted";
    logger.info(`gemini: nothing asks for the translator, so ${lowerFirst(outcome.message)}`);
  }

  configure(config: GeminiConfig | undefined): GeminiStatus {
    if (!this.armed) {
      this.arm(config);
      return this.latest;
    }
    this.suspended = false;
    const { changedInstanceIds } = this.instanceStore.applyLegacyConfigurePatch(config, this.vault);
    for (const id of changedInstanceIds) {
      this.capabilities.invalidateInstance(id);
    }
    this.refreshPreferencesFromStore(config);
    this.audit.setEnabled(this.preferences.audit);

    let cleared = false;
    for (const p of this.preferences.externalProviders) {
      if (!p.enabled) {
        if (this.externalCatalog.entriesForProvider(p.id).length > 0) {
          this.externalCatalog.clearProvider(p.id);
          cleared = true;
        }
        this.proxy?.clearProviderQuota(p.id);
      }
    }
    if (cleared) {
      this.externalCatalog.persistModelMap(this.directory);
    }
    if (!this.suspended && !this.preferences.bypass) {
      void this.proxy?.warmup(this.preferences, true);
    }
    this.ensureAutoRefreshTimer();
    this.publish();
    return this.latest;
  }

  selectExternalModel(
    providerId: string,
    remoteModelId: string,
    reasoningEffort?: string,
    sessionId?: string
  ): GeminiStatus {
    const cleanProvider = providerId.trim() || "groq";
    const eff = normalizeEffort(reasoningEffort);
    this.externalCatalog.selectModel(cleanProvider, remoteModelId, eff, sessionId);
    this.publish();
    return this.latest;
  }

  async refreshModels(force = false): Promise<GeminiStatus> {
    if (this.proxy && !this.suspended && !this.preferences.bypass) {
      await this.proxy.warmup(this.preferences, force);
    }
    this.publish();
    return this.latest;
  }

  /**
   * Multiplexed IPC handler for the Multi-Provider AI console & native UI (`amd:providers-request`).
   */
  async handleProvidersRequest(action: string, args: Record<string, unknown> = {}): Promise<unknown> {
    switch (action) {
      case "listPresets": {
        return { ok: true, presets: listProviderPresets() };
      }

      case "listInstances": {
        return { ok: true, providers: this.buildProviderInstanceStatuses(), dpapiAvailable: this.vault.isEncryptionAvailable() };
      }

      case "upsertInstance": {
        const input = args as unknown as UpsertProviderInput;
        const prev = input.instanceId ? this.instanceStore.get(input.instanceId) : undefined;
        const { instance, warning } = this.instanceStore.upsert(input);
        if (prev && prev.baseUrl !== instance.baseUrl) {
          this.capabilities.invalidateInstance(instance.instanceId);
        }
        this.refreshPreferencesFromStore();
        // Auto-fetch official icon for custom providers (enabled by default on add/edit)
        if (
          instance.presetId === "custom" &&
          (instance.icon?.mode ?? "auto") === "auto" &&
          (!prev || prev.baseUrl !== instance.baseUrl)
        ) {
          void this.iconResolver.autoFetchForBaseUrl(instance.instanceId, instance.baseUrl).then((resolved) => {
            if (resolved) this.publish();
          });
        }
        if (!this.suspended && !this.preferences.bypass) {
          void this.proxy?.warmup(this.preferences, true);
        }
        this.publish();
        return { ok: true, instance, ...(warning ? { warning } : {}), status: this.latest };
      }

      case "removeInstance": {
        const instanceId = String(args["instanceId"] ?? "").trim();
        if (!instanceId) return { ok: false, message: "Thiếu instanceId." };
        this.instanceStore.remove(instanceId);
        this.vault.deleteKey(instanceId);
        this.capabilities.invalidateInstance(instanceId);
        this.iconResolver.clearCachedIcon(instanceId);
        this.externalCatalog.clearProvider(instanceId);
        this.externalCatalog.persistModelMap(this.directory);
        this.proxy?.clearProviderQuota(instanceId);
        this.refreshPreferencesFromStore();
        this.publish();
        return { ok: true, status: this.latest };
      }

      case "setKey": {
        const instanceId = String(args["instanceId"] ?? "").trim();
        const rawKey = String(args["key"] ?? "");
        if (!instanceId) return { ok: false, message: "Thiếu instanceId." };
        // Ensure preset instance exists if user enters key directly on a Wave-1 card
        if (!this.instanceStore.get(instanceId)) {
          this.instanceStore.upsert({ instanceId, presetId: instanceId, enabled: true });
        }
        const meta = this.vault.setKey(instanceId, rawKey);
        this.capabilities.invalidateInstance(instanceId);
        if (meta.hasKey) {
          this.instanceStore.upsert({ instanceId, presetId: this.instanceStore.get(instanceId)?.presetId ?? instanceId, enabled: true });
        }
        this.refreshPreferencesFromStore();
        let testResult: GeminiKeyTest | undefined;
        const provider = this.preferences.externalProviders.find((p) => p.id === instanceId);
        if (provider && meta.hasKey) {
          testResult = await probeExternalProvider(provider, {
            pingChat: true,
            capabilities: this.capabilities,
            onRateLimitHeaders: (headers) => this.proxy?.captureRateLimitHeaders(provider, headers)
          });
          if (testResult.ok) {
            await this.proxy?.warmup(this.preferences, true);
          } else {
            this.externalCatalog.clearProvider(instanceId);
            this.externalCatalog.persistModelMap(this.directory);
            this.proxy?.clearProviderQuota(instanceId);
          }
        } else {
          this.externalCatalog.clearProvider(instanceId);
          this.externalCatalog.persistModelMap(this.directory);
          this.proxy?.clearProviderQuota(instanceId);
        }
        this.publish();
        return { ok: testResult ? testResult.ok : true, meta, test: testResult, status: this.latest };
      }

      case "clearKey": {
        const instanceId = String(args["instanceId"] ?? "").trim();
        if (!instanceId) return { ok: false, message: "Thiếu instanceId." };
        this.vault.deleteKey(instanceId);
        this.capabilities.invalidateInstance(instanceId);
        this.externalCatalog.clearProvider(instanceId);
        this.externalCatalog.persistModelMap(this.directory);
        this.proxy?.clearProviderQuota(instanceId);
        this.refreshPreferencesFromStore();
        this.publish();
        return { ok: true, status: this.latest };
      }

      case "testProvider": {
        const instanceId = String(args["instanceId"] ?? "").trim();
        if (!instanceId) {
          const res = await this.test();
          return { ...res, status: this.latest };
        }
        const provider = this.preferences.externalProviders.find((p) => p.id === instanceId);
        if (!provider) {
          return { ok: false, message: `Không tìm thấy nhà cung cấp "${instanceId}".` };
        }
        const res = await probeExternalProvider(provider, {
          pingChat: true,
          capabilities: this.capabilities,
          onRateLimitHeaders: (headers) => this.proxy?.captureRateLimitHeaders(provider, headers)
        });
        if (res.ok) {
          await this.proxy?.warmup(this.preferences, true);
        } else {
          this.externalCatalog.clearProvider(instanceId);
          this.externalCatalog.persistModelMap(this.directory);
          this.proxy?.clearProviderQuota(instanceId);
        }
        this.publish();
        return { ...res, status: this.latest };
      }

      case "deepProbe": {
        const instanceId = String(args["instanceId"] ?? "").trim();
        const modelId = String(args["modelId"] ?? "").trim();
        const provider = this.preferences.externalProviders.find((p) => p.id === instanceId && p.enabled);
        const entry = this.externalCatalog.findByProviderAndRemoteId(instanceId, modelId);
        if (!provider || !entry) {
          return { ok: false, message: "Không tìm thấy model đang bật để kiểm tra sâu." };
        }
        const probed = await runDeepProbeForProviderModel(
          provider,
          modelId,
          entry.capabilities,
          this.capabilities,
          (headers) => this.proxy?.captureRateLimitHeaders(provider, headers)
        );
        await this.proxy?.warmup(this.preferences, true);
        this.publish();
        return { ok: true, ...probed, status: this.latest };
      }

      case "pinModel": {
        const instanceId = String(args["instanceId"] ?? "").trim();
        const modelId = String(args["modelId"] ?? "").trim();
        const pinned = args["pinned"] === true;
        this.instanceStore.setPinnedModel(instanceId, modelId, pinned);
        this.refreshPreferencesFromStore();
        await this.proxy?.warmup(this.preferences, true);
        this.publish();
        return { ok: true, status: this.latest };
      }

      case "setCustomIcon": {
        const instanceId = String(args["instanceId"] ?? "").trim();
        const mode = args["mode"] === "monogram" || args["mode"] === "custom" ? args["mode"] : "auto";
        const dataUri = typeof args["dataUri"] === "string" ? args["dataUri"] : "";
        const inst = this.instanceStore.get(instanceId);
        if (!inst) return { ok: false, message: "Không tìm thấy nhà cung cấp." };
        if (mode === "custom" && dataUri) {
          try {
            this.iconResolver.setCustomIcon(instanceId, dataUri);
          } catch (err) {
            return { ok: false, message: `Không thể xử lý ảnh icon: ${err instanceof Error ? err.message : String(err)}` };
          }
        } else if (mode === "auto") {
          this.iconResolver.clearCachedIcon(instanceId);
          if (inst.presetId === "custom") {
            await this.iconResolver.autoFetchForBaseUrl(instanceId, inst.baseUrl);
          }
        }
        this.instanceStore.upsert({ ...inst, icon: { mode } });
        this.publish();
        return { ok: true, status: this.latest };
      }

      case "refetchIcon": {
        const instanceId = String(args["instanceId"] ?? "").trim();
        const inst = this.instanceStore.get(instanceId);
        if (!inst) return { ok: false, message: "Không tìm thấy nhà cung cấp." };
        const icon = await this.iconResolver.autoFetchForBaseUrl(instanceId, inst.baseUrl);
        this.publish();
        return { ok: Boolean(icon), icon, status: this.latest };
      }

      case "setContinuity": {
        const patch = args as Partial<ContinuityConfig>;
        const next = this.instanceStore.setContinuity(patch);
        this.refreshPreferencesFromStore();
        this.publish();
        return { ok: true, continuity: next, status: this.latest };
      }

      case "clearLedger": {
        this.ledger.clear();
        this.publish();
        return { ok: true, status: this.latest };
      }

      case "getAuditTail": {
        const limit = Math.max(10, Math.min(200, Number(args["limit"]) || 80));
        return {
          ok: true,
          audit: readJsonlTail(path.join(this.directory, "api-calls.jsonl"), limit),
          usage: readJsonlTail(path.join(this.directory, "byok-usage.jsonl"), limit)
        };
      }

      default:
        return { ok: false, message: `Unsupported providers action: ${action}` };
    }
  }

  private ensureAutoRefreshTimer(): void {
    if (this.refreshTimer) return;
    this.refreshTimer = setInterval(() => {
      if (this.suspended || this.preferences.bypass || !this.proxy) return;
      const hasExternal = this.preferences.externalProviders.some((p) => p.enabled);
      if (!hasExternal) return;
      void this.proxy.warmup(this.preferences, false);
    }, 60_000);
    this.refreshTimer.unref?.();
  }

  suspend(): GeminiStatus {
    if (!this.armed || this.suspended) return this.latest;
    this.suspended = true;
    logger.info("gemini: the plugin was switched off, so requests are being forwarded untranslated.");
    this.publish();
    return this.latest;
  }

  resume(read: () => GeminiConfig): GeminiStatus {
    if (!this.armed) {
      this.arm(read());
      return this.latest;
    }
    if (!this.suspended) return this.latest;
    logger.info("gemini: the plugin was switched on again.");
    return this.configure(read());
  }

  status(): GeminiStatus {
    return this.latest;
  }

  private trouble(): string | undefined {
    return this.problem ?? this.trustProblem;
  }

  private serving(): Preferences {
    return this.suspended ? { ...this.preferences, bypass: true } : this.preferences;
  }

  async test(): Promise<GeminiKeyTest> {
    const results: GeminiKeyTest[] = [];
    let catalogDirty = false;
    for (const provider of this.preferences.externalProviders) {
      if (provider.enabled) {
        const res = await probeExternalProvider(provider, {
          pingChat: true,
          capabilities: this.capabilities,
          onRateLimitHeaders: (headers) => this.proxy?.captureRateLimitHeaders(provider, headers)
        });
        results.push(res);
        if (!res.ok) {
          if (this.externalCatalog.entriesForProvider(provider.id).length > 0) {
            this.externalCatalog.clearProvider(provider.id);
            catalogDirty = true;
          }
          this.proxy?.clearProviderQuota(provider.id);
        }
      }
    }
    if (catalogDirty) {
      this.externalCatalog.persistModelMap(this.directory);
      this.publish();
    }
    if (this.preferences.apiKey !== "") {
      results.push(await probeKey(this.preferences.apiKey, this.preferences.base));
    }
    if (results.length === 0) {
      return { ok: false, message: "Chưa cấu hình khóa API nào." };
    }
    if (results.length === 1) {
      const only = results[0]!;
      if (only.ok) void this.proxy?.warmup(this.preferences, true);
      return only;
    }
    const okCount = results.filter((r) => r.ok).length;
    const totalModels = results.reduce((sum, r) => sum + (r.models ?? 0), 0);
    const allModelIds = results.flatMap((r) => r.modelIds ?? []);
    if (okCount > 0) void this.proxy?.warmup(this.preferences, true);
    return {
      ok: okCount === results.length,
      message: results.map((r) => r.message).join(" | "),
      models: totalModels,
      modelIds: allModelIds
    };
  }

  onStatusChanged(listener: (status: GeminiStatus) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async dispose(): Promise<void> {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = undefined;
    }
    this.unhook?.();
    this.unhook = undefined;
    this.armed = false;
    this.listeners.clear();

    const proxy = this.proxy;
    this.proxy = undefined;
    if (proxy !== undefined) {
      try {
        await proxy.close();
      } catch (error) {
        logger.error("gemini: the translator did not close cleanly.", error);
      }
    }
  }

  private buildProviderInstanceStatuses(): readonly ProviderInstanceStatus[] {
    return this.instanceStore.list().map((inst) => {
      const preset = getProviderPreset(inst.presetId);
      const meta = this.vault.getMeta(inst.instanceId);
      const iconMode = inst.icon?.mode ?? "auto";
      const icon = this.iconResolver.getIcon(inst.instanceId, inst.presetId, iconMode);
      const warning = validateProviderBaseUrlNotice(preset, inst.baseUrl);
      return {
        instanceId: inst.instanceId,
        presetId: inst.presetId,
        label: inst.label,
        enabled: inst.enabled,
        baseUrl: inst.baseUrl,
        ...(inst.region ? { region: inst.region } : {}),
        ...(inst.apiMode ? { apiMode: inst.apiMode } : {}),
        requiresKey: preset.auth.style !== "none",
        pinnedModels: inst.pinnedModels ?? [],
        hideNativeDuplicates: inst.hideNativeDuplicates ?? false,
        showChatOnlyInAgent: inst.showChatOnlyInAgent ?? false,
        hasKey: meta.hasKey,
        keyLast4: meta.last4,
        keyUpdatedAt: meta.updatedAt,
        keyEncrypted: meta.encrypted,
        iconMode,
        ...(icon?.color64 ? { iconDataUri: icon.color64 } : {}),
        ...(icon?.source ? { iconSource: icon.source } : {}),
        ...(warning ? { warning } : {})
      };
    });
  }

  private publish(): void {
    const status = this.compute();
    if (unchanged(status, this.latest)) return;
    this.latest = status;
    for (const listener of this.listeners) {
      try {
        listener(status);
      } catch (error) {
        logger.error("A Gemini status listener threw.", error);
      }
    }
  }

  private compute(): GeminiStatus {
    const endpoint = this.endpoint();
    const port = this.proxy?.port;
    const thumbprint = this.material?.thumbprint;
    const activeProviders: string[] = [];
    if (this.preferences.apiKey !== "") activeProviders.push("Gemini");
    for (const provider of this.preferences.externalProviders) {
      if (provider.enabled) activeProviders.push(provider.label);
    }
    const keyed = activeProviders.length > 0;
    const externalModels: ExternalModelSummary[] = this.externalCatalog.entries().map((e) => ({
      providerId: e.providerId,
      presetId: e.presetId,
      providerLabel: e.providerLabel,
      modelId: e.remoteModelId,
      displayName: e.displayName,
      alias: e.alias,
      modelEnum: e.modelEnum,
      maxTokens: e.maxTokens,
      maxOutputTokens: e.maxOutputTokens,
      supportsThinking: e.supportsThinking,
      supportsImages: e.supportsImages,
      supportsTools: e.supportsTools,
      ...(e.reasoningEfforts ? { reasoningEfforts: e.reasoningEfforts } : {}),
      ...(e.reasoningMandatory ? { reasoningMandatory: true } : {}),
      agentEligible: e.agentEligible,
      heuristicOnly: e.heuristicOnly,
      pinned: e.pinned === true,
      slotAssigned: e.slotAssigned
    }));
    const providerQuotas = this.proxy?.getProviderQuotas(this.preferences.externalProviders) ?? [];
    const providers = this.buildProviderInstanceStatuses();
    const selected = this.externalCatalog.getSelectedModel();
    const ledger = this.ledger.stats();
    const continuityNotice = this.proxy?.getContinuityNotice();
    const [phase, message] = this.describe(keyed, endpoint, activeProviders, externalModels.length);

    return {
      phase,
      keyed,
      trusted: this.trusted,
      restartRequired: !this.routed && !this.suspended && this.trouble() === undefined && this.proxy !== undefined,
      counts: this.proxy?.counts ?? NO_COUNTS,
      activeProviders,
      externalModels,
      providerQuotas,
      providers,
      dpapiAvailable: this.vault.isEncryptionAvailable(),
      continuity: this.instanceStore.getContinuity(),
      ...(continuityNotice ? { continuityNotice } : {}),
      ledgerStats: { entries: ledger.entries, sizeBytes: ledger.sizeBytes },
      ...(selected
        ? {
            selectedExternalModel: {
              providerId: selected.providerId,
              presetId: selected.presetId,
              providerLabel: selected.providerLabel,
              modelId: selected.remoteModelId,
              displayName: selected.displayName,
              reasoningEffort: normalizeEffort(
                this.externalCatalog.getReasoningEffort(selected.providerId, selected.remoteModelId)
              )
            }
          }
        : {}),
      ...(port === undefined ? {} : { port }),
      ...(thumbprint === undefined ? {} : { thumbprint }),
      ...(message === undefined ? {} : { message })
    };
  }

  private describe(
    keyed: boolean,
    endpoint: string | undefined,
    activeProviders: readonly string[],
    externalModelCount: number
  ): [GeminiPhase, string | undefined] {
    const base = this.preferences.base;
    const complaint = base.problem === undefined ? "" : ` ${base.problem}`;
    const trouble = this.trouble();

    if (!this.armed) return ["off", undefined];
    if (this.suspended) return ["off", "Tiện ích đang tắt — khung chat dùng gói mặc định của Antigravity."];
    if (trouble !== undefined) return ["blocked", trouble];
    if (this.proxy === undefined) return ["blocked", "Bộ chuyển dịch API đang khởi động..."];
    if (this.preferences.bypass) return ["off", "Đang chuyển tiếp trực tiếp không qua bộ dịch."];
    if (!keyed) return ["off", "Chưa nhập khóa API — khung chat dùng gói mặc định của Antigravity."];
    if (!this.routed || endpoint === undefined) return ["listening", `${RESTART_PROMPT}${complaint}`];
    const providerSummary = activeProviders.join(" + ");
    const modelNote = externalModelCount > 0 ? ` (${externalModelCount} mô hình ngoài khả dụng)` : "";
    return ["routing", `Đang kích hoạt ${providerSummary}${modelNote}.${complaint}`];
  }
}

function readJsonlTail(file: string, limit: number): readonly Record<string, unknown>[] {
  try {
    if (!fs.existsSync(file)) return [];
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.trim().startsWith("{"));
    const slice = lines.slice(-limit);
    const out: Record<string, unknown>[] = [];
    for (const line of slice) {
      try {
        const parsed = JSON.parse(line) as Record<string, unknown>;
        if (parsed && typeof parsed === "object") out.push(parsed);
      } catch {
        // Skip corrupt line
      }
    }
    return out.reverse();
  } catch {
    return [];
  }
}

function lowerFirst(text: string): string {
  return text.length === 0 ? text : `${text[0]?.toLowerCase() ?? ""}${text.slice(1)}`;
}

function unchanged(left: GeminiStatus, right: GeminiStatus): boolean {
  const quotaSig = (s: GeminiStatus) =>
    (s.providerQuotas ?? [])
      .map(
        (q) =>
          `${q.providerId}:${q.requestsRemainingPct ?? ""}:${q.tokensRemainingPct ?? ""}:${q.creditRemaining ?? ""}:${q.todayRequests}:${q.todayTokens}:${q.requestsResetText ?? ""}`
      )
      .join("|");
  const modelSig = (s: GeminiStatus) =>
    (s.externalModels ?? []).map((m) => `${m.providerId}/${m.modelId}:${m.pinned ? 1 : 0}`).join(",");
  const provSig = (s: GeminiStatus) =>
    (s.providers ?? [])
      .map((p) => `${p.instanceId}:${p.enabled ? 1 : 0}:${p.hasKey ? p.keyLast4 : ""}:${p.iconMode}:${p.iconDataUri?.length ?? 0}:${p.baseUrl}`)
      .join("|");
  return (
    left.phase === right.phase &&
    left.port === right.port &&
    left.keyed === right.keyed &&
    left.trusted === right.trusted &&
    left.thumbprint === right.thumbprint &&
    left.restartRequired === right.restartRequired &&
    left.message === right.message &&
    left.counts.translated === right.counts.translated &&
    left.counts.passedThrough === right.counts.passedThrough &&
    left.counts.failed === right.counts.failed &&
    modelSig(left) === modelSig(right) &&
    quotaSig(left) === quotaSig(right) &&
    provSig(left) === provSig(right) &&
    (left.ledgerStats?.entries ?? 0) === (right.ledgerStats?.entries ?? 0) &&
    (left.continuityNotice?.at ?? 0) === (right.continuityNotice?.at ?? 0) &&
    (left.continuity?.geminiSignatureBridge ?? true) === (right.continuity?.geminiSignatureBridge ?? true) &&
    (left.continuity?.geminiFallbackTextify ?? false) === (right.continuity?.geminiFallbackTextify ?? false) &&
    (left.selectedExternalModel?.providerId ?? "") === (right.selectedExternalModel?.providerId ?? "") &&
    (left.selectedExternalModel?.modelId ?? "") === (right.selectedExternalModel?.modelId ?? "") &&
    (left.selectedExternalModel?.reasoningEffort ?? "") === (right.selectedExternalModel?.reasoningEffort ?? "") &&
    (left.activeProviders?.join(",") ?? "") === (right.activeProviders?.join(",") ?? "")
  );
}
