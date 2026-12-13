use std::collections::HashSet;
use std::sync::{LazyLock, Mutex};
use std::time::Instant;
use tauri::{AppHandle, Emitter};

use crate::models::cursor::CursorAccount;
use crate::modules::{cursor_account, cursor_oauth, logger};

#[tauri::command]
pub async fn list_cursor_accounts() -> Result<Vec<CursorAccount>, String> {
    tauri::async_runtime::spawn_blocking(cursor_account::list_accounts_checked)
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command(async)]
pub fn delete_cursor_account(account_id: String) -> Result<(), String> {
    cursor_account::remove_account(&account_id)
}

#[tauri::command(async)]
pub fn delete_cursor_accounts(account_ids: Vec<String>) -> Result<(), String> {
    cursor_account::remove_accounts(&account_ids)
}

#[tauri::command(async)]
pub fn import_cursor_from_json(json_content: String) -> Result<Vec<CursorAccount>, String> {
    cursor_account::import_from_json(&json_content)
}

#[tauri::command(async)]
pub fn import_cursor_from_local(app: AppHandle) -> Result<Vec<CursorAccount>, String> {
    match cursor_account::import_from_local()? {
        Some(account) => {
            let _ = crate::modules::tray::update_tray_menu(&app);
            Ok(vec![account])
        }
        None => Err("Không tìm thấy thông tin đăng nhập Cursor cục bộ".to_string()),
    }
}

#[tauri::command(async)]
pub fn export_cursor_accounts(account_ids: Vec<String>) -> Result<String, String> {
    cursor_account::export_accounts(&account_ids)
}

#[tauri::command]
pub async fn refresh_cursor_token(
    app: AppHandle,
    account_id: String,
) -> Result<CursorAccount, String> {
    let started_at = Instant::now();
    logger::log_info(&format!(
        "[Cursor Command] Bắt đầu làm mới tài khoản thủ công: account_id={}",
        account_id
    ));

    match cursor_account::refresh_account_async(&account_id).await {
        Ok(account) => {
            if let Err(e) = cursor_account::run_quota_alert_if_needed() {
                logger::log_warn(&format!("[QuotaAlert][Cursor] Kiểm tra cảnh báo thất bại: {}", e));
            }
            let _ = crate::modules::tray::update_tray_menu(&app);
            logger::log_info(&format!(
                "[Cursor Command] Làm mới hoàn tất: account_id={}, email={}, elapsed={}ms",
                account.id,
                account.email,
                started_at.elapsed().as_millis()
            ));
            Ok(account)
        }
        Err(err) => {
            logger::log_warn(&format!(
                "[Cursor Command] Làm mới thất bại: account_id={}, elapsed={}ms, error={}",
                account_id,
                started_at.elapsed().as_millis(),
                err
            ));
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn refresh_all_cursor_tokens(app: AppHandle) -> Result<i32, String> {
    let started_at = Instant::now();
    logger::log_info("[Cursor Command] Bắt đầu làm mới hàng loạt");

    let results = cursor_account::refresh_all_tokens().await?;
    let success_count = results.iter().filter(|(_, r)| r.is_ok()).count();
    finish_cursor_batch_refresh(&app, success_count, started_at);
    Ok(success_count as i32)
}

#[tauri::command]
pub async fn retry_cursor_failed_quotas(app: AppHandle, account_ids: Vec<String>) -> Vec<String> {
    let started_at = Instant::now();
    let mut seen = HashSet::new();
    let ids = account_ids
        .into_iter()
        .filter(|id| seen.insert(id.clone()))
        .collect();
    let results = cursor_account::refresh_tokens_for_ids(ids).await;
    let total = results.len();
    let failed_ids = failed_cursor_quota_refresh_ids(results);
    finish_cursor_batch_refresh(&app, total - failed_ids.len(), started_at);
    failed_ids
}

fn failed_cursor_quota_refresh_ids(
    results: Vec<(String, Result<CursorAccount, String>)>,
) -> Vec<String> {
    results
        .into_iter()
        .filter_map(|(id, result)| match result {
            Ok(account) if account.quota_query_last_error.is_none() => None,
            _ => Some(id),
        })
        .collect()
}

fn finish_cursor_batch_refresh(app: &AppHandle, success_count: usize, started_at: Instant) {
    if success_count > 0 {
        if let Err(e) = cursor_account::run_quota_alert_if_needed() {
            logger::log_warn(&format!(
                "[QuotaAlert][Cursor] Kiểm tra cảnh báo sau khi làm mới toàn bộ thất bại: {}",
                e
            ));
        }
    }

    let _ = crate::modules::tray::update_tray_menu(app);
    logger::log_info(&format!(
        "[Cursor Command] Làm mới hàng loạt hoàn tất: success={}, elapsed={}ms",
        success_count,
        started_at.elapsed().as_millis()
    ));
}

#[tauri::command(async)]
pub fn add_cursor_account_with_token(
    app: AppHandle,
    access_token: String,
) -> Result<CursorAccount, String> {
    let access_token = cursor_account::normalize_pasted_access_token(&access_token)?;
    let email = "unknown".to_string();
    let payload = crate::models::cursor::CursorImportPayload {
        email,
        auth_id: None,
        name: None,
        access_token,
        refresh_token: None,
        membership_type: None,
        subscription_status: None,
        sign_up_type: None,
        cursor_auth_raw: None,
        cursor_usage_raw: None,
        status: None,
        status_reason: None,
    };
    let account = cursor_account::upsert_account(payload)?;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(account)
}

#[tauri::command]
pub async fn update_cursor_account_tags(
    account_id: String,
    tags: Vec<String>,
) -> Result<CursorAccount, String> {
    cursor_account::update_account_tags(&account_id, tags)
}

#[tauri::command(async)]
pub fn get_cursor_accounts_index_path() -> Result<String, String> {
    cursor_account::accounts_index_path_string()
}

#[tauri::command(async)]
pub fn cursor_oauth_login_start() -> Result<cursor_oauth::CursorOAuthStartResponse, String> {
    logger::log_info("[Cursor Command] Bắt đầu đăng nhập OAuth");
    cursor_oauth::start_login()
}

#[tauri::command]
pub async fn cursor_oauth_login_complete(
    app: AppHandle,
    login_id: String,
) -> Result<CursorAccount, String> {
    logger::log_info(&format!(
        "[Cursor Command] Đang chờ hoàn tất OAuth: login_id={}",
        login_id
    ));
    let payload = cursor_oauth::complete_login(&login_id).await?;
    let account = cursor_account::upsert_account(payload)?;

    let _ = crate::modules::tray::update_tray_menu(&app);
    schedule_cursor_oauth_refresh(app, account.id.clone());
    logger::log_info(&format!(
        "[Cursor Command] Đăng nhập OAuth hoàn tất: account_id={}, email={}",
        account.id, account.email
    ));
    Ok(account)
}

fn schedule_cursor_oauth_refresh(app: AppHandle, account_id: String) {
    static ACTIVE: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(|| Mutex::new(HashSet::new()));
    let started = ACTIVE
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .insert(account_id.clone());
    if !started {
        return;
    }
    tauri::async_runtime::spawn(async move {
        if let Err(error) = cursor_account::refresh_account_async(&account_id).await {
            logger::log_warn(&format!("[Cursor OAuth] Tự động làm mới hạn mức sau khi đăng nhập thất bại: {error}"));
        }
        ACTIVE
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .remove(&account_id);
        let _ = crate::modules::tray::update_tray_menu(&app);
        let _ = app.emit(
            "accounts:changed",
            serde_json::json!({"platformId":"cursor", "accountId":account_id, "reason":"oauth-refresh"}),
        );
    });
}

#[tauri::command(async)]
pub fn cursor_oauth_login_cancel(login_id: Option<String>) -> Result<(), String> {
    logger::log_info(&format!(
        "[Cursor Command] Đã hủy OAuth: login_id={}",
        login_id.as_deref().unwrap_or("<none>")
    ));
    cursor_oauth::cancel_login(login_id.as_deref())
}

#[tauri::command]
pub async fn inject_cursor_account(app: AppHandle, account_id: String) -> Result<String, String> {
    let started_at = Instant::now();
    logger::log_info(&format!(
        "[Cursor Switch] Bắt đầu chuyển tài khoản: account_id={}",
        account_id
    ));

    let account = cursor_account::load_account(&account_id)
        .ok_or_else(|| format!("Cursor account not found: {}", account_id))?;


    let db_path = cursor_account::get_default_cursor_state_db_path()?;
    let written_before_start = db_path.is_file();
    if written_before_start {
        cursor_account::inject_to_cursor(&account_id)?;
        crate::modules::provider_current_state::set_current_account_id("cursor", Some(&account_id))?;
    }

    if let Err(err) = crate::modules::cursor_instance::update_default_settings(
        Some(Some(account_id.clone())),
        None,
        Some(false),
    ) {
        if !written_before_start {
            return Err(err);
        }
        logger::log_warn(&format!("Cập nhật tài khoản liên kết phiên bản mặc định Cursor thất bại: {}", err));
    }

    let launch_warning =
        match crate::commands::cursor_instance::cursor_start_instance("__default__".to_string())
            .await
        {
            Ok(_) => {
                if !written_before_start {
                    crate::modules::provider_current_state::set_current_account_id("cursor", Some(&account_id))?;
                }
                None
            },
            Err(err) => {
                if written_before_start && (err.starts_with("APP_PATH_NOT_FOUND:") || err.contains("启动 Cursor 失败")) {
                    logger::log_warn(&format!("Khởi chạy phiên bản mặc định Cursor thất bại: {}", err));
                    if err.starts_with("APP_PATH_NOT_FOUND:") || err.contains("APP_PATH_NOT_FOUND:")
                    {
                        let _ = app.emit(
                            "app:path_missing",
                            serde_json::json!({ "app": "cursor", "retry": { "kind": "launchOnly" } }),
                        );
                    }
                    Some(err)
                } else {
                    return Err(err);
                }
            }
        };

    let _ = crate::modules::tray::update_tray_menu(&app);

    if let Some(err) = launch_warning {
        logger::log_warn(&format!(
            "[Cursor Switch] Chuyển tài khoản hoàn tất nhưng khởi chạy thất bại: account_id={}, email={}, elapsed={}ms, error={}",
            account.id,
            account.email,
            started_at.elapsed().as_millis(),
            err
        ));
        Ok(format!("Chuyển hoàn tất, nhưng khởi chạy Cursor thất bại: {}", err))
    } else {
        logger::log_info(&format!(
            "[Cursor Switch] Chuyển tài khoản thành công: account_id={}, email={}, elapsed={}ms",
            account.id,
            account.email,
            started_at.elapsed().as_millis()
        ));
        Ok(format!("Chuyển đổi hoàn tất: {}", account.email))
    }
}
