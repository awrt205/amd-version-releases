/**
 * Bidirectional Cloud Code Gemini JSON <-> OpenAI Chat Completions protocol
 * translator for AMD+ Multi-Provider AI (Groq, OpenAI, xAI, Mistral, DeepSeek,
 * OpenRouter, Cerebras, Custom).
 *
 * Wave-1 verified provider quirks & Session Continuity:
 * - Groq: `max_completion_tokens`, direct `low/medium/high` for qwen3 (fixes
 *   previous `"default"` bug), no `reasoning_format` on GPT-OSS, strips `name`.
 * - Mistral: parses `content` array chunks (`type:"thinking"` + `type:"text"`)
 *   in both SSE streaming and non-streaming responses.
 * - DeepSeek: `thinking: { type: "enabled"|"disabled" }` + `reasoning_effort`,
 *   replays `reasoning_content` from `ReasoningLedger` for DeepSeek turns.
 * - OpenRouter: `reasoning: { effort }`, captures & replays `reasoning_details`
 *   ONLY for turns authored by the exact same model.
 * - Cerebras: inline data-URI images only, omits `image_url.detail`.
 * - Continuity: tags EVERY external tool call with `call_amd_<instance>_<raw>`,
 *   preserves system + first user message + last K turns in ContextBridge.
 */

import { redact } from "./audit.js";
import type { ExternalModelEntry } from "./providers.js";
import { getProviderPreset, type ProviderPreset } from "./registry.js";
import {
  hashAssistantText,
  tagExternalToolCallId,
  ToolCallIdMapper,
  type ReasoningLedger
} from "./session-continuity.js";

export interface OpenAiTranslateOptions {
  readonly stream: boolean;
  readonly thoughts: boolean;
  readonly preset?: ProviderPreset;
  /** Optional safe input token cap (used proactively for Groq Free Tier & on HTTP 413 retry). */
  readonly maxInputTokens?: number;
  /** When true, omits `tools`/`tool_choice` and flattens tool history into plain text. */
  readonly dropTools?: boolean;
  /** Omit `stream_options` for providers that reject it. */
  readonly omitStreamOptions?: boolean;
  /** Omit Groq `reasoning_format` if rejected by a model. */
  readonly omitReasoningFormat?: boolean;
  /** User-selected reasoning effort level (`none` | `minimal` | `low` | `medium` | `high` | `xhigh` | `max`). */
  readonly reasoningEffort?: string;
  /** Omit `reasoning_effort` / `reasoning` if rejected by an upstream model. */
  readonly omitReasoningEffort?: boolean;
  /** DeepSeek fallback when cross-model thinking+tools returns 400. */
  readonly disableDeepSeekThinking?: boolean;
  /** ReasoningLedger for replaying DeepSeek `reasoning_content` / OpenRouter `reasoning_details`. */
  readonly ledger?: ReasoningLedger;
  /** Number of recent turns ContextBridge preserves verbatim (default 6). */
  readonly maxRecentTurns?: number;
}

export interface TranslatedRequestBundle {
  readonly body: Record<string, unknown>;
  readonly historyCompacted: boolean;
  readonly droppedTurns: number;
  readonly toolIdMapper: ToolCallIdMapper;
}

export interface ExtractedUsage {
  readonly promptTokens: number;
  readonly outputTokens: number;
  readonly thinkingTokens: number;
  readonly cachedTokens: number;
  readonly totalTokens: number;
}

export interface AssistantTurnCapture {
  readonly toolCallIds: readonly string[];
  readonly textHash?: string;
  readonly reasoningContent?: string;
  readonly reasoningDetails?: readonly unknown[];
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asArray(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? (value as readonly unknown[]) : [];
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

// ── Schema Normalization (Gemini Schema -> Standard OpenAI JSON Schema) ──────

const GEMINI_SCHEMA_TYPES: Readonly<Record<string, string>> = {
  OBJECT: "object",
  STRING: "string",
  INTEGER: "integer",
  NUMBER: "number",
  BOOLEAN: "boolean",
  ARRAY: "array",
  NULL: "null"
};

export function normalizeSchemaForOpenAi(raw: unknown, compact = false): Record<string, unknown> {
  const src = asRecord(raw);
  if (!src) return { type: "object", properties: {} };

  const out: Record<string, unknown> = {};
  const rawType = typeof src["type"] === "string" ? src["type"].trim() : "";
  const mappedType = GEMINI_SCHEMA_TYPES[rawType.toUpperCase()] ?? (rawType ? rawType.toLowerCase() : undefined);

  if (mappedType) out["type"] = mappedType;

  if (!compact && typeof src["description"] === "string" && src["description"].trim()) {
    out["description"] = src["description"];
  }

  if (Array.isArray(src["enum"]) && src["enum"].length > 0) {
    out["enum"] = src["enum"].filter((v) => v !== null && v !== undefined);
  }

  if (src["properties"] && typeof src["properties"] === "object" && !Array.isArray(src["properties"])) {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(src["properties"] as Record<string, unknown>)) {
      props[k] = normalizeSchemaForOpenAi(v, compact);
    }
    out["properties"] = props;
    if (!out["type"]) out["type"] = "object";
  } else if (out["type"] === "object") {
    out["properties"] = {};
  }

  if (Array.isArray(src["required"]) && src["required"].length > 0) {
    const req = src["required"].filter((r): r is string => typeof r === "string" && r.length > 0);
    if (req.length > 0) out["required"] = req;
  }

  if (src["items"] !== undefined) {
    out["items"] = normalizeSchemaForOpenAi(src["items"], compact);
    if (!out["type"]) out["type"] = "array";
  }

  for (const key of ["anyOf", "oneOf"] as const) {
    if (Array.isArray(src[key]) && (src[key] as unknown[]).length > 0) {
      out[key] = (src[key] as unknown[]).map((item) => normalizeSchemaForOpenAi(item, compact));
    }
  }

  if (typeof src["minimum"] === "number") out["minimum"] = src["minimum"];
  if (typeof src["maximum"] === "number") out["maximum"] = src["maximum"];
  if (typeof src["minItems"] === "number") out["minItems"] = src["minItems"];
  if (typeof src["maxItems"] === "number") out["maxItems"] = src["maxItems"];
  if (typeof src["additionalProperties"] === "boolean") out["additionalProperties"] = src["additionalProperties"];

  return out;
}

const CORE_AGENT_TOOLS = new Set([
  "read_file",
  "edit_file",
  "write_file",
  "run_command",
  "search_web",
  "grep_search",
  "find_by_name",
  "list_dir",
  "view_file",
  "replace_file_content",
  "multi_replace_file_content",
  "mcp_agy-fast_fast_batch_search",
  "mcp_agy-fast_fast_apply_edits",
  "mcp_agy-fast_fast_read_slices",
  "mcp_agy-fast_fast_quick_outline",
  "mcp_agy-fast_fast_run_checks"
]);

function shortenDescription(desc: string, maxChars: number): string {
  const clean = desc.replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  const firstSentence = clean.split(/(?<=[.!?])\s+/)[0] ?? clean;
  if (firstSentence.length <= maxChars && firstSentence.length >= 20) return firstSentence;
  return `${clean.slice(0, Math.max(20, maxChars - 1)).trimEnd()}…`;
}

export function extractToolsForOpenAi(
  inner: Record<string, unknown>,
  compact = false,
  coreOnly = false
): readonly Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const seenNames = new Set<string>();

  for (const rawTool of asArray(inner["tools"])) {
    const tool = asRecord(rawTool);
    if (!tool) continue;
    for (const rawDecl of asArray(tool["functionDeclarations"])) {
      const decl = asRecord(rawDecl);
      if (!decl) continue;
      const name = asText(decl["name"]).trim();
      if (!name || seenNames.has(name)) continue;
      if (coreOnly && !CORE_AGENT_TOOLS.has(name)) continue;
      seenNames.add(name);

      const parameters = normalizeSchemaForOpenAi(decl["parameters"] ?? decl["parametersJsonSchema"], compact);
      if (parameters["type"] !== "object") {
        parameters["type"] = "object";
        parameters["properties"] = asRecord(parameters["properties"]) ?? {};
      }

      const fn: Record<string, unknown> = { name, parameters };
      const desc = asText(decl["description"]).trim();
      if (desc) {
        fn["description"] = compact ? shortenDescription(desc, 96) : desc;
      }
      out.push({ type: "function", function: fn });
    }
  }

  return coreOnly ? out.slice(0, 10) : out;
}

/** Conservative BPE token estimator for mixed English/Vietnamese + JSON payloads. */
export function estimateRequestTokens(body: Record<string, unknown>): number {
  let bytes = 0;
  try {
    bytes = Buffer.byteLength(JSON.stringify(body), "utf8");
  } catch {
    bytes = 0;
  }
  return Math.ceil(bytes / 3.0);
}

/**
 * Default safe input-token budget read from preset quirks or small context windows.
 */
export function defaultInputTokenBudget(entry: ExternalModelEntry, preset?: ProviderPreset): number | undefined {
  const resolvedPreset = preset ?? getProviderPreset(entry.presetId);
  const learned = entry.capabilities?.learnedInputBudget;
  if (learned !== undefined && learned > 0) return learned;
  if (resolvedPreset.quirks.defaultInputBudget !== undefined) {
    if (entry.maxTokens > 0 && entry.maxTokens <= 8192) {
      return Math.min(2500, Math.max(1500, Math.floor(entry.maxTokens * 0.6)));
    }
    return resolvedPreset.quirks.defaultInputBudget;
  }
  if (entry.maxTokens > 0 && entry.maxTokens <= 8192) {
    return Math.max(1600, Math.floor(entry.maxTokens * 0.72));
  }
  // Proactive ContextBridge ceiling when model has a known finite context window
  if (entry.maxTokens >= 16_384) {
    return Math.floor(entry.maxTokens * 0.82);
  }
  return undefined;
}

export function modelSupportsToolCalling(entry: ExternalModelEntry): boolean {
  if (entry.supportsTools === false) return false;
  const lower = entry.remoteModelId.toLowerCase();
  if (lower.includes("allam-")) return false;
  if (entry.maxTokens > 0 && entry.maxTokens <= 4096) return false;
  return true;
}

export function parseTokenLimitFromError(errText: string): number | undefined {
  const groqLimit = /Limit\s+(\d+)\s*,\s*Requested\s+(\d+)/i.exec(errText);
  if (groqLimit) {
    const n = Number.parseInt(groqLimit[1]!, 10);
    if (Number.isFinite(n) && n >= 1000) return n;
  }
  const ctxLimit = /maximum context length is\s+(\d+)\s+tokens/i.exec(errText);
  if (ctxLimit) {
    const n = Number.parseInt(ctxLimit[1]!, 10);
    if (Number.isFinite(n) && n >= 1000) return Math.floor(n * 0.72);
  }
  return undefined;
}

const HEAVY_SYSTEM_TAGS = [
  "featured_plugins",
  "skills",
  "slash_commands",
  "mcp_servers",
  "artifacts",
  "conversation_transcript",
  "messaging",
  "subagents"
] as const;

export function compactSystemPrompt(raw: string, maxChars: number): string {
  if (!raw) return "";
  let text = raw;
  for (const tag of HEAVY_SYSTEM_TAGS) {
    const re = new RegExp(`<${tag}>[\\s\\S]*?<\\/${tag}>`, "gi");
    text = text.replace(re, "");
  }
  text = text.replace(/<RULE\[[^\]]*agy-fast[^\]]*\]>[\s\S]*?<\/RULE\[[^\]]*\]>/gi, "");
  text = text.replace(/\n{3,}/g, "\n\n").trim();
  if (text.length <= maxChars) return text;
  const headLen = Math.floor(maxChars * 0.45);
  const tailLen = Math.max(0, maxChars - headLen - 40);
  return `${text.slice(0, headLen).trimEnd()}\n\n[...hệ thống đã rút gọn ngữ cảnh cho giới hạn token API...]\n\n${text.slice(text.length - tailLen).trimStart()}`;
}

function truncateTextMiddle(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const keepHead = Math.floor(maxChars * 0.5);
  const keepTail = Math.max(0, maxChars - keepHead - 32);
  return `${text.slice(0, keepHead).trimEnd()}\n[đã rút gọn ${text.length - maxChars} ký tự]\n${text.slice(text.length - keepTail).trimStart()}`;
}

function flattenToolMessagesToText(messages: OpenAiMessage[]): OpenAiMessage[] {
  const out: OpenAiMessage[] = [];
  for (const m of messages) {
    if (m.role === "assistant" && m.tool_calls && m.tool_calls.length > 0) {
      const textPart = typeof m.content === "string" && m.content.trim() ? m.content.trim() : "";
      const summary = m.tool_calls
        .map((tc) => `[Đã gọi ${tc.function.name}(${truncateTextMiddle(tc.function.arguments, 180)})]`)
        .join(" ");
      out.push({ role: "assistant", content: textPart ? `${textPart}\n${summary}` : summary });
      continue;
    }
    if (m.role === "tool") {
      const contentStr = typeof m.content === "string" ? m.content : "";
      const note = `[Kết quả ${m.name ?? "tool"}]: ${truncateTextMiddle(contentStr, 800)}`;
      const prev = out[out.length - 1];
      if (prev && prev.role === "user" && typeof prev.content === "string") {
        prev.content = `${prev.content}\n\n${note}`;
      } else {
        out.push({ role: "user", content: note });
      }
      continue;
    }
    out.push(m);
  }
  return out;
}

/**
 * ContextBridge (section 7.7):
 * 1. Keeps system prompt, FIRST user message (original goal), and LAST K turns (default 6).
 * 2. Compacts older tool results > 2 KB to 1 KB head + 1 KB tail + `[đã rút gọn N ký tự]`.
 * 3. Never splits an `assistant(tool_calls)` + `role: "tool"` atomic cluster.
 * 4. Drops oldest middle clusters first with note `[đã lược N lượt cũ để vừa context của <model>]`.
 */
function trimMessagesToBudget(
  messages: OpenAiMessage[],
  maxMsgChars: number,
  modelLabel: string,
  maxRecentTurns = 6
): { readonly messages: OpenAiMessage[]; readonly compacted: boolean; readonly droppedTurns: number } {
  const sysMsgs = messages.filter((m) => m.role === "system");
  const conv = messages.filter((m) => m.role !== "system");
  if (conv.length === 0) return { messages, compacted: false, droppedTurns: 0 };

  let compactedAny = false;

  // Step 1: Compact older tool results > 2048 chars (keep 1 KB head + 1 KB tail)
  const compacted = conv.map((m, idx) => {
    const isLast = idx === conv.length - 1;
    if (m.role === "tool" && typeof m.content === "string" && m.content.length > 2048) {
      compactedAny = true;
      const limit = isLast ? Math.max(2048, Math.min(4096, Math.floor(maxMsgChars * 0.45))) : 2048;
      return { ...m, content: truncateTextMiddle(m.content, limit) };
    }
    if (!isLast && typeof m.content === "string" && m.content.length > 3200) {
      compactedAny = true;
      return { ...m, content: truncateTextMiddle(m.content, 2048) };
    }
    if (isLast && typeof m.content === "string" && m.content.length > maxMsgChars) {
      compactedAny = true;
      return { ...m, content: truncateTextMiddle(m.content, Math.max(800, maxMsgChars)) };
    }
    return m;
  });

  // Step 2: Group into atomic clusters (assistant(tool_calls) + following tool results)
  const clusters: OpenAiMessage[][] = [];
  for (let i = 0; i < compacted.length; i += 1) {
    const cur = compacted[i]!;
    if (cur.role === "assistant" && cur.tool_calls && cur.tool_calls.length > 0) {
      const group: OpenAiMessage[] = [cur];
      while (i + 1 < compacted.length && compacted[i + 1]!.role === "tool") {
        i += 1;
        group.push(compacted[i]!);
      }
      clusters.push(group);
    } else {
      clusters.push([cur]);
    }
  }

  const totalChars = JSON.stringify(clusters).length;
  if (totalChars <= maxMsgChars) {
    return { messages: [...sysMsgs, ...clusters.flat()], compacted: compactedAny, droppedTurns: 0 };
  }

  // Step 3: Preserve first user cluster (goal) if distinct from the recent tail
  const firstUserIdx = clusters.findIndex((c) => c[0]?.role === "user");
  const firstCluster = firstUserIdx >= 0 ? clusters[firstUserIdx] : undefined;
  const firstChars = firstCluster ? JSON.stringify(firstCluster).length : 0;

  // Step 4: Keep from the most recent clusters backwards (preferring up to maxRecentTurns)
  const keptIndices = new Set<number>();
  let usedChars = 0;
  if (firstCluster && firstChars < maxMsgChars * 0.45) {
    keptIndices.add(firstUserIdx);
    usedChars += firstChars;
  }

  let recentCount = 0;
  for (let i = clusters.length - 1; i >= 0; i -= 1) {
    if (keptIndices.has(i)) continue;
    const clusterChars = JSON.stringify(clusters[i]!).length;
    if (recentCount > 0 && usedChars + clusterChars > maxMsgChars) {
      if (recentCount >= maxRecentTurns) break;
      // If we haven't even kept a single recent turn, keep the latest cluster regardless
      if (keptIndices.size > 0 && !(firstUserIdx >= 0 && keptIndices.size === 1 && i === clusters.length - 1)) {
        break;
      }
    }
    keptIndices.add(i);
    usedChars += clusterChars;
    recentCount += 1;
  }

  const droppedTurns = clusters.length - keptIndices.size;
  const ordered: OpenAiMessage[] = [];
  let insertedOmissionNotice = false;
  for (let i = 0; i < clusters.length; i += 1) {
    if (keptIndices.has(i)) {
      ordered.push(...clusters[i]!);
    } else if (!insertedOmissionNotice && droppedTurns > 0) {
      insertedOmissionNotice = true;
      ordered.push({
        role: "user",
        content: `[đã lược ${droppedTurns} lượt cũ để vừa context của ${modelLabel}]`
      });
    }
  }

  return {
    messages: [...sysMsgs, ...(ordered.length > 0 ? ordered : [compacted[compacted.length - 1]!])],
    compacted: true,
    droppedTurns
  };
}

function mapToolChoice(inner: Record<string, unknown>): unknown {
  const cfg = asRecord(asRecord(inner["toolConfig"])?.["functionCallingConfig"]);
  if (!cfg) return undefined;
  const mode = asText(cfg["mode"]).toUpperCase();
  if (mode === "NONE") return "none";
  if (mode === "ANY") {
    const allowed = asArray(cfg["allowedFunctionNames"]).filter((n): n is string => typeof n === "string" && n.length > 0);
    if (allowed.length === 1) return { type: "function", function: { name: allowed[0] } };
    return "required";
  }
  if (mode === "AUTO") return "auto";
  return undefined;
}

// ── Request Translation (Gemini Inner -> OpenAI Chat Completions) ────────────

interface OpenAiMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null | Array<Record<string, unknown>>;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
  name?: string;
  reasoning_content?: string;
  reasoning_details?: readonly unknown[];
}

function extractSystemText(inner: Record<string, unknown>): string {
  const sys = asRecord(inner["systemInstruction"]) ?? asRecord(inner["system_instruction"]);
  if (!sys) return "";
  const chunks: string[] = [];
  for (const raw of asArray(sys["parts"])) {
    const part = asRecord(raw);
    if (!part) continue;
    const text = asText(part["text"]);
    if (text) chunks.push(text);
  }
  return chunks.join("\n").trim();
}

function serializeToolResponse(resp: unknown): string {
  if (typeof resp === "string") return resp;
  const rec = asRecord(resp);
  if (rec && Object.keys(rec).length === 1 && typeof rec["output"] === "string") {
    return rec["output"];
  }
  if (rec && Object.keys(rec).length === 1 && typeof rec["result"] === "string") {
    return rec["result"];
  }
  try {
    return JSON.stringify(resp ?? {});
  } catch {
    return String(resp ?? "");
  }
}

export function geminiInnerToOpenAiRequestWithMeta(
  inner: Record<string, unknown>,
  entry: ExternalModelEntry,
  options: OpenAiTranslateOptions
): TranslatedRequestBundle {
  const preset = options.preset ?? getProviderPreset(entry.presetId);
  const quirks = preset.quirks;
  const disallowMessageName = quirks.disallowFields?.includes("message_name") === true;
  const toolIdMapper = new ToolCallIdMapper(quirks.toolCallId);

  const messages: OpenAiMessage[] = [];
  const systemText = extractSystemText(inner);
  if (systemText) {
    messages.push({ role: "system", content: systemText });
  }

  let syntheticCallCounter = 1;
  let pendingToolCalls: Array<{ internalId: string; outboundId: string; name: string }> = [];

  const flushDanglingToolCalls = () => {
    if (pendingToolCalls.length === 0) return;
    for (const pending of pendingToolCalls) {
      messages.push({
        role: "tool",
        tool_call_id: pending.outboundId,
        ...(!disallowMessageName ? { name: pending.name } : {}),
        content: "[không có kết quả]"
      });
    }
    pendingToolCalls = [];
  };

  for (const rawContent of asArray(inner["contents"])) {
    const contentObj = asRecord(rawContent);
    if (!contentObj) continue;
    const rawRole = asText(contentObj["role"]).toLowerCase();
    const parts = asArray(contentObj["parts"]);

    if (rawRole === "model" || rawRole === "assistant") {
      flushDanglingToolCalls();
      const texts: string[] = [];
      const internalIds: string[] = [];
      const toolCalls: NonNullable<OpenAiMessage["tool_calls"]> = [];

      for (const rawPart of parts) {
        const part = asRecord(rawPart);
        if (!part) continue;
        // Strip Google thought parts & thoughtSignature (and Mistral thinking in history)
        if (part["thought"] === true) continue;

        const fc = asRecord(part["functionCall"]);
        if (fc) {
          const name = asText(fc["name"]).trim();
          if (!name) continue;
          const internalId = asText(fc["id"]).trim() || tagExternalToolCallId(entry.providerId, undefined, `s${syntheticCallCounter++}`);
          const outboundId = toolIdMapper.toProvider(internalId);
          internalIds.push(internalId);
          let argsJson = "{}";
          try {
            argsJson = JSON.stringify(fc["args"] ?? {});
          } catch {
            argsJson = "{}";
          }
          toolCalls.push({
            id: outboundId,
            type: "function",
            function: { name, arguments: argsJson }
          });
          continue;
        }

        const text = asText(part["text"]);
        if (text) texts.push(text);
      }

      if (texts.length === 0 && toolCalls.length === 0) continue;

      const mergedText = texts.join("");
      const assistantMsg: OpenAiMessage = {
        role: "assistant",
        content: texts.length > 0 ? mergedText : null
      };
      if (toolCalls.length > 0) {
        assistantMsg.tool_calls = toolCalls;
        pendingToolCalls = toolCalls.map((tc, idx) => ({
          internalId: internalIds[idx] ?? tc.id,
          outboundId: tc.id,
          name: tc.function.name
        }));
      }

      // Section 7.4: Reasoning replay via ReasoningLedger
      if (quirks.replayReasoning === "reasoning_content" && !options.disableDeepSeekThinking) {
        const hit = options.ledger?.findForTurn(internalIds, hashAssistantText(mergedText));
        if (hit && hit.presetId === "deepseek" && typeof hit.reasoningContent === "string") {
          assistantMsg.reasoning_content = hit.reasoningContent;
        } else if (toolCalls.length > 0) {
          // Non-DeepSeek turn in a DeepSeek thinking+tools session: send empty string per section 7.4
          assistantMsg.reasoning_content = "";
        }
      } else if (quirks.replayReasoning === "reasoning_details") {
        const hit = options.ledger?.findForTurn(internalIds, hashAssistantText(mergedText));
        // OpenRouter requires exact model match for reasoning_details
        if (
          hit &&
          hit.instanceId === entry.providerId &&
          hit.modelId === entry.remoteModelId &&
          Array.isArray(hit.reasoningDetails) &&
          hit.reasoningDetails.length > 0
        ) {
          assistantMsg.reasoning_details = hit.reasoningDetails;
        }
      }

      messages.push(assistantMsg);
      continue;
    }

    // User / Tool response turn
    const toolResults: Array<{ id?: string; name: string; content: string }> = [];
    const userContentParts: Array<Record<string, unknown>> = [];
    let hasImagePart = false;

    for (const rawPart of parts) {
      const part = asRecord(rawPart);
      if (!part) continue;

      const fr = asRecord(part["functionResponse"]);
      if (fr) {
        const name = asText(fr["name"]).trim() || "tool";
        const id = asText(fr["id"]).trim() || undefined;
        toolResults.push({
          ...(id ? { id } : {}),
          name,
          content: serializeToolResponse(fr["response"])
        });
        continue;
      }

      const inlineData = asRecord(part["inlineData"]);
      if (inlineData) {
        const mime = asText(inlineData["mimeType"]) || "application/octet-stream";
        const b64 = asText(inlineData["data"]);
        if (mime.startsWith("image/") && b64 && entry.supportsImages) {
          hasImagePart = true;
          const imgObj: Record<string, unknown> = { url: `data:${mime};base64,${b64}` };
          if (!quirks.omitImageDetail) {
            // Leave detail unset by default (Cerebras forbids it; others default to auto)
          }
          userContentParts.push({ type: "image_url", image_url: imgObj });
        } else {
          userContentParts.push({
            type: "text",
            text: `[ảnh đã bỏ: model hiện tại (${entry.remoteModelId}) không đọc được ảnh]`
          });
        }
        continue;
      }

      const fileData = asRecord(part["fileData"]);
      if (fileData) {
        const mime = asText(fileData["mimeType"]) || "image/*";
        const uri = asText(fileData["fileUri"]);
        if (mime.startsWith("image/") && uri && entry.supportsImages && !quirks.inlineImagesOnly) {
          hasImagePart = true;
          userContentParts.push({ type: "image_url", image_url: { url: uri } });
        } else {
          userContentParts.push({
            type: "text",
            text: `[ảnh đã bỏ: model hiện tại (${entry.remoteModelId}) không đọc được URL ảnh ngoài]`
          });
        }
        continue;
      }

      const text = asText(part["text"]);
      if (text) {
        userContentParts.push({ type: "text", text });
      }
    }

    const orphanNotes: string[] = [];
    for (const tr of toolResults) {
      let matchedIndex = -1;
      if (tr.id) {
        matchedIndex = pendingToolCalls.findIndex((p) => p.internalId === tr.id || p.outboundId === tr.id);
      }
      if (matchedIndex < 0) {
        matchedIndex = pendingToolCalls.findIndex((p) => p.name === tr.name);
      }
      if (matchedIndex < 0 && pendingToolCalls.length > 0) {
        matchedIndex = 0;
      }

      if (matchedIndex >= 0) {
        const matched = pendingToolCalls.splice(matchedIndex, 1)[0]!;
        messages.push({
          role: "tool",
          tool_call_id: matched.outboundId,
          ...(!disallowMessageName ? { name: matched.name } : {}),
          content: tr.content
        });
      } else {
        orphanNotes.push(`[Kết quả công cụ ${tr.name}]:\n${tr.content}`);
      }
    }

    if (orphanNotes.length > 0) {
      userContentParts.unshift({ type: "text", text: orphanNotes.join("\n\n") });
    }

    if (userContentParts.length > 0) {
      flushDanglingToolCalls();
      if (hasImagePart) {
        messages.push({ role: "user", content: userContentParts });
      } else {
        const merged = userContentParts.map((p) => asText(p["text"])).filter(Boolean).join("\n");
        if (merged) {
          const prev = messages[messages.length - 1];
          if (prev && prev.role === "user" && typeof prev.content === "string") {
            prev.content = `${prev.content}\n\n${merged}`;
          } else {
            messages.push({ role: "user", content: merged });
          }
        }
      }
    }
  }

  flushDanglingToolCalls();

  const tokenBudget = options.maxInputTokens;
  const shouldDropTools = options.dropTools === true || !modelSupportsToolCalling(entry);
  let finalMessages: OpenAiMessage[] = shouldDropTools ? flattenToolMessagesToText(messages) : messages;

  if (finalMessages.length === 0 || finalMessages.every((m) => m.role === "system")) {
    finalMessages = [...finalMessages, { role: "user", content: "Continue." }];
  }

  const body: Record<string, unknown> = {
    model: entry.remoteModelId,
    messages: finalMessages,
    stream: options.stream
  };

  const allowStreamOptions =
    options.stream &&
    !options.omitStreamOptions &&
    quirks.streamOptions !== false &&
    entry.capabilities?.streamUsage !== false;
  if (allowStreamOptions) {
    body["stream_options"] = { include_usage: true };
  }

  const useCompactTools = tokenBudget !== undefined && tokenBudget <= 12_000;
  let tools = shouldDropTools ? [] : extractToolsForOpenAi(inner, useCompactTools, false);
  if (tools.length > 0) {
    body["tools"] = tools;
    const choice = mapToolChoice(inner);
    if (choice !== undefined) body["tool_choice"] = choice;
  }

  const gen = asRecord(inner["generationConfig"]);
  if (gen) {
    const temp = asNumber(gen["temperature"]);
    if (temp !== undefined) body["temperature"] = Math.max(0, Math.min(2, temp));
    const topP = asNumber(gen["topP"]);
    if (topP !== undefined && topP > 0 && topP <= 1) body["top_p"] = topP;
    const maxOut = asNumber(gen["maxOutputTokens"]);
    if (maxOut !== undefined && maxOut > 0) {
      let capped = Math.min(Math.floor(maxOut), entry.maxOutputTokens);
      if (entry.maxTokens > 0 && entry.maxTokens <= 8192) {
        capped = Math.min(capped, Math.max(512, Math.floor(entry.maxTokens * 0.25)));
      }
      body[quirks.maxTokensField || "max_completion_tokens"] = capped;
    }
    const stops = asArray(gen["stopSequences"]).filter((s): s is string => typeof s === "string" && s.length > 0);
    if (stops.length > 0) body["stop"] = stops.slice(0, 4);
  }

  // Provider-verified reasoning parameters (M1/M2)
  const lowerId = entry.remoteModelId.toLowerCase();
  const effort = options.reasoningEffort ?? entry.capabilities?.reasoning.defaultEffort ?? "medium";
  const omitFormat = options.omitReasoningFormat === true || entry.capabilities?.omitReasoningFormat === true;
  const omitEffort = options.omitReasoningEffort === true || entry.capabilities?.omitReasoningEffort === true;

  if (entry.supportsThinking && !omitEffort) {
    const rQuirk = quirks.reasoning;
    if (rQuirk.formatParam === "reasoning_format" && !omitFormat) {
      const blocked = (rQuirk.omitFormatFor ?? []).some((pat) => lowerId.includes(pat));
      if (!blocked) {
        body["reasoning_format"] = options.thoughts ? "parsed" : "hidden";
      }
    }

    if (rQuirk.param === "deepseek_thinking") {
      if (options.disableDeepSeekThinking || !options.thoughts || effort === "none") {
        body["thinking"] = { type: "disabled" };
      } else {
        body["thinking"] = { type: "enabled" };
        const mapped = rQuirk.effortMap?.[effort] ?? (effort === "medium" ? "high" : effort);
        body["reasoning_effort"] = mapped;
      }
    } else if (rQuirk.param === "openrouter_reasoning") {
      const supported = entry.reasoningEfforts ?? rQuirk.supportedEfforts;
      const mandatory = entry.reasoningMandatory === true;
      let chosen = effort;
      if (chosen === "none" && mandatory) {
        chosen = supported?.find((e) => e !== "none") ?? "low";
      } else if (supported && supported.length > 0 && !supported.includes(chosen)) {
        chosen = supported.includes("medium") ? "medium" : supported[0]!;
      }
      const orReasoning: Record<string, unknown> = { effort: chosen };
      if (!options.thoughts) orReasoning["exclude"] = true;
      body["reasoning"] = orReasoning;
    } else if (rQuirk.param === "moonshot_thinking") {
      if (!options.thoughts || effort === "none") {
        body["thinking"] = { type: "disabled" };
      } else {
        body["thinking"] = { type: "enabled" };
      }
    } else if (rQuirk.param === "reasoning_effort") {
      // M1 Fix for Groq qwen3: map low/medium/high directly instead of broken `"default"`
      const supported = entry.reasoningEfforts ?? rQuirk.supportedEfforts;
      let chosen = effort;
      if (supported && supported.length > 0 && !supported.includes(chosen)) {
        chosen = supported.includes("medium") ? "medium" : supported[0]!;
      }
      if (chosen !== "none" || supported?.includes("none")) {
        body["reasoning_effort"] = chosen;
      }
    }
  }

  // ContextBridge progressive compaction when exceeding target model budget
  let historyCompacted = false;
  let droppedTurns = 0;

  if (tokenBudget !== undefined && estimateRequestTokens(body) > tokenBudget) {
    historyCompacted = true;
    const sysBudgetChars = Math.min(4800, Math.max(900, Math.floor(tokenBudget * 0.55)));
    finalMessages = finalMessages.map((m) =>
      m.role === "system" && typeof m.content === "string"
        ? { ...m, content: compactSystemPrompt(m.content, sysBudgetChars) }
        : m
    );
    body["messages"] = finalMessages;

    if (!shouldDropTools && tools.length > 10 && estimateRequestTokens(body) > tokenBudget) {
      tools = extractToolsForOpenAi(inner, true, true);
      if (tools.length > 0) {
        body["tools"] = tools;
      } else {
        delete body["tools"];
        delete body["tool_choice"];
      }
    }

    if (estimateRequestTokens(body) > tokenBudget) {
      const toolsTokens = body["tools"] ? estimateRequestTokens({ tools: body["tools"] }) : 0;
      const sysTokens = finalMessages
        .filter((m) => m.role === "system")
        .reduce((acc, m) => acc + estimateRequestTokens({ s: m.content }), 0);
      const remainingTokens = Math.max(600, tokenBudget - toolsTokens - sysTokens - 200);
      const trimmed = trimMessagesToBudget(
        finalMessages,
        Math.floor(remainingTokens * 2.8),
        entry.displayName,
        options.maxRecentTurns ?? 6
      );
      finalMessages = trimmed.messages;
      droppedTurns = trimmed.droppedTurns;
      body["messages"] = finalMessages;
    }

    if (estimateRequestTokens(body) > tokenBudget) {
      delete body["tools"];
      delete body["tool_choice"];
      finalMessages = flattenToolMessagesToText(finalMessages).map((m) =>
        m.role === "system" && typeof m.content === "string"
          ? { ...m, content: compactSystemPrompt(m.content, Math.min(1200, Math.floor(tokenBudget * 0.45))) }
          : m
      );
      const sysTokens = finalMessages
        .filter((m) => m.role === "system")
        .reduce((acc, m) => acc + estimateRequestTokens({ s: m.content }), 0);
      const remainingTokens = Math.max(500, tokenBudget - sysTokens - 180);
      const trimmed = trimMessagesToBudget(
        finalMessages,
        Math.floor(remainingTokens * 2.7),
        entry.displayName,
        options.maxRecentTurns ?? 6
      );
      finalMessages = trimmed.messages;
      droppedTurns = Math.max(droppedTurns, trimmed.droppedTurns);
      body["messages"] = finalMessages;
    }
  }

  return { body, historyCompacted, droppedTurns, toolIdMapper };
}

/** Backwards-compatible wrapper returning only the OpenAI request body object. */
export function geminiInnerToOpenAiRequest(
  inner: Record<string, unknown>,
  entry: ExternalModelEntry,
  options: OpenAiTranslateOptions
): Record<string, unknown> {
  return geminiInnerToOpenAiRequestWithMeta(inner, entry, options).body;
}

// ── Response Translation (OpenAI SSE -> Cloud Code SSE) ──────────────────────

export function mapFinishReason(raw: string): string {
  switch (raw.toLowerCase()) {
    case "stop":
    case "tool_calls":
    case "function_call":
      return "STOP";
    case "length":
      return "MAX_TOKENS";
    case "content_filter":
      return "SAFETY";
    default:
      return "STOP";
  }
}

export function safeParseToolArgs(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try {
    const parsed = JSON.parse(trimmed);
    return asRecord(parsed) ?? { value: parsed };
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        const sliced = JSON.parse(trimmed.slice(start, end + 1));
        return asRecord(sliced) ?? {};
      } catch {
        // Fall through
      }
    }
    return { _raw: trimmed };
  }
}

export function buildUsageMetadata(usage: ExtractedUsage): Record<string, unknown> {
  const out: Record<string, unknown> = {
    promptTokenCount: usage.promptTokens,
    candidatesTokenCount: usage.outputTokens,
    totalTokenCount: usage.totalTokens
  };
  if (usage.thinkingTokens > 0) out["thoughtsTokenCount"] = usage.thinkingTokens;
  if (usage.cachedTokens > 0) out["cachedContentTokenCount"] = usage.cachedTokens;
  return out;
}

export function extractOpenAiUsage(rawUsage: Record<string, unknown> | undefined): ExtractedUsage | undefined {
  if (!rawUsage) return undefined;
  const promptTokens = asNumber(rawUsage["prompt_tokens"]) ?? 0;
  const completionTokens = asNumber(rawUsage["completion_tokens"]) ?? 0;
  const totalTokens = asNumber(rawUsage["total_tokens"]) ?? promptTokens + completionTokens;
  const completionDetails = asRecord(rawUsage["completion_tokens_details"]);
  const promptDetails = asRecord(rawUsage["prompt_tokens_details"]);
  const thinkingTokens = asNumber(completionDetails?.["reasoning_tokens"]) ?? 0;
  const cachedTokens = asNumber(promptDetails?.["cached_tokens"]) ?? 0;
  const outputTokens =
    thinkingTokens > 0 && completionTokens >= thinkingTokens
      ? completionTokens - thinkingTokens
      : completionTokens;
  if (promptTokens === 0 && completionTokens === 0 && totalTokens === 0) return undefined;
  return { promptTokens, outputTokens, thinkingTokens, cachedTokens, totalTokens };
}

/**
 * Extracts visible text + thinking text from either a plain string OR Mistral's
 * structured content chunk array (`[{ type: "thinking", thinking: [...] }, { type: "text", text: "..." }]`).
 */
export function extractStructuredContentChunks(rawContent: unknown): {
  readonly thinking: string;
  readonly text: string;
} {
  if (typeof rawContent === "string") {
    return { thinking: "", text: rawContent };
  }
  if (!Array.isArray(rawContent)) {
    return { thinking: "", text: "" };
  }
  let thinking = "";
  let text = "";
  for (const rawItem of rawContent) {
    const item = asRecord(rawItem);
    if (!item) continue;
    const kind = asText(item["type"]).toLowerCase();
    if (kind === "thinking" || kind === "reasoning") {
      if (typeof item["text"] === "string") {
        thinking += item["text"];
      } else if (typeof item["thinking"] === "string") {
        thinking += item["thinking"];
      } else if (Array.isArray(item["thinking"])) {
        for (const sub of item["thinking"]) {
          const subRec = asRecord(sub);
          if (subRec && typeof subRec["text"] === "string") thinking += subRec["text"];
          else if (typeof sub === "string") thinking += sub;
        }
      }
    } else if (kind === "text" || typeof item["text"] === "string") {
      text += asText(item["text"]);
    }
  }
  return { thinking, text };
}

export class OpenAiStreamToCloudCode {
  private readonly modelVersion: string;
  private readonly toolBuffers = new Map<number, { id: string; name: string; args: string }>();
  private inThinkTag = false;
  private tagHold = "";
  private finishReason = "";
  private responseId = "";
  private usage: ExtractedUsage | undefined;
  private emittedToolCalls = false;
  private emittedFinal = false;
  private capturedText = "";
  private capturedReasoning = "";
  private capturedReasoningDetails: unknown[] = [];
  public textChars = 0;
  public thoughtChars = 0;
  public toolCallCount = 0;

  constructor(
    private readonly entry: ExternalModelEntry,
    private readonly traceId: string,
    private readonly includeThoughts: boolean,
    private readonly estimatedPromptChars = 0
  ) {
    this.modelVersion = `${entry.providerId}/${entry.remoteModelId}`;
  }

  private envelope(response: Record<string, unknown>): string {
    return `data: ${JSON.stringify({ response, traceId: this.traceId, metadata: {} })}\n\n`;
  }

  private splitThinkTags(input: string): Array<{ text: string; thought: boolean }> {
    const combined = this.tagHold + input;
    this.tagHold = "";
    const segments: Array<{ text: string; thought: boolean }> = [];
    let cursor = 0;

    while (cursor < combined.length) {
      if (!this.inThinkTag) {
        const openIdx = combined.indexOf("<think>", cursor);
        if (openIdx >= 0) {
          if (openIdx > cursor) segments.push({ text: combined.slice(cursor, openIdx), thought: false });
          this.inThinkTag = true;
          cursor = openIdx + 7;
          continue;
        }
        const partial = findPartialTagTail(combined.slice(cursor), "<think>");
        const emitEnd = combined.length - partial.length;
        if (emitEnd > cursor) segments.push({ text: combined.slice(cursor, emitEnd), thought: false });
        this.tagHold = partial;
        break;
      } else {
        const closeIdx = combined.indexOf("</think>", cursor);
        if (closeIdx >= 0) {
          if (closeIdx > cursor) segments.push({ text: combined.slice(cursor, closeIdx), thought: true });
          this.inThinkTag = false;
          cursor = closeIdx + 8;
          continue;
        }
        const partial = findPartialTagTail(combined.slice(cursor), "</think>");
        const emitEnd = combined.length - partial.length;
        if (emitEnd > cursor) segments.push({ text: combined.slice(cursor, emitEnd), thought: true });
        this.tagHold = partial;
        break;
      }
    }

    return segments;
  }

  pushChunk(chunk: Record<string, unknown>): string[] {
    const events: string[] = [];
    const id = asText(chunk["id"]);
    if (id) this.responseId = id;

    const rawUsage = asRecord(chunk["usage"]) ?? asRecord(asRecord(chunk["x_groq"])?.["usage"]);
    const extracted = extractOpenAiUsage(rawUsage);
    if (extracted) this.usage = extracted;

    const choice = asRecord(asArray(chunk["choices"])[0]);
    if (!choice) return events;

    const finish = asText(choice["finish_reason"]);
    if (finish) this.finishReason = finish;

    const delta = asRecord(choice["delta"]);
    if (delta) {
      // Capture OpenRouter `reasoning_details[]` for ledger replay
      if (Array.isArray(delta["reasoning_details"])) {
        for (const item of delta["reasoning_details"]) {
          this.capturedReasoningDetails.push(item);
        }
      }

      // 1. Explicit reasoning fields (`delta.reasoning` / `delta.reasoning_content`) + Mistral array thinking
      const structured = extractStructuredContentChunks(delta["content"]);
      const reasoning =
        asText(delta["reasoning"]) ||
        asText(delta["reasoning_content"]) ||
        structured.thinking;
      if (reasoning) {
        this.thoughtChars += reasoning.length;
        this.capturedReasoning += reasoning;
        if (this.includeThoughts) {
          events.push(
            this.envelope({
              candidates: [{ content: { role: "model", parts: [{ text: reasoning, thought: true }] } }],
              modelVersion: this.modelVersion,
              ...(this.responseId ? { responseId: this.responseId } : {})
            })
          );
        }
      }

      // 2. Content text (plain string or Mistral chunk text, with `<think>` splitting)
      if (structured.text) {
        const parts: Record<string, unknown>[] = [];
        for (const seg of this.splitThinkTags(structured.text)) {
          if (!seg.text) continue;
          if (seg.thought) {
            this.thoughtChars += seg.text.length;
            this.capturedReasoning += seg.text;
            if (this.includeThoughts) parts.push({ text: seg.text, thought: true });
          } else {
            this.textChars += seg.text.length;
            this.capturedText += seg.text;
            parts.push({ text: seg.text });
          }
        }
        if (parts.length > 0) {
          events.push(
            this.envelope({
              candidates: [{ content: { role: "model", parts } }],
              modelVersion: this.modelVersion,
              ...(this.responseId ? { responseId: this.responseId } : {})
            })
          );
        }
      }

      // 3. Incremental tool calls — ALWAYS tagged with `call_amd_<instance>_<rawId>`
      for (const rawTc of asArray(delta["tool_calls"])) {
        const tc = asRecord(rawTc);
        if (!tc) continue;
        const idx = asNumber(tc["index"]) ?? this.toolBuffers.size;
        const buf = this.toolBuffers.get(idx) ?? {
          id: tagExternalToolCallId(this.entry.providerId, undefined, `${this.traceId}_${idx}`),
          name: "",
          args: ""
        };
        const tcId = asText(tc["id"]).trim();
        if (tcId) {
          buf.id = tagExternalToolCallId(this.entry.providerId, tcId, `${this.traceId}_${idx}`);
        }
        const fn = asRecord(tc["function"]);
        if (fn) {
          const fnName = asText(fn["name"]);
          if (fnName) buf.name += fnName;
          const fnArgs = asText(fn["arguments"]);
          if (fnArgs) buf.args += fnArgs;
        }
        this.toolBuffers.set(idx, buf);
      }
    }

    return events;
  }

  finish(): {
    readonly events: readonly string[];
    readonly usage: ExtractedUsage;
    readonly capture: AssistantTurnCapture;
  } {
    if (this.emittedFinal) {
      return { events: [], usage: this.finalUsage(), capture: this.buildCapture([]) };
    }
    this.emittedFinal = true;
    const events: string[] = [];

    if (this.tagHold) {
      const leftover = this.tagHold;
      this.tagHold = "";
      if (this.inThinkTag) {
        this.thoughtChars += leftover.length;
        this.capturedReasoning += leftover;
        if (this.includeThoughts) {
          events.push(
            this.envelope({
              candidates: [{ content: { role: "model", parts: [{ text: leftover, thought: true }] } }],
              modelVersion: this.modelVersion
            })
          );
        }
      } else {
        this.textChars += leftover.length;
        this.capturedText += leftover;
        events.push(
          this.envelope({
            candidates: [{ content: { role: "model", parts: [{ text: leftover }] } }],
            modelVersion: this.modelVersion
          })
        );
      }
    }

    const finalParts: Record<string, unknown>[] = [];
    const toolCallIds: string[] = [];
    if (!this.emittedToolCalls && this.toolBuffers.size > 0) {
      this.emittedToolCalls = true;
      const ordered = [...this.toolBuffers.entries()].sort(([a], [b]) => a - b);
      for (const [, tc] of ordered) {
        if (!tc.name.trim()) continue;
        this.toolCallCount += 1;
        toolCallIds.push(tc.id);
        finalParts.push({
          functionCall: {
            id: tc.id,
            name: tc.name.trim(),
            args: safeParseToolArgs(tc.args)
          }
        });
      }
    }

    const usage = this.finalUsage();
    events.push(
      this.envelope({
        candidates: [
          {
            content: {
              role: "model",
              parts: finalParts.length > 0 ? finalParts : [{ text: "" }]
            },
            finishReason: mapFinishReason(this.finishReason || (finalParts.length > 0 ? "tool_calls" : "stop"))
          }
        ],
        usageMetadata: buildUsageMetadata(usage),
        modelVersion: this.modelVersion,
        ...(this.responseId ? { responseId: this.responseId } : {})
      })
    );

    return { events, usage, capture: this.buildCapture(toolCallIds) };
  }

  private buildCapture(toolCallIds: readonly string[]): AssistantTurnCapture {
    const textHash = hashAssistantText(this.capturedText);
    return {
      toolCallIds,
      ...(textHash ? { textHash } : {}),
      ...(this.capturedReasoning ? { reasoningContent: this.capturedReasoning } : {}),
      ...(this.capturedReasoningDetails.length > 0 ? { reasoningDetails: this.capturedReasoningDetails } : {})
    };
  }

  private finalUsage(): ExtractedUsage {
    if (this.usage) return this.usage;
    const promptTokens = Math.max(1, Math.ceil(this.estimatedPromptChars / 4));
    const outputTokens = Math.max(1, Math.ceil((this.textChars + this.toolCallCount * 64) / 4));
    const thinkingTokens = Math.ceil(this.thoughtChars / 4);
    return {
      promptTokens,
      outputTokens,
      thinkingTokens,
      cachedTokens: 0,
      totalTokens: promptTokens + outputTokens + thinkingTokens
    };
  }
}

function findPartialTagTail(text: string, tag: string): string {
  const maxCheck = Math.min(text.length, tag.length - 1);
  for (let len = maxCheck; len >= 1; len -= 1) {
    if (text.endsWith(tag.slice(0, len))) return tag.slice(0, len);
  }
  return "";
}

export function openAiJsonToCloudCode(
  rawBody: string | Buffer,
  entry: ExternalModelEntry,
  traceId: string,
  includeThoughts: boolean,
  estimatedPromptChars = 0
): { readonly json: string; readonly usage: ExtractedUsage; readonly capture: AssistantTurnCapture } {
  const modelVersion = `${entry.providerId}/${entry.remoteModelId}`;
  let parsed: Record<string, unknown> | undefined;
  try {
    parsed = asRecord(JSON.parse(typeof rawBody === "string" ? rawBody : rawBody.toString("utf8")));
  } catch {
    parsed = undefined;
  }

  const choice = asRecord(asArray(parsed?.["choices"])[0]);
  const msg = asRecord(choice?.["message"]);
  const parts: Record<string, unknown>[] = [];

  const structured = extractStructuredContentChunks(msg?.["content"]);
  let capturedReasoning = asText(msg?.["reasoning"]) || asText(msg?.["reasoning_content"]) || structured.thinking;
  if (capturedReasoning && includeThoughts) {
    parts.push({ text: capturedReasoning, thought: true });
  }

  let visibleText = "";
  if (structured.text) {
    const thinkMatch = /^<think>([\s\S]*?)<\/think>\s*([\s\S]*)$/.exec(structured.text);
    if (thinkMatch) {
      if (thinkMatch[1]) {
        capturedReasoning += thinkMatch[1];
        if (includeThoughts) parts.push({ text: thinkMatch[1], thought: true });
      }
      if (thinkMatch[2]) {
        visibleText = thinkMatch[2];
        parts.push({ text: thinkMatch[2] });
      }
    } else {
      visibleText = structured.text;
      parts.push({ text: structured.text });
    }
  }

  const toolCallIds: string[] = [];
  for (const [idx, rawTc] of asArray(msg?.["tool_calls"]).entries()) {
    const tc = asRecord(rawTc);
    const fn = asRecord(tc?.["function"]);
    const name = asText(fn?.["name"]).trim();
    if (!name) continue;
    const taggedId = tagExternalToolCallId(entry.providerId, asText(tc?.["id"]), `${traceId}_${idx}`);
    toolCallIds.push(taggedId);
    parts.push({
      functionCall: {
        id: taggedId,
        name,
        args: safeParseToolArgs(asText(fn?.["arguments"]))
      }
    });
  }

  if (parts.length === 0) parts.push({ text: "" });

  const usage =
    extractOpenAiUsage(asRecord(parsed?.["usage"]) ?? asRecord(asRecord(parsed?.["x_groq"])?.["usage"])) ?? {
      promptTokens: Math.max(1, Math.ceil(estimatedPromptChars / 4)),
      outputTokens: Math.max(1, Math.ceil(visibleText.length / 4)),
      thinkingTokens: Math.ceil(capturedReasoning.length / 4),
      cachedTokens: 0,
      totalTokens: Math.max(1, Math.ceil(estimatedPromptChars / 4)) + Math.max(1, Math.ceil(visibleText.length / 4))
    };

  const reasoningDetails = Array.isArray(msg?.["reasoning_details"])
    ? (msg["reasoning_details"] as readonly unknown[])
    : undefined;
  const textHash = hashAssistantText(visibleText);

  const responseObj = {
    response: {
      candidates: [
        {
          content: { role: "model", parts },
          finishReason: mapFinishReason(asText(choice?.["finish_reason"]) || "stop")
        }
      ],
      usageMetadata: buildUsageMetadata(usage),
      modelVersion,
      ...(asText(parsed?.["id"]) ? { responseId: asText(parsed?.["id"]) } : {})
    },
    traceId,
    metadata: {}
  };

  return {
    json: JSON.stringify(responseObj),
    usage,
    capture: {
      toolCallIds,
      ...(textHash ? { textHash } : {}),
      ...(capturedReasoning ? { reasoningContent: capturedReasoning } : {}),
      ...(reasoningDetails && reasoningDetails.length > 0 ? { reasoningDetails } : {})
    }
  };
}

export function openAiErrorToGoogleError(status: number, raw: Buffer, providerLabel: string): string {
  let detail = "";
  try {
    const parsed = asRecord(JSON.parse(raw.toString("utf8")));
    const err = asRecord(parsed?.["error"]);
    detail = redact(asText(err?.["message"]) || asText(parsed?.["message"]) || raw.toString("utf8"));
  } catch {
    detail = redact(raw.toString("utf8"));
  }

  let statusCode = "INTERNAL";
  if (status === 400 || status === 422) statusCode = "INVALID_ARGUMENT";
  else if (status === 401 || status === 403) statusCode = "UNAUTHENTICATED";
  else if (status === 404) statusCode = "NOT_FOUND";
  else if (status === 413) statusCode = "INVALID_ARGUMENT";
  else if (status === 429) statusCode = "RESOURCE_EXHAUSTED";
  else if (status >= 500) statusCode = "UNAVAILABLE";

  const friendly = detail
    ? `[${providerLabel} HTTP ${status}] ${detail}`
    : `[${providerLabel} HTTP ${status}] Yêu cầu tới API thất bại.`;

  return JSON.stringify({
    error: {
      code: status,
      message: friendly,
      status: statusCode
    }
  });
}
