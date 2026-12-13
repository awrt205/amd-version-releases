use std::time::Instant;

use tauri::{AppHandle, Emitter};

use crate::models::codebuddy::{CodebuddyAccount, CodebuddyOAuthStartResponse};
use crate::modules::{codebuddy_account, codebuddy_oauth, logger};

async fn refresh_codebuddy_account_after_login(account: CodebuddyAccount) -> CodebuddyAccount {
    let account_id = account.id.clone();
    match codebuddy_account::refresh_account_token(&account_id).await {
        Ok(refreshed) => refreshed,
        Err(e) => {
            logger::log_warn(&format!(
                "[CodeBuddy OAuth] Làm mới sau khi đăng nhập thất bại, giữ nguyên thông tin tài khoản cũ: account_id={}, error={}",
                account_id, e
            ));
            account
        }
    }
}

#[tauri::command(async)]
pub fn list_codebuddy_accounts() -> Result<Vec<CodebuddyAccount>, String> {
    codebuddy_account::list_accounts_checked()
}

#[tauri::command(async)]
pub fn delete_codebuddy_account(account_id: String) -> Result<(), String> {
    codebuddy_account::remove_account(&account_id)
}

#[tauri::command(async)]
pub fn delete_codebuddy_accounts(account_ids: Vec<String>) -> Result<(), String> {
    codebuddy_account::remove_accounts(&account_ids)
}

#[tauri::command(async)]
pub fn import_codebuddy_from_json(json_content: String) -> Result<Vec<CodebuddyAccount>, String> {
    codebuddy_account::import_from_json(&json_content)
}

#[tauri::command]
pub async fn import_codebuddy_from_local(app: AppHandle) -> Result<Vec<CodebuddyAccount>, String> {
    let mut local_payload = match codebuddy_account::import_payload_from_local()? {
        Some(payload) => payload,
        None => return Err("Không tìm thấy thông tin đăng nhập trong ứng dụng khách CodeBuddy trên máy này".to_string()),
    };

    match codebuddy_oauth::build_payload_from_token(&local_payload.access_token).await {
        Ok(mut payload) => {
            if payload.uid.is_none() {
                payload.uid = local_payload.uid.clone();
            }
            if payload.nickname.is_none() {
                payload.nickname = local_payload.nickname.clone();
            }
            if payload.refresh_token.is_none() {
                payload.refresh_token = local_payload.refresh_token.clone();
            }
            if payload.domain.is_none() {
                payload.domain = local_payload.domain.clone();
            }
            if payload.token_type.is_none() {
                payload.token_type = local_payload.token_type.clone();
            }
            if payload.expires_at.is_none() {
                payload.expires_at = local_payload.expires_at;
            }
            if payload.auth_raw.is_none() {
                payload.auth_raw = local_payload.auth_raw.clone();
            }
            if payload.profile_raw.is_none() {
                payload.profile_raw = local_payload.profile_raw.clone();
            }
            if payload.email.trim().is_empty() || payload.email == "unknown" {
                payload.email = local_payload.email.clone();
            }
            local_payload = payload;
        }
        Err(err) => {
            logger::log_warn(&format!(
                "[CodeBuddy Import Local] Lấy hồ sơ tài khoản thất bại, sẽ giữ nguyên kết quả nhập cục bộ: {}",
                err
            ));
        }
    }

    let mut account = codebuddy_account::upsert_account(local_payload.clone())?;

    // 历史版本本地导入会先写入 unknown 占位账号；这里按同 token 清理旧占位记录。
    for existing in codebuddy_account::list_accounts() {
        if existing.id == account.id {
            continue;
        }
        if existing.access_token != account.access_token {
            continue;
        }
        let is_placeholder = existing.email.trim().eq_ignore_ascii_case("unknown")
            || existing.email.trim().is_empty()
            || existing
                .uid
                .as_deref()
                .map(|s| s.trim().is_empty())
                .unwrap_or(true);
        if is_placeholder {
            if let Err(err) = codebuddy_account::remove_account(&existing.id) {
                logger::log_warn(&format!(
                    "[CodeBuddy Import Local] Dọn dẹp tài khoản giữ chỗ thất bại: id={}, error={}",
                    existing.id, err
                ));
            }
        }
    }

    account = refresh_codebuddy_account_after_login(account).await;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(vec![account])
}

#[tauri::command(async)]
pub fn export_codebuddy_accounts(account_ids: Vec<String>) -> Result<String, String> {
    codebuddy_account::export_accounts(&account_ids)
}

#[tauri::command]
pub async fn refresh_codebuddy_token(
    app: AppHandle,
    account_id: String,
) -> Result<CodebuddyAccount, String> {
    let started_at = Instant::now();
    logger::log_info(&format!(
        "[CodeBuddy Command] Bắt đầu làm mới tài khoản thủ công: account_id={}",
        account_id
    ));

    match codebuddy_account::refresh_account_token(&account_id).await {
        Ok(account) => {
            if let Err(e) = codebuddy_account::run_quota_alert_if_needed() {
                logger::log_warn(&format!("[QuotaAlert][CodeBuddy] Kiểm tra cảnh báo thất bại: {}", e));
            }
            let _ = crate::modules::tray::update_tray_menu(&app);
            logger::log_info(&format!(
                "[CodeBuddy Command] Làm mới tài khoản thủ công hoàn tất: account_id={}, email={}, elapsed={}ms",
                account.id,
                account.email,
                started_at.elapsed().as_millis()
            ));
            Ok(account)
        }
        Err(err) => {
            logger::log_warn(&format!(
                "[CodeBuddy Command] Làm mới tài khoản thủ công thất bại: account_id={}, elapsed={}ms, error={}",
                account_id,
                started_at.elapsed().as_millis(),
                err
            ));
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn refresh_all_codebuddy_tokens(app: AppHandle) -> Result<i32, String> {
    let started_at = Instant::now();
    logger::log_info("[CodeBuddy Command] Bắt đầu làm mới hàng loạt thủ công");

    let results = codebuddy_account::refresh_all_tokens().await?;
    let success_count = results.iter().filter(|(_, item)| item.is_ok()).count();
    let failed_count = results.len().saturating_sub(success_count);

    logger::log_info(&format!(
        "[CodeBuddy Command] Làm mới hàng loạt thủ công hoàn tất: success={}, failed={}, elapsed={}ms",
        success_count,
        failed_count,
        started_at.elapsed().as_millis()
    ));

    if success_count > 0 {
        if let Err(e) = codebuddy_account::run_quota_alert_if_needed() {
            logger::log_warn(&format!(
                "[QuotaAlert][CodeBuddy] Kiểm tra cảnh báo sau khi làm mới toàn bộ thất bại: {}",
                e
            ));
        }
    }

    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(success_count as i32)
}

#[tauri::command]
pub async fn codebuddy_oauth_login_start() -> Result<CodebuddyOAuthStartResponse, String> {
    logger::log_info("Đã kích hoạt lệnh CodeBuddy OAuth start");
    codebuddy_oauth::start_login().await
}

#[tauri::command]
pub async fn codebuddy_oauth_login_complete(
    app: AppHandle,
    login_id: String,
) -> Result<CodebuddyAccount, String> {
    logger::log_info(&format!(
        "Đã kích hoạt lệnh CodeBuddy OAuth complete: login_id={}",
        login_id
    ));

    let result: Result<CodebuddyAccount, String> = async {
        let payload = codebuddy_oauth::complete_login(&login_id).await?;
        let mut account = codebuddy_account::upsert_account(payload)?;
        account = refresh_codebuddy_account_after_login(account).await;
        Ok(account)
    }
    .await;

    if let Err(err) = codebuddy_oauth::clear_pending_oauth_login(&login_id) {
        logger::log_warn(&format!(
            "[CodeBuddy OAuth] Dọn dẹp trạng thái đăng nhập đang chờ thất bại: login_id={}, error={}",
            login_id, err
        ));
    }

    let account = result?;
    if let Err(err) = codebuddy_account::run_quota_alert_if_needed() {
        logger::log_warn(&format!(
            "[QuotaAlert][CodeBuddy] Kiểm tra cảnh báo sau khi đăng nhập thất bại: {}",
            err
        ));
    }
    let _ = crate::modules::tray::update_tray_menu(&app);

    logger::log_info(&format!(
        "CodeBuddy OAuth complete thành công: account_id={}, email={}",
        account.id, account.email
    ));
    Ok(account)
}

#[tauri::command(async)]
pub fn codebuddy_oauth_login_cancel(login_id: Option<String>) -> Result<(), String> {
    logger::log_info(&format!(
        "Đã kích hoạt lệnh CodeBuddy OAuth cancel: login_id={}",
        login_id.as_deref().unwrap_or("<none>")
    ));
    codebuddy_oauth::cancel_login(login_id.as_deref())
}

#[tauri::command]
pub async fn add_codebuddy_account_with_token(
    app: AppHandle,
    access_token: String,
) -> Result<CodebuddyAccount, String> {
    let payload = codebuddy_oauth::build_payload_from_token(&access_token).await?;
    let account = codebuddy_account::upsert_account(payload)?;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(account)
}

#[tauri::command]
pub async fn update_codebuddy_account_tags(
    account_id: String,
    tags: Vec<String>,
) -> Result<CodebuddyAccount, String> {
    codebuddy_account::update_account_tags(&account_id, tags)
}

#[tauri::command(async)]
pub fn get_codebuddy_accounts_index_path() -> Result<String, String> {
    codebuddy_account::accounts_index_path_string()
}

#[tauri::command]
pub async fn inject_codebuddy_to_vscode(
    app: AppHandle,
    account_id: String,
    inline_path_recovery: Option<bool>,
) -> Result<String, String> {
    let inline_path_recovery = inline_path_recovery.unwrap_or(false);
    if inline_path_recovery {
        tokio::task::spawn_blocking(crate::modules::process::ensure_codebuddy_launch_path_configured)
            .await
            .map_err(|error| error.to_string())??;
    }
    let started_at = Instant::now();
    logger::log_info(&format!(
        "[CodeBuddy Switch] Bắt đầu chuyển tài khoản: account_id={}",
        account_id
    ));

    let account = codebuddy_account::load_account(&account_id)
        .ok_or_else(|| format!("CodeBuddy account not found: {}", account_id))?;

    // 原生 cbc 与 Orca 的 ACP 启动都读这份全局登录态；切号时同步它，终端跟随
    // 指针只负责 Amdpit 自己的无参包装器。写入失败不回滚切号，但必须显式告知。
    let cli_auth_warning =
        crate::modules::codebuddy_cli::select_default_cli_account(
            &account,
            crate::modules::codebuddy_cli::Region::International,
        )
        .err();
    if let Some(error) = cli_auth_warning.as_deref() {
        logger::log_warn(&format!(
            "[CodeBuddy Switch] Đồng bộ trạng thái đăng nhập mặc định của CLI thất bại: {}",
            error
        ));
    }
    let with_cli_warning = |message: String| match cli_auth_warning.as_deref() {
        Some(error) => format!("{message} (Đồng bộ trạng thái đăng nhập mặc định của CLI thất bại: {error})"),
        None => message,
    };

    crate::modules::codebuddy_instance::update_default_settings(
        Some(Some(account_id.clone())),
        None,
        Some(false),
    )?;

    let launch_warning =
        match crate::commands::codebuddy_instance::codebuddy_switch_default_account_and_start()
            .await
        {
            Ok(_) => None,
            Err(err) => {
                if err.starts_with("APP_PATH_NOT_FOUND:") || err.contains("启动 CodeBuddy 失败")
                {
                    logger::log_warn(&format!("Khởi chạy phiên bản CodeBuddy mặc định thất bại: {}", err));
                    if !inline_path_recovery && err.contains("APP_PATH_NOT_FOUND:") {
                        let _ = app.emit(
                            "app:path_missing",
                            serde_json::json!({ "app": "codebuddy", "retry": { "kind": "launchOnly" } }),
                        );
                    }
                    Some(err)
                } else {
                    return Err(err);
                }
            }
        };


    crate::modules::provider_current_state::set_current_account_id(
        "codebuddy",
        Some(account_id.as_str()),
    )?;

    let _ = crate::modules::tray::update_tray_menu(&app);

    if let Some(err) = launch_warning {
        logger::log_warn(&format!(
            "[CodeBuddy Switch] Chuyển tài khoản hoàn tất nhưng khởi chạy thất bại: account_id={}, email={}, elapsed={}ms, error={}",
            account.id,
            account.email,
            started_at.elapsed().as_millis(),
            err
        ));
        if inline_path_recovery {
            Err(with_cli_warning(err))
        } else {
            Ok(with_cli_warning(format!(
                "Chuyển hoàn tất, nhưng khởi chạy CodeBuddy thất bại: {}",
                err
            )))
        }
    } else {
        logger::log_info(&format!(
            "[CodeBuddy Switch] Chuyển tài khoản thành công: account_id={}, email={}, elapsed={}ms",
            account.id,
            account.email,
            started_at.elapsed().as_millis()
        ));
        Ok(with_cli_warning(format!("Chuyển đổi hoàn tất: {}", account.email)))
    }
}
