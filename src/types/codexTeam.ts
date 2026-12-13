export type TeamTokenSource = "codex_oauth" | "web_session";

export type TeamErrorCode =
  | "feature_disabled"
  | "mutations_disabled"
  | "mutations_locked_schema"
  | "account_not_found"
  | "not_team_account"
  | "workspace_mismatch"
  | "auth_expired"
  | "token_unsupported_needs_web_session"
  | "forbidden"
  | "not_found"
  | "bad_request"
  | "rate_limited"
  | "cloudflare_blocked"
  | "network_error"
  | "schema_violation"
  | "policy_denied"
  | "internal";

export interface TeamError {
  code: TeamErrorCode;
  message: string;
  httpStatus?: number | null;
  detailCode?: string | null;
}

export interface TeamProbeResult {
  ok: boolean;
  tokenSource: TeamTokenSource;
  workspaceId: string;
  role?: string | null;
  planType?: string | null;
  needsWebSession: boolean;
  errorCode?: TeamErrorCode | null;
  errorMessage?: string | null;
}

export interface WebSessionStartResult {
  ok: boolean;
  workspaceId: string;
  expiresAt?: number | null;
}

export interface TeamMutationCapabilities {
  canInvite: boolean;
  canChooseInviteRole: boolean;
  canChooseInviteSeat: boolean;
  canResendInvite: boolean;
  canCancelInvite: boolean;
  canAcceptRequests: boolean;
  canChangeRole: boolean;
  canChangeSeat: boolean;
  canRemoveMember: boolean;
  canBulkRemove: boolean;
  mutationsEnabledByConfig: boolean;
  mutationsLockedBySchema: boolean;
}

export interface SeatTypeCountsBreakdown {
  default: number;
  usage_based: number;
  automation: number;
  prolite: number;
}

export interface TeamSeatTypeCounts {
  maximum_seats?: number | null;
  seat_type_counts: SeatTypeCountsBreakdown;
}

export interface TeamOverview {
  workspaceId: string;
  tokenSource: TeamTokenSource;
  actorUserId?: string | null;
  actorEmail?: string | null;
  actorRole: string;
  planType?: string | null;
  seatCounts: TeamSeatTypeCounts;
  usedSeats: number;
  settings?: Record<string, unknown> | null;
  capabilities: TeamMutationCapabilities;
  adminPortalUrl: string;
}

export interface TeamMember {
  id: string;
  account_user_id?: string | null;
  email: string;
  name?: string | null;
  role: string;
  seat_type?: string | null;
  pending_seat_type?: string | null;
  reclaimable_seat_type?: string | null;
  is_trial?: boolean | null;
  trial_state?: unknown;
  is_scim_managed: boolean;
  is_tenant_managed: boolean;
  creation_source?: string | null;
  created_time?: string | null;
  deactivated_time?: string | null;
  verified_email?: boolean | null;
  credit_limits?: unknown;
  last_month_usage?: unknown;
}

export interface TeamUsersPage {
  items: TeamMember[];
  limit: number;
  offset: number;
  total?: number | null;
}

export interface TeamInvite {
  id: string;
  email_address: string;
  role: string;
  seat_type?: string | null;
  current_seat_type?: string | null;
  status?: string | null;
  account_user_id?: string | null;
  account_user_name?: string | null;
  current_is_trial?: boolean | null;
  created_time?: string | null;
}

export interface TeamInvitesPage {
  items: TeamInvite[];
  limit: number;
  offset: number;
  total?: number | null;
}

export interface InviteErroredEmail {
  email_address: string;
  error: string;
}

export interface InviteSubmissionSummary {
  invitedEmails: string[];
  alreadyMemberEmails: string[];
  erroredEmails: InviteErroredEmail[];
  invalidEmails: string[];
  duplicateCount: number;
  batchCount: number;
}

export interface BulkReceiptFailure {
  email_address: string;
  outcome: "failed" | "unknown" | string;
  reason: string;
}

export interface BulkMembershipReceipt {
  submission_id: string;
  operation: "invite" | "remove" | string;
  status: "queued" | "running" | "completed" | "failed" | string;
  submitted: number;
  succeeded: number;
  skipped: number;
  failed: number;
  unknown: number;
  pending: number;
  updated_at?: string | null;
  error_code?: string | null;
  next_offset?: number | null;
  failures: BulkReceiptFailure[];
}

export interface BulkTaskItem {
  id?: string | null;
  submission_id?: string | null;
  status?: string | null;
  created_time?: string | null;
  updated_at?: string | null;
  total?: number | null;
  submitted?: number | null;
  succeeded?: number | null;
  failed?: number | null;
  skipped?: number | null;
  pending?: number | null;
  actor_email?: string | null;
}

export interface BulkTasksPage {
  items: BulkTaskItem[];
  next_cursor?: string | null;
}

export interface MutationAck {
  ok: boolean;
  verified: boolean;
  message?: string | null;
}

export type EmailLiveStatus =
  | "live"
  | "die_not_found"
  | "die_disabled"
  | "die_no_mx"
  | "unknown";

export interface EmailCheckResult {
  email: string;
  status: EmailLiveStatus;
  reason: string;
  smtpCode?: number | null;
  enhancedCode?: string | null;
  mx?: string | null;
  checkedAt: string;
  fromCache: boolean;
}

export interface EmailCheckProgressEvent {
  accountId: string;
  jobId: string;
  current: number;
  total: number;
  done: boolean;
  cancelled: boolean;
  result?: EmailCheckResult | null;
}

export interface EmailCheckNetworkProbe {
  port25Reachable: boolean;
  viaSocks5: boolean;
  banner?: string | null;
  message: string;
}

export function isEmailDieStatus(status?: EmailLiveStatus | null): boolean {
  return (
    status === "die_not_found" ||
    status === "die_disabled" ||
    status === "die_no_mx"
  );
}

export function parseTeamError(raw: unknown): TeamError {
  const text =
    typeof raw === "string"
      ? raw
      : raw instanceof Error
        ? raw.message
        : String(raw ?? "Unknown error");
  try {
    const parsed = JSON.parse(text) as Partial<TeamError>;
    if (parsed && typeof parsed === "object" && typeof parsed.message === "string") {
      return {
        code: (parsed.code as TeamErrorCode) || "internal",
        message: parsed.message,
        httpStatus: parsed.httpStatus ?? null,
        detailCode: parsed.detailCode ?? null,
      };
    }
  } catch {
    // Plain error string
  }
  return {
    code: "internal",
    message: text,
  };
}
