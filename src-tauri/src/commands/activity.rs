use crate::modules::activity_log::{self, ActivityPage, ActivityQuery, ActivityRecord, ActivityStats};
use std::path::PathBuf;

async fn run_blocking<T: Send + 'static>(
    task: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tokio::task::spawn_blocking(task)
        .await
        .map_err(|error| format!("Tác vụ lịch sử hoạt động thất bại: {error}"))?
}

#[tauri::command]
pub async fn activity_list(query: Option<ActivityQuery>) -> Result<ActivityPage, String> {
    run_blocking(move || activity_log::list(query.unwrap_or_default())).await
}

#[tauri::command]
pub async fn activity_stats() -> Result<ActivityStats, String> {
    run_blocking(activity_log::stats).await
}

#[tauri::command]
pub async fn activity_clear(before: Option<i64>) -> Result<usize, String> {
    let removed = run_blocking(move || activity_log::clear(before)).await?;
    activity_log::record(
        ActivityRecord::new("data", "Xóa lịch sử hoạt động", "success").detail(&format!("{removed} tệp")),
    );
    Ok(removed)
}

#[tauri::command]
pub async fn activity_export(path: String, query: Option<ActivityQuery>) -> Result<usize, String> {
    let target = PathBuf::from(path.trim());
    if target.as_os_str().is_empty() {
        return Err("Đường dẫn xuất không hợp lệ".into());
    }
    run_blocking(move || activity_log::export(&target, query.unwrap_or_default())).await
}

#[tauri::command]
pub async fn activity_open_directory() -> Result<(), String> {
    let dir = run_blocking(activity_log::activity_dir).await?;
    crate::commands::logs::open_directory(&dir)
}

/// Cho phép giao diện ghi một hoạt động có ngữ cảnh rõ ràng (kết quả thành công/thất bại).
#[tauri::command]
pub fn activity_record(
    category: String,
    action: String,
    status: Option<String>,
    platform: Option<String>,
    target: Option<String>,
    detail: Option<String>,
) {
    activity_log::record(ActivityRecord {
        category: &category,
        action: &action,
        status: status.as_deref().unwrap_or("info"),
        platform: platform.as_deref(),
        target: target.as_deref(),
        detail: detail.as_deref(),
        source: Some("ui"),
        duration_ms: None,
    });
}

// ---------------------------------------------------------------------------
// Dung lượng ứng dụng (mục "Dung lượng" ở nhóm Hệ thống)
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn app_footprint_scan() -> Result<crate::modules::app_footprint::FootprintReport, String> {
    tokio::task::spawn_blocking(crate::modules::app_footprint::scan)
        .await
        .map_err(|error| format!("Quét dung lượng thất bại: {error}"))
}

#[tauri::command]
pub async fn app_footprint_open(id: String) -> Result<(), String> {
    let dir = run_blocking(move || crate::modules::app_footprint::path_for(&id)).await?;
    crate::commands::logs::open_directory(&dir)
}

#[tauri::command]
pub async fn app_footprint_clear(id: String) -> Result<u64, String> {
    let label = id.clone();
    let freed = run_blocking(move || crate::modules::app_footprint::clear(&id)).await?;
    activity_log::record(
        ActivityRecord::new("data", "Dọn dung lượng", "success")
            .target(&label)
            .detail(&format!("{freed} bytes")),
    );
    Ok(freed)
}
