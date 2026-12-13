use crate::modules::codex_cookie_import::{
    self, CookieImportItemResult, J2TeamBatchImportResult, SavedCookieAccountMeta,
};
use tauri::AppHandle;

#[tauri::command]
pub async fn codex_import_j2team_cookies(
    app: AppHandle,
    payload: String,
    proxy_url: Option<String>,
    save_cookies_dpapi: Option<bool>,
) -> Result<J2TeamBatchImportResult, String> {
    codex_cookie_import::import_j2team_cookies_batch(
        app,
        payload,
        proxy_url,
        save_cookies_dpapi.unwrap_or(false),
    )
    .await
    .map_err(String::from)
}

#[tauri::command]
pub async fn codex_cancel_j2team_cookie_import(job_id: String) -> Result<(), String> {
    codex_cookie_import::cancel_import_job(&job_id);
    Ok(())
}

#[tauri::command]
pub async fn codex_list_saved_j2team_cookie_accounts() -> Result<Vec<SavedCookieAccountMeta>, String>
{
    tauri::async_runtime::spawn_blocking(codex_cookie_import::list_saved_cookie_accounts)
        .await
        .map_err(|_| "Không đọc được danh sách cookies DPAPI.".to_string())
}

#[tauri::command]
pub async fn codex_refresh_from_saved_j2team_cookies(
    app: AppHandle,
    account_id: String,
    proxy_url: Option<String>,
) -> Result<CookieImportItemResult, String> {
    codex_cookie_import::refresh_account_from_saved_cookies(
        &app,
        &account_id,
        proxy_url.as_deref(),
    )
    .await
    .map_err(String::from)
}

#[tauri::command]
pub async fn codex_delete_saved_j2team_cookies(account_id: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        codex_cookie_import::delete_saved_cookies(&account_id)
    })
    .await
    .map_err(|_| "Lỗi xóa cookies DPAPI.".to_string())?
}
