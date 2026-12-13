/**
 * Cross-Model Same-Session Continuity Engine (Section 7).
 *
 * Enables seamless mid-session model switching inside Antigravity (e.g.
 * Groq reads files -> OpenAI writes plan -> native Gemini edits files) without
 * breaking history or triggering HTTP 400 protocol rejections:
 *
 * 1. ToolCallIdMapper: every external tool call emitted to Antigravity carries
 *    `call_amd_<instance>_<rawId>` so passthrough unambiguously distinguishes
 *    external turns from Gemini-generated turns.
 * 2. Gemini Signature Bridge (7.3): ONLY when a native Gemini chat passthrough
 *    body contains `call_amd_` tool calls missing `thoughtSignature`, injects
 *    Google's official `"skip_thought_signature_validator"` on those exact parts
 *    (zero-copy byte-for-byte passthrough otherwise).
 * 3. Plan B Fallback Textify (7.8): if Cloud Code rejects the validator token,
 *    rewrites only `call_amd_` functionCall/functionResponse turns into plain
 *    model text summaries on the outbound Gemini request without mutating local
 *    Antigravity chat history.
 * 4. ReasoningLedger (7.4): persists external turn reasoning (`reasoning_content`
 *    for DeepSeek, `reasoning_details` for OpenRouter) in `byok-session-ledger.jsonl`
 *    (7-day TTL, 50 MB cap, oldest pruned first) keyed by toolCallId / textHash.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

export const AMD_TOOL_CALL_PREFIX = "call_amd_";
export const GEMINI_SKIP_THOUGHT_SIGNATURE = "skip_thought_signature_validator";

const LEDGER_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LEDGER_MAX_BYTES = 50 * 1024 * 1024;
const LEDGER_MAX_MEMORY_ENTRIES = 2000;

export interface ReasoningLedgerEntry {
  readonly ts: number;
  readonly sessionId?: string;
  readonly instanceId: string;
  readonly presetId: string;
  readonly modelId: string;
  readonly toolCallIds: readonly string[];
  readonly textHash?: string;
  readonly reasoningContent?: string;
  readonly reasoningDetails?: readonly unknown[];
  readonly encryptedReasoningItems?: readonly unknown[];
}

export interface GeminiPassthroughBridgeResult {
  readonly modified: boolean;
  readonly body: Buffer;
  readonly patchedParts: number;
  readonly mode: "untouched" | "signature_bridge" | "textify_fallback";
}

function asRecord(v: unknown): Record<string, unknown> | undefined {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}

function asArray(v: unknown): readonly unknown[] {
  return Array.isArray(v) ? v : [];
}

function asText(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function hashAssistantText(text: string): string | undefined {
  const clean = text.trim();
  if (!clean) return undefined;
  return crypto.createHash("sha256").update(clean, "utf8").digest("hex").slice(0, 24);
}

/**
 * Ensures EVERY tool call emitted by an external provider carries the
 * `call_amd_<instance>_<raw>` origin marker (section 7.3 & 7.5).
 */
export function tagExternalToolCallId(instanceId: string, rawId: string | undefined, fallbackSuffix: string): string {
  const cleanInstance = instanceId.replace(/[^a-zA-Z0-9]+/g, "").slice(0, 12) || "ext";
  const trimmed = (rawId ?? "").trim();
  if (trimmed.startsWith(AMD_TOOL_CALL_PREFIX)) return trimmed;
  const base = trimmed || fallbackSuffix;
  // Keep deterministic & bounded length (< 64 chars so strict providers accept it)
  const sanitized = base.replace(/[^a-zA-Z0-9_-]+/g, "_");
  const candidate = `${AMD_TOOL_CALL_PREFIX}${cleanInstance}_${sanitized}`;
  if (candidate.length <= 60) return candidate;
  const digest = crypto.createHash("sha256").update(base, "utf8").digest("hex").slice(0, 16);
  return `${AMD_TOOL_CALL_PREFIX}${cleanInstance}_${digest}`;
}

/**
 * Deterministic outbound tool-call ID mapper when a provider enforces strict ID format
 * (e.g. `strict(^[a-zA-Z0-9]{9}$)`). Keeps assistant.tool_calls[].id and tool.tool_call_id
 * 100% consistent within a request and across turns.
 */
export class ToolCallIdMapper {
  private readonly strictRegex: RegExp | undefined;
  private readonly forward = new Map<string, string>();
  private readonly reverse = new Map<string, string>();

  constructor(rule?: string) {
    if (rule && rule.startsWith("strict(") && rule.endsWith(")")) {
      try {
        this.strictRegex = new RegExp(rule.slice(7, -1));
      } catch {
        this.strictRegex = undefined;
      }
    }
  }

  toProvider(internalId: string): string {
    if (!this.strictRegex || this.strictRegex.test(internalId)) {
      return internalId;
    }
    const existing = this.forward.get(internalId);
    if (existing) return existing;
    const hash = crypto.createHash("sha256").update(internalId, "utf8").digest("hex");
    // Alphanumeric 9-char fallback works for strict providers like Mistral if needed
    const mapped = hash.slice(0, 9);
    this.forward.set(internalId, mapped);
    this.reverse.set(mapped, internalId);
    return mapped;
  }

  fromProvider(providerId: string): string {
    return this.reverse.get(providerId) ?? providerId;
  }
}

export class ReasoningLedger {
  private file: string | undefined;
  private readonly byToolCallId = new Map<string, ReasoningLedgerEntry>();
  private readonly byTextHash = new Map<string, ReasoningLedgerEntry>();
  private readonly ordered: ReasoningLedgerEntry[] = [];
  /** Sessions where DeepSeek rejected cross-model thinking+tools and fell back to thinking disabled. */
  private readonly deepSeekThinkingDisabledSessions = new Set<string>();

  open(directory: string): void {
    this.file = path.join(directory, "byok-session-ledger.jsonl");
    this.loadFromDisk();
  }

  record(entry: Omit<ReasoningLedgerEntry, "ts">, now = Date.now()): void {
    if (!entry.reasoningContent && (!entry.reasoningDetails || entry.reasoningDetails.length === 0)) {
      // Still record origin metadata when tool calls exist so cross-provider checks know who authored a turn
      if (entry.toolCallIds.length === 0) return;
    }
    const full: ReasoningLedgerEntry = { ...entry, ts: now };
    this.indexEntry(full);
    this.appendToDisk(full);
  }

  findForTurn(toolCallIds: readonly string[], textHash?: string): ReasoningLedgerEntry | undefined {
    for (const id of toolCallIds) {
      const hit = this.byToolCallId.get(id);
      if (hit) return hit;
    }
    if (textHash) {
      return this.byTextHash.get(textHash);
    }
    return undefined;
  }

  isDeepSeekThinkingDisabled(sessionId: string | undefined): boolean {
    if (!sessionId) return false;
    return this.deepSeekThinkingDisabledSessions.has(sessionId);
  }

  markDeepSeekThinkingDisabled(sessionId: string | undefined): void {
    if (!sessionId) return;
    this.deepSeekThinkingDisabledSessions.add(sessionId);
  }

  stats(): { readonly entries: number; readonly sizeBytes: number; readonly path: string } {
    let sizeBytes = 0;
    if (this.file) {
      try {
        sizeBytes = fs.statSync(this.file).size;
      } catch {
        sizeBytes = 0;
      }
    }
    return { entries: this.ordered.length, sizeBytes, path: this.file ?? "" };
  }

  clear(): void {
    this.byToolCallId.clear();
    this.byTextHash.clear();
    this.ordered.length = 0;
    this.deepSeekThinkingDisabledSessions.clear();
    if (!this.file) return;
    try {
      fs.rmSync(this.file, { force: true });
    } catch {
      // Non-fatal
    }
  }

  private indexEntry(entry: ReasoningLedgerEntry): void {
    this.ordered.push(entry);
    for (const id of entry.toolCallIds) {
      this.byToolCallId.set(id, entry);
    }
    if (entry.textHash) {
      this.byTextHash.set(entry.textHash, entry);
    }
    while (this.ordered.length > LEDGER_MAX_MEMORY_ENTRIES) {
      const evicted = this.ordered.shift();
      if (!evicted) break;
      for (const id of evicted.toolCallIds) {
        if (this.byToolCallId.get(id) === evicted) this.byToolCallId.delete(id);
      }
      if (evicted.textHash && this.byTextHash.get(evicted.textHash) === evicted) {
        this.byTextHash.delete(evicted.textHash);
      }
    }
  }

  private loadFromDisk(): void {
    if (!this.file || !fs.existsSync(this.file)) return;
    try {
      const raw = fs.readFileSync(this.file, "utf8");
      const cutoff = Date.now() - LEDGER_TTL_MS;
      const validLines: string[] = [];
      let expiredCount = 0;
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("{")) continue;
        try {
          const parsed = JSON.parse(trimmed) as ReasoningLedgerEntry;
          if (!parsed || typeof parsed.ts !== "number" || parsed.ts < cutoff) {
            expiredCount += 1;
            continue;
          }
          this.indexEntry(parsed);
          validLines.push(trimmed);
        } catch {
          // Skip corrupt line
        }
      }
      if (expiredCount > 0) {
        this.rewriteLines(validLines);
      }
    } catch {
      // Non-fatal
    }
  }

  private appendToDisk(entry: ReasoningLedgerEntry): void {
    if (!this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const line = `${JSON.stringify(entry)}\n`;
      fs.appendFileSync(this.file, line, { encoding: "utf8", mode: 0o600 });
      const stat = fs.statSync(this.file);
      if (stat.size > LEDGER_MAX_BYTES) {
        this.pruneOldestOnDisk();
      }
    } catch {
      // Non-fatal
    }
  }

  private pruneOldestOnDisk(): void {
    if (!this.file) return;
    try {
      const cutoff = Date.now() - LEDGER_TTL_MS;
      const raw = fs.readFileSync(this.file, "utf8").split(/\r?\n/).filter((l) => l.trim().startsWith("{"));
      const kept: string[] = [];
      let bytes = 0;
      const targetBytes = Math.floor(LEDGER_MAX_BYTES * 0.75);
      for (let i = raw.length - 1; i >= 0; i -= 1) {
        const line = raw[i]!;
        try {
          const parsed = JSON.parse(line) as { ts?: number };
          if (typeof parsed.ts === "number" && parsed.ts < cutoff) continue;
        } catch {
          continue;
        }
        const lineBytes = Buffer.byteLength(line, "utf8") + 1;
        if (bytes + lineBytes > targetBytes) break;
        kept.unshift(line);
        bytes += lineBytes;
      }
      this.rewriteLines(kept);
    } catch {
      // Non-fatal
    }
  }

  private rewriteLines(lines: readonly string[]): void {
    if (!this.file) return;
    const tmp = `${this.file}.tmp`;
    const text = lines.length > 0 ? `${lines.join("\n")}\n` : "";
    fs.writeFileSync(tmp, text, { encoding: "utf8", mode: 0o600 });
    try {
      fs.renameSync(tmp, this.file);
    } catch {
      fs.writeFileSync(this.file, text, { encoding: "utf8", mode: 0o600 });
      try {
        fs.unlinkSync(tmp);
      } catch {
        // Ignore
      }
    }
  }
}

function maybeGunzip(body: Buffer, contentEncoding: string | undefined): { readonly decoded: Buffer; readonly wasGzip: boolean } {
  const enc = (contentEncoding ?? "").toLowerCase();
  if (enc === "gzip" || enc === "x-gzip" || (body.length >= 2 && body[0] === 0x1f && body[1] === 0x8b)) {
    try {
      return { decoded: zlib.gunzipSync(body), wasGzip: true };
    } catch {
      return { decoded: body, wasGzip: false };
    }
  }
  return { decoded: body, wasGzip: false };
}

function safeTruncateJson(value: unknown, maxChars: number): string {
  let text = "";
  try {
    text = typeof value === "string" ? value : JSON.stringify(value ?? {});
  } catch {
    text = String(value ?? "");
  }
  if (text.length <= maxChars) return text;
  const head = Math.floor(maxChars * 0.6);
  const tail = Math.max(0, maxChars - head - 28);
  return `${text.slice(0, head)}...[đã rút gọn ${text.length - maxChars} ký tự]...${text.slice(text.length - tail)}`;
}

/**
 * Bridges external-model history when handing a session back to native Gemini
 * on Cloud Code passthrough (section 7.3 & Plan B section 7.8).
 *
 * Fast path: if the request buffer does NOT contain `call_amd_`, returns the
 * original bytes untouched (zero JSON parsing, byte-for-byte identical).
 */
export function bridgeGeminiPassthroughBody(
  rawBody: Buffer,
  contentEncoding: string | undefined,
  options: {
    readonly enableSignatureBridge: boolean;
    readonly enableFallbackTextify: boolean;
  }
): GeminiPassthroughBridgeResult {
  if (!options.enableSignatureBridge && !options.enableFallbackTextify) {
    return { modified: false, body: rawBody, patchedParts: 0, mode: "untouched" };
  }

  const { decoded, wasGzip } = maybeGunzip(rawBody, contentEncoding);
  // Zero-cost fast check: pure Gemini/Claude sessions never contain `call_amd_`
  if (!decoded.includes(AMD_TOOL_CALL_PREFIX)) {
    return { modified: false, body: rawBody, patchedParts: 0, mode: "untouched" };
  }

  let parsed: Record<string, unknown> | undefined;
  try {
    parsed = asRecord(JSON.parse(decoded.toString("utf8")));
  } catch {
    return { modified: false, body: rawBody, patchedParts: 0, mode: "untouched" };
  }
  if (!parsed) {
    return { modified: false, body: rawBody, patchedParts: 0, mode: "untouched" };
  }

  const inner = asRecord(parsed["request"]) ?? parsed;
  const contents = inner["contents"];
  if (!Array.isArray(contents) || contents.length === 0) {
    return { modified: false, body: rawBody, patchedParts: 0, mode: "untouched" };
  }

  let patchedParts = 0;

  if (options.enableFallbackTextify) {
    // Plan B (7.8): convert external (`call_amd_*`) functionCall / functionResponse
    // parts into plain text turns while leaving native Gemini turns untouched.
    const externalCallIds = new Set<string>();
    const nextContents: unknown[] = [];

    for (const rawContent of contents) {
      const content = asRecord(rawContent);
      if (!content || !Array.isArray(content["parts"])) {
        nextContents.push(rawContent);
        continue;
      }
      const role = asText(content["role"]).toLowerCase();
      const nextParts: unknown[] = [];

      for (const rawPart of content["parts"]) {
        const part = asRecord(rawPart);
        if (!part) {
          nextParts.push(rawPart);
          continue;
        }
        const fc = asRecord(part["functionCall"]);
        if (fc && asText(fc["id"]).startsWith(AMD_TOOL_CALL_PREFIX)) {
          const id = asText(fc["id"]);
          externalCallIds.add(id);
          const name = asText(fc["name"]) || "tool";
          nextParts.push({
            text: `[Model trước đã gọi công cụ \`${name}\` với tham số: ${safeTruncateJson(fc["args"], 800)}]`
          });
          patchedParts += 1;
          continue;
        }
        const fr = asRecord(part["functionResponse"]);
        if (fr && (asText(fr["id"]).startsWith(AMD_TOOL_CALL_PREFIX) || externalCallIds.has(asText(fr["id"])))) {
          const name = asText(fr["name"]) || "tool";
          nextParts.push({
            text: `[Kết quả công cụ \`${name}\`: ${safeTruncateJson(fr["response"], 2000)}]`
          });
          patchedParts += 1;
          continue;
        }
        nextParts.push(rawPart);
      }

      if (nextParts.length > 0) {
        nextContents.push({ ...content, role: role || content["role"], parts: nextParts });
      }
    }

    if (patchedParts === 0) {
      return { modified: false, body: rawBody, patchedParts: 0, mode: "untouched" };
    }
    inner["contents"] = nextContents;
    const serialized = Buffer.from(JSON.stringify(parsed), "utf8");
    const out = wasGzip ? zlib.gzipSync(serialized) : serialized;
    return { modified: true, body: out, patchedParts, mode: "textify_fallback" };
  }

  // Primary Plan (7.3): inject `thoughtSignature: "skip_thought_signature_validator"`
  // ONLY onto `functionCall` parts whose id starts with `call_amd_` and lack a signature.
  for (const rawContent of contents) {
    const content = asRecord(rawContent);
    if (!content) continue;
    const role = asText(content["role"]).toLowerCase();
    if (role !== "model" && role !== "assistant") continue;
    for (const rawPart of asArray(content["parts"])) {
      const part = asRecord(rawPart);
      if (!part) continue;
      const fc = asRecord(part["functionCall"]);
      if (!fc) continue;
      const id = asText(fc["id"]).trim();
      if (!id.startsWith(AMD_TOOL_CALL_PREFIX)) continue;
      const existingSig = asText(part["thoughtSignature"]) || asText(part["thought_signature"]);
      if (existingSig) continue;
      part["thoughtSignature"] = GEMINI_SKIP_THOUGHT_SIGNATURE;
      patchedParts += 1;
    }
  }

  if (patchedParts === 0) {
    return { modified: false, body: rawBody, patchedParts: 0, mode: "untouched" };
  }

  const serialized = Buffer.from(JSON.stringify(parsed), "utf8");
  const out = wasGzip ? zlib.gzipSync(serialized) : serialized;
  return { modified: true, body: out, patchedParts, mode: "signature_bridge" };
}
