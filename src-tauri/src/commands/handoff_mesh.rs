//! Các lệnh Tauri IPC phục vụ giao diện Bàn giao ngữ cảnh & MCP Mesh (AMD+Pit — Tác giả: AMD+).

use serde::{Deserialize, Serialize};

use crate::modules::{
    handoff_compressor::{self, CreateSnapshotRequest},
    handoff_delivery::{self, ContinueInAppResult},
    handoff_mesh_store::{
        self, HandoffMeshSettings, HandoffSnapshot, MeshAgent, MeshArtifact, MeshFileLock, MeshTask,
    },
    handoff_runtime::{self, AiToolInstallStatus, SystemPrerequisiteStatus},
    handoff_watchdog::{self, LiveSessionInfo},
    mcp_bridge_installer::{self, McpBridgeOverview},
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HandoffMeshDashboardState {
    pub settings: HandoffMeshSettings,
    pub live_sessions: Vec<LiveSessionInfo>,
    pub snapshots: Vec<HandoffSnapshot>,
    pub agents: Vec<MeshAgent>,
    pub artifacts: Vec<MeshArtifact>,
    pub tasks: Vec<MeshTask>,
    pub file_locks: Vec<MeshFileLock>,
    pub bridge: McpBridgeOverview,
    pub tool_statuses: Vec<AiToolInstallStatus>,
    pub prerequisites: Vec<SystemPrerequisiteStatus>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTaskUiPayload {
    pub workspace_path: String,
    pub from_app: String,
    pub target_app: String,
    pub title: String,
    pub instructions: String,
    #[serde(default)]
    pub artifact_ids: Vec<String>,
    #[serde(default)]
    pub handoff_id: Option<String>,
    #[serde(default)]
    pub priority: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateArtifactUiPayload {
    pub workspace_path: String,
    pub author_app: String,
    pub kind: String,
    pub title: String,
    pub content_md: String,
    #[serde(default)]
    pub file_refs: Vec<String>,
}

#[tauri::command]
pub async fn handoff_get_dashboard_state() -> Result<HandoffMeshDashboardState, String> {
    tokio::task::spawn_blocking(|| {
        let settings = handoff_mesh_store::get_settings()?;
        let live_sessions = handoff_watchdog::get_cached_live_sessions();
        let snapshots = handoff_mesh_store::list_snapshots(None, 40)?;
        let agents = handoff_mesh_store::list_agents(None)?;
        let artifacts = handoff_mesh_store::list_artifacts(None, None, None, 40)?;
        let tasks = handoff_mesh_store::poll_tasks(None, None, None)?;
        let file_locks = handoff_mesh_store::list_file_locks(None)?;
        let bridge = mcp_bridge_installer::get_overview()?;
        let (tool_statuses, prerequisites) = handoff_runtime::get_cached_tools_and_prerequisites();
        Ok(HandoffMeshDashboardState {
            settings,
            live_sessions,
            snapshots,
            agents,
            artifacts,
            tasks,
            file_locks,
            bridge,
            tool_statuses,
            prerequisites,
        })
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn handoff_save_settings(
    settings: HandoffMeshSettings,
) -> Result<HandoffMeshSettings, String> {
    tokio::task::spawn_blocking(move || handoff_mesh_store::save_settings(settings))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn handoff_scan_live_sessions() -> Result<Vec<LiveSessionInfo>, String> {
    tokio::task::spawn_blocking(handoff_watchdog::scan_live_sessions)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn handoff_create_manual_snapshot(
    workspace_path: String,
    source_app: String,
    source_session_id: Option<String>,
    source_context_tokens: Option<u64>,
    source_context_limit: Option<u64>,
    source_context_percent: Option<f64>,
    custom_note: Option<String>,
) -> Result<HandoffSnapshot, String> {
    tokio::task::spawn_blocking(move || {
        handoff_compressor::create_and_persist_snapshot(CreateSnapshotRequest {
            workspace_path,
            source_app,
            source_session_id,
            trigger_reason: "manual".to_string(),
            source_context_tokens: source_context_tokens.unwrap_or(0),
            source_context_limit: source_context_limit.unwrap_or(0),
            source_context_percent: source_context_percent.unwrap_or(0.0),
            goal: None,
            summary: custom_note,
            completed_work: Vec::new(),
            next_steps: Vec::new(),
            active_files: Vec::new(),
            use_transcript_extractor: true,
        })
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn handoff_delete_snapshot(snapshot_id: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || handoff_mesh_store::delete_snapshot(&snapshot_id))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn handoff_continue_in_app(
    app: tauri::AppHandle,
    snapshot_id: String,
    target_app: String,
    launch_mode: Option<String>,
) -> Result<ContinueInAppResult, String> {
    tokio::task::spawn_blocking(move || {
        let snapshot = handoff_mesh_store::get_snapshot(Some(&snapshot_id), None)?
            .ok_or_else(|| format!("Không tìm thấy bản bàn giao: {snapshot_id}"))?;
        let mode = launch_mode.unwrap_or_else(|| "clipboard".to_string());
        handoff_delivery::continue_in_target_app(Some(app), &snapshot, &target_app, &mode)
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn mesh_create_task_from_ui(payload: CreateTaskUiPayload) -> Result<MeshTask, String> {
    tokio::task::spawn_blocking(move || {
        handoff_mesh_store::delegate_task(
            &payload.workspace_path,
            &payload.from_app,
            &payload.target_app,
            &payload.title,
            &payload.instructions,
            payload.artifact_ids,
            payload.handoff_id,
            payload.priority.as_deref(),
        )
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn mesh_create_artifact_from_ui(
    payload: CreateArtifactUiPayload,
) -> Result<MeshArtifact, String> {
    tokio::task::spawn_blocking(move || {
        handoff_mesh_store::publish_artifact(
            &payload.workspace_path,
            &payload.author_app,
            &payload.kind,
            &payload.title,
            &payload.content_md,
            payload.file_refs,
        )
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn mesh_update_task_status_from_ui(
    task_id: String,
    agent_app: String,
    status: String,
    result_summary: Option<String>,
) -> Result<MeshTask, String> {
    tokio::task::spawn_blocking(move || {
        handoff_mesh_store::update_task(
            &task_id,
            &agent_app,
            &status,
            result_summary.as_deref(),
            Vec::new(),
        )
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn mesh_delete_task(task_id: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || handoff_mesh_store::delete_task(&task_id))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn mesh_delete_artifact(artifact_id: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || handoff_mesh_store::delete_artifact(&artifact_id))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn mesh_force_release_lock(
    workspace_path: String,
    file_path: String,
) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || {
        handoff_mesh_store::force_release_lock(&workspace_path, &file_path)
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn mcp_bridge_get_overview() -> Result<McpBridgeOverview, String> {
    tokio::task::spawn_blocking(mcp_bridge_installer::get_overview)
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn mcp_bridge_connect_target(target_id: String) -> Result<McpBridgeOverview, String> {
    tokio::task::spawn_blocking(move || mcp_bridge_installer::connect_target(&target_id))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn mcp_bridge_disconnect_target(target_id: String) -> Result<McpBridgeOverview, String> {
    tokio::task::spawn_blocking(move || mcp_bridge_installer::disconnect_target(&target_id))
        .await
        .map_err(|err| err.to_string())?
}

static CONTEXT_V2_AUTO_SYNCED: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

/// Cờ người dùng đã chủ động gỡ plugin Context V2: không tự cài lại ngầm.
fn context_v2_opt_out_flag() -> Option<std::path::PathBuf> {
    crate::modules::account::get_data_dir()
        .ok()
        .map(|dir| dir.join("context-v2-plugin.uninstalled"))
}

fn context_v2_opted_out() -> bool {
    context_v2_opt_out_flag().is_some_and(|flag| flag.is_file())
}

fn amd_plus_context_plugin_dir(home: &std::path::Path) -> std::path::PathBuf {
    home.join(".gemini")
        .join("config")
        .join("plugins")
        .join("amd-plus")
}

fn ensure_context_v2_auto_synced() -> bool {
    if context_v2_opted_out() {
        return false;
    }
    if CONTEXT_V2_AUTO_SYNCED.load(std::sync::atomic::Ordering::Acquire) {
        return true;
    }
    let Ok(home) = dirs::home_dir().ok_or(()) else {
        return false;
    };
    let plugin_dir = home
        .join(".gemini")
        .join("config")
        .join("plugins")
        .join("amd-plus");
    let plugin_json = plugin_dir.join("plugin.json");
    let hooks_json_path = plugin_dir.join("hooks.json");
    let already_v2 = std::fs::read_to_string(&plugin_json)
        .ok()
        .is_some_and(|raw| {
            raw.contains("\"2.0.0\"")
                && raw.contains("AMD+ Context & Mesh V2.0.0")
                && raw.contains("\"logo\"")
                && plugin_dir.join("assets").join("logo.svg").is_file()
        });
    let hooks_schema_valid = std::fs::read_to_string(&hooks_json_path)
        .ok()
        .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
        .is_some_and(|val| {
            let spec = val.get("amd-plus-context-v2");
            let pre_ok = spec
                .and_then(|s| s.get("PreToolUse"))
                .and_then(|a| a.as_array())
                .and_then(|a| a.first())
                .and_then(|g| g.get("hooks"))
                .and_then(|h| h.as_array())
                .is_some_and(|h| !h.is_empty());
            let post_ok = spec
                .and_then(|s| s.get("PostToolUse"))
                .and_then(|a| a.as_array())
                .and_then(|a| a.first())
                .is_some_and(|g| {
                    let has_hooks = g
                        .get("hooks")
                        .and_then(|h| h.as_array())
                        .is_some_and(|h| !h.is_empty());
                    let has_read = g
                        .get("matcher")
                        .and_then(|m| m.as_str())
                        .is_some_and(|m| m.contains("read_file"));
                    has_hooks && has_read
                });
            pre_ok && post_ok
        });

    if let Ok((cli_path, _)) = crate::commands::desktop_cli::ensure_installed_cli_path(true) {
        let cmd = cli_path.to_string_lossy().to_string();
        if !already_v2 || !hooks_schema_valid {
            let _ = mcp_bridge_installer::install_amd_plus_v2_antigravity_plugin(&home, &cmd);
        }
        CONTEXT_V2_AUTO_SYNCED.store(true, std::sync::atomic::Ordering::Release);
        return true;
    }
    already_v2 && hooks_schema_valid
}

struct CachedDoctorReport {
    captured_at: std::time::Instant,
    report: amdpit_core::modules::context_engine::ContextDoctorReport,
}

static DOCTOR_CACHE: std::sync::OnceLock<
    std::sync::Mutex<std::collections::HashMap<String, CachedDoctorReport>>,
> = std::sync::OnceLock::new();

const DOCTOR_CACHE_TTL: std::time::Duration = std::time::Duration::from_secs(8);

#[tauri::command]
pub async fn context_engine_get_doctor(
    workspace_path: Option<String>,
    clean_agy_cache: Option<bool>,
    app_id: Option<String>,
) -> Result<amdpit_core::modules::context_engine::ContextDoctorReport, String> {
    tokio::task::spawn_blocking(move || {
        let clean = clean_agy_cache.unwrap_or(false);
        let cache_key = format!(
            "{}::{}",
            workspace_path.as_deref().unwrap_or("").trim(),
            app_id.as_deref().unwrap_or("").trim().to_ascii_lowercase()
        );
        let cache = DOCTOR_CACHE
            .get_or_init(|| std::sync::Mutex::new(std::collections::HashMap::new()));
        if !clean {
            if let Ok(guard) = cache.lock() {
                if let Some(hit) = guard.get(&cache_key) {
                    if hit.captured_at.elapsed() < DOCTOR_CACHE_TTL {
                        return Ok(hit.report.clone());
                    }
                }
            }
        }

        let synced = ensure_context_v2_auto_synced();
        let ws = workspace_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|| {
                std::env::current_dir().unwrap_or_else(|_| std::path::PathBuf::from("."))
            });
        let mut report =
            amdpit_core::modules::context_engine::run_doctor(&ws, clean);
        report.auto_synced = synced;
        if let Some(filter_id) = app_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let normalized = filter_id.to_ascii_lowercase();
            report.schema_diet.retain(|item| {
                let id = item.app_id.to_ascii_lowercase();
                if normalized == "claude" {
                    id == "claude_code" || id == "claude_desktop"
                } else if normalized == "gemini" || normalized == "gemini_desktop" {
                    id == "gemini_cli"
                } else if normalized == "github-copilot" {
                    id == "copilot"
                } else {
                    id == normalized
                }
            });
        }
        if let Ok(mut guard) = cache.lock() {
            if clean {
                guard.clear();
            }
            guard.insert(
                cache_key,
                CachedDoctorReport {
                    captured_at: std::time::Instant::now(),
                    report: report.clone(),
                },
            );
        }
        Ok(report)
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn context_engine_install_v2_plugin() -> Result<String, String> {
    tokio::task::spawn_blocking(|| {
        if let Some(flag) = context_v2_opt_out_flag() {
            let _ = std::fs::remove_file(flag);
        }
        let home = dirs::home_dir().ok_or("Không xác định được thư mục người dùng.")?;
        let (cli_path, _) = crate::commands::desktop_cli::ensure_installed_cli_path(true)?;
        let cmd = cli_path.to_string_lossy().to_string();
        let dir = mcp_bridge_installer::install_amd_plus_v2_antigravity_plugin(&home, &cmd)?;
        Ok(dir.to_string_lossy().to_string())
    })
    .await
    .map_err(|err| err.to_string())?
}

/// Gỡ plugin AMD+ Context & Mesh V2 khỏi Antigravity (`~/.gemini/config/plugins/amd-plus`)
/// và ghi cờ để không tự cài lại ngầm cho đến khi người dùng bấm Cài đặt.
#[tauri::command]
pub async fn context_engine_uninstall_v2_plugin() -> Result<bool, String> {
    let result = tokio::task::spawn_blocking(|| -> Result<bool, String> {
        let home = dirs::home_dir().ok_or("Không xác định được thư mục người dùng.")?;
        let plugin_dir = amd_plus_context_plugin_dir(&home);
        let existed = plugin_dir.is_dir();
        if existed {
            std::fs::remove_dir_all(&plugin_dir).map_err(|e| {
                format!("Không thể gỡ plugin Context V2 (Antigravity có thể đang mở và giữ tệp): {e}")
            })?;
        }
        if let Some(flag) = context_v2_opt_out_flag() {
            crate::modules::atomic_write::write_string_atomic(&flag, "uninstalled-by-user\n")?;
        }
        CONTEXT_V2_AUTO_SYNCED.store(false, std::sync::atomic::Ordering::Release);
        if let Some(cache) = DOCTOR_CACHE.get() {
            if let Ok(mut guard) = cache.lock() {
                guard.clear();
            }
        }
        Ok(existed)
    })
    .await
    .map_err(|err| err.to_string())?;
    crate::modules::activity_log::record_result(
        "install",
        "Gỡ cài đặt plugin AMD+ Context & Mesh V2",
        Some("amd_engine"),
        &result,
    );
    result
}
