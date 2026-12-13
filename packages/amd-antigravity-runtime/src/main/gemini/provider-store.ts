/**
 * Persistent Multi-Provider Instance Store & Legacy Migration.
 *
 * Stores non-secret provider instance configurations (`providers-instances.json`)
 * and continuity settings, while raw API keys live exclusively inside DPAPI KeyVault.
 */

import fs from "node:fs";
import path from "node:path";
import type { GeminiConfig } from "../../protocol.js";
import type { KeyVault } from "./key-vault.js";
import { GROQ_DEFAULT_URL, OPENAI_DEFAULT_URL, parseProviderBaseUrl, type ExternalProviderConfig } from "./providers.js";
import {
  DEFAULT_CONTINUITY_CONFIG,
  getProviderPreset,
  isOpenAiOfficialHost,
  sanitizeInstanceId,
  validateProviderBaseUrlNotice,
  type ContinuityConfig,
  type ProviderApiMode,
  type ProviderIconPreference,
  type ProviderInstanceConfig
} from "./registry.js";

interface InstancesDiskFile {
  readonly schemaVersion: 1;
  readonly migratedLegacy?: boolean;
  readonly instances: ProviderInstanceConfig[];
  readonly continuity?: Partial<ContinuityConfig>;
}

export interface UpsertProviderInput {
  readonly instanceId?: string;
  readonly presetId: string;
  readonly label?: string;
  readonly enabled?: boolean;
  readonly baseUrl?: string;
  readonly region?: string;
  readonly apiMode?: ProviderApiMode;
  readonly extraHeaders?: Readonly<Record<string, string>>;
  readonly pinnedModels?: readonly string[];
  readonly hideNativeDuplicates?: boolean;
  readonly showChatOnlyInAgent?: boolean;
  readonly icon?: ProviderIconPreference;
}

export class ProviderInstanceStore {
  private readonly file: string;
  private instances: ProviderInstanceConfig[] = [];
  private continuity: ContinuityConfig = { ...DEFAULT_CONTINUITY_CONFIG };
  private migratedLegacy = false;

  constructor(directory: string) {
    this.file = path.join(directory, "providers-instances.json");
    this.loadFromDisk();
  }

  list(): readonly ProviderInstanceConfig[] {
    return this.instances;
  }

  get(instanceId: string): ProviderInstanceConfig | undefined {
    return this.instances.find((i) => i.instanceId === instanceId);
  }

  getContinuity(): ContinuityConfig {
    return this.continuity;
  }

  setContinuity(patch: Partial<ContinuityConfig>): ContinuityConfig {
    this.continuity = {
      geminiSignatureBridge:
        typeof patch.geminiSignatureBridge === "boolean"
          ? patch.geminiSignatureBridge
          : this.continuity.geminiSignatureBridge,
      geminiFallbackTextify:
        typeof patch.geminiFallbackTextify === "boolean"
          ? patch.geminiFallbackTextify
          : this.continuity.geminiFallbackTextify,
      maxRecentTurns:
        typeof patch.maxRecentTurns === "number" && Number.isFinite(patch.maxRecentTurns)
          ? Math.max(2, Math.min(20, Math.floor(patch.maxRecentTurns)))
          : this.continuity.maxRecentTurns
    };
    this.persistToDisk();
    return this.continuity;
  }

  /**
   * Migrates legacy `groqApiKey`/`openaiApiKey` settings into `ProviderInstanceConfig`
   * + DPAPI `KeyVault`. Returns the legacy setting keys that were safely migrated to
   * vault and may be scrubbed from plaintext `storage.json`.
   */
  migrateFromLegacyConfig(
    legacy: GeminiConfig | undefined,
    vault: KeyVault
  ): { readonly scrubbedLegacyKeys: readonly string[]; readonly changed: boolean } {
    const scrubbed: string[] = [];
    let changed = false;

    const groqKey = (legacy?.groqApiKey ?? "").trim();
    const groqUrl = (legacy?.groqBaseUrl ?? "").trim() || GROQ_DEFAULT_URL;
    const groqEnabled = legacy?.groqEnabled !== false;

    const oaKey = (legacy?.openaiApiKey ?? "").trim();
    const oaUrl = (legacy?.openaiBaseUrl ?? "").trim() || OPENAI_DEFAULT_URL;
    const oaEnabled = legacy?.openaiEnabled === true;
    const oaLabel = (legacy?.openaiLabel ?? "").trim() || "OpenAI-Compatible";

    if ((!this.migratedLegacy || groqKey !== "") && !this.get("groq")) {
      this.instances.push({
        instanceId: "groq",
        presetId: "groq",
        label: "Groq",
        enabled: groqEnabled,
        baseUrl: groqUrl,
        hideNativeDuplicates: false,
        icon: { mode: "auto" }
      });
      changed = true;
    }

    if (groqKey) {
      try {
        vault.migratePlaintextKeys([{ instanceId: "groq", rawKey: groqKey }]);
        scrubbed.push("groqApiKey");
      } catch {
        // Keep legacy plaintext key intact if vault write failed
      }
    }

    const hasLegacyOpenAi = Boolean(oaKey || oaEnabled || (oaUrl && oaUrl !== OPENAI_DEFAULT_URL));
    if (hasLegacyOpenAi && !this.migratedLegacy) {
      const targetIsOfficialOpenAi = isOpenAiOfficialHost(oaUrl);
      const targetId = targetIsOfficialOpenAi ? "openai" : "custom-legacy";
      const targetPreset = targetIsOfficialOpenAi ? "openai" : "custom";
      if (!this.get(targetId)) {
        this.instances.push({
          instanceId: targetId,
          presetId: targetPreset,
          label: targetIsOfficialOpenAi ? "OpenAI" : oaLabel,
          enabled: oaEnabled || Boolean(oaKey),
          baseUrl: oaUrl,
          hideNativeDuplicates: targetPreset === "custom",
          icon: { mode: "auto" }
        });
        changed = true;
      }
      if (oaKey) {
        try {
          vault.migratePlaintextKeys([{ instanceId: targetId, rawKey: oaKey }]);
          scrubbed.push("openaiApiKey");
        } catch {
          // Keep legacy plaintext key intact if vault write failed
        }
      }
    } else if (oaKey) {
      const targetId = isOpenAiOfficialHost(oaUrl)
        ? "openai"
        : this.get("custom-legacy")
          ? "custom-legacy"
          : "openai";
      if (this.get(targetId)) {
        try {
          vault.migratePlaintextKeys([{ instanceId: targetId, rawKey: oaKey }]);
          scrubbed.push("openaiApiKey");
        } catch {
          // Non-fatal
        }
      }
    }

    if (!this.migratedLegacy) {
      this.migratedLegacy = true;
      changed = true;
    }

    if (changed) this.persistToDisk();
    return { scrubbedLegacyKeys: scrubbed, changed };
  }

  /**
   * Keeps legacy `gemini-api-key` UI live-syncing seamlessly when the older plugin
   * calls `gemini.configure({ groqApiKey, groqBaseUrl, openaiApiKey, ... })`.
   */
  applyLegacyConfigurePatch(
    legacy: GeminiConfig | undefined,
    vault: KeyVault
  ): { readonly changedInstanceIds: readonly string[] } {
    if (!legacy) return { changedInstanceIds: [] };
    const changedIds: string[] = [];

    if (typeof legacy.groqBaseUrl === "string" || typeof legacy.groqEnabled === "boolean") {
      const prev = this.get("groq");
      const hasLegacyGroqKey = typeof legacy.groqApiKey === "string" && legacy.groqApiKey.trim() !== "";
      if (prev || legacy.groqEnabled === true || hasLegacyGroqKey) {
        const nextUrl = typeof legacy.groqBaseUrl === "string" && legacy.groqBaseUrl.trim()
          ? legacy.groqBaseUrl.trim()
          : prev?.baseUrl ?? GROQ_DEFAULT_URL;
        const nextEnabled = typeof legacy.groqEnabled === "boolean" ? legacy.groqEnabled : prev?.enabled ?? true;
        this.upsert({
          instanceId: "groq",
          presetId: "groq",
          label: prev?.label ?? "Groq",
          baseUrl: nextUrl,
          enabled: nextEnabled
        });
        if (prev && prev.baseUrl !== nextUrl) changedIds.push("groq");
      }
    }

    if (typeof legacy.groqApiKey === "string") {
      const trimmed = legacy.groqApiKey.trim();
      const prevKey = vault.getKey("groq");
      if (trimmed !== prevKey) {
        vault.setKey("groq", trimmed);
        changedIds.push("groq");
      }
    }

    const hasOaFields =
      typeof legacy.openaiApiKey === "string" ||
      typeof legacy.openaiBaseUrl === "string" ||
      typeof legacy.openaiEnabled === "boolean" ||
      typeof legacy.openaiLabel === "string";

    if (hasOaFields) {
      const rawUrl = typeof legacy.openaiBaseUrl === "string" ? legacy.openaiBaseUrl.trim() : "";
      const targetId = isOpenAiOfficialHost(rawUrl)
        ? "openai"
        : this.get("custom-legacy")
          ? "custom-legacy"
          : rawUrl
            ? "custom-legacy"
            : "openai";
      const prev = this.get(targetId);
      const nextPreset = targetId === "openai" ? "openai" : "custom";
      const nextUrl = rawUrl || prev?.baseUrl || OPENAI_DEFAULT_URL;
      const nextLabel =
        typeof legacy.openaiLabel === "string" && legacy.openaiLabel.trim()
          ? legacy.openaiLabel.trim()
          : prev?.label ?? (nextPreset === "openai" ? "OpenAI" : "OpenAI-Compatible");
      const nextEnabled =
        typeof legacy.openaiEnabled === "boolean" ? legacy.openaiEnabled : prev?.enabled ?? false;
      if (nextEnabled || (typeof legacy.openaiApiKey === "string" && legacy.openaiApiKey.trim() !== "") || prev) {
        this.upsert({
          instanceId: targetId,
          presetId: nextPreset,
          label: nextLabel,
          baseUrl: nextUrl,
          enabled: nextEnabled
        });
        if (prev && prev.baseUrl !== nextUrl) changedIds.push(targetId);
      }
      if (typeof legacy.openaiApiKey === "string") {
        const trimmed = legacy.openaiApiKey.trim();
        const prevKey = vault.getKey(targetId);
        if (trimmed !== prevKey) {
          vault.setKey(targetId, trimmed);
          changedIds.push(targetId);
        }
      }
    }

    return { changedInstanceIds: [...new Set(changedIds)] };
  }

  upsert(input: UpsertProviderInput): { readonly instance: ProviderInstanceConfig; readonly warning?: string } {
    const preset = getProviderPreset(input.presetId);
    let instanceId = input.instanceId?.trim() ? sanitizeInstanceId(input.instanceId) : "";
    if (!instanceId) {
      if (preset.id !== "custom" && !this.get(preset.id)) {
        instanceId = preset.id;
      } else {
        const base = sanitizeInstanceId(input.label || preset.id);
        instanceId = base;
        let suffix = 2;
        while (this.get(instanceId)) {
          instanceId = `${base}-${suffix}`;
          suffix += 1;
        }
      }
    }

    const prev = this.get(instanceId);
    const nextBaseUrl = (input.baseUrl ?? prev?.baseUrl ?? preset.baseUrl).trim() || preset.baseUrl;
    const warning = validateProviderBaseUrlNotice(preset, nextBaseUrl);
    const resolvedApiMode: ProviderApiMode | undefined =
      input.apiMode === "responses" || input.apiMode === "chat_completions"
        ? input.apiMode
        : prev?.apiMode;

    const next: ProviderInstanceConfig = {
      instanceId,
      presetId: preset.id,
      label: (input.label ?? prev?.label ?? preset.label).trim() || preset.label,
      enabled: typeof input.enabled === "boolean" ? input.enabled : prev?.enabled ?? true,
      baseUrl: nextBaseUrl,
      ...(input.region !== undefined
        ? input.region
          ? { region: input.region }
          : {}
        : prev?.region
          ? { region: prev.region }
          : {}),
      ...(resolvedApiMode ? { apiMode: resolvedApiMode } : {}),
      ...(input.extraHeaders !== undefined
        ? { extraHeaders: input.extraHeaders }
        : prev?.extraHeaders
          ? { extraHeaders: prev.extraHeaders }
          : {}),
      ...(input.pinnedModels !== undefined
        ? { pinnedModels: [...new Set(input.pinnedModels.map((m) => m.trim()).filter(Boolean))] }
        : prev?.pinnedModels
          ? { pinnedModels: prev.pinnedModels }
          : {}),
      hideNativeDuplicates:
        typeof input.hideNativeDuplicates === "boolean"
          ? input.hideNativeDuplicates
          : prev?.hideNativeDuplicates ?? preset.isIntermediary === true,
      showChatOnlyInAgent:
        typeof input.showChatOnlyInAgent === "boolean"
          ? input.showChatOnlyInAgent
          : prev?.showChatOnlyInAgent ?? false,
      icon: input.icon ?? prev?.icon ?? { mode: "auto" }
    };

    const idx = this.instances.findIndex((i) => i.instanceId === instanceId);
    if (idx >= 0) {
      this.instances[idx] = next;
    } else {
      this.instances.push(next);
    }
    this.persistToDisk();
    return { instance: next, ...(warning ? { warning } : {}) };
  }

  remove(instanceId: string): boolean {
    const before = this.instances.length;
    this.instances = this.instances.filter((i) => i.instanceId !== instanceId);
    if (this.instances.length !== before) {
      this.persistToDisk();
      return true;
    }
    return false;
  }

  setPinnedModel(instanceId: string, modelId: string, pinned: boolean): ProviderInstanceConfig | undefined {
    const current = this.get(instanceId);
    if (!current) return undefined;
    const cleanModel = modelId.trim();
    if (!cleanModel) return current;
    const set = new Set(current.pinnedModels ?? []);
    if (pinned) set.add(cleanModel);
    else set.delete(cleanModel);
    return this.upsert({ ...current, pinnedModels: [...set] }).instance;
  }

  toExternalProviderConfigs(vault: KeyVault): readonly ExternalProviderConfig[] {
    return this.instances.map((inst) => {
      const preset = getProviderPreset(inst.presetId);
      const apiKey = vault.getKey(inst.instanceId);
      const needsKey = preset.auth.style !== "none";
      return {
        id: inst.instanceId,
        presetId: preset.id,
        label: inst.label,
        enabled: inst.enabled && (!needsKey || apiKey !== ""),
        apiKey,
        base: parseProviderBaseUrl(inst.baseUrl, preset.baseUrl),
        preset,
        ...(inst.apiMode ? { apiMode: inst.apiMode } : {}),
        ...(inst.extraHeaders ? { extraHeaders: inst.extraHeaders } : {}),
        ...(inst.pinnedModels ? { pinnedModels: inst.pinnedModels } : {}),
        hideNativeDuplicates: inst.hideNativeDuplicates ?? preset.isIntermediary === true,
        showChatOnlyInAgent: inst.showChatOnlyInAgent ?? false
      };
    });
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.file)) return;
      const raw = fs.readFileSync(this.file, "utf8");
      if (!raw.trim()) return;
      const parsed = JSON.parse(raw) as Partial<InstancesDiskFile>;
      if (Array.isArray(parsed.instances)) {
        const cleaned: ProviderInstanceConfig[] = [];
        const seen = new Set<string>();
        for (const item of parsed.instances) {
          if (!item || typeof item !== "object") continue;
          const id = typeof item.instanceId === "string" ? sanitizeInstanceId(item.instanceId) : "";
          if (!id || seen.has(id)) continue;
          seen.add(id);
          const preset = getProviderPreset(typeof item.presetId === "string" ? item.presetId : "custom");
          cleaned.push({
            instanceId: id,
            presetId: preset.id,
            label: typeof item.label === "string" && item.label.trim() ? item.label.trim() : preset.label,
            enabled: item.enabled !== false,
            baseUrl: typeof item.baseUrl === "string" && item.baseUrl.trim() ? item.baseUrl.trim() : preset.baseUrl,
            ...(typeof item.region === "string" && item.region ? { region: item.region } : {}),
            ...(item.apiMode === "responses" || item.apiMode === "chat_completions" ? { apiMode: item.apiMode } : {}),
            ...(item.extraHeaders && typeof item.extraHeaders === "object" ? { extraHeaders: item.extraHeaders } : {}),
            ...(Array.isArray(item.pinnedModels)
              ? { pinnedModels: item.pinnedModels.filter((m): m is string => typeof m === "string" && m.trim() !== "") }
              : {}),
            hideNativeDuplicates:
              typeof item.hideNativeDuplicates === "boolean"
                ? item.hideNativeDuplicates
                : preset.isIntermediary === true,
            showChatOnlyInAgent: item.showChatOnlyInAgent === true,
            icon:
              item.icon && typeof item.icon === "object" && (item.icon.mode === "auto" || item.icon.mode === "custom" || item.icon.mode === "monogram")
                ? item.icon
                : { mode: "auto" }
          });
        }
        this.instances = cleaned;
      }
      if (parsed.continuity && typeof parsed.continuity === "object") {
        this.continuity = {
          geminiSignatureBridge:
            typeof parsed.continuity.geminiSignatureBridge === "boolean"
              ? parsed.continuity.geminiSignatureBridge
              : DEFAULT_CONTINUITY_CONFIG.geminiSignatureBridge,
          geminiFallbackTextify:
            typeof parsed.continuity.geminiFallbackTextify === "boolean"
              ? parsed.continuity.geminiFallbackTextify
              : DEFAULT_CONTINUITY_CONFIG.geminiFallbackTextify,
          maxRecentTurns:
            typeof parsed.continuity.maxRecentTurns === "number" && Number.isFinite(parsed.continuity.maxRecentTurns)
              ? Math.max(2, Math.min(20, Math.floor(parsed.continuity.maxRecentTurns)))
              : DEFAULT_CONTINUITY_CONFIG.maxRecentTurns
        };
      }
      this.migratedLegacy = parsed.migratedLegacy === true;
    } catch {
      // Non-fatal: start fresh and migrate
    }
  }

  private persistToDisk(): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const payload: InstancesDiskFile = {
        schemaVersion: 1,
        migratedLegacy: this.migratedLegacy,
        instances: this.instances,
        continuity: this.continuity
      };
      const text = `${JSON.stringify(payload, null, 2)}\n`;
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, text, "utf8");
      try {
        fs.renameSync(tmp, this.file);
      } catch {
        fs.writeFileSync(this.file, text, "utf8");
        try {
          fs.unlinkSync(tmp);
        } catch {
          // Ignore cleanup
        }
      }
    } catch {
      // Non-fatal
    }
  }
}
