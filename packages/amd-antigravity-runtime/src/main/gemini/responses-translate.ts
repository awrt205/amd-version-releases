/**
 * OpenAI / xAI Responses API (`POST /responses`) Translator (M6).
 *
 * Translates Antigravity's Cloud Code Gemini `v1internal` chat payloads to
 * Responses API and converts Responses API SSE / JSON replies back into
 * Cloud Code Gemini chunks, preserving `reasoning.encrypted_content` in
 * `ReasoningLedger` across multi-turn tool loops (critical for xAI & OpenAI).
 */

import type { ExternalModelEntry } from "./providers.js";
import type { ProviderPreset } from "./registry.js";
import {
  hashAssistantText,
  tagExternalToolCallId,
  ToolCallIdMapper,
  type ReasoningLedger
} from "./session-continuity.js";
import type { AssistantTurnCapture, ExtractedUsage, OpenAiTranslateOptions } from "./openai-translate.js";
import {
  buildUsageMetadata,
  compactSystemPrompt,
  extractToolsForOpenAi,
  mapFinishReason,
  modelSupportsToolCalling,
  safeParseToolArgs
} from "./openai-translate.js";

function asRecord(v: unknown): Record<string, unknown> | undefined {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}

function asArray(v: unknown): readonly unknown[] {
  return Array.isArray(v) ? v : [];
}

function asText(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function asNumber(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function extractSystemInstructions(inner: Record<string, unknown>): string {
  const sys = asRecord(inner["systemInstruction"]);
  if (!sys) return "";
  const chunks: string[] = [];
  for (const part of asArray(sys["parts"])) {
    const t = asText(asRecord(part)?.["text"]);
    if (t) chunks.push(t);
  }
  return chunks.join("\n").trim();
}

function serializeToolOutput(resp: Record<string, unknown> | undefined): string {
  if (!resp) return "{}";
  if (typeof resp["result"] === "string") return resp["result"];
  if (typeof resp["output"] === "string") return resp["output"];
  if (typeof resp["content"] === "string") return resp["content"];
  try {
    return JSON.stringify(resp);
  } catch {
    return String(resp);
  }
}

export interface ResponsesTranslatedBundle {
  readonly body: Record<string, unknown>;
  readonly historyCompacted: boolean;
  readonly toolIdMapper: ToolCallIdMapper;
}

/**
 * Translates Cloud Code Gemini inner request into an OpenAI / xAI Responses API body.
 */
export function geminiInnerToResponsesRequest(
  inner: Record<string, unknown>,
  entry: ExternalModelEntry,
  options: OpenAiTranslateOptions
): ResponsesTranslatedBundle {
  const preset: ProviderPreset | undefined = options.preset;
  const quirks = preset?.quirks;
  const toolIdMapper = new ToolCallIdMapper(quirks?.toolCallId);
  const supportsVision = entry.supportsImages === true;
  const shouldDropTools = options.dropTools === true || !modelSupportsToolCalling(entry);

  let instructions = extractSystemInstructions(inner);
  let historyCompacted = false;
  if (options.maxInputTokens !== undefined && instructions.length > Math.floor(options.maxInputTokens * 1.4)) {
    instructions = compactSystemPrompt(instructions, Math.max(900, Math.floor(options.maxInputTokens * 0.55)));
    historyCompacted = true;
  }

  const inputItems: Record<string, unknown>[] = [];
  let syntheticCallSeq = 0;
  const pendingCallIds: string[] = [];

  const flushDanglingToolCalls = () => {
    while (pendingCallIds.length > 0) {
      const id = pendingCallIds.shift()!;
      inputItems.push({
        type: "function_call_output",
        call_id: id,
        output: "[không có kết quả]"
      });
    }
  };

  for (const rawContent of asArray(inner["contents"])) {
    const content = asRecord(rawContent);
    if (!content) continue;
    const role = asText(content["role"]).toLowerCase();
    const parts = asArray(content["parts"]);

    if (role === "model" || role === "assistant") {
      flushDanglingToolCalls();
      const textParts: string[] = [];
      const fnCalls: Array<{ readonly internalId: string; readonly providerId: string; readonly name: string; readonly argsJson: string }> = [];

      for (const rawPart of parts) {
        const part = asRecord(rawPart);
        if (!part) continue;
        if (part["thought"] === true) continue;
        const text = asText(part["text"]);
        if (text) textParts.push(text);
        const fc = asRecord(part["functionCall"]);
        if (fc) {
          const name = asText(fc["name"]).trim();
          if (!name) continue;
          syntheticCallSeq += 1;
          const internalId = asText(fc["id"]).trim() || `call_hist_${syntheticCallSeq}`;
          const providerId = toolIdMapper.toProvider(internalId);
          let argsJson = "{}";
          try {
            argsJson = JSON.stringify(fc["args"] ?? {});
          } catch {
            argsJson = "{}";
          }
          fnCalls.push({ internalId, providerId, name, argsJson });
        }
      }

      const mergedText = textParts.join("\n").trim();

      // Replay encrypted reasoning items from ReasoningLedger ONLY when produced by the exact same model
      if (options.ledger) {
        const internalIds = fnCalls.map((c) => c.internalId);
        const ledgerHit = options.ledger.findForTurn(internalIds, hashAssistantText(mergedText));
        if (
          ledgerHit &&
          ledgerHit.instanceId === entry.providerId &&
          ledgerHit.modelId === entry.remoteModelId &&
          Array.isArray(ledgerHit.encryptedReasoningItems)
        ) {
          for (const encItem of ledgerHit.encryptedReasoningItems) {
            const rec = asRecord(encItem);
            if (rec) inputItems.push(rec);
          }
        }
      }

      if (mergedText) {
        inputItems.push({
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: mergedText }]
        });
      }

      if (!shouldDropTools) {
        for (const call of fnCalls) {
          inputItems.push({
            type: "function_call",
            call_id: call.providerId,
            name: call.name,
            arguments: call.argsJson
          });
          pendingCallIds.push(call.providerId);
        }
      } else if (fnCalls.length > 0) {
        const summary = fnCalls.map((c) => `[Đã gọi ${c.name}(${c.argsJson.slice(0, 200)})]`).join("\n");
        inputItems.push({
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: summary }]
        });
      }
      continue;
    }

    // User / tool response parts
    const userContent: Record<string, unknown>[] = [];
    for (const rawPart of parts) {
      const part = asRecord(rawPart);
      if (!part) continue;

      const fr = asRecord(part["functionResponse"]);
      if (fr) {
        const name = asText(fr["name"]).trim() || "tool";
        const internalId = asText(fr["id"]).trim();
        const providerId = internalId ? toolIdMapper.toProvider(internalId) : pendingCallIds[0] ?? `call_resp_${++syntheticCallSeq}`;
        const idx = pendingCallIds.indexOf(providerId);
        if (idx >= 0) pendingCallIds.splice(idx, 1);

        const outText = serializeToolOutput(asRecord(fr["response"]));
        if (!shouldDropTools) {
          inputItems.push({
            type: "function_call_output",
            call_id: providerId,
            output: outText
          });
        } else {
          userContent.push({ type: "input_text", text: `[Kết quả ${name}: ${outText.slice(0, 800)}]` });
        }
        continue;
      }

      const text = asText(part["text"]);
      if (text) {
        userContent.push({ type: "input_text", text });
        continue;
      }

      const inlineData = asRecord(part["inlineData"]);
      if (inlineData) {
        if (!supportsVision) {
          userContent.push({ type: "input_text", text: "[ảnh đã bỏ: model hiện tại không đọc được ảnh]" });
        } else {
          const mime = asText(inlineData["mimeType"]) || "image/png";
          const data = asText(inlineData["data"]);
          if (data) {
            userContent.push({ type: "input_image", image_url: `data:${mime};base64,${data}` });
          }
        }
      }
    }

    if (userContent.length > 0) {
      flushDanglingToolCalls();
      inputItems.push({
        type: "message",
        role: "user",
        content: userContent
      });
    }
  }

  flushDanglingToolCalls();
  if (inputItems.length === 0) {
    inputItems.push({ type: "message", role: "user", content: [{ type: "input_text", text: "Continue." }] });
  }

  const body: Record<string, unknown> = {
    model: entry.remoteModelId,
    input: inputItems,
    stream: options.stream,
    store: false
  };
  if (instructions) {
    body["instructions"] = instructions;
  }

  if (!shouldDropTools) {
    const openAiTools = extractToolsForOpenAi(inner, false, false);
    if (openAiTools.length > 0) {
      body["tools"] = openAiTools
        .map((t) => {
          const fn = asRecord(asRecord(t)?.["function"]);
          if (!fn) return null;
          return {
            type: "function",
            name: asText(fn["name"]),
            description: asText(fn["description"]),
            parameters: fn["parameters"] ?? { type: "object", properties: {} }
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
    }
  }

  const gen = asRecord(inner["generationConfig"]);
  if (gen) {
    const temp = asNumber(gen["temperature"]);
    if (temp !== undefined) body["temperature"] = Math.max(0, Math.min(2, temp));
    const topP = asNumber(gen["topP"]);
    if (topP !== undefined && topP > 0 && topP <= 1) body["top_p"] = topP;
    const maxOut = asNumber(gen["maxOutputTokens"]);
    if (maxOut !== undefined && maxOut > 0) {
      body["max_output_tokens"] = Math.min(Math.floor(maxOut), entry.maxOutputTokens);
    }
  }

  const omitEffort = options.omitReasoningEffort === true || entry.capabilities?.omitReasoningEffort === true;
  if (entry.supportsThinking && !omitEffort) {
    const supported = entry.reasoningEfforts ?? quirks?.reasoning.supportedEfforts;
    let effort = options.reasoningEffort ?? entry.capabilities?.reasoning.defaultEffort ?? "medium";
    if (supported && supported.length > 0 && !supported.includes(effort)) {
      effort = supported.includes("medium") ? "medium" : supported[0]!;
    }
    if (effort !== "none" || supported?.includes("none")) {
      body["reasoning"] = {
        effort,
        ...(options.thoughts ? { summary: "auto" } : {})
      };
      body["include"] = ["reasoning.encrypted_content"];
    }
  }

  return { body, historyCompacted, toolIdMapper };
}

function extractResponsesUsage(usageObj: Record<string, unknown> | undefined, estimatedPromptTokens: number, outChars: number): ExtractedUsage {
  const input = asNumber(usageObj?.["input_tokens"]) ?? estimatedPromptTokens;
  const output = asNumber(usageObj?.["output_tokens"]) ?? Math.max(1, Math.ceil(outChars / 4));
  const outDetails = asRecord(usageObj?.["output_tokens_details"]);
  const inDetails = asRecord(usageObj?.["input_tokens_details"]);
  const thinking = asNumber(outDetails?.["reasoning_tokens"]) ?? 0;
  const cached = asNumber(inDetails?.["cached_tokens"]) ?? 0;
  const total = asNumber(usageObj?.["total_tokens"]) ?? input + output;
  return {
    promptTokens: Math.max(0, Math.floor(input)),
    outputTokens: Math.max(0, Math.floor(output)),
    thinkingTokens: Math.max(0, Math.floor(thinking)),
    cachedTokens: Math.max(0, Math.floor(cached)),
    totalTokens: Math.max(0, Math.floor(total))
  };
}

export interface ResponsesTurnCapture extends AssistantTurnCapture {
  readonly encryptedReasoningItems?: readonly unknown[];
}

/**
 * Streaming converter: OpenAI / xAI Responses API SSE -> Cloud Code Gemini SSE.
 */
export class ResponsesStreamToCloudCode {
  private readonly entry: ExternalModelEntry;
  private readonly traceId: string;
  private readonly thoughts: boolean;
  private readonly estimatedPromptTokens: number;
  private emittedAny = false;
  private emittedFinish = false;
  private outChars = 0;
  private answerAccum = "";
  private thinkingAccum = "";
  private finishReason = "STOP";
  private usage: ExtractedUsage | undefined;
  private readonly callItems = new Map<string, { id: string; name: string; args: string }>();
  private readonly emittedToolIds: string[] = [];
  private readonly encryptedReasoningItems: unknown[] = [];

  constructor(entry: ExternalModelEntry, traceId: string, thoughts: boolean, estimatedPromptChars: number) {
    this.entry = entry;
    this.traceId = traceId;
    this.thoughts = thoughts;
    this.estimatedPromptTokens = Math.max(1, Math.ceil(estimatedPromptChars / 4));
  }

  private envelope(parts: readonly Record<string, unknown>[], finishReason?: string, usage?: ExtractedUsage): string {
    const candidate: Record<string, unknown> = {
      content: { role: "model", parts },
      index: 0
    };
    if (finishReason) candidate["finishReason"] = finishReason;
    const response: Record<string, unknown> = {
      candidates: [candidate],
      modelVersion: this.entry.modelEnum
    };
    if (usage) response["usageMetadata"] = buildUsageMetadata(usage);
    return `data: ${JSON.stringify({ response, traceId: this.traceId })}\n\n`;
  }

  pushChunk(payload: string): string[] {
    const trimmed = payload.trim();
    if (!trimmed || trimmed === "[DONE]") return [];
    let obj: Record<string, unknown> | undefined;
    try {
      obj = asRecord(JSON.parse(trimmed));
    } catch {
      return [];
    }
    if (!obj) return [];

    const evType = asText(obj["type"]);
    const out: string[] = [];

    if (evType === "response.output_text.delta") {
      const delta = asText(obj["delta"]);
      if (delta) {
        this.emittedAny = true;
        this.outChars += delta.length;
        this.answerAccum += delta;
        out.push(this.envelope([{ text: delta }]));
      }
      return out;
    }

    if (evType === "response.reasoning_summary_text.delta" || evType === "response.reasoning_text.delta") {
      const delta = asText(obj["delta"]);
      if (delta) {
        this.outChars += delta.length;
        this.thinkingAccum += delta;
        if (this.thoughts) {
          this.emittedAny = true;
          out.push(this.envelope([{ thought: true, text: delta }]));
        }
      }
      return out;
    }

    if (evType === "response.output_item.added") {
      const item = asRecord(obj["item"]);
      if (item && asText(item["type"]) === "function_call") {
        const itemId = asText(item["id"]) || asText(item["call_id"]);
        const callId = asText(item["call_id"]) || itemId;
        const name = asText(item["name"]);
        const args = asText(item["arguments"]);
        if (itemId) {
          this.callItems.set(itemId, { id: callId, name, args });
        }
      }
      return out;
    }

    if (evType === "response.function_call_arguments.delta") {
      const itemId = asText(obj["item_id"]);
      const delta = asText(obj["delta"]);
      if (itemId && delta) {
        const cur = this.callItems.get(itemId) ?? { id: itemId, name: "", args: "" };
        cur.args += delta;
        this.callItems.set(itemId, cur);
      }
      return out;
    }

    if (evType === "response.output_item.done") {
      const item = asRecord(obj["item"]);
      if (!item) return out;
      const itemType = asText(item["type"]);
      if (itemType === "reasoning") {
        if (item["encrypted_content"]) {
          this.encryptedReasoningItems.push(item);
        }
      } else if (itemType === "function_call") {
        const itemId = asText(item["id"]) || asText(item["call_id"]);
        const prev = itemId ? this.callItems.get(itemId) : undefined;
        const rawCallId = asText(item["call_id"]) || prev?.id || itemId;
        const name = asText(item["name"]) || prev?.name || "";
        const rawArgs = asText(item["arguments"]) || prev?.args || "{}";
        if (name) {
          const taggedId = tagExternalToolCallId(
            this.entry.providerId,
            rawCallId,
            `resp_${this.emittedToolIds.length + 1}`
          );
          this.emittedToolIds.push(taggedId);
          this.emittedAny = true;
          out.push(
            this.envelope([
              {
                functionCall: {
                  id: taggedId,
                  name,
                  args: safeParseToolArgs(rawArgs)
                }
              }
            ])
          );
        }
      }
      return out;
    }

    if (evType === "response.completed" || evType === "response.incomplete") {
      const resp = asRecord(obj["response"]);
      const usageRec = asRecord(resp?.["usage"]);
      this.usage = extractResponsesUsage(usageRec, this.estimatedPromptTokens, this.outChars);
      const status = asText(resp?.["status"]);
      this.finishReason = status === "incomplete" ? "MAX_TOKENS" : mapFinishReason("stop");
      for (const item of asArray(resp?.["output"])) {
        const rec = asRecord(item);
        if (rec && asText(rec["type"]) === "reasoning" && rec["encrypted_content"]) {
          if (!this.encryptedReasoningItems.includes(rec)) {
            this.encryptedReasoningItems.push(rec);
          }
        }
      }
      return out;
    }

    return out;
  }

  finish(): { readonly events: string[]; readonly usage: ExtractedUsage; readonly capture: ResponsesTurnCapture } {
    const usage = this.usage ?? extractResponsesUsage(undefined, this.estimatedPromptTokens, this.outChars);
    const events: string[] = [];
    if (!this.emittedFinish) {
      this.emittedFinish = true;
      const parts = this.emittedAny ? [] : [{ text: "" }];
      events.push(this.envelope(parts, this.finishReason, usage));
    }
    const textHash = hashAssistantText(this.answerAccum);
    const capture: ResponsesTurnCapture = {
      toolCallIds: [...this.emittedToolIds],
      ...(textHash ? { textHash } : {}),
      ...(this.thinkingAccum ? { reasoningContent: this.thinkingAccum } : {}),
      ...(this.encryptedReasoningItems.length > 0
        ? { encryptedReasoningItems: [...this.encryptedReasoningItems] }
        : {})
    };
    return { events, usage, capture };
  }
}

/**
 * Non-streaming converter: OpenAI / xAI Responses JSON -> Cloud Code Gemini JSON.
 */
export function responsesJsonToCloudCode(
  raw: Buffer,
  entry: ExternalModelEntry,
  traceId: string,
  thoughts: boolean,
  estimatedPromptChars: number
): { readonly json: string; readonly usage: ExtractedUsage; readonly capture: ResponsesTurnCapture } {
  let obj: Record<string, unknown> | undefined;
  try {
    obj = asRecord(JSON.parse(raw.toString("utf8")));
  } catch {
    obj = undefined;
  }

  const parts: Record<string, unknown>[] = [];
  const emittedToolIds: string[] = [];
  const encryptedReasoningItems: unknown[] = [];
  let answerAccum = "";
  let thinkingAccum = "";

  for (const item of asArray(obj?.["output"])) {
    const rec = asRecord(item);
    if (!rec) continue;
    const itemType = asText(rec["type"]);
    if (itemType === "reasoning") {
      if (rec["encrypted_content"]) encryptedReasoningItems.push(rec);
      for (const s of asArray(rec["summary"])) {
        const st = asText(asRecord(s)?.["text"]);
        if (st) {
          thinkingAccum += st;
          if (thoughts) parts.push({ thought: true, text: st });
        }
      }
    } else if (itemType === "message") {
      for (const c of asArray(rec["content"])) {
        const cr = asRecord(c);
        const t = asText(cr?.["text"]);
        if (t) {
          answerAccum += t;
          parts.push({ text: t });
        }
      }
    } else if (itemType === "function_call") {
      const name = asText(rec["name"]);
      if (!name) continue;
      const taggedId = tagExternalToolCallId(
        entry.providerId,
        asText(rec["call_id"]) || asText(rec["id"]),
        `resp_${emittedToolIds.length + 1}`
      );
      emittedToolIds.push(taggedId);
      parts.push({
        functionCall: {
          id: taggedId,
          name,
          args: safeParseToolArgs(asText(rec["arguments"]) || "{}")
        }
      });
    }
  }

  if (parts.length === 0) {
    const fallbackText = asText(obj?.["output_text"]);
    if (fallbackText) {
      answerAccum = fallbackText;
      parts.push({ text: fallbackText });
    } else {
      parts.push({ text: "" });
    }
  }

  const usage = extractResponsesUsage(
    asRecord(obj?.["usage"]),
    Math.max(1, Math.ceil(estimatedPromptChars / 4)),
    answerAccum.length + thinkingAccum.length
  );
  const finishReason = asText(obj?.["status"]) === "incomplete" ? "MAX_TOKENS" : "STOP";
  const json = JSON.stringify({
    response: {
      candidates: [{ content: { role: "model", parts }, finishReason, index: 0 }],
      usageMetadata: buildUsageMetadata(usage),
      modelVersion: entry.modelEnum
    },
    traceId
  });

  const textHash = hashAssistantText(answerAccum);
  const capture: ResponsesTurnCapture = {
    toolCallIds: emittedToolIds,
    ...(textHash ? { textHash } : {}),
    ...(thinkingAccum ? { reasoningContent: thinkingAccum } : {}),
    ...(encryptedReasoningItems.length > 0 ? { encryptedReasoningItems } : {})
  };
  return { json, usage, capture };
}
