use std::collections::BTreeMap;
use std::time::Instant;
use tauri::{AppHandle, Emitter};

use crate::models::trae::{TraeAccount, TraeOAuthStartResponse};
use crate::modules::{logger, trae_account, trae_auto_checkin, trae_oauth};

fn resolve_trae_refresh_protection_map(
    accounts: &[TraeAccount],
) -> BTreeMap<String, Option<std::path::PathBuf>> {
    trae_account::resolve_running_account_refresh_protection_map(accounts)
}

#[tauri::command]
pub async fn list_trae_accounts() -> Result<Vec<TraeAccount>, String> {
    tauri::async_runtime::spawn_blocking(trae_account::list_accounts_checked)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command(async)]
pub fn delete_trae_account(account_id: String) -> Result<(), String> {
    trae_account::remove_account(&account_id)
}

#[tauri::command(async)]
pub fn delete_trae_accounts(account_ids: Vec<String>) -> Result<(), String> {
    trae_account::remove_accounts(&account_ids)
}

#[tauri::command(async)]
pub fn import_trae_from_json(json_content: String) -> Result<Vec<TraeAccount>, String> {
    trae_account::import_from_json(&json_content)
}

#[tauri::command]
pub async fn import_trae_from_local(
    app: AppHandle,
    platform_id: Option<String>,
) -> Result<Vec<TraeAccount>, String> {
    let platform = trae_account::TraePlatformKind::parse(platform_id.as_deref())?;
    match trae_account::import_from_local_for_platform(platform)? {
        Some(mut account) => {
            match trae_account::refresh_account_async(account.id.as_str()).await {
                Ok(refreshed) => account = refreshed,
                Err(err) => {
                    logger::log_warn(&format!(
                        "[Trae Import] Tự động làm mới hạn mức sau khi nhập cục bộ thất bại: {}",
                        err
                    ));
                }
            }
            let _ = crate::modules::tray::update_tray_menu(&app);
            Ok(vec![account])
        }
        None => Err(format!("Không tìm thấy thông tin đăng nhập {} cục bộ", platform.display_name())),
    }
}

#[tauri::command]
pub async fn trae_oauth_login_start(
    platform_id: Option<String>,
) -> Result<TraeOAuthStartResponse, String> {
    let platform = trae_account::TraePlatformKind::parse(platform_id.as_deref())?;
    logger::log_info(&format!(
        "[Trae OAuth] Kích hoạt lệnh start: platform={}",
        platform.provider_key()
    ));
    trae_oauth::start_login(platform).await
}

#[tauri::command]
pub async fn trae_oauth_login_complete(
    app: AppHandle,
    login_id: String,
    platform_id: Option<String>,
) -> Result<TraeAccount, String> {
    let platform = trae_account::TraePlatformKind::parse(platform_id.as_deref())?;
    logger::log_info(&format!(
        "[Trae OAuth] Kích hoạt lệnh complete: platform={}, login_id={}",
        platform.provider_key(),
        login_id
    ));

    let payload = trae_oauth::complete_login(login_id.as_str(), platform).await?;
    let mut account = trae_account::upsert_account(payload)?;

    match trae_account::refresh_account_async(account.id.as_str()).await {
        Ok(refreshed) => account = refreshed,
        Err(err) => {
            logger::log_warn(&format!("[Trae OAuth] Tự động làm mới hạn mức sau khi đăng nhập thất bại: {}", err));
        }
    }

    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(account)
}

#[tauri::command(async)]
pub fn trae_oauth_login_cancel(
    login_id: Option<String>,
    platform_id: Option<String>,
) -> Result<(), String> {
    let platform = trae_account::TraePlatformKind::parse(platform_id.as_deref())?;
    logger::log_info(&format!(
        "[Trae OAuth] Kích hoạt lệnh cancel: platform={}, login_id={}",
        platform.provider_key(),
        login_id.as_deref().unwrap_or("<none>")
    ));
    trae_oauth::cancel_login(login_id.as_deref(), platform)
}

#[tauri::command(async)]
pub fn trae_oauth_submit_callback_url(
    login_id: String,
    callback_url: String,
    platform_id: Option<String>,
) -> Result<(), String> {
    let platform = trae_account::TraePlatformKind::parse(platform_id.as_deref())?;
    trae_oauth::submit_callback_url(login_id.as_str(), callback_url.as_str(), platform)
}

#[tauri::command(async)]
pub fn export_trae_accounts(account_ids: Vec<String>) -> Result<String, String> {
    trae_account::export_accounts(&account_ids)
}

#[tauri::command]
pub async fn refresh_trae_token(app: AppHandle, account_id: String) -> Result<TraeAccount, String> {
    let started_at = Instant::now();
    logger::log_info(&format!(
        "[Trae Command] Bắt đầu làm mới tài khoản thủ công: account_id={}",
        account_id
    ));

    if let Ok(accounts) = trae_account::list_accounts_checked() {
        let protection_map = resolve_trae_refresh_protection_map(&accounts);
        if let Some(storage_path) = protection_map.get(account_id.as_str()) {
            logger::log_info(&format!(
                "[Trae Command] Trùng tài khoản phiên bản đang chạy, chuyển sang chỉ làm mới hạn mức: account_id={}, storage_path={}",
                account_id,
                storage_path
                    .as_ref()
                    .map(|path| path.display().to_string())
                    .unwrap_or_else(|| "-".to_string())
            ));
            let result = trae_account::refresh_account_usage_only_async(
                &account_id,
                storage_path.as_deref(),
            )
            .await;
            match &result {
                Ok(account) => {
                    let _ = crate::modules::tray::update_tray_menu(&app);
                    logger::log_info(&format!(
                        "[Trae Command] Chỉ làm mới hạn mức hoàn tất: account_id={}, email={}, elapsed={}ms",
                        account.id,
                        account.email,
                        started_at.elapsed().as_millis()
                    ));
                }
                Err(err) => {
                    logger::log_warn(&format!(
                        "[Trae Command] Chỉ làm mới hạn mức thất bại: account_id={}, elapsed={}ms, error={}",
                        account_id,
                        started_at.elapsed().as_millis(),
                        err
                    ));
                }
            }
            return result;
        }
    }

    match trae_account::refresh_account_async(&account_id).await {
        Ok(account) => {
            let _ = crate::modules::tray::update_tray_menu(&app);
            logger::log_info(&format!(
                "[Trae Command] Làm mới hoàn tất: account_id={}, email={}, elapsed={}ms",
                account.id,
                account.email,
                started_at.elapsed().as_millis()
            ));
            Ok(account)
        }
        Err(err) => {
            logger::log_warn(&format!(
                "[Trae Command] Làm mới thất bại: account_id={}, elapsed={}ms, error={}",
                account_id,
                started_at.elapsed().as_millis(),
                err
            ));
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn refresh_all_trae_tokens(app: AppHandle) -> Result<i32, String> {
    let started_at = Instant::now();
    logger::log_info("[Trae Command] Bắt đầu làm mới hàng loạt");

    let accounts = trae_account::list_accounts_checked()?;
    let protection_map = resolve_trae_refresh_protection_map(&accounts);
    let mut success_count = 0;

    for account in accounts {
        if let Some(storage_path) = protection_map.get(account.id.as_str()) {
            logger::log_info(&format!(
                "[Trae Command] Làm mới hàng loạt trùng tài khoản phiên bản đang chạy, chuyển sang chỉ làm mới hạn mức: account_id={}, storage_path={}",
                account.id,
                storage_path
                    .as_ref()
                    .map(|path| path.display().to_string())
                    .unwrap_or_else(|| "-".to_string())
            ));
            match trae_account::refresh_account_usage_only_async(
                account.id.as_str(),
                storage_path.as_deref(),
            )
            .await
            {
                Ok(_) => {
                    success_count += 1;
                }
                Err(err) => {
                    logger::log_warn(&format!(
                        "[Trae Command] Chỉ làm mới hạn mức hàng loạt thất bại: account_id={}, error={}",
                        account.id, err
                    ));
                }
            }
            continue;
        }

        match trae_account::refresh_account_async(account.id.as_str()).await {
            Ok(_) => {
                success_count += 1;
            }
            Err(err) => {
                logger::log_warn(&format!(
                    "[Trae Command] Làm mới hàng loạt thất bại: account_id={}, error={}",
                    account.id, err
                ));
            }
        }
    }

    let _ = crate::modules::tray::update_tray_menu(&app);

    logger::log_info(&format!(
        "[Trae Command] Làm mới hàng loạt hoàn tất: success={}, elapsed={}ms",
        success_count,
        started_at.elapsed().as_millis()
    ));
    Ok(success_count as i32)
}

#[tauri::command]
pub async fn refresh_trae_tokens_for_platform(
    app: AppHandle,
    platform_id: Option<String>,
) -> Result<i32, String> {
    let started_at = Instant::now();
    let platform = trae_account::TraePlatformKind::parse(platform_id.as_deref())?;
    logger::log_info(&format!(
        "[Trae Command] platform batch refresh start: platform={}",
        platform.provider_key()
    ));

    let results = trae_account::refresh_tokens_for_platform(platform).await?;
    let success_count = results.iter().filter(|(_, result)| result.is_ok()).count();
    for (account_id, result) in results {
        if let Err(err) = result {
            logger::log_warn(&format!(
                "[Trae Command] platform batch refresh failed: platform={}, account_id={}, error={}",
                platform.provider_key(),
                account_id,
                err
            ));
        }
    }

    let _ = crate::modules::tray::update_tray_menu(&app);

    logger::log_info(&format!(
        "[Trae Command] platform batch refresh done: platform={}, success={}, elapsed={}ms",
        platform.provider_key(),
        success_count,
        started_at.elapsed().as_millis()
    ));
    Ok(success_count as i32)
}

#[tauri::command(async)]
pub fn add_trae_account_with_token(
    app: AppHandle,
    access_token: String,
) -> Result<TraeAccount, String> {
    let payload = crate::models::trae::TraeImportPayload {
        email: "unknown".to_string(),
        user_id: None,
        nickname: None,
        access_token,
        refresh_token: None,
        token_type: None,
        expires_at: None,
        plan_type: None,
        plan_reset_at: None,
        trae_auth_raw: None,
        trae_profile_raw: None,
        trae_entitlement_raw: None,
        trae_usage_raw: None,
        trae_server_raw: None,
        trae_usertag_raw: None,
        status: None,
        status_reason: None,
    };
    let account = trae_account::upsert_account(payload)?;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(account)
}

#[tauri::command]
pub async fn update_trae_account_tags(
    account_id: String,
    tags: Vec<String>,
) -> Result<TraeAccount, String> {
    trae_account::update_account_tags(&account_id, tags)
}

#[tauri::command(async)]
pub fn get_trae_accounts_index_path() -> Result<String, String> {
    trae_account::accounts_index_path_string()
}

#[tauri::command]
pub async fn inject_trae_account(
    app: AppHandle,
    account_id: String,
    platform_id: Option<String>,
) -> Result<String, String> {
    switch_trae(app, account_id, platform_id, false).await
}

pub(crate) async fn switch_trae(
    app: AppHandle,
    account_id: String,
    platform_id: Option<String>,
    require_binding: bool,
) -> Result<String, String> {
    let platform = trae_account::TraePlatformKind::parse(platform_id.as_deref())?;
    let platform_key = platform.provider_key();
    let platform_label = platform.display_name();
    let started_at = Instant::now();
    logger::log_info(&format!(
        "[Trae Switch] Bắt đầu chuyển tài khoản: platform={}, account_id={}",
        platform_key, account_id
    ));

    let existing = trae_account::load_account(&account_id)
        .ok_or_else(|| format!("Trae account not found: {}", account_id))?;
    logger::log_info(&format!(
        "[Trae Switch] Làm mới tài khoản trước khi chuyển: account_id={}, email={}",
        existing.id, existing.email
    ));
    // Token refresh is best-effort on switch. Expired ExchangeToken must not block
    // inject + relaunch; local credentials can still be written and Trae may re-auth.
    let mut refresh_warning: Option<String> = None;
    let account = {
        let refresh_result = if let Ok(accounts) = trae_account::list_accounts_checked() {
            let protection_map = resolve_trae_refresh_protection_map(&accounts);
            if let Some(storage_path) = protection_map.get(account_id.as_str()) {
                logger::log_info(&format!(
                    "[Trae Switch] Trùng bảo vệ tài khoản đang chạy trước khi chuyển, chuyển sang chỉ làm mới hạn mức: platform={}, account_id={}, storage_path={}",
                    platform_key,
                    account_id,
                    storage_path
                        .as_ref()
                        .map(|path| path.display().to_string())
                        .unwrap_or_else(|| "-".to_string())
                ));
                trae_account::refresh_account_usage_only_async(&account_id, storage_path.as_deref())
                    .await
            } else {
                trae_account::refresh_account_async(&account_id).await
            }
        } else {
            trae_account::refresh_account_async(&account_id).await
        };
        match refresh_result {
            Ok(account) => account,
            Err(err) => {
                logger::log_warn(&format!(
                    "[Trae Switch] Làm mới trước khi chuyển thất bại, tiếp tục nạp bộ nhớ đệm cục bộ và khởi chạy: platform={}, account_id={}, email={}, error={}",
                    platform_key, existing.id, existing.email, err
                ));
                refresh_warning = Some(err);
                existing
            }
        }
    };

    if let Err(err) = crate::modules::process::close_trae_platform_default(platform_key, 20) {
        logger::log_warn(&format!(
            "[Trae Switch] Đóng tiến trình {} cũ thất bại, hủy chuyển tài khoản: {}",
            platform_label, err
        ));
        return Err(format!(
            "{} đang chạy và không thể đóng bình thường ({}). Vui lòng đóng {} trước rồi thử chuyển tài khoản lại.",
            platform_label, err, platform_label
        ));
    }

    crate::modules::provider_current_state::set_current_account_id(
        platform_key,
        Some(account_id.as_str()),
    )?;

    let launch_warning = {
        if let Err(err) = crate::modules::trae_instance::update_default_settings_for_platform(
            platform,
            Some(Some(account_id.clone())),
            None,
            Some(false),
        ) {
            if require_binding {
                return Err(err);
            }
            logger::log_warn(&format!(
                "Cập nhật tài khoản liên kết phiên bản {} mặc định thất bại: {}",
                platform_label, err
            ));
        }

        match crate::commands::trae_instance::trae_start_instance(
            Some(platform_key.to_string()),
            "__default__".to_string(),
        )
        .await
        {
            Ok(_) => None,
            Err(err) => {
                if err.starts_with("APP_PATH_MISSING_AFTER_SWITCH:")
                    || err.contains("启动 Trae 失败")
                    || (err.contains("启动 ") && err.contains("失败"))
                {
                    logger::log_warn(&format!("Khởi chạy phiên bản {} mặc định thất bại: {}", platform_label, err));
                    if err.starts_with("APP_PATH_MISSING_AFTER_SWITCH:") {
                        let _ = app.emit(
                            "app:path_missing",
                            serde_json::json!({ "app": platform_key, "retry": { "kind": "launchOnly" } }),
                        );
                    }
                    Some(err)
                } else {
                    return Err(err);
                }
            }
        }
    };

    let _ = crate::modules::tray::update_tray_menu(&app);
    let refresh_note = refresh_warning
        .as_ref()
        .map(|err| {
            if err.contains("会话已过期") || err.contains("未认证") || err.contains("ExchangeToken")
            {
                "Token đã hết hạn, đã chuyển tài khoản bằng bộ nhớ đệm cục bộ; nếu Trae vẫn chưa đăng nhập vui lòng đăng nhập lại trong ứng dụng".to_string()
            } else {
                format!("Làm mới trước khi chuyển tài khoản thất bại: {}", err)
            }
        })
        .unwrap_or_default();

    if let Some(err) = launch_warning {
        logger::log_warn(&format!(
            "[Trae Switch] Chuyển tài khoản xong nhưng khởi chạy thất bại: platform={}, account_id={}, email={}, elapsed={}ms, error={}, refresh={:?}",
            platform_key,
            account.id,
            account.email,
            started_at.elapsed().as_millis(),
            err,
            refresh_warning
        ));
        let mut msg = format!("Chuyển xong, nhưng khởi chạy {} thất bại: {}", platform_label, err);
        if !refresh_note.is_empty() {
            msg.push_str("；");
            msg.push_str(&refresh_note);
        }
        Ok(msg)
    } else {
        logger::log_info(&format!(
            "[Trae Switch] Chuyển tài khoản thành công: platform={}, account_id={}, email={}, elapsed={}ms, refresh={:?}",
            platform_key,
            account.id,
            account.email,
            started_at.elapsed().as_millis(),
            refresh_warning
        ));
        let mut msg = format!("Chuyển đổi hoàn tất: {}", account.email);
        if !refresh_note.is_empty() {
            msg.push_str("；");
            msg.push_str(&refresh_note);
        }
        Ok(msg)
    }
}

// ============ 签到功能命令 ============

/// 获取 Trae 账号的今日签到状态
#[tauri::command]
pub async fn get_trae_checkin_status(
    account_id: String,
) -> Result<trae_account::CheckinStatusResult, String> {
    let device_id = trae_auto_checkin::ensure_device_id_persisted(account_id.clone()).await?;
    trae_account::get_trae_checkin_status(&account_id, &device_id).await
}

/// 领取 Trae 账号的今日签到积分
#[tauri::command]
pub async fn claim_trae_checkin(
    account_id: String,
) -> Result<trae_account::CheckinStatusResult, String> {
    let device_id = trae_auto_checkin::ensure_device_id_persisted(account_id.clone()).await?;
    trae_account::claim_trae_checkin(&account_id, &device_id).await
}

// ============ 自动签到命令 ============

#[tauri::command]
pub async fn get_trae_auto_checkin_config() -> Result<trae_auto_checkin::TraeAutoCheckinConfig, String> {
    tauri::async_runtime::spawn_blocking(trae_auto_checkin::get_config_checked)
        .await
        .map_err(|error| format!("Tác vụ cấu hình tự động điểm danh thất bại: {error}"))?
}

#[tauri::command]
pub async fn migrate_trae_auto_checkin_config(
    legacy_config: trae_auto_checkin::TraeAutoCheckinConfig,
) -> Result<trae_auto_checkin::TraeAutoCheckinConfig, String> {
    tauri::async_runtime::spawn_blocking(move || {
        trae_auto_checkin::migrate_config_if_missing(&legacy_config)
    })
    .await
    .map_err(|error| format!("Tác vụ cấu hình tự động điểm danh thất bại: {error}"))?
}

#[tauri::command]
pub async fn save_trae_auto_checkin_config(
    config: trae_auto_checkin::TraeAutoCheckinConfig,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || trae_auto_checkin::save_config(&config))
        .await
        .map_err(|error| format!("Tác vụ cấu hình tự động điểm danh thất bại: {error}"))?
}

#[tauri::command]
pub async fn get_trae_auto_checkin_logs(
    retry: Option<bool>,
) -> Result<
    crate::modules::wakeup_history_store::HistoryRead<
        crate::modules::trae_auto_checkin::TraeAutoCheckinLogRecord,
    >,
    String,
> {
    tauri::async_runtime::spawn_blocking(move || {
        trae_auto_checkin::get_logs_checked(retry.unwrap_or(false))
    })
    .await
    .map_err(|error| format!("Tác vụ lịch sử điểm danh thất bại: {error}"))?
}

#[tauri::command]
pub async fn clear_trae_auto_checkin_logs() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(trae_auto_checkin::clear_logs)
        .await
        .map_err(|error| format!("Tác vụ lịch sử điểm danh thất bại: {error}"))?
}

#[tauri::command]
pub async fn run_trae_auto_checkin_now(app: AppHandle, force: bool) -> Result<String, String> {
    trae_auto_checkin::run_trae_auto_checkin_cycle_if_needed(&app, force).await
}
