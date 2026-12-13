use crate::modules::call_details::{self, CallDetailsSnapshot};

#[tauri::command]
pub async fn get_call_details(
    platform: String,
    conversation_id: Option<String>,
) -> Result<CallDetailsSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || {
        call_details::get_call_details(&platform, conversation_id.as_deref())
    })
    .await
    .map_err(|e| format!("Lỗi đọc chi tiết gọi mô hình: {e}"))?
}
