//! Tauri commands cho phân hệ HTTP ToolKit nhúng trong AMD+ Engine V2.0.0.

use crate::modules::http_toolkit::{
    self, HttpCaActionResult, HttpEntryDetailResponse, HttpToolkitQueryFilter,
    HttpToolkitQueryResponse, HttpToolkitStatus,
};

#[tauri::command]
pub async fn http_toolkit_get_status(force_ca_check: Option<bool>) -> Result<HttpToolkitStatus, String> {
    let mgr = http_toolkit::manager();
    let force = force_ca_check.unwrap_or(false);
    tokio::task::spawn_blocking(move || mgr.get_status(force))
        .await
        .map_err(|e| format!("Lỗi tác vụ kiểm tra trạng thái HTTP ToolKit: {e}"))
}

#[tauri::command]
pub async fn http_toolkit_set_capture(
    tap_enabled: bool,
    proxy_enabled: bool,
    deep_mitm: bool,
    proxy_port: Option<u16>,
) -> Result<HttpToolkitStatus, String> {
    let mgr = http_toolkit::manager();
    mgr.set_capture(tap_enabled, proxy_enabled, deep_mitm, proxy_port)
        .await
}

#[tauri::command]
pub async fn http_toolkit_query_entries(
    filter: Option<HttpToolkitQueryFilter>,
) -> Result<HttpToolkitQueryResponse, String> {
    let mgr = http_toolkit::manager();
    let f = filter.unwrap_or_default();
    tokio::task::spawn_blocking(move || mgr.query(&f))
        .await
        .map_err(|e| format!("Lỗi truy vấn dữ liệu HTTP ToolKit: {e}"))
}

#[tauri::command]
pub async fn http_toolkit_get_entry_detail(id: String) -> Result<HttpEntryDetailResponse, String> {
    let mgr = http_toolkit::manager();
    tokio::task::spawn_blocking(move || mgr.get_entry_detail(&id))
        .await
        .map_err(|e| format!("Lỗi đọc chi tiết bản ghi HTTP ToolKit: {e}"))?
}

#[tauri::command]
pub async fn http_toolkit_clear_entries() -> Result<HttpToolkitStatus, String> {
    let mgr = http_toolkit::manager();
    mgr.clear_entries();
    Ok(mgr.get_status(false))
}

#[tauri::command]
pub async fn http_toolkit_export_har(save_path: String) -> Result<String, String> {
    let mgr = http_toolkit::manager();
    tokio::task::spawn_blocking(move || mgr.export_har(&save_path))
        .await
        .map_err(|e| format!("Lỗi xuất tệp HAR: {e}"))?
}

#[tauri::command]
pub async fn http_toolkit_install_ca_cert() -> Result<HttpCaActionResult, String> {
    let mgr = http_toolkit::manager();
    tokio::task::spawn_blocking(move || mgr.install_ca_cert())
        .await
        .map_err(|e| format!("Lỗi cài đặt Root CA: {e}"))?
}

#[tauri::command]
pub async fn http_toolkit_uninstall_ca_cert() -> Result<HttpCaActionResult, String> {
    let mgr = http_toolkit::manager();
    tokio::task::spawn_blocking(move || mgr.uninstall_ca_cert())
        .await
        .map_err(|e| format!("Lỗi gỡ Root CA: {e}"))?
}

#[tauri::command]
pub async fn http_toolkit_get_ca_cert_path() -> Result<String, String> {
    let mgr = http_toolkit::manager();
    tokio::task::spawn_blocking(move || mgr.ca_cert_path())
        .await
        .map_err(|e| format!("Lỗi lấy đường dẫn chứng chỉ CA: {e}"))
}
