/**
 * Explicit Gemini Context Caching Manager (BYOK Only — AMD+ Antigravity Engine V2.0.0).
 *
 * Strictly scoped to the user's own Gemini API key (BYOK) translated path:
 * - Canonicalizes static prefix (`systemInstruction` + sorted `tools`) to a deterministic SHA-256 key.
 * - Creates/reuses `/v1beta/cachedContents` when static prefix >= ~4,096 estimated tokens.
 * - Automatically renews TTL (`PATCH`) on cache hit while keeping `thoughtSignature` untouched.
 * - Fails open gracefully (returns undefined) if a custom relay or model does not support cachedContents.
 * - NEVER touches Cloud Code subscription/Claude traffic (passthrough remains byte-for-byte identical).
 */

import crypto from "node:crypto";
import { request as insecureRequest } from "node:http";
import https from "node:https";
import type { RequestOptions } from "node:https";
import type { BaseTarget } from "./translate.js";

const MIN_PREFIX_CHARS_FOR_EXPLICIT_CACHE = 16_384; // ~4,096 tokens
const CACHE_TTL_SECONDS = 600; // 10 minutes
const RENEW_BEFORE_EXPIRY_MS = 180_000; // renew when <3 min remaining
const MAX_CACHE_ENTRIES = 16;
const CACHE_API_TIMEOUT_MS = 8_000;

interface CacheEntry {
  readonly name: string; // e.g. "cachedContents/abc123"
  readonly model: string;
  expiresAtMs: number;
  lastUsedMs: number;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
}

function requestJson(
  base: BaseTarget,
  method: "POST" | "PATCH",
  pathSuffix: string,
  apiKey: string,
  payload: unknown
): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const raw = Buffer.from(JSON.stringify(payload), "utf8");
  const options: RequestOptions = {
    host: base.host,
    ...(base.port !== undefined ? { port: base.port } : {}),
    ...(base.secure ? { servername: base.host } : {}),
    method,
    path: `${base.prefix}${pathSuffix}`,
    headers: {
      "content-type": "application/json",
      "content-length": String(raw.byteLength),
      "x-goog-api-key": apiKey,
      "user-agent": "AMDPlus-GeminiCache/2.0",
      "accept-encoding": "identity"
    }
  };
  return new Promise((resolve) => {
    const req = base.secure ? https.request(options) : insecureRequest(options);
    const timer = setTimeout(() => {
      req.destroy();
      resolve({ status: 0, body: null });
    }, CACHE_API_TIMEOUT_MS);
    req.on("response", (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => {
        clearTimeout(timer);
        const text = Buffer.concat(chunks).toString("utf8");
        try {
          resolve({ status: res.statusCode ?? 0, body: JSON.parse(text) as Record<string, unknown> });
        } catch {
          resolve({ status: res.statusCode ?? 0, body: null });
        }
      });
    });
    req.on("error", () => {
      clearTimeout(timer);
      resolve({ status: 0, body: null });
    });
    req.write(raw);
    req.end();
  });
}

export class GeminiByokContextCache {
  private readonly entries = new Map<string, CacheEntry>();
  private readonly unsupportedModels = new Set<string>();
  public hits = 0;
  public created = 0;

  /**
   * Attempts to attach `cachedContent` to a translated Gemini BYOK request body (`inner`).
   * Mutates `inner` ONLY if a valid explicit cache exists or is created (moving `systemInstruction`
   * and `tools` into the cache resource as required by the Gemini API).
   */
  async tryAttach(
    base: BaseTarget,
    apiKey: string,
    model: string,
    inner: Record<string, unknown>
  ): Promise<boolean> {
    if (!apiKey || this.unsupportedModels.has(model) || inner.cachedContent) {
      return false;
    }

    const systemInstruction = inner.systemInstruction;
    const tools = inner.tools;
    const toolConfig = inner.toolConfig;
    if (!systemInstruction && !tools) {
      return false;
    }

    const prefixObj: Record<string, unknown> = {};
    if (systemInstruction !== undefined) prefixObj.systemInstruction = systemInstruction;
    if (tools !== undefined) prefixObj.tools = tools;
    if (toolConfig !== undefined) prefixObj.toolConfig = toolConfig;

    const canonical = canonicalJson(prefixObj);
    if (canonical.length < MIN_PREFIX_CHARS_FOR_EXPLICIT_CACHE) {
      return false;
    }

    const key = crypto
      .createHash("sha256")
      .update(`${base.origin}|${model}|`)
      .update(canonical)
      .digest("hex");

    const now = Date.now();
    const existing = this.entries.get(key);
    if (existing && existing.expiresAtMs > now + 15_000) {
      existing.lastUsedMs = now;
      this.hits += 1;
      if (existing.expiresAtMs - now < RENEW_BEFORE_EXPIRY_MS) {
        existing.expiresAtMs = now + CACHE_TTL_SECONDS * 1000;
        void requestJson(base, "PATCH", `/v1beta/${existing.name}`, apiKey, {
          ttl: `${CACHE_TTL_SECONDS}s`
        });
      }
      this.applyCachedHandle(inner, existing.name);
      return true;
    }

    // Create new cachedContents resource
    const createBody: Record<string, unknown> = {
      model: model.startsWith("models/") ? model : `models/${model}`,
      ...prefixObj,
      ttl: `${CACHE_TTL_SECONDS}s`
    };
    const res = await requestJson(base, "POST", "/v1beta/cachedContents", apiKey, createBody);
    const cacheName = typeof res.body?.name === "string" ? res.body.name : "";
    if (res.status >= 200 && res.status < 300 && cacheName) {
      this.evictIfNeeded();
      this.entries.set(key, {
        name: cacheName,
        model,
        expiresAtMs: now + CACHE_TTL_SECONDS * 1000,
        lastUsedMs: now
      });
      this.created += 1;
      this.applyCachedHandle(inner, cacheName);
      return true;
    }

    // If the model/relay rejects cachedContents (400/404/405/501), skip future attempts for this model.
    if (res.status === 404 || res.status === 405 || res.status === 501) {
      this.unsupportedModels.add(model);
    }
    return false;
  }

  private applyCachedHandle(inner: Record<string, unknown>, cacheName: string): void {
    inner.cachedContent = cacheName;
    delete inner.systemInstruction;
    delete inner.tools;
    delete inner.toolConfig;
  }

  private evictIfNeeded(): void {
    if (this.entries.size < MAX_CACHE_ENTRIES) return;
    let oldestKey: string | undefined;
    let oldestTime = Infinity;
    for (const [k, v] of this.entries.entries()) {
      if (v.lastUsedMs < oldestTime) {
        oldestTime = v.lastUsedMs;
        oldestKey = k;
      }
    }
    if (oldestKey) this.entries.delete(oldestKey);
  }
}
