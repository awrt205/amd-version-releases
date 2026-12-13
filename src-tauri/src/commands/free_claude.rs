//! Các lệnh Tauri IPC cho mục Free Claude (Alishahryar1/free-claude-code).

use std::collections::BTreeMap;

use crate::modules::free_claude::{self, FccProbeResult, FreeClaudeStatus};
use crate::modules::free_claude_server;

#[tauri::command]
pub async fn free_claude_get_status(
    force_refresh: Option<bool>,
    deep_scan: Option<bool>,
) -> Result<FreeClaudeStatus, String> {
    free_claude::get_status_with_options(
        force_refresh.unwrap_or(false),
        deep_scan.unwrap_or(false),
    )
    .await
}

#[tauri::command]
pub async fn free_claude_start_server() -> Result<FreeClaudeStatus, String> {
    free_claude_server::start_built_in_server().await?;
    free_claude::get_status().await
}

#[tauri::command]
pub async fn free_claude_stop_server() -> Result<FreeClaudeStatus, String> {
    free_claude_server::stop_built_in_server().await?;
    free_claude::get_status().await
}

#[tauri::command]
pub async fn free_claude_save_env(
    updates: BTreeMap<String, String>,
) -> Result<BTreeMap<String, String>, String> {
    tokio::task::spawn_blocking(move || free_claude::save_env_updates(updates))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn free_claude_probe_provider(
    provider_id: String,
    base_url: String,
    api_key: Option<String>,
) -> Result<FccProbeResult, String> {
    Ok(free_claude::probe_provider(&provider_id, &base_url, api_key.as_deref()).await)
}
