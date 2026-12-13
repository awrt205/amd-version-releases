import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export type SupportedCookiePlatform =
  | "cursor"
  | "claude"
  | "muse"
  | "antigravity"
  | "antigravity_ide"
  | "gemini"
  | "github_copilot"
  | "windsurf"
  | "kiro"
  | "trae"
  | "zed"
  | "qoder"
  | "codebuddy"
  | "codebuddy_cn"
  | "workbuddy"
  | "workbuddy_ai"
  | "minimaxcode"
  | "grok"
  | "zcode";

export interface PlatformCookieSupportInfo {
  platform: string;
  label: string;
  supported: boolean;
  dpapiSupported: boolean;
  reason: string | null;
  site: string | null;
  requiredCookie: string | null;
  recommendedTab: string;
}

export type PlatformCookieItemStatus =
  | "imported"
  | "expired"
  | "blocked"
  | "error";

export interface PlatformCookieImportItemResult {
  index: number;
  status: PlatformCookieItemStatus;
  email: string | null;
  accountId: string | null;
  planType: string | null;
  savedCookiesDpapi: boolean;
  message: string;
}

export interface PlatformCookieBatchResult {
  platform: string;
  jobId: string;
  total: number;
  importedCount: number;
  expiredCount: number;
  blockedCount: number;
  errorCount: number;
  cancelled: boolean;
  items: PlatformCookieImportItemResult[];
}

export interface PlatformCookieProgressEvent {
  platform: string;
  jobId: string;
  current: number;
  total: number;
  done: boolean;
  cancelled: boolean;
  item: PlatformCookieImportItemResult | null;
}

export interface PlatformSavedCookieMeta {
  accountId: string;
  email: string | null;
  savedAt: number;
  cookieCount: number;
}

export const PLATFORM_COOKIE_IMPORT_PROGRESS_EVENT =
  "platform-j2team-cookie-import-progress";

export function parsePlatformCookieError(err: unknown): {
  code: string;
  message: string;
} {
  const raw =
    typeof err === "string"
      ? err.trim()
      : err instanceof Error
        ? err.message.trim()
        : String(err ?? "").trim();

  if (raw.startsWith("{") && raw.endsWith("}")) {
    try {
      const parsed = JSON.parse(raw) as {
        kind?: unknown;
        code?: unknown;
        message?: unknown;
      };
      if (parsed && typeof parsed === "object" && typeof parsed.message === "string") {
        const code =
          typeof parsed.kind === "string"
            ? parsed.kind
            : typeof parsed.code === "string"
              ? parsed.code
              : "error";
        return { code, message: parsed.message };
      }
    } catch {
      // Fallback sang phân tách bằng '|' hoặc chuỗi thô
    }
  }

  const sep = raw.indexOf("|");
  if (sep > 0) {
    return {
      code: raw.slice(0, sep).trim(),
      message: raw.slice(sep + 1).trim(),
    };
  }
  return { code: "unknown", message: raw || "Lỗi không xác định." };
}

export async function getPlatformCookieSupport(
  platform: SupportedCookiePlatform,
): Promise<PlatformCookieSupportInfo> {
  return invoke<PlatformCookieSupportInfo>("platform_cookie_support", {
    platform,
  });
}

export async function importPlatformJ2TeamCookies(params: {
  platform: SupportedCookiePlatform;
  payload: string;
  saveCookiesDpapi?: boolean;
}): Promise<PlatformCookieBatchResult> {
  return invoke<PlatformCookieBatchResult>("platform_import_j2team_cookies", {
    platform: params.platform,
    payload: params.payload,
    saveCookiesDpapi: params.saveCookiesDpapi ?? false,
  });
}

export async function cancelPlatformJ2TeamCookieImport(
  jobId: string,
): Promise<void> {
  return invoke<void>("platform_cancel_j2team_cookie_import", { jobId });
}

export async function listPlatformSavedJ2TeamCookies(
  platform: SupportedCookiePlatform,
): Promise<PlatformSavedCookieMeta[]> {
  return invoke<PlatformSavedCookieMeta[]>(
    "platform_list_saved_j2team_cookie_accounts",
    { platform },
  );
}

export async function refreshPlatformFromSavedJ2TeamCookies(
  platform: SupportedCookiePlatform,
  accountId: string,
): Promise<PlatformCookieImportItemResult> {
  return invoke<PlatformCookieImportItemResult>(
    "platform_refresh_from_saved_j2team_cookies",
    { platform, accountId },
  );
}

export async function deletePlatformSavedJ2TeamCookies(
  platform: SupportedCookiePlatform,
  accountId: string,
): Promise<boolean> {
  return invoke<boolean>("platform_delete_saved_j2team_cookies", {
    platform,
    accountId,
  });
}

export async function listenPlatformJ2TeamCookieProgress(
  handler: (event: PlatformCookieProgressEvent) => void,
): Promise<UnlistenFn> {
  return listen<PlatformCookieProgressEvent>(
    PLATFORM_COOKIE_IMPORT_PROGRESS_EVENT,
    (event) => handler(event.payload),
  );
}
