import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { CodexAccount } from "../types/codex";

export const COOKIE_IMPORT_PROGRESS_EVENT = "codex-j2team-cookie-import-progress";

export type CookieImportItemStatus = "imported" | "expired" | "blocked" | "error";

export interface CookieImportError {
  kind: string;
  message: string;
}

export interface CookieImportItemResult {
  index: number;
  status: CookieImportItemStatus;
  email?: string | null;
  accountId?: string | null;
  planType?: string | null;
  savedCookiesDpapi: boolean;
  message: string;
}

export interface CookieImportProgressEvent {
  jobId: string;
  current: number;
  total: number;
  done: boolean;
  cancelled: boolean;
  item?: CookieImportItemResult | null;
}

export interface J2TeamBatchImportResult {
  jobId: string;
  total: number;
  importedCount: number;
  expiredCount: number;
  blockedCount: number;
  errorCount: number;
  cancelled: boolean;
  items: CookieImportItemResult[];
  importedAccounts: CodexAccount[];
}

export interface SavedCookieAccountMeta {
  accountId: string;
  email?: string | null;
  savedAt: number;
  cookieCount: number;
  dpapiSupported: boolean;
}

export function parseCookieImportError(raw: unknown): CookieImportError {
  const text =
    typeof raw === "string"
      ? raw
      : raw instanceof Error
        ? raw.message
        : String(raw ?? "Lỗi không xác định");
  try {
    const parsed = JSON.parse(text) as Partial<CookieImportError>;
    if (parsed && typeof parsed === "object" && typeof parsed.message === "string") {
      return {
        kind: parsed.kind || "error",
        message: parsed.message,
      };
    }
  } catch {
    // plain string
  }
  return { kind: "error", message: text };
}

export function importCodexJ2TeamCookies(params: {
  payload: string;
  proxyUrl?: string | null;
  saveCookiesDpapi: boolean;
}): Promise<J2TeamBatchImportResult> {
  return invoke("codex_import_j2team_cookies", {
    payload: params.payload,
    proxyUrl: params.proxyUrl?.trim() || null,
    saveCookiesDpapi: params.saveCookiesDpapi,
  });
}

export function cancelCodexJ2TeamCookieImport(jobId: string): Promise<void> {
  return invoke("codex_cancel_j2team_cookie_import", { jobId });
}

export function listSavedJ2TeamCookieAccounts(): Promise<SavedCookieAccountMeta[]> {
  return invoke("codex_list_saved_j2team_cookie_accounts");
}

export function refreshCodexFromSavedJ2TeamCookies(
  accountId: string,
  proxyUrl?: string | null,
): Promise<CookieImportItemResult> {
  return invoke("codex_refresh_from_saved_j2team_cookies", {
    accountId,
    proxyUrl: proxyUrl?.trim() || null,
  });
}

export function deleteSavedJ2TeamCookies(accountId: string): Promise<boolean> {
  return invoke("codex_delete_saved_j2team_cookies", { accountId });
}

export function listenJ2TeamCookieImportProgress(
  handler: (ev: CookieImportProgressEvent) => void,
): Promise<UnlistenFn> {
  return listen<CookieImportProgressEvent>(COOKIE_IMPORT_PROGRESS_EVENT, (ev) => {
    handler(ev.payload);
  });
}
