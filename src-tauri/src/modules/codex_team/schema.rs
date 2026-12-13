use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::sync::LazyLock;

pub const MAX_EMAIL_LEN: usize = 512;
pub const MAX_BULK_FAILURES_PER_PAGE: usize = 100;
pub const MAX_BULK_NEXT_OFFSET: u64 = 1000;

static EMAIL_REGEX: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(r"^[^\s@]+@[^\s@]+\.[^\s@]+$").expect("valid static email regex")
});

static ERROR_CODE_REGEX: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(r"^[a-zA-Z0-9_]+$").expect("valid static error_code regex")
});

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TeamErrorCode {
    FeatureDisabled,
    MutationsDisabled,
    MutationsLockedSchema,
    AccountNotFound,
    NotTeamAccount,
    WorkspaceMismatch,
    AuthExpired,
    TokenUnsupportedNeedsWebSession,
    Forbidden,
    NotFound,
    BadRequest,
    RateLimited,
    CloudflareBlocked,
    NetworkError,
    SchemaViolation,
    PolicyDenied,
    Internal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamError {
    pub code: TeamErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub http_status: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail_code: Option<String>,
}

impl TeamError {
    pub fn new(code: TeamErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            http_status: None,
            detail_code: None,
        }
    }

    pub fn with_http(mut self, status: u16) -> Self {
        self.http_status = Some(status);
        self
    }

    pub fn with_detail(mut self, detail: Option<String>) -> Self {
        self.detail_code = detail;
        self
    }

    pub fn to_ipc_string(&self) -> String {
        serde_json::to_string(self).unwrap_or_else(|_| self.message.clone())
    }
}

impl From<TeamError> for String {
    fn from(value: TeamError) -> Self {
        value.to_ipc_string()
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TokenSource {
    CodexOauth,
    WebSession,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamProbeResult {
    pub ok: bool,
    pub token_source: TokenSource,
    pub workspace_id: String,
    pub role: Option<String>,
    pub plan_type: Option<String>,
    pub needs_web_session: bool,
    pub error_code: Option<TeamErrorCode>,
    pub error_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TeamMutationCapabilities {
    pub can_invite: bool,
    pub can_choose_invite_role: bool,
    pub can_choose_invite_seat: bool,
    pub can_resend_invite: bool,
    pub can_cancel_invite: bool,
    pub can_accept_requests: bool,
    pub can_change_role: bool,
    pub can_change_seat: bool,
    pub can_remove_member: bool,
    pub can_bulk_remove: bool,
    pub mutations_enabled_by_config: bool,
    pub mutations_locked_by_schema: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SeatTypeCountsBreakdown {
    #[serde(default)]
    pub default: u64,
    #[serde(default)]
    pub usage_based: u64,
    #[serde(default)]
    pub automation: u64,
    #[serde(default)]
    pub prolite: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct TeamSeatTypeCounts {
    #[serde(default)]
    pub maximum_seats: Option<u64>,
    #[serde(default)]
    pub seat_type_counts: SeatTypeCountsBreakdown,
}

impl TeamSeatTypeCounts {
    pub fn used_seats(&self) -> u64 {
        self.seat_type_counts
            .default
            .saturating_add(self.seat_type_counts.usage_based)
            .saturating_add(self.seat_type_counts.prolite)
            .saturating_add(self.seat_type_counts.automation)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamOverview {
    pub workspace_id: String,
    pub token_source: TokenSource,
    pub actor_user_id: Option<String>,
    pub actor_email: Option<String>,
    pub actor_role: String,
    pub plan_type: Option<String>,
    pub seat_counts: TeamSeatTypeCounts,
    pub used_seats: u64,
    pub settings: Option<serde_json::Value>,
    pub capabilities: TeamMutationCapabilities,
    pub admin_portal_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct TeamMember {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub account_user_id: Option<String>,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub role: String,
    #[serde(default)]
    pub seat_type: Option<String>,
    #[serde(default)]
    pub pending_seat_type: Option<String>,
    #[serde(default)]
    pub reclaimable_seat_type: Option<String>,
    #[serde(default)]
    pub is_trial: Option<bool>,
    #[serde(default)]
    pub trial_state: Option<serde_json::Value>,
    #[serde(default)]
    pub is_scim_managed: bool,
    #[serde(default)]
    pub is_tenant_managed: bool,
    #[serde(default)]
    pub creation_source: Option<String>,
    #[serde(default)]
    pub created_time: Option<String>,
    #[serde(default)]
    pub deactivated_time: Option<String>,
    #[serde(default)]
    pub verified_email: Option<bool>,
    #[serde(default)]
    pub credit_limits: Option<serde_json::Value>,
    #[serde(default, alias = "usage")]
    pub last_month_usage: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct TeamUsersPage {
    #[serde(default)]
    pub items: Vec<TeamMember>,
    #[serde(default)]
    pub limit: u64,
    #[serde(default)]
    pub offset: u64,
    #[serde(default)]
    pub total: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct TeamInvite {
    #[serde(default)]
    pub id: String,
    #[serde(default, alias = "email")]
    pub email_address: String,
    #[serde(default)]
    pub role: String,
    #[serde(default)]
    pub seat_type: Option<String>,
    #[serde(default)]
    pub current_seat_type: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub account_user_id: Option<String>,
    #[serde(default)]
    pub account_user_name: Option<String>,
    #[serde(default)]
    pub current_is_trial: Option<bool>,
    #[serde(default, alias = "created_at")]
    pub created_time: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct TeamInvitesPage {
    #[serde(default)]
    pub items: Vec<TeamInvite>,
    #[serde(default)]
    pub limit: u64,
    #[serde(default)]
    pub offset: u64,
    #[serde(default)]
    pub total: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct InviteErroredEmail {
    #[serde(default)]
    pub email_address: String,
    #[serde(default)]
    pub error: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct InviteBatchResponse {
    #[serde(default)]
    pub account_invites: Vec<serde_json::Value>,
    #[serde(default)]
    pub already_member_emails: Vec<String>,
    #[serde(default)]
    pub errored_emails: Vec<InviteErroredEmail>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct InviteSubmissionSummary {
    pub invited_emails: Vec<String>,
    pub already_member_emails: Vec<String>,
    pub errored_emails: Vec<InviteErroredEmail>,
    pub invalid_emails: Vec<String>,
    pub duplicate_count: usize,
    pub batch_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BulkReceiptFailure {
    #[serde(default)]
    pub email_address: String,
    #[serde(default)]
    pub outcome: String,
    #[serde(default)]
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BulkMembershipReceipt {
    pub submission_id: String,
    pub operation: String,
    pub status: String,
    pub submitted: u64,
    pub succeeded: u64,
    pub skipped: u64,
    pub failed: u64,
    pub unknown: u64,
    pub pending: u64,
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default)]
    pub error_code: Option<String>,
    #[serde(default)]
    pub next_offset: Option<u64>,
    #[serde(default)]
    pub failures: Vec<BulkReceiptFailure>,
}

impl BulkMembershipReceipt {
    /// Strict receipt invariant check matching official `workspace-bulk-membership-*.js`.
    pub fn validate(&self) -> Result<(), String> {
        if self.submission_id.trim().is_empty() {
            return Err("empty submission_id".to_string());
        }
        if !matches!(self.operation.as_str(), "invite" | "remove") {
            return Err(format!("invalid operation: {}", self.operation));
        }
        if !matches!(
            self.status.as_str(),
            "queued" | "running" | "completed" | "failed"
        ) {
            return Err(format!("invalid status: {}", self.status));
        }
        let sum = self
            .succeeded
            .checked_add(self.skipped)
            .and_then(|v| v.checked_add(self.failed))
            .and_then(|v| v.checked_add(self.unknown))
            .and_then(|v| v.checked_add(self.pending))
            .ok_or_else(|| "receipt counter overflow".to_string())?;
        if sum != self.submitted {
            return Err(format!(
                "receipt counter mismatch: {} != submitted {}",
                sum, self.submitted
            ));
        }
        if let Some(code) = self.error_code.as_deref() {
            if !code.is_empty() && !ERROR_CODE_REGEX.is_match(code) {
                return Err(format!("invalid error_code: {}", code));
            }
        }
        if let Some(offset) = self.next_offset {
            if offset > MAX_BULK_NEXT_OFFSET {
                return Err(format!("next_offset out of range: {}", offset));
            }
        }
        if self.failures.len() > MAX_BULK_FAILURES_PER_PAGE {
            return Err(format!(
                "failures exceeds {} items: {}",
                MAX_BULK_FAILURES_PER_PAGE,
                self.failures.len()
            ));
        }
        for failure in &self.failures {
            if !matches!(failure.outcome.as_str(), "failed" | "unknown") {
                return Err(format!("invalid failure outcome: {}", failure.outcome));
            }
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct BulkTaskItem {
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default)]
    pub submission_id: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub created_time: Option<String>,
    #[serde(default, alias = "updated_time")]
    pub updated_at: Option<String>,
    #[serde(default)]
    pub total: Option<u64>,
    #[serde(default)]
    pub submitted: Option<u64>,
    #[serde(default)]
    pub succeeded: Option<u64>,
    #[serde(default)]
    pub failed: Option<u64>,
    #[serde(default)]
    pub skipped: Option<u64>,
    #[serde(default)]
    pub pending: Option<u64>,
    #[serde(default)]
    pub actor_email: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct BulkTasksPage {
    #[serde(default)]
    pub items: Vec<BulkTaskItem>,
    #[serde(default)]
    pub next_cursor: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MutationAck {
    pub ok: bool,
    pub verified: bool,
    pub message: Option<String>,
}

/// Official invite batch sizing: `max(5, round(n / 10))`.
pub fn invite_batch_size(total_emails: usize) -> usize {
    let tenth = ((total_emails as f64) / 10.0).round() as usize;
    tenth.max(5)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NormalizedEmails {
    pub valid: Vec<String>,
    pub invalid: Vec<String>,
    pub duplicate_count: usize,
}

pub fn normalize_and_validate_emails(inputs: &[String]) -> NormalizedEmails {
    let mut seen = HashSet::new();
    let mut valid = Vec::new();
    let mut invalid = Vec::new();
    let mut duplicate_count = 0usize;

    for raw in inputs {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        if trimmed.len() > MAX_EMAIL_LEN || !EMAIL_REGEX.is_match(trimmed) {
            invalid.push(trimmed.to_string());
            continue;
        }
        let lower = trimmed.to_ascii_lowercase();
        if seen.insert(lower.clone()) {
            valid.push(lower);
        } else {
            duplicate_count += 1;
        }
    }

    NormalizedEmails {
        valid,
        invalid,
        duplicate_count,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_real_like_fixtures_tolerantly() {
        let users_json = include_str!("fixtures/users.json");
        let users: TeamUsersPage = serde_json::from_str(users_json).expect("users fixture");
        assert_eq!(users.items.len(), 2);
        assert_eq!(users.total, Some(2));
        assert_eq!(users.items[0].id, "user-owner001");
        assert_eq!(users.items[0].role, "account-owner");
        assert_eq!(users.items[1].verified_email, Some(false));

        let invites_json = include_str!("fixtures/invites.json");
        let invites: TeamInvitesPage =
            serde_json::from_str(invites_json).expect("invites fixture");
        assert_eq!(invites.items.len(), 1);
        assert_eq!(invites.items[0].email_address, "invitee@example.com");

        let seats_json = include_str!("fixtures/seat_type_counts.json");
        let seats: TeamSeatTypeCounts =
            serde_json::from_str(seats_json).expect("seat_type_counts fixture");
        assert_eq!(seats.maximum_seats, Some(10));
        assert_eq!(seats.used_seats(), 5);
    }

    #[test]
    fn parses_missing_and_extra_fields_without_error() {
        let minimal = r#"{"items":[{"id":"user-1","email":"a@b.com","extra_new_field":123}],"unknown_root":true}"#;
        let parsed: TeamUsersPage = serde_json::from_str(minimal).expect("tolerant parse");
        assert_eq!(parsed.items.len(), 1);
        assert_eq!(parsed.items[0].id, "user-1");
        assert!(!parsed.items[0].is_scim_managed);
    }

    #[test]
    fn bulk_receipt_invariants_enforced() {
        let valid = BulkMembershipReceipt {
            submission_id: "11111111-1111-4111-8111-111111111111".into(),
            operation: "remove".into(),
            status: "completed".into(),
            submitted: 5,
            succeeded: 3,
            skipped: 1,
            failed: 1,
            unknown: 0,
            pending: 0,
            updated_at: Some("2026-12-12T00:00:00Z".into()),
            error_code: None,
            next_offset: None,
            failures: vec![BulkReceiptFailure {
                email_address: "x@example.com".into(),
                outcome: "failed".into(),
                reason: "not_found".into(),
            }],
        };
        assert!(valid.validate().is_ok());

        let mut bad_sum = valid.clone();
        bad_sum.pending = 1;
        assert!(bad_sum.validate().is_err());

        let mut bad_op = valid.clone();
        bad_op.operation = "delete_all".into();
        assert!(bad_op.validate().is_err());

        let mut bad_offset = valid.clone();
        bad_offset.next_offset = Some(1001);
        assert!(bad_offset.validate().is_err());

        let mut bad_error_code = valid.clone();
        bad_error_code.error_code = Some("bad-code!".into());
        assert!(bad_error_code.validate().is_err());

        let mut too_many_failures = valid;
        too_many_failures.failures = (0..101)
            .map(|i| BulkReceiptFailure {
                email_address: format!("u{i}@example.com"),
                outcome: "failed".into(),
                reason: "err".into(),
            })
            .collect();
        assert!(too_many_failures.validate().is_err());
    }

    #[test]
    fn invite_batch_size_matches_official_formula() {
        assert_eq!(invite_batch_size(1), 5);
        assert_eq!(invite_batch_size(5), 5);
        assert_eq!(invite_batch_size(50), 5);
        assert_eq!(invite_batch_size(55), 6);
        assert_eq!(invite_batch_size(100), 10);
        assert_eq!(invite_batch_size(250), 25);
    }

    #[test]
    fn normalizes_dedups_and_validates_emails() {
        let res = normalize_and_validate_emails(&[
            " Alice@Example.com ".into(),
            "alice@example.com".into(),
            "bad-email".into(),
            format!("{}@example.com", "a".repeat(505)),
            "bob@test.org".into(),
        ]);
        assert_eq!(res.valid, vec!["alice@example.com", "bob@test.org"]);
        assert_eq!(res.invalid.len(), 2);
        assert_eq!(res.duplicate_count, 1);
    }
}
