import type { Session } from "electron";
import { logger } from "./logger.js";

/** Antigravity serves its UI from a language server bound to loopback (http in 2.40+, https in <=2.39). */
const HOST_ORIGIN_PREFIXES = ["https://127.0.0.1:", "http://127.0.0.1:"] as const;

function isHostOriginUrl(url: string): boolean {
  return HOST_ORIGIN_PREFIXES.some((prefix) => url.startsWith(prefix));
}

/**
 * Antigravity 2.11 sends no CSP on its own pages, but that is an implementation
 * detail rather than a promise. Stripping the header keeps injected styles and
 * plugin scripts working if it ever starts to, scoped strictly to loopback.
 */
export function relaxContentSecurityPolicy(session: Session): void {
  let reported = false;
  session.webRequest.onHeadersReceived((details, callback) => {
    if (!isHostOriginUrl(details.url)) return callback({});
    const headers = details.responseHeaders ?? {};
    const present = Object.keys(headers).filter((key) => {
      const low = key.toLowerCase();
      return low.startsWith("content-security-policy") || low === "x-frame-options";
    });
    for (const key of present) delete headers[key];
    if (!reported) {
      reported = true;
      logger.info(`First host response from ${details.url} (removed ${present.length} CSP header(s)).`);
    }
    callback({ responseHeaders: headers });
  });
}

/**
 * Trust loopback TLS connections (127.0.0.1 and localhost) used by Antigravity's
 * internal language server. This ensures main-process net.fetch calls in the
 * source interceptor never fail or reject with certificate verification errors.
 */
export function trustLoopbackCertificates(session: Session): void {
  session.setCertificateVerifyProc((request, callback) => {
    if (request.hostname === "127.0.0.1" || request.hostname === "localhost" || request.hostname === "::1" || request.hostname === "[::1]") {
      callback(0);
    } else {
      callback(-3);
    }
  });
}

/**
 * Antigravity ships its own Electron build, which may be older or newer than the
 * one this package is typed against, so both preload registration APIs are
 * probed at runtime rather than assumed.
 */
interface PreloadCapableSession {
  registerPreloadScript?: (script: { id: string; type: "frame"; filePath: string }) => void;
  setPreloads?: (paths: string[]) => void;
  getPreloads?: () => string[];
}

/**
 * Disables Chromium's built-in spellchecker across the entire Electron session so
 * Vietnamese/multilingual text in Antigravity's chat composer, settings, search,
 * and modals never shows red squiggly underlines.
 */
export function disableSpellChecker(session: Session): void {
  try {
    if (typeof session.setSpellCheckerEnabled === "function") {
      session.setSpellCheckerEnabled(false);
    }
  } catch (error) {
    logger.info(`session: could not disable spellchecker: ${String(error)}`);
  }
}

/**
 * Registers an additional preload rather than replacing the window's own, so
 * Antigravity's contextBridge APIs (electronUpdater, nativeStorage, and the
 * rest) keep working untouched.
 */
export function attachPreload(session: Session, preloadPath: string): string {
  const capable = session as unknown as PreloadCapableSession;
  if (typeof capable.registerPreloadScript === "function") {
    capable.registerPreloadScript({ id: "bettergravity", type: "frame", filePath: preloadPath });
    return "registerPreloadScript";
  }
  if (typeof capable.setPreloads === "function" && typeof capable.getPreloads === "function") {
    capable.setPreloads([...capable.getPreloads(), preloadPath]);
    return "setPreloads";
  }
  throw new Error("This Electron build exposes no way to register an additional preload.");
}
