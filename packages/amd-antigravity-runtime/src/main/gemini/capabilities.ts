/**
 * 4-Tier Model Capability Detector & Persistent Cache (`model-capabilities.json`).
 *
 * Priority order (section 5.1):
 *   T1: Deep probe / runtime error learning (400/413)
 *   T2: Official `/models` metadata per provider (`groq`, `openrouter`, `mistral`, `deepseek`, `xai`, `basic`)
 *   T3: Verified static preset registry defaults
 *   T4: Name-based heuristics (flagged so UI shows "Chưa kiểm tra" tooltip)
 */

import fs from "node:fs";
import path from "node:path";
import type { IncomingHttpHeaders } from "node:http";
import {
  buildProviderAuthHeaders,
  isIntermediaryNativeDuplicateModel,
  type MetadataMapKind,
  type ProviderPreset,
  type RateLimitStyle
} from "./registry.js";
import type { BaseTarget } from "./translate.js";

export type CapabilitySource = "probe" | "runtime" | "metadata" | "static" | "heuristic";

export type ReasoningCapabilityMode = "none" | "effort" | "toggle" | "always";

export interface ModelReasoningCapability {
  readonly mode: ReasoningCapabilityMode;
  readonly efforts?: readonly string[];
  readonly mandatory?: boolean;
  readonly defaultEffort?: string;
}

export interface ModelCapabilities {
  readonly chat: boolean;
  readonly tools: boolean;
  readonly parallelTools: boolean;
  readonly vision: boolean;
  readonly reasoning: ModelReasoningCapability;
  readonly contextWindow: number;
  readonly maxOutput: number;
  readonly streamUsage: boolean;
  readonly omitReasoningFormat?: boolean;
  readonly omitReasoningEffort?: boolean;
  readonly learnedInputBudget?: number;
  readonly detectedRateLimitStyle?: RateLimitStyle;
  readonly source: Readonly<Record<string, CapabilitySource>>;
  readonly checkedAt: number;
}

export interface ParsedProviderModel {
  readonly remoteModelId: string;
  readonly ownedBy?: string;
  readonly capabilities: ModelCapabilities;
  readonly isNativeDuplicate: boolean;
}

export interface DeepProbeHttpResponse {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

export type DeepProbeTransport = (
  method: string,
  endpointPath: string,
  headers: Record<string, string>,
  body?: string
) => Promise<DeepProbeHttpResponse>;

const CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

// Tiny 8x8 valid transparent PNG (~68 bytes) for low-cost vision capability probing
const PROBE_PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAACXBIWXMAAAsTAAALEwEAmpwYAAAAEklEQVR4nGNgGAWjYBSMglEAAAEgAAH8X2E8AAAAAElFTkSuQmCC";

function asRecord(v: unknown): Record<string, unknown> | undefined {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}

function asArray(v: unknown): readonly unknown[] {
  return Array.isArray(v) ? v : [];
}

function asPositiveInt(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v) && v > 0) return Math.floor(v);
  if (typeof v === "string" && /^\d+$/.test(v.trim())) {
    const n = Number.parseInt(v.trim(), 10);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  }
  return undefined;
}

function asStringList(v: unknown): string[] {
  return asArray(v)
    .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    .map((x) => x.trim().toLowerCase());
}

const NON_CHAT_PATTERNS = [
  "whisper",
  "distil-whisper",
  "playai-tts",
  "orpheus",
  "-tts",
  "/tts",
  "tts-",
  "speech",
  "transcribe",
  "audio-",
  "-audio",
  "llama-guard",
  "prompt-guard",
  "safeguard",
  "shieldgemma",
  "moderation",
  "omni-moderation",
  "embedding",
  "embed-",
  "-embed",
  "bge-",
  "e5-",
  "rerank",
  "dall-e",
  "imagen",
  "flux",
  "stable-diffusion",
  "sdxl",
  "sora",
  "veo",
  "realtime",
  "computer-use",
  "search-preview",
  "allam-",
  "canopylabs",
  "playai",
  "voxtral",
  "ocr-"
] as const;

const REASONING_PATTERNS = [
  "qwen3",
  "qwen-3",
  "qwen/qwen3",
  "qwq",
  "deepseek-r1",
  "deepseek-reasoner",
  "gpt-oss",
  "kimi-k2-thinking",
  "kimi-k2.5",
  "glm-4.5",
  "glm-5",
  "minimax-m1",
  "minimax-m2",
  "sonar-reasoning",
  "thinking",
  "reasoner",
  "magistral",
  "/o1",
  "/o3",
  "/o4"
] as const;

const VISION_PATTERNS = [
  "llama-4-scout",
  "llama-4-maverick",
  "llama-3.2-11b-vision",
  "llama-3.2-90b-vision",
  "-vision",
  "-vl",
  "vl-",
  "pixtral",
  "gpt-4o",
  "gpt-4.1",
  "gpt-5",
  "grok-2-vision",
  "grok-4",
  "claude-3",
  "claude-4",
  "gemini-2",
  "gemini-3",
  "gemini-4"
] as const;

export function heuristicIsChatModel(id: string): boolean {
  const lower = id.trim().toLowerCase();
  if (!lower) return false;
  if (NON_CHAT_PATTERNS.some((p) => lower.includes(p))) return false;
  if (/^(text-embedding|embedding|tts|whisper|dall-e|moderation|omni-moderation|gpt-image)/.test(lower)) {
    return false;
  }
  return true;
}

export function heuristicSupportsReasoning(id: string): boolean {
  const lower = id.trim().toLowerCase();
  if (REASONING_PATTERNS.some((p) => lower.includes(p))) return true;
  if (/^(o1|o3|o4)($|-)/.test(lower)) return true;
  return false;
}

export function heuristicSupportsVision(id: string): boolean {
  const lower = id.trim().toLowerCase();
  return VISION_PATTERNS.some((p) => lower.includes(p));
}

export function heuristicContextWindow(id: string): number {
  const lower = id.toLowerCase();
  if (lower.includes("gpt-4.1") || lower.includes("gpt-5")) return 200_000;
  if (lower.includes("grok-4") || lower.includes("grok-3")) return 131_072;
  if (lower.includes("llama-4") || lower.includes("llama-3.3") || lower.includes("llama-3.1")) return 131_072;
  if (lower.includes("qwen3") || lower.includes("kimi-k2") || lower.includes("gpt-oss")) return 131_072;
  if (lower.includes("deepseek")) return 128_000;
  if (lower.includes("gemma2")) return 8_192;
  return 128_000;
}

export function heuristicMaxOutput(id: string, ctx: number): number {
  const lower = id.toLowerCase();
  if (lower.includes("llama-3.3-70b")) return 32_768;
  if (lower.includes("llama-3.1-8b")) return 131_072;
  if (lower.includes("gpt-oss")) return 65_536;
  if (lower.includes("qwen3")) return 40_960;
  if (lower.includes("kimi-k2")) return 16_384;
  return Math.min(16_384, Math.max(4_096, Math.floor(ctx / 4)));
}

function defaultReasoningForPreset(id: string, preset: ProviderPreset): {
  readonly reasoning: ModelReasoningCapability;
  readonly src: CapabilitySource;
} {
  const lower = id.toLowerCase();
  if (preset.id === "deepseek") {
    if (lower.includes("reasoner") || lower.includes("r1")) {
      return {
        reasoning: { mode: "effort", efforts: ["low", "high", "max"], mandatory: true, defaultEffort: "high" },
        src: "static"
      };
    }
    return {
      reasoning: { mode: "effort", efforts: ["low", "high", "max"], defaultEffort: "high" },
      src: "static"
    };
  }
  if (preset.id === "groq") {
    if (lower.includes("gpt-oss")) {
      return {
        reasoning: { mode: "effort", efforts: ["low", "medium", "high"], defaultEffort: "medium" },
        src: "static"
      };
    }
    if (lower.includes("qwen3") || lower.includes("qwen-3")) {
      return {
        reasoning: { mode: "effort", efforts: ["none", "low", "medium", "high"], defaultEffort: "medium" },
        src: "static"
      };
    }
  }
  if (heuristicSupportsReasoning(id)) {
    const efforts = preset.quirks.reasoning.supportedEfforts ?? ["low", "medium", "high"];
    return {
      reasoning: { mode: "effort", efforts, defaultEffort: "medium" },
      src: "heuristic"
    };
  }
  return { reasoning: { mode: "none" }, src: "heuristic" };
}

/**
 * Parses `/models` (or xAI `/language-models`) JSON according to the provider's
 * verified metadata schema, merging any T1 cached capabilities on top.
 */
export function parseModelsByMetadataMap(
  metadataMap: MetadataMapKind,
  preset: ProviderPreset,
  rawBody: string | Buffer,
  cachedLookup?: (modelId: string) => ModelCapabilities | undefined
): readonly ParsedProviderModel[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(typeof rawBody === "string" ? rawBody : rawBody.toString("utf8"));
  } catch {
    return [];
  }

  const root = asRecord(parsed);
  const rawList = Array.isArray(parsed)
    ? parsed
    : Array.isArray(root?.["data"])
      ? (root["data"] as readonly unknown[])
      : Array.isArray(root?.["models"])
        ? (root["models"] as readonly unknown[])
        : [];

  const seen = new Set<string>();
  const out: ParsedProviderModel[] = [];

  for (const item of rawList) {
    const rec = asRecord(item);
    if (!rec) continue;
    const id = typeof rec["id"] === "string" ? rec["id"].trim() : "";
    if (!id || seen.has(id)) continue;

    if (rec["active"] === false || rec["archived"] === true) continue;
    const rawType = typeof rec["type"] === "string" ? rec["type"].toLowerCase() : "";
    if (rawType && ["embedding", "audio", "image", "tts", "stt", "moderation", "video"].includes(rawType)) {
      continue;
    }

    const ownedBy = typeof rec["owned_by"] === "string" ? rec["owned_by"].trim() : undefined;
    const source: Record<string, CapabilitySource> = {};

    let chat = heuristicIsChatModel(id);
    source["chat"] = "heuristic";

    let tools = true;
    source["tools"] = "heuristic";

    let parallelTools = true;
    source["parallelTools"] = "heuristic";

    let vision = heuristicSupportsVision(id);
    source["vision"] = "heuristic";

    let contextWindow = heuristicContextWindow(id);
    source["contextWindow"] = "heuristic";

    let maxOutput = heuristicMaxOutput(id, contextWindow);
    source["maxOutput"] = "heuristic";

    const defR = defaultReasoningForPreset(id, preset);
    let reasoning: ModelReasoningCapability = defR.reasoning;
    source["reasoning"] = defR.src;

    let streamUsage = preset.quirks.streamOptions !== false;
    source["streamUsage"] = preset.quirks.streamOptions !== null ? "static" : "heuristic";

    if (metadataMap === "groq") {
      const ctx = asPositiveInt(rec["context_window"]);
      if (ctx) {
        contextWindow = ctx;
        source["contextWindow"] = "metadata";
      }
      const maxComp = asPositiveInt(rec["max_completion_tokens"]);
      if (maxComp) {
        maxOutput = maxComp;
        source["maxOutput"] = "metadata";
      }
    } else if (metadataMap === "openrouter") {
      const ctx = asPositiveInt(rec["context_length"]);
      if (ctx) {
        contextWindow = ctx;
        source["contextWindow"] = "metadata";
      }
      const topProvider = asRecord(rec["top_provider"]);
      const maxComp = asPositiveInt(topProvider?.["max_completion_tokens"]);
      if (maxComp) {
        maxOutput = maxComp;
        source["maxOutput"] = "metadata";
      }
      const arch = asRecord(rec["architecture"]);
      const inMods = asStringList(arch?.["input_modalities"]);
      const outMods = asStringList(arch?.["output_modalities"]);
      if (outMods.length > 0) {
        chat = outMods.includes("text");
        source["chat"] = "metadata";
      }
      if (inMods.length > 0) {
        vision = inMods.includes("image");
        source["vision"] = "metadata";
      }
      const supportedParams = asStringList(rec["supported_parameters"]);
      if (supportedParams.length > 0) {
        tools = supportedParams.includes("tools");
        source["tools"] = "metadata";
      }
      const reasoningMeta = asRecord(rec["reasoning"]);
      if (reasoningMeta) {
        const efforts = asStringList(reasoningMeta["supported_efforts"]);
        const mandatory = reasoningMeta["mandatory"] === true;
        const defaultEffort = typeof reasoningMeta["default_effort"] === "string" ? reasoningMeta["default_effort"] : undefined;
        if (efforts.length > 0) {
          reasoning = {
            mode: "effort",
            efforts,
            ...(mandatory ? { mandatory: true } : {}),
            ...(defaultEffort ? { defaultEffort } : {})
          };
          source["reasoning"] = "metadata";
        } else if (supportedParams.includes("reasoning") || supportedParams.includes("include_reasoning")) {
          reasoning = {
            mode: "effort",
            efforts: ["low", "medium", "high"],
            ...(mandatory ? { mandatory: true } : {})
          };
          source["reasoning"] = "metadata";
        }
      } else if (supportedParams.length > 0 && !supportedParams.includes("reasoning") && !supportedParams.includes("include_reasoning")) {
        reasoning = { mode: "none" };
        source["reasoning"] = "metadata";
      }
    } else if (metadataMap === "mistral") {
      const caps = asRecord(rec["capabilities"]);
      if (caps) {
        if (typeof caps["completion_chat"] === "boolean") {
          chat = caps["completion_chat"];
          source["chat"] = "metadata";
        }
        if (typeof caps["function_calling"] === "boolean") {
          tools = caps["function_calling"];
          source["tools"] = "metadata";
        }
        if (typeof caps["vision"] === "boolean") {
          vision = caps["vision"];
          source["vision"] = "metadata";
        }
      }
      const ctx = asPositiveInt(rec["max_context_length"]);
      if (ctx) {
        contextWindow = ctx;
        source["contextWindow"] = "metadata";
      }
    } else if (metadataMap === "xai") {
      const inMods = asStringList(rec["input_modalities"]);
      const outMods = asStringList(rec["output_modalities"]);
      if (outMods.length > 0) {
        chat = outMods.includes("text");
        source["chat"] = "metadata";
      }
      if (inMods.length > 0) {
        vision = inMods.includes("image");
        source["vision"] = "metadata";
      }
      const ctx = asPositiveInt(rec["context_length"]) ?? asPositiveInt(rec["max_prompt_length"]);
      if (ctx) {
        contextWindow = ctx;
        source["contextWindow"] = "metadata";
      }
    } else if (metadataMap === "deepseek") {
      const ctx =
        asPositiveInt(rec["context_window"]) ??
        asPositiveInt(rec["context_length"]) ??
        asPositiveInt(rec["max_context_length"]);
      if (ctx) {
        contextWindow = ctx;
        source["contextWindow"] = "metadata";
      }
      const maxComp = asPositiveInt(rec["max_output_tokens"]) ?? asPositiveInt(rec["max_completion_tokens"]);
      if (maxComp) {
        maxOutput = maxComp;
        source["maxOutput"] = "metadata";
      }
      const efforts = asStringList(rec["supported_efforts"] ?? asRecord(rec["reasoning"])?.["supported_efforts"]);
      if (efforts.length > 0) {
        reasoning = { mode: "effort", efforts, defaultEffort: "high" };
        source["reasoning"] = "metadata";
      }
    } else if (metadataMap === "github") {
      const inMods = asStringList(rec["supported_input_modalities"]);
      const outMods = asStringList(rec["supported_output_modalities"]);
      if (outMods.length > 0) {
        chat = outMods.includes("text");
        source["chat"] = "metadata";
      }
      if (inMods.length > 0) {
        vision = inMods.includes("image");
        source["vision"] = "metadata";
      }
      const caps = asStringList(rec["capabilities"]);
      if (caps.length > 0) {
        tools = caps.includes("tool-calling") || caps.includes("tools") || caps.includes("function-calling");
        source["tools"] = "metadata";
        if (caps.includes("reasoning")) {
          reasoning = { mode: "effort", efforts: ["low", "medium", "high"], defaultEffort: "medium" };
          source["reasoning"] = "metadata";
        }
      }
      const limits = asRecord(rec["limits"]);
      const ctx = asPositiveInt(limits?.["max_input_tokens"]) ?? asPositiveInt(rec["context_length"]);
      if (ctx) {
        contextWindow = ctx;
        source["contextWindow"] = "metadata";
      }
      const maxComp = asPositiveInt(limits?.["max_output_tokens"]);
      if (maxComp) {
        maxOutput = maxComp;
        source["maxOutput"] = "metadata";
      }
    } else if (metadataMap === "lmstudio") {
      const modelType = typeof rec["type"] === "string" ? rec["type"].toLowerCase() : "";
      if (modelType && modelType !== "llm" && modelType !== "vlm") {
        chat = false;
        source["chat"] = "metadata";
      }
      const ctx =
        asPositiveInt(rec["max_context_length"]) ??
        asPositiveInt(rec["loaded_context_length"]) ??
        asPositiveInt(rec["context_length"]);
      if (ctx) {
        contextWindow = ctx;
        source["contextWindow"] = "metadata";
      }
      const caps = asRecord(rec["capabilities"]);
      if (caps) {
        if (typeof caps["vision"] === "boolean") {
          vision = caps["vision"];
          source["vision"] = "metadata";
        }
        if (typeof caps["trained_for_tool_use"] === "boolean") {
          tools = caps["trained_for_tool_use"];
          source["tools"] = "metadata";
        }
      }
      if (rec["reasoning"] === true || rec["thinking"] === true) {
        reasoning = { mode: "effort", efforts: ["low", "medium", "high"], defaultEffort: "medium" };
        source["reasoning"] = "metadata";
      }
    } else if (metadataMap === "ollama") {
      const ctx = asPositiveInt(rec["context_length"]) ?? asPositiveInt(rec["context_window"]);
      if (ctx) {
        contextWindow = ctx;
        source["contextWindow"] = "metadata";
      }
    } else {
      const ctx =
        asPositiveInt(rec["context_window"]) ??
        asPositiveInt(rec["context_length"]) ??
        asPositiveInt(rec["max_context_length"]);
      if (ctx) {
        contextWindow = ctx;
        source["contextWindow"] = "metadata";
      }
      const maxComp = asPositiveInt(rec["max_completion_tokens"]) ?? asPositiveInt(rec["max_output_tokens"]);
      if (maxComp) {
        maxOutput = maxComp;
        source["maxOutput"] = "metadata";
      }
    }

    if (!chat) continue;
    seen.add(id);

    let caps: ModelCapabilities = {
      chat,
      tools,
      parallelTools,
      vision,
      reasoning,
      contextWindow,
      maxOutput,
      streamUsage,
      source,
      checkedAt: Date.now()
    };

    // Merge T1 (probe / runtime learned) overrides on top of T2/T3/T4
    const cached = cachedLookup?.(id);
    if (cached) {
      caps = mergeCapabilities(caps, cached);
    }

    out.push({
      remoteModelId: id,
      ...(ownedBy ? { ownedBy } : {}),
      capabilities: caps,
      isNativeDuplicate: preset.isIntermediary === true && isIntermediaryNativeDuplicateModel(id, ownedBy)
    });
  }

  return out;
}

const SOURCE_RANK: Readonly<Record<CapabilitySource, number>> = {
  probe: 5,
  runtime: 4,
  metadata: 3,
  static: 2,
  heuristic: 1
};

export function mergeCapabilities(base: ModelCapabilities, overlay: ModelCapabilities): ModelCapabilities {
  const pick = <K extends keyof ModelCapabilities>(field: K): ModelCapabilities[K] => {
    const baseRank = SOURCE_RANK[base.source[field as string] ?? "heuristic"] ?? 1;
    const overRank = SOURCE_RANK[overlay.source[field as string] ?? "heuristic"] ?? 1;
    return overRank >= baseRank ? overlay[field] : base[field];
  };

  const mergedSource: Record<string, CapabilitySource> = { ...base.source };
  for (const [k, v] of Object.entries(overlay.source)) {
    const baseRank = SOURCE_RANK[mergedSource[k] ?? "heuristic"] ?? 1;
    const overRank = SOURCE_RANK[v] ?? 1;
    if (overRank >= baseRank) mergedSource[k] = v;
  }

  return {
    chat: pick("chat"),
    tools: pick("tools"),
    parallelTools: pick("parallelTools"),
    vision: pick("vision"),
    reasoning: pick("reasoning"),
    contextWindow: pick("contextWindow"),
    maxOutput: pick("maxOutput"),
    streamUsage: pick("streamUsage"),
    ...(overlay.omitReasoningFormat || base.omitReasoningFormat ? { omitReasoningFormat: true } : {}),
    ...(overlay.omitReasoningEffort || base.omitReasoningEffort ? { omitReasoningEffort: true } : {}),
    ...(overlay.learnedInputBudget !== undefined
      ? { learnedInputBudget: overlay.learnedInputBudget }
      : base.learnedInputBudget !== undefined
        ? { learnedInputBudget: base.learnedInputBudget }
        : {}),
    ...(overlay.detectedRateLimitStyle
      ? { detectedRateLimitStyle: overlay.detectedRateLimitStyle }
      : base.detectedRateLimitStyle
        ? { detectedRateLimitStyle: base.detectedRateLimitStyle }
        : {}),
    source: mergedSource,
    checkedAt: Math.max(base.checkedAt, overlay.checkedAt)
  };
}

export function isHeuristicOnlyCapability(caps: ModelCapabilities): boolean {
  return Object.values(caps.source).every((s) => s === "heuristic");
}

export function isAgentEligible(caps: ModelCapabilities, presetAgentReady: boolean): boolean {
  return caps.chat && caps.tools && caps.contextWindow >= 16_384 && presetAgentReady;
}

/**
 * Enriches an Ollama model's capabilities using `POST /api/show` JSON output
 * (`capabilities: ["completion", "tools", "vision", "thinking"]` and `model_info["*.context_length"]`).
 */
export function enrichOllamaModelFromShow(base: ModelCapabilities, rawBody: string | Buffer): ModelCapabilities {
  let parsed: unknown;
  try {
    parsed = JSON.parse(typeof rawBody === "string" ? rawBody : rawBody.toString("utf8"));
  } catch {
    return base;
  }
  const rec = asRecord(parsed);
  if (!rec) return base;

  const capsList = asStringList(rec["capabilities"]);
  const source: Record<string, CapabilitySource> = { ...base.source };
  let tools = base.tools;
  let vision = base.vision;
  let reasoning = base.reasoning;
  let contextWindow = base.contextWindow;

  if (capsList.length > 0) {
    tools = capsList.includes("tools");
    source["tools"] = "metadata";
    vision = capsList.includes("vision");
    source["vision"] = "metadata";
    if (capsList.includes("thinking") || capsList.includes("reasoning")) {
      reasoning = { mode: "effort", efforts: ["low", "medium", "high"], defaultEffort: "medium" };
      source["reasoning"] = "metadata";
    } else {
      reasoning = { mode: "none" };
      source["reasoning"] = "metadata";
    }
  }

  const modelInfo = asRecord(rec["model_info"]);
  if (modelInfo) {
    for (const [k, v] of Object.entries(modelInfo)) {
      if (k.endsWith(".context_length") || k === "context_length") {
        const n = asPositiveInt(v);
        if (n) {
          contextWindow = n;
          source["contextWindow"] = "metadata";
          break;
        }
      }
    }
  }

  return {
    ...base,
    tools,
    vision,
    reasoning,
    contextWindow,
    source,
    checkedAt: Date.now()
  };
}

export class CapabilityStore {
  private readonly file: string;
  private readonly map = new Map<string, ModelCapabilities>();

  constructor(directory: string) {
    this.file = path.join(directory, "model-capabilities.json");
    this.loadFromDisk();
  }

  private key(instanceId: string, modelId: string): string {
    return `${instanceId}:${modelId}`;
  }

  get(instanceId: string, modelId: string, now = Date.now()): ModelCapabilities | undefined {
    const hit = this.map.get(this.key(instanceId, modelId));
    if (!hit) return undefined;
    if (now - hit.checkedAt > CACHE_TTL_MS) {
      this.map.delete(this.key(instanceId, modelId));
      return undefined;
    }
    return hit;
  }

  set(instanceId: string, modelId: string, caps: ModelCapabilities): void {
    const k = this.key(instanceId, modelId);
    const prev = this.map.get(k);
    this.map.set(k, prev ? mergeCapabilities(prev, caps) : caps);
    this.persistToDisk();
  }

  recordRuntimeLearning(
    instanceId: string,
    modelId: string,
    patch: {
      readonly tools?: boolean;
      readonly streamUsage?: boolean;
      readonly omitReasoningFormat?: boolean;
      readonly omitReasoningEffort?: boolean;
      readonly learnedInputBudget?: number;
      readonly detectedRateLimitStyle?: RateLimitStyle;
    }
  ): void {
    const k = this.key(instanceId, modelId);
    const prev = this.map.get(k) ?? {
      chat: true,
      tools: true,
      parallelTools: true,
      vision: false,
      reasoning: { mode: "none" as const },
      contextWindow: 128_000,
      maxOutput: 16_384,
      streamUsage: true,
      source: {},
      checkedAt: Date.now()
    };
    const nextSource: Record<string, CapabilitySource> = { ...prev.source };
    if (typeof patch.tools === "boolean") nextSource["tools"] = "runtime";
    if (typeof patch.streamUsage === "boolean") nextSource["streamUsage"] = "runtime";
    if (patch.omitReasoningEffort) nextSource["reasoning"] = "runtime";

    this.map.set(k, {
      ...prev,
      ...(typeof patch.tools === "boolean" ? { tools: patch.tools } : {}),
      ...(typeof patch.streamUsage === "boolean" ? { streamUsage: patch.streamUsage } : {}),
      ...(patch.omitReasoningFormat ? { omitReasoningFormat: true } : {}),
      ...(patch.omitReasoningEffort ? { omitReasoningEffort: true, reasoning: { mode: "none" } } : {}),
      ...(patch.learnedInputBudget !== undefined ? { learnedInputBudget: patch.learnedInputBudget } : {}),
      ...(patch.detectedRateLimitStyle ? { detectedRateLimitStyle: patch.detectedRateLimitStyle } : {}),
      source: nextSource,
      checkedAt: Date.now()
    });
    this.persistToDisk();
  }

  invalidateInstance(instanceId: string): void {
    const prefix = `${instanceId}:`;
    let removed = false;
    for (const k of [...this.map.keys()]) {
      if (k.startsWith(prefix)) {
        this.map.delete(k);
        removed = true;
      }
    }
    if (removed) this.persistToDisk();
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.file)) return;
      const parsed = JSON.parse(fs.readFileSync(this.file, "utf8")) as {
        schemaVersion?: number;
        entries?: Record<string, ModelCapabilities>;
      };
      if (!parsed?.entries || typeof parsed.entries !== "object") return;
      const schemaVersion = typeof parsed.schemaVersion === "number" ? parsed.schemaVersion : 1;
      const now = Date.now();
      let droppedLegacyPoison = false;
      for (const [k, v] of Object.entries(parsed.entries)) {
        if (!v || typeof v !== "object" || typeof v.checkedAt !== "number") continue;
        if (now - v.checkedAt > CACHE_TTL_MS) continue;
        // Schema v1 deepProbe used max_completion_tokens=16 which truncated reasoning models
        // (e.g. openai/gpt-oss-120b, openai/gpt-oss-20b) before emitting tool_calls, falsely
        // persisting `tools: false`. Drop only those poisoned entries on migration to v2.
        const isLikelyReasoningKey =
          v.reasoning?.mode !== "none" || /gpt-oss|qwen|r1|reasoning|think|o1|o3|o4/i.test(k);
        if (schemaVersion < 2 && v.tools === false && v.source?.["tools"] === "probe" && isLikelyReasoningKey) {
          droppedLegacyPoison = true;
          continue;
        }
        this.map.set(k, v);
      }
      if (droppedLegacyPoison) {
        this.persistToDisk();
      }
    } catch {
      // Non-fatal
    }
  }

  private persistToDisk(): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const entries: Record<string, ModelCapabilities> = {};
      for (const [k, v] of this.map.entries()) entries[k] = v;
      const text = `${JSON.stringify({ schemaVersion: 2, updatedAt: Date.now(), entries }, null, 2)}\n`;
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, text, "utf8");
      try {
        fs.renameSync(tmp, this.file);
      } catch {
        fs.writeFileSync(this.file, text, "utf8");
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

function hasRateLimitHeaders(headers: IncomingHttpHeaders): boolean {
  return Boolean(
    headers["x-ratelimit-limit-requests"] ||
      headers["x-ratelimit-remaining-requests"] ||
      headers["x-ratelimit-limit-tokens"] ||
      headers["x-ratelimit-remaining-tokens"]
  );
}

/**
 * Deep-probes a single `(provider, modelId)` using minimal <=16-token requests.
 * Stops immediately on HTTP 429 so quotas are respected.
 */
export async function deepProbeModel(
  preset: ProviderPreset,
  apiKey: string,
  extraHeaders: Readonly<Record<string, string>> | undefined,
  modelId: string,
  existing: ModelCapabilities,
  transport: DeepProbeTransport
): Promise<{ readonly capabilities: ModelCapabilities; readonly rateLimited: boolean }> {
  const headers = {
    "content-type": "application/json",
    ...buildProviderAuthHeaders(preset, apiKey, extraHeaders)
  };
  const chatPath = preset.endpoints.chat || "/chat/completions";
  const maxField = preset.quirks.maxTokensField || "max_completion_tokens";

  let tools = existing.tools;
  let parallelTools = existing.parallelTools;
  let vision = existing.vision;
  let reasoning: ModelReasoningCapability = existing.reasoning;
  let streamUsage = existing.streamUsage;
  let detectedRateLimitStyle = existing.detectedRateLimitStyle;
  let rateLimited = false;
  const source: Record<string, CapabilitySource> = { ...existing.source };

  const runProbe = async (payload: Record<string, unknown>): Promise<DeepProbeHttpResponse | undefined> => {
    try {
      const res = await transport("POST", chatPath, headers, JSON.stringify(payload));
      if (preset.rateLimit.style === "none" && hasRateLimitHeaders(res.headers)) {
        detectedRateLimitStyle = "openai_headers";
      }
      if (res.status === 429) {
        rateLimited = true;
        return undefined;
      }
      return res;
    } catch {
      return undefined;
    }
  };

  const isLikelyReasoning =
    existing.reasoning.mode !== "none" || /gpt-oss|qwen|r1|reasoning|think|\bo[134]\b/i.test(modelId);
  const toolMaxTokens = isLikelyReasoning ? 256 : 64;
  const lowReasoningExtra: Record<string, unknown> =
    isLikelyReasoning && preset.quirks.reasoning.param === "reasoning_effort"
      ? { reasoning_effort: "low" }
      : {};

  // 1. Single tool probe (`ping`)
  const pingToolDef = [
    {
      type: "function",
      function: { name: "ping", description: "Ping probe", parameters: { type: "object", properties: {} } }
    }
  ];
  const toolRes = await runProbe({
    model: modelId,
    messages: [{ role: "user", content: "Call ping tool now." }],
    tools: pingToolDef,
    tool_choice: "auto",
    ...lowReasoningExtra,
    [maxField]: toolMaxTokens,
    stream: false
  });
  if (rateLimited) return { capabilities: existing, rateLimited: true };
  if (toolRes) {
    if (toolRes.status === 200) {
      try {
        const parsed = JSON.parse(toolRes.body) as {
          choices?: Array<{
            finish_reason?: string;
            message?: { tool_calls?: Array<{ function?: { name?: string } }> };
          }>;
        };
        const choice = parsed.choices?.[0];
        const tcName = choice?.message?.tool_calls?.[0]?.function?.name;
        if (tcName === "ping") {
          tools = true;
          source["tools"] = "probe";
        } else if (choice?.finish_reason === "length") {
          // Reasoning budget hit max tokens before emitting tool_calls — do not falsely mark tools=false
        } else {
          // Retry once with explicit function tool_choice before concluding tools are unsupported
          const forcedRes = await runProbe({
            model: modelId,
            messages: [{ role: "user", content: "Call ping tool now." }],
            tools: pingToolDef,
            tool_choice: { type: "function", function: { name: "ping" } },
            ...lowReasoningExtra,
            [maxField]: toolMaxTokens,
            stream: false
          });
          if (rateLimited) return { capabilities: existing, rateLimited: true };
          if (forcedRes && forcedRes.status === 200) {
            try {
              const forcedParsed = JSON.parse(forcedRes.body) as {
                choices?: Array<{
                  finish_reason?: string;
                  message?: { tool_calls?: Array<{ function?: { name?: string } }> };
                }>;
              };
              const forcedChoice = forcedParsed.choices?.[0];
              const forcedTc = forcedChoice?.message?.tool_calls?.[0]?.function?.name;
              if (forcedTc === "ping") {
                tools = true;
                source["tools"] = "probe";
              } else if (forcedChoice?.finish_reason !== "length") {
                tools = false;
                source["tools"] = "probe";
              }
            } catch {
              // Keep existing if response was unparseable
            }
          } else if (forcedRes && forcedRes.status === 400) {
            tools = false;
            source["tools"] = "probe";
          }
        }
      } catch {
        // Keep existing if response was unparseable
      }
    } else if (toolRes.status === 400) {
      tools = false;
      source["tools"] = "probe";
    }
  }

  // 2. Parallel tools probe (`a`, `b`) — only if single tool passed
  if (tools) {
    const parRes = await runProbe({
      model: modelId,
      messages: [{ role: "user", content: "Call both tools a and b in one turn." }],
      tools: [
        { type: "function", function: { name: "a", description: "A", parameters: { type: "object", properties: {} } } },
        { type: "function", function: { name: "b", description: "B", parameters: { type: "object", properties: {} } } }
      ],
      ...lowReasoningExtra,
      [maxField]: toolMaxTokens,
      stream: false
    });
    if (rateLimited) return { capabilities: { ...existing, tools, source, checkedAt: Date.now() }, rateLimited: true };
    if (parRes && parRes.status === 200) {
      try {
        const parsed = JSON.parse(parRes.body) as {
          choices?: Array<{ finish_reason?: string; message?: { tool_calls?: unknown[] } }>;
        };
        const choice = parsed.choices?.[0];
        const count = choice?.message?.tool_calls?.length ?? 0;
        if (count >= 2) {
          parallelTools = true;
          source["parallelTools"] = "probe";
        } else if (choice?.finish_reason !== "length") {
          parallelTools = false;
          source["parallelTools"] = "probe";
        }
      } catch {
        // Keep existing
      }
    }
  } else {
    parallelTools = false;
    source["parallelTools"] = "probe";
  }

  // 3. Vision probe (8x8 PNG data URI)
  const visRes = await runProbe({
    model: modelId,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: "ok?" },
          { type: "image_url", image_url: { url: PROBE_PNG_DATA_URI } }
        ]
      }
    ],
    [maxField]: 8,
    stream: false
  });
  if (!rateLimited && visRes) {
    vision = visRes.status === 200;
    source["vision"] = "probe";
  }

  // 4. Reasoning probe (lowest effort)
  if (!rateLimited) {
    const rPayload: Record<string, unknown> = {
      model: modelId,
      messages: [{ role: "user", content: "1+1=?" }],
      [maxField]: 16,
      stream: false
    };
    if (preset.quirks.reasoning.param === "deepseek_thinking") {
      rPayload["thinking"] = { type: "enabled" };
      rPayload["reasoning_effort"] = "low";
    } else if (preset.quirks.reasoning.param === "openrouter_reasoning") {
      rPayload["reasoning"] = { effort: "low" };
    } else if (preset.quirks.reasoning.param === "reasoning_effort") {
      rPayload["reasoning_effort"] = "low";
    }
    const rRes = await runProbe(rPayload);
    if (!rateLimited && rRes) {
      if (rRes.status === 200) {
        const efforts = preset.quirks.reasoning.supportedEfforts ?? ["low", "medium", "high"];
        reasoning = { mode: "effort", efforts };
        source["reasoning"] = "probe";
      } else if (rRes.status === 400) {
        // Retry plain call to check for always-on reasoning output
        const plainRes = await runProbe({
          model: modelId,
          messages: [{ role: "user", content: "1+1=?" }],
          [maxField]: 16,
          stream: false
        });
        if (!rateLimited && plainRes && plainRes.status === 200) {
          const hasAlwaysReasoning =
            plainRes.body.includes('"reasoning"') ||
            plainRes.body.includes('"reasoning_content"') ||
            plainRes.body.includes('"type":"thinking"') ||
            plainRes.body.includes("<think>");
          reasoning = hasAlwaysReasoning ? { mode: "always" } : { mode: "none" };
          source["reasoning"] = "probe";
        }
      }
    }
  }

  // 5. Stream usage probe
  if (!rateLimited) {
    const sRes = await runProbe({
      model: modelId,
      messages: [{ role: "user", content: "hi" }],
      [maxField]: 4,
      stream: true,
      stream_options: { include_usage: true }
    });
    if (!rateLimited && sRes) {
      streamUsage = sRes.status === 200 && sRes.body.includes('"usage"');
      source["streamUsage"] = "probe";
    }
  }

  return {
    capabilities: {
      ...existing,
      tools,
      parallelTools,
      vision,
      reasoning,
      streamUsage,
      ...(detectedRateLimitStyle ? { detectedRateLimitStyle } : {}),
      source,
      checkedAt: Date.now()
    },
    rateLimited
  };
}

export type _UnusedBaseTargetRef = BaseTarget;
