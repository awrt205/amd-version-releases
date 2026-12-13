use serde::{Deserialize, Serialize};
use std::time::Instant;
use tauri::{AppHandle, Emitter};

use crate::models::windsurf::WindsurfAccount;
use crate::modules::{logger, windsurf_account, windsurf_oauth};

#[derive(Debug, Deserialize)]
pub struct WindsurfPasswordCredentialInput {
    pub email: String,
    pub password: String,
    #[serde(default)]
    pub source_line: Option<usize>,
}

#[derive(Debug, Serialize)]
pub struct WindsurfPasswordCredentialFailure {
    pub email: String,
    pub error: String,
    pub source_line: Option<usize>,
}

#[derive(Debug, Serialize)]
pub struct WindsurfPasswordBatchResult {
    pub accounts: Vec<WindsurfAccount>,
    pub success_count: usize,
    pub failed_count: usize,
    pub failures: Vec<WindsurfPasswordCredentialFailure>,
}

async fn add_windsurf_account_from_password(
    email: &str,
    password: &str,
) -> Result<WindsurfAccount, String> {
    let payload = windsurf_oauth::build_payload_from_password(email, password).await?;
    windsurf_account::upsert_account(payload)
}

#[tauri::command]
pub async fn list_windsurf_accounts() -> Result<Vec<WindsurfAccount>, String> {
    tauri::async_runtime::spawn_blocking(windsurf_account::list_accounts_checked)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command(async)]
pub fn delete_windsurf_account(account_id: String) -> Result<(), String> {
    windsurf_account::remove_account(&account_id)
}

#[tauri::command(async)]
pub fn delete_windsurf_accounts(account_ids: Vec<String>) -> Result<(), String> {
    windsurf_account::remove_accounts(&account_ids)
}

#[tauri::command(async)]
pub fn import_windsurf_from_json(json_content: String) -> Result<Vec<WindsurfAccount>, String> {
    windsurf_account::import_from_json(&json_content)
}

#[tauri::command]
pub async fn import_windsurf_from_local(app: AppHandle) -> Result<Vec<WindsurfAccount>, String> {
    let auth_status = windsurf_account::read_local_auth_status()?.ok_or_else(|| {
        "Không tìm thấy thông tin đăng nhập (windsurfAuthStatus) trong ứng dụng Windsurf trên máy này".to_string()
    })?;
    let mut payload = windsurf_oauth::build_payload_from_local_auth_status(auth_status).await?;
    if payload.github_login.trim().is_empty() {
        if let Some(hint) = windsurf_account::read_local_login_hint() {
            payload.github_login = hint;
        }
    }
    let account = windsurf_account::upsert_account(payload)?;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(vec![account])
}

#[tauri::command(async)]
pub fn export_windsurf_accounts(account_ids: Vec<String>) -> Result<String, String> {
    windsurf_account::export_accounts(&account_ids)
}

#[tauri::command]
pub async fn refresh_windsurf_token(
    app: AppHandle,
    account_id: String,
) -> Result<WindsurfAccount, String> {
    let started_at = Instant::now();
    logger::log_info(&format!(
        "[Windsurf Command] Bắt đầu làm mới tài khoản thủ công: account_id={}",
        account_id
    ));
    match windsurf_account::refresh_account_token(&account_id).await {
        Ok(account) => {
            if let Err(e) = windsurf_account::run_quota_alert_if_needed() {
                logger::log_warn(&format!("[QuotaAlert][Windsurf] Kiểm tra cảnh báo thất bại: {}", e));
            }
            let _ = crate::modules::tray::update_tray_menu(&app);
            logger::log_info(&format!(
                "[Windsurf Command] Làm mới tài khoản thủ công hoàn tất: account_id={}, login={}, elapsed={}ms",
                account.id,
                account.github_login,
                started_at.elapsed().as_millis()
            ));
            Ok(account)
        }
        Err(err) => {
            logger::log_warn(&format!(
                "[Windsurf Command] Làm mới tài khoản thủ công thất bại: account_id={}, elapsed={}ms, error={}",
                account_id,
                started_at.elapsed().as_millis(),
                err
            ));
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn refresh_all_windsurf_tokens(app: AppHandle) -> Result<i32, String> {
    let started_at = Instant::now();
    logger::log_info("[Windsurf Command] Bắt đầu làm mới hàng loạt thủ công");
    let results = windsurf_account::refresh_all_tokens().await?;
    let success_count = results.iter().filter(|(_, r)| r.is_ok()).count();
    let failed: Vec<String> = results
        .iter()
        .filter_map(|(id, result)| result.as_ref().err().map(|err| format!("{}:{}", id, err)))
        .collect();
    if failed.is_empty() {
        logger::log_info(&format!(
            "[Windsurf Command] Làm mới hàng loạt thủ công hoàn tất: success={}, elapsed={}ms",
            success_count,
            started_at.elapsed().as_millis()
        ));
    } else {
        logger::log_warn(&format!(
            "[Windsurf Command] Làm mới hàng loạt thủ công hoàn tất (một phần thất bại): success={}, failed={}, elapsed={}ms, details={}",
            success_count,
            failed.len(),
            started_at.elapsed().as_millis(),
            failed.join(" | ")
        ));
    }
    if success_count > 0 {
        if let Err(e) = windsurf_account::run_quota_alert_if_needed() {
            logger::log_warn(&format!(
                "[QuotaAlert][Windsurf] Kiểm tra cảnh báo sau khi làm mới toàn bộ thất bại: {}",
                e
            ));
        }
    }
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(success_count as i32)
}

#[tauri::command]
pub async fn add_windsurf_account_with_devin_code(
    app: AppHandle,
    code: String,
) -> Result<(), String> {
    let payload = windsurf_oauth::build_payload_from_devin_code(&code).await?;
    tauri::async_runtime::spawn_blocking(move || windsurf_account::upsert_account(payload))
        .await
        .map_err(|error| error.to_string())??;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(())
}

#[tauri::command]
pub async fn add_windsurf_account_with_token(
    app: AppHandle,
    github_access_token: String,
) -> Result<WindsurfAccount, String> {
    let payload = windsurf_oauth::build_payload_from_token(&github_access_token).await?;
    let account = windsurf_account::upsert_account(payload)?;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(account)
}

#[tauri::command]
pub async fn add_windsurf_account_with_password(
    app: AppHandle,
    email: String,
    password: String,
) -> Result<WindsurfAccount, String> {
    logger::log_info("[Windsurf Command] Bắt đầu đăng nhập bằng email và mật khẩu");
    let account = add_windsurf_account_from_password(&email, &password).await?;
    logger::log_info(&format!(
        "[Windsurf Command] Đăng nhập bằng email và mật khẩu thành công: account_id={}, login={}",
        account.id, account.github_login
    ));
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(account)
}

#[tauri::command]
pub async fn add_windsurf_accounts_with_password(
    app: AppHandle,
    credentials: Vec<WindsurfPasswordCredentialInput>,
) -> Result<WindsurfPasswordBatchResult, String> {
    if credentials.is_empty() {
        return Err("Vui lòng cung cấp ít nhất một cặp email và mật khẩu".to_string());
    }

    let started_at = Instant::now();
    logger::log_info(&format!(
        "[Windsurf Command] Bắt đầu đăng nhập hàng loạt bằng email và mật khẩu: count={}",
        credentials.len()
    ));

    let mut accounts = Vec::new();
    let mut failures = Vec::new();

    for item in credentials {
        let email = item.email.trim().to_string();
        let password = item.password;
        if email.is_empty() || password.is_empty() {
            failures.push(WindsurfPasswordCredentialFailure {
                email,
                error: "Email và mật khẩu không được để trống".to_string(),
                source_line: item.source_line,
            });
            continue;
        }

        match add_windsurf_account_from_password(&email, &password).await {
            Ok(account) => {
                logger::log_info(&format!(
                    "[Windsurf Command] Đăng nhập hàng loạt bằng email và mật khẩu thành công: account_id={}, login={}",
                    account.id, account.github_login
                ));
                accounts.push(account);
            }
            Err(error) => {
                logger::log_warn(&format!(
                    "[Windsurf Command] Đăng nhập hàng loạt bằng email và mật khẩu thất bại: email={}, error={}",
                    email, error
                ));
                failures.push(WindsurfPasswordCredentialFailure {
                    email,
                    error,
                    source_line: item.source_line,
                });
            }
        }
    }

    if !accounts.is_empty() {
        let _ = crate::modules::tray::update_tray_menu(&app);
    }

    let success_count = accounts.len();
    let failed_count = failures.len();
    if failed_count == 0 {
        logger::log_info(&format!(
            "[Windsurf Command] Đăng nhập hàng loạt bằng email và mật khẩu hoàn tất: success={}, elapsed={}ms",
            success_count,
            started_at.elapsed().as_millis()
        ));
    } else {
        logger::log_warn(&format!(
            "[Windsurf Command] Đăng nhập hàng loạt bằng email và mật khẩu hoàn tất (một phần thất bại): success={}, failed={}, elapsed={}ms",
            success_count,
            failed_count,
            started_at.elapsed().as_millis()
        ));
    }

    Ok(WindsurfPasswordBatchResult {
        accounts,
        success_count,
        failed_count,
        failures,
    })
}

#[tauri::command]
pub async fn update_windsurf_account_tags(
    account_id: String,
    tags: Vec<String>,
) -> Result<WindsurfAccount, String> {
    windsurf_account::update_account_tags(&account_id, tags)
}

#[tauri::command(async)]
pub fn get_windsurf_accounts_index_path() -> Result<String, String> {
    windsurf_account::accounts_index_path_string()
}

#[tauri::command]
pub async fn inject_windsurf_to_vscode(
    app: AppHandle,
    account_id: String,
) -> Result<String, String> {
    switch_windsurf(app, account_id, false).await
}

pub(crate) async fn switch_windsurf(
    app: AppHandle,
    account_id: String,
    require_binding: bool,
) -> Result<String, String> {
    let started_at = Instant::now();
    logger::log_info(&format!(
        "[Windsurf Switch] Bắt đầu chuyển tài khoản: account_id={}",
        account_id
    ));
    let account = windsurf_account::load_account(&account_id)
        .ok_or_else(|| format!("Windsurf account not found: {}", account_id))?;
    logger::log_info(&format!(
        "[Windsurf Switch] Thông tin tài khoản đích: login={}, email={}",
        account.github_login,
        account.github_email.as_deref().unwrap_or("-")
    ));

    if let Err(e) = crate::modules::windsurf_instance::update_default_settings(
        Some(Some(account_id.clone())),
        None,
        Some(false),
    ) {
        if require_binding {
            return Err(e);
        }
        logger::log_warn(&format!("Cập nhật tài khoản liên kết phiên bản Windsurf mặc định thất bại: {}", e));
    }

    let launch_warning = match crate::commands::windsurf_instance::windsurf_start_instance(
        "__default__".to_string(),
    )
    .await
    {
        Ok(_) => None,
        Err(e) => {
            if e.starts_with("APP_PATH_NOT_FOUND:") || e.contains("启动 Windsurf 失败") {
                logger::log_warn(&format!("Khởi chạy phiên bản Windsurf mặc định thất bại: {}", e));
                if e.starts_with("APP_PATH_NOT_FOUND:") || e.contains("APP_PATH_NOT_FOUND:") {
                    let _ = app.emit(
                        "app:path_missing",
                        serde_json::json!({ "app": "windsurf", "retry": { "kind": "default" } }),
                    );
                }
                Some(e)
            } else {
                return Err(e);
            }
        }
    };


    crate::modules::provider_current_state::set_current_account_id(
        "windsurf",
        Some(account_id.as_str()),
    )?;

    if let Some(err) = launch_warning {
        let _ = crate::modules::tray::update_tray_menu(&app);
        logger::log_warn(&format!(
            "[Windsurf Switch] Chuyển tài khoản xong nhưng khởi chạy thất bại: account_id={}, login={}, elapsed={}ms, error={}",
            account.id,
            account.github_login,
            started_at.elapsed().as_millis(),
            err
        ));
        Ok(format!("Chuyển xong, nhưng khởi chạy Windsurf thất bại: {}", err))
    } else {
        let _ = crate::modules::tray::update_tray_menu(&app);
        logger::log_info(&format!(
            "[Windsurf Switch] Chuyển tài khoản thành công: account_id={}, login={}, elapsed={}ms",
            account.id,
            account.github_login,
            started_at.elapsed().as_millis()
        ));
        Ok(format!("Chuyển đổi hoàn tất: {}", account.github_login))
    }
}
