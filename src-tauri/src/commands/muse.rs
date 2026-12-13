//! Tauri IPC Commands for the integrated Muse Platform (All 4 Tabs: Accounts/Quota/Proxy,
//! Media Studio/Queue/Extend/Batch/Library, AI Employees 7-Step Swap/Tasks, and API/MCP Gateway).

use std::path::PathBuf;

use serde::Serialize;
use tauri::AppHandle;

use crate::models::muse::{
    MuseAccount, MuseApiKeyRecord, MuseDashboardState, MuseEmployee, MuseEmployeeFile,
    MuseEmployeeSnapshot, MuseEmployeeSwap, MuseEmployeeTask, MuseExtendChain, MuseGatewaySettings,
    MuseGatewayStatus, MuseJob, MuseProxy, MuseTaskTurn,
};
use crate::modules::{
    muse_account, muse_api, muse_coordinator, muse_db, muse_employee,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RescanLibraryResponse {
    pub available: usize,
    pub missing: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedApiKeyResponse {
    pub record: MuseApiKeyRecord,
    pub plaintext_key: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingCodeResponse {
    pub code: String,
    pub expires_at_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmployeeFileContentResponse {
    pub path: String,
    pub content: String,
    pub sha256: String,
}

#[tauri::command]
pub async fn muse_get_dashboard_state() -> Result<MuseDashboardState, String> {
    tokio::task::spawn_blocking(|| {
        let conn = muse_db::open_db()?;
        Ok(MuseDashboardState {
            accounts: muse_db::list_accounts(&conn)?,
            proxies: muse_db::list_proxies(&conn)?,
            jobs: muse_db::list_jobs(&conn, 120)?,
            assets: muse_db::list_assets(&conn, 200)?,
            extend_chains: muse_db::list_extend_chains(&conn)?,
            employees: muse_db::list_employees(&conn)?,
            tasks: muse_db::list_employee_tasks(&conn, 100)?,
            api_keys: muse_db::list_api_keys(&conn)?,
            gateway: muse_api::get_gateway_status(),
            circuit_breaker_open: muse_account::is_circuit_breaker_open(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

// --- Tab 1: Accounts, Proxies & Quota ---

#[tauri::command]
pub async fn muse_create_proxy(
    label: String,
    scheme: String,
    host: String,
    port: u16,
    username: Option<String>,
    password: Option<String>,
) -> Result<MuseProxy, String> {
    tokio::task::spawn_blocking(move || {
        muse_account::create_proxy(label, scheme, host, port, username, password)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_delete_proxy(proxy_id: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || muse_account::delete_proxy(&proxy_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_test_proxy(proxy_id: String) -> Result<MuseProxy, String> {
    muse_account::test_proxy(&proxy_id).await
}

#[tauri::command]
pub async fn muse_create_account(
    alias: String,
    proxy_id: Option<String>,
    cookies_raw: Option<String>,
    max_concurrent: Option<u32>,
    tags: Option<Vec<String>>,
) -> Result<MuseAccount, String> {
    tokio::task::spawn_blocking(move || {
        muse_account::create_account(alias, proxy_id, cookies_raw, max_concurrent, tags)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_update_account_cookies(
    account_id: String,
    cookies_raw: String,
) -> Result<MuseAccount, String> {
    tokio::task::spawn_blocking(move || {
        muse_account::update_account_cookies(&account_id, &cookies_raw)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_update_account_settings(
    account_id: String,
    alias: Option<String>,
    proxy_id: Option<String>,
    max_concurrent: Option<u32>,
    media_when_staffed: Option<bool>,
    paused: Option<bool>,
    tags: Option<Vec<String>>,
) -> Result<MuseAccount, String> {
    tokio::task::spawn_blocking(move || {
        muse_account::update_account_settings(
            &account_id,
            alias,
            proxy_id,
            max_concurrent,
            media_when_staffed,
            paused,
            tags,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_delete_account(account_id: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || muse_account::delete_account(&account_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_check_account(account_id: String, wake: Option<bool>) -> Result<MuseAccount, String> {
    muse_account::check_and_sync_account(&account_id, wake.unwrap_or(true)).await
}

#[tauri::command]
pub async fn muse_open_login_window(
    app: AppHandle,
    account_id: String,
    takeover: Option<bool>,
    bounds: Option<muse_account::MuseBrowserBounds>,
) -> Result<String, String> {
    let b = bounds.unwrap_or(muse_account::MuseBrowserBounds {
        x: 240.0,
        y: 160.0,
        width: 960.0,
        height: 640.0,
    });
    muse_account::open_embedded_browser_tab(&app, &account_id, takeover.unwrap_or(false), b).await
}

#[tauri::command]
pub async fn muse_browser_set_bounds(
    app: AppHandle,
    account_id: String,
    bounds: muse_account::MuseBrowserBounds,
    visible: bool,
) -> Result<bool, String> {
    muse_account::set_embedded_browser_bounds(&app, &account_id, bounds, visible).await?;
    Ok(true)
}

#[tauri::command]
pub async fn muse_browser_hide_all(app: AppHandle) -> Result<bool, String> {
    muse_account::hide_all_embedded_browser_tabs(&app).await?;
    Ok(true)
}

#[tauri::command]
pub async fn muse_browser_close_tab(app: AppHandle, account_id: String) -> Result<bool, String> {
    muse_account::close_embedded_browser_tab(&app, &account_id).await?;
    Ok(true)
}

#[tauri::command]
pub async fn muse_browser_navigate(
    app: AppHandle,
    account_id: String,
    action: String,
) -> Result<bool, String> {
    muse_account::navigate_embedded_browser_tab(&app, &account_id, &action).await?;
    Ok(true)
}

#[tauri::command]
pub async fn muse_sync_login_cookies(
    app: AppHandle,
    account_id: String,
) -> Result<MuseAccount, String> {
    muse_account::sync_cookies_from_login_window(&app, &account_id).await
}

#[tauri::command]
pub async fn muse_parse_and_save_quota(
    account_id: String,
    dialog_text: String,
) -> Result<MuseAccount, String> {
    tokio::task::spawn_blocking(move || {
        let q = muse_account::parse_quota_dialog_text(&dialog_text);
        muse_account::save_parsed_quota(&account_id, &q)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_reset_circuit_breaker() -> Result<bool, String> {
    muse_account::set_circuit_breaker_open(false);
    Ok(true)
}

// --- Tab 2: Studio, Queue, Extend Chains, Batch & Library ---

#[tauri::command]
pub async fn muse_submit_job(
    kind: String,
    prompt: String,
    account_id: Option<String>,
    conversation_id: Option<String>,
    idempotency_key: Option<String>,
    reference_paths: Option<Vec<String>>,
) -> Result<MuseJob, String> {
    muse_coordinator::submit_job(
        kind,
        prompt,
        account_id,
        conversation_id,
        idempotency_key,
        None,
        reference_paths.unwrap_or_default(),
    )
}

#[tauri::command]
pub async fn muse_submit_batch(
    kind: String,
    prompts: Vec<String>,
    account_id: Option<String>,
    batch_name: Option<String>,
) -> Result<Vec<MuseJob>, String> {
    muse_coordinator::submit_batch_jobs(kind, prompts, account_id, batch_name)
}

#[tauri::command]
pub async fn muse_cancel_job(job_id: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || muse_coordinator::cancel_job(&job_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_clear_studio_chat(account_id: Option<String>) -> Result<usize, String> {
    tokio::task::spawn_blocking(move || muse_coordinator::clear_studio_chat(account_id.as_deref()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_retry_job(job_id: String) -> Result<MuseJob, String> {
    muse_coordinator::retry_job(&job_id)
}

#[tauri::command]
pub async fn muse_rescan_library() -> Result<RescanLibraryResponse, String> {
    tokio::task::spawn_blocking(|| {
        let (available, missing) = muse_coordinator::rescan_library()?;
        Ok(RescanLibraryResponse { available, missing })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_sync_remote_media(
    account_id: Option<String>,
) -> Result<muse_coordinator::SyncRemoteMediaResult, String> {
    muse_coordinator::sync_remote_media_from_muse(account_id).await
}

#[tauri::command]
pub async fn muse_open_asset_folder(asset_id: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || muse_coordinator::open_asset_folder(&asset_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_start_extend_chain(
    source_asset_id: String,
    mode: String,
    directive: Option<String>,
    target_steps: u32,
) -> Result<MuseExtendChain, String> {
    muse_coordinator::start_extend_chain(source_asset_id, mode, directive, target_steps)
}

#[tauri::command]
pub async fn muse_toggle_asset_favorite(asset_id: String, favorite: bool) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || muse_coordinator::toggle_asset_favorite(&asset_id, favorite))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_delete_asset(asset_id: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || muse_coordinator::delete_asset_to_trash(&asset_id))
        .await
        .map_err(|e| e.to_string())?
}

// --- Tab 3: AI Employees, CAS Snapshots, ZIP, 7-Step Swap & V-0001 Tasks ---

#[tauri::command]
pub async fn muse_create_employee(
    handle: String,
    name: String,
    role: String,
    account_id: Option<String>,
    auto_swap: Option<bool>,
) -> Result<MuseEmployee, String> {
    tokio::task::spawn_blocking(move || {
        muse_employee::create_employee(handle, name, role, account_id, auto_swap.unwrap_or(false))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_delete_employee(employee_id: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || muse_employee::delete_employee(&employee_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_list_employee_files(employee_id: String) -> Result<Vec<MuseEmployeeFile>, String> {
    tokio::task::spawn_blocking(move || muse_employee::list_employee_files(&employee_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_read_employee_file(
    employee_id: String,
    path: String,
) -> Result<EmployeeFileContentResponse, String> {
    tokio::task::spawn_blocking(move || {
        let (content, sha256) = muse_employee::read_employee_file_text(&employee_id, &path)?;
        Ok(EmployeeFileContentResponse {
            path,
            content,
            sha256,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_write_employee_file(
    employee_id: String,
    path: String,
    content: String,
    expected_base_sha256: Option<String>,
) -> Result<MuseEmployeeFile, String> {
    tokio::task::spawn_blocking(move || {
        muse_employee::write_employee_file(
            &employee_id,
            &path,
            content.as_bytes(),
            expected_base_sha256.as_deref(),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_list_employee_snapshots(
    employee_id: String,
) -> Result<Vec<MuseEmployeeSnapshot>, String> {
    tokio::task::spawn_blocking(move || {
        let conn = muse_db::open_db()?;
        muse_db::list_employee_snapshots(&conn, &employee_id)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_create_employee_snapshot(
    employee_id: String,
    note: Option<String>,
) -> Result<MuseEmployeeSnapshot, String> {
    tokio::task::spawn_blocking(move || {
        muse_employee::create_snapshot(&employee_id, "manual", note.as_deref().unwrap_or("Thủ công"))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_restore_employee_snapshot(
    employee_id: String,
    snapshot_id: String,
) -> Result<usize, String> {
    tokio::task::spawn_blocking(move || muse_employee::restore_snapshot(&employee_id, &snapshot_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_run_employee_swap(
    employee_id: String,
    to_account_id: String,
    mode: Option<String>,
) -> Result<MuseEmployeeSwap, String> {
    muse_employee::run_seven_step_swap(
        &employee_id,
        &to_account_id,
        mode.as_deref().unwrap_or("merge"),
    )
    .await
}

#[tauri::command]
pub async fn muse_list_employee_swaps(employee_id: String) -> Result<Vec<MuseEmployeeSwap>, String> {
    tokio::task::spawn_blocking(move || {
        let conn = muse_db::open_db()?;
        muse_db::list_employee_swaps(&conn, &employee_id)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_export_employee_zip(
    employee_id: String,
    dest_path: String,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        muse_employee::export_employee_zip(&employee_id, &PathBuf::from(dest_path))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_import_employee_zip(zip_path: String) -> Result<MuseEmployee, String> {
    tokio::task::spawn_blocking(move || muse_employee::import_employee_zip(&PathBuf::from(zip_path)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_create_employee_task(
    employee_ref: String,
    title: String,
    instructions: String,
) -> Result<MuseEmployeeTask, String> {
    muse_employee::create_employee_task(&employee_ref, title, instructions)
}

#[tauri::command]
pub async fn muse_reply_employee_task(
    task_code: String,
    message: String,
) -> Result<MuseEmployeeTask, String> {
    muse_employee::reply_employee_task(&task_code, message)
}

#[tauri::command]
pub async fn muse_list_task_turns(task_code: String) -> Result<Vec<MuseTaskTurn>, String> {
    tokio::task::spawn_blocking(move || {
        let conn = muse_db::open_db()?;
        muse_db::list_task_turns(&conn, &task_code)
    })
    .await
    .map_err(|e| e.to_string())?
}

// --- Tab 4: API & MCP Gateway (Local + LAN + OAuth 2.1 + 33 Tools) ---

#[tauri::command]
pub async fn muse_start_gateway(settings: MuseGatewaySettings) -> Result<MuseGatewayStatus, String> {
    muse_api::start_gateway(settings).await
}

#[tauri::command]
pub async fn muse_stop_gateway() -> Result<MuseGatewayStatus, String> {
    Ok(muse_api::stop_gateway())
}

#[tauri::command]
pub async fn muse_generate_pairing_code() -> Result<PairingCodeResponse, String> {
    let (code, expires_at_ms) = muse_api::generate_pairing_code();
    Ok(PairingCodeResponse {
        code,
        expires_at_ms,
    })
}

#[tauri::command]
pub async fn muse_create_api_key(
    name: String,
    scope: String,
) -> Result<CreatedApiKeyResponse, String> {
    tokio::task::spawn_blocking(move || {
        let (record, plaintext_key) = muse_api::create_api_key(name, scope)?;
        Ok(CreatedApiKeyResponse {
            record,
            plaintext_key,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_revoke_api_key(key_id: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || muse_api::revoke_api_key(&key_id))
        .await
        .map_err(|e| e.to_string())?
}
