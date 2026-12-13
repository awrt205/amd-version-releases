/**
 * Watching and rewriting what Antigravity sends to its language server.
 *
 * The interface talks to a local language server over connect-rpc, and `fetch`,
 * `XMLHttpRequest`, and `WebSocket` are all untouched natives on the page. The
 * page-world runtime is injected before the application bundle runs, so
 * wrapping them here catches everything the application does.
 *
 * Bodies are protobuf, not JSON, so a plugin inspecting them is working with
 * bytes unless it brings its own decoder.
 */

import type { HttpToolkitBodyReport } from "../../protocol.js";

export type FetchMiddleware = (request: Request, next: (request: Request) => Promise<Response>) => Promise<Response>;

export interface SocketEvent {
  readonly url: string;
  readonly socket: WebSocket;
}

export interface NetworkTools {
  /**
   * Wraps every fetch the page makes. Call `next` to continue, or return your
   * own Response to answer without touching the network. Middleware runs in the
   * order it was registered.
   */
  onFetch(middleware: FetchMiddleware): () => void;
  /** Called for each WebSocket the page opens, before anything is sent. */
  onWebSocket(handler: (event: SocketEvent) => void): () => void;
  /** Called with the method and url of each XMLHttpRequest the page opens. */
  onRequest(handler: (method: string, url: string) => void): () => void;
}

interface Registry {
  readonly fetch: FetchMiddleware[];
  readonly sockets: ((event: SocketEvent) => void)[];
  readonly requests: ((method: string, url: string) => void)[];
}

const registry: Registry = { fetch: [], sockets: [], requests: [] };
let installed = false;
let passiveTapEnabled = false;
let passiveTapReporter: ((report: HttpToolkitBodyReport) => void) | undefined;

const MAX_PASSIVE_BODY_BYTES = 256 * 1024;
const PASSIVE_READ_TIMEOUT_MS = 3_000;

export function setPassiveHttpTap(
  enabled: boolean,
  reporter?: (report: HttpToolkitBodyReport) => void
): void {
  passiveTapEnabled = Boolean(enabled);
  if (reporter) passiveTapReporter = reporter;
}

function extractSyncBodyInfo(body: BodyInit | null | undefined): { preview?: string; bytes?: number } {
  if (!body) return {};
  try {
    if (typeof body === "string") {
      return { preview: body.slice(0, MAX_PASSIVE_BODY_BYTES), bytes: body.length };
    }
    if (body instanceof Uint8Array) {
      const sliced = body.byteLength > MAX_PASSIVE_BODY_BYTES ? body.subarray(0, MAX_PASSIVE_BODY_BYTES) : body;
      return { preview: new TextDecoder("utf-8", { fatal: false }).decode(sliced), bytes: body.byteLength };
    }
    if (body instanceof ArrayBuffer) {
      const u8 = new Uint8Array(body);
      const sliced = u8.byteLength > MAX_PASSIVE_BODY_BYTES ? u8.subarray(0, MAX_PASSIVE_BODY_BYTES) : u8;
      return { preview: new TextDecoder("utf-8", { fatal: false }).decode(sliced), bytes: u8.byteLength };
    }
    if (body instanceof URLSearchParams) {
      const s = body.toString();
      return { preview: s.slice(0, MAX_PASSIVE_BODY_BYTES), bytes: s.length };
    }
  } catch {
    // Ignore unreadable body types
  }
  return {};
}

function decodeReadableBytes(bytes: Uint8Array): string {
  if (bytes.byteLength === 0) return "";
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  let nonPrintable = 0;
  const sampleLen = Math.min(text.length, 512);
  for (let i = 0; i < sampleLen; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 9 || (code > 13 && code < 32)) nonPrintable += 1;
  }
  if (sampleLen > 0 && nonPrintable / sampleLen > 0.28) {
    const printable = text.replace(/[^\x20-\x7E\r\n\t\u00A0-\uFFFF]+/g, " ").replace(/\s+/g, " ").trim();
    return `[Binary / Protobuf ${bytes.byteLength} B]\nText extract: ${printable.slice(0, 4000)}`;
  }
  return text;
}

function observePassiveResponse(
  url: string,
  method: string,
  syncReq: { preview?: string; bytes?: number },
  responsePromise: Promise<Response>
): void {
  const reporter = passiveTapReporter;
  if (!passiveTapEnabled || !reporter || !url || url.startsWith("http://127.0.0.1:47829/")) return;

  void responsePromise
    .then(async (res) => {
      if (!passiveTapEnabled || !res) return;
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      const shouldInspect =
        ct.includes("json") ||
        ct.includes("text/") ||
        ct.includes("event-stream") ||
        ct.includes("connect") ||
        ct.includes("grpc") ||
        ct.includes("protobuf") ||
        ct.includes("xml");
      if (!shouldInspect) {
        if (syncReq.preview || syncReq.bytes) {
          reporter({ url, method, requestBodyPreview: syncReq.preview, requestBytes: syncReq.bytes });
        }
        return;
      }

      let cloned: Response;
      try {
        cloned = res.clone();
      } catch {
        return;
      }
      if (!cloned.body) return;

      const reader = cloned.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      const deadline = Date.now() + PASSIVE_READ_TIMEOUT_MS;
      try {
        while (total < MAX_PASSIVE_BODY_BYTES && Date.now() < deadline) {
          const remainingMs = Math.max(50, deadline - Date.now());
          const step = await Promise.race([
            reader.read(),
            new Promise<{ done: true; value: undefined }>((resolve) =>
              window.setTimeout(() => resolve({ done: true, value: undefined }), remainingMs)
            )
          ]);
          if (step.done || !step.value) break;
          const remain = MAX_PASSIVE_BODY_BYTES - total;
          const part = step.value.byteLength <= remain ? step.value : step.value.subarray(0, remain);
          chunks.push(part);
          total += part.byteLength;
        }
      } catch {
        // Ignore stream read errors on cloned branch
      } finally {
        try {
          await reader.cancel();
        } catch {}
      }

      const merged = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
      }
      reporter({
        url,
        method,
        requestBodyPreview: syncReq.preview,
        requestBytes: syncReq.bytes,
        responseBodyPreview: decodeReadableBytes(merged),
        responseBytes: total
      });
    })
    .catch(() => {
      // Fail-open silently — never affect host fetch
    });
}

function report(what: string, error: unknown): void {
  console.error(`[BetterGravity] A ${what} interceptor threw; the request continued unchanged.`, error);
}

/**
 * Installs the wrappers once, as early as the page world is injected. Handlers
 * registered later apply to subsequent traffic; anything the application sent
 * before this ran is missed, which is why injection happens at document start.
 */
export function installNetworkHooks(): void {
  if (installed) return;
  installed = true;

  const nativeFetch = window.fetch.bind(window);
  window.fetch = function patchedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    if (registry.fetch.length === 0) {
      const promise = nativeFetch(input, init);
      if (passiveTapEnabled) {
        try {
          const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
          const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
          const syncReq = extractSyncBodyInfo(init?.body);
          observePassiveResponse(url, method, syncReq, promise);
        } catch {
          // Never interrupt host fetch
        }
      }
      return promise;
    }

    const request = input instanceof Request && !init ? input : new Request(input as RequestInfo, init);
    // Built from the inside out, so the first middleware registered is the
    // outermost and therefore the first to run.
    const chain = [...registry.fetch].reduceRight<(request: Request) => Promise<Response>>(
      (next, middleware) => (current) => {
        try {
          return middleware(current, next);
        } catch (error) {
          report("fetch", error);
          return next(current);
        }
      },
      (current) => nativeFetch(current)
    );

    const promise = chain(request);
    if (passiveTapEnabled) {
      try {
        const syncReq = extractSyncBodyInfo(init?.body);
        observePassiveResponse(request.url, request.method.toUpperCase(), syncReq, promise);
      } catch {}
    }
    return promise;
  };

  const NativeWebSocket = window.WebSocket;
  const PatchedWebSocket = function (this: unknown, url: string | URL, protocols?: string | string[]) {
    const socket = protocols === undefined ? new NativeWebSocket(url) : new NativeWebSocket(url, protocols);
    for (const handler of [...registry.sockets]) {
      try {
        handler({ url: String(url), socket });
      } catch (error) {
        report("WebSocket", error);
      }
    }
    return socket;
  } as unknown as typeof WebSocket;
  PatchedWebSocket.prototype = NativeWebSocket.prototype;
  Object.assign(PatchedWebSocket, NativeWebSocket);
  window.WebSocket = PatchedWebSocket;

  const nativeOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function patchedOpen(this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    for (const handler of [...registry.requests]) {
      try {
        handler(method, String(url));
      } catch (error) {
        report("XMLHttpRequest", error);
      }
    }
    return (nativeOpen as (...args: unknown[]) => unknown).call(this, method, url, ...rest);
  } as typeof XMLHttpRequest.prototype.open;
}

function register<Handler>(list: Handler[], handler: Handler, track: (dispose: () => void) => void): () => void {
  list.push(handler);
  let removed = false;
  const remove = () => {
    if (removed) return;
    removed = true;
    const index = list.indexOf(handler);
    if (index >= 0) list.splice(index, 1);
  };
  track(remove);
  return remove;
}

export function createNetworkTools(track: (dispose: () => void) => void): NetworkTools {
  return {
    onFetch: (middleware) => register(registry.fetch, middleware, track),
    onWebSocket: (handler) => register(registry.sockets, handler, track),
    onRequest: (handler) => register(registry.requests, handler, track)
  };
}

/** Test seam: clears every registered handler. */
export function resetNetworkHandlers(): void {
  registry.fetch.length = 0;
  registry.sockets.length = 0;
  registry.requests.length = 0;
}
