/**
 * The loopback endpoint Antigravity's language server is pointed at (`127.0.0.1:<port>`).
 *
 * Handles:
 *  - `/v1internal:fetchAvailableModels`: injects active multi-provider BYOK models
 *    (Wave-1 presets + custom) into Antigravity's catalog while preserving native models.
 *  - `/v1internal:streamGenerateContent` & `/v1internal:generateContent`:
 *      1. External BYOK model -> OpenAI Chat Completions with provider quirks,
 *         429/503 retry, client abort propagation, capability learning, ReasoningLedger,
 *         and ContextBridge.
 *      2. Native Gemini/Claude passthrough -> byte-for-byte untouched unless the session
 *         contains `call_amd_*` external tool calls (in which case SessionContinuity
 *         bridges `thoughtSignature` or applies Plan-B textify fallback).
 */

import { once } from "node:events";
import fs from "node:fs";
import { request as insecureRequest } from "node:http";
import type { IncomingHttpHeaders, IncomingMessage, OutgoingHttpHeaders, ServerResponse } from "node:http";
import https from "node:https";
import type { RequestOptions } from "node:https";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import zlib from "node:zlib";
import type { GeminiCounts, GeminiKeyTest, ProviderQuotaStatus } from "../../protocol.js";
import { logger } from "../logger.js";
import { redact, type AuditLog, type AuditMode, type ByokUsageLog, type ByokUsageRecord } from "./audit.js";
import { GeminiByokContextCache } from "./cache.js";
import { deepProbeModel, enrichOllamaModelFromShow, type CapabilityStore, type DeepProbeTransport, type ModelCapabilities } from "./capabilities.js";
import type { CertificateMaterial } from "./certificate.js";
import {
  OpenAiStreamToCloudCode,
  defaultInputTokenBudget,
  estimateRequestTokens,
  geminiInnerToOpenAiRequestWithMeta,
  openAiErrorToGoogleError,
  openAiJsonToCloudCode,
  parseTokenLimitFromError
} from "./openai-translate.js";
import {
  ResponsesStreamToCloudCode,
  geminiInnerToResponsesRequest,
  responsesJsonToCloudCode
} from "./responses-translate.js";
import {
  filterSupportedChatModels,
  type CatalogDisplayMode,
  type ExternalModelCatalog,
  type ExternalModelEntry,
  type ExternalProviderConfig
} from "./providers.js";
import {
  buildProviderAuthHeaders,
  DEFAULT_CONTINUITY_CONFIG,
  type ContinuityConfig,
  type RateLimitStyle
} from "./registry.js";
import {
  bridgeGeminiPassthroughBody,
  type ReasoningLedger
} from "./session-continuity.js";
import {
  CATALOG_PATH_PREFIX,
  CCPA_HOST,
  CHAT_PATH_PREFIX,
  GENERATE_PATH_PREFIX,
  GOOGLE_BASE,
  applyThinkingConfig,
  consolidate,
  filterHeaders,
  neutralizeQuota,
  newTraceId,
  publicModelNames,
  readChatRequest,
  readEventData,
  splitEvents,
  wrapEvent,
  type BaseTarget,
  type ChatRequest,
  type ModelRegistry,
  type Resolution
} from "./translate.js";

const UPSTREAM_TIMEOUT_MS = 600_000;
const CATALOG_TIMEOUT_MS = 120_000;
const LIST_MODELS_TIMEOUT_MS = 20_000;
const PING_CHAT_TIMEOUT_MS = 15_000;
const MAX_REQUEST_BYTES = 64 * 1024 * 1024;
const USER_AGENT = "BetterGravity-Gemini/2";

export interface ProxySettings {
  readonly apiKey: string;
  readonly base: BaseTarget;
  readonly externalProviders: readonly ExternalProviderConfig[];
  readonly catalogMode: CatalogDisplayMode;
  readonly stream: boolean;
  readonly thoughts: boolean;
  readonly bypass: boolean;
  readonly continuity?: ContinuityConfig;
}

export interface ProxyDeps {
  readonly directory: string;
  readonly material: CertificateMaterial;
  readonly registry: ModelRegistry;
  readonly externalCatalog: ExternalModelCatalog;
  readonly capabilities: CapabilityStore;
  readonly ledger: ReasoningLedger;
  readonly audit: AuditLog;
  readonly usageLog: ByokUsageLog;
  readonly settings: () => ProxySettings;
  readonly onActivity: () => void;
  readonly onByokUsage?: (usage: ByokUsageRecord) => void;
}

function why(cause: unknown): string {
  return redact(cause instanceof Error ? cause.message : String(cause));
}

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const part = chunk as Buffer;
    size += part.byteLength;
    if (size > MAX_REQUEST_BYTES) throw new Error("the request body is too large to translate");
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}

async function collect(stream: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

function decode(body: Buffer, encoding: string | undefined): Buffer {
  try {
    switch ((encoding ?? "").toLowerCase()) {
      case "gzip":
      case "x-gzip":
        return zlib.gunzipSync(body);
      case "deflate":
        return zlib.inflateSync(body);
      case "br":
        return zlib.brotliDecompressSync(body);
      default:
        return body;
    }
  } catch {
    return body;
  }
}

function headerText(headers: IncomingHttpHeaders, name: string): string | undefined {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

async function write(response: ServerResponse, chunk: string): Promise<void> {
  if (response.writableEnded || response.destroyed) return;
  if (!response.write(chunk)) await once(response, "drain");
}

function fail(response: ServerResponse, status: number, message: string): void {
  if (response.headersSent) {
    response.end();
    return;
  }
  response.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
  response.end(message);
}

interface Upstream {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly stream: IncomingMessage;
  readonly done: () => void;
  readonly abort: () => void;
}

function send(
  options: RequestOptions,
  body: Buffer | undefined,
  timeoutMs: number,
  secure = true,
  signal?: AbortSignal
): Promise<Upstream> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("request aborted by client"));
      return;
    }
    const request = secure ? https.request(options) : insecureRequest(options);
    const cleanupAbort = () => {
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      clearTimeout(deadline);
      request.destroy(new Error("request aborted by client"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    const deadline = setTimeout(() => {
      cleanupAbort();
      request.destroy(new Error("the upstream request ran out of time"));
    }, timeoutMs);

    request.on("response", (stream) => {
      resolve({
        status: stream.statusCode ?? 0,
        headers: stream.headers,
        stream,
        done: () => {
          clearTimeout(deadline);
          cleanupAbort();
        },
        abort: () => {
          clearTimeout(deadline);
          cleanupAbort();
          request.destroy();
        }
      });
    });
    request.on("error", (cause) => {
      clearTimeout(deadline);
      cleanupAbort();
      reject(cause);
    });
    if (body && body.byteLength > 0) request.write(body);
    request.end();
  });
}

function aim(base: BaseTarget, method: string, endpointPath: string, headers: OutgoingHttpHeaders): RequestOptions {
  const normalized = endpointPath.startsWith("/") ? endpointPath : `/${endpointPath}`;
  const options: RequestOptions = { host: base.host, method, path: `${base.prefix}${normalized}`, headers };
  if (base.port !== undefined) options.port = base.port;
  return options;
}

function aimOrigin(base: BaseTarget, method: string, originPath: string, headers: OutgoingHttpHeaders): RequestOptions {
  const normalized = originPath.startsWith("/") ? originPath : `/${originPath}`;
  const options: RequestOptions = { host: base.host, method, path: normalized, headers };
  if (base.port !== undefined) options.port = base.port;
  return options;
}

async function fetchModelsForProvider(
  provider: ExternalProviderConfig,
  authHeaders: OutgoingHttpHeaders
): Promise<{ status: number; headers: IncomingHttpHeaders; raw: Buffer; usedPath: string }> {
  const originPath = provider.preset.endpoints.modelsOriginPath;
  const primaryPath = provider.preset.endpoints.models || "/models";
  const reqOpts = originPath
    ? aimOrigin(provider.base, "GET", originPath, authHeaders)
    : aim(provider.base, "GET", primaryPath, authHeaders);
  const usedPath = originPath || primaryPath;
  const upstream = await send(reqOpts, undefined, LIST_MODELS_TIMEOUT_MS, provider.base.secure);
  const raw = decode(await collect(upstream.stream), headerText(upstream.headers, "content-encoding"));
  upstream.done();

  if (upstream.status !== 200 && provider.preset.endpoints.modelsFallback) {
    const fb = await send(
      aim(provider.base, "GET", provider.preset.endpoints.modelsFallback, authHeaders),
      undefined,
      LIST_MODELS_TIMEOUT_MS,
      provider.base.secure
    );
    const fbRaw = decode(await collect(fb.stream), headerText(fb.headers, "content-encoding"));
    fb.done();
    if (fb.status === 200) {
      return { status: fb.status, headers: fb.headers, raw: fbRaw, usedPath: provider.preset.endpoints.modelsFallback };
    }
  }
  return { status: upstream.status, headers: upstream.headers, raw, usedPath };
}

async function enrichOllamaCapabilities(
  provider: ExternalProviderConfig,
  discovered: readonly import("./providers.js").DiscoveredExternalModel[],
  capabilitiesStore: CapabilityStore | undefined
): Promise<void> {
  if (provider.preset.endpoints.modelDetailOriginPath !== "/api/show" || !capabilitiesStore) return;
  const targets = discovered.slice(0, 12);
  let cursor = 0;
  const worker = async () => {
    while (cursor < targets.length) {
      const item = targets[cursor++];
      if (!item) break;
      const existing = capabilitiesStore.get(provider.id, item.remoteModelId);
      if (existing && existing.source["tools"] === "metadata") continue;
      try {
        const body = Buffer.from(JSON.stringify({ name: item.remoteModelId }), "utf8");
        const up = await send(
          aimOrigin(provider.base, "POST", "/api/show", {
            "content-type": "application/json",
            "content-length": String(body.byteLength),
            "user-agent": USER_AGENT,
            "accept-encoding": "identity"
          }),
          body,
          2500,
          provider.base.secure
        );
        const raw = decode(await collect(up.stream), headerText(up.headers, "content-encoding"));
        up.done();
        if (up.status === 200) {
          const enriched = enrichOllamaModelFromShow(item.capabilities, raw);
          capabilitiesStore.set(provider.id, item.remoteModelId, enriched);
        }
      } catch {
        // Non-fatal per-model Ollama show check
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, targets.length) }, () => worker()));
}

function parseRateLimitInt(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const n = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function parseRetryAfterMs(headers: IncomingHttpHeaders, attempt: number): number {
  const raw = headerText(headers, "retry-after")?.trim();
  if (raw) {
    const secs = Number.parseFloat(raw);
    if (Number.isFinite(secs) && secs >= 0) {
      return Math.min(12_000, Math.max(300, Math.ceil(secs * 1000)));
    }
    const dt = Date.parse(raw);
    if (Number.isFinite(dt)) {
      return Math.min(12_000, Math.max(300, dt - Date.now()));
    }
  }
  return Math.min(8_000, 1000 * (attempt + 1));
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function formatResetDurationVi(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const text = raw.trim();
  if (!text) return undefined;
  let totalSec = 0;
  let matched = false;
  const re = /(\d+(?:\.\d+)?)(d|h|m|ms|s)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    matched = true;
    const val = Number.parseFloat(m[1] ?? "0");
    const unit = (m[2] ?? "").toLowerCase();
    if (unit === "d") totalSec += val * 86400;
    else if (unit === "h") totalSec += val * 3600;
    else if (unit === "m") totalSec += val * 60;
    else if (unit === "s") totalSec += val;
    else if (unit === "ms") totalSec += val / 1000;
  }
  if (!matched) {
    const plain = Number.parseFloat(text);
    if (Number.isFinite(plain) && plain > 0) totalSec = plain;
    else return text;
  }
  const sec = Math.max(1, Math.ceil(totalSec));
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;
  if (days > 0) return hours > 0 ? `${days} ngày ${hours} giờ` : `${days} ngày`;
  if (hours > 0) return mins > 0 ? `${hours} giờ ${mins} phút` : `${hours} giờ`;
  if (mins > 0) return remSec > 0 ? `${mins} phút ${remSec} giây` : `${mins} phút`;
  return `${remSec} giây`;
}

function localDayKey(ts = Date.now()): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

interface MutableQuotaBucket {
  providerId: string;
  providerLabel: string;
  rateLimitStyle?: RateLimitStyle;
  requestsLimit?: number;
  requestsRemaining?: number;
  requestsResetText?: string;
  tokensLimit?: number;
  tokensRemaining?: number;
  tokensResetText?: string;
  creditLimit?: number;
  creditRemaining?: number;
  creditResetText?: string;
  todayDay: string;
  todayRequests: number;
  todayTokens: number;
  updatedAtMs: number;
}

export class GeminiProxy {
  private server: https.Server | undefined;
  private bound = 0;
  private translated = 0;
  private passedThrough = 0;
  private failed = 0;
  private lastSummary = "";
  private readonly byokCache = new GeminiByokContextCache();
  private readonly learnedInputLimits = new Map<string, number>();
  private readonly quotas = new Map<string, MutableQuotaBucket>();
  private lastContinuityNotice: { readonly text: string; readonly at: number } | undefined;

  constructor(private readonly deps: ProxyDeps) {
    this.hydratePersistedQuotas();
  }

  get port(): number | undefined {
    return this.bound > 0 ? this.bound : undefined;
  }

  get counts(): GeminiCounts {
    return { translated: this.translated, passedThrough: this.passedThrough, failed: this.failed };
  }

  getContinuityNotice(): { readonly text: string; readonly at: number } | undefined {
    if (!this.lastContinuityNotice) return undefined;
    if (Date.now() - this.lastContinuityNotice.at > 60_000) return undefined;
    return this.lastContinuityNotice;
  }

  listen(): Promise<number> {
    if (this.bound > 0) return Promise.resolve(this.bound);
    return new Promise((resolve, reject) => {
      const server = https.createServer(
        {
          cert: this.deps.material.chainPem,
          key: this.deps.material.keyPem,
          minVersion: "TLSv1.2",
          ALPNProtocols: ["http/1.1"]
        },
        (request, response) => void this.handle(request, response)
      );
      server.requestTimeout = UPSTREAM_TIMEOUT_MS;
      server.headersTimeout = 66_000;
      server.keepAliveTimeout = 65_000;
      server.on("error", (cause) => {
        logger.error(`gemini: the listener failed: ${why(cause)}`);
        reject(cause);
      });
      server.on("clientError", (_cause, socket) => socket.destroy());
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        this.bound = address !== null && typeof address === "object" ? (address as AddressInfo).port : 0;
        this.server = server;
        logger.info(`gemini: listening on https://127.0.0.1:${this.bound}`);
        resolve(this.bound);
      });
    });
  }

  warmup(settings: ProxySettings, force = false): Promise<void> {
    const tasks: Promise<void>[] = [];
    if (settings.apiKey !== "") {
      tasks.push(this.refreshPublicModels(settings.apiKey, settings.base));
    }
    tasks.push(this.refreshExternalModels(settings.externalProviders, force));
    return Promise.all(tasks).then(() => undefined);
  }

  getProviderQuotas(providers: readonly ExternalProviderConfig[]): readonly ProviderQuotaStatus[] {
    const today = localDayKey();
    const out: ProviderQuotaStatus[] = [];
    for (const p of providers) {
      if (!p.enabled) continue;
      if (this.deps.externalCatalog.entriesForProvider(p.id).length === 0) continue;
      const bucket = this.quotas.get(p.id);
      const isSameDay = bucket?.todayDay === today;
      const style: RateLimitStyle = bucket?.rateLimitStyle ?? p.preset.rateLimit.style;
      const reqLim = bucket?.requestsLimit;
      const reqRem = bucket?.requestsRemaining;
      const tokLim = bucket?.tokensLimit;
      const tokRem = bucket?.tokensRemaining;
      const reqPct =
        reqLim && reqLim > 0 && reqRem !== undefined
          ? reqRem >= reqLim
            ? 100
            : Math.max(0, Math.min(99, Math.floor((reqRem / reqLim) * 100)))
          : bucket?.creditLimit && bucket.creditLimit > 0 && bucket.creditRemaining !== undefined
            ? Math.max(0, Math.min(100, Math.floor((bucket.creditRemaining / bucket.creditLimit) * 100)))
            : 100;
      const tokPct =
        tokLim && tokLim > 0 && tokRem !== undefined
          ? tokRem >= tokLim
            ? 100
            : Math.max(0, Math.min(99, Math.floor((tokRem / tokLim) * 100)))
          : 100;
      out.push({
        providerId: p.id,
        providerLabel: p.label,
        rateLimitStyle: style,
        ...(reqLim !== undefined ? { requestsLimit: reqLim } : {}),
        ...(reqRem !== undefined ? { requestsRemaining: reqRem } : {}),
        requestsRemainingPct: reqPct,
        ...(bucket?.requestsResetText ? { requestsResetText: bucket.requestsResetText } : {}),
        ...(tokLim !== undefined ? { tokensLimit: tokLim } : {}),
        ...(tokRem !== undefined ? { tokensRemaining: tokRem } : {}),
        tokensRemainingPct: tokPct,
        ...(bucket?.tokensResetText ? { tokensResetText: bucket.tokensResetText } : {}),
        ...(bucket?.creditLimit !== undefined ? { creditLimit: bucket.creditLimit } : {}),
        ...(bucket?.creditRemaining !== undefined ? { creditRemaining: bucket.creditRemaining } : {}),
        ...(bucket?.creditResetText ? { creditResetText: bucket.creditResetText } : {}),
        todayRequests: isSameDay ? bucket?.todayRequests ?? 0 : 0,
        todayTokens: isSameDay ? bucket?.todayTokens ?? 0 : 0,
        updatedAtMs: bucket?.updatedAtMs ?? Date.now()
      });
    }
    return out;
  }

  private hydratePersistedQuotas(): void {
    const today = localDayKey();
    const quotaFile = path.join(this.deps.directory, "provider-quotas.json");
    try {
      if (fs.existsSync(quotaFile)) {
        const parsed = JSON.parse(fs.readFileSync(quotaFile, "utf8")) as {
          providers?: Record<string, Partial<MutableQuotaBucket>>;
        };
        if (parsed?.providers && typeof parsed.providers === "object") {
          for (const [id, rec] of Object.entries(parsed.providers)) {
            if (!rec || typeof rec !== "object") continue;
            const sameDay = rec.todayDay === today;
            this.quotas.set(id, {
              providerId: id,
              providerLabel: typeof rec.providerLabel === "string" ? rec.providerLabel : id,
              ...(typeof rec.rateLimitStyle === "string" ? { rateLimitStyle: rec.rateLimitStyle } : {}),
              ...(typeof rec.requestsLimit === "number" ? { requestsLimit: rec.requestsLimit } : {}),
              ...(typeof rec.requestsRemaining === "number" ? { requestsRemaining: rec.requestsRemaining } : {}),
              ...(typeof rec.requestsResetText === "string" ? { requestsResetText: rec.requestsResetText } : {}),
              ...(typeof rec.tokensLimit === "number" ? { tokensLimit: rec.tokensLimit } : {}),
              ...(typeof rec.tokensRemaining === "number" ? { tokensRemaining: rec.tokensRemaining } : {}),
              ...(typeof rec.tokensResetText === "string" ? { tokensResetText: rec.tokensResetText } : {}),
              ...(typeof rec.creditLimit === "number" ? { creditLimit: rec.creditLimit } : {}),
              ...(typeof rec.creditRemaining === "number" ? { creditRemaining: rec.creditRemaining } : {}),
              ...(typeof rec.creditResetText === "string" ? { creditResetText: rec.creditResetText } : {}),
              todayDay: today,
              todayRequests: sameDay && typeof rec.todayRequests === "number" ? rec.todayRequests : 0,
              todayTokens: sameDay && typeof rec.todayTokens === "number" ? rec.todayTokens : 0,
              updatedAtMs: typeof rec.updatedAtMs === "number" ? rec.updatedAtMs : Date.now()
            });
          }
        }
      }
    } catch {
      // Non-fatal
    }

    try {
      const usageFile = path.join(this.deps.directory, "byok-usage.jsonl");
      if (fs.existsSync(usageFile)) {
        const lines = fs.readFileSync(usageFile, "utf8").split(/\r?\n/);
        const perProv = new Map<string, { label: string; reqs: number; tokens: number; lastTs: number }>();
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("{")) continue;
          try {
            const rec = JSON.parse(trimmed) as {
              tsMs?: number;
              providerId?: string;
              providerLabel?: string;
              totalTokens?: number;
            };
            const tsMs = typeof rec.tsMs === "number" ? rec.tsMs : 0;
            if (!tsMs || localDayKey(tsMs) !== today) continue;
            const pid = typeof rec.providerId === "string" && rec.providerId.trim() ? rec.providerId.trim() : "byok";
            const label = typeof rec.providerLabel === "string" && rec.providerLabel ? rec.providerLabel : pid;
            const tokens = typeof rec.totalTokens === "number" && rec.totalTokens > 0 ? rec.totalTokens : 0;
            const acc = perProv.get(pid) ?? { label, reqs: 0, tokens: 0, lastTs: 0 };
            acc.reqs += 1;
            acc.tokens += tokens;
            acc.lastTs = Math.max(acc.lastTs, tsMs);
            perProv.set(pid, acc);
          } catch {
            // Skip malformed JSONL line
          }
        }
        for (const [pid, acc] of perProv.entries()) {
          const prev = this.quotas.get(pid);
          this.quotas.set(pid, {
            ...(prev ?? { providerId: pid, providerLabel: acc.label }),
            providerId: pid,
            providerLabel: prev?.providerLabel || acc.label,
            todayDay: today,
            todayRequests: Math.max(prev?.todayRequests ?? 0, acc.reqs),
            todayTokens: Math.max(prev?.todayTokens ?? 0, acc.tokens),
            updatedAtMs: Math.max(prev?.updatedAtMs ?? 0, acc.lastTs || Date.now())
          });
        }
        if (perProv.size > 0) this.persistQuotas();
      }
    } catch {
      // Non-fatal
    }
  }

  clearProviderQuota(providerId: string): void {
    if (this.quotas.delete(providerId)) {
      this.persistQuotas();
    }
  }

  private persistQuotas(): void {
    const quotaFile = path.join(this.deps.directory, "provider-quotas.json");
    try {
      fs.mkdirSync(this.deps.directory, { recursive: true });
      const providersObj: Record<string, MutableQuotaBucket> = {};
      for (const [id, b] of this.quotas.entries()) {
        providersObj[id] = b;
      }
      const payload = JSON.stringify({ updatedAtMs: Date.now(), providers: providersObj }, null, 2);
      const tmp = `${quotaFile}.tmp`;
      fs.writeFileSync(tmp, payload, "utf8");
      try {
        fs.renameSync(tmp, quotaFile);
      } catch {
        fs.writeFileSync(quotaFile, payload, "utf8");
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

  public captureRateLimitHeaders(
    provider: ExternalProviderConfig,
    headers: IncomingHttpHeaders
  ): void {
    const reqLim = parseRateLimitInt(headerText(headers, "x-ratelimit-limit-requests"));
    const reqRem = parseRateLimitInt(headerText(headers, "x-ratelimit-remaining-requests"));
    const rawReqReset = headerText(headers, "x-ratelimit-reset-requests");
    const tokLim = parseRateLimitInt(headerText(headers, "x-ratelimit-limit-tokens"));
    const tokRem = parseRateLimitInt(headerText(headers, "x-ratelimit-remaining-tokens"));
    const rawTokReset = headerText(headers, "x-ratelimit-reset-tokens");
    if (reqLim === undefined && reqRem === undefined && tokLim === undefined && tokRem === undefined) {
      return;
    }

    const baseStyle = provider.preset.rateLimit.style;
    const effectiveStyle: RateLimitStyle = baseStyle === "none" ? "openai_headers" : baseStyle;
    // Per section 4.4: groq_day formats nicely in Vietnamese; openai_headers keeps exact reset text when non-duration
    const reqReset = effectiveStyle === "groq_day" ? formatResetDurationVi(rawReqReset) : rawReqReset?.trim() || undefined;
    const tokReset = effectiveStyle === "groq_day" ? formatResetDurationVi(rawTokReset) : rawTokReset?.trim() || undefined;

    const today = localDayKey();
    const prev = this.quotas.get(provider.id);
    const sameDay = prev?.todayDay === today;
    this.quotas.set(provider.id, {
      providerId: provider.id,
      providerLabel: provider.label,
      rateLimitStyle: effectiveStyle,
      ...(reqLim !== undefined ? { requestsLimit: reqLim } : prev?.requestsLimit !== undefined ? { requestsLimit: prev.requestsLimit } : {}),
      ...(reqRem !== undefined ? { requestsRemaining: reqRem } : prev?.requestsRemaining !== undefined ? { requestsRemaining: prev.requestsRemaining } : {}),
      ...(reqReset !== undefined ? { requestsResetText: reqReset } : prev?.requestsResetText !== undefined ? { requestsResetText: prev.requestsResetText } : {}),
      ...(tokLim !== undefined ? { tokensLimit: tokLim } : prev?.tokensLimit !== undefined ? { tokensLimit: prev.tokensLimit } : {}),
      ...(tokRem !== undefined ? { tokensRemaining: tokRem } : prev?.tokensRemaining !== undefined ? { tokensRemaining: prev.tokensRemaining } : {}),
      ...(tokReset !== undefined ? { tokensResetText: tokReset } : prev?.tokensResetText !== undefined ? { tokensResetText: prev.tokensResetText } : {}),
      todayDay: today,
      todayRequests: sameDay ? prev?.todayRequests ?? 0 : 0,
      todayTokens: sameDay ? prev?.todayTokens ?? 0 : 0,
      updatedAtMs: Date.now()
    });
    this.persistQuotas();
  }

  private async fetchOpenRouterKeyInfo(provider: ExternalProviderConfig): Promise<void> {
    const keyInfoPath = provider.preset.endpoints.keyInfo;
    if (!keyInfoPath || !provider.apiKey) return;
    try {
      const upstream = await send(
        aim(provider.base, "GET", keyInfoPath, {
          ...buildProviderAuthHeaders(provider.preset, provider.apiKey, provider.extraHeaders),
          "user-agent": USER_AGENT,
          "accept-encoding": "identity"
        }),
        undefined,
        LIST_MODELS_TIMEOUT_MS,
        provider.base.secure
      );
      const raw = decode(await collect(upstream.stream), headerText(upstream.headers, "content-encoding"));
      upstream.done();
      if (upstream.status !== 200) return;
      const parsed = JSON.parse(raw.toString("utf8")) as {
        data?: {
          limit?: number | null;
          limit_remaining?: number | null;
          limit_reset?: string | null;
          usage?: number | null;
        };
      };
      const data = parsed?.data;
      if (!data) return;
      const today = localDayKey();
      const prev = this.quotas.get(provider.id);
      const sameDay = prev?.todayDay === today;
      this.quotas.set(provider.id, {
        ...(prev ?? { providerId: provider.id, providerLabel: provider.label }),
        providerId: provider.id,
        providerLabel: provider.label,
        rateLimitStyle: "openrouter_key",
        ...(typeof data.limit === "number" ? { creditLimit: data.limit } : {}),
        ...(typeof data.limit_remaining === "number" ? { creditRemaining: data.limit_remaining } : {}),
        ...(typeof data.limit_reset === "string" && data.limit_reset ? { creditResetText: data.limit_reset } : {}),
        todayDay: today,
        todayRequests: sameDay ? prev?.todayRequests ?? 0 : 0,
        todayTokens: sameDay ? prev?.todayTokens ?? 0 : 0,
        updatedAtMs: Date.now()
      });
      this.persistQuotas();
    } catch {
      // Non-fatal
    }
  }

  async close(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    this.bound = 0;
    if (!server) return;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const settings = this.deps.settings();
    const target = request.url ?? "/";
    const hasAnyKey =
      settings.apiKey !== "" ||
      settings.externalProviders.some((p) => p.enabled);
    const isStreamChat = target.startsWith(CHAT_PATH_PREFIX);
    const isSingleGenerate = target.startsWith(GENERATE_PATH_PREFIX);
    try {
      const body = await readBody(request);
      if (target.startsWith(CATALOG_PATH_PREFIX)) {
        await this.catalog(request, response, body, settings);
      } else if (settings.bypass || !hasAnyKey || (!isStreamChat && !isSingleGenerate)) {
        await this.passthrough(request, response, body, settings, isStreamChat || isSingleGenerate);
      } else {
        await this.chat(request, response, body, settings, isStreamChat);
      }
    } catch (cause) {
      this.failed += 1;
      logger.error(`gemini: ${request.method ?? "?"} ${target} failed: ${why(cause)}`);
      fail(response, 502, "The BetterGravity translator could not complete this request.");
    }
    this.deps.onActivity();
  }

  /**
   * Forwards to Cloud Code. Byte-for-byte untouched unless `isChatPath` is true AND
   * the body contains `call_amd_` tool calls from an external model turn (section 7.3 & 7.8).
   */
  private async passthrough(
    request: IncomingMessage,
    response: ServerResponse,
    body: Buffer,
    settings?: ProxySettings,
    isChatPath = false
  ): Promise<void> {
    const continuity = settings?.continuity ?? DEFAULT_CONTINUITY_CONFIG;
    let outboundBody = body;
    let bridgedMode: "untouched" | "signature_bridge" | "textify_fallback" = "untouched";
    let patchedParts = 0;

    if (isChatPath && !settings?.bypass) {
      const bridge = bridgeGeminiPassthroughBody(body, headerText(request.headers, "content-encoding"), {
        enableSignatureBridge: continuity.geminiSignatureBridge,
        enableFallbackTextify: continuity.geminiFallbackTextify
      });
      if (bridge.modified) {
        outboundBody = bridge.body;
        bridgedMode = bridge.mode;
        patchedParts = bridge.patchedParts;
        logger.info(`gemini: continuity ${bridge.mode} patched ${bridge.patchedParts} external tool part(s) for native Gemini`);
        this.deps.audit.record({
          mode: "passthrough",
          srcEnum: "",
          model: "native-gemini-bridged",
          thinkingLevel: null,
          thinkingBudget: null,
          includeThoughts: true,
          status: 0,
          latencyMs: 0,
          error: undefined,
          continuity: `${bridge.mode}:${bridge.patchedParts}`
        });
      }
    }

    const abortController = new AbortController();
    response.once("close", () => {
      if (!response.writableEnded) abortController.abort();
    });

    let upstream = await this.forward(request, outboundBody, UPSTREAM_TIMEOUT_MS, abortController.signal);

    // Plan B automatic recovery (section 7.8): if Cloud Code rejects skip_thought_signature_validator with 400,
    // convert only the `call_amd_*` turns to plain text summaries and retry once transparently.
    if (
      isChatPath &&
      bridgedMode === "signature_bridge" &&
      upstream.status === 400 &&
      !abortController.signal.aborted
    ) {
      const errRaw = decode(await collect(upstream.stream), headerText(upstream.headers, "content-encoding"));
      upstream.done();
      const errLower = errRaw.toString("utf8").toLowerCase();
      if (errLower.includes("thought_signature") || errLower.includes("thoughtsignature")) {
        const textify = bridgeGeminiPassthroughBody(body, headerText(request.headers, "content-encoding"), {
          enableSignatureBridge: false,
          enableFallbackTextify: true
        });
        if (textify.modified) {
          logger.info(
            `gemini: Cloud Code rejected skip_thought_signature_validator (400); retrying with Plan B textify fallback (${textify.patchedParts} parts)`
          );
          this.deps.audit.record({
            mode: "passthrough",
            srcEnum: "",
            model: "native-gemini-textify-fallback",
            thinkingLevel: null,
            thinkingBudget: null,
            includeThoughts: true,
            status: 400,
            latencyMs: 0,
            error: undefined,
            continuity: `textify_fallback:${textify.patchedParts}`
          });
          upstream = await this.forward(request, textify.body, UPSTREAM_TIMEOUT_MS, abortController.signal);
        } else {
          response.writeHead(400, { "content-type": headerText(upstream.headers, "content-type") ?? "application/json" });
          response.end(errRaw);
          return;
        }
      } else {
        response.writeHead(400, { "content-type": headerText(upstream.headers, "content-type") ?? "application/json" });
        response.end(errRaw);
        return;
      }
    }

    const headers = filterHeaders(upstream.headers);
    const encoding = headerText(upstream.headers, "content-encoding");
    if (encoding !== undefined) headers["content-encoding"] = encoding;
    response.writeHead(upstream.status, headers);
    this.passedThrough += 1;
    try {
      await pipeline(upstream.stream, response);
    } catch (cause) {
      logger.info(`gemini: a forwarded response ended early: ${why(cause)}`);
    } finally {
      upstream.done();
    }
    void patchedParts;
  }

  private forward(
    request: IncomingMessage,
    body: Buffer,
    timeoutMs: number,
    signal?: AbortSignal
  ): Promise<Upstream> {
    const headers = filterHeaders(request.headers);
    headers["host"] = CCPA_HOST;
    headers["accept-encoding"] ??= "identity";
    if (body.byteLength > 0) headers["content-length"] = String(body.byteLength);
    const options: RequestOptions = {
      host: CCPA_HOST,
      servername: CCPA_HOST,
      method: request.method ?? "GET",
      path: request.url ?? "/",
      headers
    };
    return send(options, body, timeoutMs, true, signal);
  }

  private async catalog(
    request: IncomingMessage,
    response: ServerResponse,
    body: Buffer,
    settings: ProxySettings
  ): Promise<void> {
    const started = Date.now();
    let upstream: Upstream;
    try {
      upstream = await this.forward(request, body, CATALOG_TIMEOUT_MS);
    } catch (cause) {
      this.failed += 1;
      this.deps.audit.record({
        mode: "catalog",
        srcEnum: "",
        model: "",
        thinkingLevel: null,
        thinkingBudget: null,
        includeThoughts: false,
        status: 0,
        latencyMs: Date.now() - started,
        error: why(cause)
      });
      logger.error(`gemini: the model catalog could not be fetched: ${why(cause)}`);
      fail(response, 502, "The model catalogue could not be fetched.");
      return;
    }

    const raw = decode(await collect(upstream.stream), headerText(upstream.headers, "content-encoding"));
    upstream.done();
    this.passedThrough += 1;

    if (upstream.status === 200) {
      await Promise.all([
        this.refreshPublicModels(settings.apiKey, settings.base),
        settings.bypass ? Promise.resolve() : this.refreshExternalModels(settings.externalProviders)
      ]);
      if (this.deps.registry.updateFromCatalog(raw) > 0) this.logMapping();
    }

    let currentText: string | Buffer = raw;
    if (upstream.status === 200 && !settings.bypass) {
      if (settings.apiKey !== "") {
        const neutralized = neutralizeQuota(currentText);
        if (neutralized !== undefined) currentText = neutralized;
      }
      const injected = this.deps.externalCatalog.injectIntoCatalog(currentText, settings.catalogMode);
      if (injected !== undefined) {
        currentText = injected;
        logger.info(
          `gemini: injected ${this.deps.externalCatalog.slottedEntries().length} external model(s) into catalog (mode=${settings.catalogMode})`
        );
      }
    }

    const out = typeof currentText === "string" ? Buffer.from(currentText, "utf8") : currentText;
    const headers = filterHeaders(upstream.headers);
    headers["content-length"] = String(out.byteLength);
    response.writeHead(upstream.status, headers);
    response.end(out);
  }

  private async fetchModelsRaw(provider: ExternalProviderConfig): Promise<{ status: number; headers: IncomingHttpHeaders; raw: Buffer }> {
    const authHeaders = {
      ...buildProviderAuthHeaders(provider.preset, provider.apiKey, provider.extraHeaders),
      "user-agent": USER_AGENT,
      "accept-encoding": "identity"
    };
    return fetchModelsForProvider(provider, authHeaders);
  }

  private async refreshExternalModels(
    providers: readonly ExternalProviderConfig[],
    force = false
  ): Promise<void> {
    let changed = false;
    for (const provider of providers) {
      if (!provider.enabled) {
        if (this.deps.externalCatalog.entriesForProvider(provider.id).length > 0) {
          this.deps.externalCatalog.clearProvider(provider.id);
          changed = true;
        }
        this.clearProviderQuota(provider.id);
        continue;
      }
      if (!force && !this.deps.externalCatalog.isStale(provider, 60 * 1000)) continue;
      try {
        const res = await this.fetchModelsRaw(provider);
        if (res.status !== 200) {
          logger.info(`gemini: ${provider.label} models answered ${res.status}; clearing stale models`);
          if (this.deps.externalCatalog.entriesForProvider(provider.id).length > 0) {
            this.deps.externalCatalog.clearProvider(provider.id);
            changed = true;
          }
          this.clearProviderQuota(provider.id);
          continue;
        }
        this.captureRateLimitHeaders(provider, res.headers);
        if (provider.preset.endpoints.keyInfo) {
          void this.fetchOpenRouterKeyInfo(provider);
        }
        let discovered = filterSupportedChatModels(provider, res.raw, undefined, (mid) =>
          this.deps.capabilities.get(provider.id, mid)
        );
        if (provider.preset.endpoints.modelDetailOriginPath === "/api/show" && discovered.length > 0) {
          await enrichOllamaCapabilities(provider, discovered, this.deps.capabilities);
          discovered = filterSupportedChatModels(provider, res.raw, undefined, (mid) =>
            this.deps.capabilities.get(provider.id, mid)
          );
        }
        this.deps.externalCatalog.setProviderModels(provider, discovered);
        if (discovered.length === 0) {
          this.clearProviderQuota(provider.id);
        }
        changed = true;
        logger.info(`gemini: ${provider.label} serves ${discovered.length} chat model(s)`);
      } catch (cause) {
        logger.info(`gemini: ${provider.label} model list could not be read: ${why(cause)}`);
        if (force && this.deps.externalCatalog.entriesForProvider(provider.id).length > 0) {
          this.deps.externalCatalog.clearProvider(provider.id);
          this.clearProviderQuota(provider.id);
          changed = true;
        }
      }
    }
    if (changed) {
      this.deps.externalCatalog.persistModelMap(this.deps.directory);
      this.deps.onActivity();
    }
  }

  private async refreshPublicModels(apiKey: string, base: BaseTarget): Promise<void> {
    if (apiKey === "" || !this.deps.registry.publicModelsStale()) return;
    try {
      const upstream = await send(
        aim(base, "GET", "/v1beta/models?pageSize=1000", {
          "x-goog-api-key": apiKey,
          "user-agent": USER_AGENT,
          "accept-encoding": "identity"
        }),
        undefined,
        LIST_MODELS_TIMEOUT_MS,
        base.secure
      );
      const raw = decode(await collect(upstream.stream), headerText(upstream.headers, "content-encoding"));
      upstream.done();
      if (upstream.status !== 200) return;
      const names = publicModelNames(raw);
      if (names.length === 0) return;
      const update = this.deps.registry.rememberPublicModels(names);
      const news = update.added.length > 0 ? `, new: ${update.added.join(", ")}` : "";
      logger.info(`gemini: the key serves ${update.count} model(s)${news}`);
    } catch (cause) {
      logger.info(`gemini: the key's model list could not be read: ${why(cause)}`);
    }
  }

  private logMapping(): void {
    const summary = this.deps.registry.summarize().join("\n");
    if (summary === this.lastSummary || summary === "") return;
    this.lastSummary = summary;
    logger.info(`gemini: model mapping\n${summary}`);
  }

  private async chat(
    request: IncomingMessage,
    response: ServerResponse,
    body: Buffer,
    settings: ProxySettings,
    isStreamEndpoint: boolean
  ): Promise<void> {
    const read = readChatRequest(body);
    if (!read) {
      await this.passthrough(request, response, body, settings, true);
      return;
    }

    const externalEntry = this.deps.externalCatalog.resolve(read.sourceEnum, read.outerModel, read.sessionId);
    if (externalEntry) {
      const provider = settings.externalProviders.find((p) => p.id === externalEntry.providerId && p.enabled);
      if (provider) {
        this.deps.externalCatalog.markUsed(externalEntry.providerId, externalEntry.remoteModelId);
        await this.chatExternal(response, read, externalEntry, provider, settings, isStreamEndpoint);
        return;
      }
      await this.passthrough(request, response, body, settings, true);
      return;
    }

    if (!isStreamEndpoint || settings.apiKey === "") {
      await this.passthrough(request, response, body, settings, true);
      return;
    }

    const resolution = this.deps.registry.resolve(read.sourceEnum);
    if (!resolution) {
      await this.passthrough(request, response, body, settings, true);
      return;
    }

    applyThinkingConfig(read.inner, resolution, settings.thoughts);
    await this.byokCache.tryAttach(settings.base, settings.apiKey, resolution.model, read.inner);
    const payload = Buffer.from(JSON.stringify(read.inner), "utf8");
    const mode: AuditMode = settings.stream ? "stream" : "buffered";
    const started = Date.now();

    let upstream: Upstream;
    try {
      upstream = await send(
        aim(
          settings.base,
          "POST",
          `/v1beta/models/${encodeURIComponent(resolution.model)}:streamGenerateContent?alt=sse`,
          {
            "content-type": "application/json",
            "content-length": String(payload.byteLength),
            "x-goog-api-key": settings.apiKey,
            "user-agent": USER_AGENT,
            "accept-encoding": "identity"
          }
        ),
        payload,
        UPSTREAM_TIMEOUT_MS,
        settings.base.secure
      );
    } catch (cause) {
      this.failed += 1;
      this.note(mode, read.sourceEnum, resolution, settings, 0, started, cause);
      logger.error(`gemini: ${resolution.model} could not be reached: ${why(cause)}`);
      fail(response, 502, "The Gemini API could not be reached.");
      return;
    }
    this.note(mode, read.sourceEnum, resolution, settings, upstream.status, started, undefined);

    if (upstream.status !== 200) {
      const message = decode(await collect(upstream.stream), headerText(upstream.headers, "content-encoding"));
      upstream.done();
      this.failed += 1;
      response.writeHead(upstream.status, {
        "content-type": headerText(upstream.headers, "content-type") ?? "application/json"
      });
      response.end(message);
      return;
    }

    this.translated += 1;
    const traceId = newTraceId();
    const usage = settings.stream
      ? await this.streamOut(upstream, response, traceId, settings.thoughts)
      : await this.bufferOut(upstream, response, traceId, settings.thoughts);
    if (usage && usage.totalTokens > 0) {
      this.recordUsage({
        providerId: "gemini-byok",
        providerLabel: "Gemini BYOK",
        modelId: resolution.model,
        displayName: `Gemini BYOK · ${resolution.model}`,
        srcEnum: read.sourceEnum,
        promptTokens: usage.promptTokens,
        outputTokens: usage.outputTokens,
        thinkingTokens: usage.thinkingTokens,
        cachedTokens: usage.cachedTokens,
        totalTokens: usage.totalTokens,
        latencyMs: Date.now() - started,
        status: 200
      });
    }
  }

  private async chatExternal(
    response: ServerResponse,
    read: ChatRequest,
    entry: ExternalModelEntry,
    provider: ExternalProviderConfig,
    settings: ProxySettings,
    isStreamEndpoint: boolean
  ): Promise<void> {
    const wantStream = isStreamEndpoint && settings.stream;
    const started = Date.now();
    const mode: AuditMode = wantStream ? "stream" : "buffered";
    const resolution: Resolution = {
      model: `${entry.providerId}/${entry.remoteModelId}`,
      thinkingLevel: entry.supportsThinking ? "medium" : null,
      thinkingBudget: null
    };
    const limitKey = `${entry.providerId}:${entry.remoteModelId}`;
    const chatPath = provider.preset.endpoints.chat || "/chat/completions";
    const responsesPath = provider.preset.endpoints.responses || "/responses";
    let useResponsesApi =
      provider.apiMode === "responses" && provider.preset.quirks.supportsResponsesApi === true;
    const baseAuthHeaders = buildProviderAuthHeaders(provider.preset, provider.apiKey, provider.extraHeaders);

    const abortController = new AbortController();
    response.once("close", () => {
      if (!response.writableEnded) abortController.abort();
    });

    const sendChat = (bodyObj: Record<string, unknown>, targetPath: string): Promise<Upstream> => {
      const payload = Buffer.from(JSON.stringify(bodyObj), "utf8");
      return send(
        aim(provider.base, "POST", targetPath, {
          ...baseAuthHeaders,
          "content-type": "application/json",
          "content-length": String(payload.byteLength),
          "user-agent": USER_AGENT,
          "accept-encoding": "identity"
        }),
        payload,
        UPSTREAM_TIMEOUT_MS,
        provider.base.secure,
        abortController.signal
      );
    };

    const cachedCaps = this.deps.capabilities.get(entry.providerId, entry.remoteModelId);
    let currentBudget: number | undefined =
      this.learnedInputLimits.get(limitKey) ??
      cachedCaps?.learnedInputBudget ??
      defaultInputTokenBudget(entry, provider.preset);
    let dropTools = cachedCaps?.tools === false;
    let omitStreamOptions = cachedCaps?.streamUsage === false;
    let omitReasoningFormat = cachedCaps?.omitReasoningFormat === true;
    let omitReasoningEffort = cachedCaps?.omitReasoningEffort === true;
    let disableDeepSeekThinking =
      provider.preset.id === "deepseek" && this.deps.ledger.isDeepSeekThinkingDisabled(read.sessionId);
    let estimatedPromptChars = 0;
    let historyCompacted = false;

    const reasoningEffort = this.deps.externalCatalog.getReasoningEffort(
      entry.providerId,
      entry.remoteModelId,
      read.sessionId
    );
    const continuity = settings.continuity ?? DEFAULT_CONTINUITY_CONFIG;

    let upstream: Upstream | undefined;
    let lastErrorStatus = 0;
    let lastErrorRaw: Buffer | undefined;
    let transientRetries = 0;

    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (abortController.signal.aborted) return;

      const translateOpts = {
        stream: wantStream,
        thoughts: settings.thoughts,
        preset: provider.preset,
        reasoningEffort,
        ledger: this.deps.ledger,
        maxRecentTurns: continuity.maxRecentTurns,
        ...(currentBudget !== undefined ? { maxInputTokens: currentBudget } : {}),
        ...(dropTools ? { dropTools: true } : {}),
        ...(omitStreamOptions ? { omitStreamOptions: true } : {}),
        ...(omitReasoningFormat ? { omitReasoningFormat: true } : {}),
        ...(omitReasoningEffort ? { omitReasoningEffort: true } : {}),
        ...(disableDeepSeekThinking ? { disableDeepSeekThinking: true } : {})
      };
      let reqBody: Record<string, unknown>;
      if (useResponsesApi) {
        const respTranslated = geminiInnerToResponsesRequest(read.inner, entry, translateOpts);
        reqBody = respTranslated.body;
        historyCompacted = respTranslated.historyCompacted;
        estimatedPromptChars = JSON.stringify(reqBody["input"] ?? "").length;
      } else {
        const translated = geminiInnerToOpenAiRequestWithMeta(read.inner, entry, translateOpts);
        reqBody = translated.body;
        historyCompacted = translated.historyCompacted;
        estimatedPromptChars = JSON.stringify(reqBody["messages"] ?? "").length;
      }
      const openAiReq = reqBody;

      let candidate: Upstream;
      try {
        candidate = await sendChat(openAiReq, useResponsesApi ? responsesPath : chatPath);
      } catch (cause) {
        if (abortController.signal.aborted) return;
        this.failed += 1;
        this.note(mode, read.sourceEnum, resolution, settings, 0, started, cause);
        logger.error(`gemini: ${entry.providerLabel} ${entry.remoteModelId} could not be reached: ${why(cause)}`);
        fail(response, 502, `Không thể kết nối tới ${entry.providerLabel} API.`);
        return;
      }

      this.captureRateLimitHeaders(provider, candidate.headers);

      if (candidate.status === 200) {
        upstream = candidate;
        break;
      }

      const errRaw = decode(await collect(candidate.stream), headerText(candidate.headers, "content-encoding"));
      candidate.done();
      lastErrorStatus = candidate.status;
      lastErrorRaw = errRaw;

      const errText = errRaw.toString("utf8");
      const errLower = errText.toLowerCase();
      const canRetry = attempt < 3;

      // Auto-fallback from Responses API to Chat Completions if endpoint is unsupported (404/405)
      if (canRetry && useResponsesApi && (candidate.status === 404 || candidate.status === 405)) {
        useResponsesApi = false;
        logger.info(`gemini: ${entry.providerLabel} ${responsesPath} returned ${candidate.status}; falling back to ${chatPath}`);
        continue;
      }

      // Transient 429 / 503 retry (max 2 retries, honoring retry-after, cancellable on Stop)
      if ((candidate.status === 429 || candidate.status === 503) && transientRetries < 2 && canRetry) {
        transientRetries += 1;
        const waitMs = parseRetryAfterMs(candidate.headers, transientRetries - 1);
        logger.info(
          `gemini: ${entry.providerLabel} ${entry.remoteModelId} returned ${candidate.status}; retrying #${transientRetries} after ${waitMs}ms`
        );
        const stillAlive = await sleepAbortable(waitMs, abortController.signal);
        if (!stillAlive) return;
        continue;
      }

      if (
        canRetry &&
        (candidate.status === 413 ||
          (candidate.status === 400 &&
            (errLower.includes("too large") ||
              errLower.includes("context length") ||
              errLower.includes("reduce your message") ||
              errLower.includes("tokens per minute") ||
              errLower.includes("request_too_large"))))
      ) {
        const parsedLimit = parseTokenLimitFromError(errText);
        const sentEstimate = estimateRequestTokens(openAiReq);
        const nextBudget = parsedLimit
          ? Math.max(1400, Math.min(Math.floor(parsedLimit * 0.72), Math.floor(sentEstimate * 0.7)))
          : Math.max(1400, Math.floor((currentBudget ?? sentEstimate) * 0.6));
        this.learnedInputLimits.set(limitKey, nextBudget);
        this.deps.capabilities.recordRuntimeLearning(entry.providerId, entry.remoteModelId, {
          learnedInputBudget: nextBudget
        });
        currentBudget = nextBudget;
        if (attempt >= 1 || nextBudget <= 3600) dropTools = true;
        logger.info(
          `gemini: ${entry.providerLabel} ${entry.remoteModelId} hit HTTP ${candidate.status}; compacting to <=${nextBudget} tokens and retrying`
        );
        continue;
      }

      // DeepSeek cross-model thinking+tools 400 fallback (section 7.4)
      if (
        canRetry &&
        candidate.status === 400 &&
        provider.preset.id === "deepseek" &&
        !disableDeepSeekThinking &&
        (errLower.includes("reasoning_content") || errLower.includes("thinking"))
      ) {
        disableDeepSeekThinking = true;
        this.deps.ledger.markDeepSeekThinkingDisabled(read.sessionId);
        logger.info(
          `gemini: DeepSeek ${entry.remoteModelId} rejected cross-model reasoning_content (400); retrying turn with thinking disabled`
        );
        continue;
      }

      if (
        canRetry &&
        candidate.status === 400 &&
        (errLower.includes("stream_options") ||
          errLower.includes("include_usage") ||
          errLower.includes("reasoning_format") ||
          errLower.includes("reasoning_effort") ||
          errLower.includes("tool_use_failed") ||
          errLower.includes("tools is not supported") ||
          errLower.includes("tool choice") ||
          errLower.includes("function calling"))
      ) {
        const learning: {
          tools?: boolean;
          streamUsage?: boolean;
          omitReasoningFormat?: boolean;
          omitReasoningEffort?: boolean;
        } = {};
        if (errLower.includes("stream_options") || errLower.includes("include_usage")) {
          omitStreamOptions = true;
          learning.streamUsage = false;
        }
        if (errLower.includes("reasoning_format")) {
          omitReasoningFormat = true;
          learning.omitReasoningFormat = true;
        }
        if (errLower.includes("reasoning_effort")) {
          omitReasoningEffort = true;
          learning.omitReasoningEffort = true;
        }
        if (
          errLower.includes("tool_use_failed") ||
          errLower.includes("tools is not supported") ||
          errLower.includes("tool choice") ||
          errLower.includes("function calling")
        ) {
          dropTools = true;
          learning.tools = false;
        }
        this.deps.capabilities.recordRuntimeLearning(entry.providerId, entry.remoteModelId, learning);
        logger.info(
          `gemini: ${entry.providerLabel} ${entry.remoteModelId} answered 400; learned fallback & retrying`
        );
        continue;
      }

      break;
    }

    if (abortController.signal.aborted) return;

    if (!upstream) {
      const status = lastErrorStatus || 502;
      this.note(mode, read.sourceEnum, resolution, settings, status, started, undefined);
      this.failed += 1;
      logger.info(`gemini: ${entry.providerLabel} ${entry.remoteModelId} answered ${status}`);
      response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
      response.end(openAiErrorToGoogleError(status, lastErrorRaw ?? Buffer.alloc(0), entry.providerLabel));
      return;
    }

    if (historyCompacted) {
      this.lastContinuityNotice = {
        text: `Đã rút gọn lịch sử để vừa ${entry.displayName}`,
        at: Date.now()
      };
    }

    this.note(mode, read.sourceEnum, resolution, settings, upstream.status, started, undefined);
    this.translated += 1;
    const traceId = newTraceId();

    const persistTurnLedger = (capture: {
      readonly toolCallIds: readonly string[];
      readonly textHash?: string;
      readonly reasoningContent?: string;
      readonly reasoningDetails?: readonly unknown[];
      readonly encryptedReasoningItems?: readonly unknown[];
    }) => {
      this.deps.ledger.record({
        ...(read.sessionId ? { sessionId: read.sessionId } : {}),
        instanceId: entry.providerId,
        presetId: entry.presetId,
        modelId: entry.remoteModelId,
        toolCallIds: capture.toolCallIds,
        ...(capture.textHash ? { textHash: capture.textHash } : {}),
        ...(capture.reasoningContent ? { reasoningContent: capture.reasoningContent } : {}),
        ...(capture.reasoningDetails ? { reasoningDetails: capture.reasoningDetails } : {}),
        ...(capture.encryptedReasoningItems ? { encryptedReasoningItems: capture.encryptedReasoningItems } : {})
      });
    };

    if (!wantStream) {
      let raw: Buffer = Buffer.alloc(0);
      try {
        raw = decode(await collect(upstream.stream), headerText(upstream.headers, "content-encoding"));
      } finally {
        upstream.done();
      }
      const { json, usage, capture } = useResponsesApi
        ? responsesJsonToCloudCode(raw, entry, traceId, settings.thoughts, estimatedPromptChars)
        : openAiJsonToCloudCode(raw, entry, traceId, settings.thoughts, estimatedPromptChars);
      persistTurnLedger(capture);
      const out = isStreamEndpoint ? Buffer.from(`data: ${json}\n\n`, "utf8") : Buffer.from(json, "utf8");
      response.writeHead(200, {
        "content-type": isStreamEndpoint ? "text/event-stream; charset=utf-8" : "application/json; charset=utf-8",
        "cache-control": "no-cache",
        "content-length": String(out.byteLength)
      });
      response.end(out);
      this.recordUsage({
        providerId: entry.providerId,
        providerLabel: entry.providerLabel,
        modelId: `${entry.providerId}/${entry.remoteModelId}`,
        displayName: entry.displayName,
        srcEnum: read.sourceEnum,
        promptTokens: usage.promptTokens,
        outputTokens: usage.outputTokens,
        thinkingTokens: usage.thinkingTokens,
        cachedTokens: usage.cachedTokens,
        totalTokens: usage.totalTokens,
        latencyMs: Date.now() - started,
        status: 200
      });
      if (provider.preset.endpoints.keyInfo) void this.fetchOpenRouterKeyInfo(provider);
      return;
    }

    response.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      "x-content-type-options": "nosniff"
    });
    const converter = useResponsesApi
      ? new ResponsesStreamToCloudCode(entry, traceId, settings.thoughts, estimatedPromptChars)
      : new OpenAiStreamToCloudCode(entry, traceId, settings.thoughts, estimatedPromptChars);
    let rest: Buffer = Buffer.alloc(0);
    try {
      for await (const chunk of upstream.stream) {
        if (abortController.signal.aborted) break;
        const scan = splitEvents(Buffer.concat([rest, chunk as Buffer]));
        rest = scan.rest;
        for (const event of scan.events) {
          for (const payload of readEventData(event)) {
            for (const outEvent of converter.pushChunk(payload)) {
              await write(response, outEvent);
            }
          }
        }
      }
      if (!abortController.signal.aborted && rest.byteLength > 0) {
        for (const payload of readEventData(rest.toString("utf8"))) {
          for (const outEvent of converter.pushChunk(payload)) {
            await write(response, outEvent);
          }
        }
      }
    } catch (cause) {
      if (!abortController.signal.aborted) {
        logger.error(`gemini: ${entry.providerLabel} stream ended early: ${why(cause)}`);
      }
    } finally {
      upstream.done();
    }

    const done = converter.finish();
    persistTurnLedger(done.capture);
    if (!abortController.signal.aborted) {
      for (const ev of done.events) {
        await write(response, ev);
      }
      response.end();
    }

    this.recordUsage({
      providerId: entry.providerId,
      providerLabel: entry.providerLabel,
      modelId: `${entry.providerId}/${entry.remoteModelId}`,
      displayName: entry.displayName,
      srcEnum: read.sourceEnum,
      promptTokens: done.usage.promptTokens,
      outputTokens: done.usage.outputTokens,
      thinkingTokens: done.usage.thinkingTokens,
      cachedTokens: done.usage.cachedTokens,
      totalTokens: done.usage.totalTokens,
      latencyMs: Date.now() - started,
      status: 200
    });
    if (provider.preset.endpoints.keyInfo) void this.fetchOpenRouterKeyInfo(provider);
  }

  private recordUsage(entry: ByokUsageRecord): void {
    this.deps.usageLog.record(entry);
    const today = localDayKey();
    const prev = this.quotas.get(entry.providerId);
    const sameDay = prev?.todayDay === today;
    this.quotas.set(entry.providerId, {
      ...(prev ?? { providerId: entry.providerId, providerLabel: entry.providerLabel }),
      providerId: entry.providerId,
      providerLabel: entry.providerLabel,
      todayDay: today,
      todayRequests: (sameDay ? prev?.todayRequests ?? 0 : 0) + 1,
      todayTokens: (sameDay ? prev?.todayTokens ?? 0 : 0) + Math.max(0, entry.totalTokens),
      updatedAtMs: Date.now()
    });
    this.persistQuotas();
    try {
      this.deps.onByokUsage?.(entry);
    } catch {
      // Never fail request on telemetry hook
    }
  }

  private async streamOut(
    upstream: Upstream,
    response: ServerResponse,
    traceId: string,
    thoughts: boolean
  ): Promise<{ promptTokens: number; outputTokens: number; thinkingTokens: number; cachedTokens: number; totalTokens: number } | undefined> {
    response.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      "x-content-type-options": "nosniff"
    });
    let rest: Buffer = Buffer.alloc(0);
    let lastUsage: { promptTokens: number; outputTokens: number; thinkingTokens: number; cachedTokens: number; totalTokens: number } | undefined;
    try {
      for await (const chunk of upstream.stream) {
        const scan = splitEvents(Buffer.concat([rest, chunk as Buffer]));
        rest = scan.rest;
        for (const event of scan.events) {
          for (const payload of readEventData(event)) {
            const um = payload["usageMetadata"] as Record<string, unknown> | undefined;
            if (um && typeof um === "object") {
              const promptTokens = Number(um["promptTokenCount"]) || 0;
              const outputTokens = Number(um["candidatesTokenCount"]) || 0;
              const thinkingTokens = Number(um["thoughtsTokenCount"]) || 0;
              const cachedTokens = Number(um["cachedContentTokenCount"]) || 0;
              const totalTokens = Number(um["totalTokenCount"]) || promptTokens + outputTokens + thinkingTokens;
              if (totalTokens > 0) {
                lastUsage = { promptTokens, outputTokens, thinkingTokens, cachedTokens, totalTokens };
              }
            }
            await write(response, wrapEvent(payload, traceId, thoughts));
          }
        }
      }
    } catch (cause) {
      logger.error(`gemini: the stream ended early: ${why(cause)}`);
    } finally {
      upstream.done();
    }
    response.end();
    return lastUsage;
  }

  private async bufferOut(
    upstream: Upstream,
    response: ServerResponse,
    traceId: string,
    thoughts: boolean
  ): Promise<{ promptTokens: number; outputTokens: number; thinkingTokens: number; cachedTokens: number; totalTokens: number } | undefined> {
    let raw: Buffer = Buffer.alloc(0);
    try {
      raw = await collect(upstream.stream);
    } finally {
      upstream.done();
    }
    const payloads = splitEvents(raw).events.flatMap((event) => [...readEventData(event)]);
    let lastUsage: { promptTokens: number; outputTokens: number; thinkingTokens: number; cachedTokens: number; totalTokens: number } | undefined;
    for (const payload of payloads) {
      const um = payload["usageMetadata"] as Record<string, unknown> | undefined;
      if (um && typeof um === "object") {
        const promptTokens = Number(um["promptTokenCount"]) || 0;
        const outputTokens = Number(um["candidatesTokenCount"]) || 0;
        const thinkingTokens = Number(um["thoughtsTokenCount"]) || 0;
        const cachedTokens = Number(um["cachedContentTokenCount"]) || 0;
        const totalTokens = Number(um["totalTokenCount"]) || promptTokens + outputTokens + thinkingTokens;
        if (totalTokens > 0) {
          lastUsage = { promptTokens, outputTokens, thinkingTokens, cachedTokens, totalTokens };
        }
      }
    }
    const answer = consolidate(payloads, traceId, thoughts);
    const out = Buffer.from(answer.body, "utf8");
    response.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
      "content-length": String(out.byteLength)
    });
    response.end(out);
    return lastUsage;
  }

  private note(
    mode: AuditMode,
    srcEnum: string,
    resolution: Resolution,
    settings: ProxySettings,
    status: number,
    started: number,
    cause: unknown
  ): void {
    this.deps.audit.record({
      mode,
      srcEnum,
      model: resolution.model,
      thinkingLevel: resolution.thinkingLevel,
      thinkingBudget: resolution.thinkingBudget,
      includeThoughts: settings.thoughts,
      status,
      latencyMs: Date.now() - started,
      error: cause === undefined ? undefined : why(cause)
    });
  }
}

function googleMessage(raw: Buffer): string {
  try {
    const parsed = JSON.parse(raw.toString("utf8")) as { error?: { message?: unknown }; message?: unknown };
    const message = parsed.error?.message ?? parsed.message;
    return typeof message === "string" ? redact(message) : "";
  } catch {
    return "";
  }
}

function upstreamName(base: BaseTarget): string {
  return base.host === GOOGLE_BASE.host && base.prefix === "" ? "Google" : base.origin;
}

export async function probeKey(apiKey: string, base: BaseTarget = GOOGLE_BASE): Promise<GeminiKeyTest> {
  const key = apiKey.trim();
  if (key === "") return { ok: false, message: "No API key has been set." };
  if (base.problem !== undefined) return { ok: false, message: base.problem };

  const who = upstreamName(base);
  try {
    const upstream = await send(
      aim(base, "GET", "/v1beta/models?pageSize=1000", {
        "x-goog-api-key": key,
        "user-agent": USER_AGENT,
        "accept-encoding": "identity"
      }),
      undefined,
      LIST_MODELS_TIMEOUT_MS,
      base.secure
    );
    const raw = decode(await collect(upstream.stream), headerText(upstream.headers, "content-encoding"));
    upstream.done();

    if (upstream.status !== 200) {
      const detail = googleMessage(raw);
      return { ok: false, message: `${who} answered ${upstream.status}.${detail === "" ? "" : ` ${detail}`}` };
    }

    const modelIds = publicModelNames(raw);
    return {
      ok: true,
      message: `Gemini API hoạt động tốt (${modelIds.length} mô hình hỗ trợ).`,
      models: modelIds.length,
      modelIds
    };
  } catch (cause) {
    return { ok: false, message: `${who} could not be reached: ${why(cause)}` };
  }
}

/**
 * 7-Step Provider Connection Test (section 4.2):
 * 1. Validate Base URL & API key
 * 2. GET {endpoints.models} (with fallback for xAI), mapping 401/403/404/429 cleanly
 * 3. Lightweight Ping Chat (max_completion_tokens/max_tokens = 1) on smallest model
 *    to confirm inference works (accounts without credits may still pass `/models`)
 */
export async function probeExternalProvider(
  provider: ExternalProviderConfig,
  options?: {
    readonly pingChat?: boolean;
    readonly capabilities?: CapabilityStore;
    readonly onRateLimitHeaders?: (headers: IncomingHttpHeaders) => void;
  }
): Promise<GeminiKeyTest> {
  const key = provider.apiKey.trim();
  if (provider.preset.auth.style !== "none" && key === "") {
    return { ok: false, message: `Chưa nhập khóa API cho ${provider.label}.` };
  }
  if (provider.base.problem !== undefined) {
    return { ok: false, message: provider.base.problem };
  }

  const authHeaders = {
    ...buildProviderAuthHeaders(provider.preset, key, provider.extraHeaders),
    "user-agent": USER_AGENT,
    "accept-encoding": "identity"
  };

  try {
    const fetched = await fetchModelsForProvider(provider, authHeaders);
    const primaryPath = fetched.usedPath;
    const upstream = { status: fetched.status, headers: fetched.headers };
    const raw = fetched.raw;

    if (upstream.status === 401 || upstream.status === 403) {
      const keysUrl = provider.preset.keyHint.keysUrl;
      const hint = keysUrl ? ` Lấy khóa tại ${keysUrl}` : "";
      return { ok: false, message: `${provider.label}: Khóa không hợp lệ (HTTP ${upstream.status}).${hint}` };
    }
    if (upstream.status === 404) {
      return { ok: false, message: `${provider.label}: Không tìm thấy endpoint ${primaryPath} (HTTP 404) — hãy kiểm tra lại Base URL.` };
    }
    if (upstream.status === 429) {
      const retry = headerText(upstream.headers, "retry-after");
      return {
        ok: true,
        message: `${provider.label}: Đã lưu khóa nhưng đang bị giới hạn tốc độ (HTTP 429${retry ? `, thử lại sau ${retry}s` : ""}).`
      };
    }
    if (upstream.status !== 200) {
      const detail = googleMessage(raw);
      return {
        ok: false,
        message: `${provider.label} trả về HTTP ${upstream.status}.${detail === "" ? "" : ` ${detail}`}`
      };
    }

    let discovered = filterSupportedChatModels(provider, raw, undefined, (mid) =>
      options?.capabilities?.get(provider.id, mid)
    );
    if (provider.preset.endpoints.modelDetailOriginPath === "/api/show" && discovered.length > 0) {
      await enrichOllamaCapabilities(provider, discovered, options?.capabilities);
      discovered = filterSupportedChatModels(provider, raw, undefined, (mid) =>
        options?.capabilities?.get(provider.id, mid)
      );
    }
    options?.onRateLimitHeaders?.(upstream.headers);
    const modelIds = discovered.map((m) => m.remoteModelId);

    // Step 4 Ping Chat: verify inference is callable with 1 token on the lightest model
    let pingNote = "";
    if (options?.pingChat !== false && discovered.length > 0) {
      const smallest = discovered[discovered.length - 1]!;
      const maxField = provider.preset.quirks.maxTokensField || "max_completion_tokens";
      const pingBody = Buffer.from(
        JSON.stringify({
          model: smallest.remoteModelId,
          messages: [{ role: "user", content: "hi" }],
          [maxField]: 1,
          stream: false
        }),
        "utf8"
      );
      try {
        const pingRes = await send(
          aim(provider.base, "POST", provider.preset.endpoints.chat || "/chat/completions", {
            ...authHeaders,
            "content-type": "application/json",
            "content-length": String(pingBody.byteLength)
          }),
          pingBody,
          PING_CHAT_TIMEOUT_MS,
          provider.base.secure
        );
        const pingRaw = decode(await collect(pingRes.stream), headerText(pingRes.headers, "content-encoding"));
        pingRes.done();
        options?.onRateLimitHeaders?.(pingRes.headers);
        if (pingRes.status === 401 || pingRes.status === 403) {
          return {
            ok: false,
            message: `${provider.label}: Xem được /models nhưng gọi chat bị từ chối (HTTP ${pingRes.status}) — kiểm tra quyền/tín dụng khóa.`
          };
        }
        if (pingRes.status === 402) {
          return {
            ok: false,
            message: `${provider.label}: Tài khoản chưa nạp đủ tín dụng (HTTP 402).`
          };
        }
        if (pingRes.status === 200) {
          pingNote = " · Ping chat OK";
        } else if (pingRes.status === 429) {
          pingNote = " · Ping 429 (đang giới hạn tốc độ)";
        } else {
          const d = googleMessage(pingRaw);
          pingNote = ` · Ping HTTP ${pingRes.status}${d ? ` (${d.slice(0, 80)})` : ""}`;
        }
      } catch {
        // Non-fatal if /models succeeded
      }
    }

    return {
      ok: true,
      message: `${provider.label} hợp lệ — ${discovered.length} mô hình chat khả dụng${pingNote}.`,
      models: discovered.length,
      modelIds
    };
  } catch (cause) {
    return { ok: false, message: `Không thể kết nối ${provider.label}: ${why(cause)}` };
  }
}

export async function runDeepProbeForProviderModel(
  provider: ExternalProviderConfig,
  modelId: string,
  existing: ModelCapabilities,
  capabilitiesStore: CapabilityStore,
  onRateLimitHeaders?: (headers: IncomingHttpHeaders) => void
): Promise<{ readonly capabilities: ModelCapabilities; readonly rateLimited: boolean }> {
  const transport: DeepProbeTransport = async (method, endpointPath, headers, bodyStr) => {
    const bodyBuf = bodyStr ? Buffer.from(bodyStr, "utf8") : undefined;
    const reqHeaders: OutgoingHttpHeaders = {
      ...headers,
      "user-agent": USER_AGENT,
      "accept-encoding": "identity",
      ...(bodyBuf ? { "content-length": String(bodyBuf.byteLength) } : {})
    };
    const up = await send(
      aim(provider.base, method, endpointPath, reqHeaders),
      bodyBuf,
      PING_CHAT_TIMEOUT_MS,
      provider.base.secure
    );
    const raw = decode(await collect(up.stream), headerText(up.headers, "content-encoding"));
    up.done();
    onRateLimitHeaders?.(up.headers);
    return { status: up.status, headers: up.headers, body: raw.toString("utf8") };
  };

  const result = await deepProbeModel(
    provider.preset,
    provider.apiKey,
    provider.extraHeaders,
    modelId,
    existing,
    transport
  );
  capabilitiesStore.set(provider.id, modelId, result.capabilities);
  return result;
}
