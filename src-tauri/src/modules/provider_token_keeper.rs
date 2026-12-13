use std::collections::{HashMap, HashSet};
use std::future::Future;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use amdpit_host::HostCtx;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde_json::Value;
use tauri::AppHandle;
use tokio::sync::Notify;

use crate::modules::{
    codebuddy_account, codebuddy_cn_account, codex_account, config, cursor_account,
    github_copilot_account, grok_account, kiro_account, kiro_instance, logger,
    minimax_code_account, process, trae_account, workbuddy_account,
};

const TOKEN_KEEPER_TICK_SECONDS: u64 = 60;
const TOKEN_KEEPER_STARTUP_DELAY_SECONDS: u64 = 5 * 60;
const TOKEN_KEEPER_MAX_REFRESHES_PER_PLATFORM: usize = 3;
const TOKEN_KEEPER_IDLE_SCAN_SECONDS: i64 = 10 * 60;
const TOKEN_KEEPER_ACTIVE_SCAN_SECONDS: i64 = 60;
const TOKEN_REFRESH_LEAD_SECONDS: i64 = 15 * 60;
const TOKEN_REFRESH_LEAD_MILLISECONDS: i64 = TOKEN_REFRESH_LEAD_SECONDS * 1000;
const REFRESH_FAILURE_BACKOFF_SECONDS: i64 = 15 * 60;
/// Trae session-expired / mutual-refresh failures need a longer cool-down so we do not
/// keep hammering ExchangeToken with a rotated-away refresh token.
const TRAE_SESSION_EXPIRED_BACKOFF_SECONDS: i64 = 60 * 60;
const TRAE_STRICT_CHECK_INTERVAL_SECONDS: i64 = 10 * 60;
const TOKEN_KEEPER_LIST_TIMEOUT: Duration = Duration::from_secs(15);

static TOKEN_KEEPER_STARTED: AtomicBool = AtomicBool::new(false);
static TOKEN_KEEPER_CONFIG_CHANGED: LazyLock<Notify> = LazyLock::new(Notify::new);
static NEXT_ALLOWED_ATTEMPT_AT: LazyLock<Mutex<HashMap<String, i64>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static NEXT_PLATFORM_SCAN_AT: LazyLock<Mutex<HashMap<&'static str, i64>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static NEXT_TRAE_STRICT_CHECK_AT: LazyLock<Mutex<HashMap<String, i64>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static ACCOUNT_LIST_IN_FLIGHT: LazyLock<Mutex<HashSet<&'static str>>> =
    LazyLock::new(|| Mutex::new(HashSet::new()));

struct AccountListInFlightGuard(&'static str);

impl Drop for AccountListInFlightGuard {
    fn drop(&mut self) {
        if let Ok(mut in_flight) = ACCOUNT_LIST_IN_FLIGHT.lock() {
            in_flight.remove(self.0);
        }
    }
}

pub fn ensure_started_with_host(_host: HostCtx) {
    if TOKEN_KEEPER_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }

    logger::log_info("[TokenKeeper] Đã khởi động duy trì OAuth token phía backend");
    tauri::async_runtime::spawn(async move {
        tokio::select! {
            _ = tokio::time::sleep(Duration::from_secs(TOKEN_KEEPER_STARTUP_DELAY_SECONDS)) => {}
            _ = TOKEN_KEEPER_CONFIG_CHANGED.notified() => {}
        }

        loop {
            run_refresh_cycle().await;
            tokio::select! {
                _ = tokio::time::sleep(Duration::from_secs(TOKEN_KEEPER_TICK_SECONDS)) => {}
                _ = TOKEN_KEEPER_CONFIG_CHANGED.notified() => {}
            }
        }
    });
}

pub fn ensure_started(app_handle: AppHandle) {
    let host = crate::host::ctx()
        .cloned()
        .unwrap_or_else(|| HostCtx::from_host(crate::host::TauriHost::new(app_handle)));
    ensure_started_with_host(host);
}

pub fn notify_config_changed(app_handle: AppHandle, enabled: bool) {
    ensure_started(app_handle);
    reset_platform_scan_schedule();
    logger::log_info(&format!(
        "[TokenKeeper] Cài đặt duy trì OAuth token nền đã {}, đã đồng bộ trạng thái runtime",
        if enabled { "Bật" } else { "Tắt" }
    ));
    TOKEN_KEEPER_CONFIG_CHANGED.notify_one();
}

async fn list_accounts_blocking<T, F>(platform: &'static str, list: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    {
        let mut in_flight = ACCOUNT_LIST_IN_FLIGHT
            .lock()
            .map_err(|_| format!("[TokenKeeper][{platform}] Khóa singleflight danh sách tài khoản bị hỏng"))?;
        if !in_flight.insert(platform) {
            return Err(format!(
                "[TokenKeeper][{platform}] Lần đọc danh sách tài khoản trước vẫn đang chạy, bỏ qua lượt này"
            ));
        }
    }

    let task = tauri::async_runtime::spawn_blocking(move || {
        let _in_flight_guard = AccountListInFlightGuard(platform);
        list()
    });
    tokio::time::timeout(TOKEN_KEEPER_LIST_TIMEOUT, task)
        .await
        .map_err(|_| {
            format!(
                "[TokenKeeper][{platform}] Đọc danh sách tài khoản quá thời gian ({:?}), không khởi chạy lặp lại cho đến khi tác vụ nền hoàn tất",
                TOKEN_KEEPER_LIST_TIMEOUT
            )
        })?
        .map_err(|e| format!("[TokenKeeper][{platform}] Đọc danh sách tài khoản nền thất bại: {e}"))?
}

async fn run_refresh_cycle() {
    if !config::get_user_config().token_keeper_enabled {
        return;
    }

    let mut refreshed_any = false;

    refreshed_any |= refresh_platform_if_due("codex", refresh_due_codex_accounts).await;
    refreshed_any |= refresh_platform_if_due("cursor", refresh_due_cursor_accounts).await;
    refreshed_any |= refresh_platform_if_due("grok", refresh_due_grok_accounts).await;
    refreshed_any |=
        refresh_platform_if_due("github_copilot", refresh_due_github_copilot_accounts).await;
    refreshed_any |= refresh_platform_if_due("kiro", refresh_due_kiro_accounts).await;
    refreshed_any |= refresh_platform_if_due("codebuddy", refresh_due_codebuddy_accounts).await;
    refreshed_any |=
        refresh_platform_if_due("codebuddy_cn", refresh_due_codebuddy_cn_accounts).await;
    refreshed_any |= refresh_platform_if_due("workbuddy", refresh_due_workbuddy_accounts).await;
    refreshed_any |=
        refresh_platform_if_due("minimaxcode", refresh_due_minimax_code_accounts).await;
    refreshed_any |= refresh_platform_if_due("trae", refresh_due_trae_accounts).await;

    if refreshed_any {
        if let Some(app_handle) = crate::get_app_handle() {
            let _ = crate::modules::tray::update_tray_menu(app_handle);
        }
    }
}

fn now_ts() -> i64 {
    chrono::Utc::now().timestamp()
}

fn now_ts_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

fn allow_platform_scan(platform: &'static str) -> bool {
    let now = now_ts();
    let Ok(state) = NEXT_PLATFORM_SCAN_AT.lock() else {
        return true;
    };
    state.get(platform).map(|next| *next <= now).unwrap_or(true)
}

fn mark_platform_scan(platform: &'static str, refreshed_any: bool) {
    let next_delay = if refreshed_any {
        TOKEN_KEEPER_ACTIVE_SCAN_SECONDS
    } else {
        TOKEN_KEEPER_IDLE_SCAN_SECONDS
    };
    if let Ok(mut state) = NEXT_PLATFORM_SCAN_AT.lock() {
        state.insert(platform, now_ts() + next_delay);
    }
}

fn reset_platform_scan_schedule() {
    if let Ok(mut state) = NEXT_PLATFORM_SCAN_AT.lock() {
        state.clear();
    }
}

async fn refresh_platform_if_due<F, Fut>(platform: &'static str, refresh: F) -> bool
where
    F: FnOnce() -> Fut,
    Fut: Future<Output = bool>,
{
    // 平台在「平台布局」中被禁用时不参与任何 token 保活活动
    if !crate::modules::tray_layout::is_platform_enabled(platform) {
        return false;
    }

    if !allow_platform_scan(platform) {
        return false;
    }

    let refreshed_any = refresh().await;
    mark_platform_scan(platform, refreshed_any);
    refreshed_any
}

fn reached_platform_refresh_limit(attempted_refreshes: usize) -> bool {
    attempted_refreshes >= TOKEN_KEEPER_MAX_REFRESHES_PER_PLATFORM
}

fn decode_jwt_exp(token: &str) -> Option<i64> {
    let payload_base64 = token.split('.').nth(1)?;
    let payload_bytes = URL_SAFE_NO_PAD.decode(payload_base64).ok()?;
    let payload: Value = serde_json::from_slice(&payload_bytes).ok()?;
    payload.get("exp").and_then(Value::as_i64)
}

fn jwt_token_expires_soon(token: &str, skew_seconds: i64) -> bool {
    decode_jwt_exp(token)
        .map(|exp| exp <= now_ts() + skew_seconds)
        .unwrap_or(true)
}

fn expires_at_seconds_due(expires_at: Option<i64>) -> bool {
    expires_at
        .map(|value| value <= now_ts() + TOKEN_REFRESH_LEAD_SECONDS)
        .unwrap_or(true)
}

fn expires_at_milliseconds_due(expires_at: Option<i64>) -> bool {
    expires_at
        .map(|value| value <= now_ts_ms() + TOKEN_REFRESH_LEAD_MILLISECONDS)
        .unwrap_or(true)
}

fn allow_attempt(key: &str) -> bool {
    let now = now_ts();
    let Ok(state) = NEXT_ALLOWED_ATTEMPT_AT.lock() else {
        return true;
    };
    state.get(key).map(|next| *next <= now).unwrap_or(true)
}

fn clear_attempt_backoff(key: &str) {
    if let Ok(mut state) = NEXT_ALLOWED_ATTEMPT_AT.lock() {
        state.remove(key);
    }
}

fn mark_attempt_failure(key: &str) {
    mark_attempt_failure_with_backoff(key, REFRESH_FAILURE_BACKOFF_SECONDS);
}

fn mark_attempt_failure_with_backoff(key: &str, backoff_seconds: i64) {
    if let Ok(mut state) = NEXT_ALLOWED_ATTEMPT_AT.lock() {
        state.insert(key.to_string(), now_ts() + backoff_seconds);
    }
}

fn trae_refresh_failure_backoff_seconds(err: &str) -> i64 {
    let lower = err.to_ascii_lowercase();
    let transient_http = lower.match_indices("http ").any(|(index, prefix)| {
        lower[index + prefix.len()..]
            .split(|ch: char| !ch.is_ascii_digit())
            .next()
            .and_then(|code| code.parse().ok())
            .is_some_and(super::oauth::is_transient_http_status)
    });
    if transient_http
        || super::oauth::is_transient_http_error(&lower)
        || super::oauth::is_transient_network_message(&lower)
    {
        return REFRESH_FAILURE_BACKOFF_SECONDS;
    }
    if err.contains("会话已过期")
        || err.contains("未认证")
        || err.contains("设备密钥缺失")
        || err.contains("互刷")
        || err.contains("ExchangeToken")
    {
        TRAE_SESSION_EXPIRED_BACKOFF_SECONDS
    } else {
        REFRESH_FAILURE_BACKOFF_SECONDS
    }
}

fn should_run_trae_strict_check(account_id: &str) -> bool {
    let now = now_ts();
    let Ok(state) = NEXT_TRAE_STRICT_CHECK_AT.lock() else {
        return true;
    };
    state
        .get(account_id)
        .map(|next| *next <= now)
        .unwrap_or(true)
}

fn mark_trae_strict_check_done(account_id: &str) {
    if let Ok(mut state) = NEXT_TRAE_STRICT_CHECK_AT.lock() {
        state.insert(
            account_id.to_string(),
            now_ts() + TRAE_STRICT_CHECK_INTERVAL_SECONDS,
        );
    }
}

async fn refresh_due_codex_accounts() -> bool {
    let accounts = match list_accounts_blocking("codex", codex_account::list_accounts_checked).await
    {
        Ok(accounts) => accounts,
        Err(err) => {
            logger::log_warn(&format!(
                "[TokenKeeper][Codex] Đọc danh sách tài khoản thất bại, bỏ qua lượt duy trì này: {}",
                err
            ));
            return false;
        }
    };

    let mut refreshed_any = false;
    let mut attempted_refreshes = 0usize;
    for account in accounts
        .into_iter()
        .filter(|account| !account.is_api_key_auth())
    {
        if reached_platform_refresh_limit(attempted_refreshes) {
            break;
        }
        if !account.requires_reauth && !codex_account::is_managed_auth_refresh_due(&account) {
            continue;
        }

        let key = format!("codex:{}", account.id);
        if !allow_attempt(&key) {
            continue;
        }

        match codex_account::keepalive_managed_account(&account.id, "Duy trì ủy quyền TokenKeeper").await
        {
            Ok(codex_account::CodexKeepaliveOutcome::Updated(updated)) => {
                attempted_refreshes += 1;
                clear_attempt_backoff(&key);
                refreshed_any = true;
                logger::log_info(&format!(
                    "[TokenKeeper][Codex] Duy trì Token thành công: account_id={}, email={}",
                    updated.id, updated.email
                ));
            }
            Ok(codex_account::CodexKeepaliveOutcome::Unchanged) => {
                attempted_refreshes += 1;
                clear_attempt_backoff(&key);
            }
            Ok(codex_account::CodexKeepaliveOutcome::DeferredToDefaultProfile) => {
                clear_attempt_backoff(&key);
                logger::log_info(&format!(
                    "[TokenKeeper][Codex] Client mặc định đang giữ cùng refresh token, để client chính thức tự gia hạn: account_id={}",
                    account.id
                ));
            }
            Err(err) => {
                attempted_refreshes += 1;
                mark_attempt_failure(&key);
                logger::log_warn(&format!(
                    "[TokenKeeper][Codex] Duy trì Token thất bại, chuyển sang backoff: account_id={}, error={}",
                    account.id, err
                ));
            }
        }
    }

    refreshed_any
}

async fn refresh_due_cursor_accounts() -> bool {
    let accounts =
        match list_accounts_blocking("cursor", cursor_account::list_accounts_checked).await {
            Ok(accounts) => accounts,
            Err(err) => {
                logger::log_warn(&format!(
                    "[TokenKeeper][Cursor] Đọc danh sách tài khoản thất bại, bỏ qua lượt duy trì này: {}",
                    err
                ));
                return false;
            }
        };

    let current_id = cursor_account::resolve_current_account_id(&accounts);
    let mut refreshed_any = false;
    let mut attempted_refreshes = 0usize;

    for account in accounts {
        if reached_platform_refresh_limit(attempted_refreshes) {
            break;
        }
        if !jwt_token_expires_soon(&account.access_token, TOKEN_REFRESH_LEAD_SECONDS) {
            continue;
        }

        let key = format!("cursor:{}", account.id);
        if !allow_attempt(&key) {
            continue;
        }

        attempted_refreshes += 1;
        match cursor_account::refresh_account_async(&account.id).await {
            Ok(updated) => {
                clear_attempt_backoff(&key);
                refreshed_any = true;
                if current_id.as_deref() == Some(updated.id.as_str()) {
                    if let Err(err) = cursor_account::inject_to_cursor(&updated.id) {
                        logger::log_warn(&format!(
                            "[TokenKeeper][Cursor] Ghi ngược đăng nhập cục bộ hiện tại thất bại: account_id={}, error={}",
                            updated.id, err
                        ));
                    }
                }
                logger::log_info(&format!(
                    "[TokenKeeper][Cursor] Duy trì Token thành công: account_id={}, email={}",
                    updated.id, updated.email
                ));
            }
            Err(err) => {
                mark_attempt_failure(&key);
                logger::log_warn(&format!(
                    "[TokenKeeper][Cursor] Duy trì Token thất bại, chuyển sang backoff: account_id={}, error={}",
                    account.id, err
                ));
            }
        }
    }

    refreshed_any
}

async fn refresh_due_grok_accounts() -> bool {
    let accounts = match list_accounts_blocking("grok", grok_account::list_accounts_checked).await {
        Ok(accounts) => accounts,
        Err(error) => {
            logger::log_warn(&format!(
                "[TokenKeeper][Grok] Đọc danh sách tài khoản thất bại, bỏ qua lượt duy trì này: {}",
                error
            ));
            return false;
        }
    };

    let mut refreshed_any = false;
    let mut attempted_refreshes = 0usize;
    for account in accounts {
        if reached_platform_refresh_limit(attempted_refreshes) {
            break;
        }
        if account.status.as_deref() == Some("reauth_required")
            || !expires_at_seconds_due(account.expires_at)
        {
            continue;
        }

        let key = format!("grok:{}", account.id);
        if !allow_attempt(&key) {
            continue;
        }
        attempted_refreshes += 1;
        // 软刷新：未临近过期不轮换单次 refresh_token，并在刷新前吸收 CLI 已写回的 auth.json，避免互抢
        match grok_account::refresh_account(&account.id).await {
            Ok(updated) => {
                clear_attempt_backoff(&key);
                refreshed_any = true;
                // Grok 供应商账号（Codex 侧）用同一份 OAuth 令牌：刷新后写穿到运行中的 sidecar。
                crate::modules::codex_local_access::sync_grok_upstream_auth_files_in_background(
                    updated.id.clone(),
                );
                logger::log_info(&format!(
                    "[TokenKeeper][Grok] Duy trì Token thành công: account_id={}, email={}",
                    updated.id, updated.email
                ));
            }
            Err(error) => {
                mark_attempt_failure(&key);
                logger::log_warn(&format!(
                    "[TokenKeeper][Grok] Duy trì Token thất bại, chuyển sang backoff: account_id={}, error={}",
                    account.id, error
                ));
            }
        }
    }
    refreshed_any
}

async fn refresh_due_github_copilot_accounts() -> bool {
    let accounts = match list_accounts_blocking(
        "github_copilot",
        github_copilot_account::list_accounts_checked,
    )
    .await
    {
        Ok(accounts) => accounts,
        Err(err) => {
            logger::log_warn(&format!(
                "[TokenKeeper][GitHubCopilot] Đọc danh sách tài khoản thất bại, bỏ qua lượt duy trì này: {}",
                err
            ));
            return false;
        }
    };

    let mut refreshed_any = false;
    let mut attempted_refreshes = 0usize;
    for account in accounts {
        if reached_platform_refresh_limit(attempted_refreshes) {
            break;
        }
        if !expires_at_seconds_due(account.copilot_expires_at) {
            continue;
        }

        let key = format!("github_copilot:{}", account.id);
        if !allow_attempt(&key) {
            continue;
        }

        attempted_refreshes += 1;
        match github_copilot_account::refresh_account_token(&account.id).await {
            Ok(updated) => {
                clear_attempt_backoff(&key);
                refreshed_any = true;
                logger::log_info(&format!(
                    "[TokenKeeper][GitHubCopilot] Duy trì Token thành công: account_id={}, login={}",
                    updated.id, updated.github_login
                ));
            }
            Err(err) => {
                mark_attempt_failure(&key);
                logger::log_warn(&format!(
                    "[TokenKeeper][GitHubCopilot] Duy trì Token thất bại, chuyển sang backoff: account_id={}, error={}",
                    account.id, err
                ));
            }
        }
    }

    refreshed_any
}

async fn refresh_due_kiro_accounts() -> bool {
    let accounts = match list_accounts_blocking("kiro", kiro_account::list_accounts_checked).await {
        Ok(accounts) => accounts,
        Err(err) => {
            logger::log_warn(&format!(
                "[TokenKeeper][Kiro] Đọc danh sách tài khoản thất bại, bỏ qua lượt duy trì này: {}",
                err
            ));
            return false;
        }
    };

    let current_id = kiro_account::resolve_current_account_id(&accounts);
    let mut refreshed_any = false;
    let mut attempted_refreshes = 0usize;

    for account in accounts {
        if reached_platform_refresh_limit(attempted_refreshes) {
            break;
        }
        if !expires_at_seconds_due(account.expires_at) {
            continue;
        }

        let key = format!("kiro:{}", account.id);
        if !allow_attempt(&key) {
            continue;
        }

        attempted_refreshes += 1;
        match kiro_account::refresh_account_token(&account.id).await {
            Ok(updated) => {
                clear_attempt_backoff(&key);
                refreshed_any = true;
                if current_id.as_deref() == Some(updated.id.as_str()) {
                    match kiro_instance::get_default_kiro_user_data_dir() {
                        Ok(user_data_dir) => {
                            if let Err(err) = kiro_instance::inject_account_to_profile(
                                user_data_dir.as_path(),
                                &updated.id,
                            ) {
                                logger::log_warn(&format!(
                                    "[TokenKeeper][Kiro] Ghi ngược đăng nhập cục bộ hiện tại thất bại: account_id={}, error={}",
                                    updated.id, err
                                ));
                            }
                        }
                        Err(err) => {
                            logger::log_warn(&format!(
                                "[TokenKeeper][Kiro] Lấy thư mục người dùng mặc định thất bại, bỏ qua ghi ngược cục bộ: {}",
                                err
                            ));
                        }
                    }
                }
                logger::log_info(&format!(
                    "[TokenKeeper][Kiro] Duy trì Token thành công: account_id={}, email={}",
                    updated.id, updated.email
                ));
            }
            Err(err) => {
                mark_attempt_failure(&key);
                logger::log_warn(&format!(
                    "[TokenKeeper][Kiro] Duy trì Token thất bại, chuyển sang backoff: account_id={}, error={}",
                    account.id, err
                ));
            }
        }
    }

    refreshed_any
}

async fn refresh_due_codebuddy_accounts() -> bool {
    let accounts =
        match list_accounts_blocking("codebuddy", codebuddy_account::list_accounts_checked).await {
            Ok(accounts) => accounts,
            Err(err) => {
                logger::log_warn(&format!(
                    "[TokenKeeper][CodeBuddy] Đọc danh sách tài khoản thất bại, bỏ qua lượt duy trì này: {}",
                    err
                ));
                return false;
            }
        };

    let current_id = codebuddy_account::resolve_current_account_id(&accounts);
    let mut refreshed_any = false;
    let mut attempted_refreshes = 0usize;

    for account in accounts {
        if reached_platform_refresh_limit(attempted_refreshes) {
            break;
        }
        if !expires_at_seconds_due(account.expires_at) {
            continue;
        }

        let key = format!("codebuddy:{}", account.id);
        if !allow_attempt(&key) {
            continue;
        }

        attempted_refreshes += 1;
        match codebuddy_account::refresh_account_token(&account.id).await {
            Ok(updated) => {
                clear_attempt_backoff(&key);
                refreshed_any = true;
                if current_id.as_deref() == Some(updated.id.as_str()) {
                    if let Err(err) = codebuddy_account::sync_account_to_default_client(&updated.id)
                    {
                        logger::log_warn(&format!(
                            "[TokenKeeper][CodeBuddy] Ghi ngược đăng nhập cục bộ hiện tại thất bại: account_id={}, error={}",
                            updated.id, err
                        ));
                    }
                }
                // 刷新的 token 可能已轮换；只有该账号仍是终端跟随指针记录的最后一次
                // 显式选择时才回写全局 CLI 登录态，避免另一地区的保活覆盖当前选择。
                if crate::modules::codebuddy_terminal_follow::pointer_points_to(
                    crate::modules::codebuddy_cli::Region::International,
                    &updated.id,
                ) {
                    if let Err(err) = crate::modules::codebuddy_cli::refresh_selected_cli_account(
                        &updated,
                        crate::modules::codebuddy_cli::Region::International,
                    ) {
                        logger::log_warn(&format!(
                            "[TokenKeeper][CodeBuddy] Ghi ngược trạng thái đăng nhập mặc định CLI thất bại: error={}",
                            err
                        ));
                    }
                }
                logger::log_info(&format!(
                    "[TokenKeeper][CodeBuddy] Duy trì Token thành công: account_id={}, email={}",
                    updated.id, updated.email
                ));
            }
            Err(err) => {
                mark_attempt_failure(&key);
                logger::log_warn(&format!(
                    "[TokenKeeper][CodeBuddy] Duy trì Token thất bại, chuyển sang backoff: account_id={}, error={}",
                    account.id, err
                ));
            }
        }
    }

    refreshed_any
}

async fn refresh_due_codebuddy_cn_accounts() -> bool {
    let accounts =
        match list_accounts_blocking("codebuddy_cn", codebuddy_cn_account::list_accounts_checked)
            .await
        {
            Ok(accounts) => accounts,
            Err(err) => {
                logger::log_warn(&format!(
                    "[TokenKeeper][CodeBuddyCN] Đọc danh sách tài khoản thất bại, bỏ qua lượt duy trì này: {}",
                    err
                ));
                return false;
            }
        };

    let current_id = codebuddy_cn_account::resolve_current_account_id(&accounts);
    let mut refreshed_any = false;
    let mut attempted_refreshes = 0usize;

    for account in accounts {
        if reached_platform_refresh_limit(attempted_refreshes) {
            break;
        }
        if !expires_at_seconds_due(account.expires_at) {
            continue;
        }

        let key = format!("codebuddy_cn:{}", account.id);
        if !allow_attempt(&key) {
            continue;
        }

        attempted_refreshes += 1;
        match codebuddy_cn_account::refresh_account_token(&account.id).await {
            Ok(updated) => {
                clear_attempt_backoff(&key);
                refreshed_any = true;
                if current_id.as_deref() == Some(updated.id.as_str()) {
                    if let Err(err) =
                        codebuddy_cn_account::sync_account_to_default_client(&updated.id)
                    {
                        logger::log_warn(&format!(
                            "[TokenKeeper][CodeBuddyCN] Ghi ngược đăng nhập cục bộ hiện tại thất bại: account_id={}, error={}",
                            updated.id, err
                        ));
                    }
                }
                // 同国际版：仅当该账号仍是最后一次显式选择时回写全局 CLI 登录态。
                if crate::modules::codebuddy_terminal_follow::pointer_points_to(
                    crate::modules::codebuddy_cli::Region::China,
                    &updated.id,
                ) {
                    if let Err(err) = crate::modules::codebuddy_cli::refresh_selected_cli_account(
                        &updated,
                        crate::modules::codebuddy_cli::Region::China,
                    ) {
                        logger::log_warn(&format!(
                            "[TokenKeeper][CodeBuddyCN] Ghi ngược trạng thái đăng nhập mặc định CLI thất bại: error={}",
                            err
                        ));
                    }
                }
                logger::log_info(&format!(
                    "[TokenKeeper][CodeBuddyCN] Duy trì Token thành công: account_id={}, email={}",
                    updated.id, updated.email
                ));
            }
            Err(err) => {
                mark_attempt_failure(&key);
                logger::log_warn(&format!(
                    "[TokenKeeper][CodeBuddyCN] Duy trì Token thất bại, chuyển sang backoff: account_id={}, error={}",
                    account.id, err
                ));
            }
        }
    }

    refreshed_any
}

async fn refresh_due_workbuddy_accounts() -> bool {
    let accounts =
        match list_accounts_blocking("workbuddy", workbuddy_account::list_accounts_checked).await {
            Ok(accounts) => accounts,
            Err(err) => {
                logger::log_warn(&format!(
                    "[TokenKeeper][WorkBuddy] Đọc danh sách tài khoản thất bại, bỏ qua lượt duy trì này: {}",
                    err
                ));
                return false;
            }
        };

    let current_id = workbuddy_account::resolve_current_account_id(&accounts);
    let mut refreshed_any = false;
    let mut attempted_refreshes = 0usize;

    for account in accounts {
        if reached_platform_refresh_limit(attempted_refreshes) {
            break;
        }
        if !expires_at_seconds_due(account.expires_at) {
            continue;
        }

        if account.quota_query_last_error.as_deref() == Some(super::workbuddy_oauth::REAUTH_REQUIRED) {
            continue;
        }
        let key = format!("workbuddy:{}", account.id);
        if !allow_attempt(&key) {
            continue;
        }

        attempted_refreshes += 1;
        match workbuddy_account::refresh_account_token(&account.id).await {
            Ok(updated) => {
                clear_attempt_backoff(&key);
                refreshed_any = true;
                if current_id.as_deref() == Some(updated.id.as_str()) {
                    let account_id = updated.id.clone();
                    let sync_result = tauri::async_runtime::spawn_blocking(move || {
                        workbuddy_account::sync_account_to_default_client(&account_id)
                    })
                    .await
                    .map_err(|error| format!("Tác vụ nền ghi ngược đăng nhập WorkBuddy thất bại: {}", error))
                    .and_then(|result| result);
                    if let Err(err) = sync_result {
                        logger::log_warn(&format!(
                            "[TokenKeeper][WorkBuddy] Ghi ngược đăng nhập cục bộ hiện tại thất bại: account_id={}, error={}",
                            updated.id, err
                        ));
                    }
                }
                logger::log_info(&format!(
                    "[TokenKeeper][WorkBuddy] Duy trì Token thành công: account_id={}, email={}",
                    updated.id, updated.email
                ));
            }
            Err(err) => {
                mark_attempt_failure(&key);
                logger::log_warn(&format!(
                    "[TokenKeeper][WorkBuddy] Duy trì Token thất bại, chuyển sang backoff: account_id={}, error={}",
                    account.id, err
                ));
            }
        }
    }

    refreshed_any
}

async fn refresh_due_minimax_code_accounts() -> bool {
    let accounts = match list_accounts_blocking(
        "minimaxcode",
        minimax_code_account::list_accounts_checked,
    )
    .await
    {
        Ok(accounts) => accounts,
        Err(err) => {
            logger::log_warn(&format!(
                "[TokenKeeper][MiniMax Code] Đọc danh sách tài khoản thất bại, bỏ qua lượt duy trì này: {}",
                err
            ));
            return false;
        }
    };

    let mut refreshed_any = false;
    let mut attempted_refreshes = 0usize;

    for account in accounts {
        if reached_platform_refresh_limit(attempted_refreshes) {
            break;
        }
        // MiniMax stores `expires_at` in epoch milliseconds (see `expiresAtMs`).
        if !expires_at_milliseconds_due(account.expires_at) {
            continue;
        }

        let key = format!("minimaxcode:{}", account.id);
        if !allow_attempt(&key) {
            continue;
        }

        attempted_refreshes += 1;
        match minimax_code_account::refresh_account_token(&account.id).await {
            Ok(updated) => {
                clear_attempt_backoff(&key);
                refreshed_any = true;
                logger::log_info(&format!(
                    "[TokenKeeper][MiniMax Code] Duy trì Token thành công: account_id={}, email={}",
                    updated.id, updated.email
                ));
            }
            Err(err) => {
                mark_attempt_failure(&key);
                logger::log_warn(&format!(
                    "[TokenKeeper][MiniMax Code] Duy trì Token thất bại, chuyển sang backoff: account_id={}, error={}",
                    account.id, err
                ));
            }
        }
    }

    refreshed_any
}

async fn refresh_due_trae_accounts() -> bool {
    let accounts = match list_accounts_blocking("trae", trae_account::list_accounts_checked).await {
        Ok(accounts) => accounts,
        Err(err) => {
            logger::log_warn(&format!(
                "[TokenKeeper][Trae] Đọc danh sách tài khoản thất bại, bỏ qua lượt duy trì này: {}",
                err
            ));
            return false;
        }
    };

    let current_id = trae_account::resolve_current_account_id(&accounts);
    let protection_map = trae_account::resolve_running_account_refresh_protection_map(&accounts);
    let mut refreshed_any = false;
    let mut attempted_refreshes = 0usize;

    for account in accounts {
        if reached_platform_refresh_limit(attempted_refreshes) {
            break;
        }
        let refresh_due = trae_account::should_refresh_token_by_official_window(&account);

        if refresh_due {
            let key = format!("trae_refresh:{}", account.id);
            if !allow_attempt(&key) {
                continue;
            }

            attempted_refreshes += 1;
            if let Some(storage_path) = protection_map.get(account.id.as_str()) {
                logger::log_info(&format!(
                    "[TokenKeeper][Trae] Tài khoản đang được dùng trong phiên bản client Trae đang chạy, chuyển sang chỉ làm mới hạn mức: account_id={}, storage_path={}",
                    account.id,
                    storage_path
                        .as_ref()
                        .map(|path| path.display().to_string())
                        .unwrap_or_else(|| "-".to_string())
                ));
                match trae_account::refresh_account_usage_only_async(
                    &account.id,
                    storage_path.as_deref(),
                )
                .await
                {
                    Ok(updated) => {
                        clear_attempt_backoff(&key);
                        mark_trae_strict_check_done(updated.id.as_str());
                        refreshed_any = true;
                        logger::log_info(&format!(
                            "[TokenKeeper][Trae] Chỉ làm mới hạn mức thành công: account_id={}, email={}",
                            updated.id, updated.email
                        ));
                    }
                    Err(err) => {
                        let backoff = trae_refresh_failure_backoff_seconds(err.as_str());
                        mark_attempt_failure_with_backoff(&key, backoff);
                        logger::log_warn(&format!(
                            "[TokenKeeper][Trae] Chỉ làm mới hạn mức thất bại, chuyển sang backoff {}s: account_id={}, error={}",
                            backoff, account.id, err
                        ));
                    }
                }
                continue;
            }

            match trae_account::refresh_account_async(&account.id).await {
                Ok(updated) => {
                    clear_attempt_backoff(&key);
                    mark_trae_strict_check_done(updated.id.as_str());
                    refreshed_any = true;
                    // Never inject while this account is live in a Trae process; inject itself
                    // also refuses live storage, but skip early for clearer logs.
                    if current_id.as_deref() == Some(updated.id.as_str()) {
                        if protection_map.contains_key(updated.id.as_str()) {
                            logger::log_info(&format!(
                                "[TokenKeeper][Trae] Tài khoản đang được bảo vệ khi chạy, bỏ qua ghi ngược cục bộ: account_id={}",
                                updated.id
                            ));
                        } else {
                            let platform = trae_account::resolve_account_platform_kind(&updated);
                            if process::is_trae_running_for_platform(platform) {
                                logger::log_info(&format!(
                                    "[TokenKeeper][Trae] {} đang chạy, bỏ qua ghi ngược cục bộ cho tài khoản hiện tại: account_id={}",
                                    platform.display_name(),
                                    updated.id
                                ));
                            } else if let Err(err) =
                                trae_account::inject_to_trae_for_platform(platform, &updated.id)
                            {
                                logger::log_warn(&format!(
                                    "[TokenKeeper][Trae] Ghi ngược đăng nhập cục bộ hiện tại thất bại: account_id={}, error={}",
                                    updated.id, err
                                ));
                            }
                        }
                    }
                    logger::log_info(&format!(
                        "[TokenKeeper][Trae] Giữ sống Token thành công: account_id={}, email={}",
                        updated.id, updated.email
                    ));
                }
                Err(err) => {
                    let backoff = trae_refresh_failure_backoff_seconds(err.as_str());
                    mark_attempt_failure_with_backoff(&key, backoff);
                    logger::log_warn(&format!(
                        "[TokenKeeper][Trae] Giữ sống Token thất bại, chuyển sang chờ lùi {}s: account_id={}, error={}",
                        backoff, account.id, err
                    ));
                }
            }
            continue;
        }

        if current_id.as_deref() != Some(account.id.as_str()) {
            continue;
        }
        if !should_run_trae_strict_check(account.id.as_str()) {
            continue;
        }

        let strict_key = format!("trae_strict:{}", account.id);
        if !allow_attempt(&strict_key) {
            continue;
        }

        match trae_account::check_login_token(&account.id).await {
            Ok(verdict) => {
                clear_attempt_backoff(&strict_key);
                mark_trae_strict_check_done(account.id.as_str());
                if verdict.is_valid {
                    logger::log_info(&format!(
                        "[TokenKeeper][Trae] Xác thực nghiêm ngặt đạt: account_id={}",
                        account.id
                    ));
                } else {
                    logger::log_warn(&format!(
                        "[TokenKeeper][Trae] Xác thực nghiêm ngặt không đạt: account_id={}, error_code={}, is_login={}",
                        account.id,
                        verdict.error_code.as_deref().unwrap_or("-"),
                        verdict
                            .is_login
                            .map(|value| if value { "true" } else { "false" })
                            .unwrap_or("-")
                    ));
                }
            }
            Err(err) => {
                mark_attempt_failure(&strict_key);
                logger::log_warn(&format!(
                    "[TokenKeeper][Trae] Xác thực nghiêm ngặt thất bại, chuyển sang chờ lùi: account_id={}, error={}",
                    account.id, err
                ));
            }
        }
    }

    refreshed_any
}
