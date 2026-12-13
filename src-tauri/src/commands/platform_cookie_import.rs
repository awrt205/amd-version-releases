use crate::modules::j2team_cookie_common::SharedSavedCookieMeta;
use crate::modules::platform_cookie_import::{
    self, PlatformCookieBatchResult, PlatformCookieImportItemResult, PlatformCookieSupportInfo,
};
use tauri::AppHandle;

#[tauri::command]
pub fn platform_cookie_support(platform: String) -> PlatformCookieSupportInfo {
    platform_cookie_import::get_platform_cookie_support(&platform)
}

#[tauri::command]
pub async fn platform_import_j2team_cookies(
    app: AppHandle,
    platform: String,
    payload: String,
    save_cookies_dpapi: Option<bool>,
) -> Result<PlatformCookieBatchResult, String> {
    platform_cookie_import::import_batch(app, platform, payload, save_cookies_dpapi.unwrap_or(false))
        .await
        .map_err(String::from)
}

#[tauri::command]
pub async fn platform_cancel_j2team_cookie_import(job_id: String) -> Result<(), String> {
    platform_cookie_import::cancel_job(&job_id);
    Ok(())
}

#[tauri::command]
pub async fn platform_list_saved_j2team_cookie_accounts(
    platform: String,
) -> Result<Vec<SharedSavedCookieMeta>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        platform_cookie_import::list_saved_accounts(&platform)
    })
    .await
    .map_err(|_| "Lỗi đọc danh sách cookies DPAPI.".to_string())?
    .map_err(String::from)
}

#[tauri::command]
pub async fn platform_refresh_from_saved_j2team_cookies(
    app: AppHandle,
    platform: String,
    account_id: String,
) -> Result<PlatformCookieImportItemResult, String> {
    platform_cookie_import::refresh_from_saved(&app, &platform, &account_id)
        .await
        .map_err(String::from)
}

#[tauri::command]
pub async fn platform_delete_saved_j2team_cookies(
    platform: String,
    account_id: String,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        platform_cookie_import::delete_saved_account(&platform, &account_id)
    })
    .await
    .map_err(|_| "Lỗi xóa cookies DPAPI.".to_string())?
    .map_err(String::from)
}
