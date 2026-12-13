use super::audit;
use super::client::{self, SpecialHeader};
use super::policy::{self, PolicyContext, TeamOperation, TeamRole};
use super::schema::{
    invite_batch_size, normalize_and_validate_emails, BulkMembershipReceipt, BulkTasksPage,
    InviteBatchResponse, InviteErroredEmail, InviteSubmissionSummary, MutationAck, TeamError,
    TeamErrorCode, TeamInvitesPage, TeamMember, TeamOverview, TeamProbeResult, TeamSeatTypeCounts,
    TeamUsersPage, TokenSource,
};
use super::token;
use crate::modules::{codex_quota, logger, remote_config};
use reqwest::Method;
use serde_json::json;
use std::time::Duration;

const POST_WRITE_POLL_DELAYS_MS: [u64; 6] = [0, 500, 1500, 3000, 5000, 10000];

async fn ensure_feature_enabled() -> Result<remote_config::RemoteCodexTeamManagementConfig, TeamError> {
    let cfg = remote_config::codex_team_management_policy().await;
    if !cfg.enabled {
        return Err(TeamError::new(
            TeamErrorCode::FeatureDisabled,
            "Tính năng quản lý thành viên Team đang tạm tắt bởi cấu hình từ xa (remote-config).",
        ));
    }
    Ok(cfg)
}

fn parse_json_tolerant<T: serde::de::DeserializeOwned>(
    account_id: &str,
    body: &str,
    label: &str,
    lock_on_error: bool,
) -> Result<T, TeamError> {
    serde_json::from_str::<T>(body).map_err(|e| {
        let msg = format!("Phản hồi {} không khớp schema dự kiến: {}", label, e);
        if lock_on_error {
            super::lock_mutations_for_schema(account_id, &msg);
        }
        TeamError::new(TeamErrorCode::SchemaViolation, msg)
    })
}

fn extract_actor_role_and_plan_from_check(
    payload: &serde_json::Value,
    workspace_id: &str,
) -> (Option<String>, Option<String>) {
    let records = codex_quota::collect_subscription_account_records(payload);
    for rec in &records {
        let Some((account_rec, entitlement)) = codex_quota::account_check_record_parts(rec) else {
            continue;
        };
        let rec_ws = account_rec
            .get("account_id")
            .or_else(|| account_rec.get("id"))
            .and_then(|v| v.as_str())
            .or(rec.key.as_deref());
        if rec_ws != Some(workspace_id) {
            continue;
        }
        let role = account_rec
            .get("account_user_role")
            .or_else(|| account_rec.get("role"))
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .or_else(|| {
                rec.node
                    .get("account_user_role")
                    .or_else(|| rec.node.get("role"))
                    .and_then(|v| v.as_str())
                    .map(str::to_string)
            });
        let plan = entitlement
            .and_then(|e| e.get("subscription_plan").and_then(|v| v.as_str()))
            .or_else(|| account_rec.get("plan_type").and_then(|v| v.as_str()))
            .map(str::to_string);
        return (role, plan);
    }
    (None, None)
}

async fn fetch_r5_role_and_plan(
    account_id: &str,
    workspace_id: &str,
) -> (Option<String>, Option<String>) {
    match client::send_request(
        account_id,
        Method::GET,
        "/accounts/check/v4-2023-04-27",
        None,
        None,
        false,
    )
    .await
    {
        Ok(resp) => {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&resp.body) {
                return extract_actor_role_and_plan_from_check(&val, workspace_id);
            }
            (None, None)
        }
        Err(_) => (None, None),
    }
}

async fn resolve_actor_role_from_directory(
    account_id: &str,
    workspace_id: &str,
    actor_user_id: Option<&str>,
    actor_email: Option<&str>,
) -> Option<String> {
    let query = actor_email.unwrap_or("");
    let encoded_query = urlencoding::encode(query);
    let path = format!(
        "/accounts/{}/users?offset=0&limit=10&query={}&include_total=false",
        urlencoding::encode(workspace_id),
        encoded_query
    );
    let resp = client::send_request(account_id, Method::GET, &path, None, None, false)
        .await
        .ok()?;
    let page: TeamUsersPage = serde_json::from_str(&resp.body).ok()?;
    for item in page.items {
        if actor_user_id.is_some_and(|uid| !uid.is_empty() && item.id == uid)
            || actor_email
                .is_some_and(|em| !em.is_empty() && item.email.eq_ignore_ascii_case(em))
        {
            if !item.role.trim().is_empty() {
                return Some(item.role);
            }
        }
    }
    None
}

async fn build_policy_context_for_account(
    account_id: &str,
) -> Result<(token::ResolvedTeamToken, String, remote_config::RemoteCodexTeamManagementConfig), TeamError> {
    let cfg = ensure_feature_enabled().await?;
    let resolved = token::resolve_token(account_id).await?;
    let (r5_role, _r5_plan) = fetch_r5_role_and_plan(account_id, &resolved.workspace_id).await;
    let role = match r5_role {
        Some(r) if !r.trim().is_empty() => r,
        _ => resolve_actor_role_from_directory(
            account_id,
            &resolved.workspace_id,
            resolved.actor_user_id.as_deref(),
            resolved.actor_email.as_deref(),
        )
        .await
        .unwrap_or_else(|| "standard-user".to_string()),
    };
    Ok((resolved, role, cfg))
}

async fn count_workspace_owners(account_id: &str, workspace_id: &str) -> Result<u64, TeamError> {
    let path = format!(
        "/accounts/{}/users?offset=0&limit=1&query=&role=account-owner&include_total=true",
        urlencoding::encode(workspace_id)
    );
    let resp = client::send_request(account_id, Method::GET, &path, None, None, false).await?;
    let page: TeamUsersPage = parse_json_tolerant(account_id, &resp.body, "owner_count", true)?;
    Ok(page.total.unwrap_or(page.items.len() as u64))
}

async fn find_member_by_id(
    account_id: &str,
    workspace_id: &str,
    user_id: &str,
) -> Result<Option<TeamMember>, TeamError> {
    let path = format!(
        "/accounts/{}/users?offset=0&limit=10&query=&selected_ids={}&include_total=false",
        urlencoding::encode(workspace_id),
        urlencoding::encode(user_id)
    );
    let resp = client::send_request(account_id, Method::GET, &path, None, None, false).await?;
    let page: TeamUsersPage = parse_json_tolerant(account_id, &resp.body, "member_lookup", false)?;
    Ok(page.items.into_iter().find(|m| m.id == user_id))
}

async fn find_member_by_email(
    account_id: &str,
    workspace_id: &str,
    email: &str,
) -> Result<Option<TeamMember>, TeamError> {
    let path = format!(
        "/accounts/{}/users?offset=0&limit=25&query={}&include_total=false",
        urlencoding::encode(workspace_id),
        urlencoding::encode(email)
    );
    let resp = client::send_request(account_id, Method::GET, &path, None, None, false).await?;
    let page: TeamUsersPage = parse_json_tolerant(account_id, &resp.body, "email_lookup", false)?;
    Ok(page
        .items
        .into_iter()
        .find(|m| m.email.eq_ignore_ascii_case(email)))
}

/// T0: read-only probe (`GET /accounts/{id}/users?limit=1&offset=0&query=`) to determine
/// whether the Codex OAuth token is accepted or Option B (RAM web session) is needed.
pub async fn probe(account_id: &str) -> Result<TeamProbeResult, TeamError> {
    ensure_feature_enabled().await?;
    let resolved = token::resolve_token(account_id).await?;
    let ws = resolved.workspace_id.clone();
    let path = format!(
        "/accounts/{}/users?limit=1&offset=0&query=",
        urlencoding::encode(&ws)
    );
    let (r5_role, r5_plan) = fetch_r5_role_and_plan(account_id, &ws).await;
    let plan_type = r5_plan.or_else(|| resolved.account.plan_type.clone());

    match client::send_request(account_id, Method::GET, &path, None, None, false).await {
        Ok(resp) => {
            let role = match r5_role {
                Some(r) if !r.trim().is_empty() => Some(r),
                _ => {
                    resolve_actor_role_from_directory(
                        account_id,
                        &ws,
                        resolved.actor_user_id.as_deref(),
                        resolved.actor_email.as_deref(),
                    )
                    .await
                }
            };
            Ok(TeamProbeResult {
                ok: true,
                token_source: resp.token_source,
                workspace_id: ws,
                role,
                plan_type,
                needs_web_session: false,
                error_code: None,
                error_message: None,
            })
        }
        Err(err) => {
            let needs_web = resolved.token_source == TokenSource::CodexOauth
                && matches!(
                    err.code,
                    TeamErrorCode::AuthExpired | TeamErrorCode::Forbidden
                );
            Ok(TeamProbeResult {
                ok: false,
                token_source: resolved.token_source,
                workspace_id: ws,
                role: r5_role,
                plan_type,
                needs_web_session: needs_web,
                error_code: Some(if needs_web {
                    TeamErrorCode::TokenUnsupportedNeedsWebSession
                } else {
                    err.code
                }),
                error_message: Some(if needs_web {
                    "Token OAuth Codex không được endpoint quản trị Team chấp nhận (401/403). Hãy bấm 'Đăng nhập phiên Web Team (RAM)' để tiếp tục."
                        .to_string()
                } else {
                    err.message
                }),
            })
        }
    }
}

/// R5 + R3 + R4 overview used to populate header seat counter and capability buttons.
pub async fn overview(account_id: &str) -> Result<TeamOverview, TeamError> {
    let (resolved, actor_role_str, cfg) = build_policy_context_for_account(account_id).await?;
    let ws = resolved.workspace_id.clone();

    let seats_path = format!(
        "/accounts/{}/users/seat_type_counts",
        urlencoding::encode(&ws)
    );
    let settings_path = format!(
        "/accounts/{}/settings?include_workspace_discovery=true&expose_auto_join_pending_requests=true&include_admin_preview_dates=true",
        urlencoding::encode(&ws)
    );

    let (seats_res, settings_res, r5_meta) = tokio::join!(
        client::send_request(account_id, Method::GET, &seats_path, None, None, false),
        client::send_request(account_id, Method::GET, &settings_path, None, None, false),
        fetch_r5_role_and_plan(account_id, &ws)
    );

    let seat_counts = match seats_res {
        Ok(resp) => parse_json_tolerant::<TeamSeatTypeCounts>(
            account_id,
            &resp.body,
            "seat_type_counts",
            false,
        )
        .unwrap_or_default(),
        Err(err) => {
            logger::log_warn(&format!(
                "[CodexTeam] seat_type_counts failed: {}",
                err.message
            ));
            TeamSeatTypeCounts::default()
        }
    };

    let settings = settings_res
        .ok()
        .and_then(|resp| serde_json::from_str::<serde_json::Value>(&resp.body).ok());

    let locked = super::is_mutations_locked_by_schema(account_id);
    let policy_ctx = PolicyContext {
        actor_role: TeamRole::parse(&actor_role_str),
        actor_user_id: resolved.actor_user_id.as_deref(),
        mutations_enabled_by_config: cfg.mutations_enabled,
        mutations_locked_by_schema: locked,
    };
    let capabilities = policy::build_capabilities(&policy_ctx);
    let used_seats = seat_counts.used_seats();

    Ok(TeamOverview {
        admin_portal_url: format!("https://admin.openai.com/workspace/{}/members", ws),
        workspace_id: ws,
        token_source: resolved.token_source,
        actor_user_id: resolved.actor_user_id,
        actor_email: resolved.actor_email,
        actor_role: actor_role_str,
        plan_type: r5_meta.1.or(resolved.account.plan_type),
        seat_counts,
        used_seats,
        settings,
        capabilities,
    })
}

/// R1: List workspace members with full fields (`include_total=true`, `include_last_month_usage=true`).
pub async fn list_members(
    account_id: &str,
    offset: u64,
    limit: u64,
    query: &str,
    role: Option<&str>,
    seat_type: Option<&str>,
    force_refresh: bool,
) -> Result<TeamUsersPage, TeamError> {
    ensure_feature_enabled().await?;
    let resolved = token::resolve_token(account_id).await?;
    let limit = limit.clamp(1, 100);
    let cache_key = format!(
        "members:{}:{}:{}:{}:{}",
        offset,
        limit,
        query.trim(),
        role.unwrap_or(""),
        seat_type.unwrap_or("")
    );

    if !force_refresh {
        if let Some(cached) = super::cache_get(account_id, &cache_key) {
            if let Ok(page) = serde_json::from_str::<TeamUsersPage>(&cached) {
                return Ok(page);
            }
        }
    }

    let mut path = format!(
        "/accounts/{}/users?offset={}&limit={}&query={}&include_total=true&include_last_month_usage=true&include_profile_usernames=true",
        urlencoding::encode(&resolved.workspace_id),
        offset,
        limit,
        urlencoding::encode(query.trim())
    );
    if let Some(r) = role.map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
        path.push_str(&format!("&role={}", urlencoding::encode(r)));
    }
    if let Some(s) = seat_type
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "all")
    {
        path.push_str(&format!("&seat_type={}", urlencoding::encode(s)));
    }

    let resp = client::send_request(account_id, Method::GET, &path, None, None, false).await?;
    let page: TeamUsersPage = parse_json_tolerant(account_id, &resp.body, "users", true)?;
    super::cache_put(account_id, cache_key, resp.body);
    Ok(page)
}

/// R2 (invites tab): `include_pending=true&include_requests=false`.
pub async fn list_invites(
    account_id: &str,
    offset: u64,
    limit: u64,
    query: &str,
    force_refresh: bool,
) -> Result<TeamInvitesPage, TeamError> {
    ensure_feature_enabled().await?;
    let resolved = token::resolve_token(account_id).await?;
    let limit = limit.clamp(1, 100);
    let cache_key = format!("invites:{}:{}:{}", offset, limit, query.trim());

    if !force_refresh {
        if let Some(cached) = super::cache_get(account_id, &cache_key) {
            if let Ok(page) = serde_json::from_str::<TeamInvitesPage>(&cached) {
                return Ok(page);
            }
        }
    }

    let path = format!(
        "/accounts/{}/invites?include_pending=true&include_requests=false&offset={}&limit={}&query={}",
        urlencoding::encode(&resolved.workspace_id),
        offset,
        limit,
        urlencoding::encode(query.trim())
    );
    let resp = client::send_request(account_id, Method::GET, &path, None, None, false).await?;
    let page: TeamInvitesPage = parse_json_tolerant(account_id, &resp.body, "invites", true)?;
    super::cache_put(account_id, cache_key, resp.body);
    Ok(page)
}

/// R2 (join requests tab): `include_pending=false&include_requests=true&request_type=join`.
pub async fn list_join_requests(
    account_id: &str,
    offset: u64,
    limit: u64,
    query: &str,
    force_refresh: bool,
) -> Result<TeamInvitesPage, TeamError> {
    ensure_feature_enabled().await?;
    let resolved = token::resolve_token(account_id).await?;
    let limit = limit.clamp(1, 100);
    let cache_key = format!("requests:{}:{}:{}", offset, limit, query.trim());

    if !force_refresh {
        if let Some(cached) = super::cache_get(account_id, &cache_key) {
            if let Ok(page) = serde_json::from_str::<TeamInvitesPage>(&cached) {
                return Ok(page);
            }
        }
    }

    let path = format!(
        "/accounts/{}/invites?include_pending=false&include_requests=true&request_type=join&offset={}&limit={}&query={}",
        urlencoding::encode(&resolved.workspace_id),
        offset,
        limit,
        urlencoding::encode(query.trim())
    );
    let resp = client::send_request(account_id, Method::GET, &path, None, None, false).await?;
    let page: TeamInvitesPage =
        parse_json_tolerant(account_id, &resp.body, "join_requests", true)?;
    super::cache_put(account_id, cache_key, resp.body);
    Ok(page)
}

/// W1: Invite members in batches of `max(5, round(n/10))`.
/// Never sends `purchase_seats_if_needed` or `admin_invite_seat_price`.
pub async fn invite(
    account_id: &str,
    emails: Vec<String>,
    role: String,
    seat_type: Option<String>,
) -> Result<InviteSubmissionSummary, TeamError> {
    let (resolved, actor_role_str, cfg) = build_policy_context_for_account(account_id).await?;
    let policy_ctx = PolicyContext {
        actor_role: TeamRole::parse(&actor_role_str),
        actor_user_id: resolved.actor_user_id.as_deref(),
        mutations_enabled_by_config: cfg.mutations_enabled,
        mutations_locked_by_schema: super::is_mutations_locked_by_schema(account_id),
    };
    let sanitized = policy::validate_invite(&policy_ctx, &role, seat_type.as_deref())?;

    let normalized = normalize_and_validate_emails(&emails);
    if normalized.valid.is_empty() {
        return Err(TeamError::new(
            TeamErrorCode::BadRequest,
            "Không có địa chỉ email hợp lệ nào để gửi lời mời.",
        ));
    }

    let chunk_size = invite_batch_size(normalized.valid.len());
    let path = format!(
        "/accounts/{}/invites",
        urlencoding::encode(&resolved.workspace_id)
    );

    let mut summary = InviteSubmissionSummary {
        invalid_emails: normalized.invalid,
        duplicate_count: normalized.duplicate_count,
        ..Default::default()
    };

    for chunk in normalized.valid.chunks(chunk_size) {
        summary.batch_count += 1;
        let mut body_map = serde_json::Map::new();
        body_map.insert("email_addresses".into(), json!(chunk));
        body_map.insert("role".into(), json!(sanitized.role));
        if let Some(ref seat) = sanitized.seat_type {
            body_map.insert("seat_type".into(), json!(seat));
        }
        body_map.insert("resend_emails".into(), json!(true));
        let body = serde_json::Value::Object(body_map);

        match client::send_request(account_id, Method::POST, &path, Some(&body), None, true).await {
            Ok(resp) => {
                audit::log_mutation(
                    account_id,
                    "invite_batch",
                    &format!("count={}", chunk.len()),
                    "ok",
                    Some(resp.status.as_u16()),
                );
                let batch: InviteBatchResponse =
                    parse_json_tolerant(account_id, &resp.body, "invite_response", true)?;
                for item in &batch.account_invites {
                    if let Some(em) = item
                        .get("email_address")
                        .or_else(|| item.get("email"))
                        .and_then(|v| v.as_str())
                    {
                        summary.invited_emails.push(em.to_string());
                    }
                }
                summary
                    .already_member_emails
                    .extend(batch.already_member_emails);
                summary.errored_emails.extend(batch.errored_emails);
            }
            Err(err) => {
                audit::log_mutation(
                    account_id,
                    "invite_batch",
                    &format!("count={}", chunk.len()),
                    "error",
                    err.http_status,
                );
                if summary.batch_count == 1 {
                    return Err(err);
                }
                for email in chunk {
                    summary.errored_emails.push(InviteErroredEmail {
                        email_address: email.clone(),
                        error: err.message.clone(),
                    });
                }
            }
        }
    }

    super::clear_account_cache(account_id);
    Ok(summary)
}

/// W2: Resend a pending invite (`X-OpenAI-Workspace-Invite-Surface: admin_console_members`, no body).
pub async fn resend_invite(account_id: &str, invite_id: &str) -> Result<MutationAck, TeamError> {
    let invite_id = invite_id.trim();
    if invite_id.is_empty() {
        return Err(TeamError::new(TeamErrorCode::BadRequest, "Thiếu invite_id."));
    }
    let (resolved, actor_role_str, cfg) = build_policy_context_for_account(account_id).await?;
    let policy_ctx = PolicyContext {
        actor_role: TeamRole::parse(&actor_role_str),
        actor_user_id: resolved.actor_user_id.as_deref(),
        mutations_enabled_by_config: cfg.mutations_enabled,
        mutations_locked_by_schema: super::is_mutations_locked_by_schema(account_id),
    };
    policy::validate_invite_action(&policy_ctx, TeamOperation::ResendInvite)?;

    let path = format!(
        "/accounts/{}/invites/{}/resend",
        urlencoding::encode(&resolved.workspace_id),
        urlencoding::encode(invite_id)
    );
    let resp = client::send_request(
        account_id,
        Method::POST,
        &path,
        None,
        Some(SpecialHeader::InviteResendSurface),
        true,
    )
    .await?;
    audit::log_mutation(
        account_id,
        "resend_invite",
        invite_id,
        "ok",
        Some(resp.status.as_u16()),
    );
    super::clear_account_cache(account_id);
    Ok(MutationAck {
        ok: true,
        verified: true,
        message: None,
    })
}

/// W3: Cancel an invite or reject a join request (`DELETE /accounts/{id}/invites` with `{"email_address"}`).
pub async fn cancel_invite(account_id: &str, email: &str) -> Result<MutationAck, TeamError> {
    let email = email.trim();
    if email.is_empty() {
        return Err(TeamError::new(
            TeamErrorCode::BadRequest,
            "Thiếu email cần hủy lời mời.",
        ));
    }
    let (resolved, actor_role_str, cfg) = build_policy_context_for_account(account_id).await?;
    let policy_ctx = PolicyContext {
        actor_role: TeamRole::parse(&actor_role_str),
        actor_user_id: resolved.actor_user_id.as_deref(),
        mutations_enabled_by_config: cfg.mutations_enabled,
        mutations_locked_by_schema: super::is_mutations_locked_by_schema(account_id),
    };
    policy::validate_invite_action(&policy_ctx, TeamOperation::CancelInvite)?;

    let path = format!(
        "/accounts/{}/invites",
        urlencoding::encode(&resolved.workspace_id)
    );
    let body = json!({ "email_address": email });
    let resp =
        client::send_request(account_id, Method::DELETE, &path, Some(&body), None, true).await?;
    audit::log_mutation(
        account_id,
        "cancel_invite",
        email,
        "ok",
        Some(resp.status.as_u16()),
    );
    super::clear_account_cache(account_id);

    let verified = poll_until_verified(|| async {
        let p1 = list_invites(account_id, 0, 25, email, true).await.ok()?;
        let p2 = list_join_requests(account_id, 0, 25, email, true)
            .await
            .ok()?;
        let still_in_invites = p1
            .items
            .iter()
            .any(|i| i.email_address.eq_ignore_ascii_case(email));
        let still_in_reqs = p2
            .items
            .iter()
            .any(|i| i.email_address.eq_ignore_ascii_case(email));
        Some(!still_in_invites && !still_in_reqs)
    })
    .await;

    Ok(MutationAck {
        ok: true,
        verified,
        message: None,
    })
}

/// W4: Accept a join request (`PATCH /accounts/{id}/invites/{invite_id}`).
pub async fn accept_request(
    account_id: &str,
    invite_id: &str,
    seat_type: Option<String>,
) -> Result<MutationAck, TeamError> {
    let invite_id = invite_id.trim();
    if invite_id.is_empty() {
        return Err(TeamError::new(TeamErrorCode::BadRequest, "Thiếu invite_id."));
    }
    let (resolved, actor_role_str, cfg) = build_policy_context_for_account(account_id).await?;
    let policy_ctx = PolicyContext {
        actor_role: TeamRole::parse(&actor_role_str),
        actor_user_id: resolved.actor_user_id.as_deref(),
        mutations_enabled_by_config: cfg.mutations_enabled,
        mutations_locked_by_schema: super::is_mutations_locked_by_schema(account_id),
    };
    let effective_seat =
        policy::validate_accept_request_seat(&policy_ctx, seat_type.as_deref())?;

    let path = format!(
        "/accounts/{}/invites/{}",
        urlencoding::encode(&resolved.workspace_id),
        urlencoding::encode(invite_id)
    );
    let body = json!({
        "accept_request": true,
        "role": "standard-user",
        "seat_type": effective_seat,
    });
    let resp =
        client::send_request(account_id, Method::PATCH, &path, Some(&body), None, true).await?;
    audit::log_mutation(
        account_id,
        "accept_request",
        invite_id,
        "ok",
        Some(resp.status.as_u16()),
    );
    super::clear_account_cache(account_id);
    Ok(MutationAck {
        ok: true,
        verified: true,
        message: None,
    })
}

/// W5: Accept all pending join requests (`POST /accounts/{id}/invites/accept_all_requests?request_type=join`).
pub async fn accept_all_requests(account_id: &str) -> Result<MutationAck, TeamError> {
    let (resolved, actor_role_str, cfg) = build_policy_context_for_account(account_id).await?;
    let policy_ctx = PolicyContext {
        actor_role: TeamRole::parse(&actor_role_str),
        actor_user_id: resolved.actor_user_id.as_deref(),
        mutations_enabled_by_config: cfg.mutations_enabled,
        mutations_locked_by_schema: super::is_mutations_locked_by_schema(account_id),
    };
    policy::validate_invite_action(&policy_ctx, TeamOperation::AcceptAllRequests)?;

    let path = format!(
        "/accounts/{}/invites/accept_all_requests?request_type=join",
        urlencoding::encode(&resolved.workspace_id)
    );
    let resp = client::send_request(account_id, Method::POST, &path, None, None, true).await?;
    audit::log_mutation(
        account_id,
        "accept_all_requests",
        &resolved.workspace_id,
        "ok",
        Some(resp.status.as_u16()),
    );
    super::clear_account_cache(account_id);
    Ok(MutationAck {
        ok: true,
        verified: true,
        message: None,
    })
}

/// W6 (role): `PATCH /accounts/{id}/users/{user_id}` with `X-OpenAI-Account-User-Update-Source: web_members_table`.
pub async fn change_role(
    account_id: &str,
    user_id: &str,
    new_role: &str,
) -> Result<MutationAck, TeamError> {
    let user_id = user_id.trim();
    if user_id.is_empty() {
        return Err(TeamError::new(TeamErrorCode::BadRequest, "Thiếu user_id."));
    }
    let (resolved, actor_role_str, cfg) = build_policy_context_for_account(account_id).await?;
    let target = find_member_by_id(account_id, &resolved.workspace_id, user_id)
        .await?
        .ok_or_else(|| {
            TeamError::new(
                TeamErrorCode::NotFound,
                "Thành viên không còn tồn tại. Hãy tải lại danh sách.",
            )
        })?;
    let owner_count = count_workspace_owners(account_id, &resolved.workspace_id).await?;

    let policy_ctx = PolicyContext {
        actor_role: TeamRole::parse(&actor_role_str),
        actor_user_id: resolved.actor_user_id.as_deref(),
        mutations_enabled_by_config: cfg.mutations_enabled,
        mutations_locked_by_schema: super::is_mutations_locked_by_schema(account_id),
    };
    let validated_role = policy::validate_change_role(&policy_ctx, &target, new_role, owner_count)?;

    let path = format!(
        "/accounts/{}/users/{}",
        urlencoding::encode(&resolved.workspace_id),
        urlencoding::encode(user_id)
    );
    let body = json!({ "role": validated_role });
    let resp = client::send_request(
        account_id,
        Method::PATCH,
        &path,
        Some(&body),
        Some(SpecialHeader::AccountUserUpdateSource),
        true,
    )
    .await?;
    audit::log_mutation(
        account_id,
        "change_role",
        user_id,
        "ok",
        Some(resp.status.as_u16()),
    );
    super::clear_account_cache(account_id);

    let ws = resolved.workspace_id.clone();
    let expected = validated_role.clone();
    let verified = poll_until_verified(|| async {
        let member = find_member_by_id(account_id, &ws, user_id).await.ok()??;
        Some(member.role == expected)
    })
    .await;

    Ok(MutationAck {
        ok: true,
        verified,
        message: None,
    })
}

/// W6 (seat): `PATCH /accounts/{id}/users/{user_id}` (`default` <-> `usage_based` only).
pub async fn change_seat(
    account_id: &str,
    user_id: &str,
    new_seat: &str,
) -> Result<MutationAck, TeamError> {
    let user_id = user_id.trim();
    if user_id.is_empty() {
        return Err(TeamError::new(TeamErrorCode::BadRequest, "Thiếu user_id."));
    }
    let (resolved, actor_role_str, cfg) = build_policy_context_for_account(account_id).await?;
    let target = find_member_by_id(account_id, &resolved.workspace_id, user_id)
        .await?
        .ok_or_else(|| {
            TeamError::new(
                TeamErrorCode::NotFound,
                "Thành viên không còn tồn tại. Hãy tải lại danh sách.",
            )
        })?;

    let policy_ctx = PolicyContext {
        actor_role: TeamRole::parse(&actor_role_str),
        actor_user_id: resolved.actor_user_id.as_deref(),
        mutations_enabled_by_config: cfg.mutations_enabled,
        mutations_locked_by_schema: super::is_mutations_locked_by_schema(account_id),
    };
    let validated_seat = policy::validate_change_seat(&policy_ctx, &target, new_seat)?;

    let path = format!(
        "/accounts/{}/users/{}",
        urlencoding::encode(&resolved.workspace_id),
        urlencoding::encode(user_id)
    );
    let body = json!({ "seat_type": validated_seat });
    let resp = client::send_request(
        account_id,
        Method::PATCH,
        &path,
        Some(&body),
        Some(SpecialHeader::AccountUserUpdateSource),
        true,
    )
    .await?;
    audit::log_mutation(
        account_id,
        "change_seat",
        user_id,
        "ok",
        Some(resp.status.as_u16()),
    );
    super::clear_account_cache(account_id);

    let ws = resolved.workspace_id.clone();
    let expected = validated_seat.clone();
    let verified = poll_until_verified(|| async {
        let member = find_member_by_id(account_id, &ws, user_id).await.ok()??;
        Some(
            member.seat_type.as_deref() == Some(expected.as_str())
                || member.pending_seat_type.as_deref() == Some(expected.as_str()),
        )
    })
    .await;

    Ok(MutationAck {
        ok: true,
        verified,
        message: None,
    })
}

/// W7: Remove a single member (`DELETE /accounts/{id}/users/{user_id}`, no body).
pub async fn remove_member(account_id: &str, user_id: &str) -> Result<MutationAck, TeamError> {
    let user_id = user_id.trim();
    if user_id.is_empty() {
        return Err(TeamError::new(TeamErrorCode::BadRequest, "Thiếu user_id."));
    }
    let (resolved, actor_role_str, cfg) = build_policy_context_for_account(account_id).await?;
    let target = find_member_by_id(account_id, &resolved.workspace_id, user_id)
        .await?
        .ok_or_else(|| {
            TeamError::new(
                TeamErrorCode::NotFound,
                "Thành viên không còn tồn tại. Hãy tải lại danh sách.",
            )
        })?;
    let owner_count = count_workspace_owners(account_id, &resolved.workspace_id).await?;

    let policy_ctx = PolicyContext {
        actor_role: TeamRole::parse(&actor_role_str),
        actor_user_id: resolved.actor_user_id.as_deref(),
        mutations_enabled_by_config: cfg.mutations_enabled,
        mutations_locked_by_schema: super::is_mutations_locked_by_schema(account_id),
    };
    policy::validate_remove_member(&policy_ctx, &target, owner_count)?;

    let path = format!(
        "/accounts/{}/users/{}",
        urlencoding::encode(&resolved.workspace_id),
        urlencoding::encode(user_id)
    );
    let resp = client::send_request(account_id, Method::DELETE, &path, None, None, true).await?;
    audit::log_mutation(
        account_id,
        "remove_member",
        user_id,
        "ok",
        Some(resp.status.as_u16()),
    );
    super::clear_account_cache(account_id);

    let ws = resolved.workspace_id.clone();
    let verified = poll_until_verified(|| async {
        match find_member_by_id(account_id, &ws, user_id).await {
            Ok(None) => Some(true),
            Ok(Some(_)) => Some(false),
            Err(_) => None,
        }
    })
    .await;

    Ok(MutationAck {
        ok: true,
        verified,
        message: None,
    })
}

/// W8: Bulk remove members (`POST /accounts/{id}/users/bulk-remove` with UUID v4 `submission_id`).
pub async fn bulk_remove(
    account_id: &str,
    emails: Vec<String>,
) -> Result<BulkMembershipReceipt, TeamError> {
    let normalized = normalize_and_validate_emails(&emails);
    if normalized.valid.is_empty() {
        return Err(TeamError::new(
            TeamErrorCode::BadRequest,
            "Không có email hợp lệ nào trong danh sách gỡ hàng loạt.",
        ));
    }

    let (resolved, actor_role_str, cfg) = build_policy_context_for_account(account_id).await?;
    let policy_ctx = PolicyContext {
        actor_role: TeamRole::parse(&actor_role_str),
        actor_user_id: resolved.actor_user_id.as_deref(),
        mutations_enabled_by_config: cfg.mutations_enabled,
        mutations_locked_by_schema: super::is_mutations_locked_by_schema(account_id),
    };

    // Resolve each target locally to enforce self/last-owner/SCIM/Admin-rank guards before calling W8.
    let mut targets = Vec::with_capacity(normalized.valid.len());
    for email in &normalized.valid {
        if let Some(member) = find_member_by_email(account_id, &resolved.workspace_id, email).await? {
            targets.push(member);
        } else {
            // Still protect against removing actor's own email even if lookup missed.
            if resolved
                .actor_email
                .as_deref()
                .is_some_and(|em| em.eq_ignore_ascii_case(email))
            {
                return Err(TeamError::new(
                    TeamErrorCode::PolicyDenied,
                    "Không thể tự gỡ chính tài khoản đang thao tác.",
                ));
            }
        }
    }
    let owner_count = count_workspace_owners(account_id, &resolved.workspace_id).await?;
    if !targets.is_empty() {
        policy::validate_bulk_remove(&policy_ctx, &targets, owner_count)?;
    }

    let submission_id = uuid::Uuid::new_v4().to_string();
    let path = format!(
        "/accounts/{}/users/bulk-remove",
        urlencoding::encode(&resolved.workspace_id)
    );
    let body = json!({
        "submission_id": submission_id,
        "email_addresses": normalized.valid,
    });

    let resp =
        client::send_request(account_id, Method::POST, &path, Some(&body), None, true).await?;
    audit::log_mutation(
        account_id,
        "bulk_remove",
        &format!("submission={} count={}", submission_id, normalized.valid.len()),
        "ok",
        Some(resp.status.as_u16()),
    );
    super::clear_account_cache(account_id);

    let receipt: BulkMembershipReceipt =
        parse_json_tolerant(account_id, &resp.body, "bulk_remove_receipt", true)?;
    if let Err(reason) = receipt.validate() {
        super::lock_mutations_for_schema(account_id, &reason);
        return Err(TeamError::new(
            TeamErrorCode::SchemaViolation,
            format!("Biên nhận gỡ hàng loạt vi phạm bất biến an toàn: {}", reason),
        ));
    }

    Ok(receipt)
}

/// R6: Poll bulk membership receipt status and failures (`offset` 0..=1000, `limit=100`).
pub async fn bulk_status(
    account_id: &str,
    submission_id: &str,
    offset: u64,
) -> Result<BulkMembershipReceipt, TeamError> {
    ensure_feature_enabled().await?;
    let resolved = token::resolve_token(account_id).await?;
    let offset = offset.min(1000);
    let path = format!(
        "/accounts/{}/bulk-membership/{}?offset={}&limit=100",
        urlencoding::encode(&resolved.workspace_id),
        urlencoding::encode(submission_id.trim()),
        offset
    );
    let resp = client::send_request(account_id, Method::GET, &path, None, None, false).await?;
    let receipt: BulkMembershipReceipt =
        parse_json_tolerant(account_id, &resp.body, "bulk_status_receipt", true)?;
    if let Err(reason) = receipt.validate() {
        super::lock_mutations_for_schema(account_id, &reason);
        return Err(TeamError::new(
            TeamErrorCode::SchemaViolation,
            format!("Biên nhận tác vụ hàng loạt vi phạm bất biến an toàn: {}", reason),
        ));
    }
    if matches!(receipt.status.as_str(), "completed" | "failed") {
        super::clear_account_cache(account_id);
    }
    Ok(receipt)
}

/// R7: List bulk task history (`kind` = `"invite"` | `"remove"`).
pub async fn list_tasks(
    account_id: &str,
    kind: &str,
    cursor: Option<&str>,
) -> Result<BulkTasksPage, TeamError> {
    ensure_feature_enabled().await?;
    let resolved = token::resolve_token(account_id).await?;
    let segment = match kind.trim() {
        "invite" | "invitation" => "bulk-invitation-tasks",
        "remove" | "removal" => "bulk-removal-tasks",
        other => {
            return Err(TeamError::new(
                TeamErrorCode::BadRequest,
                format!("Loại tác vụ không hợp lệ: {}", other),
            ));
        }
    };
    let mut path = format!(
        "/accounts/{}/{}",
        urlencoding::encode(&resolved.workspace_id),
        segment
    );
    if let Some(c) = cursor.map(str::trim).filter(|s| !s.is_empty()) {
        path.push_str(&format!("?cursor={}", urlencoding::encode(c)));
    }
    let resp = client::send_request(account_id, Method::GET, &path, None, None, false).await?;
    parse_json_tolerant(account_id, &resp.body, segment, false)
}

/// Official post-write verification schedule: 0 / 0.5 / 1.5 / 3 / 5 / 10 seconds.
async fn poll_until_verified<F, Fut>(mut check: F) -> bool
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = Option<bool>>,
{
    let mut prev_ms = 0u64;
    for delay_ms in POST_WRITE_POLL_DELAYS_MS {
        let delta = delay_ms.saturating_sub(prev_ms);
        if delta > 0 {
            tokio::time::sleep(Duration::from_millis(delta)).await;
        }
        prev_ms = delay_ms;
        if check().await == Some(true) {
            return true;
        }
    }
    false
}
