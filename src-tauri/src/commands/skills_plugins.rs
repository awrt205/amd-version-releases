use crate::modules::skills_plugins::{self, SkillsPluginsState};

#[tauri::command]
pub async fn skills_plugins_get_state(
    ai_id: String,
    workspace_path: Option<String>,
    force_refresh: Option<bool>,
) -> Result<SkillsPluginsState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if force_refresh.unwrap_or(false) {
            skills_plugins::invalidate_cache();
        }
        skills_plugins::get_state_with_workspace(&ai_id, workspace_path.as_deref())
    })
    .await
    .map_err(|e| format!("Lỗi đọc trạng thái Skill & Plugin: {e}"))?
}

#[tauri::command]
pub async fn skills_plugins_toggle_skill(
    ai_id: String,
    skill_id: String,
    enabled: bool,
) -> Result<SkillsPluginsState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        skills_plugins::invalidate_cache();
        skills_plugins::toggle_skill(&ai_id, &skill_id, enabled)
    })
    .await
    .map_err(|e| format!("Lỗi cập nhật kỹ năng: {e}"))?
}

#[tauri::command]
pub async fn skills_plugins_toggle_pack(
    ai_id: String,
    enabled: bool,
) -> Result<SkillsPluginsState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        skills_plugins::invalidate_cache();
        skills_plugins::toggle_pack(&ai_id, enabled)
    })
    .await
    .map_err(|e| format!("Lỗi cập nhật gói Agent Skills: {e}"))?
}

#[tauri::command]
pub async fn skills_plugins_toggle_native_plugin(
    ai_id: String,
    plugin_name: String,
    enabled: bool,
) -> Result<SkillsPluginsState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        skills_plugins::invalidate_cache();
        skills_plugins::toggle_native_plugin(&ai_id, &plugin_name, enabled)
    })
    .await
    .map_err(|e| format!("Lỗi cập nhật plugin: {e}"))?
}

#[tauri::command]
pub async fn skills_plugins_remove_custom_skill(
    ai_id: String,
    skill_id: String,
) -> Result<SkillsPluginsState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        skills_plugins::invalidate_cache();
        skills_plugins::remove_custom_skill(&ai_id, &skill_id)
    })
    .await
    .map_err(|e| format!("Lỗi gỡ kỹ năng tùy chỉnh: {e}"))?
}

#[tauri::command]
pub async fn skills_plugins_toggle_extra_pack(
    ai_id: String,
    pack_id: String,
    enabled: bool,
) -> Result<SkillsPluginsState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        skills_plugins::invalidate_cache();
        skills_plugins::toggle_extra_pack(&ai_id, &pack_id, enabled)
    })
    .await
    .map_err(|e| format!("Lỗi cập nhật bộ kỹ năng mở rộng: {e}"))?
}

#[tauri::command]
pub async fn skills_plugins_toggle_extra_pack_skill(
    ai_id: String,
    pack_id: String,
    skill_id: String,
    enabled: bool,
) -> Result<SkillsPluginsState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        skills_plugins::invalidate_cache();
        skills_plugins::toggle_extra_pack_skill(&ai_id, &pack_id, &skill_id, enabled)
    })
    .await
    .map_err(|e| format!("Lỗi cập nhật kỹ năng trong gói mở rộng: {e}"))?
}

#[tauri::command]
pub async fn skills_plugins_toggle_detected_item(
    ai_id: String,
    item_path: String,
    vault_id: Option<String>,
    name: Option<String>,
    description: Option<String>,
    source_kind: Option<String>,
    source_label: Option<String>,
    plugin_name: Option<String>,
    enabled: bool,
    workspace_path: Option<String>,
) -> Result<SkillsPluginsState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        skills_plugins::invalidate_cache();
        skills_plugins::toggle_detected_item(
            &ai_id,
            &item_path,
            vault_id.as_deref(),
            name.as_deref(),
            description.as_deref(),
            source_kind.as_deref(),
            source_label.as_deref(),
            plugin_name.as_deref(),
            enabled,
            workspace_path.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("Lỗi bật/tắt kỹ năng hoặc rule: {e}"))?
}
