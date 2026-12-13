import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { net, type Session } from "electron";
import type { HttpToolkitBodyReport } from "../protocol.js";

export interface HttpToolkitBridgeConfig {
  enabled: boolean;
  ingestUrl: string;
  token: string;
  updatedAtMs?: number;
}

export interface CapturedHttpEvent {
  id: string;
  source: string;
  startedAtMs: number;
  ttfbMs: number;
  durationMs: number;
  method: string;
  protocol: string;
  url: string;
  host: string;
  path: string;
  rpcMethod: string;
  statusCode: number;
  statusText: string;
  ok: boolean;
  errorMessage: string;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  requestBodyPreview: string;
  responseBodyPreview: string;
  requestBytes: number;
  responseBytes: number;
  isStreaming: boolean;
}

interface PendingWebRequest {
  captureId: string;
  startedAtMs: number;
  ttfbMs: number;
  method: string;
  url: string;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  requestBodyPreview: string;
  requestBytes: number;
  statusCode: number;
  statusText: string;
}

export const MAX_BODY_CAPTURE_BYTES = 256 * 1024;
const BRIDGE_FILENAME = "http-toolkit-bridge.json";
const BRIDGE_POLL_MS = 1_000;
const FLUSH_DELAY_MS = 220;
const MAX_BATCH_SIZE = 12;
const PENDING_TTL_MS = 5 * 60_000;

let bridgePath = "";
let bridgeMtimeMs = -1;
let bridgeConfig: HttpToolkitBridgeConfig = {
  enabled: false,
  ingestUrl: "",
  token: ""
};
let boundSession: Session | undefined;
let webRequestAttached = false;
let stateChangeCallback: ((enabled: boolean) => void) | undefined;
let pollerTimer: NodeJS.Timeout | undefined;
let flushTimer: NodeJS.Timeout | undefined;
let flushing = false;

const pendingQueue: CapturedHttpEvent[] = [];
const inflightRequests = new Map<number, PendingWebRequest>();
const recentBodyCache = new Map<string, { atMs: number; report: HttpToolkitBodyReport }>();

function flattenHeaderRecord(
  input?: Record<string, string | string[]>
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!input) return out;
  for (const [key, value] of Object.entries(input)) {
    out[key] = Array.isArray(value) ? value.join(", ") : String(value ?? "");
  }
  return out;
}

function findHeaderIgnoreCase(headers: Record<string, string>, name: string): string {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return v;
  }
  return "";
}

function parseStatusText(statusLine?: string): string {
  if (!statusLine) return "";
  const parts = statusLine.split(" ");
  return parts.length >= 3 ? parts.slice(2).join(" ").trim() : "";
}

export function detectProtocolAndRpc(url: string, contentType: string): {
  host: string;
  pathname: string;
  protocol: string;
  rpcMethod: string;
  isStreaming: boolean;
} {
  let host = "";
  let pathname = url;
  try {
    const parsed = new URL(url);
    host = parsed.host;
    pathname = parsed.pathname + parsed.search;
  } catch {
    // Keep raw url
  }

  const ct = contentType.toLowerCase();
  const isSse = ct.includes("text/event-stream");
  const isConnectRpc =
    ct.includes("application/connect") ||
    ct.includes("application/grpc") ||
    pathname.includes("Service/") ||
    pathname.includes("_pb.");

  let rpcMethod = "";
  if (isConnectRpc) {
    const cleanPath = pathname.split("?")[0] ?? "";
    const parts = cleanPath.split("/").filter(Boolean);
    if (parts.length >= 2) {
      rpcMethod = parts[parts.length - 1] ?? "";
    }
  }

  const protocol = isSse
    ? "SSE"
    : isConnectRpc
      ? "Connect-RPC"
      : url.startsWith("https://")
        ? "HTTPS"
        : "HTTP";

  return {
    host,
    pathname,
    protocol,
    rpcMethod,
    isStreaming: isSse || ct.includes("connect+proto") || ct.includes("connect+json") || pathname.includes("Stream")
  };
}

export function decodePreviewBuffer(buf: Buffer): string {
  if (buf.length === 0) return "";
  const sliced = buf.length > MAX_BODY_CAPTURE_BYTES ? buf.subarray(0, MAX_BODY_CAPTURE_BYTES) : buf;
  const text = sliced.toString("utf8");
  let nonPrintable = 0;
  const sampleLen = Math.min(text.length, 512);
  for (let i = 0; i < sampleLen; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 9 || (code > 13 && code < 32)) nonPrintable += 1;
  }
  if (sampleLen > 0 && nonPrintable / sampleLen > 0.28) {
    const printable = text.replace(/[^\x20-\x7E\r\n\t\u00A0-\uFFFF]+/g, " ").replace(/\s+/g, " ").trim();
    const hexHead = sliced.subarray(0, 96).toString("hex").match(/.{1,2}/g)?.join(" ") ?? "";
    return `[Binary / Protobuf ${sliced.length} B]\nText extract: ${printable.slice(0, 4000)}\nHex head: ${hexHead}`;
  }
  return text;
}

function makeCaptureId(): string {
  return crypto.randomUUID();
}

function isSelfIngestUrl(url: string): boolean {
  if (!url) return false;
  if (bridgeConfig.ingestUrl && url.startsWith(bridgeConfig.ingestUrl)) return true;
  return url.startsWith("http://127.0.0.1:47829/");
}

function makeBodyKey(method: string, url: string): string {
  return `${method.toUpperCase()} ${url}`;
}

function pruneStaleMaps(nowMs: number): void {
  if (inflightRequests.size > 400) {
    for (const [id, rec] of inflightRequests) {
      if (nowMs - rec.startedAtMs > PENDING_TTL_MS) {
        inflightRequests.delete(id);
      }
    }
  }
  if (recentBodyCache.size > 160) {
    for (const [k, v] of recentBodyCache) {
      if (nowMs - v.atMs > 30_000) {
        recentBodyCache.delete(k);
      }
    }
  }
}

function detachPassiveWebRequest(): void {
  if (!boundSession || !webRequestAttached) return;
  webRequestAttached = false;
  try {
    // Never touch onHeadersReceived — owned exclusively by session.ts for CSP stripping.
    boundSession.webRequest.onBeforeRequest(null);
    boundSession.webRequest.onBeforeSendHeaders(null);
    boundSession.webRequest.onResponseStarted(null);
    boundSession.webRequest.onCompleted(null);
    boundSession.webRequest.onErrorOccurred(null);
  } catch {
    // Ignore session teardown races
  }
  inflightRequests.clear();
  recentBodyCache.clear();
}

function attachPassiveWebRequest(): void {
  if (!boundSession || webRequestAttached) return;
  webRequestAttached = true;

  const wr = boundSession.webRequest;
  const filter = { urls: ["http://*/*", "https://*/*"] };

  // 100% Non-Blocking: callback({}) fires immediately without awaiting streams or altering TLS/HTTP2.
  wr.onBeforeRequest(filter, (details, callback) => {
    callback({});
    try {
      if (!bridgeConfig.enabled || isSelfIngestUrl(details.url)) return;
      const now = Date.now();
      pruneStaleMaps(now);

      let requestBytes = 0;
      let requestBodyPreview = "";
      if (Array.isArray(details.uploadData) && details.uploadData.length > 0) {
        const bufs: Buffer[] = [];
        let captured = 0;
        for (const item of details.uploadData) {
          if (item.bytes && item.bytes.length > 0) {
            requestBytes += item.bytes.length;
            if (captured < MAX_BODY_CAPTURE_BYTES) {
              const remain = MAX_BODY_CAPTURE_BYTES - captured;
              const part = item.bytes.length <= remain ? item.bytes : item.bytes.subarray(0, remain);
              bufs.push(Buffer.from(part));
              captured += part.length;
            }
          }
        }
        if (bufs.length > 0) {
          requestBodyPreview = decodePreviewBuffer(Buffer.concat(bufs, captured));
        }
      }

      inflightRequests.set(details.id, {
        captureId: makeCaptureId(),
        startedAtMs: now,
        ttfbMs: 0,
        method: (details.method || "GET").toUpperCase(),
        url: details.url,
        requestHeaders: {},
        responseHeaders: {},
        requestBodyPreview,
        requestBytes,
        statusCode: 0,
        statusText: ""
      });
    } catch {
      // Fail-open silently — never affect Antigravity traffic
    }
  });

  wr.onBeforeSendHeaders(filter, (details, callback) => {
    callback({});
    try {
      if (!bridgeConfig.enabled) return;
      const rec = inflightRequests.get(details.id);
      if (!rec) return;
      rec.requestHeaders = flattenHeaderRecord(details.requestHeaders);
      if (rec.requestBytes === 0) {
        const cl = Number(findHeaderIgnoreCase(rec.requestHeaders, "content-length") || "0");
        if (Number.isFinite(cl) && cl > 0) rec.requestBytes = cl;
      }
    } catch {
      // Fail-open silently
    }
  });

  // Pure observer (no callback) — records exact TTFB and response headers.
  wr.onResponseStarted(filter, (details) => {
    try {
      if (!bridgeConfig.enabled) return;
      const rec = inflightRequests.get(details.id);
      if (!rec) return;
      rec.ttfbMs = Math.max(0, Date.now() - rec.startedAtMs);
      rec.statusCode = details.statusCode ?? 0;
      rec.statusText = parseStatusText(details.statusLine);
      rec.responseHeaders = flattenHeaderRecord(details.responseHeaders);
    } catch {
      // Fail-open silently
    }
  });

  // Pure observer — finalizes completed requests.
  wr.onCompleted(filter, (details) => {
    try {
      if (!bridgeConfig.enabled) return;
      const rec = inflightRequests.get(details.id);
      inflightRequests.delete(details.id);
      if (!rec || isSelfIngestUrl(rec.url)) return;

      const now = Date.now();
      const durationMs = Math.max(rec.ttfbMs, now - rec.startedAtMs);
      const statusCode = details.statusCode ?? rec.statusCode;
      const statusText = parseStatusText(details.statusLine) || rec.statusText;
      const responseHeaders =
        details.responseHeaders && Object.keys(details.responseHeaders).length > 0
          ? flattenHeaderRecord(details.responseHeaders)
          : rec.responseHeaders;

      const ct =
        findHeaderIgnoreCase(responseHeaders, "content-type") ||
        findHeaderIgnoreCase(rec.requestHeaders, "content-type");
      const meta = detectProtocolAndRpc(rec.url, ct);

      let responseBytes = Number(findHeaderIgnoreCase(responseHeaders, "content-length") || "0");
      if (!Number.isFinite(responseBytes) || responseBytes < 0) responseBytes = 0;

      // Merge any body preview already reported by the passive page-world fetch observer.
      const bKey = makeBodyKey(rec.method, rec.url);
      const cachedBody = recentBodyCache.get(bKey);
      let reqPreview = rec.requestBodyPreview;
      let resPreview = "";
      let reqBytes = rec.requestBytes;
      if (cachedBody && now - cachedBody.atMs <= 15_000) {
        recentBodyCache.delete(bKey);
        if (!reqPreview && cachedBody.report.requestBodyPreview) {
          reqPreview = cachedBody.report.requestBodyPreview;
        }
        if (cachedBody.report.requestBytes && cachedBody.report.requestBytes > reqBytes) {
          reqBytes = cachedBody.report.requestBytes;
        }
        if (cachedBody.report.responseBodyPreview) {
          resPreview = cachedBody.report.responseBodyPreview;
        }
        if (cachedBody.report.responseBytes && cachedBody.report.responseBytes > responseBytes) {
          responseBytes = cachedBody.report.responseBytes;
        }
      }

      const ok = statusCode >= 200 && statusCode < 400;
      enqueueCapturedHttpEvent({
        id: rec.captureId,
        source: "antigravity_tap",
        startedAtMs: rec.startedAtMs,
        ttfbMs: rec.ttfbMs > 0 ? rec.ttfbMs : durationMs,
        durationMs,
        method: rec.method,
        protocol: meta.protocol,
        url: rec.url,
        host: meta.host,
        path: meta.pathname,
        rpcMethod: meta.rpcMethod,
        statusCode,
        statusText,
        ok,
        errorMessage: ok ? "" : `HTTP ${statusCode} ${statusText}`.trim(),
        requestHeaders: rec.requestHeaders,
        responseHeaders,
        requestBodyPreview: reqPreview,
        responseBodyPreview: resPreview,
        requestBytes: reqBytes,
        responseBytes,
        isStreaming: meta.isStreaming
      });
    } catch {
      // Fail-open silently
    }
  });

  // Pure observer — records network/TLS errors.
  wr.onErrorOccurred(filter, (details) => {
    try {
      if (!bridgeConfig.enabled) return;
      const rec = inflightRequests.get(details.id);
      inflightRequests.delete(details.id);
      if (!rec || isSelfIngestUrl(rec.url)) return;
      if (details.error === "net::ERR_ABORTED") return;

      const now = Date.now();
      const durationMs = Math.max(0, now - rec.startedAtMs);
      const ct = findHeaderIgnoreCase(rec.requestHeaders, "content-type");
      const meta = detectProtocolAndRpc(rec.url, ct);

      enqueueCapturedHttpEvent({
        id: rec.captureId,
        source: "antigravity_tap",
        startedAtMs: rec.startedAtMs,
        ttfbMs: rec.ttfbMs > 0 ? rec.ttfbMs : durationMs,
        durationMs,
        method: rec.method,
        protocol: meta.protocol,
        url: rec.url,
        host: meta.host,
        path: meta.pathname,
        rpcMethod: meta.rpcMethod,
        statusCode: 0,
        statusText: "NETWORK_ERROR",
        ok: false,
        errorMessage: details.error || "Network error",
        requestHeaders: rec.requestHeaders,
        responseHeaders: rec.responseHeaders,
        requestBodyPreview: rec.requestBodyPreview,
        responseBodyPreview: "",
        requestBytes: rec.requestBytes,
        responseBytes: 0,
        isStreaming: meta.isStreaming
      });
    } catch {
      // Fail-open silently
    }
  });
}

function syncObserverAttachment(prevEnabled: boolean): void {
  if (bridgeConfig.enabled) {
    attachPassiveWebRequest();
  } else {
    detachPassiveWebRequest();
  }
  if (prevEnabled !== bridgeConfig.enabled && stateChangeCallback) {
    try {
      stateChangeCallback(bridgeConfig.enabled);
    } catch {
      // Ignore broadcast errors
    }
  }
}

function refreshBridgeConfig(): void {
  if (!bridgePath) return;
  const prevEnabled = bridgeConfig.enabled;
  try {
    const st = fs.statSync(bridgePath);
    if (st.mtimeMs === bridgeMtimeMs) return;
    bridgeMtimeMs = st.mtimeMs;
    const raw = fs.readFileSync(bridgePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<HttpToolkitBridgeConfig>;
    bridgeConfig = {
      enabled:
        parsed.enabled === true &&
        typeof parsed.ingestUrl === "string" &&
        parsed.ingestUrl.startsWith("http://127.0.0.1:"),
      ingestUrl: typeof parsed.ingestUrl === "string" ? parsed.ingestUrl : "",
      token: typeof parsed.token === "string" ? parsed.token : ""
    };
  } catch {
    bridgeMtimeMs = -1;
    bridgeConfig = { enabled: false, ingestUrl: "", token: "" };
  }
  syncObserverAttachment(prevEnabled);
}

export function initHttpToolkitTap(
  runtimeRootDir: string,
  targetSession: Session,
  onStateChanged?: (enabled: boolean) => void
): void {
  if (!runtimeRootDir) return;
  boundSession = targetSession;
  stateChangeCallback = onStateChanged;
  bridgePath = path.join(runtimeRootDir, BRIDGE_FILENAME);
  refreshBridgeConfig();
  if (pollerTimer) clearInterval(pollerTimer);
  pollerTimer = setInterval(refreshBridgeConfig, BRIDGE_POLL_MS);
  pollerTimer.unref?.();
}

export function disposeHttpToolkitTap(): void {
  if (pollerTimer) {
    clearInterval(pollerTimer);
    pollerTimer = undefined;
  }
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = undefined;
  }
  detachPassiveWebRequest();
  bridgeConfig = { enabled: false, ingestUrl: "", token: "" };
}

export function isHttpToolkitTapEnabled(): boolean {
  return bridgeConfig.enabled;
}

/**
 * Receives optional non-blocking body previews captured asynchronously in the
 * page world after `window.fetch` already resolved for Antigravity.
 */
export function attachRendererBodyPreview(report: HttpToolkitBodyReport): void {
  if (!bridgeConfig.enabled || !report?.url || isSelfIngestUrl(report.url)) return;
  const method = (report.method || "GET").toUpperCase();
  const key = makeBodyKey(method, report.url);
  const now = Date.now();

  // If the event is still sitting in the outbound batch queue, enrich it directly in place!
  for (let i = pendingQueue.length - 1; i >= 0; i -= 1) {
    const item = pendingQueue[i];
    if (item && item.method === method && item.url === report.url) {
      if (!item.requestBodyPreview && report.requestBodyPreview) {
        item.requestBodyPreview = report.requestBodyPreview;
      }
      if (report.requestBytes && report.requestBytes > item.requestBytes) {
        item.requestBytes = report.requestBytes;
      }
      if (!item.responseBodyPreview && report.responseBodyPreview) {
        item.responseBodyPreview = report.responseBodyPreview;
      }
      if (report.responseBytes && report.responseBytes > item.responseBytes) {
        item.responseBytes = report.responseBytes;
      }
      return;
    }
  }

  // Otherwise stash briefly so `onCompleted` picks it up (e.g. during streaming).
  recentBodyCache.set(key, { atMs: now, report });
}

async function flushQueue(): Promise<void> {
  if (flushing || pendingQueue.length === 0 || !bridgeConfig.enabled || !bridgeConfig.ingestUrl) return;
  flushing = true;
  try {
    const batch = pendingQueue.splice(0, MAX_BATCH_SIZE);
    const reqInit: RequestInit & { bypassCustomProtocolHandlers?: boolean } = {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-amd-toolkit-token": bridgeConfig.token
      },
      body: JSON.stringify({ events: batch }),
      bypassCustomProtocolHandlers: true
    };
    await net.fetch(bridgeConfig.ingestUrl, reqInit);
  } catch {
    // Fail-open silently if AMD+.exe is closed or restarting
  } finally {
    flushing = false;
    if (pendingQueue.length > 0 && bridgeConfig.enabled) {
      scheduleFlush();
    }
  }
}

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = undefined;
    void flushQueue();
  }, FLUSH_DELAY_MS);
  flushTimer.unref?.();
}

export function enqueueCapturedHttpEvent(event: CapturedHttpEvent): void {
  if (!bridgeConfig.enabled) return;
  if (isSelfIngestUrl(event.url)) return;
  if (pendingQueue.length >= 200) {
    pendingQueue.shift();
  }
  pendingQueue.push(event);
  if (pendingQueue.length >= MAX_BATCH_SIZE) {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = undefined;
    }
    void flushQueue();
  } else {
    scheduleFlush();
  }
}
