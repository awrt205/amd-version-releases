import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { save } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import type {
  BulkMembershipReceipt,
  BulkTasksPage,
  EmailCheckNetworkProbe,
  EmailCheckProgressEvent,
  EmailCheckResult,
  InviteSubmissionSummary,
  MutationAck,
  TeamInvitesPage,
  TeamOverview,
  TeamProbeResult,
  TeamUsersPage,
  WebSessionStartResult,
} from "../types/codexTeam";

export const EMAIL_CHECK_PROGRESS_EVENT = "codex-team-email-check-progress";

export function probeCodexTeam(accountId: string): Promise<TeamProbeResult> {
  return invoke("codex_team_probe", { accountId });
}

export function startCodexTeamWebSession(accountId: string): Promise<WebSessionStartResult> {
  return invoke("codex_team_start_web_session", { accountId });
}

export function clearCodexTeamWebSession(accountId: string): Promise<void> {
  return invoke("codex_team_clear_web_session", { accountId });
}

export function clearCodexTeamCache(accountId: string): Promise<void> {
  return invoke("codex_team_clear_cache", { accountId });
}

export function fetchCodexTeamOverview(accountId: string): Promise<TeamOverview> {
  return invoke("codex_team_overview", { accountId });
}

export function fetchCodexTeamMembers(params: {
  accountId: string;
  offset: number;
  limit: number;
  query: string;
  role?: string | null;
  seatType?: string | null;
  forceRefresh?: boolean;
}): Promise<TeamUsersPage> {
  return invoke("codex_team_list_members", {
    accountId: params.accountId,
    offset: params.offset,
    limit: params.limit,
    query: params.query,
    role: params.role ?? null,
    seatType: params.seatType ?? null,
    forceRefresh: params.forceRefresh ?? false,
  });
}

export function fetchCodexTeamInvites(params: {
  accountId: string;
  offset: number;
  limit: number;
  query: string;
  forceRefresh?: boolean;
}): Promise<TeamInvitesPage> {
  return invoke("codex_team_list_invites", {
    accountId: params.accountId,
    offset: params.offset,
    limit: params.limit,
    query: params.query,
    forceRefresh: params.forceRefresh ?? false,
  });
}

export function fetchCodexTeamJoinRequests(params: {
  accountId: string;
  offset: number;
  limit: number;
  query: string;
  forceRefresh?: boolean;
}): Promise<TeamInvitesPage> {
  return invoke("codex_team_list_join_requests", {
    accountId: params.accountId,
    offset: params.offset,
    limit: params.limit,
    query: params.query,
    forceRefresh: params.forceRefresh ?? false,
  });
}

export function inviteCodexTeamMembers(params: {
  accountId: string;
  emails: string[];
  role: string;
  seatType?: string | null;
}): Promise<InviteSubmissionSummary> {
  return invoke("codex_team_invite", {
    accountId: params.accountId,
    emails: params.emails,
    role: params.role,
    seatType: params.seatType ?? null,
  });
}

export function resendCodexTeamInvite(
  accountId: string,
  inviteId: string,
): Promise<MutationAck> {
  return invoke("codex_team_resend_invite", { accountId, inviteId });
}

export function cancelCodexTeamInvite(
  accountId: string,
  email: string,
): Promise<MutationAck> {
  return invoke("codex_team_cancel_invite", { accountId, email });
}

export function acceptCodexTeamRequest(
  accountId: string,
  inviteId: string,
  seatType?: string | null,
): Promise<MutationAck> {
  return invoke("codex_team_accept_request", {
    accountId,
    inviteId,
    seatType: seatType ?? null,
  });
}

export function acceptAllCodexTeamRequests(accountId: string): Promise<MutationAck> {
  return invoke("codex_team_accept_all_requests", { accountId });
}

export function changeCodexTeamRole(
  accountId: string,
  userId: string,
  role: string,
): Promise<MutationAck> {
  return invoke("codex_team_change_role", { accountId, userId, role });
}

export function changeCodexTeamSeat(
  accountId: string,
  userId: string,
  seatType: string,
): Promise<MutationAck> {
  return invoke("codex_team_change_seat", { accountId, userId, seatType });
}

export function removeCodexTeamMember(
  accountId: string,
  userId: string,
): Promise<MutationAck> {
  return invoke("codex_team_remove_member", { accountId, userId });
}

export function bulkRemoveCodexTeamMembers(
  accountId: string,
  emails: string[],
): Promise<BulkMembershipReceipt> {
  return invoke("codex_team_bulk_remove", { accountId, emails });
}

export function fetchCodexTeamBulkStatus(
  accountId: string,
  submissionId: string,
  offset: number,
): Promise<BulkMembershipReceipt> {
  return invoke("codex_team_bulk_status", { accountId, submissionId, offset });
}

export function fetchCodexTeamTasks(
  accountId: string,
  kind: "invite" | "remove",
  cursor?: string | null,
): Promise<BulkTasksPage> {
  return invoke("codex_team_tasks", {
    accountId,
    kind,
    cursor: cursor ?? null,
  });
}

export function checkCodexTeamEmails(
  accountId: string,
  emails: string[],
  forceRefresh = false,
): Promise<EmailCheckResult[]> {
  return invoke("codex_team_check_emails", { accountId, emails, forceRefresh });
}

export function cancelCodexTeamEmailCheck(accountId: string): Promise<void> {
  return invoke("codex_team_cancel_email_check", { accountId });
}

export function probeCodexTeamEmailNetwork(
  accountId?: string | null,
): Promise<EmailCheckNetworkProbe> {
  return invoke("codex_team_email_check_network", {
    accountId: accountId ?? null,
  });
}

export function listenCodexTeamEmailProgress(
  handler: (event: EmailCheckProgressEvent) => void,
): Promise<UnlistenFn> {
  return listen<EmailCheckProgressEvent>(EMAIL_CHECK_PROGRESS_EVENT, (ev) => {
    handler(ev.payload);
  });
}

function escapeCsvCell(value: unknown): string {
  const s = value == null ? "" : String(value);
  if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function exportCodexTeamCsv(
  defaultFileName: string,
  headers: string[],
  rows: unknown[][],
): Promise<string | null> {
  const path = await save({
    defaultPath: defaultFileName,
    filters: [{ name: "CSV", extensions: ["csv"] }],
  });
  if (!path) return null;
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  // UTF-8 BOM so Excel opens Vietnamese text cleanly
  await writeTextFile(path, `\uFEFF${lines.join("\r\n")}`);
  return path;
}
