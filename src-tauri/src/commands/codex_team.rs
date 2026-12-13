use crate::modules::codex_team::{
    self,
    api,
    email_check::{self, EmailCheckNetworkProbe, EmailCheckResult},
    schema::{
        BulkMembershipReceipt, BulkTasksPage, InviteSubmissionSummary, MutationAck,
        TeamInvitesPage, TeamOverview, TeamProbeResult, TeamUsersPage,
    },
    token::{self, WebSessionStartResult},
};
use tauri::AppHandle;

#[tauri::command]
pub async fn codex_team_probe(account_id: String) -> Result<TeamProbeResult, String> {
    api::probe(&account_id).await.map_err(String::from)
}

#[tauri::command]
pub async fn codex_team_start_web_session(
    app: AppHandle,
    account_id: String,
) -> Result<WebSessionStartResult, String> {
    token::start_web_session_login(app, &account_id)
        .await
        .map_err(String::from)
}

#[tauri::command]
pub async fn codex_team_clear_web_session(account_id: String) -> Result<(), String> {
    token::clear_ram_web_session(&account_id);
    codex_team::clear_account_cache(&account_id);
    Ok(())
}

#[tauri::command]
pub async fn codex_team_clear_cache(account_id: String) -> Result<(), String> {
    codex_team::clear_account_cache(&account_id);
    email_check::cancel_active_check(&account_id);
    Ok(())
}

#[tauri::command]
pub async fn codex_team_overview(account_id: String) -> Result<TeamOverview, String> {
    api::overview(&account_id).await.map_err(String::from)
}

#[tauri::command]
pub async fn codex_team_list_members(
    account_id: String,
    offset: u64,
    limit: u64,
    query: String,
    role: Option<String>,
    seat_type: Option<String>,
    force_refresh: Option<bool>,
) -> Result<TeamUsersPage, String> {
    api::list_members(
        &account_id,
        offset,
        limit,
        &query,
        role.as_deref(),
        seat_type.as_deref(),
        force_refresh.unwrap_or(false),
    )
    .await
    .map_err(String::from)
}

#[tauri::command]
pub async fn codex_team_list_invites(
    account_id: String,
    offset: u64,
    limit: u64,
    query: String,
    force_refresh: Option<bool>,
) -> Result<TeamInvitesPage, String> {
    api::list_invites(
        &account_id,
        offset,
        limit,
        &query,
        force_refresh.unwrap_or(false),
    )
    .await
    .map_err(String::from)
}

#[tauri::command]
pub async fn codex_team_list_join_requests(
    account_id: String,
    offset: u64,
    limit: u64,
    query: String,
    force_refresh: Option<bool>,
) -> Result<TeamInvitesPage, String> {
    api::list_join_requests(
        &account_id,
        offset,
        limit,
        &query,
        force_refresh.unwrap_or(false),
    )
    .await
    .map_err(String::from)
}

#[tauri::command]
pub async fn codex_team_invite(
    account_id: String,
    emails: Vec<String>,
    role: String,
    seat_type: Option<String>,
) -> Result<InviteSubmissionSummary, String> {
    api::invite(&account_id, emails, role, seat_type)
        .await
        .map_err(String::from)
}

#[tauri::command]
pub async fn codex_team_resend_invite(
    account_id: String,
    invite_id: String,
) -> Result<MutationAck, String> {
    api::resend_invite(&account_id, &invite_id)
        .await
        .map_err(String::from)
}

#[tauri::command]
pub async fn codex_team_cancel_invite(
    account_id: String,
    email: String,
) -> Result<MutationAck, String> {
    api::cancel_invite(&account_id, &email)
        .await
        .map_err(String::from)
}

#[tauri::command]
pub async fn codex_team_accept_request(
    account_id: String,
    invite_id: String,
    seat_type: Option<String>,
) -> Result<MutationAck, String> {
    api::accept_request(&account_id, &invite_id, seat_type)
        .await
        .map_err(String::from)
}

#[tauri::command]
pub async fn codex_team_accept_all_requests(account_id: String) -> Result<MutationAck, String> {
    api::accept_all_requests(&account_id)
        .await
        .map_err(String::from)
}

#[tauri::command]
pub async fn codex_team_change_role(
    account_id: String,
    user_id: String,
    role: String,
) -> Result<MutationAck, String> {
    api::change_role(&account_id, &user_id, &role)
        .await
        .map_err(String::from)
}

#[tauri::command]
pub async fn codex_team_change_seat(
    account_id: String,
    user_id: String,
    seat_type: String,
) -> Result<MutationAck, String> {
    api::change_seat(&account_id, &user_id, &seat_type)
        .await
        .map_err(String::from)
}

#[tauri::command]
pub async fn codex_team_remove_member(
    account_id: String,
    user_id: String,
) -> Result<MutationAck, String> {
    api::remove_member(&account_id, &user_id)
        .await
        .map_err(String::from)
}

#[tauri::command]
pub async fn codex_team_bulk_remove(
    account_id: String,
    emails: Vec<String>,
) -> Result<BulkMembershipReceipt, String> {
    api::bulk_remove(&account_id, emails)
        .await
        .map_err(String::from)
}

#[tauri::command]
pub async fn codex_team_bulk_status(
    account_id: String,
    submission_id: String,
    offset: u64,
) -> Result<BulkMembershipReceipt, String> {
    api::bulk_status(&account_id, &submission_id, offset)
        .await
        .map_err(String::from)
}

#[tauri::command]
pub async fn codex_team_tasks(
    account_id: String,
    kind: String,
    cursor: Option<String>,
) -> Result<BulkTasksPage, String> {
    api::list_tasks(&account_id, &kind, cursor.as_deref())
        .await
        .map_err(String::from)
}

#[tauri::command]
pub async fn codex_team_check_emails(
    app: AppHandle,
    account_id: String,
    emails: Vec<String>,
    force_refresh: Option<bool>,
) -> Result<Vec<EmailCheckResult>, String> {
    email_check::check_emails_batch(app, account_id, emails, force_refresh.unwrap_or(false)).await
}

#[tauri::command]
pub async fn codex_team_cancel_email_check(account_id: String) -> Result<(), String> {
    email_check::cancel_active_check(&account_id);
    Ok(())
}

#[tauri::command]
pub async fn codex_team_email_check_network(
    account_id: Option<String>,
) -> Result<EmailCheckNetworkProbe, String> {
    Ok(email_check::probe_port_25_network(account_id.as_deref()).await)
}
