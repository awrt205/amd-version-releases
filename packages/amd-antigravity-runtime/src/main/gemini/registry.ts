/**
 * Verified Multi-Provider Registry (Wave 1 + Custom) & Instance Config Helpers.
 *
 * All endpoint URLs, reasoning parameters, and rate-limit conventions are grounded
 * in official provider documentation verified on 2026-12-12.
 */

import registryData from "./providers.registry.json";

export type AuthStyle =
  | { readonly style: "bearer" }
  | { readonly style: "header"; readonly name: string }
  | { readonly style: "none" };

export type RateLimitStyle = "groq_day" | "openai_headers" | "openrouter_key" | "none";

export type MetadataMapKind =
  | "groq"
  | "openrouter"
  | "mistral"
  | "deepseek"
  | "xai"
  | "github"
  | "ollama"
  | "lmstudio"
  | "basic";

export type ReplayReasoningKind = "none" | "reasoning_content" | "reasoning_details" | "encrypted_reasoning";

export type ProviderApiMode = "chat_completions" | "responses";

export interface ProviderReasoningQuirk {
  readonly param: "reasoning_effort" | "deepseek_thinking" | "openrouter_reasoning" | "moonshot_thinking" | "none";
  readonly perModel: boolean;
  readonly formatParam?: "reasoning_format";
  readonly omitFormatFor?: readonly string[];
  readonly supportedEfforts?: readonly string[];
  readonly qwen3Efforts?: readonly string[];
  readonly effortMap?: Readonly<Record<string, string>>;
}

export interface ProviderQuirks {
  readonly maxTokensField: "max_completion_tokens" | "max_tokens";
  readonly streamOptions: boolean | null;
  readonly reasoning: ProviderReasoningQuirk;
  readonly reasoningOutput: readonly string[];
  readonly replayReasoning: ReplayReasoningKind;
  readonly toolCallId: string;
  readonly disallowFields?: readonly string[];
  readonly defaultInputBudget?: number;
  readonly chatCompletionsDeprecated?: boolean;
  readonly supportsResponsesApi?: boolean;
  readonly stripThinkingInHistory?: boolean;
  readonly inlineImagesOnly?: boolean;
  readonly omitImageDetail?: boolean;
  readonly stripQueryParams?: readonly string[];
  readonly requiresDeploymentModel?: boolean;
  readonly defaultDummyApiKey?: string;
}

export interface ProviderRegionOption {
  readonly id: string;
  readonly label: string;
  readonly baseUrl: string;
}

export interface ProviderPreset {
  readonly id: string;
  readonly label: string;
  readonly wave: number;
  readonly baseUrl: string;
  readonly regions: readonly ProviderRegionOption[] | null;
  readonly auth: AuthStyle;
  readonly extraHeaders: Readonly<Record<string, string>>;
  readonly endpoints: {
    readonly models: string;
    readonly modelsOriginPath?: string | null;
    readonly modelsFallback?: string;
    readonly modelDetail: string | null;
    readonly modelDetailOriginPath?: string | null;
    readonly chat: string;
    readonly responses?: string | null;
    readonly keyInfo: string | null;
  };
  readonly keyHint: {
    readonly prefix: string | null;
    readonly keysUrl: string | null;
  };
  readonly rateLimit: {
    readonly style: RateLimitStyle;
  };
  readonly metadataMap: MetadataMapKind;
  readonly isIntermediary?: boolean;
  readonly quirks: ProviderQuirks;
  readonly agentReady: boolean;
  readonly verifiedAt: string;
  readonly notes: string;
  readonly docs: readonly string[];
}

export interface ProviderIconPreference {
  readonly mode: "auto" | "custom" | "monogram";
  readonly customRef?: string;
}

export interface ProviderInstanceConfig {
  readonly instanceId: string;
  readonly presetId: string;
  readonly label: string;
  readonly enabled: boolean;
  readonly baseUrl: string;
  readonly region?: string;
  readonly apiMode?: ProviderApiMode;
  readonly extraHeaders?: Readonly<Record<string, string>>;
  readonly pinnedModels?: readonly string[];
  readonly hideNativeDuplicates?: boolean;
  readonly showChatOnlyInAgent?: boolean;
  readonly icon?: ProviderIconPreference;
}

export interface ContinuityConfig {
  readonly geminiSignatureBridge: boolean;
  readonly geminiFallbackTextify: boolean;
  readonly maxRecentTurns: number;
}

export const DEFAULT_CONTINUITY_CONFIG: ContinuityConfig = {
  geminiSignatureBridge: true,
  geminiFallbackTextify: false,
  maxRecentTurns: 6
};

const PRESETS: readonly ProviderPreset[] = (registryData as { readonly presets: readonly ProviderPreset[] }).presets;
const PRESET_BY_ID = new Map<string, ProviderPreset>(PRESETS.map((p) => [p.id, p]));

export const CUSTOM_PRESET: ProviderPreset = PRESET_BY_ID.get("custom")!;

export function listProviderPresets(): readonly ProviderPreset[] {
  return PRESETS;
}

export function getProviderPreset(presetId: string | undefined): ProviderPreset {
  if (!presetId) return CUSTOM_PRESET;
  return PRESET_BY_ID.get(presetId.trim().toLowerCase()) ?? CUSTOM_PRESET;
}

export function hasProviderPreset(presetId: string): boolean {
  return PRESET_BY_ID.has(presetId.trim().toLowerCase());
}

/**
 * Warns if a custom provider URL points at Google Gemini or Anthropic Claude,
 * which Antigravity natively supports without BYOK translation.
 */
export function detectNativeOverlapWarning(rawUrl: string | undefined): string | undefined {
  const text = (rawUrl ?? "").trim();
  if (!text) return undefined;
  try {
    const parsed = new URL(text);
    const host = parsed.hostname.toLowerCase();
    if (host === "api.anthropic.com" || host.endsWith(".anthropic.com")) {
      return "Antigravity đã hỗ trợ sẵn Claude gốc — không cần thêm làm nhà cung cấp ngoài.";
    }
    if (host === "generativelanguage.googleapis.com" || host === "daily-cloudcode-pa.googleapis.com") {
      return "Antigravity đã hỗ trợ sẵn Gemini gốc — không cần thêm làm nhà cung cấp ngoài.";
    }
  } catch {
    // URL validation is handled separately by parseProviderBaseUrl
  }
  return undefined;
}

/**
 * Checks whether a model served by an intermediary (e.g. OpenRouter) duplicates
 * Antigravity's native Gemini or Claude models (section 5.6).
 */
export function isIntermediaryNativeDuplicateModel(modelId: string, ownedBy?: string): boolean {
  const cleanId = modelId.trim();
  if (/(^|\/)(gemini|claude)[-\/.]/i.test(cleanId)) return true;
  if (/^(gemini|claude)$/i.test(cleanId)) return true;
  const owner = (ownedBy ?? "").trim().toLowerCase();
  if (owner === "google" || owner === "anthropic") return true;
  return false;
}

/**
 * Builds auth + preset + instance headers without mutating caller inputs.
 */
export function buildProviderAuthHeaders(
  preset: ProviderPreset,
  apiKey: string,
  extraHeaders?: Readonly<Record<string, string>>
): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(preset.extraHeaders ?? {})) {
    if (v) headers[k] = v;
  }
  for (const [k, v] of Object.entries(extraHeaders ?? {})) {
    if (v) headers[k] = v;
  }
  const key = apiKey.trim() || (preset.auth.style === "none" ? (preset.quirks.defaultDummyApiKey ?? "") : "");
  if (key) {
    if (preset.auth.style === "bearer" || preset.auth.style === "none") {
      headers["authorization"] = `Bearer ${key}`;
    } else if (preset.auth.style === "header" && preset.auth.name) {
      headers[preset.auth.name.toLowerCase()] = key;
    }
  }
  return headers;
}

export function validateProviderBaseUrlNotice(preset: ProviderPreset, rawUrl: string | undefined): string | undefined {
  const text = (rawUrl ?? "").trim();
  if (preset.id === "custom") {
    return detectNativeOverlapWarning(text);
  }
  if (preset.id === "azure_openai" && /\{resource\}/i.test(text)) {
    return "Hãy thay {resource} trong Base URL bằng tên Azure OpenAI / Foundry resource thực tế của bạn.";
  }
  if (preset.id === "perplexity") {
    return "Perplexity Sonar Chat Completions đã ngừng từ 27/09/2026; preset dùng endpoint /v2 và chỉ phục vụ chế độ Chat (không dùng cho Agent).";
  }
  return undefined;
}

export function isOpenAiOfficialHost(rawUrl: string | undefined): boolean {
  const text = (rawUrl ?? "").trim();
  if (!text) return false;
  try {
    return new URL(text).hostname.toLowerCase() === "api.openai.com";
  } catch {
    return false;
  }
}

export function sanitizeInstanceId(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return clean || "custom";
}
