//! Các lệnh Tauri IPC cho tab Scan Proxy tốc độ cao (Emilia-Powered).

use tauri::AppHandle;

use crate::modules::proxy_scanner::{
    self, FreeProxyHarvestResult, ProxyScanRequest, ProxyScanStartedInfo, ScannedProxyResult,
};

#[tauri::command]
pub async fn proxy_scanner_start(
    app: AppHandle,
    request: ProxyScanRequest,
) -> Result<ProxyScanStartedInfo, String> {
    proxy_scanner::start_scan(app, request).await
}

#[tauri::command(async)]
pub fn proxy_scanner_stop(scan_id: String) -> bool {
    proxy_scanner::stop_scan(&scan_id)
}

#[tauri::command]
pub async fn proxy_scanner_check_single(
    raw_proxy: String,
    mode: String,
    worker_urls: Vec<String>,
    timeout_ms: Option<u64>,
) -> Result<ScannedProxyResult, String> {
    proxy_scanner::check_single_proxy_deep(
        raw_proxy,
        mode,
        worker_urls,
        timeout_ms.unwrap_or(5000),
    )
    .await
}

#[tauri::command]
pub async fn proxy_scanner_fetch_url(url: String) -> Result<String, String> {
    proxy_scanner::fetch_remote_proxy_list(&url).await
}

#[tauri::command]
pub async fn proxy_scanner_harvest_free(
    mode: String,
    max_count: Option<usize>,
) -> Result<FreeProxyHarvestResult, String> {
    proxy_scanner::harvest_free_proxies(&mode, max_count.unwrap_or(300)).await
}
