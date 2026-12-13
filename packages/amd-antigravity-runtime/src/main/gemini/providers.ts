/**
 * Multi-Provider External API Registry & Model Catalog (AMD+ Engine V2.0.0).
 *
 * Supports all verified Wave-1 presets (Groq, OpenAI, xAI, Mistral, DeepSeek,
 * OpenRouter, Cerebras) plus unlimited Custom OpenAI-Compatible providers.
 *
 * Key guarantees:
 * 1. Parses `/models` via provider-specific metadata schemas (T1..T4 capabilities)
 *    and strictly filters non-chat / duplicate Gemini-Claude models (configurable).
 * 2. Allocates stable protobuf `MODEL_PLACEHOLDER_M1551..M1649` (99 slots; up to 8
 *    per instance + pinned models; overflow prioritizes pinned -> recent -> rank)
 *    plus dynamic router `MODEL_PLACEHOLDER_M1550`.
 * 3. Supports per-session model selection keyed by Antigravity `sessionId`.
 * 4. Persists `external-models-map.json` with BOTH `byEnum`/`byAlias` (for Rust
 *    token-usage scanner) AND `models` (fixing startup disk hydration).
 */

import fs from "node:fs";
import path from "node:path";
import {
  isAgentEligible,
  isHeuristicOnlyCapability,
  parseModelsByMetadataMap,
  type ModelCapabilities
} from "./capabilities.js";
import { getProviderPreset, type ProviderPreset } from "./registry.js";
import { GEMINI_PROVIDER, type BaseTarget } from "./translate.js";

export type ExternalProviderId = string;
export type CatalogDisplayMode = "append" | "only_external";

export interface ExternalProviderConfig {
  readonly id: ExternalProviderId;
  readonly presetId: string;
  readonly label: string;
  readonly enabled: boolean;
  readonly apiKey: string;
  readonly base: BaseTarget;
  readonly preset: ProviderPreset;
  readonly apiMode?: "chat_completions" | "responses";
  readonly extraHeaders?: Readonly<Record<string, string>>;
  readonly pinnedModels?: readonly string[];
  readonly hideNativeDuplicates?: boolean;
  readonly showChatOnlyInAgent?: boolean;
}

export interface DiscoveredExternalModel {
  readonly providerId: ExternalProviderId;
  readonly presetId: string;
  readonly providerLabel: string;
  readonly remoteModelId: string;
  readonly displayName: string;
  readonly modelProvider: string;
  readonly maxTokens: number;
  readonly maxOutputTokens: number;
  readonly supportsThinking: boolean;
  readonly supportsImages: boolean;
  readonly supportsTools: boolean;
  readonly reasoningEfforts?: readonly string[];
  readonly reasoningMandatory?: boolean;
  readonly agentEligible: boolean;
  readonly heuristicOnly: boolean;
  readonly pinned?: boolean;
  readonly capabilities: ModelCapabilities;
  readonly ownedBy?: string;
}

export interface ExternalModelEntry extends DiscoveredExternalModel {
  readonly alias: string;
  readonly modelEnum: string;
  readonly numericEnum: number;
  readonly slotAssigned: boolean;
}

export interface PersistedExternalModelInfo {
  readonly modelId: string;
  readonly remoteModelId: string;
  readonly displayName: string;
  readonly providerId: string;
  readonly presetId: string;
  readonly providerLabel: string;
  readonly contextWindow: number;
  readonly maxOutputTokens: number;
}

export const GROQ_DEFAULT_URL = "https://api.groq.com/openai/v1";
export const OPENAI_DEFAULT_URL = "https://api.openai.com/v1";

/** Valid placeholder enum range verified inside Antigravity language_server.exe (M1000..M1650). */
export const EXTERNAL_ROUTER_ENUM = "MODEL_PLACEHOLDER_M1550";
export const EXTERNAL_ROUTER_ALIAS = "amd-byok-groq-active";
const EXTERNAL_ENUM_START = 1551;
const EXTERNAL_ENUM_END = 1649;
const MAX_ENUM_SLOTS = EXTERNAL_ENUM_END - EXTERNAL_ENUM_START + 1; // 99
const DEFAULT_SLOTS_PER_INSTANCE = 8;
const SESSION_MODEL_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/** Parses an OpenAI-compatible base URL with fallback to the provider's official default. */
export function parseProviderBaseUrl(raw: string | undefined, defaultUrl: string): BaseTarget {
  const fallbackUrl = new URL(defaultUrl);
  const fallback: BaseTarget = {
    secure: fallbackUrl.protocol === "https:",
    host: fallbackUrl.hostname,
    port: fallbackUrl.port === "" ? undefined : Number(fallbackUrl.port),
    prefix: fallbackUrl.pathname.replace(/\/+$/, ""),
    origin: `${fallbackUrl.protocol}//${fallbackUrl.host}${fallbackUrl.pathname.replace(/\/+$/, "")}`,
    problem: undefined
  };

  const text = (raw ?? "").trim();
  if (text === "") return fallback;

  const refused = (problem: string): BaseTarget => ({ ...fallback, problem });
  if (/\{[a-z0-9_-]+\}/i.test(text)) {
    return refused(`URL vẫn còn placeholder (vd {resource}) — hãy thay bằng địa chỉ thực tế.`);
  }

  let parsed: URL;
  try {
    parsed = new URL(text);
  } catch {
    return refused(`URL máy chủ không hợp lệ; đang dùng mặc định ${fallback.origin}.`);
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return refused(`URL phải bắt đầu bằng https://; đang dùng mặc định ${fallback.origin}.`);
  }
  if (!parsed.hostname) {
    return refused(`URL thiếu tên miền máy chủ; đang dùng mặc định ${fallback.origin}.`);
  }
  if (parsed.protocol === "http:" && !LOOPBACK_HOSTS.has(parsed.hostname)) {
    return refused(`Chỉ cho phép http:// trên máy cục bộ (localhost/127.0.0.1); đang dùng mặc định ${fallback.origin}.`);
  }

  let prefix = parsed.pathname.replace(/\/+$/, "");
  prefix = prefix
    .replace(/\/chat\/completions$/i, "")
    .replace(/\/responses$/i, "")
    .replace(/\/models$/i, "");

  return {
    secure: parsed.protocol === "https:",
    host: parsed.hostname,
    port: parsed.port === "" ? undefined : Number(parsed.port),
    prefix,
    origin: `${parsed.protocol}//${parsed.host}${prefix}`,
    problem: undefined
  };
}

function asRecord(v: unknown): Record<string, unknown> | undefined {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}

export function inferModelProviderEnum(id: string, ownedBy?: string): string {
  const text = `${id} ${ownedBy ?? ""}`.toLowerCase();
  if (text.includes("deepseek")) return "MODEL_PROVIDER_DEEPSEEK";
  if (text.includes("kimi") || text.includes("moonshot")) return "MODEL_PROVIDER_KIMI";
  if (text.includes("glm") || text.includes("zhipu")) return "MODEL_PROVIDER_GLM";
  if (text.includes("grok") || text.includes("xai")) return "MODEL_PROVIDER_XAI";
  if (text.includes("claude") || text.includes("anthropic")) return "MODEL_PROVIDER_ANTHROPIC";
  if (text.includes("gemini") || text.includes("gemma") || text.includes("google")) return "MODEL_PROVIDER_GOOGLE";
  if (text.includes("openai") || text.includes("gpt-")) return "MODEL_PROVIDER_OPENAI";
  return "MODEL_PROVIDER_ANTIGRAVITY";
}

export function prettifyModelSegment(rawId: string): string {
  const base = rawId.includes("/") ? rawId.slice(rawId.lastIndexOf("/") + 1) : rawId;
  return base
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => {
      if (/^(gpt|oss|moe|vl|it|r1|v\d|q\d)$/i.test(part)) return part.toUpperCase();
      if (/^\d+[a-z]\d*[a-z]?$/i.test(part)) return part.toUpperCase();
      if (/^\d+(?:\.\d+)?$/.test(part)) return part;
      return `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`;
    })
    .join(" ");
}

export function modelRankScore(id: string): number {
  const lower = id.toLowerCase();
  if (lower.includes("gpt-5")) return 105;
  if (lower.includes("o3") || lower.includes("o4-mini")) return 102;
  if (lower.includes("llama-3.3-70b-versatile")) return 100;
  if (lower.includes("gpt-4.1") || lower.includes("gpt-4o")) return 98;
  if (lower.includes("grok-4") || lower.includes("grok-3")) return 97;
  if (lower.includes("openai/gpt-oss-120b")) return 96;
  if (lower.includes("deepseek-reasoner") || lower.includes("deepseek-r1")) return 95;
  if (lower.includes("deepseek-chat")) return 94;
  if (lower.includes("qwen/qwen3-32b") || lower.includes("qwen3.8")) return 94;
  if (lower.includes("mistral-large") || lower.includes("magistral")) return 93;
  if (lower.includes("kimi-k2")) return 92;
  if (lower.includes("llama-4-maverick")) return 90;
  if (lower.includes("llama-4-scout")) return 88;
  if (lower.includes("mistral-medium") || lower.includes("mistral-small") || lower.includes("devstral")) return 86;
  if (lower.includes("openai/gpt-oss-20b")) return 84;
  if (lower.includes("llama-3.1-8b-instant")) return 78;
  if (lower.includes("compound")) return 70;
  return 50;
}

/**
 * Parses an OpenAI-compatible `GET /models` (or `/language-models`) response using
 * the provider's verified metadata map and capability store.
 */
export function filterSupportedChatModels(
  providerOrId: ExternalProviderConfig | ExternalProviderId,
  providerLabelOrBody: string | Buffer,
  maybeBody?: string | Buffer,
  cachedLookup?: (modelId: string) => ModelCapabilities | undefined
): readonly DiscoveredExternalModel[] {
  let providerId: string;
  let presetId: string;
  let providerLabel: string;
  let preset: ProviderPreset;
  let body: string | Buffer;
  let pinnedSet = new Set<string>();
  let hideNativeDuplicates = false;
  let showChatOnlyInAgent = false;

  if (typeof providerOrId === "string") {
    providerId = providerOrId;
    presetId = providerOrId;
    preset = getProviderPreset(providerOrId);
    providerLabel = typeof providerLabelOrBody === "string" ? providerLabelOrBody : preset.label;
    body = maybeBody ?? "";
    hideNativeDuplicates = preset.isIntermediary === true;
  } else {
    providerId = providerOrId.id;
    presetId = providerOrId.presetId;
    preset = providerOrId.preset;
    providerLabel = providerOrId.label;
    body = providerLabelOrBody;
    pinnedSet = new Set(providerOrId.pinnedModels ?? []);
    hideNativeDuplicates = providerOrId.hideNativeDuplicates ?? preset.isIntermediary === true;
    showChatOnlyInAgent = providerOrId.showChatOnlyInAgent === true;
  }

  const parsed = parseModelsByMetadataMap(preset.metadataMap, preset, body, cachedLookup);
  const models: DiscoveredExternalModel[] = [];

  for (const item of parsed) {
    if (hideNativeDuplicates && item.isNativeDuplicate && !pinnedSet.has(item.remoteModelId)) {
      continue;
    }
    const caps = item.capabilities;
    if (caps.contextWindow < 16_384 && !pinnedSet.has(item.remoteModelId)) {
      continue;
    }
    const agentEligible = isAgentEligible(caps, preset.agentReady);
    if (!agentEligible && !showChatOnlyInAgent && !pinnedSet.has(item.remoteModelId)) {
      continue;
    }

    const pretty = prettifyModelSegment(item.remoteModelId);
    const displayName = `${providerLabel} · ${pretty}`;
    const supportsThinking = caps.reasoning.mode !== "none";

    models.push({
      providerId,
      presetId,
      providerLabel,
      remoteModelId: item.remoteModelId,
      displayName,
      modelProvider: inferModelProviderEnum(item.remoteModelId, item.ownedBy),
      maxTokens: caps.contextWindow,
      maxOutputTokens: caps.maxOutput,
      supportsThinking,
      supportsImages: caps.vision,
      supportsTools: caps.tools,
      ...(caps.reasoning.efforts ? { reasoningEfforts: caps.reasoning.efforts } : {}),
      ...(caps.reasoning.mandatory ? { reasoningMandatory: true } : {}),
      agentEligible,
      heuristicOnly: isHeuristicOnlyCapability(caps),
      pinned: pinnedSet.has(item.remoteModelId),
      capabilities: caps,
      ...(item.ownedBy ? { ownedBy: item.ownedBy } : {})
    });
  }

  models.sort((a, b) => {
    const pinDiff = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
    if (pinDiff !== 0) return pinDiff;
    const rankDiff = modelRankScore(b.remoteModelId) - modelRankScore(a.remoteModelId);
    if (rankDiff !== 0) return rankDiff;
    return a.remoteModelId.localeCompare(b.remoteModelId);
  });

  return models;
}

function sanitizeAliasSegment(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 72);
}

interface SessionSelectionRecord {
  readonly providerId: ExternalProviderId;
  readonly remoteModelId: string;
  readonly reasoningEffort?: string;
  readonly updatedAt: number;
}

// ── ExternalModelCatalog (Stable 99-Slot Allocation + Per-Session Selection) ──

export class ExternalModelCatalog {
  private readonly byEnum = new Map<string, ExternalModelEntry>();
  private readonly byAlias = new Map<string, ExternalModelEntry>();
  private readonly allEntries = new Map<string, ExternalModelEntry>();
  /** Persistent `instanceId:modelId` -> enum index so model selection survives refreshes. */
  private readonly allocatedSlot = new Map<string, number>();
  private readonly recentlyUsedAt = new Map<string, number>();
  private readonly lastFetchAt = new Map<ExternalProviderId, number>();
  private readonly lastKeySig = new Map<ExternalProviderId, string>();
  private readonly modelsByProvider = new Map<ExternalProviderId, readonly DiscoveredExternalModel[]>();
  private readonly reasoningEffortByModel = new Map<string, string>();
  private readonly sessionSelections = new Map<string, SessionSelectionRecord>();
  private selectedOverride: { providerId: ExternalProviderId; remoteModelId: string } | undefined;
  private directory: string | undefined;

  selectModel(
    providerId: ExternalProviderId,
    remoteModelId: string,
    reasoningEffort?: string,
    sessionId?: string
  ): ExternalModelEntry | undefined {
    const cleanId = remoteModelId.trim();
    if (!cleanId) return undefined;
    const key = `${providerId}:${cleanId}`;
    this.recentlyUsedAt.set(key, Date.now());
    this.selectedOverride = { providerId, remoteModelId: cleanId };
    if (reasoningEffort) {
      this.reasoningEffortByModel.set(key, reasoningEffort);
    }
    const cleanSession = (sessionId ?? "").trim();
    if (cleanSession) {
      this.sessionSelections.set(cleanSession, {
        providerId,
        remoteModelId: cleanId,
        ...(reasoningEffort ? { reasoningEffort } : {}),
        updatedAt: Date.now()
      });
      this.persistSessionSelections();
    }
    return this.findByProviderAndRemoteId(providerId, cleanId);
  }

  getReasoningEffort(
    providerId: ExternalProviderId,
    remoteModelId: string,
    sessionId?: string
  ): string {
    const cleanSession = (sessionId ?? "").trim();
    if (cleanSession) {
      const rec = this.sessionSelections.get(cleanSession);
      if (rec && rec.providerId === providerId && rec.remoteModelId === remoteModelId && rec.reasoningEffort) {
        return rec.reasoningEffort;
      }
    }
    return this.reasoningEffortByModel.get(`${providerId}:${remoteModelId}`) ?? "medium";
  }

  getSelectedModel(sessionId?: string): ExternalModelEntry | undefined {
    const cleanSession = (sessionId ?? "").trim();
    if (cleanSession) {
      const rec = this.sessionSelections.get(cleanSession);
      if (rec) {
        const hit = this.findByProviderAndRemoteId(rec.providerId, rec.remoteModelId);
        if (hit) return hit;
      }
    }
    if (this.selectedOverride) {
      const hit = this.findByProviderAndRemoteId(
        this.selectedOverride.providerId,
        this.selectedOverride.remoteModelId
      );
      if (hit) return hit;
    }
    return this.entriesForProvider("groq")[0] ?? this.entries()[0];
  }

  markUsed(providerId: ExternalProviderId, remoteModelId: string): void {
    this.recentlyUsedAt.set(`${providerId}:${remoteModelId}`, Date.now());
  }

  findByProviderAndRemoteId(
    providerId: ExternalProviderId,
    remoteModelId: string
  ): ExternalModelEntry | undefined {
    return this.allEntries.get(`${providerId}:${remoteModelId}`);
  }

  isStale(provider: ExternalProviderConfig, ttlMs: number, now = Date.now()): boolean {
    const keySig = `${provider.base.origin}|${provider.apiKey.length}:${provider.apiKey.slice(-6)}|${(provider.pinnedModels ?? []).join(",")}|${provider.hideNativeDuplicates ? 1 : 0}`;
    if (this.lastKeySig.get(provider.id) !== keySig) return true;
    const fetched = this.lastFetchAt.get(provider.id) ?? 0;
    return fetched === 0 || now - fetched >= ttlMs;
  }

  clearProvider(providerId: ExternalProviderId): void {
    this.modelsByProvider.delete(providerId);
    this.lastFetchAt.delete(providerId);
    this.lastKeySig.delete(providerId);
    this.rebuildIndexes();
  }

  /**
   * Hydrates previously discovered models from `external-models-map.json` AND
   * per-session selections from `session-models.json` at launch.
   */
  hydrateFromDisk(directory: string, providers: readonly ExternalProviderConfig[]): void {
    this.directory = directory;
    this.hydrateSessionSelections(directory);

    const file = path.join(directory, "external-models-map.json");
    try {
      if (!fs.existsSync(file)) return;
      type HydratedModelRecord = {
        providerId?: string;
        presetId?: string;
        providerLabel?: string;
        remoteModelId?: string;
        displayName?: string;
        maxTokens?: number;
        maxOutputTokens?: number;
        supportsThinking?: boolean;
        supportsImages?: boolean;
        supportsTools?: boolean;
        reasoningEfforts?: string[];
        reasoningMandatory?: boolean;
        agentEligible?: boolean;
        heuristicOnly?: boolean;
        pinned?: boolean;
      };
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as {
        models?: HydratedModelRecord[];
        byAlias?: Record<string, Partial<PersistedExternalModelInfo>>;
      };

      // Support both new `models[]` array and legacy `byAlias` fallback
      const rawModels: HydratedModelRecord[] = Array.isArray(parsed?.models)
        ? parsed.models
        : parsed?.byAlias && typeof parsed.byAlias === "object"
          ? Object.values(parsed.byAlias).map((v): HydratedModelRecord => ({
              providerId: v.providerId,
              presetId: v.presetId,
              providerLabel: v.providerLabel,
              remoteModelId: v.remoteModelId,
              displayName: v.displayName,
              maxTokens: v.contextWindow,
              maxOutputTokens: v.maxOutputTokens
            }))
          : [];

      if (rawModels.length === 0) return;

      for (const p of providers) {
        if (!p.enabled) continue;
        if ((this.modelsByProvider.get(p.id)?.length ?? 0) > 0) continue;
        const seen = new Set<string>();
        const matched: DiscoveredExternalModel[] = [];
        for (const rec of rawModels) {
          if (rec.providerId !== p.id || typeof rec.remoteModelId !== "string" || !rec.remoteModelId) continue;
          if (seen.has(rec.remoteModelId)) continue;
          seen.add(rec.remoteModelId);
          const maxTokens = typeof rec.maxTokens === "number" && rec.maxTokens >= 16_384 ? rec.maxTokens : 128_000;
          const maxOutputTokens = typeof rec.maxOutputTokens === "number" && rec.maxOutputTokens > 0 ? rec.maxOutputTokens : 16_384;
          const supportsThinking = typeof rec.supportsThinking === "boolean" ? rec.supportsThinking : false;
          const supportsImages = typeof rec.supportsImages === "boolean" ? rec.supportsImages : false;
          const supportsTools = typeof rec.supportsTools === "boolean" ? rec.supportsTools : true;
          const caps: ModelCapabilities = {
            chat: true,
            tools: supportsTools,
            parallelTools: supportsTools,
            vision: supportsImages,
            reasoning: supportsThinking
              ? {
                  mode: "effort",
                  ...(Array.isArray(rec.reasoningEfforts) ? { efforts: rec.reasoningEfforts } : {}),
                  ...(rec.reasoningMandatory ? { mandatory: true } : {})
                }
              : { mode: "none" },
            contextWindow: maxTokens,
            maxOutput: maxOutputTokens,
            streamUsage: p.preset.quirks.streamOptions !== false,
            source: {},
            checkedAt: 0
          };
          matched.push({
            providerId: p.id,
            presetId: p.presetId,
            providerLabel: p.label,
            remoteModelId: rec.remoteModelId,
            displayName:
              typeof rec.displayName === "string" && rec.displayName
                ? rec.displayName
                : `${p.label} · ${prettifyModelSegment(rec.remoteModelId)}`,
            modelProvider: inferModelProviderEnum(rec.remoteModelId),
            maxTokens,
            maxOutputTokens,
            supportsThinking,
            supportsImages,
            supportsTools,
            ...(Array.isArray(rec.reasoningEfforts) ? { reasoningEfforts: rec.reasoningEfforts } : {}),
            ...(rec.reasoningMandatory ? { reasoningMandatory: true } : {}),
            agentEligible: typeof rec.agentEligible === "boolean" ? rec.agentEligible : true,
            heuristicOnly: typeof rec.heuristicOnly === "boolean" ? rec.heuristicOnly : true,
            pinned: rec.pinned === true || (p.pinnedModels?.includes(rec.remoteModelId) ?? false),
            capabilities: caps
          });
        }
        if (matched.length > 0) {
          this.modelsByProvider.set(p.id, matched);
        }
      }
      this.rebuildIndexes();
    } catch {
      // Non-fatal
    }
  }

  setProviderModels(
    provider: ExternalProviderConfig,
    models: readonly DiscoveredExternalModel[],
    now = Date.now()
  ): readonly ExternalModelEntry[] {
    const keySig = `${provider.base.origin}|${provider.apiKey.length}:${provider.apiKey.slice(-6)}|${(provider.pinnedModels ?? []).join(",")}|${provider.hideNativeDuplicates ? 1 : 0}`;
    this.lastKeySig.set(provider.id, keySig);
    this.lastFetchAt.set(provider.id, now);
    this.modelsByProvider.set(provider.id, models);
    this.rebuildIndexes();
    return this.entriesForProvider(provider.id);
  }

  entries(): readonly ExternalModelEntry[] {
    return [...this.allEntries.values()];
  }

  slottedEntries(): readonly ExternalModelEntry[] {
    return [...this.byEnum.values()];
  }

  entriesForProvider(providerId: ExternalProviderId): readonly ExternalModelEntry[] {
    return [...this.allEntries.values()].filter((e) => e.providerId === providerId);
  }

  resolve(sourceEnum: string, outerModelAlias?: string, sessionId?: string): ExternalModelEntry | undefined {
    if (sourceEnum === EXTERNAL_ROUTER_ENUM || outerModelAlias === EXTERNAL_ROUTER_ALIAS) {
      return this.getSelectedModel(sessionId);
    }
    if (sourceEnum) {
      const hit = this.byEnum.get(sourceEnum);
      if (hit) return hit;
    }
    if (outerModelAlias) {
      const byAlias = this.byAlias.get(outerModelAlias);
      if (byAlias) return byAlias;
    }
    return undefined;
  }

  /**
   * Allocates up to 99 stable slots across all active instances:
   * - Up to 8 top-ranked models per instance + all pinned models are candidates.
   * - If candidates > 99, sorts by `pinned -> recentlyUsedAt -> modelRankScore`.
   * - Models beyond 99 slots still remain selectable via the dynamic router `M1550`.
   */
  private rebuildIndexes(): void {
    this.byEnum.clear();
    this.byAlias.clear();
    this.allEntries.clear();

    const slotCandidates: DiscoveredExternalModel[] = [];
    const overflowCandidates: DiscoveredExternalModel[] = [];

    for (const models of this.modelsByProvider.values()) {
      let unpinnedTaken = 0;
      for (const m of models) {
        if (m.pinned || unpinnedTaken < DEFAULT_SLOTS_PER_INSTANCE) {
          slotCandidates.push(m);
          if (!m.pinned) unpinnedTaken += 1;
        } else {
          overflowCandidates.push(m);
        }
      }
    }

    slotCandidates.sort((a, b) => {
      const pinDiff = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
      if (pinDiff !== 0) return pinDiff;
      const recA = this.recentlyUsedAt.get(`${a.providerId}:${a.remoteModelId}`) ?? 0;
      const recB = this.recentlyUsedAt.get(`${b.providerId}:${b.remoteModelId}`) ?? 0;
      if (recB !== recA) return recB - recA;
      const rankDiff = modelRankScore(b.remoteModelId) - modelRankScore(a.remoteModelId);
      if (rankDiff !== 0) return rankDiff;
      return `${a.providerId}:${a.remoteModelId}`.localeCompare(`${b.providerId}:${b.remoteModelId}`);
    });

    const selectedForSlots = slotCandidates.slice(0, MAX_ENUM_SLOTS);
    const remainingOverflow = [...slotCandidates.slice(MAX_ENUM_SLOTS), ...overflowCandidates];

    // Reclaim slots from models no longer in `selectedForSlots` so 99-slot pool never exhausts permanently
    const activeSlotKeys = new Set(selectedForSlots.map((m) => `${m.providerId}:${m.remoteModelId}`));
    const usedSlots = new Set<number>();
    for (const [k, slot] of [...this.allocatedSlot.entries()]) {
      if (activeSlotKeys.has(k)) {
        usedSlots.add(slot);
      } else {
        this.allocatedSlot.delete(k);
      }
    }

    const allocateFreeSlot = (stableKey: string): number | undefined => {
      const existing = this.allocatedSlot.get(stableKey);
      if (existing !== undefined) return existing;
      for (let slot = EXTERNAL_ENUM_START; slot <= EXTERNAL_ENUM_END; slot += 1) {
        if (!usedSlots.has(slot)) {
          usedSlots.add(slot);
          this.allocatedSlot.set(stableKey, slot);
          return slot;
        }
      }
      return undefined;
    };

    for (const m of selectedForSlots) {
      const stableKey = `${m.providerId}:${m.remoteModelId}`;
      const slot = allocateFreeSlot(stableKey);
      const alias = `amd-byok-${m.providerId}--${sanitizeAliasSegment(m.remoteModelId)}`;
      if (slot !== undefined) {
        const modelEnum = `MODEL_PLACEHOLDER_M${slot}`;
        const numericEnum = 1000 + slot;
        const entry: ExternalModelEntry = { ...m, alias, modelEnum, numericEnum, slotAssigned: true };
        this.byEnum.set(modelEnum, entry);
        this.byAlias.set(alias, entry);
        this.allEntries.set(stableKey, entry);
      } else {
        const entry: ExternalModelEntry = {
          ...m,
          alias,
          modelEnum: EXTERNAL_ROUTER_ENUM,
          numericEnum: 2550,
          slotAssigned: false
        };
        this.byAlias.set(alias, entry);
        this.allEntries.set(stableKey, entry);
      }
    }

    for (const m of remainingOverflow) {
      const stableKey = `${m.providerId}:${m.remoteModelId}`;
      const alias = `amd-byok-${m.providerId}--${sanitizeAliasSegment(m.remoteModelId)}`;
      const entry: ExternalModelEntry = {
        ...m,
        alias,
        modelEnum: EXTERNAL_ROUTER_ENUM,
        numericEnum: 2550,
        slotAssigned: false
      };
      this.byAlias.set(alias, entry);
      this.allEntries.set(stableKey, entry);
    }
  }

  injectIntoCatalog(body: string | Buffer, mode: CatalogDisplayMode): string | undefined {
    const activeEntries = this.slottedEntries();

    let parsed: unknown;
    try {
      parsed = JSON.parse(typeof body === "string" ? body : body.toString("utf8"));
    } catch {
      return undefined;
    }

    const data = asRecord(parsed);
    const models = asRecord(data?.["models"]);
    if (!data || !models) return undefined;

    const selectedRouterTarget = this.getSelectedModel();
    const routerLabel = selectedRouterTarget
      ? `${selectedRouterTarget.providerLabel} · Active (${selectedRouterTarget.remoteModelId})`
      : "AI Providers · Active";

    models[EXTERNAL_ROUTER_ALIAS] = {
      displayName: routerLabel,
      model: EXTERNAL_ROUTER_ENUM,
      apiProvider: GEMINI_PROVIDER,
      modelProvider: selectedRouterTarget?.modelProvider ?? "MODEL_PROVIDER_ANTIGRAVITY",
      recommended: false,
      disabled: false,
      isInternal: false,
      maxTokens: selectedRouterTarget?.maxTokens ?? 131_072,
      maxOutputTokens: selectedRouterTarget?.maxOutputTokens ?? 32_768,
      supportsImages: selectedRouterTarget?.supportsImages ?? false,
      supportsVideo: false,
      supportsPdf: false,
      supportedMimeTypes: selectedRouterTarget?.supportsImages
        ? { "text/plain": true, "image/png": true, "image/jpeg": true, "image/webp": true }
        : { "text/plain": true },
      supportsThinking: selectedRouterTarget?.supportsThinking ?? true,
      supportsRawThinking: selectedRouterTarget?.supportsThinking ?? true,
      supportsThoughtCirculation: false,
      supportsCumulativeContext: true,
      supportsEstimateTokenCounter: true,
      supportsMidConversationDeveloperInstructions: false,
      thinkingBudget: 16_384,
      minThinkingBudget: 0,
      quotaInfo: { remainingFraction: 1 },
      tagTitle: selectedRouterTarget?.providerLabel ?? "BYOK",
      tagDescription: "Định tuyến động Đa nhà cung cấp AI (AMD+ Engine V2.0.0)",
      description: "AMD+ Dynamic External Router Slot"
    };

    const groupedByProvider = new Map<string, { label: string; aliases: string[] }>();

    for (const entry of activeEntries) {
      models[entry.alias] = {
        displayName: entry.displayName,
        model: entry.modelEnum,
        apiProvider: GEMINI_PROVIDER,
        modelProvider: entry.modelProvider,
        recommended: true,
        disabled: false,
        isInternal: false,
        maxTokens: entry.maxTokens,
        maxOutputTokens: entry.maxOutputTokens,
        supportsImages: entry.supportsImages,
        supportsVideo: false,
        supportsPdf: false,
        supportedMimeTypes: entry.supportsImages
          ? { "text/plain": true, "image/png": true, "image/jpeg": true, "image/webp": true }
          : { "text/plain": true },
        supportsThinking: entry.supportsThinking,
        supportsRawThinking: entry.supportsThinking,
        supportsThoughtCirculation: false,
        supportsCumulativeContext: true,
        supportsEstimateTokenCounter: true,
        supportsMidConversationDeveloperInstructions: false,
        thinkingBudget: entry.supportsThinking ? 16_384 : 0,
        minThinkingBudget: 0,
        quotaInfo: { remainingFraction: 1 },
        tagTitle: entry.providerLabel,
        tagDescription: `Chạy qua ${entry.providerLabel} API Key (AMD+ Engine V2.0.0)`,
        description: `${entry.remoteModelId} · Context ${Math.round(entry.maxTokens / 1024)}K · ${entry.providerLabel}`
      };

      const bucket = groupedByProvider.get(entry.providerId) ?? {
        label: `${entry.providerLabel} API`,
        aliases: []
      };
      bucket.aliases.push(entry.alias);
      groupedByProvider.set(entry.providerId, bucket);
    }

    const injectedGroups = [...groupedByProvider.values()].map((b) => ({
      displayName: b.label,
      modelIds: b.aliases
    }));

    const existingSorts = Array.isArray(data["agentModelSorts"])
      ? (data["agentModelSorts"] as Record<string, unknown>[])
      : [];

    if (mode === "only_external" && activeEntries.length > 0) {
      data["agentModelSorts"] = [{ displayName: "Recommended", groups: injectedGroups }];
      if (activeEntries[0]) data["defaultAgentModelId"] = activeEntries[0].alias;
    } else if (existingSorts.length > 0) {
      const allInjectedAliases = [EXTERNAL_ROUTER_ALIAS, ...activeEntries.map((e) => e.alias)];
      const firstSort = asRecord(existingSorts[0]);
      if (firstSort) {
        const prevGroups = Array.isArray(firstSort["groups"])
          ? (firstSort["groups"] as Record<string, unknown>[])
          : [];
        const firstGroup = prevGroups.length > 0 ? asRecord(prevGroups[0]) : undefined;
        if (firstGroup && Array.isArray(firstGroup["modelIds"])) {
          const existingIds = (firstGroup["modelIds"] as unknown[]).filter(
            (id): id is string => typeof id === "string" && id.length > 0
          );
          const merged = [...existingIds];
          const seenIds = new Set(existingIds);
          for (const alias of allInjectedAliases) {
            if (!seenIds.has(alias)) {
              merged.push(alias);
              seenIds.add(alias);
            }
          }
          firstGroup["modelIds"] = merged;
        } else if (prevGroups.length > 0) {
          firstSort["groups"] = [...prevGroups, ...injectedGroups];
        } else if (injectedGroups.length > 0) {
          firstSort["groups"] = injectedGroups;
        }
      }
    } else if (injectedGroups.length > 0) {
      data["agentModelSorts"] = [{ displayName: "Recommended", groups: injectedGroups }];
    }

    return JSON.stringify(data);
  }

  /**
   * Exports enum -> real model metadata to `%APPDATA%\BetterGravity\gemini\external-models-map.json`
   * (preserving `byEnum` / `byAlias` for Rust `scanner.rs`, plus `models` for instant hydration).
   */
  persistModelMap(directory: string): void {
    this.directory = directory;
    const file = path.join(directory, "external-models-map.json");
    const byEnum: Record<string, PersistedExternalModelInfo> = {};
    const byAlias: Record<string, PersistedExternalModelInfo> = {};
    const models: Array<Record<string, unknown>> = [];

    for (const entry of this.entries()) {
      const info: PersistedExternalModelInfo = {
        modelId: `${entry.providerId}/${entry.remoteModelId}`,
        remoteModelId: entry.remoteModelId,
        displayName: entry.displayName,
        providerId: entry.providerId,
        presetId: entry.presetId,
        providerLabel: entry.providerLabel,
        contextWindow: entry.maxTokens,
        maxOutputTokens: entry.maxOutputTokens
      };
      if (entry.slotAssigned) {
        byEnum[entry.modelEnum] = info;
        byEnum[String(entry.numericEnum)] = info;
      }
      byAlias[entry.alias] = info;
      byAlias[info.modelId] = info;
      models.push({
        providerId: entry.providerId,
        presetId: entry.presetId,
        providerLabel: entry.providerLabel,
        remoteModelId: entry.remoteModelId,
        displayName: entry.displayName,
        maxTokens: entry.maxTokens,
        maxOutputTokens: entry.maxOutputTokens,
        supportsThinking: entry.supportsThinking,
        supportsImages: entry.supportsImages,
        supportsTools: entry.supportsTools,
        ...(entry.reasoningEfforts ? { reasoningEfforts: entry.reasoningEfforts } : {}),
        ...(entry.reasoningMandatory ? { reasoningMandatory: true } : {}),
        agentEligible: entry.agentEligible,
        heuristicOnly: entry.heuristicOnly,
        pinned: entry.pinned === true
      });
    }

    try {
      fs.mkdirSync(directory, { recursive: true });
      const payload = JSON.stringify({ updatedAtMs: Date.now(), byEnum, byAlias, models }, null, 2);
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, payload, "utf8");
      try {
        fs.renameSync(tmp, file);
      } catch {
        fs.writeFileSync(file, payload, "utf8");
        try {
          fs.unlinkSync(tmp);
        } catch {
          // Ignore
        }
      }
    } catch {
      // Non-fatal
    }
  }

  private hydrateSessionSelections(directory: string): void {
    const file = path.join(directory, "session-models.json");
    try {
      if (!fs.existsSync(file)) return;
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as {
        sessions?: Record<string, SessionSelectionRecord>;
      };
      if (!parsed?.sessions || typeof parsed.sessions !== "object") return;
      const cutoff = Date.now() - SESSION_MODEL_TTL_MS;
      for (const [sid, rec] of Object.entries(parsed.sessions)) {
        if (!rec || typeof rec.providerId !== "string" || typeof rec.remoteModelId !== "string") continue;
        if (typeof rec.updatedAt === "number" && rec.updatedAt < cutoff) continue;
        this.sessionSelections.set(sid, rec);
      }
    } catch {
      // Non-fatal
    }
  }

  private persistSessionSelections(): void {
    if (!this.directory) return;
    const file = path.join(this.directory, "session-models.json");
    try {
      const cutoff = Date.now() - SESSION_MODEL_TTL_MS;
      const sessions: Record<string, SessionSelectionRecord> = {};
      for (const [sid, rec] of this.sessionSelections.entries()) {
        if (rec.updatedAt < cutoff) {
          this.sessionSelections.delete(sid);
          continue;
        }
        sessions[sid] = rec;
      }
      fs.mkdirSync(this.directory, { recursive: true });
      const text = JSON.stringify({ updatedAtMs: Date.now(), sessions }, null, 2);
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, text, "utf8");
      try {
        fs.renameSync(tmp, file);
      } catch {
        fs.writeFileSync(file, text, "utf8");
        try {
          fs.unlinkSync(tmp);
        } catch {
          // Ignore
        }
      }
    } catch {
      // Non-fatal
    }
  }
}
