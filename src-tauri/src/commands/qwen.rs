use crate::modules::qwen_local::{
    self, QwenBenchmarkRecord, QwenChatSendRequest, QwenChatSendResponse, QwenConfig,
    QwenConversation, QwenDashboardState, QwenHardwareInfo, QwenLlamaEnginesOverview,
    QwenLlamaInstallStatus, QwenLocalModelsOverview, QwenMemoryItem, QwenMessage,
    QwenModelDownloadStatus, QwenProject, QwenServerStatus, QwenSkillItem,
};

#[tauri::command]
pub async fn qwen_get_dashboard_state() -> Result<QwenDashboardState, String> {
    qwen_local::get_dashboard_state().await
}

#[tauri::command(async)]
pub fn qwen_save_config(config: QwenConfig) -> Result<QwenConfig, String> {
    qwen_local::save_config(config)
}

#[tauri::command(async)]
pub fn qwen_detect_hardware() -> Result<QwenHardwareInfo, String> {
    Ok(qwen_local::detect_hardware())
}

#[tauri::command]
pub async fn qwen_server_status() -> Result<QwenServerStatus, String> {
    Ok(qwen_local::get_server_status().await)
}

#[tauri::command]
pub async fn qwen_server_start() -> Result<QwenServerStatus, String> {
    qwen_local::start_server().await
}

#[tauri::command]
pub async fn qwen_server_stop() -> Result<QwenServerStatus, String> {
    qwen_local::stop_server().await
}

#[tauri::command(async)]
pub fn qwen_list_projects() -> Result<Vec<QwenProject>, String> {
    qwen_local::list_projects()
}

#[tauri::command(async)]
pub fn qwen_save_project(
    id: Option<i64>,
    name: String,
    instructions: String,
    folder: String,
) -> Result<i64, String> {
    qwen_local::save_project(id, name, instructions, folder)
}

#[tauri::command(async)]
pub fn qwen_delete_project(id: i64) -> Result<(), String> {
    qwen_local::delete_project(id)
}

#[tauri::command(async)]
pub fn qwen_list_conversations(
    project_id: Option<i64>,
    query: Option<String>,
) -> Result<Vec<QwenConversation>, String> {
    qwen_local::list_conversations(project_id, query)
}

#[tauri::command(async)]
pub fn qwen_create_conversation(
    project_id: Option<i64>,
    title: Option<String>,
) -> Result<i64, String> {
    qwen_local::create_conversation(project_id, title)
}

#[tauri::command(async)]
pub fn qwen_rename_conversation(conv_id: i64, title: String) -> Result<(), String> {
    qwen_local::rename_conversation(conv_id, title)
}

#[tauri::command(async)]
pub fn qwen_delete_conversation(conv_id: i64) -> Result<(), String> {
    qwen_local::delete_conversation(conv_id)
}

#[tauri::command(async)]
pub fn qwen_get_messages(conv_id: i64) -> Result<Vec<QwenMessage>, String> {
    qwen_local::get_messages(conv_id)
}

#[tauri::command]
pub async fn qwen_chat_send(
    app: tauri::AppHandle,
    request: QwenChatSendRequest,
) -> Result<QwenChatSendResponse, String> {
    qwen_local::chat_send(app, request).await
}

#[tauri::command(async)]
pub fn qwen_chat_stop() -> Result<(), String> {
    qwen_local::stop_active_stream();
    Ok(())
}

#[tauri::command]
pub async fn qwen_compact_conversation(conv_id: i64) -> Result<String, String> {
    qwen_local::compact_conversation(conv_id).await
}

#[tauri::command(async)]
pub fn qwen_list_memories() -> Result<Vec<QwenMemoryItem>, String> {
    qwen_local::list_memories()
}

#[tauri::command(async)]
pub fn qwen_add_memory(
    text: String,
    drawer: String,
    due_date: Option<String>,
) -> Result<i64, String> {
    qwen_local::add_memory(text, drawer, due_date)
}

#[tauri::command(async)]
pub fn qwen_update_memory(
    id: i64,
    status: Option<String>,
    drawer: Option<String>,
) -> Result<(), String> {
    qwen_local::update_memory(id, status, drawer)
}

#[tauri::command(async)]
pub fn qwen_delete_memory(id: i64) -> Result<(), String> {
    qwen_local::delete_memory(id)
}

#[tauri::command(async)]
pub fn qwen_list_skills() -> Result<Vec<QwenSkillItem>, String> {
    qwen_local::list_skills()
}

#[tauri::command(async)]
pub fn qwen_save_skill(
    name: String,
    description: String,
    steps: String,
    old_slug: Option<String>,
) -> Result<QwenSkillItem, String> {
    qwen_local::save_skill(name, description, steps, old_slug)
}

#[tauri::command(async)]
pub fn qwen_toggle_skill(slug: String, enabled: bool) -> Result<(), String> {
    qwen_local::toggle_skill(slug, enabled)
}

#[tauri::command(async)]
pub fn qwen_delete_skill(slug: String) -> Result<(), String> {
    qwen_local::delete_skill(slug)
}

#[tauri::command]
pub async fn qwen_run_benchmark() -> Result<QwenBenchmarkRecord, String> {
    qwen_local::run_benchmark().await
}

#[tauri::command(async)]
pub fn qwen_list_llama_engines() -> Result<QwenLlamaEnginesOverview, String> {
    qwen_local::list_llama_engines()
}

#[tauri::command(async)]
pub fn qwen_get_llama_install_status() -> Result<QwenLlamaInstallStatus, String> {
    Ok(qwen_local::get_llama_install_status())
}

#[tauri::command]
pub async fn qwen_install_llama_server(
    app: tauri::AppHandle,
    variant: String,
) -> Result<QwenLlamaInstallStatus, String> {
    qwen_local::install_llama_server(app, variant).await
}

#[tauri::command(async)]
pub fn qwen_cancel_llama_install() -> Result<(), String> {
    qwen_local::cancel_llama_install()
}

#[tauri::command]
pub async fn qwen_select_llama_engine(variant: String) -> Result<QwenConfig, String> {
    qwen_local::select_llama_engine(variant).await
}

#[tauri::command]
pub async fn qwen_uninstall_llama_engine(variant: String) -> Result<QwenLlamaEnginesOverview, String> {
    qwen_local::uninstall_llama_engine(variant).await
}

#[tauri::command(async)]
pub fn qwen_list_local_models() -> Result<QwenLocalModelsOverview, String> {
    qwen_local::list_local_models()
}

#[tauri::command]
pub async fn qwen_download_gguf_model(
    app: tauri::AppHandle,
    preset_id: String,
) -> Result<QwenModelDownloadStatus, String> {
    qwen_local::download_gguf_model(app, preset_id).await
}

#[tauri::command(async)]
pub fn qwen_cancel_model_download() -> Result<(), String> {
    qwen_local::cancel_model_download()
}
