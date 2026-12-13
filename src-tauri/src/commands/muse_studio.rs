//! Lệnh Tauri cho Muse › Studio (AMD+ Studio). Mọi việc chặn (I/O, chờ tiến trình con)
//! chạy trong `spawn_blocking` để không chặn IPC/WebView.

use tauri::AppHandle;

use crate::modules::muse_studio::{
    self, MuseStudioBounds, MuseStudioProject, MuseStudioRenderResult, MuseStudioStatus,
};

async fn blocking<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn muse_studio_status() -> Result<MuseStudioStatus, String> {
    blocking(|| Ok(muse_studio::status())).await
}

#[tauri::command]
pub async fn muse_studio_list_projects() -> Result<Vec<MuseStudioProject>, String> {
    blocking(muse_studio::list_projects).await
}

#[tauri::command]
pub async fn muse_studio_open(
    app: AppHandle,
    project_path: Option<String>,
    bounds: Option<MuseStudioBounds>,
) -> Result<MuseStudioStatus, String> {
    blocking(move || muse_studio::open_editor(&app, project_path, bounds)).await
}

#[tauri::command]
pub async fn muse_studio_set_bounds(
    app: AppHandle,
    bounds: MuseStudioBounds,
    visible: bool,
) -> Result<bool, String> {
    blocking(move || muse_studio::set_editor_bounds(&app, bounds, visible)).await
}

#[tauri::command]
pub async fn muse_studio_hide() -> Result<bool, String> {
    blocking(muse_studio::hide_editor).await
}

#[tauri::command]
pub async fn muse_studio_close() -> Result<MuseStudioStatus, String> {
    blocking(muse_studio::close_editor).await
}

#[tauri::command]
pub async fn muse_studio_new_project_from_assets(
    asset_ids: Vec<String>,
    name: Option<String>,
) -> Result<MuseStudioProject, String> {
    blocking(move || muse_studio::new_project_from_assets(asset_ids, name)).await
}

#[tauri::command]
pub async fn muse_studio_frame(
    project_path: String,
    at_seconds: Option<f64>,
) -> Result<String, String> {
    blocking(move || muse_studio::frame(project_path, at_seconds)).await
}

#[tauri::command]
pub async fn muse_studio_render(
    app: AppHandle,
    project_path: String,
    format: Option<String>,
    template: Option<String>,
) -> Result<MuseStudioRenderResult, String> {
    blocking(move || muse_studio::render(&app, project_path, format, template)).await
}
