use std::time::Instant;
use tauri::{AppHandle, Emitter};

use crate::models::zed::{ZedAccount, ZedOAuthStartResponse, ZedRuntimeStatus};
use crate::modules::{logger, zed_account, zed_instance, zed_oauth};

#[tauri::command(async)]
pub fn list_zed_accounts() -> Result<Vec<ZedAccount>, String> {
    zed_account::list_accounts_checked()
}

#[tauri::command(async)]
pub fn delete_zed_account(app: AppHandle, account_id: String) -> Result<(), String> {
    zed_account::remove_account(&account_id)?;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(())
}

#[tauri::command(async)]
pub fn delete_zed_accounts(app: AppHandle, account_ids: Vec<String>) -> Result<(), String> {
    zed_account::remove_accounts(&account_ids)?;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(())
}

#[tauri::command(async)]
pub fn import_zed_from_json(
    app: AppHandle,
    json_content: String,
) -> Result<Vec<ZedAccount>, String> {
    let accounts = zed_account::import_from_json(&json_content)?;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(accounts)
}

#[tauri::command]
pub async fn import_zed_from_local(app: AppHandle) -> Result<Vec<ZedAccount>, String> {
    let account = zed_account::import_from_local().await?;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(vec![account])
}

#[tauri::command(async)]
pub fn export_zed_accounts(account_ids: Vec<String>) -> Result<String, String> {
    zed_account::export_accounts(&account_ids)
}

#[tauri::command]
pub async fn refresh_zed_token(app: AppHandle, account_id: String) -> Result<ZedAccount, String> {
    let started_at = Instant::now();
    logger::log_info(&format!(
        "[Zed Command] Bắt đầu làm mới tài khoản thủ công: account_id={}",
        account_id
    ));
    let account = zed_account::refresh_account(&account_id).await?;
    if let Err(err) = zed_account::run_quota_alert_if_needed() {
        logger::log_warn(&format!("[QuotaAlert][Zed] Kiểm tra cảnh báo sau khi làm mới thất bại: {}", err));
    }
    let _ = crate::modules::tray::update_tray_menu(&app);
    logger::log_info(&format!(
        "[Zed Command] Làm mới tài khoản thủ công hoàn tất: account_id={}, elapsed={}ms",
        account.id,
        started_at.elapsed().as_millis()
    ));
    Ok(account)
}

#[tauri::command]
pub async fn refresh_all_zed_tokens(app: AppHandle) -> Result<i32, String> {
    let started_at = Instant::now();
    logger::log_info("[Zed Command] Bắt đầu làm mới hàng loạt");
    let refreshed = zed_account::refresh_all_accounts().await?;
    if !refreshed.is_empty() {
        if let Err(err) = zed_account::run_quota_alert_if_needed() {
            logger::log_warn(&format!(
                "[QuotaAlert][Zed] Kiểm tra cảnh báo sau khi làm mới toàn bộ thất bại: {}",
                err
            ));
        }
    }
    let _ = crate::modules::tray::update_tray_menu(&app);
    logger::log_info(&format!(
        "[Zed Command] Làm mới hàng loạt hoàn tất: refreshed={}, elapsed={}ms",
        refreshed.len(),
        started_at.elapsed().as_millis()
    ));
    Ok(refreshed.len() as i32)
}

#[tauri::command(async)]
pub fn update_zed_account_tags(
    account_id: String,
    tags: Vec<String>,
) -> Result<ZedAccount, String> {
    zed_account::update_account_tags(&account_id, tags)
}

#[tauri::command]
pub async fn zed_oauth_login_start() -> Result<ZedOAuthStartResponse, String> {
    let started_at = Instant::now();
    logger::log_info("[Zed OAuth] Kích hoạt lệnh start");
    let result = zed_oauth::start_login().await;
    match &result {
        Ok(response) => logger::log_info(&format!(
            "[Zed OAuth] Lệnh start hoàn tất: login_id={}, elapsed={}ms",
            response.login_id,
            started_at.elapsed().as_millis()
        )),
        Err(err) => logger::log_warn(&format!(
            "[Zed OAuth] Lệnh start thất bại: elapsed={}ms, error={}",
            started_at.elapsed().as_millis(),
            err
        )),
    }
    result
}

#[tauri::command(async)]
pub fn zed_oauth_login_peek() -> Option<ZedOAuthStartResponse> {
    zed_oauth::peek_pending_login()
}

#[tauri::command]
pub async fn zed_oauth_login_complete(
    app: AppHandle,
    login_id: String,
) -> Result<ZedAccount, String> {
    let started_at = Instant::now();
    logger::log_info(&format!(
        "[Zed OAuth] Kích hoạt lệnh complete: login_id={}",
        login_id
    ));
    let account = zed_oauth::complete_login(&login_id).await?;
    let _ = crate::modules::tray::update_tray_menu(&app);
    logger::log_info(&format!(
        "[Zed OAuth] Lệnh complete hoàn tất: account_id={}, elapsed={}ms",
        account.id,
        started_at.elapsed().as_millis()
    ));
    Ok(account)
}

#[tauri::command(async)]
pub fn zed_oauth_login_cancel(login_id: Option<String>) -> Result<(), String> {
    zed_oauth::cancel_login(login_id.as_deref())
}

#[tauri::command(async)]
pub fn zed_oauth_submit_callback_url(login_id: String, callback_url: String) -> Result<(), String> {
    zed_oauth::submit_callback_url(login_id.as_str(), callback_url.as_str())
}

#[tauri::command]
pub async fn inject_zed_account(app: AppHandle, account_id: String) -> Result<String, String> {
    let started_at = Instant::now();
    logger::log_info(&format!(
        "[Zed Switch] Bắt đầu chuyển tài khoản: account_id={}",
        account_id
    ));

    let account = zed_account::inject_account(&account_id)?;
    zed_account::touch_last_used(&account_id)?;
    let restart_result = crate::modules::platform_account_proxy::launch(
        "zed", Some(&account_id), zed_instance::restart_default_session,
    ).await;
    let _ = crate::modules::tray::update_tray_menu(&app);

    match restart_result {
        Ok(_) => {
            logger::log_info(&format!(
                "[Zed Switch] Chuyển tài khoản thành công: account_id={}, github_login={}, elapsed={}ms",
                account.id,
                account.github_login,
                started_at.elapsed().as_millis()
            ));
            Ok(format!("Chuyển đổi hoàn tất: {}", account.github_login))
        }
        Err(err) => {
            if err.starts_with("APP_PATH_NOT_FOUND:") {
                let _ = app.emit(
                    "app:path_missing",
                    serde_json::json!({
                        "app": "zed",
                        "retry": { "kind": "launchOnly" }
                    }),
                );
                logger::log_warn(&format!(
                    "[Zed Switch] Chuyển tài khoản xong nhưng khởi động lại thất bại: account_id={}, err={}",
                    account.id, err
                ));
                return Ok(format!("Chuyển xong, nhưng khởi động lại Zed thất bại: {}", err));
            }
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn zed_logout_current_account(app: AppHandle) -> Result<String, String> {
    zed_account::clear_current_runtime_account()?;
    let restart_result = zed_instance::restart_default_session();
    let _ = crate::modules::tray::update_tray_menu(&app);

    match restart_result {
        Ok(_) => Ok("Đã đăng xuất tài khoản Zed hiện tại".to_string()),
        Err(err) => {
            if err.starts_with("APP_PATH_NOT_FOUND:") {
                let _ = app.emit(
                    "app:path_missing",
                    serde_json::json!({
                        "app": "zed",
                        "retry": { "kind": "default" }
                    }),
                );
                return Ok(format!("Đã đăng xuất tài khoản Zed hiện tại, nhưng khởi động lại Zed thất bại: {}", err));
            }
            Err(err)
        }
    }
}

#[tauri::command(async)]
pub fn zed_get_runtime_status() -> Result<ZedRuntimeStatus, String> {
    Ok(zed_instance::get_runtime_status())
}

#[tauri::command]
pub async fn zed_start_default_session() -> Result<ZedRuntimeStatus, String> {
    let account = zed_account::resolve_current_account_id();
    crate::modules::platform_account_proxy::launch("zed", account.as_deref(), zed_instance::start_default_session).await
}

#[tauri::command(async)]
pub fn zed_stop_default_session() -> Result<ZedRuntimeStatus, String> {
    zed_instance::stop_default_session()
}

#[tauri::command]
pub async fn zed_restart_default_session() -> Result<ZedRuntimeStatus, String> {
    let account = zed_account::resolve_current_account_id();
    crate::modules::platform_account_proxy::launch("zed", account.as_deref(), zed_instance::restart_default_session).await
}

#[tauri::command(async)]
pub fn zed_focus_default_session() -> Result<ZedRuntimeStatus, String> {
    zed_instance::focus_default_session()
}
