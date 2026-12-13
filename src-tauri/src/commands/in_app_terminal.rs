//! Các lệnh Tauri IPC cho In-App Multi-Tab Terminal & IDE Launcher của AMD+.

use tauri::AppHandle;

use crate::modules::in_app_terminal::{
    self, CreateTerminalSessionRequest, TerminalSessionInfo,
};

#[tauri::command]
pub async fn in_app_terminal_create(
    app: AppHandle,
    request: CreateTerminalSessionRequest,
) -> Result<TerminalSessionInfo, String> {
    tokio::task::spawn_blocking(move || in_app_terminal::create_session(app, request))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn in_app_terminal_write(session_id: String, data: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || in_app_terminal::write_input(&session_id, &data))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn in_app_terminal_resize(
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    tokio::task::spawn_blocking(move || in_app_terminal::resize_session(&session_id, cols, rows))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn in_app_terminal_kill(session_id: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || in_app_terminal::kill_session(&session_id))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn in_app_terminal_list() -> Result<Vec<TerminalSessionInfo>, String> {
    tokio::task::spawn_blocking(in_app_terminal::list_sessions)
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn in_app_launch_ide(
    app_kind: String,
    workspace_path: Option<String>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        in_app_terminal::launch_ide_app(&app_kind, workspace_path.as_deref())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn cli_list_quick_tools(
    force_refresh: Option<bool>,
) -> Result<Vec<crate::modules::cli_discovery::QuickCliToolStatus>, String> {
    let force = force_refresh.unwrap_or(false);
    tokio::task::spawn_blocking(move || crate::modules::cli_discovery::list_quick_cli_tools(force))
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn cli_deep_scan_machine(
) -> Result<Vec<crate::modules::cli_discovery::QuickCliToolStatus>, String> {
    tokio::task::spawn_blocking(crate::modules::cli_discovery::run_full_deep_scan)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn cli_get_deep_scan_state(
) -> Result<crate::modules::cli_discovery::CliDeepScanState, String> {
    tokio::task::spawn_blocking(crate::modules::cli_discovery::get_deep_scan_state)
        .await
        .map_err(|err| err.to_string())
}
