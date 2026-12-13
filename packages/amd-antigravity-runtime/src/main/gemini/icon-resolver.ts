/**
 * Runtime Icon Resolver & Safe Auto-Fetcher for Custom Providers (Section 6.5).
 *
 * Security invariants:
 * - Only runs when adding or editing a custom provider (never on every launch).
 * - HTTPS only, 5s timeout, <=256 KB HTML / <=512 KB image, content-type image/*,
 *   <=3 redirects within the same root domain, no cookies, NEVER sends API keys.
 * - Skips loopback hosts (uses bundled/AMD+ icon).
 * - Caches resolved icons under `%APPDATA%\BetterGravity\gemini\provider-icons/<id>.json` (30d TTL).
 */

import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import iconPipeline from "../../shared/icon-pipeline.cjs";
import builtInIcons from "./providers.icons.json";

export interface ResolvedProviderIcon {
  readonly color64: string;
  readonly color128?: string;
  readonly mono64?: string;
  readonly mode: "preset" | "auto" | "custom" | "monogram";
  readonly source?: string;
  readonly updatedAt: number;
}

const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5_000;
const MAX_HTML_BYTES = 256 * 1024;
const MAX_IMAGE_BYTES = 512 * 1024;
const MAX_REDIRECTS = 3;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

const BUILTIN_MAP = (builtInIcons as { readonly icons?: Record<string, { color64: string; color128?: string; mono64?: string; source?: string }> }).icons ?? {};

function extractRootDomain(hostname: string): string {
  const clean = hostname.trim().toLowerCase().replace(/\.$/, "");
  const stripped = clean.replace(/^(?:api|inference|router|integrate|cloud|platform|console|models|www)\./i, "");
  const parts = stripped.split(".");
  if (parts.length <= 2) return stripped;
  return parts.slice(-2).join(".");
}

function sameRootDomain(hostA: string, hostB: string): boolean {
  return extractRootDomain(hostA) === extractRootDomain(hostB);
}

function safeHttpsGet(
  rawUrl: string,
  rootHost: string,
  maxBytes: number,
  redirectsLeft = MAX_REDIRECTS
): Promise<{ readonly status: number; readonly contentType: string; readonly body: Buffer; readonly finalUrl: string } | undefined> {
  return new Promise((resolve) => {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      resolve(undefined);
      return;
    }
    if (parsed.protocol !== "https:" || LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
      resolve(undefined);
      return;
    }
    if (!sameRootDomain(parsed.hostname, rootHost)) {
      resolve(undefined);
      return;
    }

    const req = https.request(
      {
        host: parsed.hostname,
        port: parsed.port ? Number(parsed.port) : undefined,
        path: `${parsed.pathname}${parsed.search}`,
        method: "GET",
        headers: {
          "user-agent": "Mozilla/5.0 (compatible; AMDPlus-IconResolver/2.0)",
          accept: "image/*,text/html;q=0.8,*/*;q=0.1",
          "accept-encoding": "identity"
        }
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location && redirectsLeft > 0) {
          res.resume();
          try {
            const nextUrl = new URL(res.headers.location, parsed).toString();
            void safeHttpsGet(nextUrl, rootHost, maxBytes, redirectsLeft - 1).then(resolve);
          } catch {
            resolve(undefined);
          }
          return;
        }
        if (status !== 200) {
          res.resume();
          resolve(undefined);
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        let overflowed = false;
        res.on("data", (chunk: Buffer) => {
          total += chunk.byteLength;
          if (total > maxBytes) {
            overflowed = true;
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          if (overflowed) {
            resolve(undefined);
            return;
          }
          const ct = String(res.headers["content-type"] ?? "").toLowerCase();
          resolve({ status, contentType: ct, body: Buffer.concat(chunks), finalUrl: rawUrl });
        });
        res.on("error", () => resolve(undefined));
      }
    );
    const timer = setTimeout(() => {
      req.destroy();
      resolve(undefined);
    }, FETCH_TIMEOUT_MS);
    req.on("error", () => {
      clearTimeout(timer);
      resolve(undefined);
    });
    req.on("close", () => clearTimeout(timer));
    req.end();
  });
}

function extractIconLinksFromHtml(html: string, baseUrl: string): string[] {
  const candidates: Array<{ url: string; score: number }> = [];
  const linkRe = /<link\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = linkRe.exec(html)) !== null) {
    const tag = match[0];
    const relMatch = /\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const rel = (relMatch?.[1] ?? relMatch?.[2] ?? relMatch?.[3] ?? "").toLowerCase();
    if (!rel.includes("icon")) continue;
    const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? "").trim();
    if (!href) continue;

    let resolved: string;
    try {
      resolved = new URL(href, baseUrl).toString();
    } catch {
      continue;
    }

    let score = 10;
    if (rel.includes("apple-touch-icon")) score += 60;
    if (href.toLowerCase().endsWith(".svg")) score += 50;
    if (href.toLowerCase().endsWith(".png")) score += 40;
    const sizeMatch = /\bsizes\s*=\s*["']?(\d+)x(\d+)/i.exec(tag);
    if (sizeMatch) {
      score += Math.min(256, Number.parseInt(sizeMatch[1]!, 10));
    }
    candidates.push({ url: resolved, score });
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates.map((c) => c.url);
}

export class ProviderIconResolver {
  private readonly dir: string;
  private readonly cache = new Map<string, ResolvedProviderIcon>();

  constructor(geminiDirectory: string) {
    this.dir = path.join(geminiDirectory, "provider-icons");
  }

  getPresetIcon(presetId: string): ResolvedProviderIcon | undefined {
    const rec = BUILTIN_MAP[presetId.trim().toLowerCase()];
    if (!rec?.color64) return undefined;
    return {
      color64: rec.color64,
      ...(rec.color128 ? { color128: rec.color128 } : {}),
      ...(rec.mono64 ? { mono64: rec.mono64 } : {}),
      mode: "preset",
      ...(rec.source ? { source: rec.source } : {}),
      updatedAt: 0
    };
  }

  getIcon(instanceId: string, presetId: string, prefMode: "auto" | "custom" | "monogram" = "auto"): ResolvedProviderIcon | undefined {
    if (prefMode === "monogram") {
      return { color64: "", mode: "monogram", updatedAt: Date.now() };
    }
    const cached = this.readCached(instanceId);
    if (cached && (prefMode === "custom" || cached.mode === "custom" || presetId === "custom")) {
      return cached;
    }
    const presetIcon = this.getPresetIcon(presetId);
    if (presetIcon) return presetIcon;
    return cached;
  }

  /** Saves a user-supplied custom PNG/ICO/SVG (Buffer or base64 data URI) after background removal & sanitization. */
  setCustomIcon(instanceId: string, rawInput: Buffer | string): ResolvedProviderIcon {
    const buf = Buffer.isBuffer(rawInput)
      ? rawInput
      : rawInput.startsWith("data:")
        ? Buffer.from(rawInput.slice(rawInput.indexOf(",") + 1), "base64")
        : Buffer.from(rawInput, "utf8");

    const processed = iconPipeline.isSvgText(buf)
      ? iconPipeline.processSvgIcon(buf)
      : iconPipeline.processRasterIcon(buf);

    const record: ResolvedProviderIcon = {
      color64: processed.color64,
      color128: processed.color128,
      mono64: processed.mono64,
      mode: "custom",
      source: "user-custom",
      updatedAt: Date.now()
    };
    this.writeCached(instanceId, record);
    return record;
  }

  clearCachedIcon(instanceId: string): void {
    this.cache.delete(instanceId);
    try {
      fs.rmSync(this.cachePath(instanceId), { force: true });
    } catch {
      // Non-fatal
    }
  }

  /**
   * Auto-fetches and processes a custom provider's official site icon (section 6.5).
   * Safe to invoke asynchronously after saving/editing a custom provider.
   */
  async autoFetchForBaseUrl(instanceId: string, baseUrl: string): Promise<ResolvedProviderIcon | undefined> {
    let parsed: URL;
    try {
      parsed = new URL(baseUrl);
    } catch {
      return undefined;
    }
    if (parsed.protocol !== "https:" || LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
      return undefined;
    }

    const host = parsed.hostname.toLowerCase();
    const rootDomain = extractRootDomain(host);
    const origins = [...new Set([`https://${host}`, `https://${rootDomain}`, `https://www.${rootDomain}`])];

    const imageUrls: string[] = [];
    for (const origin of origins) {
      const htmlRes = await safeHttpsGet(origin, rootDomain, MAX_HTML_BYTES);
      if (htmlRes && htmlRes.contentType.includes("text/html")) {
        const links = extractIconLinksFromHtml(htmlRes.body.toString("utf8"), htmlRes.finalUrl);
        imageUrls.push(...links);
      }
      imageUrls.push(
        `${origin}/apple-touch-icon.png`,
        `${origin}/favicon.svg`,
        `${origin}/favicon.ico`
      );
    }

    const tried = new Set<string>();
    for (const url of imageUrls) {
      if (tried.has(url)) continue;
      tried.add(url);
      const res = await safeHttpsGet(url, rootDomain, MAX_IMAGE_BYTES);
      if (!res || res.body.byteLength < 32) continue;
      const isImageCt = res.contentType.startsWith("image/") || res.contentType.includes("svg") || res.contentType.includes("icon");
      if (!isImageCt && !iconPipeline.isPng(res.body) && !iconPipeline.isIco(res.body) && !iconPipeline.isSvgText(res.body)) {
        continue;
      }
      try {
        const processed = iconPipeline.isSvgText(res.body)
          ? iconPipeline.processSvgIcon(res.body)
          : iconPipeline.processRasterIcon(res.body);
        const record: ResolvedProviderIcon = {
          color64: processed.color64,
          color128: processed.color128,
          mono64: processed.mono64,
          mode: "auto",
          source: res.finalUrl,
          updatedAt: Date.now()
        };
        this.writeCached(instanceId, record);
        return record;
      } catch {
        // Try next candidate URL
      }
    }

    return undefined;
  }

  private cachePath(instanceId: string): string {
    const safe = instanceId.replace(/[^a-zA-Z0-9_-]+/g, "_");
    return path.join(this.dir, `${safe}.json`);
  }

  private readCached(instanceId: string): ResolvedProviderIcon | undefined {
    const mem = this.cache.get(instanceId);
    if (mem && (mem.mode === "custom" || Date.now() - mem.updatedAt < CACHE_TTL_MS)) {
      return mem;
    }
    const file = this.cachePath(instanceId);
    try {
      if (!fs.existsSync(file)) return undefined;
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as ResolvedProviderIcon;
      if (!parsed || typeof parsed.color64 !== "string") return undefined;
      if (parsed.mode !== "custom" && typeof parsed.updatedAt === "number" && Date.now() - parsed.updatedAt > CACHE_TTL_MS) {
        return undefined;
      }
      this.cache.set(instanceId, parsed);
      return parsed;
    } catch {
      return undefined;
    }
  }

  private writeCached(instanceId: string, record: ResolvedProviderIcon): void {
    this.cache.set(instanceId, record);
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const file = this.cachePath(instanceId);
      const tmp = `${file}.tmp`;
      const text = `${JSON.stringify(record, null, 2)}\n`;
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
