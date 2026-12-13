use crate::models::grok::{GrokAccountView, GrokOAuthStartResponse};
use crate::modules::{config, grok_account, grok_oauth, logger, opencode_auth, process};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tauri::AppHandle;

#[cfg(target_os = "windows")]
const GROK_CLI_INSTALL_COMMAND: &str = "irm https://x.ai/cli/install.ps1 | iex";
#[cfg(not(target_os = "windows"))]
const GROK_CLI_INSTALL_COMMAND: &str = "curl -fsSL https://x.ai/cli/install.sh | bash";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GrokCliStatus {
    pub available: bool,
    pub binary_path: Option<String>,
    pub configured_path: Option<String>,
    pub version: Option<String>,
    pub source: Option<String>,
    pub message: Option<String>,
    pub checked_at: i64,
}

fn command_exists(name: &str) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let mut command = {
        use std::os::windows::process::CommandExt;
        let mut command = Command::new("where.exe");
        command.creation_flags(0x0800_0000);
        command
    };
    #[cfg(not(target_os = "windows"))]
    let mut command = Command::new("which");
    let output = command
        .arg(name)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(PathBuf::from)
}

fn expand_home_path(raw: &str) -> PathBuf {
    let trimmed = raw.trim();
    if trimmed == "~" {
        return dirs::home_dir().unwrap_or_else(|| PathBuf::from(trimmed));
    }
    if let Some(relative) = trimmed
        .strip_prefix("~/")
        .or_else(|| trimmed.strip_prefix("~\\"))
    {
        if let Some(home) = dirs::home_dir() {
            return home.join(relative);
        }
    }
    PathBuf::from(trimmed)
}

fn validate_cli_file(path: &Path) -> Result<(), String> {
    if !path.is_file() {
        return Err(format!("Đường dẫn Grok CLI không tồn tại: {}", path.display()));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = fs::metadata(path)
            .map_err(|error| format!("Đọc đường dẫn Grok CLI thất bại: {}", error))?
            .permissions()
            .mode();
        if mode & 0o111 == 0 {
            return Err(format!("Đường dẫn Grok CLI không thể thực thi: {}", path.display()));
        }
    }
    Ok(())
}

pub fn resolve_grok_cli_path() -> Result<(PathBuf, &'static str), String> {
    let config = crate::modules::config::get_user_config();
    if let Some(path) = config
        .grok_cli_path
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        let path = expand_home_path(path);
        validate_cli_file(&path).map_err(|error| format!("Cấu hình {}", error))?;
        return Ok((path, "configured"));
    }

    if let Some(home) = dirs::home_dir() {
        let names: &[&str] = if cfg!(target_os = "windows") {
            &["grok.exe", "grok.cmd", "grok.bat"]
        } else {
            &["grok"]
        };
        for root in [home.join(".grok/bin"), home.join(".local/bin")] {
            for name in names {
                let candidate = root.join(name);
                if validate_cli_file(&candidate).is_ok() {
                    return Ok((candidate, "common_path"));
                }
            }
        }
    }
    command_exists("grok")
        .map(|path| (path, "path"))
        .ok_or_else(|| "Chưa phát hiện Grok CLI, vui lòng cài đặt qua script cài đặt chính thức trước".to_string())
}

fn fetch_grok_version(path: &Path) -> Option<String> {
    let mut command = Command::new(path);
    command
        .arg("--version")
        .stdin(Stdio::null())
        .stderr(Stdio::piped())
        .stdout(Stdio::piped());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let output = command.output().ok()?;
    if !output.status.success() {
        return None;
    }
    let value = String::from_utf8_lossy(&output.stdout).trim().to_string();
    (!value.is_empty()).then_some(value)
}

pub(crate) fn parse_grok_client_version(value: &str) -> Option<String> {
    value
        .split_whitespace()
        .map(|part| part.trim_start_matches(['v', 'V']))
        .find(|part| {
            !part.is_empty()
                && part.chars().next().is_some_and(|ch| ch.is_ascii_digit())
                && part
                    .chars()
                    .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '-' | '+' | '_'))
        })
        .map(str::to_string)
}

pub(crate) async fn detect_grok_client_version() -> Option<String> {
    let (path, _) = resolve_grok_cli_path().ok()?;
    detect_grok_client_version_at_path(&path).await
}

async fn detect_grok_client_version_at_path(path: &Path) -> Option<String> {
    let mut command = tokio::process::Command::new(path);
    command
        .arg("--version")
        .stdin(Stdio::null())
        .stderr(Stdio::piped())
        .stdout(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(target_os = "windows")]
    command.creation_flags(0x0800_0000);
    let output = tokio::time::timeout(std::time::Duration::from_secs(3), command.output())
        .await
        .ok()?
        .ok()?;
    if !output.status.success() {
        return None;
    }
    parse_grok_client_version(&String::from_utf8_lossy(&output.stdout))
        .or_else(|| parse_grok_client_version(&String::from_utf8_lossy(&output.stderr)))
}

#[tauri::command(async)]
pub fn grok_get_cli_status() -> Result<GrokCliStatus, String> {
    let checked_at = chrono::Utc::now().timestamp_millis();
    let configured_path = crate::modules::config::get_user_config()
        .grok_cli_path
        .and_then(|value| {
            let trimmed = value.trim().to_string();
            (!trimmed.is_empty()).then_some(trimmed)
        });
    match resolve_grok_cli_path() {
        Ok((path, source)) => Ok(GrokCliStatus {
            available: true,
            version: fetch_grok_version(&path),
            binary_path: Some(path.to_string_lossy().to_string()),
            configured_path,
            source: Some(source.to_string()),
            message: None,
            checked_at,
        }),
        Err(error) => Ok(GrokCliStatus {
            available: false,
            binary_path: None,
            configured_path,
            version: None,
            source: None,
            message: Some(error),
            checked_at,
        }),
    }
}

#[tauri::command(async)]
pub fn grok_update_cli_runtime_config(
    grok_cli_path: Option<String>,
) -> Result<GrokCliStatus, String> {
    let normalized = grok_cli_path
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(expand_home_path);
    if let Some(path) = normalized.as_deref() {
        validate_cli_file(path)?;
    }
    crate::modules::config::set_grok_cli_path(
        normalized.map(|path| path.to_string_lossy().to_string()),
    )?;
    grok_get_cli_status()
}

#[tauri::command(async)]
pub fn grok_execute_cli_install_command(terminal: Option<String>) -> Result<(), String> {
    let command = GROK_CLI_INSTALL_COMMAND.to_string();

    #[cfg(target_os = "linux")]
    {
        let configured_terminal = crate::modules::config::get_user_config().default_terminal;
        let terminal = terminal.unwrap_or(configured_terminal).trim().to_string();
        let shell_command = format!("{}; exec bash", command);
        let open = |program: &str, args: &[&str]| {
            Command::new(program)
                .args(args)
                .spawn()
                .map(|_| ())
                .map_err(|error| error.to_string())
        };
        if terminal != "system" && !terminal.is_empty() {
            return open(&terminal, &["-e", "bash", "-lc", &shell_command])
                .map_err(|error| format!("Mở terminal thất bại ({}): {}", terminal, error));
        }
        return open(
            "x-terminal-emulator",
            &["-e", "bash", "-lc", &shell_command],
        )
        .or_else(|_| open("gnome-terminal", &["--", "bash", "-lc", &shell_command]))
        .or_else(|_| open("konsole", &["-e", "bash", "-lc", &shell_command]))
        .map_err(|error| format!("Không tìm thấy terminal khả dụng, không thể thực thi lệnh cài đặt Grok CLI: {}", error));
    }

    #[cfg(not(target_os = "linux"))]
    super::claude::execute_claude_cli_command(&command, terminal).map(|_| ())
}

#[tauri::command]
pub async fn list_grok_accounts() -> Result<Vec<GrokAccountView>, String> {
    // Disk/key access and recovery scans must not run on the UI thread. Keep
    // the permit in the worker after a timeout so retries cannot pile up jobs.
    static LIST_GATE: std::sync::LazyLock<std::sync::Arc<tokio::sync::Semaphore>> =
        std::sync::LazyLock::new(|| std::sync::Arc::new(tokio::sync::Semaphore::new(1)));
    let permit = LIST_GATE
        .clone()
        .try_acquire_owned()
        .map_err(|_| "Đang đọc tài khoản Grok, vui lòng thử lại sau".to_string())?;
    let worker = tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        grok_account::list_accounts_checked()
    });
    tokio::time::timeout(std::time::Duration::from_secs(15), worker)
        .await
        .map_err(|_| "Hết thời gian chờ đọc tài khoản Grok, vui lòng thử lại; dữ liệu gốc chưa bị thay đổi".to_string())?
        .map_err(|error| format!("Tác vụ đọc tài khoản Grok thất bại: {}", error))?
}

#[tauri::command]
pub async fn delete_grok_account(account_id: String) -> Result<(), String> {
    let source_id = account_id.clone();
    let deletion =
        tauri::async_runtime::spawn_blocking(move || grok_account::remove_account(&source_id))
            .await
            .map_err(|error| format!("Tác vụ xóa tài khoản Grok thất bại: {}", error))?;
    // Even a partial delete (for example an index-write failure after file removal) must revoke
    // the old runtime credential. Retrying is safe because removal is idempotent.
    let revocation =
        crate::modules::codex_local_access::sync_grok_upstream_auth_files(account_id).await;
    match (deletion, revocation) {
        (Err(first), Err(second)) => Err(format!("{}; {}", first, second)),
        (Err(error), _) | (_, Err(error)) => Err(error),
        (Ok(()), Ok(())) => Ok(()),
    }
}

#[tauri::command]
pub async fn delete_grok_accounts(account_ids: Vec<String>) -> Result<(), String> {
    for account_id in account_ids {
        delete_grok_account(account_id).await?;
    }
    Ok(())
}

#[tauri::command(async)]
pub fn import_grok_from_json(json_content: String) -> Result<Vec<GrokAccountView>, String> {
    grok_account::import_from_json(&json_content)
}

#[tauri::command(async)]
pub fn add_grok_account_with_api_key(
    api_key: String,
    api_base_url: Option<String>,
    api_model: Option<String>,
) -> Result<GrokAccountView, String> {
    grok_account::upsert_api_key(&api_key, api_base_url.as_deref(), api_model.as_deref())
}

#[tauri::command(async)]
pub fn import_grok_from_local() -> Result<Vec<GrokAccountView>, String> {
    grok_account::import_from_local()
}

#[tauri::command(async)]
pub fn export_grok_accounts(account_ids: Vec<String>) -> Result<String, String> {
    grok_account::export_accounts(&account_ids)
}

#[tauri::command]
pub async fn grok_oauth_login_start() -> Result<GrokOAuthStartResponse, String> {
    logger::log_info("[Grok OAuth] Bắt đầu device flow");
    grok_oauth::start_login().await
}

#[tauri::command]
pub async fn grok_oauth_login_complete(
    app: AppHandle,
    login_id: String,
    reauth_account_id: Option<String>,
) -> Result<GrokAccountView, String> {
    let payload = grok_oauth::complete_login(&login_id).await?;
    let reauth_account_id = reauth_account_id
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let account = if let Some(account_id) = reauth_account_id {
        grok_account::upsert_oauth_for_reauth(payload, account_id)?
    } else {
        grok_account::upsert_oauth(payload)?
    };
    // 每账号独立 home：登录/重授权后刷新该账号 profile，不写官方默认 ~/.grok。
    if let Err(error) = grok_account::prepare_account_home(&account.id) {
        logger::log_warn(&format!(
            "[Grok OAuth] Chuẩn bị GROK_HOME độc lập thất bại: account_id={}, error={}",
            account.id, error
        ));
    }
    let view = match grok_account::refresh_account(&account.id).await {
        Ok(view) => view,
        Err(error) => {
            logger::log_warn(&format!(
                "[Grok OAuth] Đăng nhập thành công nhưng làm mới lần đầu thất bại: account_id={}, error={}",
                account.id, error
            ));
            GrokAccountView::from(&account)
        }
    };
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(view)
}

#[tauri::command(async)]
pub fn grok_oauth_login_cancel(login_id: Option<String>) -> Result<(), String> {
    grok_oauth::cancel_login(login_id.as_deref())
}

#[tauri::command]
pub async fn refresh_grok_account(
    app: AppHandle,
    account_id: String,
) -> Result<GrokAccountView, String> {
    let account = grok_account::refresh_account(&account_id).await?;
    if let Err(error) = grok_account::run_quota_alert_if_needed() {
        logger::log_warn(&format!("[Grok Account] Kiểm tra cảnh báo hạn mức thất bại: {}", error));
    }
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(account)
}

#[tauri::command]
pub async fn force_refresh_grok_account(
    app: AppHandle,
    account_id: String,
) -> Result<GrokAccountView, String> {
    let account = grok_account::force_refresh_account(&account_id).await?;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(account)
}

#[tauri::command]
pub async fn refresh_all_grok_accounts(app: AppHandle) -> Result<i32, String> {
    let results = grok_account::refresh_all_accounts().await?;
    let success = results.iter().filter(|(_, result)| result.is_ok()).count() as i32;
    if let Err(error) = grok_account::run_quota_alert_if_needed() {
        logger::log_warn(&format!("[Grok Account] Kiểm tra cảnh báo hạn mức thất bại: {}", error));
    }
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(success)
}

fn apply_grok_switch_opencode_projection(account_id: &str, user_config: &config::UserConfig) {
    let mut opencode_updated = false;
    if user_config.grok_opencode_auth_overwrite_on_switch {
        match grok_account::load_account(account_id) {
            Some(account) => match opencode_auth::replace_xai_entry_from_grok(&account) {
                Ok(()) => {
                    opencode_updated = true;
                }
                Err(e) => {
                    logger::log_warn(&format!("Đã bỏ qua cập nhật auth.json của OpenCode: {}", e));
                }
            },
            None => {
                logger::log_warn(&format!(
                    "Bỏ qua cập nhật OpenCode auth.json: tài khoản Grok không tồn tại: {}",
                    account_id
                ));
            }
        }
    } else {
        logger::log_info("Đã tắt ghi đè thông tin đăng nhập OpenCode khi chuyển Grok");
    }

    if user_config.grok_opencode_sync_on_switch {
        if user_config.grok_opencode_auth_overwrite_on_switch && opencode_updated {
            if process::is_opencode_running() {
                if let Err(e) = process::close_opencode(20) {
                    logger::log_warn(&format!("Đóng OpenCode thất bại: {}", e));
                }
            } else {
                logger::log_info("OpenCode chưa chạy, chuẩn bị khởi chạy");
            }
            opencode_auth::launch_after_account_sync(&user_config.opencode_app_path);
        } else if !user_config.grok_opencode_auth_overwrite_on_switch {
            logger::log_info("Ghi đè đăng nhập OpenCode đã tắt, bỏ qua tự động khởi động lại");
        } else {
            logger::log_info("OpenCode chưa cập nhật auth.json, bỏ qua khởi chạy/khởi động lại");
        }
    } else {
        logger::log_info("Đã tắt tự động khởi động lại OpenCode");
    }
}

#[tauri::command(async)]
pub fn switch_grok_account(app: AppHandle, account_id: String) -> Result<String, String> {
    let user_config = config::get_user_config();
    let message = if user_config.grok_sync_official_auth_on_switch {
        let email = grok_account::inject_to_default(&account_id)?;
        format!("Đã đồng bộ đăng nhập chính thức: {}", email)
    } else {
        let (email, home) = grok_account::prepare_account_home(&account_id)?;
        format!("Đã chuẩn bị thư mục độc lập: {} ({})", email, home.display())
    };
    apply_grok_switch_opencode_projection(&account_id, &user_config);
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(message)
}

#[tauri::command(async)]
pub fn update_grok_account_tags(
    account_id: String,
    tags: Vec<String>,
) -> Result<GrokAccountView, String> {
    grok_account::update_tags(&account_id, tags)
}

#[tauri::command(async)]
pub fn update_grok_account_working_dir(
    account_id: String,
    working_dir: Option<String>,
) -> Result<GrokAccountView, String> {
    grok_account::update_working_dir(&account_id, working_dir)
}

#[tauri::command(async)]
pub fn get_grok_current_account_id() -> Result<Option<String>, String> {
    grok_account::current_account_id()
}

#[tauri::command(async)]
pub fn get_grok_accounts_index_path() -> Result<String, String> {
    grok_account::accounts_index_path_string()
}
