#[tauri::command]
pub async fn load_apikey_fun_vault(
) -> Result<Option<modules::apikey_fun_vault::ApiKeyFunVault>, String> {
    tauri::async_runtime::spawn_blocking(modules::apikey_fun_vault::load)
        .await
        .map_err(|error| format!("Tác vụ đọc kho khóa APIKEY.FUN thất bại: {error}"))?
}

#[tauri::command]
pub async fn write_apikey_fun_vault(
    expected_revision: Option<u64>,
    keys: Vec<modules::apikey_fun_vault::ManagedApiKey>,
) -> Result<modules::apikey_fun_vault::ApiKeyFunVault, String> {
    tauri::async_runtime::spawn_blocking(move || {
        modules::apikey_fun_vault::write(expected_revision, keys)
    })
    .await
    .map_err(|error| format!("Tác vụ ghi kho khóa APIKEY.FUN thất bại: {error}"))?
}

#[tauri::command]
pub async fn schedule_apikey_fun_recovery_checkpoint() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(modules::apikey_fun_vault::schedule_recovery_checkpoint)
        .await
        .map_err(|error| format!("Tác vụ lên lịch khôi phục bản sao lưu APIKEY.FUN thất bại: {error}"))?
}

#[tauri::command]
pub async fn restore_apikey_fun_vault() -> Result<modules::apikey_fun_vault::ApiKeyFunVault, String>
{
    tauri::async_runtime::spawn_blocking(modules::apikey_fun_vault::restore)
        .await
        .map_err(|error| format!("Tác vụ khôi phục kho khóa APIKEY.FUN thất bại: {error}"))?
}

#[tauri::command]
pub async fn export_legacy_apikey_fun_vault(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        modules::apikey_fun_vault::export_legacy(std::path::Path::new(&path))
    })
    .await
    .map_err(|error| format!("Tác vụ xuất khóa phiên bản cũ APIKEY.FUN thất bại: {error}"))?
}
