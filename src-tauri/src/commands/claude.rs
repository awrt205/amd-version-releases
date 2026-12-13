use serde::Serialize;
use std::collections::BTreeMap;
use std::path::Path;
use std::process::Command;
use std::time::Instant;
use tauri::AppHandle;

use crate::models::claude::{
    ClaudeAccount, ClaudeAuthMode, ClaudeDesktopGatewayModelMapping,
    ClaudeDesktopGatewayModelsResult, ClaudeDesktopLoginStartResponse,
};
use crate::modules::{claude_account, logger};

#[cfg(not(target_os = "windows"))]
pub(crate) fn posix_shell_quote(value: &str) -> String {
    if value.is_empty() {
        return "''".to_string();
    }
    let needs_quote = value.chars().any(|ch| {
        ch.is_whitespace()
            || matches!(
                ch,
                '\'' | '"' | '$' | '`' | '\\' | '&' | '|' | ';' | '<' | '>' | '(' | ')'
            )
    });
    if !needs_quote {
        return value.to_string();
    }
    format!("'{}'", value.replace('\'', "'\"'\"'"))
}

#[cfg(target_os = "windows")]
pub(crate) fn powershell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "''"))
}

#[cfg(target_os = "macos")]
fn escape_applescript(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\n', "\\n")
}

fn normalize_cli_working_dir(working_dir: &str) -> Result<String, String> {
    let trimmed = working_dir.trim();
    if trimmed.is_empty() {
        return Err("Vui lòng chọn thư mục làm việc cho Claude CLI".to_string());
    }
    let path = Path::new(trimmed);
    if !path.is_dir() {
        return Err(format!("Thư mục làm việc Claude CLI không tồn tại: {}", trimmed));
    }
    Ok(trimmed.to_string())
}

pub(crate) fn build_claude_cli_command_for_context(
    working_dir: Option<&str>,
    config_dir: Option<&str>,
    extra_args: &str,
    env: &BTreeMap<String, String>,
    binary: &Path,
) -> String {
    let parsed_args = crate::modules::process::parse_extra_args(extra_args);

    #[cfg(target_os = "windows")]
    {
        let mut command_parts = Vec::new();
        if let Some(dir) = working_dir.map(str::trim).filter(|value| !value.is_empty()) {
            command_parts.push(format!(
                "Set-Location -LiteralPath {}",
                powershell_quote(dir)
            ));
        }
        if let Some(dir) = config_dir.map(str::trim).filter(|value| !value.is_empty()) {
            command_parts.push(format!("$env:CLAUDE_CONFIG_DIR={}", powershell_quote(dir)));
        }
        for (key, value) in env {
            command_parts.push(format!("$env:{}={}", key, powershell_quote(value)));
        }

        let mut command = format!("& {}", powershell_quote(&binary.to_string_lossy()));
        for arg in parsed_args {
            let trimmed = arg.trim();
            if !trimmed.is_empty() {
                command.push(' ');
                command.push_str(&powershell_quote(trimmed));
            }
        }
        command_parts.push(command);
        return command_parts.join("; ");
    }

    #[cfg(not(target_os = "windows"))]
    {
        let mut command_parts = Vec::new();
        if let Some(dir) = working_dir.map(str::trim).filter(|value| !value.is_empty()) {
            command_parts.push(format!("cd {}", posix_shell_quote(dir)));
        }

        let mut env_parts = Vec::new();
        if let Some(dir) = config_dir.map(str::trim).filter(|value| !value.is_empty()) {
            env_parts.push(format!("CLAUDE_CONFIG_DIR={}", posix_shell_quote(dir)));
        }
        for (key, value) in env {
            env_parts.push(format!("{}={}", key, posix_shell_quote(value)));
        }

        let mut command = String::new();
        if !env_parts.is_empty() {
            command.push_str(&env_parts.join(" "));
            command.push(' ');
        }
        command.push_str(&posix_shell_quote(&binary.to_string_lossy()));
        for arg in parsed_args {
            let trimmed = arg.trim();
            if !trimmed.is_empty() {
                command.push(' ');
                command.push_str(&posix_shell_quote(trimmed));
            }
        }
        command_parts.push(command);
        return command_parts.join(" && ");
    }

    #[allow(unreachable_code)]
    "claude".to_string()
}

fn build_claude_cli_command(
    working_dir: &str,
    env: &BTreeMap<String, String>,
) -> Result<String, String> {
    let working_dir = normalize_cli_working_dir(working_dir)?;
    Ok(build_claude_cli_command_for_context(
        Some(&working_dir),
        None,
        "",
        env,
        &super::cli_launch_path::resolve_claude_cli()?,
    ))
}

pub(crate) fn execute_claude_cli_command(
    command: &str,
    terminal: Option<String>,
) -> Result<String, String> {
    let config = crate::modules::config::get_user_config();
    let terminal = terminal
        .unwrap_or(config.default_terminal)
        .trim()
        .to_string();

    #[cfg(target_os = "macos")]
    {
        let is_iterm = terminal.to_lowercase().contains("iterm");
        let is_ghostty = terminal.eq_ignore_ascii_case("Ghostty");
        let is_terminal_app = terminal == "system" || terminal.is_empty() || terminal == "Terminal";
        let app_name = if is_terminal_app {
            "Terminal"
        } else {
            &terminal
        };

        let script = if is_iterm {
            format!(
                "tell application \"iTerm\"
                    activate
                    if not (exists window 1) then
                        create window with default profile
                        tell current session of current window
                            write text \"{}\"
                        end tell
                    else
                        tell current window
                            create tab with default profile
                            tell current session
                                write text \"{}\"
                            end tell
                        end tell
                    end if
                end tell",
                escape_applescript(command),
                escape_applescript(command)
            )
        } else if is_terminal_app {
            format!(
                "tell application \"Terminal\"
                    activate
                    do script \"{}\"
                end tell",
                escape_applescript(command)
            )
        } else if is_ghostty {
            format!(
                "tell application \"Ghostty\"
                    activate
                    set cfg to new surface configuration
                    set command of cfg to \"{}\"
                    new window with configuration cfg
                end tell",
                escape_applescript(command)
            )
        } else {
            return Err(format!(
                "Terminal hiện tại chưa hỗ trợ thực thi trực tiếp: {}. Vui lòng dùng Terminal, iTerm2 hoặc Ghostty.",
                terminal
            ));
        };

        let output = Command::new("osascript")
            .arg("-e")
            .arg(&script)
            .output()
            .map_err(|e| format!("Mở terminal thất bại ({}): {}", app_name, e))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!("Thực thi trong terminal thất bại: {}", stderr.trim()));
        }
        return Ok(format!("Đã thực thi lệnh Claude CLI tại {}", app_name));
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use windows::Win32::System::Threading::CREATE_NO_WINDOW;

        let terminal_key = terminal.to_ascii_lowercase();
        let shell = if terminal_key == "pwsh" {
            super::codex_instance::terminal::windows_pwsh_executable()
                .map(|path| path.to_string_lossy().into_owned())
                .unwrap_or_else(|| "pwsh".to_string())
        } else {
            "powershell".to_string()
        };
        let mut cmd = if terminal_key == "wt" {
            let mut command_process = Command::new("wt");
            command_process
                .arg(&shell)
                .args(["-NoExit", "-ExecutionPolicy", "Bypass", "-Command", command]);
            command_process
        } else {
            let mut command_process = Command::new("cmd");
            command_process
                .creation_flags(CREATE_NO_WINDOW.0)
                .args(["/C", "start", ""])
                .arg(&shell)
                .args(["-NoExit", "-ExecutionPolicy", "Bypass", "-Command", command]);
            command_process
        };

        cmd.spawn().map_err(|e| format!("Mở Terminal thất bại: {}", e))?;
        return Ok("Đã mở cửa sổ Terminal Claude CLI".to_string());
    }

    #[cfg(target_os = "linux")]
    {
        let shell_command = format!("{}; exec bash", command);
        let mut cmd = if terminal == "system" || terminal.is_empty() {
            Command::new("x-terminal-emulator")
        } else {
            Command::new(&terminal)
        };

        cmd.args(["-e", "bash", "-lc", &shell_command])
            .spawn()
            .or_else(|_| {
                if terminal == "system" || terminal.is_empty() {
                    Command::new("gnome-terminal")
                        .args(["--", "bash", "-lc", &shell_command])
                        .spawn()
                } else {
                    Err(std::io::Error::new(
                        std::io::ErrorKind::NotFound,
                        "Không tìm thấy terminal được chỉ định",
                    ))
                }
            })
            .or_else(|_| {
                if terminal == "system" || terminal.is_empty() {
                    Command::new("konsole")
                        .args(["-e", "bash", "-lc", &shell_command])
                        .spawn()
                } else {
                    Err(std::io::Error::new(
                        std::io::ErrorKind::NotFound,
                        "Không tìm thấy terminal được chỉ định",
                    ))
                }
            })
            .or_else(|_| Command::new("sh").args(["-lc", command]).spawn())
            .map_err(|e| format!("Thực thi lệnh Claude CLI thất bại: {}", e))?;
        return Ok("Đã thực thi lệnh Claude CLI".to_string());
    }

    #[allow(unreachable_code)]
    Err("Thực thi Terminal Claude CLI chỉ hỗ trợ macOS, Windows và Linux".to_string())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeCliLaunchInfo {
    pub account_id: String,
    pub account_email: String,
    pub working_dir: String,
    pub launch_command: String,
}

fn prepare_claude_cli_launch(
    account_id: &str,
    working_dir: &str,
) -> Result<(ClaudeAccount, String, String), String> {
    let account = claude_account::load_account(account_id)
        .ok_or_else(|| format!("Claude account not found: {}", account_id))?;
    if matches!(
        account.auth_mode,
        ClaudeAuthMode::DesktopOAuth | ClaudeAuthMode::DesktopGateway
    ) {
        return Err(
            "Trạng thái đăng nhập Claude không thể khởi chạy Claude Code CLI, vui lòng dùng tài khoản OAuth / Setup Token.".to_string(),
        );
    }
    let normalized_working_dir = normalize_cli_working_dir(working_dir)?;
    let command = build_claude_cli_command(&normalized_working_dir, &BTreeMap::new())?;
    claude_account::inject_to_claude_config(account_id, None)?;
    crate::modules::provider_current_state::set_current_account_id(
        "claude_code_account",
        Some(account_id),
    )?;
    Ok((account, normalized_working_dir, command))
}

#[tauri::command]
pub async fn list_claude_accounts() -> Result<Vec<ClaudeAccount>, String> {
    tauri::async_runtime::spawn_blocking(claude_account::list_accounts_checked)
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command(async)]
pub fn delete_claude_account(account_id: String) -> Result<(), String> {
    claude_account::remove_account(&account_id)
}

#[tauri::command(async)]
pub fn delete_claude_accounts(account_ids: Vec<String>) -> Result<(), String> {
    claude_account::remove_accounts(&account_ids)
}

#[tauri::command]
pub async fn claude_uninstall_desktop_login_component() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(claude_account::uninstall_desktop_login_component)
        .await
        .map_err(|error| format!("Tác vụ gỡ cài đặt thành phần đăng nhập Claude thất bại: {}", error))?
}

#[tauri::command]
pub async fn claude_get_desktop_login_component_storage(
) -> Result<claude_account::ClaudeDesktopLoginComponentStorageInfo, String> {
    tauri::async_runtime::spawn_blocking(claude_account::desktop_login_component_storage_info)
        .await
        .map_err(|error| format!("Tác vụ đọc dung lượng chiếm dụng của thành phần đăng nhập Claude thất bại: {}", error))?
}

#[tauri::command]
pub async fn import_claude_from_json(
    app: AppHandle,
    json_content: String,
) -> Result<Vec<ClaudeAccount>, String> {
    let accounts = claude_account::import_from_json(&json_content)?;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(accounts)
}

#[tauri::command]
pub async fn import_claude_api_key(
    app: AppHandle,
    api_key: String,
    account_name: Option<String>,
    api_base_url: Option<String>,
    api_provider_id: Option<String>,
    api_provider_name: Option<String>,
    api_provider_source_tag: Option<String>,
    api_provider_website: Option<String>,
    api_provider_api_key_url: Option<String>,
    api_key_field: Option<String>,
    api_model_catalog: Option<Vec<String>>,
    api_extra_env: Option<BTreeMap<String, String>>,
) -> Result<ClaudeAccount, String> {
    let account = claude_account::import_api_key(
        &api_key,
        account_name.as_deref(),
        claude_account::ClaudeApiKeyProviderConfig {
            api_base_url,
            api_provider_id,
            api_provider_name,
            api_provider_source_tag,
            api_provider_website,
            api_provider_api_key_url,
            api_key_field,
            api_model_catalog,
            api_extra_env,
        },
    )?;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(account)
}

#[tauri::command]
pub async fn import_claude_desktop_gateway(
    app: AppHandle,
    api_key: String,
    account_name: Option<String>,
    api_base_url: Option<String>,
    api_provider_id: Option<String>,
    api_provider_name: Option<String>,
    api_provider_source_tag: Option<String>,
    api_provider_website: Option<String>,
    api_provider_api_key_url: Option<String>,
    api_key_field: Option<String>,
    api_model_catalog: Option<Vec<String>>,
    api_extra_env: Option<BTreeMap<String, String>>,
    auth_scheme: Option<String>,
    desktop_gateway_models: Option<Vec<String>>,
    desktop_gateway_connection_mode: Option<String>,
    desktop_gateway_upstream_models: Option<Vec<String>>,
    desktop_gateway_model_mappings: Option<Vec<ClaudeDesktopGatewayModelMapping>>,
) -> Result<ClaudeAccount, String> {
    let account = claude_account::import_desktop_gateway(
        &api_key,
        account_name.as_deref(),
        claude_account::ClaudeApiKeyProviderConfig {
            api_base_url,
            api_provider_id,
            api_provider_name,
            api_provider_source_tag,
            api_provider_website,
            api_provider_api_key_url,
            api_key_field,
            api_model_catalog,
            api_extra_env,
        },
        auth_scheme.as_deref(),
        desktop_gateway_models,
        desktop_gateway_connection_mode.as_deref(),
        desktop_gateway_upstream_models,
        desktop_gateway_model_mappings,
    )?;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(account)
}

#[tauri::command]
pub async fn update_claude_desktop_gateway(
    app: AppHandle,
    account_id: String,
    api_key: String,
    account_name: Option<String>,
    api_base_url: Option<String>,
    api_provider_id: Option<String>,
    api_provider_name: Option<String>,
    api_provider_source_tag: Option<String>,
    api_provider_website: Option<String>,
    api_provider_api_key_url: Option<String>,
    api_key_field: Option<String>,
    api_model_catalog: Option<Vec<String>>,
    api_extra_env: Option<BTreeMap<String, String>>,
    auth_scheme: Option<String>,
    desktop_gateway_models: Option<Vec<String>>,
    desktop_gateway_connection_mode: Option<String>,
    desktop_gateway_upstream_models: Option<Vec<String>>,
    desktop_gateway_model_mappings: Option<Vec<ClaudeDesktopGatewayModelMapping>>,
) -> Result<ClaudeAccount, String> {
    let account = claude_account::update_desktop_gateway(
        &account_id,
        &api_key,
        account_name.as_deref(),
        claude_account::ClaudeApiKeyProviderConfig {
            api_base_url,
            api_provider_id,
            api_provider_name,
            api_provider_source_tag,
            api_provider_website,
            api_provider_api_key_url,
            api_key_field,
            api_model_catalog,
            api_extra_env,
        },
        auth_scheme.as_deref(),
        desktop_gateway_models,
        desktop_gateway_connection_mode.as_deref(),
        desktop_gateway_upstream_models,
        desktop_gateway_model_mappings,
    )?;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(account)
}

#[tauri::command]
pub async fn claude_desktop_gateway_list_models(
    api_key: String,
    api_base_url: String,
    auth_scheme: Option<String>,
) -> Result<ClaudeDesktopGatewayModelsResult, String> {
    claude_account::list_desktop_gateway_models(&api_base_url, &api_key, auth_scheme.as_deref())
        .await
}

#[tauri::command]
pub async fn claude_cli_login_open() -> Result<(), String> {
    let binary = super::cli_launch_path::resolve_claude_cli()?;
    let command = build_claude_cli_command_for_context(None, None, "auth login", &BTreeMap::new(), &binary);
    tauri::async_runtime::spawn_blocking(move || execute_claude_cli_command(&command, None))
        .await
        .map_err(|error| error.to_string())??;
    Ok(())
}

#[tauri::command]
pub async fn claude_cli_login_status() -> Result<bool, String> {
    let binary = super::cli_launch_path::resolve_claude_cli()?;
    let mut command = tokio::process::Command::new(binary);
    command.args(["auth", "status", "--json"]).kill_on_drop(true);
    #[cfg(target_os = "windows")]
    command.creation_flags(0x08000000);
    let output = tokio::time::timeout(std::time::Duration::from_secs(10), command.output())
        .await
        .map_err(|_| "CLAUDE_CLI_AUTH_STATUS_UNAVAILABLE".to_string())?
        .map_err(|_| "CLAUDE_CLI_AUTH_STATUS_UNAVAILABLE".to_string())?;
    parse_official_cli_login_status(&output.stdout)
}

fn parse_official_cli_login_status(output: &[u8]) -> Result<bool, String> {
    let status: serde_json::Value = serde_json::from_slice(output)
        .map_err(|_| "CLAUDE_CLI_AUTH_STATUS_UNAVAILABLE".to_string())?;
    status.get("loggedIn").and_then(serde_json::Value::as_bool)
        .ok_or_else(|| "CLAUDE_CLI_AUTH_STATUS_UNAVAILABLE".to_string())
}

#[cfg(test)]
#[test]
fn platform_authorization_tests_claude_reads_only_the_official_status() {
    assert_eq!(parse_official_cli_login_status(br#"{"loggedIn":true,"authMethod":"claude.ai"}"#), Ok(true));
    assert_eq!(parse_official_cli_login_status(br#"{"loggedIn":false}"#), Ok(false));
    assert!(parse_official_cli_login_status(br#"{"loggedIn":"unknown"}"#).is_err());
}

#[tauri::command]
pub async fn import_claude_cli_from_local(app: AppHandle) -> Result<ClaudeAccount, String> {
    let account = claude_account::import_cli_from_local()?;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(account)
}

#[tauri::command]
pub async fn claude_desktop_login_start(
    app: AppHandle,
    progress_id: Option<String>,
) -> Result<ClaudeDesktopLoginStartResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        claude_account::start_desktop_login(Some(app), progress_id)
    })
    .await
    .map_err(|error| format!("Khởi chạy tác vụ đăng nhập Claude thất bại: {}", error))?
}

#[tauri::command]
pub async fn claude_desktop_login_complete(
    app: AppHandle,
    login_id: String,
    account_name: Option<String>,
) -> Result<ClaudeAccount, String> {
    let account = tauri::async_runtime::spawn_blocking(move || {
        claude_account::complete_desktop_login(&login_id, account_name.as_deref())
    })
    .await
    .map_err(|error| format!("Hoàn tất tác vụ đăng nhập Claude thất bại: {}", error))??;
    let _ = crate::modules::tray::update_tray_menu(&app);
    Ok(account)
}

#[tauri::command]
pub fn claude_desktop_login_cancel(login_id: Option<String>) -> Result<(), String> {
    claude_account::cancel_desktop_login(login_id.as_deref())
}

#[tauri::command]
pub async fn claude_open_verification_window(account_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        claude_account::open_desktop_verification_window(&account_id)
    })
    .await
    .map_err(|error| format!("Tác vụ mở cửa sổ xác minh Claude thất bại: {}", error))?
}

#[tauri::command]
pub fn export_claude_accounts(account_ids: Vec<String>) -> Result<String, String> {
    claude_account::export_accounts(&account_ids)
}

#[tauri::command]
pub async fn refresh_claude_quota(
    app: AppHandle,
    account_id: String,
) -> Result<ClaudeAccount, String> {
    let started_at = Instant::now();
    logger::log_info(&format!(
        "[Claude Command] Bắt đầu làm mới tài khoản thủ công: account_id={}",
        account_id
    ));

    let account = claude_account::refresh_account_quota(&account_id).await?;
    let _ = crate::modules::tray::update_tray_menu(&app);
    if let Some(error) = &account.quota_error {
        logger::log_warn(&format!(
            "[Claude Command] Làm mới thất bại: account_id={}, code={}, elapsed={}ms",
            account.id,
            error.code.as_deref().unwrap_or("unknown"),
            started_at.elapsed().as_millis()
        ));
    } else {
        logger::log_info(&format!(
            "[Claude Command] Làm mới hoàn tất: account_id={}, email={}, elapsed={}ms",
            account.id,
            account.email,
            started_at.elapsed().as_millis()
        ));
    }
    Ok(account)
}

#[tauri::command]
pub async fn refresh_all_claude_quotas(app: AppHandle) -> Result<i32, String> {
    let started_at = Instant::now();
    logger::log_info("[Claude Command] Bắt đầu làm mới hàng loạt");
    let results = claude_account::refresh_all_quotas().await?;
    let success_count = results
        .iter()
        .filter(|(_, item)| item.as_ref().is_ok_and(|account| account.quota_error.is_none()))
        .count();
    let failed_count = results.len().saturating_sub(success_count);
    let _ = crate::modules::tray::update_tray_menu(&app);
    logger::log_info(&format!(
        "[Claude Command] Làm mới hàng loạt hoàn tất: success={}, failed={}, elapsed={}ms",
        success_count,
        failed_count,
        started_at.elapsed().as_millis()
    ));
    Ok(success_count as i32)
}

#[tauri::command]
pub fn update_claude_account_tags(
    account_id: String,
    tags: Vec<String>,
) -> Result<ClaudeAccount, String> {
    claude_account::update_account_tags(&account_id, tags)
}

#[tauri::command]
pub fn update_claude_account_plan(
    account_id: String,
    plan_type: Option<String>,
) -> Result<ClaudeAccount, String> {
    claude_account::update_account_plan(&account_id, plan_type.as_deref())
}

#[tauri::command]
pub fn update_claude_account_note(
    account_id: String,
    note: Option<String>,
) -> Result<ClaudeAccount, String> {
    claude_account::update_account_note(&account_id, note.as_deref())
}

#[tauri::command]
pub fn get_claude_accounts_index_path() -> Result<String, String> {
    claude_account::accounts_index_path_string()
}

#[tauri::command]
pub fn claude_get_cli_launch_command(
    app: AppHandle,
    account_id: String,
    working_dir: String,
) -> Result<ClaudeCliLaunchInfo, String> {
    let started_at = Instant::now();
    logger::log_info(&format!(
        "[Claude CLI] Chuẩn bị lệnh khởi chạy: account_id={}, working_dir={}",
        account_id, working_dir
    ));

    let (account, normalized_working_dir, command) =
        prepare_claude_cli_launch(&account_id, &working_dir)?;
    let _ = crate::modules::tray::update_tray_menu(&app);

    logger::log_info(&format!(
        "[Claude CLI] Đã chuẩn bị lệnh khởi chạy: account_id={}, email={}, elapsed={}ms",
        account.id,
        account.email,
        started_at.elapsed().as_millis()
    ));

    Ok(ClaudeCliLaunchInfo {
        account_id: account.id,
        account_email: account.email,
        working_dir: normalized_working_dir,
        launch_command: command,
    })
}

#[tauri::command]
pub fn claude_execute_cli_launch_command(
    app: AppHandle,
    account_id: String,
    working_dir: String,
    terminal: Option<String>,
) -> Result<String, String> {
    let started_at = Instant::now();
    logger::log_info(&format!(
        "[Claude CLI] Bắt đầu thực thi Terminal: account_id={}, working_dir={}",
        account_id, working_dir
    ));

    let (account, _normalized_working_dir, command) =
        prepare_claude_cli_launch(&account_id, &working_dir)?;
    let result = execute_claude_cli_command(&command, terminal)?;
    let _ = crate::modules::tray::update_tray_menu(&app);

    logger::log_info(&format!(
        "[Claude CLI] Thực thi Terminal hoàn tất: account_id={}, email={}, elapsed={}ms",
        account.id,
        account.email,
        started_at.elapsed().as_millis()
    ));
    Ok(result)
}

#[tauri::command]
pub fn claude_launch_cli(
    app: AppHandle,
    account_id: String,
    working_dir: String,
    terminal: Option<String>,
) -> Result<String, String> {
    let started_at = Instant::now();
    logger::log_info(&format!(
        "[Claude CLI] Bắt đầu khởi chạy: account_id={}, working_dir={}",
        account_id, working_dir
    ));

    let (account, _normalized_working_dir, command) =
        prepare_claude_cli_launch(&account_id, &working_dir)?;
    let result = execute_claude_cli_command(&command, terminal)?;
    let _ = crate::modules::tray::update_tray_menu(&app);

    logger::log_info(&format!(
        "[Claude CLI] Khởi chạy hoàn tất: account_id={}, email={}, elapsed={}ms",
        account.id,
        account.email,
        started_at.elapsed().as_millis()
    ));
    Ok(result)
}

#[tauri::command]
pub async fn switch_claude_account(app: AppHandle, account_id: String) -> Result<String, String> {
    let result = tauri::async_runtime::spawn_blocking(move || switch_claude_account_impl(account_id))
        .await
        .map_err(|error| error.to_string())?;
    if result.is_ok() {
        let _ = crate::modules::tray::update_tray_menu(&app);
    }
    result
}

fn switch_claude_account_impl(account_id: String) -> Result<String, String> {
    let started_at = Instant::now();
    logger::log_info(&format!(
        "[Claude Switch] Bắt đầu chuyển tài khoản: account_id={}",
        account_id
    ));

    let account = claude_account::load_account(&account_id)
        .ok_or_else(|| format!("Claude account not found: {}", account_id))?;
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    let _desktop_switch = if matches!(
        account.auth_mode,
        ClaudeAuthMode::DesktopOAuth | ClaudeAuthMode::DesktopGateway
    ) {
        // Keep the live profile, outgoing backup and active account update
        // within one switch.
        Some(claude_account::CLAUDE_DESKTOP_SWITCH_LOCK
            .lock()
            .map_err(|_| "Không thể lấy khóa chuyển đổi Claude Desktop")?)
    } else {
        None
    };
    let sync_warning = claude_account::inject_to_claude(&account_id)?;
    claude_account::touch_last_used(&account_id)?;
    let current_platform = if matches!(
        account.auth_mode,
        ClaudeAuthMode::DesktopOAuth | ClaudeAuthMode::DesktopGateway
    ) {
        "claude_desktop_account"
    } else {
        "claude_code_account"
    };
    crate::modules::provider_current_state::set_current_account_id(
        current_platform,
        Some(account_id.as_str()),
    )?;

    logger::log_info(&format!(
        "[Claude Switch] Chuyển tài khoản thành công: account_id={}, email={}, elapsed={}ms",
        account.id,
        account.email,
        started_at.elapsed().as_millis()
    ));
    let message = match account.auth_mode {
        ClaudeAuthMode::DesktopGateway => {
            format!("Đã áp dụng cấu hình nhà cung cấp Claude Desktop: {}", account.email)
        }
        ClaudeAuthMode::DesktopOAuth => format!("Đã chuyển trạng thái đăng nhập Claude Desktop: {}", account.email),
        ClaudeAuthMode::ApiKey => format!("Đã áp dụng API Key cho Claude Code: {}", account.email),
        _ => format!("Chuyển đổi hoàn tất: {}", account.email),
    };
    Ok(match sync_warning {
        Some(warning) => format!("{message}（{warning}）"),
        None => message,
    })
}
