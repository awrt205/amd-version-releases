use tauri::{AppHandle, Emitter};

use crate::models::github_copilot::{GitHubCopilotAccount, GitHubCopilotOAuthStartResponse};
use crate::modules::{
    config, github_copilot_account, github_copilot_oauth, logger, opencode_auth, process,
};

async fn refresh_github_copilot_account_after_login(
    account: GitHubCopilotAccount,
) -> GitHubCopilotAccount {
    let account_id = account.id.clone();
    match github_copilot_account::refresh_account_token(&account_id).await {
        Ok(refreshed) => refreshed,
        Err(e) => {
            logger::log_warn(&format!(
                "[GitHub Copilot OAuth] Tự động làm mới sau khi đăng nhập thất bại: account_id={}, error={}",
                account_id, e
            ));
            account
        }
    }
}

/// 列出所有 GitHub Copilot 账号
#[tauri::command(async)]
pub fn list_github_copilot_accounts() -> Result<Vec<GitHubCopilotAccount>, String> {
    github_copilot_account::list_accounts_checked()
}

/// 删除 GitHub Copilot 账号
#[tauri::command(async)]
pub fn delete_github_copilot_account(account_id: String) -> Result<(), String> {
    github_copilot_account::remove_account(&account_id)
}

/// 批量删除 GitHub Copilot 账号
#[tauri::command(async)]
pub fn delete_github_copilot_accounts(account_ids: Vec<String>) -> Result<(), String> {
    github_copilot_account::remove_accounts(&account_ids)
}

/// 从 JSON 字符串导入 GitHub Copilot 账号
#[tauri::command(async)]
pub fn import_github_copilot_from_json(
    json_content: String,
) -> Result<Vec<GitHubCopilotAccount>, String> {
    github_copilot_account::import_from_json(&json_content)
}

/// 从本机 VS Code 导入当前 GitHub Copilot 登录账号
#[tauri::command]
pub async fn import_github_copilot_from_local(
    app: AppHandle,
) -> Result<Vec<GitHubCopilotAccount>, String> {
    match github_copilot_account::import_from_local().await? {
        Some(account) => {
            let _ = crate::modules::tray::update_tray_menu(&app);
            Ok(vec![account])
        }
        None => Err("Không tìm thấy thông tin đăng nhập VS Code GitHub Copilot trên máy này".to_string()),
    }
}

/// 导出 GitHub Copilot 账号为 JSON
#[tauri::command(async)]
pub fn export_github_copilot_accounts(account_ids: Vec<String>) -> Result<String, String> {
    github_copilot_account::export_accounts(&account_ids)
}

/// 刷新单个账号 Copilot token/配额信息（GitHub API）
#[tauri::command]
pub async fn refresh_github_copilot_token(
    app: AppHandle,
    account_id: String,
) -> Result<GitHubCopilotAccount, String> {
    let result = github_copilot_account::refresh_account_token(&account_id).await;
    if result.is_ok() {
        if let Err(e) = github_copilot_account::run_quota_alert_if_needed() {
            logger::log_warn(&format!("[QuotaAlert][GitHubCopilot] Kiểm tra cảnh báo thất bại: {}", e));
        }
        let _ = crate::modules::tray::update_tray_menu(&app);
    }
    result
}

/// 刷新所有账号 Copilot token/配额信息（GitHub API）
#[tauri::command]
pub async fn refresh_all_github_copilot_tokens(app: AppHandle) -> Result<i32, String> {
    let results = github_copilot_account::refresh_all_tokens().await?;
    let success_count = results.iter().filter(|(_, r)| r.is_ok()).count();
    if success_count > 0 {
        if let Err(e) = github_copilot_account::run_quota_alert_if_needed() {
            logger::log_warn(&format!(
                "[QuotaAlert][GitHubCopilot] Kiểm tra cảnh báo sau khi làm mới toàn bộ thất bại: {}",
                e
            ));
        }
    }
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(success_count as i32)
}

/// OAuth（VS Code GitHub Authentication）：开始登录（返回授权 URL）
#[tauri::command]
pub async fn github_copilot_oauth_login_start() -> Result<GitHubCopilotOAuthStartResponse, String> {
    logger::log_info("Đã kích hoạt lệnh GitHub Copilot OAuth start");
    let response = github_copilot_oauth::start_login().await?;
    logger::log_info(&format!(
        "Lệnh GitHub Copilot OAuth start thành công: login_id={}",
        response.login_id
    ));
    Ok(response)
}

/// OAuth（VS Code GitHub Authentication）：等待本地回调并完成登录（返回保存后的账号）
#[tauri::command]
pub async fn github_copilot_oauth_login_complete(
    app: AppHandle,
    login_id: String,
) -> Result<GitHubCopilotAccount, String> {
    logger::log_info(&format!(
        "Đã kích hoạt lệnh GitHub Copilot OAuth complete: login_id={}",
        login_id
    ));
    let payload = github_copilot_oauth::complete_login(&login_id).await?;
    let account = github_copilot_account::upsert_account(payload)?;
    let account = refresh_github_copilot_account_after_login(account).await;
    logger::log_info(&format!(
        "GitHub Copilot OAuth complete thành công: account_id={}, login={}",
        account.id, account.github_login
    ));
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(account)
}

/// OAuth（VS Code GitHub Authentication）：取消登录（login_id 为空时取消当前流程）
#[tauri::command(async)]
pub fn github_copilot_oauth_login_cancel(login_id: Option<String>) -> Result<(), String> {
    logger::log_info(&format!(
        "Đã kích hoạt lệnh GitHub Copilot OAuth cancel: login_id={}",
        login_id.as_deref().unwrap_or("<none>")
    ));
    github_copilot_oauth::cancel_login(login_id.as_deref())
}

/// 通过 GitHub access token 添加账号（会自动拉取 Copilot token/user 信息）
#[tauri::command]
pub async fn add_github_copilot_account_with_token(
    app: AppHandle,
    github_access_token: String,
) -> Result<GitHubCopilotAccount, String> {
    let payload =
        github_copilot_oauth::build_payload_from_github_access_token(&github_access_token).await?;
    let account = github_copilot_account::upsert_account(payload)?;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(account)
}

/// 更新账号标签
#[tauri::command]
pub async fn update_github_copilot_account_tags(
    account_id: String,
    tags: Vec<String>,
) -> Result<GitHubCopilotAccount, String> {
    github_copilot_account::update_account_tags(&account_id, tags)
}

/// 返回 GitHub Copilot 账号索引文件路径（便于排障/查看）
#[tauri::command(async)]
pub fn get_github_copilot_accounts_index_path() -> Result<String, String> {
    github_copilot_account::accounts_index_path_string()
}

/// 切换 GitHub Copilot 账号并按默认实例启动流程生效（PID 精准关闭 + 注入 + 启动）。
#[tauri::command]
pub async fn inject_github_copilot_to_vscode(
    app: AppHandle,
    account_id: String,
) -> Result<String, String> {
    switch_github_copilot(app, account_id, false, false).await
}

pub(crate) async fn switch_github_copilot(
    app: AppHandle,
    account_id: String,
    write_without_launch: bool,
    force_launch: bool,
) -> Result<String, String> {
    logger::log_info(&format!("Bắt đầu chuyển tài khoản GitHub Copilot: {}", account_id));
    let account = github_copilot_account::load_account(&account_id)
        .ok_or_else(|| format!("GitHub Copilot account not found: {}", account_id))?;
    logger::log_info(&format!(
        "Đang chuyển sang tài khoản GitHub Copilot: {} (ID: {})",
        account.github_login, account.id
    ));

    let user_config = config::get_user_config();
    let launch_on_switch = force_launch || user_config.ghcp_launch_on_switch;
    if write_without_launch && !launch_on_switch {
        let target_id = account_id.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let dir = crate::modules::github_copilot_instance::get_default_vscode_user_data_dir()?;
            super::github_copilot_instance::inject_bound_account_for_instance_start(
                &dir.to_string_lossy(),
                Some(&target_id),
            )
        }).await.map_err(|error| error.to_string())??;
    }

    // 同步更新 VS Code 默认实例绑定账号，确保后续走默认实例启动链路时注入目标明确。
    if let Err(e) = crate::modules::github_copilot_instance::update_default_settings(
        Some(Some(account_id.clone())),
        None,
        Some(false),
    ) {
        if write_without_launch {
            return Err(e);
        }
        logger::log_warn(&format!("Cập nhật tài khoản liên kết instance mặc định GitHub Copilot thất bại: {}", e));
    } else {
        logger::log_info(&format!(
            "Đã đồng bộ cập nhật tài khoản liên kết của instance mặc định GitHub Copilot: {}",
            account_id
        ));
    }

    let mut opencode_updated = false;
    if user_config.ghcp_opencode_auth_overwrite_on_switch {
        match opencode_auth::replace_github_copilot_entry_from_account(&account) {
            Ok(()) => {
                opencode_updated = true;
            }
            Err(e) => {
                logger::log_warn(&format!("Đã bỏ qua cập nhật auth.json của OpenCode: {}", e));
            }
        }
    } else {
        logger::log_info("Đã tắt ghi đè thông tin đăng nhập OpenCode khi chuyển GitHub Copilot");
    }

    if user_config.ghcp_opencode_sync_on_switch {
        if user_config.ghcp_opencode_auth_overwrite_on_switch && opencode_updated {
            if process::is_opencode_running() {
                if let Err(e) = process::close_opencode(20) {
                    logger::log_warn(&format!("Đóng OpenCode thất bại: {}", e));
                }
            } else {
                logger::log_info("OpenCode chưa chạy, chuẩn bị khởi chạy");
            }
            opencode_auth::launch_after_account_sync(&user_config.opencode_app_path);
        } else if !user_config.ghcp_opencode_auth_overwrite_on_switch {
            logger::log_info("Ghi đè đăng nhập OpenCode đã tắt, bỏ qua tự động khởi động lại");
        } else {
            logger::log_info("OpenCode chưa cập nhật auth.json, bỏ qua khởi chạy/khởi động lại");
        }
    } else {
        logger::log_info("Đã tắt tự động khởi động lại OpenCode");
    }

    let launch_warning = if launch_on_switch {
        match crate::commands::github_copilot_instance::github_copilot_start_instance(
            "__default__".to_string(),
        )
        .await
        {
            Ok(_) => None,
            Err(e) => {
                if e.starts_with("APP_PATH_NOT_FOUND:") || e.contains("启动 VS Code 失败") {
                    logger::log_warn(&format!("Khởi chạy instance mặc định GitHub Copilot thất bại: {}", e));
                    if e.starts_with("APP_PATH_NOT_FOUND:") || e.contains("APP_PATH_NOT_FOUND:") {
                        let _ = app.emit(
                            "app:path_missing",
                            serde_json::json!({ "app": "vscode", "retry": { "kind": "default" } }),
                        );
                    }
                    Some(e)
                } else {
                    return Err(e);
                }
            }
        }
    } else {
        logger::log_info("Đã tắt tự động khởi chạy GitHub Copilot khi chuyển GitHub Copilot");
        None
    };

    crate::modules::provider_current_state::set_current_account_id(
        "github_copilot",
        Some(account_id.as_str()),
    )?;

    logger::log_info(&format!(
        "Hoàn tất chuyển tài khoản GitHub Copilot: {}",
        account.github_login
    ));
    if opencode_updated {
    github_copilot_account::touch_last_used(&account_id)?;
    }

    let _ = crate::modules::tray::update_tray_menu(&app);
    if let Some(err) = launch_warning {
        Ok(format!("Chuyển hoàn tất, nhưng khởi chạy VS Code thất bại: {}", err))
    } else {
        Ok("Chuyển hoàn tất".to_string())
    }
}
