use crate::modules::antigravity_ui_upgrade::{
    self, AntigravityUiUpgradeState, PatcherActionResult, PluginSourceFiles, UpstreamReleaseInfo,
};
use crate::modules::discord_user_presence::{
    self, DiscordPresenceConfig, DiscordPresenceStatus,
};
use std::collections::BTreeMap;

#[tauri::command]
pub async fn antigravity_ui_get_state(
    custom_path: Option<String>,
    force_refresh: Option<bool>,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if force_refresh.unwrap_or(false) {
            antigravity_ui_upgrade::invalidate_state_cache();
        }
        antigravity_ui_upgrade::get_state(custom_path.as_deref())
    })
    .await
    .map_err(|e| format!("Lỗi đọc trạng thái nâng cấp giao diện Antigravity: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_seed_default_pets(
    custom_path: Option<String>,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::ensure_engine_activated(custom_path.as_deref())?;
        antigravity_ui_upgrade::seed_default_pets(custom_path.as_deref())
    })
    .await
    .map_err(|e| format!("Lỗi khởi tạo Pet mẫu: {e}"))?
}

fn persist_discord_presence_config(config: &DiscordPresenceConfig) {
    let mut entries = BTreeMap::new();
    entries.insert("userToken".to_string(), serde_json::json!(config.user_token));
    entries.insert("activityName".to_string(), serde_json::json!(config.activity_name));
    entries.insert("details".to_string(), serde_json::json!(config.details));
    entries.insert("state".to_string(), serde_json::json!(config.state));
    entries.insert("activityType".to_string(), serde_json::json!(config.activity_type));
    entries.insert("onlineStatus".to_string(), serde_json::json!(config.online_status));
    entries.insert("autoConnect".to_string(), serde_json::json!(config.auto_connect));
    if let Some(ref app_id) = config.application_id {
        entries.insert("applicationId".to_string(), serde_json::json!(app_id));
    }
    if let Some(ref img_url) = config.large_image_url {
        entries.insert("largeImageUrl".to_string(), serde_json::json!(img_url));
    }
    let _ = antigravity_ui_upgrade::update_plugin_storage("discord-rich-presence", entries, None);
}

#[tauri::command]
pub async fn discord_presence_connect(
    config: DiscordPresenceConfig,
) -> Result<DiscordPresenceStatus, String> {
    // Always persist the user's chosen settings (including autoConnect) immediately
    persist_discord_presence_config(&config);
    discord_user_presence::connect(config).await
}

#[tauri::command]
pub async fn discord_presence_save_config(
    config: DiscordPresenceConfig,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        persist_discord_presence_config(&config);
        antigravity_ui_upgrade::get_state(None)
    })
    .await
    .map_err(|e| format!("Lỗi lưu cấu hình Discord: {e}"))?
}

fn clear_discord_presence_config() {
    let mut entries = BTreeMap::new();
    entries.insert("userToken".to_string(), serde_json::json!(""));
    entries.insert("activityName".to_string(), serde_json::json!("Antigravity"));
    entries.insert(
        "details".to_string(),
        serde_json::json!("Đang lập trình cùng AI"),
    );
    entries.insert("state".to_string(), serde_json::json!("AMD+ Workspace"));
    entries.insert("activityType".to_string(), serde_json::json!(0));
    entries.insert("onlineStatus".to_string(), serde_json::json!("online"));
    entries.insert("autoConnect".to_string(), serde_json::json!(false));
    entries.insert("applicationId".to_string(), serde_json::json!(""));
    entries.insert("largeImageUrl".to_string(), serde_json::json!(""));
    let _ = antigravity_ui_upgrade::update_plugin_storage("discord-rich-presence", entries, None);
    antigravity_ui_upgrade::invalidate_state_cache();
}

#[tauri::command]
pub async fn discord_presence_disconnect() -> Result<DiscordPresenceStatus, String> {
    let status = discord_user_presence::disconnect().await;
    let _ = tauri::async_runtime::spawn_blocking(clear_discord_presence_config).await;
    Ok(status)
}

#[tauri::command(async)]
pub fn discord_presence_get_status() -> DiscordPresenceStatus {
    discord_user_presence::get_status()
}

#[tauri::command]
pub async fn antigravity_ui_run_patcher(
    action: String,
    target_path: Option<String>,
) -> Result<PatcherActionResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::run_patcher_action(&action, target_path.as_deref())
    })
    .await
    .map_err(|e| format!("Lỗi chạy BetterGravity Patcher: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_update_settings(
    themes_enabled: Option<Vec<String>>,
    plugins_enabled: Option<Vec<String>>,
    developer_mode: Option<bool>,
    reapply_after_host_update: Option<bool>,
    custom_path: Option<String>,
) -> Result<AntigravityUiUpgradeState, String> {
    // Bật thêm theme/plugin yêu cầu AMD+ Engine đã kích hoạt (tắt bớt vẫn luôn được phép).
    {
        let themes = themes_enabled.clone();
        let plugins = plugins_enabled.clone();
        let path = custom_path.clone();
        tauri::async_runtime::spawn_blocking(move || {
            if antigravity_ui_upgrade::enables_new_items(themes.as_deref(), plugins.as_deref()) {
                antigravity_ui_upgrade::ensure_engine_activated(path.as_deref())
            } else {
                Ok(())
            }
        })
        .await
        .map_err(|e| format!("Lỗi kiểm tra AMD+ Engine: {e}"))??;
    }
    let discord_disabled = plugins_enabled
        .as_ref()
        .is_some_and(|list| !list.iter().any(|id| id == "discord-rich-presence"));
    if discord_disabled {
        let _ = discord_user_presence::disconnect().await;
    }
    tauri::async_runtime::spawn_blocking(move || {
        if discord_disabled {
            clear_discord_presence_config();
        }
        antigravity_ui_upgrade::update_settings(
            themes_enabled,
            plugins_enabled,
            developer_mode,
            reapply_after_host_update,
            custom_path.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("Lỗi lưu cấu hình BetterGravity: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_update_plugin_storage(
    plugin_id: String,
    entries: BTreeMap<String, serde_json::Value>,
    custom_path: Option<String>,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::update_plugin_storage(&plugin_id, entries, custom_path.as_deref())
    })
    .await
    .map_err(|e| format!("Lỗi lưu cài đặt plugin: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_read_theme(theme_id: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::read_theme_content(&theme_id)
    })
    .await
    .map_err(|e| format!("Lỗi đọc file theme: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_save_theme(
    file_name: String,
    css_content: String,
    enable: bool,
    custom_path: Option<String>,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::save_theme_content(
            &file_name,
            &css_content,
            enable,
            custom_path.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("Lỗi lưu theme CSS: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_delete_theme(
    theme_id: String,
    custom_path: Option<String>,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::delete_theme(&theme_id, custom_path.as_deref())
    })
    .await
    .map_err(|e| format!("Lỗi xóa theme: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_read_plugin_files(plugin_id: String) -> Result<PluginSourceFiles, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::read_plugin_files(&plugin_id)
    })
    .await
    .map_err(|e| format!("Lỗi đọc mã nguồn plugin: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_save_plugin_files(
    plugin_id: String,
    manifest_json: String,
    script_js: String,
    styles_css: Option<String>,
    custom_path: Option<String>,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::save_plugin_files(
            &plugin_id,
            &manifest_json,
            &script_js,
            styles_css.as_deref(),
            custom_path.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("Lỗi lưu mã nguồn plugin: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_create_plugin(
    plugin_id: String,
    name: String,
    description: String,
    author: String,
    template: String,
    enable_now: bool,
    custom_path: Option<String>,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::create_plugin_from_template(
            &plugin_id,
            &name,
            &description,
            &author,
            &template,
            enable_now,
            custom_path.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("Lỗi tạo plugin mới: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_delete_plugin(
    plugin_id: String,
    custom_path: Option<String>,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::delete_plugin(&plugin_id, custom_path.as_deref())
    })
    .await
    .map_err(|e| format!("Lỗi xóa plugin: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_refresh_catalog(
    custom_path: Option<String>,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::refresh_community_catalog(custom_path.as_deref())
    })
    .await
    .map_err(|e| format!("Lỗi cập nhật kho cộng đồng: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_install_community_item(
    kind: String,
    id: String,
    auto_enable: bool,
    custom_path: Option<String>,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if auto_enable {
            antigravity_ui_upgrade::ensure_engine_activated(custom_path.as_deref())?;
        }
        antigravity_ui_upgrade::install_community_item(
            &kind,
            &id,
            auto_enable,
            custom_path.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("Lỗi cài mục từ kho cộng đồng: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_create_backup(
    label: Option<String>,
    custom_path: Option<String>,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::create_backup(label.as_deref(), custom_path.as_deref())
    })
    .await
    .map_err(|e| format!("Lỗi tạo bản sao lưu: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_restore_backup(
    backup_id: String,
    custom_path: Option<String>,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::restore_backup(&backup_id, custom_path.as_deref())
    })
    .await
    .map_err(|e| format!("Lỗi khôi phục bản sao lưu: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_delete_backup(
    backup_id: String,
    custom_path: Option<String>,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::delete_backup(&backup_id, custom_path.as_deref())
    })
    .await
    .map_err(|e| format!("Lỗi xóa bản sao lưu: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_check_release(
    custom_path: Option<String>,
) -> Result<UpstreamReleaseInfo, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::check_upstream_release(custom_path.as_deref())
    })
    .await
    .map_err(|e| format!("Lỗi kiểm tra phiên bản BetterGravity mới nhất: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_get_pet_spritesheet(pet_id: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::get_pet_spritesheet_data_url(&pet_id)
    })
    .await
    .map_err(|e| format!("Lỗi tải spritesheet thú cưng: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_select_active_pet(
    pet_id: String,
    custom_path: Option<String>,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::ensure_engine_activated(custom_path.as_deref())?;
        antigravity_ui_upgrade::select_active_pet(&pet_id, custom_path.as_deref())
    })
    .await
    .map_err(|e| format!("Lỗi chọn thú cưng chính: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_import_wallpaper(
    source_path: String,
    custom_path: Option<String>,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::import_wallpaper(&source_path, custom_path.as_deref())
    })
    .await
    .map_err(|e| format!("Lỗi nhập ảnh nền: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_delete_wallpaper(
    file_name: String,
    custom_path: Option<String>,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::delete_wallpaper(&file_name, custom_path.as_deref())
    })
    .await
    .map_err(|e| format!("Lỗi xóa ảnh nền: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_get_wallpaper_data_url(file_name: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::get_wallpaper_data_url(&file_name)
    })
    .await
    .map_err(|e| format!("Lỗi đọc ảnh nền xem trước: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_sync_langpack_config(
    locale: String,
    sync_ai_output_lang: bool,
    auto_translate_thinking: bool,
    enable_plugin: bool,
    stop_legacy_daemon: bool,
    sync_ide: bool,
    custom_path: Option<String>,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if enable_plugin
            && antigravity_ui_upgrade::enables_new_items(None, Some(&["langpack".to_string()]))
        {
            antigravity_ui_upgrade::ensure_engine_activated(custom_path.as_deref())?;
        }
        antigravity_ui_upgrade::sync_langpack_config(
            &locale,
            sync_ai_output_lang,
            auto_translate_thinking,
            enable_plugin,
            stop_legacy_daemon,
            sync_ide,
            custom_path.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("Lỗi đồng bộ cấu hình ngôn ngữ: {e}"))?
}

#[tauri::command]
pub async fn antigravity_ui_stop_legacy_langpack(
    custom_path: Option<String>,
) -> Result<AntigravityUiUpgradeState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        antigravity_ui_upgrade::stop_legacy_langpack_daemon(custom_path.as_deref())
    })
    .await
    .map_err(|e| format!("Lỗi dừng tiến trình langpack cũ: {e}"))?
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalApiModelInfo {
    pub id: String,
    pub context_window: Option<u64>,
    pub supports_thinking: bool,
    pub supports_images: bool,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalApiProbeResult {
    pub ok: bool,
    pub provider: String,
    pub message: String,
    pub models: Vec<ExternalApiModelInfo>,
}

fn is_supported_external_chat_model(id: &str) -> bool {
    let lower = id.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return false;
    }
    const BLOCKED: &[&str] = &[
        "whisper",
        "distil-whisper",
        "playai-tts",
        "orpheus",
        "-tts",
        "/tts",
        "tts-",
        "speech",
        "transcribe",
        "audio-",
        "-audio",
        "llama-guard",
        "prompt-guard",
        "safeguard",
        "shieldgemma",
        "moderation",
        "omni-moderation",
        "embedding",
        "embed-",
        "-embed",
        "bge-",
        "e5-",
        "rerank",
        "dall-e",
        "imagen",
        "flux",
        "stable-diffusion",
        "sdxl",
        "sora",
        "veo",
        "realtime",
        "computer-use",
    ];
    !BLOCKED.iter().any(|pat| lower.contains(pat))
}

fn infer_external_thinking(id: &str) -> bool {
    let lower = id.trim().to_ascii_lowercase();
    [
        "qwen3",
        "qwen-3",
        "qwq",
        "deepseek-r1",
        "deepseek-reasoner",
        "gpt-oss",
        "kimi-k2-thinking",
        "thinking",
        "reasoner",
    ]
    .iter()
    .any(|p| lower.contains(p))
}

fn infer_external_vision(id: &str) -> bool {
    let lower = id.trim().to_ascii_lowercase();
    [
        "llama-4-scout",
        "llama-4-maverick",
        "-vision",
        "-vl",
        "vl-",
        "pixtral",
        "gpt-4o",
        "gpt-4.1",
        "gpt-5",
        "claude-3",
        "claude-4",
        "gemini-2",
        "gemini-3",
        "gemini-4",
    ]
    .iter()
    .any(|p| lower.contains(p))
}

#[tauri::command]
pub async fn antigravity_ui_probe_external_api(
    provider: String,
    api_key: String,
    base_url: Option<String>,
) -> Result<ExternalApiProbeResult, String> {
    let provider_norm = provider.trim().to_ascii_lowercase();
    let key = api_key.trim().to_string();
    if key.is_empty() {
        return Ok(ExternalApiProbeResult {
            ok: false,
            provider: provider_norm,
            message: "Vui lòng nhập Khóa API trước khi kiểm tra.".to_string(),
            models: Vec::new(),
        });
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .user_agent("AMDPlus-Engine-Probe/2.0")
        .build()
        .map_err(|e| format!("Không thể khởi tạo HTTP client: {e}"))?;

    if provider_norm == "gemini" {
        let base = base_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("https://generativelanguage.googleapis.com")
            .trim_end_matches('/');
        let url = format!("{base}/v1beta/models?pageSize=1000");
        let resp = client
            .get(&url)
            .header("x-goog-api-key", &key)
            .send()
            .await
            .map_err(|e| format!("Không thể kết nối Gemini API: {e}"))?;
        let status = resp.status();
        let body_text = resp.text().await.unwrap_or_default();
        if !status.is_success() {
            return Ok(ExternalApiProbeResult {
                ok: false,
                provider: provider_norm,
                message: format!("Gemini API trả về HTTP {}. Hãy kiểm tra lại khóa API.", status.as_u16()),
                models: Vec::new(),
            });
        }
        let parsed: serde_json::Value = serde_json::from_str(&body_text).unwrap_or_default();
        let mut models = Vec::new();
        if let Some(arr) = parsed.get("models").and_then(|v| v.as_array()) {
            for item in arr {
                let name = item
                    .get("name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim_start_matches("models/")
                    .trim();
                if name.is_empty() || !is_supported_external_chat_model(name) {
                    continue;
                }
                let methods = item
                    .get("supportedGenerationMethods")
                    .and_then(|v| v.as_array());
                if let Some(ms) = methods {
                    if !ms.iter().any(|m| m.as_str().unwrap_or("").contains("generateContent")) {
                        continue;
                    }
                }
                models.push(ExternalApiModelInfo {
                    id: name.to_string(),
                    context_window: item.get("inputTokenLimit").and_then(|v| v.as_u64()),
                    supports_thinking: name.contains("2.5") || name.contains("3.") || name.contains("thinking"),
                    supports_images: true,
                });
            }
        }
        return Ok(ExternalApiProbeResult {
            ok: true,
            provider: provider_norm,
            message: format!("Gemini API hợp lệ — tìm thấy {} mô hình chat hỗ trợ.", models.len()),
            models,
        });
    }

    let default_base = if provider_norm == "groq" {
        "https://api.groq.com/openai/v1"
    } else {
        "https://api.openai.com/v1"
    };
    let raw_base = base_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(default_base)
        .trim_end_matches('/')
        .trim_end_matches("/chat/completions")
        .trim_end_matches("/models");
    let url = format!("{raw_base}/models");

    let resp = client
        .get(&url)
        .bearer_auth(&key)
        .send()
        .await
        .map_err(|e| format!("Không thể kết nối {raw_base}: {e}"))?;
    let status = resp.status();
    let body_text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        let detail = serde_json::from_str::<serde_json::Value>(&body_text)
            .ok()
            .and_then(|v| {
                v.get("error")
                    .and_then(|e| e.get("message"))
                    .and_then(|m| m.as_str())
                    .map(str::to_string)
            })
            .unwrap_or_default();
        let label = if provider_norm == "groq" { "Groq API" } else { "API" };
        let msg = if detail.is_empty() {
            format!("{label} trả về HTTP {}. Hãy kiểm tra lại khóa API.", status.as_u16())
        } else {
            format!("{label} trả về HTTP {}: {detail}", status.as_u16())
        };
        return Ok(ExternalApiProbeResult {
            ok: false,
            provider: provider_norm,
            message: msg,
            models: Vec::new(),
        });
    }

    let parsed: serde_json::Value = serde_json::from_str(&body_text).unwrap_or_default();
    let raw_list = parsed
        .get("data")
        .and_then(|v| v.as_array())
        .or_else(|| parsed.get("models").and_then(|v| v.as_array()));

    let mut seen = std::collections::HashSet::new();
    let mut models = Vec::new();
    if let Some(arr) = raw_list {
        for item in arr {
            if item.get("active").and_then(|v| v.as_bool()) == Some(false) {
                continue;
            }
            let id = item
                .get("id")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();
            if id.is_empty() || !seen.insert(id.to_string()) || !is_supported_external_chat_model(id) {
                continue;
            }
            let ctx = item
                .get("context_window")
                .or_else(|| item.get("context_length"))
                .and_then(|v| v.as_u64());
            models.push(ExternalApiModelInfo {
                id: id.to_string(),
                context_window: ctx,
                supports_thinking: infer_external_thinking(id),
                supports_images: infer_external_vision(id),
            });
        }
    }
    models.sort_by(|a, b| a.id.cmp(&b.id));
    let label = if provider_norm == "groq" { "Groq API" } else { "OpenAI-Compatible API" };
    Ok(ExternalApiProbeResult {
        ok: true,
        provider: provider_norm,
        message: format!(
            "{label} hợp lệ — {} mô hình chat được hỗ trợ (đã lọc bỏ Whisper/TTS/Guard/Embedding).",
            models.len()
        ),
        models,
    })
}
