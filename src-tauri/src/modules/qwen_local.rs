use crate::modules::logger;
use futures_util::StreamExt;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use sysinfo::System;
use tauri::{AppHandle, Emitter};

const STREAM_EVENT: &str = "qwen://stream";
const LLAMA_INSTALL_EVENT: &str = "qwen://llama-install-progress";
const MODEL_DOWNLOAD_EVENT: &str = "qwen://model-download-progress";
const LLAMA_RELEASES_API_URL: &str = "https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=12";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenConfig {
    /// "local" (llama-server.exe) | "api" (Ollama / LM Studio / Qwen Cloud / OpenAI-compatible)
    #[serde(default = "default_mode")]
    pub mode: String,
    #[serde(default = "default_assistant_name")]
    pub assistant_name: String,
    #[serde(default)]
    pub user_name: String,
    #[serde(default)]
    pub workdir: String,
    #[serde(default = "default_llama_dir")]
    pub llama_dir: String,
    #[serde(default)]
    pub model_path: String,
    #[serde(default)]
    pub mmproj_path: String,
    #[serde(default = "default_port")]
    pub port: u16,
    #[serde(default = "default_ctx")]
    pub ctx: u32,
    #[serde(default = "default_n_cpu_moe")]
    pub n_cpu_moe: u32,
    #[serde(default = "default_moe_cache_mib")]
    pub moe_cache_mib: u32,
    #[serde(default = "default_threads")]
    pub threads: u32,
    /// "off" (Low) | "low" (Medium) | "high" (High) | "xhigh" (Ultra)
    #[serde(default = "default_effort")]
    pub default_effort: String,
    #[serde(default)]
    pub system_prompt: String,
    #[serde(default = "default_api_base_url")]
    pub api_base_url: String,
    #[serde(default)]
    pub api_key: String,
    #[serde(default = "default_api_model")]
    pub api_model: String,
}

fn default_mode() -> String { "local".to_string() }
fn default_assistant_name() -> String { "Qwen".to_string() }
fn default_llama_dir() -> String { r"C:\llama.cpp".to_string() }
fn default_port() -> u16 { 8080 }
fn default_ctx() -> u32 { 131072 }
fn default_n_cpu_moe() -> u32 { 33 }
fn default_moe_cache_mib() -> u32 { 4000 }
fn default_threads() -> u32 { 6 }
fn default_effort() -> String { "low".to_string() }
fn default_api_base_url() -> String { "http://127.0.0.1:8080".to_string() }
fn default_api_model() -> String { "qwen4-35b-a3b".to_string() }

impl Default for QwenConfig {
    fn default() -> Self {
        let default_workdir = dirs::document_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("AMD+ Qwen")
            .to_string_lossy()
            .to_string();
        Self {
            mode: default_mode(),
            assistant_name: default_assistant_name(),
            user_name: String::new(),
            workdir: default_workdir,
            llama_dir: default_llama_dir(),
            model_path: String::new(),
            mmproj_path: String::new(),
            port: default_port(),
            ctx: default_ctx(),
            n_cpu_moe: default_n_cpu_moe(),
            moe_cache_mib: default_moe_cache_mib(),
            threads: default_threads(),
            default_effort: default_effort(),
            system_prompt: String::new(),
            api_base_url: default_api_base_url(),
            api_key: String::new(),
            api_model: default_api_model(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenHardwareInfo {
    pub gpu: Option<String>,
    pub vram_mib: u64,
    pub vram_gib: f64,
    pub driver: Option<String>,
    pub cuda: Option<String>,
    pub ram_gib: f64,
    pub physical_cores: usize,
    pub logical_cores: usize,
    pub recommended_threads: u32,
    pub recommended_ctx: u32,
    pub recommended_moe_cache_mib: u32,
    pub disk_free_gib: f64,
    pub fits_qwen4_35b: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenServerStatus {
    pub mode: String,
    pub running: bool,
    pub ready: bool,
    pub loading: bool,
    pub owned: bool,
    pub endpoint: String,
    pub model_label: String,
    pub needs_setup: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenProject {
    pub id: i64,
    pub name: String,
    pub instructions: String,
    pub folder: String,
    pub conversation_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenConversation {
    pub id: i64,
    pub title: String,
    pub project_id: Option<i64>,
    pub summary: String,
    pub updated: f64,
    pub snippet: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenMessage {
    pub id: i64,
    pub conv_id: i64,
    pub role: String,
    pub content: String,
    pub reasoning: Option<String>,
    pub tok_s: Option<f64>,
    pub created: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenMemoryItem {
    pub id: i64,
    pub text: String,
    /// "ho-so" | "du-an" | "viec-hen"
    pub drawer: String,
    /// "that" | "cho" | "sap-quen"
    pub status: String,
    pub due_date: Option<String>,
    pub source: String,
    pub created: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenSkillItem {
    pub slug: String,
    pub name: String,
    pub description: String,
    pub steps: String,
    pub enabled: bool,
    pub used: u64,
    pub updated: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenUsageSummary {
    pub total_tokens: i64,
    pub today_tokens: i64,
    pub total_prompt_tokens: i64,
    pub total_gen_tokens: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenBenchmarkRecord {
    pub id: i64,
    pub created: f64,
    pub gen_tok_s: f64,
    pub prompt_tok_s: f64,
    pub vram_mb: i64,
    pub ram_gb: f64,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenDashboardState {
    pub config: QwenConfig,
    pub server: QwenServerStatus,
    pub projects: Vec<QwenProject>,
    pub conversations: Vec<QwenConversation>,
    pub memories: Vec<QwenMemoryItem>,
    pub skills: Vec<QwenSkillItem>,
    pub usage: QwenUsageSummary,
    pub benchmarks: Vec<QwenBenchmarkRecord>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenImageAttachment {
    pub name: String,
    pub data_url: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenTextAttachment {
    pub name: String,
    pub content: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenChatSendRequest {
    pub stream_id: String,
    pub conv_id: Option<i64>,
    pub project_id: Option<i64>,
    pub text: String,
    pub effort: Option<String>,
    #[serde(default)]
    pub images: Vec<QwenImageAttachment>,
    #[serde(default)]
    pub files: Vec<QwenTextAttachment>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenStreamEventPayload {
    pub stream_id: String,
    pub conv_id: i64,
    pub content_delta: String,
    pub reasoning_delta: String,
    pub tok_per_sec: Option<f64>,
    pub prompt_tokens: i64,
    pub gen_tokens: i64,
    pub memories_used: Vec<String>,
    pub done: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenChatSendResponse {
    pub conv_id: i64,
    pub content: String,
    pub reasoning: Option<String>,
    pub tok_per_sec: Option<f64>,
    pub prompt_tokens: i64,
    pub gen_tokens: i64,
    pub est_context_tokens: i64,
    pub memories_used: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct SkillsStateFile {
    #[serde(default)]
    off: Vec<String>,
    #[serde(default)]
    used: HashMap<String, u64>,
}

static DB_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static SERVER_PROC: OnceLock<Mutex<Option<Child>>> = OnceLock::new();
static ACTIVE_CANCEL: OnceLock<Mutex<Option<Arc<AtomicBool>>>> = OnceLock::new();
static LLAMA_INSTALL_STATUS: OnceLock<Mutex<QwenLlamaInstallStatus>> = OnceLock::new();
static LLAMA_INSTALL_CANCEL: OnceLock<Mutex<Option<Arc<AtomicBool>>>> = OnceLock::new();
static MODEL_DOWNLOAD_STATUS: OnceLock<Mutex<QwenModelDownloadStatus>> = OnceLock::new();
static MODEL_DOWNLOAD_CANCEL: OnceLock<Mutex<Option<Arc<AtomicBool>>>> = OnceLock::new();

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LlamaEngineMetaFile {
    variant: String,
    release_tag: String,
    #[serde(default)]
    asset_names: Vec<String>,
    installed_at: f64,
    #[serde(default)]
    disk_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenLlamaEngineItem {
    pub variant: String,
    pub label: String,
    pub badge: String,
    pub description: String,
    pub approx_size: String,
    pub recommended: bool,
    pub installed: bool,
    pub active: bool,
    pub release_tag: Option<String>,
    pub install_dir: String,
    pub disk_bytes: u64,
    pub installed_at: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenLlamaInstallStatus {
    pub phase: String,
    pub variant: Option<String>,
    pub release_tag: Option<String>,
    pub asset_name: Option<String>,
    pub step_index: u8,
    pub step_total: u8,
    pub received_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percent: f64,
    pub installed_dir: Option<String>,
    pub message: String,
    pub error: Option<String>,
}

impl Default for QwenLlamaInstallStatus {
    fn default() -> Self {
        Self {
            phase: "idle".to_string(),
            variant: None,
            release_tag: None,
            asset_name: None,
            step_index: 0,
            step_total: 0,
            received_bytes: 0,
            total_bytes: None,
            percent: 0.0,
            installed_dir: None,
            message: String::new(),
            error: None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenLlamaEnginesOverview {
    pub active_dir: String,
    pub active_variant: Option<String>,
    pub custom_dir_ready: bool,
    pub recommended_variant: String,
    pub gpu_label: Option<String>,
    pub engines: Vec<QwenLlamaEngineItem>,
    pub install_status: QwenLlamaInstallStatus,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenLocalModelFile {
    pub path: String,
    pub file_name: String,
    pub parent_dir: String,
    pub size_bytes: u64,
    pub is_mmproj: bool,
    pub active: bool,
    pub companion_mmproj: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenQuickModelPreset {
    pub id: String,
    pub label: String,
    pub badge: String,
    pub description: String,
    pub file_name: String,
    pub approx_size: String,
    pub min_ram_gib: f64,
    pub recommended: bool,
    pub installed: bool,
    pub installed_path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenModelDownloadStatus {
    pub phase: String,
    pub preset_id: Option<String>,
    pub file_name: Option<String>,
    pub received_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percent: f64,
    pub saved_path: Option<String>,
    pub message: String,
    pub error: Option<String>,
}

impl Default for QwenModelDownloadStatus {
    fn default() -> Self {
        Self {
            phase: "idle".to_string(),
            preset_id: None,
            file_name: None,
            received_bytes: 0,
            total_bytes: None,
            percent: 0.0,
            saved_path: None,
            message: String::new(),
            error: None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenLocalModelsOverview {
    pub active_model_path: String,
    pub active_mmproj_path: String,
    pub managed_models_dir: String,
    pub models: Vec<QwenLocalModelFile>,
    pub mmproj_files: Vec<QwenLocalModelFile>,
    pub presets: Vec<QwenQuickModelPreset>,
    pub download_status: QwenModelDownloadStatus,
}

fn model_download_status_slot() -> &'static Mutex<QwenModelDownloadStatus> {
    MODEL_DOWNLOAD_STATUS.get_or_init(|| Mutex::new(QwenModelDownloadStatus::default()))
}

fn model_download_cancel_slot() -> &'static Mutex<Option<Arc<AtomicBool>>> {
    MODEL_DOWNLOAD_CANCEL.get_or_init(|| Mutex::new(None))
}

fn llama_install_status_slot() -> &'static Mutex<QwenLlamaInstallStatus> {
    LLAMA_INSTALL_STATUS.get_or_init(|| Mutex::new(QwenLlamaInstallStatus::default()))
}

fn llama_install_cancel_slot() -> &'static Mutex<Option<Arc<AtomicBool>>> {
    LLAMA_INSTALL_CANCEL.get_or_init(|| Mutex::new(None))
}

fn db_lock() -> &'static Mutex<()> {
    DB_LOCK.get_or_init(|| Mutex::new(()))
}

fn server_proc_slot() -> &'static Mutex<Option<Child>> {
    SERVER_PROC.get_or_init(|| Mutex::new(None))
}

fn active_cancel_slot() -> &'static Mutex<Option<Arc<AtomicBool>>> {
    ACTIVE_CANCEL.get_or_init(|| Mutex::new(None))
}

fn now_secs() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64())
        .unwrap_or(0.0)
}

fn qwen_data_dir() -> Result<PathBuf, String> {
    let base = dirs::data_local_dir()
        .ok_or_else(|| "Không xác định được thư mục LocalAppData".to_string())?;
    let dir = base.join("amdpit-tools").join("qwen");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Không tạo được thư mục dữ liệu Qwen: {}", e))?;
    Ok(dir)
}

fn config_path() -> Result<PathBuf, String> {
    Ok(qwen_data_dir()?.join("config.json"))
}

fn db_path() -> Result<PathBuf, String> {
    Ok(qwen_data_dir()?.join("qwen.db"))
}

fn skills_dir() -> Result<PathBuf, String> {
    let dir = qwen_data_dir()?.join("skills");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Không tạo được thư mục skills Qwen: {}", e))?;
    Ok(dir)
}

fn skills_state_path() -> Result<PathBuf, String> {
    Ok(qwen_data_dir()?.join("skills_state.json"))
}

pub fn load_config() -> QwenConfig {
    let mut cfg = config_path()
        .ok()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|raw| serde_json::from_str::<QwenConfig>(&raw).ok())
        .unwrap_or_default();
    if cfg.assistant_name.trim().is_empty() {
        cfg.assistant_name = "Qwen".to_string();
    }
    if cfg.port == 0 {
        cfg.port = 8080;
    }
    if cfg.ctx == 0 {
        cfg.ctx = 131072;
    }
    let mut auto_updated = false;
    let configured_exe = Path::new(cfg.llama_dir.trim()).join("llama-server.exe");
    if !configured_exe.is_file() {
        if let Some(detected_dir) = find_first_installed_llama_dir() {
            cfg.llama_dir = detected_dir.to_string_lossy().to_string();
            auto_updated = true;
        }
    }
    let model_ok = !cfg.model_path.trim().is_empty() && Path::new(cfg.model_path.trim()).is_file();
    if !model_ok {
        if let Some((auto_model, auto_mmproj)) = auto_pick_local_gguf(&cfg) {
            cfg.model_path = auto_model;
            if (cfg.mmproj_path.trim().is_empty() || !Path::new(cfg.mmproj_path.trim()).is_file())
                && auto_mmproj.is_some()
            {
                cfg.mmproj_path = auto_mmproj.unwrap_or_default();
            }
            auto_updated = true;
        }
    }
    if auto_updated {
        let _ = save_config(cfg.clone());
    }
    cfg
}

pub fn save_config(mut cfg: QwenConfig) -> Result<QwenConfig, String> {
    if cfg.assistant_name.trim().is_empty() {
        cfg.assistant_name = "Qwen".to_string();
    }
    if cfg.port < 1024 {
        cfg.port = 8080;
    }
    if !cfg.workdir.trim().is_empty() {
        let _ = std::fs::create_dir_all(cfg.workdir.trim());
    }
    let path = config_path()?;
    let json = serde_json::to_string_pretty(&cfg)
        .map_err(|e| format!("Lỗi tuần tự hóa cấu hình Qwen: {}", e))?;
    std::fs::write(&path, json).map_err(|e| format!("Không ghi được config.json của Qwen: {}", e))?;
    Ok(cfg)
}

fn open_db() -> Result<Connection, String> {
    let path = db_path()?;
    let conn = Connection::open(&path).map_err(|e| format!("Không mở được SQLite Qwen: {}", e))?;
    conn.execute_batch(
        r#"
        PRAGMA foreign_keys = ON;
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS projects (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            instructions TEXT NOT NULL DEFAULT '',
            folder TEXT NOT NULL DEFAULT '',
            created REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS conversations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL DEFAULT 'Cuộc trò chuyện mới',
            project_id INTEGER,
            summary TEXT NOT NULL DEFAULT '',
            summary_upto INTEGER NOT NULL DEFAULT 0,
            created REAL NOT NULL,
            updated REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            conv_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            reasoning TEXT,
            tok_s REAL,
            created REAL NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_qwen_msg_conv ON messages(conv_id, id);
        CREATE TABLE IF NOT EXISTS memories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            text TEXT NOT NULL,
            drawer TEXT NOT NULL DEFAULT 'ho-so',
            status TEXT NOT NULL DEFAULT 'that',
            due_date TEXT,
            source TEXT NOT NULL DEFAULT 'thu-cong',
            conv_id INTEGER,
            created REAL NOT NULL,
            last_used REAL NOT NULL
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
            text, content='memories', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
        );
        CREATE TRIGGER IF NOT EXISTS qwen_mem_ai AFTER INSERT ON memories BEGIN
            INSERT INTO memories_fts(rowid, text) VALUES (new.id, new.text);
        END;
        CREATE TRIGGER IF NOT EXISTS qwen_mem_ad AFTER DELETE ON memories BEGIN
            INSERT INTO memories_fts(memories_fts, rowid, text) VALUES ('delete', old.id, old.text);
        END;
        CREATE TRIGGER IF NOT EXISTS qwen_mem_au AFTER UPDATE ON memories BEGIN
            INSERT INTO memories_fts(memories_fts, rowid, text) VALUES ('delete', old.id, old.text);
            INSERT INTO memories_fts(rowid, text) VALUES (new.id, new.text);
        END;
        CREATE TABLE IF NOT EXISTS usage (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            created REAL NOT NULL,
            kind TEXT NOT NULL,
            prompt_n INTEGER NOT NULL DEFAULT 0,
            gen_n INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS benchmarks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            created REAL NOT NULL,
            gen_tok_s REAL NOT NULL,
            prompt_tok_s REAL NOT NULL,
            vram_mb INTEGER NOT NULL,
            ram_gb REAL NOT NULL,
            note TEXT NOT NULL DEFAULT ''
        );
        "#,
    )
    .map_err(|e| format!("Lỗi khởi tạo schema SQLite Qwen: {}", e))?;
    Ok(conn)
}

fn strip_vietnamese(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.to_lowercase().chars() {
        let mapped = match ch {
            'à' | 'á' | 'ạ' | 'ả' | 'ã' | 'â' | 'ầ' | 'ấ' | 'ậ' | 'ẩ' | 'ẫ' | 'ă' | 'ằ' | 'ắ' | 'ặ' | 'ẳ' | 'ẵ' => 'a',
            'è' | 'é' | 'ẹ' | 'ẻ' | 'ẽ' | 'ê' | 'ề' | 'ế' | 'ệ' | 'ể' | 'ễ' => 'e',
            'ì' | 'í' | 'ị' | 'ỉ' | 'ĩ' => 'i',
            'ò' | 'ó' | 'ọ' | 'ỏ' | 'õ' | 'ô' | 'ồ' | 'ố' | 'ộ' | 'ổ' | 'ỗ' | 'ơ' | 'ờ' | 'ớ' | 'ợ' | 'ở' | 'ỡ' => 'o',
            'ù' | 'ú' | 'ụ' | 'ủ' | 'ũ' | 'ư' | 'ừ' | 'ứ' | 'ự' | 'ử' | 'ữ' => 'u',
            'ỳ' | 'ý' | 'ỵ' | 'ỷ' | 'ỹ' => 'y',
            'đ' => 'd',
            other => other,
        };
        out.push(mapped);
    }
    out
}

pub fn detect_hardware() -> QwenHardwareInfo {
    let mut sys = System::new();
    sys.refresh_memory();
    sys.refresh_cpu_list(sysinfo::CpuRefreshKind::everything());
    let ram_gib = ((sys.total_memory() as f64) / (1024.0 * 1024.0 * 1024.0) * 10.0).round() / 10.0;
    let logical_cores = sys.cpus().len().max(4);
    let physical_cores = sys.physical_core_count().unwrap_or(logical_cores / 2).max(2);
    let ht = logical_cores.saturating_sub(physical_cores);
    let recommended_threads = (if ht > 0 && ht < physical_cores {
        ht
    } else {
        physical_cores
    })
    .clamp(4, 16) as u32;

    let mut gpu: Option<String> = None;
    let mut vram_mib: u64 = 0;
    let mut driver: Option<String> = None;
    let mut cuda: Option<String> = None;

    #[cfg(target_os = "windows")]
    let nvidia_output = {
        use std::os::windows::process::CommandExt;
        Command::new("nvidia-smi")
            .args([
                "--query-gpu=name,memory.total,driver_version",
                "--format=csv,noheader,nounits",
            ])
            .creation_flags(0x0800_0000)
            .output()
            .ok()
    };
    #[cfg(not(target_os = "windows"))]
    let nvidia_output = Command::new("nvidia-smi")
        .args([
            "--query-gpu=name,memory.total,driver_version",
            "--format=csv,noheader,nounits",
        ])
        .output()
        .ok();

    if let Some(out) = nvidia_output {
        if out.status.success() {
            let text = String::from_utf8_lossy(&out.stdout);
            if let Some(first_line) = text.lines().find(|l| !l.trim().is_empty()) {
                let parts: Vec<&str> = first_line.split(',').map(|s| s.trim()).collect();
                if parts.len() >= 3 {
                    gpu = Some(parts[0].replace("NVIDIA GeForce ", ""));
                    vram_mib = parts[1].parse::<f64>().unwrap_or(0.0) as u64;
                    driver = Some(parts[2].to_string());
                    let drv_parts: Vec<&str> = parts[2].split('.').collect();
                    let major_minor = format!(
                        "{}.{}",
                        drv_parts.first().copied().unwrap_or("0"),
                        drv_parts.get(1).copied().unwrap_or("0")
                    )
                    .parse::<f64>()
                    .unwrap_or(0.0);
                    cuda = if major_minor >= 580.0 {
                        Some("13.5".to_string())
                    } else if major_minor >= 551.61 {
                        Some("12.4".to_string())
                    } else {
                        None
                    };
                }
            }
        }
    }

    let vram_gib = (((vram_mib as f64) / 1024.0) * 10.0).round() / 10.0;
    let recommended_ctx = if vram_gib >= 23.0 {
        524288
    } else if vram_gib >= 15.0 {
        262144
    } else if vram_gib >= 11.0 {
        131072
    } else {
        65536
    };
    let recommended_moe_cache_mib = if vram_gib >= 23.0 {
        6500
    } else if vram_gib >= 15.0 {
        5000
    } else if vram_gib >= 11.0 {
        4000
    } else if vram_gib >= 7.5 {
        1500
    } else {
        0
    };

    let disk_free_gib = sysinfo::Disks::new_with_refreshed_list()
        .list()
        .iter()
        .map(|d| (d.available_space() as f64) / (1024.0 * 1024.0 * 1024.0))
        .fold(0.0_f64, f64::max);
    let disk_free_gib = (disk_free_gib * 10.0).round() / 10.0;
    let fits_qwen4_35b = (vram_gib + ram_gib) >= 38.0;

    QwenHardwareInfo {
        gpu,
        vram_mib,
        vram_gib,
        driver,
        cuda,
        ram_gib,
        physical_cores,
        logical_cores,
        recommended_threads,
        recommended_ctx,
        recommended_moe_cache_mib,
        disk_free_gib,
        fits_qwen4_35b,
    }
}

fn effective_endpoint(cfg: &QwenConfig) -> String {
    if cfg.mode == "api" {
        let base = cfg.api_base_url.trim().trim_end_matches('/');
        if base.is_empty() {
            format!("http://127.0.0.1:{}", cfg.port)
        } else {
            base.to_string()
        }
    } else {
        format!("http://127.0.0.1:{}", cfg.port)
    }
}

fn resolve_completions_url(cfg: &QwenConfig) -> String {
    let base = effective_endpoint(cfg);
    if base.ends_with("/chat/completions") {
        base
    } else if base.ends_with("/v1") {
        format!("{}/chat/completions", base)
    } else {
        format!("{}/v1/chat/completions", base)
    }
}

fn is_llama_process_alive() -> bool {
    if let Ok(mut guard) = server_proc_slot().lock() {
        if let Some(child) = guard.as_mut() {
            match child.try_wait() {
                Ok(None) => return true,
                _ => {
                    *guard = None;
                }
            }
        }
    }
    crate::modules::process_snapshot::processes()
        .iter()
        .any(|p| p.name_lower == "llama-server.exe")
}

pub async fn get_server_status() -> QwenServerStatus {
    let cfg = load_config();
    let endpoint = effective_endpoint(&cfg);
    if cfg.mode == "api" {
        let model_label = if cfg.api_model.trim().is_empty() {
            "API Endpoint".to_string()
        } else {
            cfg.api_model.trim().to_string()
        };
        let configured = !cfg.api_base_url.trim().is_empty();
        return QwenServerStatus {
            mode: "api".to_string(),
            running: configured,
            ready: configured,
            loading: false,
            owned: false,
            endpoint,
            model_label,
            needs_setup: !configured,
            error: None,
        };
    }

    let llama_exe = Path::new(cfg.llama_dir.trim()).join("llama-server.exe");
    let model_exists = !cfg.model_path.trim().is_empty() && Path::new(cfg.model_path.trim()).is_file();
    let needs_setup = !(llama_exe.is_file() && model_exists);
    let owned = server_proc_slot()
        .lock()
        .ok()
        .map(|g| g.is_some())
        .unwrap_or(false);
    let proc_running = is_llama_process_alive();

    let health_ok = if proc_running || !needs_setup {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(2))
            .build()
            .ok();
        if let Some(c) = client {
            match c.get(format!("{}/health", endpoint)).send().await {
                Ok(resp) if resp.status().is_success() => {
                    let body = resp.text().await.unwrap_or_default();
                    body.contains("\"ok\"") || body.is_empty()
                }
                _ => false,
            }
        } else {
            false
        }
    } else {
        false
    };

    let model_label = if model_exists {
        Path::new(cfg.model_path.trim())
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "Qwen4-35B-A3B".to_string())
    } else {
        "Chưa chọn tệp GGUF".to_string()
    };

    QwenServerStatus {
        mode: "local".to_string(),
        running: proc_running || health_ok,
        ready: health_ok,
        loading: proc_running && !health_ok,
        owned,
        endpoint,
        model_label,
        needs_setup,
        error: None,
    }
}

/// Kiểm tra nhanh liệu tệp .gguf có phải là kiến trúc MoE (Mixture of Experts) hay không.
/// Dense model (như Qwen2.5-3B, Qwen3-4B/8B/14B) sẽ lỗi ngay nếu truyền `-cmoe` / `--moe-cache-mib`!
fn is_moe_gguf_model(model_path: &Path) -> bool {
    let fname = model_path
        .file_name()
        .map(|n| n.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if [
        "a3b",
        "a22b",
        "a14b",
        "a2.7b",
        "-moe",
        "_moe",
        "mixtral",
        "gpt-oss",
        "deepseek-v2",
        "deepseek-v3",
        "deepseek-r1",
    ]
    .iter()
    .any(|kw| fname.contains(kw))
    {
        return true;
    }

    // Đọc nhanh 128 KB đầu header GGUF để kiểm tra khóa `expert_count`
    if let Ok(mut file) = std::fs::File::open(model_path) {
        use std::io::Read;
        let mut buf = vec![0u8; 131_072];
        if let Ok(n) = file.read(&mut buf) {
            let head = &buf[..n];
            if head.windows(b"expert_count".len()).any(|w| w == b"expert_count") {
                return true;
            }
        }
    }
    false
}

fn is_thinking_capable_gguf(model_path: &Path) -> bool {
    let fname = model_path
        .file_name()
        .map(|n| n.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    ["qwen3", "qwen-3", "qwen4", "qwen-4", "qwq", "r1", "thinking", "gpt-oss"]
        .iter()
        .any(|kw| fname.contains(kw))
}

fn read_recent_llama_server_error() -> Option<String> {
    let log_path = qwen_data_dir().ok()?.join("llama-server.log");
    let raw = std::fs::read_to_string(log_path).ok()?;
    for line in raw.lines().rev().take(30) {
        let t = line.trim();
        if t.contains(" E ") || t.to_ascii_lowercase().contains("failed to") || t.to_ascii_lowercase().contains("error:") {
            return Some(t.chars().take(240).collect());
        }
    }
    None
}

pub async fn start_server() -> Result<QwenServerStatus, String> {
    let cfg = load_config();
    if cfg.mode == "api" {
        return Ok(get_server_status().await);
    }
    if is_llama_process_alive() {
        return Ok(get_server_status().await);
    }
    let exe = Path::new(cfg.llama_dir.trim()).join("llama-server.exe");
    if !exe.is_file() {
        return Err(format!(
            "Không tìm thấy llama-server.exe tại '{}'. Hãy cài đặt trực tiếp hoặc cấu hình đường dẫn trong Cài đặt & Model.",
            exe.display()
        ));
    }
    let model_path = Path::new(cfg.model_path.trim());
    if cfg.model_path.trim().is_empty() || !model_path.is_file() {
        return Err(
            "Chưa tìm thấy tệp model Qwen (.gguf) trên máy. Hãy bấm 'Tải nhanh Model Qwen' 1-click hoặc chọn tệp trong Cài đặt & Model."
                .to_string(),
        );
    }

    let is_moe = is_moe_gguf_model(model_path);
    let is_thinking_model = is_thinking_capable_gguf(model_path);
    let effective_ctx = if is_moe {
        cfg.ctx.clamp(4096, 262_144)
    } else {
        // Dense model (Qwen2.5-3B / Qwen3-4B/8B/14B): giới hạn ctx hợp lý để tránh tràn RAM/VRAM & n_ctx_train
        let hw = detect_hardware();
        let dense_cap = if hw.ram_gib >= 24.0 || hw.vram_gib >= 12.0 {
            32_768
        } else {
            16_384
        };
        cfg.ctx.clamp(2048, dense_cap)
    };

    let mut args: Vec<String> = vec![
        "-m".into(),
        cfg.model_path.trim().to_string(),
        "-ngl".into(),
        "999".into(),
    ];
    if is_moe {
        if cfg.moe_cache_mib > 0 {
            args.push("-cmoe".into());
            args.push("--moe-cache-mib".into());
            args.push(cfg.moe_cache_mib.to_string());
        } else if cfg.n_cpu_moe > 0 {
            args.push("--n-cpu-moe".into());
            args.push(cfg.n_cpu_moe.to_string());
        }
        args.push("-ot".into());
        args.push("per_layer_token_embd=CPU".into());
    }
    args.extend([
        "-fa".into(),
        "on".into(),
        "--jinja".into(),
        "-c".into(),
        effective_ctx.to_string(),
        "-np".into(),
        "1".into(),
        "-t".into(),
        cfg.threads.max(2).to_string(),
        "--temp".into(),
        "0.7".into(),
        "--top-p".into(),
        "0.95".into(),
        "--top-k".into(),
        "20".into(),
        "--min-p".into(),
        "0.0".into(),
        "--host".into(),
        "127.0.0.1".into(),
        "--port".into(),
        cfg.port.to_string(),
    ]);
    if is_thinking_model {
        args.push("--reasoning-effort".into());
        args.push(cfg.default_effort.clone());
    }
    if !cfg.mmproj_path.trim().is_empty() && Path::new(cfg.mmproj_path.trim()).is_file() {
        args.push("--mmproj".into());
        args.push(cfg.mmproj_path.trim().to_string());
    }

    let log_file_path = qwen_data_dir()?.join("llama-server.log");
    let log_file = std::fs::File::create(&log_file_path)
        .map_err(|e| format!("Không tạo được tệp log llama-server: {}", e))?;
    let log_err = log_file
        .try_clone()
        .map_err(|e| format!("Lỗi sao chép handle log: {}", e))?;

    let mut cmd = Command::new(&exe);
    cmd.args(&args)
        .current_dir(cfg.llama_dir.trim())
        .stdout(Stdio::from(log_file))
        .stderr(Stdio::from(log_err));

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }

    let child = cmd
        .spawn()
        .map_err(|e| format!("Không thể khởi động llama-server.exe: {}", e))?;
    if let Ok(mut guard) = server_proc_slot().lock() {
        *guard = Some(child);
    }
    logger::log_info(&format!(
        "[QwenLocal] Đã khởi động llama-server.exe trên cổng {} (moe={}, ctx={})",
        cfg.port, is_moe, effective_ctx
    ));
    Ok(get_server_status().await)
}

pub async fn stop_server() -> Result<QwenServerStatus, String> {
    if let Ok(mut guard) = server_proc_slot().lock() {
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let _ = Command::new("taskkill")
            .args(["/F", "/IM", "llama-server.exe"])
            .creation_flags(0x0800_0000)
            .output();
    }
    Ok(get_server_status().await)
}

pub fn list_projects() -> Result<Vec<QwenProject>, String> {
    let _g = db_lock().lock().map_err(|e| e.to_string())?;
    let conn = open_db()?;
    let mut stmt = conn
        .prepare(
            "SELECT p.id, p.name, p.instructions, p.folder, \
             (SELECT COUNT(*) FROM conversations c WHERE c.project_id = p.id) AS n \
             FROM projects p ORDER BY p.name ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(QwenProject {
                id: r.get(0)?,
                name: r.get(1)?,
                instructions: r.get(2)?,
                folder: r.get(3)?,
                conversation_count: r.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.filter_map(Result::ok).collect())
}

pub fn save_project(
    id: Option<i64>,
    name: String,
    instructions: String,
    folder: String,
) -> Result<i64, String> {
    let clean_name: String = name.trim().chars().take(80).collect();
    if clean_name.is_empty() {
        return Err("Tên dự án không được để trống.".to_string());
    }
    let clean_instr: String = instructions.trim().chars().take(4000).collect();
    let clean_folder: String = folder.trim().chars().take(300).collect();
    let _g = db_lock().lock().map_err(|e| e.to_string())?;
    let conn = open_db()?;
    if let Some(pid) = id {
        conn.execute(
            "UPDATE projects SET name=?, instructions=?, folder=? WHERE id=?",
            params![clean_name, clean_instr, clean_folder, pid],
        )
        .map_err(|e| e.to_string())?;
        Ok(pid)
    } else {
        conn.execute(
            "INSERT INTO projects(name, instructions, folder, created) VALUES(?,?,?,?)",
            params![clean_name, clean_instr, clean_folder, now_secs()],
        )
        .map_err(|e| e.to_string())?;
        Ok(conn.last_insert_rowid())
    }
}

pub fn delete_project(id: i64) -> Result<(), String> {
    let _g = db_lock().lock().map_err(|e| e.to_string())?;
    let conn = open_db()?;
    conn.execute("UPDATE conversations SET project_id=NULL WHERE project_id=?", params![id])
        .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM projects WHERE id=?", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_conversations(project_id: Option<i64>, query: Option<String>) -> Result<Vec<QwenConversation>, String> {
    let _g = db_lock().lock().map_err(|e| e.to_string())?;
    let conn = open_db()?;
    let q_clean = query.unwrap_or_default().trim().to_string();
    if !q_clean.is_empty() {
        let words: Vec<String> = strip_vietnamese(&q_clean)
            .split_whitespace()
            .map(String::from)
            .collect();
        let mut stmt = conn
            .prepare("SELECT id, title, project_id, summary, updated FROM conversations ORDER BY updated DESC LIMIT 300")
            .map_err(|e| e.to_string())?;
        let all_convs: Vec<QwenConversation> = stmt
            .query_map([], |r| {
                Ok(QwenConversation {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    project_id: r.get(2)?,
                    summary: r.get(3)?,
                    updated: r.get(4)?,
                    snippet: None,
                })
            })
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .filter(|c| project_id.map_or(true, |pid| c.project_id == Some(pid)))
            .collect();

        let mut results = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for c in &all_convs {
            let norm_title = strip_vietnamese(&c.title);
            if words.iter().all(|w| norm_title.contains(w)) {
                seen.insert(c.id);
                results.push(c.clone());
            }
        }
        let conv_map: HashMap<i64, QwenConversation> =
            all_convs.into_iter().map(|c| (c.id, c)).collect();
        let mut msg_stmt = conn
            .prepare("SELECT conv_id, content FROM messages ORDER BY id DESC LIMIT 2000")
            .map_err(|e| e.to_string())?;
        let msg_rows = msg_stmt
            .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        for row in msg_rows.filter_map(Result::ok) {
            let (cid, content) = row;
            if seen.contains(&cid) {
                continue;
            }
            if let Some(base_conv) = conv_map.get(&cid) {
                let norm = strip_vietnamese(&content);
                if words.iter().all(|w| norm.contains(w)) {
                    let snippet: String = content.replace('\n', " ").chars().take(120).collect();
                    let mut c = base_conv.clone();
                    c.snippet = Some(snippet);
                    seen.insert(cid);
                    results.push(c);
                }
            }
        }
        return Ok(results);
    }

    let mut out = Vec::new();
    if let Some(pid) = project_id {
        let mut stmt = conn
            .prepare(
                "SELECT id, title, project_id, summary, updated FROM conversations \
                 WHERE project_id=? ORDER BY updated DESC LIMIT 200",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![pid], |r| {
                Ok(QwenConversation {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    project_id: r.get(2)?,
                    summary: r.get(3)?,
                    updated: r.get(4)?,
                    snippet: None,
                })
            })
            .map_err(|e| e.to_string())?;
        out.extend(rows.filter_map(Result::ok));
    } else {
        let mut stmt = conn
            .prepare(
                "SELECT id, title, project_id, summary, updated FROM conversations \
                 ORDER BY updated DESC LIMIT 200",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(QwenConversation {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    project_id: r.get(2)?,
                    summary: r.get(3)?,
                    updated: r.get(4)?,
                    snippet: None,
                })
            })
            .map_err(|e| e.to_string())?;
        out.extend(rows.filter_map(Result::ok));
    }
    Ok(out)
}

pub fn create_conversation(project_id: Option<i64>, title: Option<String>) -> Result<i64, String> {
    let _g = db_lock().lock().map_err(|e| e.to_string())?;
    let conn = open_db()?;
    let now = now_secs();
    let t = title
        .map(|s| s.trim().chars().take(80).collect::<String>())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Cuộc trò chuyện mới".to_string());
    conn.execute(
        "INSERT INTO conversations(title, project_id, created, updated) VALUES(?,?,?,?)",
        params![t, project_id, now, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(conn.last_insert_rowid())
}

pub fn rename_conversation(conv_id: i64, title: String) -> Result<(), String> {
    let clean: String = title.trim().chars().take(80).collect();
    if clean.is_empty() {
        return Ok(());
    }
    let _g = db_lock().lock().map_err(|e| e.to_string())?;
    let conn = open_db()?;
    conn.execute(
        "UPDATE conversations SET title=? WHERE id=?",
        params![clean, conv_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn delete_conversation(conv_id: i64) -> Result<(), String> {
    let _g = db_lock().lock().map_err(|e| e.to_string())?;
    let conn = open_db()?;
    conn.execute("DELETE FROM conversations WHERE id=?", params![conv_id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn get_messages(conv_id: i64) -> Result<Vec<QwenMessage>, String> {
    let _g = db_lock().lock().map_err(|e| e.to_string())?;
    let conn = open_db()?;
    let mut stmt = conn
        .prepare(
            "SELECT id, conv_id, role, content, reasoning, tok_s, created \
             FROM messages WHERE conv_id=? ORDER BY id ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![conv_id], |r| {
            Ok(QwenMessage {
                id: r.get(0)?,
                conv_id: r.get(1)?,
                role: r.get(2)?,
                content: r.get(3)?,
                reasoning: r.get(4)?,
                tok_s: r.get(5)?,
                created: r.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.filter_map(Result::ok).collect())
}

pub fn list_memories() -> Result<Vec<QwenMemoryItem>, String> {
    let _g = db_lock().lock().map_err(|e| e.to_string())?;
    let conn = open_db()?;
    let mut stmt = conn
        .prepare(
            "SELECT id, text, drawer, status, due_date, source, created \
             FROM memories ORDER BY id DESC LIMIT 400",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(QwenMemoryItem {
                id: r.get(0)?,
                text: r.get(1)?,
                drawer: r.get(2)?,
                status: r.get(3)?,
                due_date: r.get(4)?,
                source: r.get(5)?,
                created: r.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.filter_map(Result::ok).collect())
}

pub fn add_memory(text: String, drawer: String, due_date: Option<String>) -> Result<i64, String> {
    let clean: String = text.trim().chars().take(600).collect();
    if clean.is_empty() {
        return Err("Nội dung ký ức không được để trống.".to_string());
    }
    let valid_drawer = match drawer.as_str() {
        "ho-so" | "du-an" | "viec-hen" => drawer,
        _ => "ho-so".to_string(),
    };
    let clean_due = due_date.filter(|d| !d.trim().is_empty());
    let now = now_secs();
    let _g = db_lock().lock().map_err(|e| e.to_string())?;
    let conn = open_db()?;
    conn.execute(
        "INSERT INTO memories(text, drawer, status, due_date, source, created, last_used) \
         VALUES(?, ?, 'that', ?, 'thu-cong', ?, ?)",
        params![clean, valid_drawer, clean_due, now, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(conn.last_insert_rowid())
}

pub fn update_memory(
    id: i64,
    status: Option<String>,
    drawer: Option<String>,
) -> Result<(), String> {
    let _g = db_lock().lock().map_err(|e| e.to_string())?;
    let conn = open_db()?;
    if let Some(st) = status {
        conn.execute(
            "UPDATE memories SET status=?, last_used=? WHERE id=?",
            params![st, now_secs(), id],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(dr) = drawer {
        conn.execute("UPDATE memories SET drawer=? WHERE id=?", params![dr, id])
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn delete_memory(id: i64) -> Result<(), String> {
    let _g = db_lock().lock().map_err(|e| e.to_string())?;
    let conn = open_db()?;
    conn.execute("DELETE FROM memories WHERE id=?", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn slugify(name: &str) -> String {
    let ascii = strip_vietnamese(name);
    let mut slug = String::new();
    let mut prev_dash = false;
    for ch in ascii.chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch);
            prev_dash = false;
        } else if !prev_dash && !slug.is_empty() {
            slug.push('-');
            prev_dash = true;
        }
    }
    let trimmed = slug.trim_matches('-').chars().take(60).collect::<String>();
    if trimmed.is_empty() {
        "skill".to_string()
    } else {
        trimmed
    }
}

fn load_skills_state() -> SkillsStateFile {
    skills_state_path()
        .ok()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|raw| serde_json::from_str::<SkillsStateFile>(&raw).ok())
        .unwrap_or_default()
}

fn save_skills_state(st: &SkillsStateFile) {
    if let Ok(path) = skills_state_path() {
        if let Ok(raw) = serde_json::to_string_pretty(st) {
            let _ = std::fs::write(path, raw);
        }
    }
}

fn parse_skill_md(raw: &str) -> (String, String, String) {
    let normalized = raw.replace("\r\n", "\n");
    if let Some(rest) = normalized.strip_prefix("---\n") {
        if let Some(end) = rest.find("\n---") {
            let header = &rest[..end];
            let body = rest[end + 4..].trim().to_string();
            let mut name = String::new();
            let mut desc = String::new();
            for line in header.lines() {
                if let Some((k, v)) = line.split_once(':') {
                    match k.trim() {
                        "name" => name = v.trim().to_string(),
                        "description" => desc = v.trim().to_string(),
                        _ => {}
                    }
                }
            }
            return (name, desc, body);
        }
    }
    (String::new(), String::new(), normalized.trim().to_string())
}

pub fn list_skills() -> Result<Vec<QwenSkillItem>, String> {
    let dir = skills_dir()?;
    let st = load_skills_state();
    let mut items = Vec::new();
    let mut entries: Vec<_> = std::fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .collect();
    entries.sort_by_key(|e| e.file_name());

    for entry in entries {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("md") {
            continue;
        }
        let slug = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string();
        if slug.is_empty() {
            continue;
        }
        let raw = std::fs::read_to_string(&path).unwrap_or_default();
        let (parsed_name, description, steps) = parse_skill_md(&raw);
        let updated = entry
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs_f64())
            .unwrap_or(0.0);
        items.push(QwenSkillItem {
            name: if parsed_name.is_empty() {
                slug.clone()
            } else {
                parsed_name
            },
            description,
            steps,
            enabled: !st.off.contains(&slug),
            used: *st.used.get(&slug).unwrap_or(&0),
            updated,
            slug,
        });
    }
    Ok(items)
}

pub fn save_skill(
    name: String,
    description: String,
    steps: String,
    old_slug: Option<String>,
) -> Result<QwenSkillItem, String> {
    let clean_name = name.trim().to_string();
    if clean_name.is_empty() {
        return Err("Tên skill không được để trống.".to_string());
    }
    let slug = slugify(&clean_name);
    let clean_desc = description.split_whitespace().collect::<Vec<_>>().join(" ");
    let rendered = format!(
        "---\nname: {}\ndescription: {}\n---\n\n{}\n",
        clean_name,
        clean_desc,
        steps.trim()
    );
    let dir = skills_dir()?;
    std::fs::write(dir.join(format!("{}.md", slug)), rendered)
        .map_err(|e| format!("Không lưu được skill: {}", e))?;
    if let Some(prev) = old_slug {
        if !prev.is_empty() && prev != slug {
            let _ = std::fs::remove_file(dir.join(format!("{}.md", prev)));
        }
    }
    list_skills()?
        .into_iter()
        .find(|s| s.slug == slug)
        .ok_or_else(|| "Không đọc lại được skill vừa lưu.".to_string())
}

pub fn toggle_skill(slug: String, enabled: bool) -> Result<(), String> {
    let mut st = load_skills_state();
    st.off.retain(|x| x != &slug);
    if !enabled {
        st.off.push(slug);
    }
    save_skills_state(&st);
    Ok(())
}

pub fn delete_skill(slug: String) -> Result<(), String> {
    let dir = skills_dir()?;
    let _ = std::fs::remove_file(dir.join(format!("{}.md", slug)));
    let mut st = load_skills_state();
    st.off.retain(|x| x != &slug);
    st.used.remove(&slug);
    save_skills_state(&st);
    Ok(())
}

pub fn get_usage_summary() -> Result<QwenUsageSummary, String> {
    let _g = db_lock().lock().map_err(|e| e.to_string())?;
    let conn = open_db()?;
    let (total_p, total_g): (i64, i64) = conn
        .query_row(
            "SELECT COALESCE(SUM(prompt_n), 0), COALESCE(SUM(gen_n), 0) FROM usage",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap_or((0, 0));

    let today_start = chrono::Local::now()
        .date_naive()
        .and_hms_opt(0, 0, 0)
        .and_then(|dt| dt.and_local_timezone(chrono::Local).single())
        .map(|dt| dt.timestamp() as f64)
        .unwrap_or(0.0);

    let today_total: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(prompt_n + gen_n), 0) FROM usage WHERE created >= ?",
            params![today_start],
            |r| r.get(0),
        )
        .unwrap_or(0);

    Ok(QwenUsageSummary {
        total_tokens: total_p + total_g,
        today_tokens: today_total,
        total_prompt_tokens: total_p,
        total_gen_tokens: total_g,
    })
}

pub fn list_benchmarks() -> Result<Vec<QwenBenchmarkRecord>, String> {
    let _g = db_lock().lock().map_err(|e| e.to_string())?;
    let conn = open_db()?;
    let mut stmt = conn
        .prepare(
            "SELECT id, created, gen_tok_s, prompt_tok_s, vram_mb, ram_gb, note \
             FROM benchmarks ORDER BY id DESC LIMIT 30",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(QwenBenchmarkRecord {
                id: r.get(0)?,
                created: r.get(1)?,
                gen_tok_s: r.get(2)?,
                prompt_tok_s: r.get(3)?,
                vram_mb: r.get(4)?,
                ram_gb: r.get(5)?,
                note: r.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.filter_map(Result::ok).collect())
}

pub async fn get_dashboard_state() -> Result<QwenDashboardState, String> {
    let config = load_config();
    let server = get_server_status().await;
    let projects = list_projects().unwrap_or_default();
    let conversations = list_conversations(None, None).unwrap_or_default();
    let memories = list_memories().unwrap_or_default();
    let skills = list_skills().unwrap_or_default();
    let usage = get_usage_summary().unwrap_or(QwenUsageSummary {
        total_tokens: 0,
        today_tokens: 0,
        total_prompt_tokens: 0,
        total_gen_tokens: 0,
    });
    let benchmarks = list_benchmarks().unwrap_or_default();

    Ok(QwenDashboardState {
        config,
        server,
        projects,
        conversations,
        memories,
        skills,
        usage,
        benchmarks,
    })
}

pub fn stop_active_stream() {
    if let Ok(guard) = active_cancel_slot().lock() {
        if let Some(flag) = guard.as_ref() {
            flag.store(true, Ordering::SeqCst);
        }
    }
}

fn find_relevant_memories(conn: &Connection, query: &str, limit: usize) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    let tokens: Vec<String> = strip_vietnamese(query)
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.len() >= 2)
        .take(8)
        .map(|w| format!("\"{}\"", w))
        .collect();

    if !tokens.is_empty() {
        let fts_query = tokens.join(" OR ");
        if let Ok(mut stmt) = conn.prepare(
            "SELECT m.text FROM memories_fts f \
             JOIN memories m ON m.id = f.rowid \
             WHERE memories_fts MATCH ? AND m.status = 'that' \
             ORDER BY bm25(memories_fts) LIMIT ?",
        ) {
            if let Ok(rows) = stmt.query_map(params![fts_query, limit as i64], |r| {
                r.get::<_, String>(0)
            }) {
                for text in rows.filter_map(Result::ok) {
                    if !found.contains(&text) {
                        found.push(text);
                    }
                }
            }
        }
    }

    if found.len() < limit {
        let remain = (limit - found.len()) as i64;
        if let Ok(mut stmt) = conn.prepare(
            "SELECT text FROM memories WHERE status='that' AND drawer='ho-so' ORDER BY last_used DESC LIMIT ?",
        ) {
            if let Ok(rows) = stmt.query_map(params![remain], |r| r.get::<_, String>(0)) {
                for text in rows.filter_map(Result::ok) {
                    if !found.contains(&text) {
                        found.push(text);
                    }
                }
            }
        }
    }

    found
}

fn build_system_prompt(
    cfg: &QwenConfig,
    project_instructions: Option<&str>,
    memories: &[String],
    skills: &[QwenSkillItem],
    summary: &str,
) -> String {
    let mut base = if !cfg.system_prompt.trim().is_empty() {
        cfg.system_prompt.trim().to_string()
    } else {
        let ten = cfg.assistant_name.trim();
        let mode_desc = if cfg.mode == "api" {
            "chạy thông qua kết nối AI Qwen được tích hợp ngay trong AMD+"
        } else {
            "AI LOCAL chạy trực tiếp trên máy tính của người dùng bằng mô hình Qwen4-35B-A3B qua llama.cpp"
        };
        format!(
            "Bạn tên là {ten}, trợ lý AI thông minh trong ứng dụng AMD+ ({mode_desc}). \
             Bạn có bộ nhớ dài hạn lưu trên máy người dùng và có thể ghi nhớ sở thích, dự án và công việc giữa các cuộc trò chuyện. \
             Trả lời tự nhiên, mạch lạc, rõ ràng bằng tiếng Việt (hoặc đúng ngôn ngữ người dùng hỏi), hỗ trợ Markdown, bảng biểu và mã nguồn."
        )
    };

    if !cfg.user_name.trim().is_empty() {
        base.push_str(&format!("\n\nTên người dùng: {}.", cfg.user_name.trim()));
    }
    if let Some(instr) = project_instructions {
        if !instr.trim().is_empty() {
            base.push_str(&format!("\n\nLời dặn riêng cho dự án hiện tại:\n{}", instr.trim()));
        }
    }
    if !memories.is_empty() {
        base.push_str("\n\nKý ức dài hạn liên quan về người dùng:");
        for m in memories {
            base.push_str(&format!("\n- {}", m));
        }
    }
    let enabled_skills: Vec<&QwenSkillItem> = skills.iter().filter(|s| s.enabled).collect();
    if !enabled_skills.is_empty() {
        base.push_str("\n\nCác công thức làm việc (Skills) người dùng đã bật:");
        for s in enabled_skills.iter().take(12) {
            base.push_str(&format!("\n- **{}** ({}): {}", s.name, s.description, s.steps.chars().take(400).collect::<String>()));
        }
    }
    if !summary.trim().is_empty() {
        base.push_str(&format!("\n\nTóm tắt phần đầu cuộc trò chuyện này:\n{}", summary.trim()));
    }
    base
}

pub async fn chat_send(
    app: AppHandle,
    req: QwenChatSendRequest,
) -> Result<QwenChatSendResponse, String> {
    let cfg = load_config();
    let user_text_clean = req.text.trim().to_string();
    if user_text_clean.is_empty() && req.images.is_empty() && req.files.is_empty() {
        return Err("Vui lòng nhập nội dung tin nhắn hoặc đính kèm tệp.".to_string());
    }

    let mut full_user_text = user_text_clean.clone();
    if full_user_text.is_empty() {
        full_user_text = "Hãy xem và phân tích giúp mình tệp đính kèm.".to_string();
    }
    for f in &req.files {
        let clipped: String = f.content.chars().take(40_000).collect();
        full_user_text.push_str(&format!("\n\n<tep ten=\"{}\">\n{}\n</tep>", f.name, clipped));
    }

    let conv_id = match req.conv_id {
        Some(id) => id,
        None => create_conversation(req.project_id, None)?,
    };

    let (history, summary, project_instr, memories_used, skills) = {
        let _g = db_lock().lock().map_err(|e| e.to_string())?;
        let conn = open_db()?;
        let (summary_text, conv_proj_id, conv_title): (String, Option<i64>, String) = conn
            .query_row(
                "SELECT summary, project_id, title FROM conversations WHERE id=?",
                params![conv_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap_or_else(|_| (String::new(), req.project_id, "Cuộc trò chuyện mới".to_string()));

        let proj_instr = if let Some(pid) = conv_proj_id.or(req.project_id) {
            conn.query_row(
                "SELECT instructions FROM projects WHERE id=?",
                params![pid],
                |r| r.get::<_, String>(0),
            )
            .ok()
        } else {
            None
        };

        let mut stmt = conn
            .prepare(
                "SELECT role, content FROM messages WHERE conv_id=? ORDER BY id ASC",
            )
            .map_err(|e| e.to_string())?;
        let msgs: Vec<(String, String)> = stmt
            .query_map(params![conv_id], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .collect();

        // Lưu tin nhắn người dùng ngay và tự đặt tiêu đề nếu đây là lượt đầu
        let now = now_secs();
        conn.execute(
            "INSERT INTO messages(conv_id, role, content, created) VALUES(?, 'user', ?, ?)",
            params![conv_id, full_user_text, now],
        )
        .map_err(|e| e.to_string())?;
        if msgs.is_empty() && (conv_title == "Cuộc trò chuyện mới" || conv_title == "New chat") {
            let auto_title: String = user_text_clean
                .replace('\n', " ")
                .chars()
                .take(56)
                .collect();
            if !auto_title.is_empty() {
                let _ = conn.execute(
                    "UPDATE conversations SET title=?, updated=? WHERE id=?",
                    params![auto_title, now, conv_id],
                );
            }
        } else {
            let _ = conn.execute(
                "UPDATE conversations SET updated=? WHERE id=?",
                params![now, conv_id],
            );
        }

        let memories = find_relevant_memories(&conn, &user_text_clean, 8);
        let skills = list_skills().unwrap_or_default();
        (msgs, summary_text, proj_instr, memories, skills)
    };

    let sys_prompt = build_system_prompt(
        &cfg,
        project_instr.as_deref(),
        &memories_used,
        &skills,
        &summary,
    );

    let mut api_messages: Vec<serde_json::Value> = vec![serde_json::json!({
        "role": "system",
        "content": sys_prompt
    })];
    let recent_start = history.len().saturating_sub(30);
    for (role, content) in &history[recent_start..] {
        api_messages.push(serde_json::json!({ "role": role, "content": content }));
    }
    if req.images.is_empty() {
        api_messages.push(serde_json::json!({ "role": "user", "content": full_user_text }));
    } else {
        let mut parts = vec![serde_json::json!({ "type": "text", "text": full_user_text })];
        for img in &req.images {
            parts.push(serde_json::json!({
                "type": "image_url",
                "image_url": { "url": img.data_url }
            }));
        }
        api_messages.push(serde_json::json!({ "role": "user", "content": parts }));
    }

    let effort = req
        .effort
        .unwrap_or_else(|| cfg.default_effort.clone());

    let mut payload = serde_json::json!({
        "messages": api_messages,
        "stream": true,
    });
    if cfg.mode == "api" && !cfg.api_model.trim().is_empty() {
        payload["model"] = serde_json::Value::String(cfg.api_model.trim().to_string());
    }
    if cfg.mode == "local" {
        if effort == "off" {
            payload["chat_template_kwargs"] = serde_json::json!({
                "enable_thinking": false,
                "reasoning_effort": "off"
            });
            payload["temperature"] = serde_json::json!(0.7);
            payload["top_p"] = serde_json::json!(0.8);
            payload["top_k"] = serde_json::json!(20);
        } else {
            payload["chat_template_kwargs"] = serde_json::json!({
                "reasoning_effort": effort
            });
        }
    }

    let cancel_flag = Arc::new(AtomicBool::new(false));
    if let Ok(mut guard) = active_cancel_slot().lock() {
        *guard = Some(cancel_flag.clone());
    }

    let url = resolve_completions_url(&cfg);
    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Không tạo được HTTP client Qwen: {}", e))?;

    // Nếu llama-server.exe vừa khởi động và đang nạp model (trả HTTP 503 "Loading model"),
    // tự động chờ và thử lại tối đa 60 giây thay vì báo lỗi ngay lập tức.
    let mut response_opt = None;
    let max_loading_wait = std::time::Duration::from_secs(60);
    let wait_started = Instant::now();

    loop {
        if cancel_flag.load(Ordering::SeqCst) {
            return Err("Đã dừng yêu cầu trong lúc chờ nạp model.".to_string());
        }
        let mut http_req = client
            .post(&url)
            .header("Content-Type", "application/json")
            .json(&payload);
        if cfg.mode == "api" && !cfg.api_key.trim().is_empty() {
            http_req = http_req.header("Authorization", format!("Bearer {}", cfg.api_key.trim()));
        }

        let resp = http_req.send().await.map_err(|e| {
            let hint = if cfg.mode == "local" {
                if let Some(log_err) = read_recent_llama_server_error() {
                    format!("Động cơ Qwen Local dừng đột ngột ({log_err}). Hãy bấm 'Bật model' lại.")
                } else {
                    "Model cục bộ chưa sẵn sàng. Hãy bấm 'Bật model' hoặc chuyển sang chế độ API trong Cài đặt & Model.".to_string()
                }
            } else {
                "Không kết nối được tới API Endpoint Qwen đã cấu hình.".to_string()
            };
            format!("{} ({})", hint, e)
        })?;

        if resp.status().is_success() {
            response_opt = Some(resp);
            break;
        }

        let status_code = resp.status().as_u16();
        let body_text = resp.text().await.unwrap_or_default();
        let is_loading_503 = cfg.mode == "local"
            && status_code == 503
            && (body_text.to_ascii_lowercase().contains("loading model")
                || body_text.to_ascii_lowercase().contains("unavailable_error"));

        if is_loading_503 && wait_started.elapsed() < max_loading_wait {
            if !is_llama_process_alive() {
                if let Some(log_err) = read_recent_llama_server_error() {
                    return Err(format!(
                        "Động cơ Qwen Local gặp lỗi khi nạp model: {}",
                        log_err
                    ));
                }
                return Err(
                    "Động cơ Qwen Local đã dừng trong lúc nạp model. Hãy kiểm tra tệp .gguf và bấm 'Bật model' lại."
                        .to_string(),
                );
            }
            tokio::time::sleep(std::time::Duration::from_millis(1200)).await;
            continue;
        }

        let clipped: String = body_text.chars().take(260).collect();
        if is_loading_503 {
            let extra = read_recent_llama_server_error()
                .map(|e| format!(" Chi tiết log: {e}"))
                .unwrap_or_default();
            return Err(format!(
                "Động cơ Qwen Local nạp model quá 60 giây chưa sẵn sàng (HTTP 503).{}",
                extra
            ));
        }
        return Err(format!(
            "Máy chủ Qwen trả mã lỗi HTTP {}: {}",
            status_code, clipped
        ));
    }

    let response = response_opt.ok_or_else(|| "Không nhận được phản hồi từ máy chủ Qwen.".to_string())?;

    let mut full_content = String::new();
    let mut full_reasoning = String::new();
    let mut prompt_tokens: i64 = 0;
    let mut gen_tokens: i64 = 0;
    let mut reported_tok_s: Option<f64> = None;
    let mut token_chunks: i64 = 0;
    let started = Instant::now();
    let mut sse_buf = String::new();
    let mut stream = response.bytes_stream();

    while let Some(item) = stream.next().await {
        if cancel_flag.load(Ordering::SeqCst) {
            break;
        }
        let bytes = match item {
            Ok(b) => b,
            Err(e) => {
                let err_msg = format!("Gián đoạn luồng trả lời Qwen: {}", e);
                let _ = app.emit(
                    STREAM_EVENT,
                    QwenStreamEventPayload {
                        stream_id: req.stream_id.clone(),
                        conv_id,
                        content_delta: String::new(),
                        reasoning_delta: String::new(),
                        tok_per_sec: reported_tok_s,
                        prompt_tokens,
                        gen_tokens,
                        memories_used: memories_used.clone(),
                        done: true,
                        error: Some(err_msg.clone()),
                    },
                );
                return Err(err_msg);
            }
        };
        sse_buf.push_str(&String::from_utf8_lossy(&bytes));
        while let Some(nl_pos) = sse_buf.find('\n') {
            let line = sse_buf[..nl_pos].trim().to_string();
            sse_buf.drain(..=nl_pos);
            if !line.starts_with("data:") {
                continue;
            }
            let data = line[5..].trim();
            if data == "[DONE]" || data.is_empty() {
                continue;
            }
            let parsed: serde_json::Value = match serde_json::from_str(data) {
                Ok(v) => v,
                Err(_) => continue,
            };
            if let Some(timings) = parsed.get("timings") {
                if let Some(pn) = timings.get("prompt_n").and_then(|v| v.as_i64()) {
                    prompt_tokens = pn;
                }
                if let Some(gn) = timings.get("predicted_n").and_then(|v| v.as_i64()) {
                    gen_tokens = gn;
                }
                if let Some(tps) = timings.get("predicted_per_second").and_then(|v| v.as_f64()) {
                    reported_tok_s = Some((tps * 10.0).round() / 10.0);
                }
            }
            if let Some(usage) = parsed.get("usage") {
                if let Some(pn) = usage.get("prompt_tokens").and_then(|v| v.as_i64()) {
                    prompt_tokens = pn;
                }
                if let Some(gn) = usage.get("completion_tokens").and_then(|v| v.as_i64()) {
                    gen_tokens = gn;
                }
            }
            let delta = parsed
                .get("choices")
                .and_then(|c| c.get(0))
                .and_then(|c| c.get("delta"));
            if let Some(d) = delta {
                let r_delta = d
                    .get("reasoning_content")
                    .or_else(|| d.get("reasoning"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let c_delta = d
                    .get("content")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                if !r_delta.is_empty() || !c_delta.is_empty() {
                    token_chunks += 1;
                    full_reasoning.push_str(&r_delta);
                    full_content.push_str(&c_delta);
                    let elapsed = started.elapsed().as_secs_f64();
                    let live_tps = if elapsed > 0.25 {
                        Some(((token_chunks as f64 / elapsed) * 10.0).round() / 10.0)
                    } else {
                        reported_tok_s
                    };
                    let _ = app.emit(
                        STREAM_EVENT,
                        QwenStreamEventPayload {
                            stream_id: req.stream_id.clone(),
                            conv_id,
                            content_delta: c_delta,
                            reasoning_delta: r_delta,
                            tok_per_sec: live_tps,
                            prompt_tokens,
                            gen_tokens: gen_tokens.max(token_chunks),
                            memories_used: memories_used.clone(),
                            done: false,
                            error: None,
                        },
                    );
                }
            }
        }
    }

    if let Ok(mut guard) = active_cancel_slot().lock() {
        *guard = None;
    }

    let elapsed = started.elapsed().as_secs_f64().max(0.05);
    let final_gen = gen_tokens.max(token_chunks);
    let final_tps = reported_tok_s.or_else(|| {
        if final_gen > 0 {
            Some(((final_gen as f64 / elapsed) * 10.0).round() / 10.0)
        } else {
            None
        }
    });
    let saved_content = if full_content.trim().is_empty() {
        "_(đã dừng)_".to_string()
    } else {
        full_content.trim().to_string()
    };
    let saved_reasoning = if full_reasoning.trim().is_empty() {
        None
    } else {
        Some(full_reasoning.trim().to_string())
    };

    let est_context_tokens = {
        let _g = db_lock().lock().map_err(|e| e.to_string())?;
        let conn = open_db()?;
        let now = now_secs();
        conn.execute(
            "INSERT INTO messages(conv_id, role, content, reasoning, tok_s, created) VALUES(?, 'assistant', ?, ?, ?, ?)",
            params![conv_id, saved_content, saved_reasoning, final_tps, now],
        )
        .map_err(|e| e.to_string())?;
        let _ = conn.execute(
            "UPDATE conversations SET updated=? WHERE id=?",
            params![now, conv_id],
        );
        let est_prompt = if prompt_tokens > 0 {
            prompt_tokens
        } else {
            (sys_prompt.len() + full_user_text.len()) as i64 / 4
        };
        let _ = conn.execute(
            "INSERT INTO usage(created, kind, prompt_n, gen_n) VALUES(?, 'chat', ?, ?)",
            params![now, est_prompt, final_gen],
        );
        est_prompt + final_gen
    };

    let _ = app.emit(
        STREAM_EVENT,
        QwenStreamEventPayload {
            stream_id: req.stream_id,
            conv_id,
            content_delta: String::new(),
            reasoning_delta: String::new(),
            tok_per_sec: final_tps,
            prompt_tokens,
            gen_tokens: final_gen,
            memories_used: memories_used.clone(),
            done: true,
            error: None,
        },
    );

    Ok(QwenChatSendResponse {
        conv_id,
        content: saved_content,
        reasoning: saved_reasoning,
        tok_per_sec: final_tps,
        prompt_tokens,
        gen_tokens: final_gen,
        est_context_tokens,
        memories_used,
    })
}

pub async fn compact_conversation(conv_id: i64) -> Result<String, String> {
    let msgs = get_messages(conv_id)?;
    if msgs.len() < 4 {
        return Ok("Cuộc trò chuyện đang ngắn, chưa cần tóm tắt.".to_string());
    }
    let keep_recent = 4usize;
    let older = &msgs[..msgs.len().saturating_sub(keep_recent)];
    let mut transcript = String::new();
    for m in older {
        let who = if m.role == "user" { "Người dùng" } else { "Qwen" };
        let clipped: String = m.content.chars().take(600).collect();
        transcript.push_str(&format!("{}: {}\n", who, clipped));
    }

    let cfg = load_config();
    let url = resolve_completions_url(&cfg);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(90))
        .build()
        .map_err(|e| e.to_string())?;
    let mut payload = serde_json::json!({
        "messages": [
            {
                "role": "system",
                "content": "Tóm tắt ngắn gọn cuộc trò chuyện sau dưới dạng gạch đầu dòng tiếng Việt, giữ lại mục tiêu, quyết định đã chốt, tên tệp và việc đang mở."
            },
            {
                "role": "user",
                "content": transcript
            }
        ],
        "max_tokens": 500,
        "temperature": 0.2
    });
    if cfg.mode == "api" && !cfg.api_model.trim().is_empty() {
        payload["model"] = serde_json::Value::String(cfg.api_model.trim().to_string());
    }
    let mut req = client.post(&url).json(&payload);
    if cfg.mode == "api" && !cfg.api_key.trim().is_empty() {
        req = req.header("Authorization", format!("Bearer {}", cfg.api_key.trim()));
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("Không gọi được model để tóm tắt: {}", e))?;
    if !resp.status().is_success() {
        return Err(format!("Tóm tắt thất bại (HTTP {})", resp.status().as_u16()));
    }
    let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    let summary = json
        .get("choices")
        .and_then(|c| c.get(0))
        .and_then(|c| c.get("message"))
        .and_then(|m| m.get("content"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    if !summary.is_empty() {
        let upto = older.last().map(|m| m.id).unwrap_or(0);
        let _g = db_lock().lock().map_err(|e| e.to_string())?;
        let conn = open_db()?;
        conn.execute(
            "UPDATE conversations SET summary=?, summary_upto=? WHERE id=?",
            params![summary, upto, conv_id],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(summary)
}

pub async fn run_benchmark() -> Result<QwenBenchmarkRecord, String> {
    let cfg = load_config();
    let hw = detect_hardware();
    let url = resolve_completions_url(&cfg);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;

    let mut payload = serde_json::json!({
        "messages": [
            {
                "role": "user",
                "content": "Viết khoảng 180 từ tiếng Việt giải thích vì sao ghi chú hàng ngày giúp làm việc hiệu quả hơn. Chỉ trả về văn bản."
            }
        ],
        "max_tokens": 220,
        "temperature": 0.0
    });
    if cfg.mode == "api" && !cfg.api_model.trim().is_empty() {
        payload["model"] = serde_json::Value::String(cfg.api_model.trim().to_string());
    }
    if cfg.mode == "local" {
        payload["chat_template_kwargs"] = serde_json::json!({
            "enable_thinking": false,
            "reasoning_effort": "off"
        });
    }

    let started = Instant::now();
    let mut req = client.post(&url).json(&payload);
    if cfg.mode == "api" && !cfg.api_key.trim().is_empty() {
        req = req.header("Authorization", format!("Bearer {}", cfg.api_key.trim()));
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("Không kết nối được động cơ Qwen để đo tốc độ: {}", e))?;
    if !resp.status().is_success() {
        return Err(format!("Đo tốc độ thất bại (HTTP {})", resp.status().as_u16()));
    }
    let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    let elapsed = started.elapsed().as_secs_f64().max(0.05);

    let timings = json.get("timings");
    let usage = json.get("usage");
    let gen_n = timings
        .and_then(|t| t.get("predicted_n"))
        .or_else(|| usage.and_then(|u| u.get("completion_tokens")))
        .and_then(|v| v.as_f64())
        .unwrap_or(180.0);
    let prompt_n = timings
        .and_then(|t| t.get("prompt_n"))
        .or_else(|| usage.and_then(|u| u.get("prompt_tokens")))
        .and_then(|v| v.as_f64())
        .unwrap_or(45.0);

    let gen_tok_s = timings
        .and_then(|t| t.get("predicted_per_second"))
        .and_then(|v| v.as_f64())
        .unwrap_or_else(|| gen_n / elapsed);
    let prompt_tok_s = timings
        .and_then(|t| t.get("prompt_per_second"))
        .and_then(|v| v.as_f64())
        .unwrap_or_else(|| (prompt_n / (elapsed * 0.2).max(0.05)));

    let gen_tok_s = (gen_tok_s * 10.0).round() / 10.0;
    let prompt_tok_s = (prompt_tok_s * 10.0).round() / 10.0;
    let now = now_secs();
    let note = if cfg.mode == "api" {
        format!("API: {}", cfg.api_model)
    } else {
        hw.gpu.clone().unwrap_or_else(|| "CPU".to_string())
    };

    let id = {
        let _g = db_lock().lock().map_err(|e| e.to_string())?;
        let conn = open_db()?;
        conn.execute(
            "INSERT INTO benchmarks(created, gen_tok_s, prompt_tok_s, vram_mb, ram_gb, note) \
             VALUES(?, ?, ?, ?, ?, ?)",
            params![now, gen_tok_s, prompt_tok_s, hw.vram_mib as i64, hw.ram_gib, note],
        )
        .map_err(|e| e.to_string())?;
        let _ = conn.execute(
            "INSERT INTO usage(created, kind, prompt_n, gen_n) VALUES(?, 'benchmark', ?, ?)",
            params![now, prompt_n as i64, gen_n as i64],
        );
        conn.last_insert_rowid()
    };

    Ok(QwenBenchmarkRecord {
        id,
        created: now,
        gen_tok_s,
        prompt_tok_s,
        vram_mb: hw.vram_mib as i64,
        ram_gb: hw.ram_gib,
        note,
    })
}

struct LlamaEngineSpec {
    variant: &'static str,
    label: &'static str,
    badge: &'static str,
    description: &'static str,
    approx_size: &'static str,
}

const LLAMA_ENGINE_SPECS: &[LlamaEngineSpec] = &[
    LlamaEngineSpec {
        variant: "vulkan",
        label: "Vulkan GPU",
        badge: "Khuyên dùng · Nhẹ",
        description: "Tăng tốc GPU đa hãng (NVIDIA, AMD, Intel) không cần cài thêm CUDA Toolkit.",
        approx_size: "~37 MB",
    },
    LlamaEngineSpec {
        variant: "cpu",
        label: "CPU Windows x64",
        badge: "Nhẹ nhất",
        description: "Chạy ổn định trên mọi máy Windows 64-bit không cần card đồ họa rời.",
        approx_size: "~25 MB",
    },
    LlamaEngineSpec {
        variant: "cuda12",
        label: "CUDA 12.4 (NVIDIA)",
        badge: "Hiệu năng cao",
        description: "Tối ưu tốc độ GPU NVIDIA (driver CUDA 12.x), tự tải kèm bộ thư viện cudart.",
        approx_size: "~733 MB",
    },
    LlamaEngineSpec {
        variant: "cuda13",
        label: "CUDA 13.5 (NVIDIA mới)",
        badge: "RTX 40/50",
        description: "Dành cho GPU NVIDIA dùng driver mới nhất hỗ trợ CUDA 13.x, tự tải kèm cudart.",
        approx_size: "~632 MB",
    },
    LlamaEngineSpec {
        variant: "rocm",
        label: "AMD ROCm",
        badge: "AMD Radeon",
        description: "Tăng tốc chuyên biệt cho card đồ họa AMD Radeon hỗ trợ ROCm trên Windows.",
        approx_size: "~302 MB",
    },
    LlamaEngineSpec {
        variant: "sycl",
        label: "Intel SYCL",
        badge: "Intel Arc",
        description: "Tăng tốc cho card đồ họa Intel Arc hoặc GPU tích hợp Intel hỗ trợ oneAPI SYCL.",
        approx_size: "~168 MB",
    },
];

fn normalize_llama_variant(raw: &str) -> Result<&'static LlamaEngineSpec, String> {
    let key = raw.trim().to_ascii_lowercase();
    LLAMA_ENGINE_SPECS
        .iter()
        .find(|spec| spec.variant == key)
        .ok_or_else(|| format!("Gói động cơ llama.cpp không hợp lệ: {}", raw))
}

fn llama_engines_root_dir() -> Result<PathBuf, String> {
    let dir = qwen_data_dir()?.join("llama-engines");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Không tạo được thư mục llama-engines: {}", e))?;
    Ok(dir)
}

fn llama_engine_dir(variant: &str) -> Result<PathBuf, String> {
    Ok(llama_engines_root_dir()?.join(variant))
}

fn find_first_installed_llama_dir() -> Option<PathBuf> {
    let root = llama_engines_root_dir().ok()?;
    for variant in ["vulkan", "cuda12", "cuda13", "rocm", "sycl", "cpu"] {
        let dir = root.join(variant);
        if dir.join("llama-server.exe").is_file() {
            return Some(dir);
        }
    }
    None
}

fn dir_size_bytes(path: &Path) -> u64 {
    let mut total: u64 = 0;
    if let Ok(entries) = std::fs::read_dir(path) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                total = total.saturating_add(dir_size_bytes(&p));
            } else if let Ok(meta) = entry.metadata() {
                total = total.saturating_add(meta.len());
            }
        }
    }
    total
}

fn normalize_path_cmp(path: &Path) -> String {
    path.to_string_lossy()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase()
}

fn read_engine_meta(dir: &Path) -> Option<LlamaEngineMetaFile> {
    let raw = std::fs::read_to_string(dir.join("engine-meta.json")).ok()?;
    serde_json::from_str::<LlamaEngineMetaFile>(&raw).ok()
}

pub fn get_llama_install_status() -> QwenLlamaInstallStatus {
    llama_install_status_slot()
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default()
}

fn set_and_emit_install_status(app: &AppHandle, status: QwenLlamaInstallStatus) {
    if let Ok(mut guard) = llama_install_status_slot().lock() {
        *guard = status.clone();
    }
    let _ = app.emit(LLAMA_INSTALL_EVENT, &status);
}

pub fn cancel_llama_install() -> Result<(), String> {
    if let Ok(guard) = llama_install_cancel_slot().lock() {
        if let Some(flag) = guard.as_ref() {
            flag.store(true, Ordering::SeqCst);
        }
    }
    Ok(())
}

pub fn list_llama_engines() -> Result<QwenLlamaEnginesOverview, String> {
    let cfg = load_config();
    let active_dir_norm = normalize_path_cmp(Path::new(cfg.llama_dir.trim()));
    let hw = detect_hardware();
    let has_nvidia = hw.gpu.is_some();
    // Vulkan luôn là lựa chọn cân bằng, tải nhẹ (~37 MB) và chạy mượt cho cả NVIDIA/AMD/Intel;
    // khi máy có NVIDIA vẫn gắn gợi ý chính là Vulkan (và người dùng NVIDIA chuyên sâu có thể chọn CUDA 12.4/13.5).
    let recommended_variant = if has_nvidia { "vulkan" } else { "vulkan" }.to_string();

    let mut active_variant: Option<String> = None;
    let mut engines = Vec::with_capacity(LLAMA_ENGINE_SPECS.len());
    for spec in LLAMA_ENGINE_SPECS {
        let dir = llama_engine_dir(spec.variant)?;
        let installed = dir.join("llama-server.exe").is_file();
        let dir_norm = normalize_path_cmp(&dir);
        let active = installed && !active_dir_norm.is_empty() && active_dir_norm == dir_norm;
        if active {
            active_variant = Some(spec.variant.to_string());
        }
        let meta = if installed { read_engine_meta(&dir) } else { None };
        let disk_bytes = if installed {
            meta.as_ref()
                .map(|m| m.disk_bytes)
                .filter(|&b| b > 0)
                .unwrap_or_else(|| dir_size_bytes(&dir))
        } else {
            0
        };
        let recommended = spec.variant == recommended_variant
            || (has_nvidia && spec.variant == "cuda12")
            || (!has_nvidia && spec.variant == "cpu");

        engines.push(QwenLlamaEngineItem {
            variant: spec.variant.to_string(),
            label: spec.label.to_string(),
            badge: spec.badge.to_string(),
            description: spec.description.to_string(),
            approx_size: spec.approx_size.to_string(),
            recommended,
            installed,
            active,
            release_tag: meta.as_ref().map(|m| m.release_tag.clone()),
            install_dir: dir.to_string_lossy().to_string(),
            disk_bytes,
            installed_at: meta.as_ref().map(|m| m.installed_at),
        });
    }

    let custom_dir_ready = active_variant.is_none()
        && !cfg.llama_dir.trim().is_empty()
        && Path::new(cfg.llama_dir.trim()).join("llama-server.exe").is_file();

    Ok(QwenLlamaEnginesOverview {
        active_dir: cfg.llama_dir,
        active_variant,
        custom_dir_ready,
        recommended_variant,
        gpu_label: hw.gpu,
        engines,
        install_status: get_llama_install_status(),
    })
}

#[derive(Debug, Clone)]
struct ResolvedLlamaAsset {
    name: String,
    download_url: String,
    size: u64,
}

fn pick_release_assets_for_variant(
    releases: &[serde_json::Value],
    variant: &str,
) -> Result<(String, Vec<ResolvedLlamaAsset>), String> {
    for rel in releases {
        let draft = rel.get("draft").and_then(|v| v.as_bool()).unwrap_or(false);
        if draft {
            continue;
        }
        let tag = rel
            .get("tag_name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let assets = match rel.get("assets").and_then(|v| v.as_array()) {
            Some(list) if !list.is_empty() => list,
            _ => continue,
        };

        let find_asset = |predicate: &dyn Fn(&str) -> bool| -> Option<ResolvedLlamaAsset> {
            assets.iter().find_map(|item| {
                let name = item.get("name")?.as_str()?;
                let lower = name.to_ascii_lowercase();
                if !lower.ends_with(".zip") {
                    return None;
                }
                if !predicate(&lower) {
                    return None;
                }
                let download_url = item.get("browser_download_url")?.as_str()?.to_string();
                let size = item.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
                Some(ResolvedLlamaAsset {
                    name: name.to_string(),
                    download_url,
                    size,
                })
            })
        };

        let matched: Option<Vec<ResolvedLlamaAsset>> = match variant {
            "vulkan" => find_asset(&|n| {
                n.starts_with("llama-") && n.contains("-bin-win-vulkan-x64.zip")
            })
            .map(|a| vec![a]),
            "cpu" => find_asset(&|n| {
                n.starts_with("llama-") && n.contains("-bin-win-cpu-x64.zip")
            })
            .map(|a| vec![a]),
            "rocm" => find_asset(&|n| {
                n.starts_with("llama-") && n.contains("-bin-win-rocm-") && n.ends_with("-x64.zip")
            })
            .map(|a| vec![a]),
            "sycl" => find_asset(&|n| {
                n.starts_with("llama-") && n.contains("-bin-win-sycl-x64.zip")
            })
            .map(|a| vec![a]),
            "cuda12" => {
                let main_pkg = find_asset(&|n| {
                    n.starts_with("llama-") && n.contains("-bin-win-cuda-12.") && n.ends_with("-x64.zip")
                });
                let cudart_pkg = find_asset(&|n| {
                    n.starts_with("cudart-llama-bin-win-cuda-12.") && n.ends_with("-x64.zip")
                });
                match (main_pkg, cudart_pkg) {
                    (Some(m), Some(c)) => Some(vec![m, c]),
                    (Some(m), None) => Some(vec![m]),
                    _ => None,
                }
            }
            "cuda13" => {
                let main_pkg = find_asset(&|n| {
                    n.starts_with("llama-") && n.contains("-bin-win-cuda-13.") && n.ends_with("-x64.zip")
                });
                let cudart_pkg = find_asset(&|n| {
                    n.starts_with("cudart-llama-bin-win-cuda-13.") && n.ends_with("-x64.zip")
                });
                match (main_pkg, cudart_pkg) {
                    (Some(m), Some(c)) => Some(vec![m, c]),
                    (Some(m), None) => Some(vec![m]),
                    _ => None,
                }
            }
            _ => None,
        };

        if let Some(list) = matched {
            return Ok((tag, list));
        }
    }

    Err(format!(
        "Không tìm thấy gói Windows x64 tương ứng cho '{}' trong 12 bản phát hành gần nhất của ggml-org/llama.cpp.",
        variant
    ))
}

fn extract_zip_into_dir(zip_path: &Path, dest_dir: &Path) -> Result<(), String> {
    let file = std::fs::File::open(zip_path)
        .map_err(|e| format!("Không mở được tệp nén '{}': {}", zip_path.display(), e))?;
    let mut archive = zip::ZipArchive::new(file)
        .map_err(|e| format!("Tệp nén không hợp lệ: {}", e))?;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Lỗi đọc mục nén #{}: {}", i, e))?;
        let Some(rel_path) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            continue;
        };
        if entry.is_dir() {
            continue;
        }
        // Đặt trực tiếp các tệp thực thi & thư viện lên gốc dest_dir nếu nằm trong 1 tầng thư mục con
        let out_path = dest_dir.join(&rel_path);
        if let Some(parent) = out_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Không tạo được thư mục giải nén: {}", e))?;
        }
        let mut out_file = std::fs::File::create(&out_path)
            .map_err(|e| format!("Không ghi được tệp giải nén '{}': {}", out_path.display(), e))?;
        std::io::copy(&mut entry, &mut out_file)
            .map_err(|e| format!("Lỗi giải nén '{}': {}", out_path.display(), e))?;
    }

    // Nếu llama-server.exe nằm trong thư mục con (ví dụ dest_dir/build/bin/llama-server.exe),
    // sao chép/di chuyển toàn bộ tệp của thư mục chứa llama-server.exe lên gốc dest_dir.
    if !dest_dir.join("llama-server.exe").is_file() {
        if let Some(found_parent) = find_dir_containing_file(dest_dir, "llama-server.exe") {
            if found_parent != dest_dir {
                if let Ok(entries) = std::fs::read_dir(&found_parent) {
                    for entry in entries.flatten() {
                        let src = entry.path();
                        if src.is_file() {
                            if let Some(name) = src.file_name() {
                                let dst = dest_dir.join(name);
                                let _ = std::fs::copy(&src, &dst);
                            }
                        }
                    }
                }
            }
        }
    }

    Ok(())
}

fn find_dir_containing_file(root: &Path, filename: &str) -> Option<PathBuf> {
    if root.join(filename).is_file() {
        return Some(root.to_path_buf());
    }
    let entries = std::fs::read_dir(root).ok()?;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            if let Some(found) = find_dir_containing_file(&p, filename) {
                return Some(found);
            }
        }
    }
    None
}

pub async fn install_llama_server(
    app: AppHandle,
    variant: String,
) -> Result<QwenLlamaInstallStatus, String> {
    let spec = normalize_llama_variant(&variant)?;

    // Ngăn 2 tiến trình cài đặt chạy trùng thời điểm
    {
        let current = get_llama_install_status();
        if matches!(
            current.phase.as_str(),
            "resolving" | "downloading" | "extracting"
        ) {
            return Err("Đang có một tiến trình cài đặt llama-server.exe khác đang chạy.".to_string());
        }
    }

    let cancel_flag = Arc::new(AtomicBool::new(false));
    if let Ok(mut guard) = llama_install_cancel_slot().lock() {
        *guard = Some(cancel_flag.clone());
    }

    let target_dir = llama_engine_dir(spec.variant)?;
    let staging_dir = llama_engines_root_dir()?
        .join(format!(".staging-{}-{}", spec.variant, now_secs() as u64));
    let _ = std::fs::remove_dir_all(&staging_dir);
    std::fs::create_dir_all(&staging_dir)
        .map_err(|e| format!("Không tạo được thư mục tạm cài đặt: {}", e))?;

    let cleanup = |dir: &Path| {
        let _ = std::fs::remove_dir_all(dir);
        if let Ok(mut guard) = llama_install_cancel_slot().lock() {
            *guard = None;
        }
    };

    set_and_emit_install_status(
        &app,
        QwenLlamaInstallStatus {
            phase: "resolving".to_string(),
            variant: Some(spec.variant.to_string()),
            message: format!("Đang tra cứu bản phát hành {} mới nhất từ ggml-org/llama.cpp...", spec.label),
            ..Default::default()
        },
    );

    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(20))
        .timeout(std::time::Duration::from_secs(1800))
        .user_agent("AMD-Plus-Qwen-Installer/2.0")
        .build()
        .map_err(|e| {
            cleanup(&staging_dir);
            format!("Không khởi tạo được HTTP client: {}", e)
        })?;

    let releases_resp = client
        .get(LLAMA_RELEASES_API_URL)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await;

    let releases_json: Vec<serde_json::Value> = match releases_resp {
        Ok(resp) if resp.status().is_success() => resp.json().await.map_err(|e| {
            let msg = format!("Không đọc được danh sách bản phát hành llama.cpp: {}", e);
            set_and_emit_install_status(
                &app,
                QwenLlamaInstallStatus {
                    phase: "error".to_string(),
                    variant: Some(spec.variant.to_string()),
                    message: msg.clone(),
                    error: Some(msg.clone()),
                    ..Default::default()
                },
            );
            cleanup(&staging_dir);
            msg
        })?,
        Ok(resp) => {
            let msg = format!("GitHub API trả về HTTP {} khi tra cứu llama.cpp.", resp.status());
            set_and_emit_install_status(
                &app,
                QwenLlamaInstallStatus {
                    phase: "error".to_string(),
                    variant: Some(spec.variant.to_string()),
                    message: msg.clone(),
                    error: Some(msg.clone()),
                    ..Default::default()
                },
            );
            cleanup(&staging_dir);
            return Err(msg);
        }
        Err(e) => {
            let msg = format!("Không thể kết nối GitHub để tải llama.cpp: {}", e);
            set_and_emit_install_status(
                &app,
                QwenLlamaInstallStatus {
                    phase: "error".to_string(),
                    variant: Some(spec.variant.to_string()),
                    message: msg.clone(),
                    error: Some(msg.clone()),
                    ..Default::default()
                },
            );
            cleanup(&staging_dir);
            return Err(msg);
        }
    };

    if cancel_flag.load(Ordering::SeqCst) {
        cleanup(&staging_dir);
        let st = QwenLlamaInstallStatus {
            phase: "cancelled".to_string(),
            variant: Some(spec.variant.to_string()),
            message: "Đã hủy cài đặt llama-server.exe.".to_string(),
            ..Default::default()
        };
        set_and_emit_install_status(&app, st.clone());
        return Ok(st);
    }

    let (release_tag, assets) = match pick_release_assets_for_variant(&releases_json, spec.variant) {
        Ok(found) => found,
        Err(msg) => {
            set_and_emit_install_status(
                &app,
                QwenLlamaInstallStatus {
                    phase: "error".to_string(),
                    variant: Some(spec.variant.to_string()),
                    message: msg.clone(),
                    error: Some(msg.clone()),
                    ..Default::default()
                },
            );
            cleanup(&staging_dir);
            return Err(msg);
        }
    };

    let step_total = assets.len() as u8;
    let mut downloaded_zips: Vec<(String, PathBuf)> = Vec::new();
    let extract_dir = staging_dir.join("extracted");
    std::fs::create_dir_all(&extract_dir).map_err(|e| {
        cleanup(&staging_dir);
        format!("Không tạo được thư mục giải nén tạm: {}", e)
    })?;

    for (idx, asset) in assets.iter().enumerate() {
        let step_index = (idx + 1) as u8;
        let zip_path = staging_dir.join(format!("pkg-{}.zip", idx));

        let resp = match client.get(&asset.download_url).send().await {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                let msg = format!("Tải gói '{}' thất bại (HTTP {}).", asset.name, r.status());
                set_and_emit_install_status(
                    &app,
                    QwenLlamaInstallStatus {
                        phase: "error".to_string(),
                        variant: Some(spec.variant.to_string()),
                        release_tag: Some(release_tag.clone()),
                        asset_name: Some(asset.name.clone()),
                        step_index,
                        step_total,
                        message: msg.clone(),
                        error: Some(msg.clone()),
                        ..Default::default()
                    },
                );
                cleanup(&staging_dir);
                return Err(msg);
            }
            Err(e) => {
                let msg = format!("Lỗi mạng khi tải '{}': {}", asset.name, e);
                set_and_emit_install_status(
                    &app,
                    QwenLlamaInstallStatus {
                        phase: "error".to_string(),
                        variant: Some(spec.variant.to_string()),
                        release_tag: Some(release_tag.clone()),
                        asset_name: Some(asset.name.clone()),
                        step_index,
                        step_total,
                        message: msg.clone(),
                        error: Some(msg.clone()),
                        ..Default::default()
                    },
                );
                cleanup(&staging_dir);
                return Err(msg);
            }
        };

        let total_bytes = resp.content_length().or_else(|| {
            if asset.size > 0 {
                Some(asset.size)
            } else {
                None
            }
        });
        let mut out_file = std::fs::File::create(&zip_path).map_err(|e| {
            cleanup(&staging_dir);
            format!("Không tạo được tệp tải tạm: {}", e)
        })?;

        let mut received: u64 = 0;
        let mut last_emit = Instant::now() - std::time::Duration::from_secs(1);
        let mut stream = resp.bytes_stream();

        while let Some(chunk_res) = stream.next().await {
            if cancel_flag.load(Ordering::SeqCst) {
                drop(out_file);
                cleanup(&staging_dir);
                let st = QwenLlamaInstallStatus {
                    phase: "cancelled".to_string(),
                    variant: Some(spec.variant.to_string()),
                    release_tag: Some(release_tag.clone()),
                    message: "Đã hủy tải gói llama-server.exe.".to_string(),
                    ..Default::default()
                };
                set_and_emit_install_status(&app, st.clone());
                return Ok(st);
            }

            let chunk = match chunk_res {
                Ok(c) => c,
                Err(e) => {
                    let msg = format!("Mất kết nối trong lúc tải '{}': {}", asset.name, e);
                    drop(out_file);
                    set_and_emit_install_status(
                        &app,
                        QwenLlamaInstallStatus {
                            phase: "error".to_string(),
                            variant: Some(spec.variant.to_string()),
                            release_tag: Some(release_tag.clone()),
                            asset_name: Some(asset.name.clone()),
                            step_index,
                            step_total,
                            received_bytes: received,
                            total_bytes,
                            message: msg.clone(),
                            error: Some(msg.clone()),
                            ..Default::default()
                        },
                    );
                    cleanup(&staging_dir);
                    return Err(msg);
                }
            };

            if let Err(e) = std::io::Write::write_all(&mut out_file, &chunk) {
                let msg = format!("Lỗi ghi đĩa khi tải '{}': {}", asset.name, e);
                drop(out_file);
                set_and_emit_install_status(
                    &app,
                    QwenLlamaInstallStatus {
                        phase: "error".to_string(),
                        variant: Some(spec.variant.to_string()),
                        message: msg.clone(),
                        error: Some(msg.clone()),
                        ..Default::default()
                    },
                );
                cleanup(&staging_dir);
                return Err(msg);
            }

            received = received.saturating_add(chunk.len() as u64);
            if last_emit.elapsed() >= std::time::Duration::from_millis(160) {
                last_emit = Instant::now();
                let percent = total_bytes
                    .filter(|&t| t > 0)
                    .map(|t| ((received as f64 / t as f64) * 100.0).min(100.0))
                    .unwrap_or(0.0);
                set_and_emit_install_status(
                    &app,
                    QwenLlamaInstallStatus {
                        phase: "downloading".to_string(),
                        variant: Some(spec.variant.to_string()),
                        release_tag: Some(release_tag.clone()),
                        asset_name: Some(asset.name.clone()),
                        step_index,
                        step_total,
                        received_bytes: received,
                        total_bytes,
                        percent: (percent * 10.0).round() / 10.0,
                        installed_dir: None,
                        message: format!(
                            "Đang tải {} ({}/{})...",
                            asset.name, step_index, step_total
                        ),
                        error: None,
                    },
                );
            }
        }
        drop(out_file);
        downloaded_zips.push((asset.name.clone(), zip_path));
    }

    if cancel_flag.load(Ordering::SeqCst) {
        cleanup(&staging_dir);
        let st = QwenLlamaInstallStatus {
            phase: "cancelled".to_string(),
            variant: Some(spec.variant.to_string()),
            release_tag: Some(release_tag.clone()),
            message: "Đã hủy cài đặt llama-server.exe.".to_string(),
            ..Default::default()
        };
        set_and_emit_install_status(&app, st.clone());
        return Ok(st);
    }

    set_and_emit_install_status(
        &app,
        QwenLlamaInstallStatus {
            phase: "extracting".to_string(),
            variant: Some(spec.variant.to_string()),
            release_tag: Some(release_tag.clone()),
            step_index: step_total,
            step_total,
            percent: 100.0,
            message: format!("Đang giải nén {} ({})...", spec.label, release_tag),
            ..Default::default()
        },
    );

    let extract_dir_for_task = extract_dir.clone();
    let zips_for_task: Vec<PathBuf> = downloaded_zips.iter().map(|(_, p)| p.clone()).collect();
    let extract_res = tokio::task::spawn_blocking(move || -> Result<(), String> {
        for zp in zips_for_task {
            extract_zip_into_dir(&zp, &extract_dir_for_task)?;
        }
        if !extract_dir_for_task.join("llama-server.exe").is_file() {
            return Err("Gói giải nén không chứa tệp llama-server.exe.".to_string());
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Lỗi tác vụ giải nén: {}", e))
    .and_then(|r| r);

    if let Err(msg) = extract_res {
        set_and_emit_install_status(
            &app,
            QwenLlamaInstallStatus {
                phase: "error".to_string(),
                variant: Some(spec.variant.to_string()),
                release_tag: Some(release_tag.clone()),
                message: msg.clone(),
                error: Some(msg.clone()),
                ..Default::default()
            },
        );
        cleanup(&staging_dir);
        return Err(msg);
    }

    // Dừng llama-server nếu đang chạy để tránh khóa file khi thay thế thư mục đích
    let _ = stop_server().await;

    let disk_bytes = dir_size_bytes(&extract_dir);
    let meta = LlamaEngineMetaFile {
        variant: spec.variant.to_string(),
        release_tag: release_tag.clone(),
        asset_names: downloaded_zips.iter().map(|(n, _)| n.clone()).collect(),
        installed_at: now_secs(),
        disk_bytes,
    };
    if let Ok(raw_meta) = serde_json::to_string_pretty(&meta) {
        let _ = std::fs::write(extract_dir.join("engine-meta.json"), raw_meta);
    }

    if target_dir.exists() {
        if let Err(e) = std::fs::remove_dir_all(&target_dir) {
            let msg = format!(
                "Không thể thay thế thư mục cài cũ '{}': {}. Hãy dừng llama-server.exe rồi thử lại.",
                target_dir.display(),
                e
            );
            set_and_emit_install_status(
                &app,
                QwenLlamaInstallStatus {
                    phase: "error".to_string(),
                    variant: Some(spec.variant.to_string()),
                    message: msg.clone(),
                    error: Some(msg.clone()),
                    ..Default::default()
                },
            );
            cleanup(&staging_dir);
            return Err(msg);
        }
    }

    if let Err(e) = std::fs::rename(&extract_dir, &target_dir) {
        let msg = format!("Không thể hoàn tất cài đặt vào '{}': {}", target_dir.display(), e);
        set_and_emit_install_status(
            &app,
            QwenLlamaInstallStatus {
                phase: "error".to_string(),
                variant: Some(spec.variant.to_string()),
                message: msg.clone(),
                error: Some(msg.clone()),
                ..Default::default()
            },
        );
        cleanup(&staging_dir);
        return Err(msg);
    }

    cleanup(&staging_dir);

    // Tự động trỏ cấu hình sang gói vừa cài và tự chọn luôn tệp model .gguf nếu máy đã có sẵn
    let mut cfg = load_config();
    cfg.llama_dir = target_dir.to_string_lossy().to_string();
    if cfg.model_path.trim().is_empty() || !Path::new(cfg.model_path.trim()).is_file() {
        if let Some((auto_model, auto_mmproj)) = auto_pick_local_gguf(&cfg) {
            cfg.model_path = auto_model;
            if cfg.mmproj_path.trim().is_empty() {
                if let Some(mm) = auto_mmproj {
                    cfg.mmproj_path = mm;
                }
            }
        }
    }
    let auto_model_note = if !cfg.model_path.trim().is_empty() {
        let fname = Path::new(cfg.model_path.trim())
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        format!(" Đã tự chọn model: {fname}.")
    } else {
        String::new()
    };
    let _ = save_config(cfg);

    logger::log_info(&format!(
        "[QwenLocal] Đã cài đặt llama-server.exe gói {} ({}) tại {}",
        spec.variant,
        release_tag,
        target_dir.display()
    ));

    let done_status = QwenLlamaInstallStatus {
        phase: "completed".to_string(),
        variant: Some(spec.variant.to_string()),
        release_tag: Some(release_tag.clone()),
        asset_name: None,
        step_index: step_total,
        step_total,
        received_bytes: disk_bytes,
        total_bytes: Some(disk_bytes),
        percent: 100.0,
        installed_dir: Some(target_dir.to_string_lossy().to_string()),
        message: format!(
            "Đã cài đặt xong {} ({}) và tự động áp dụng đường dẫn cho Qwen Local.{}",
            spec.label, release_tag, auto_model_note
        ),
        error: None,
    };
    set_and_emit_install_status(&app, done_status.clone());
    Ok(done_status)
}

pub async fn select_llama_engine(variant: String) -> Result<QwenConfig, String> {
    let spec = normalize_llama_variant(&variant)?;
    let dir = llama_engine_dir(spec.variant)?;
    if !dir.join("llama-server.exe").is_file() {
        return Err(format!("Gói {} chưa được cài đặt.", spec.label));
    }
    let _ = stop_server().await;
    let mut cfg = load_config();
    cfg.llama_dir = dir.to_string_lossy().to_string();
    save_config(cfg)
}

pub async fn uninstall_llama_engine(variant: String) -> Result<QwenLlamaEnginesOverview, String> {
    let spec = normalize_llama_variant(&variant)?;
    let dir = llama_engine_dir(spec.variant)?;
    let mut cfg = load_config();
    let was_active = normalize_path_cmp(Path::new(cfg.llama_dir.trim())) == normalize_path_cmp(&dir);

    if was_active {
        let _ = stop_server().await;
    }

    if dir.exists() {
        std::fs::remove_dir_all(&dir).map_err(|e| {
            format!(
                "Không thể gỡ gói {} tại '{}': {}. Hãy đảm bảo llama-server.exe đã dừng hẳn.",
                spec.label,
                dir.display(),
                e
            )
        })?;
    }

    if was_active {
        cfg.llama_dir = find_first_installed_llama_dir()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(default_llama_dir);
        let _ = save_config(cfg);
    }

    logger::log_info(&format!(
        "[QwenLocal] Đã gỡ cài đặt gói llama-server.exe: {}",
        spec.variant
    ));

    list_llama_engines()
}

// ===========================================================================
// Tự động quét, chọn và tải nhanh Model Qwen (.gguf) 1-click
// ===========================================================================

struct QuickModelPresetSpec {
    id: &'static str,
    label: &'static str,
    badge: &'static str,
    description: &'static str,
    file_name: &'static str,
    download_url: &'static str,
    approx_size: &'static str,
    min_ram_gib: f64,
}

const QUICK_MODEL_PRESETS: &[QuickModelPresetSpec] = &[
    QuickModelPresetSpec {
        id: "qwen2.5-3b-q4",
        label: "Qwen 2.5 3B Instruct (Q4_K_M)",
        badge: "Siêu nhẹ · 8GB RAM",
        description: "Phản hồi cực nhanh, chạy mượt cả trên CPU lẫn laptop RAM 8GB không có GPU rời.",
        file_name: "Qwen2.5-3B-Instruct-Q4_K_M.gguf",
        download_url: "https://huggingface.co/bartowski/Qwen2.5-3B-Instruct-GGUF/resolve/main/Qwen2.5-3B-Instruct-Q4_K_M.gguf?download=true",
        approx_size: "~2.0 GB",
        min_ram_gib: 8.0,
    },
    QuickModelPresetSpec {
        id: "qwen3-4b-q4",
        label: "Qwen 3 4B Thinking (Q4_K_M)",
        badge: "Nhẹ · Có Thinking",
        description: "Thế hệ Qwen 3 nhỏ gọn hỗ trợ suy luận sâu, cân bằng tốt cho máy 8–16GB RAM.",
        file_name: "Qwen_Qwen3-4B-Q4_K_M.gguf",
        download_url: "https://huggingface.co/bartowski/Qwen_Qwen3-4B-GGUF/resolve/main/Qwen_Qwen3-4B-Q4_K_M.gguf?download=true",
        approx_size: "~2.5 GB",
        min_ram_gib: 8.0,
    },
    QuickModelPresetSpec {
        id: "qwen3-8b-q4",
        label: "Qwen 3 8B Thinking (Q4_K_M)",
        badge: "Khuyên dùng · 16GB RAM",
        description: "Độ thông minh tiếng Việt và lập trình rất tốt, hỗ trợ Thinking. Phù hợp máy 16GB RAM / GPU 6–8GB VRAM.",
        file_name: "Qwen_Qwen3-8B-Q4_K_M.gguf",
        download_url: "https://huggingface.co/bartowski/Qwen_Qwen3-8B-GGUF/resolve/main/Qwen_Qwen3-8B-Q4_K_M.gguf?download=true",
        approx_size: "~5.0 GB",
        min_ram_gib: 14.0,
    },
    QuickModelPresetSpec {
        id: "qwen3-14b-q4",
        label: "Qwen 3 14B Thinking (Q4_K_M)",
        badge: "Mạnh · 24GB+ RAM",
        description: "Chất lượng phân tích và viết mã cao, phù hợp máy 24–32GB RAM hoặc GPU >= 10GB VRAM.",
        file_name: "Qwen_Qwen3-14B-Q4_K_M.gguf",
        download_url: "https://huggingface.co/bartowski/Qwen_Qwen3-14B-GGUF/resolve/main/Qwen_Qwen3-14B-Q4_K_M.gguf?download=true",
        approx_size: "~9.0 GB",
        min_ram_gib: 22.0,
    },
];

fn qwen_models_dir() -> Result<PathBuf, String> {
    let dir = qwen_data_dir()?.join("models");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Không tạo được thư mục models Qwen: {}", e))?;
    Ok(dir)
}

fn is_secondary_gguf_shard(file_name_lower: &str) -> bool {
    // Bỏ qua các mảnh phụ như `-00002-of-00003.gguf` (llama-server.exe chỉ nhận mảnh đầu 00001-of-)
    if let Some(pos) = file_name_lower.rfind("-of-") {
        let prefix = &file_name_lower[..pos];
        if let Some(dash) = prefix.rfind('-') {
            let shard_num = &prefix[dash + 1..];
            if shard_num.len() == 5 && shard_num.bytes().all(|b| b.is_ascii_digit()) {
                return shard_num != "00001";
            }
        }
    }
    false
}

fn is_mmproj_filename(file_name_lower: &str) -> bool {
    file_name_lower.contains("mmproj")
}

fn collect_gguf_files_in_dir(
    root: &Path,
    max_depth: usize,
    seen: &mut std::collections::HashSet<String>,
    out: &mut Vec<(PathBuf, u64)>,
) {
    if !root.is_dir() || out.len() >= 120 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        if out.len() >= 120 {
            break;
        }
        let path = entry.path();
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_dir() {
            if max_depth == 0 {
                continue;
            }
            let name_lower = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if matches!(
                name_lower.as_str(),
                ".git" | "node_modules" | "target" | "windows" | "program files" | "system32"
            ) || name_lower.starts_with(".staging-")
            {
                continue;
            }
            collect_gguf_files_in_dir(&path, max_depth - 1, seen, out);
        } else if ft.is_file() {
            let name_lower = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if !name_lower.ends_with(".gguf") || is_secondary_gguf_shard(&name_lower) {
                continue;
            }
            let norm = normalize_path_cmp(&path);
            if !seen.insert(norm) {
                continue;
            }
            let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
            // Bỏ qua file hỏng/rỗng (< 1 MB)
            if size < 1024 * 1024 {
                continue;
            }
            out.push((path, size));
        }
    }
}

fn discover_local_gguf_files(cfg: &QwenConfig) -> (Vec<QwenLocalModelFile>, Vec<QwenLocalModelFile>) {
    let mut search_roots: Vec<(PathBuf, usize)> = Vec::new();
    if let Ok(managed) = qwen_models_dir() {
        search_roots.push((managed, 2));
    }
    if !cfg.model_path.trim().is_empty() {
        if let Some(parent) = Path::new(cfg.model_path.trim()).parent() {
            search_roots.push((parent.to_path_buf(), 1));
        }
    }
    if !cfg.workdir.trim().is_empty() {
        let wd = PathBuf::from(cfg.workdir.trim());
        search_roots.push((wd.join("models"), 2));
        search_roots.push((wd, 2));
    }
    if !cfg.llama_dir.trim().is_empty() {
        search_roots.push((PathBuf::from(cfg.llama_dir.trim()), 2));
    }
    if let Ok(engines_root) = llama_engines_root_dir() {
        search_roots.push((engines_root, 2));
    }
    search_roots.push((PathBuf::from(r"C:\models"), 2));
    search_roots.push((PathBuf::from(r"C:\llama.cpp\models"), 2));
    search_roots.push((PathBuf::from(r"C:\llama.cpp"), 1));
    if let Some(dl) = dirs::download_dir() {
        search_roots.push((dl, 2));
    }
    if let Some(home) = dirs::home_dir() {
        search_roots.push((home.join(".lmstudio").join("models"), 3));
        search_roots.push((home.join(".cache").join("lm-studio").join("models"), 3));
        search_roots.push((home.join(".cache").join("huggingface").join("hub"), 3));
    }

    let mut seen = std::collections::HashSet::new();
    let mut found: Vec<(PathBuf, u64)> = Vec::new();
    for (dir, depth) in search_roots {
        collect_gguf_files_in_dir(&dir, depth, &mut seen, &mut found);
    }

    let active_model_norm = normalize_path_cmp(Path::new(cfg.model_path.trim()));
    let active_mmproj_norm = normalize_path_cmp(Path::new(cfg.mmproj_path.trim()));
    let managed_norm = qwen_models_dir()
        .map(|d| normalize_path_cmp(&d))
        .unwrap_or_default();

    let mut mmproj_by_dir: HashMap<String, String> = HashMap::new();
    let mut mmproj_files: Vec<QwenLocalModelFile> = Vec::new();
    let mut raw_models: Vec<(PathBuf, u64)> = Vec::new();

    for (path, size) in found {
        let fname = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        let lower = fname.to_ascii_lowercase();
        let parent_dir = path
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default();
        if is_mmproj_filename(&lower) {
            let p_norm = normalize_path_cmp(path.parent().unwrap_or(Path::new("")));
            mmproj_by_dir
                .entry(p_norm)
                .or_insert_with(|| path.to_string_lossy().to_string());
            let active = !active_mmproj_norm.is_empty() && normalize_path_cmp(&path) == active_mmproj_norm;
            mmproj_files.push(QwenLocalModelFile {
                path: path.to_string_lossy().to_string(),
                file_name: fname,
                parent_dir,
                size_bytes: size,
                is_mmproj: true,
                active,
                companion_mmproj: None,
            });
        } else {
            raw_models.push((path, size));
        }
    }

    // Ưu tiên: model trong thư mục quản lý của AMD+ -> model Qwen -> dung lượng lớn hơn
    raw_models.sort_by(|(pa, sa), (pb, sb)| {
        let score = |p: &Path| -> u8 {
            let norm = normalize_path_cmp(p);
            let name = p
                .file_name()
                .map(|n| n.to_string_lossy().to_ascii_lowercase())
                .unwrap_or_default();
            let in_managed = !managed_norm.is_empty() && norm.starts_with(&managed_norm);
            let is_qwen = name.contains("qwen");
            match (in_managed, is_qwen) {
                (true, true) => 4,
                (true, false) => 3,
                (false, true) => 2,
                (false, false) => 1,
            }
        };
        score(pb).cmp(&score(pa)).then_with(|| sb.cmp(sa))
    });

    let models: Vec<QwenLocalModelFile> = raw_models
        .into_iter()
        .map(|(path, size)| {
            let fname = path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default();
            let parent_dir = path
                .parent()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_default();
            let p_norm = normalize_path_cmp(path.parent().unwrap_or(Path::new("")));
            let companion = mmproj_by_dir.get(&p_norm).cloned();
            let active = !active_model_norm.is_empty() && normalize_path_cmp(&path) == active_model_norm;
            QwenLocalModelFile {
                path: path.to_string_lossy().to_string(),
                file_name: fname,
                parent_dir,
                size_bytes: size,
                is_mmproj: false,
                active,
                companion_mmproj: companion,
            }
        })
        .collect();

    (models, mmproj_files)
}

fn auto_pick_local_gguf(cfg: &QwenConfig) -> Option<(String, Option<String>)> {
    let (models, _) = discover_local_gguf_files(cfg);
    models
        .into_iter()
        .next()
        .map(|m| (m.path, m.companion_mmproj))
}

pub fn get_model_download_status() -> QwenModelDownloadStatus {
    model_download_status_slot()
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default()
}

fn set_and_emit_model_download_status(app: &AppHandle, status: QwenModelDownloadStatus) {
    if let Ok(mut guard) = model_download_status_slot().lock() {
        *guard = status.clone();
    }
    let _ = app.emit(MODEL_DOWNLOAD_EVENT, &status);
}

pub fn cancel_model_download() -> Result<(), String> {
    if let Ok(guard) = model_download_cancel_slot().lock() {
        if let Some(flag) = guard.as_ref() {
            flag.store(true, Ordering::SeqCst);
        }
    }
    Ok(())
}

pub fn list_local_models() -> Result<QwenLocalModelsOverview, String> {
    let cfg = load_config();
    let managed_dir = qwen_models_dir()?;
    let (models, mmproj_files) = discover_local_gguf_files(&cfg);
    let hw = detect_hardware();

    let rec_id = if hw.ram_gib >= 24.0 || hw.vram_gib >= 10.0 {
        "qwen3-14b-q4"
    } else if hw.ram_gib >= 14.0 || hw.vram_gib >= 6.0 {
        "qwen3-8b-q4"
    } else {
        "qwen3-4b-q4"
    };

    let presets = QUICK_MODEL_PRESETS
        .iter()
        .map(|p| {
            let expected = managed_dir.join(p.file_name);
            let installed_path = if expected.is_file() {
                Some(expected.to_string_lossy().to_string())
            } else {
                models
                    .iter()
                    .find(|m| m.file_name.eq_ignore_ascii_case(p.file_name))
                    .map(|m| m.path.clone())
            };
            QwenQuickModelPreset {
                id: p.id.to_string(),
                label: p.label.to_string(),
                badge: p.badge.to_string(),
                description: p.description.to_string(),
                file_name: p.file_name.to_string(),
                approx_size: p.approx_size.to_string(),
                min_ram_gib: p.min_ram_gib,
                recommended: p.id == rec_id,
                installed: installed_path.is_some(),
                installed_path,
            }
        })
        .collect();

    Ok(QwenLocalModelsOverview {
        active_model_path: cfg.model_path,
        active_mmproj_path: cfg.mmproj_path,
        managed_models_dir: managed_dir.to_string_lossy().to_string(),
        models,
        mmproj_files,
        presets,
        download_status: get_model_download_status(),
    })
}

pub async fn download_gguf_model(
    app: AppHandle,
    preset_id: String,
) -> Result<QwenModelDownloadStatus, String> {
    let spec = QUICK_MODEL_PRESETS
        .iter()
        .find(|p| p.id.eq_ignore_ascii_case(preset_id.trim()))
        .ok_or_else(|| format!("Không tìm thấy gói model Qwen: {}", preset_id))?;

    {
        let current = get_model_download_status();
        if current.phase == "downloading" {
            return Err("Đang có một tiến trình tải tệp model .gguf khác đang chạy.".to_string());
        }
    }

    let cancel_flag = Arc::new(AtomicBool::new(false));
    if let Ok(mut guard) = model_download_cancel_slot().lock() {
        *guard = Some(cancel_flag.clone());
    }

    let models_dir = qwen_models_dir()?;
    let final_path = models_dir.join(spec.file_name);
    let tmp_path = models_dir.join(format!("{}.part", spec.file_name));

    let clear_cancel = || {
        if let Ok(mut guard) = model_download_cancel_slot().lock() {
            *guard = None;
        }
    };

    set_and_emit_model_download_status(
        &app,
        QwenModelDownloadStatus {
            phase: "downloading".to_string(),
            preset_id: Some(spec.id.to_string()),
            file_name: Some(spec.file_name.to_string()),
            message: format!("Đang kết nối HuggingFace để tải {}...", spec.label),
            ..Default::default()
        },
    );

    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(25))
        .timeout(std::time::Duration::from_secs(7200))
        .user_agent("AMD-Plus-Qwen-ModelDownloader/2.0")
        .build()
        .map_err(|e| {
            clear_cancel();
            format!("Không khởi tạo được HTTP client: {}", e)
        })?;

    let resp = match client.get(spec.download_url).send().await {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => {
            let msg = format!("Tải {} thất bại (HTTP {}).", spec.file_name, r.status());
            set_and_emit_model_download_status(
                &app,
                QwenModelDownloadStatus {
                    phase: "error".to_string(),
                    preset_id: Some(spec.id.to_string()),
                    file_name: Some(spec.file_name.to_string()),
                    message: msg.clone(),
                    error: Some(msg.clone()),
                    ..Default::default()
                },
            );
            clear_cancel();
            return Err(msg);
        }
        Err(e) => {
            let msg = format!("Lỗi mạng khi tải {}: {}", spec.file_name, e);
            set_and_emit_model_download_status(
                &app,
                QwenModelDownloadStatus {
                    phase: "error".to_string(),
                    preset_id: Some(spec.id.to_string()),
                    file_name: Some(spec.file_name.to_string()),
                    message: msg.clone(),
                    error: Some(msg.clone()),
                    ..Default::default()
                },
            );
            clear_cancel();
            return Err(msg);
        }
    };

    let total_bytes = resp.content_length();
    let mut out_file = std::fs::File::create(&tmp_path).map_err(|e| {
        clear_cancel();
        format!("Không tạo được tệp tải tạm: {}", e)
    })?;

    let mut received: u64 = 0;
    let mut last_emit = Instant::now() - std::time::Duration::from_secs(1);
    let mut stream = resp.bytes_stream();

    while let Some(chunk_res) = stream.next().await {
        if cancel_flag.load(Ordering::SeqCst) {
            drop(out_file);
            let _ = std::fs::remove_file(&tmp_path);
            clear_cancel();
            let st = QwenModelDownloadStatus {
                phase: "cancelled".to_string(),
                preset_id: Some(spec.id.to_string()),
                file_name: Some(spec.file_name.to_string()),
                message: format!("Đã hủy tải {}.", spec.label),
                ..Default::default()
            };
            set_and_emit_model_download_status(&app, st.clone());
            return Ok(st);
        }

        let chunk = match chunk_res {
            Ok(c) => c,
            Err(e) => {
                drop(out_file);
                let _ = std::fs::remove_file(&tmp_path);
                clear_cancel();
                let msg = format!("Mất kết nối trong lúc tải {}: {}", spec.file_name, e);
                set_and_emit_model_download_status(
                    &app,
                    QwenModelDownloadStatus {
                        phase: "error".to_string(),
                        preset_id: Some(spec.id.to_string()),
                        file_name: Some(spec.file_name.to_string()),
                        received_bytes: received,
                        total_bytes,
                        message: msg.clone(),
                        error: Some(msg.clone()),
                        ..Default::default()
                    },
                );
                return Err(msg);
            }
        };

        if let Err(e) = std::io::Write::write_all(&mut out_file, &chunk) {
            drop(out_file);
            let _ = std::fs::remove_file(&tmp_path);
            clear_cancel();
            let msg = format!("Lỗi ghi đĩa khi tải {}: {}", spec.file_name, e);
            set_and_emit_model_download_status(
                &app,
                QwenModelDownloadStatus {
                    phase: "error".to_string(),
                    preset_id: Some(spec.id.to_string()),
                    file_name: Some(spec.file_name.to_string()),
                    message: msg.clone(),
                    error: Some(msg.clone()),
                    ..Default::default()
                },
            );
            return Err(msg);
        }

        received = received.saturating_add(chunk.len() as u64);
        if last_emit.elapsed() >= std::time::Duration::from_millis(200) {
            last_emit = Instant::now();
            let percent = total_bytes
                .filter(|&t| t > 0)
                .map(|t| ((received as f64 / t as f64) * 100.0).min(100.0))
                .unwrap_or(0.0);
            set_and_emit_model_download_status(
                &app,
                QwenModelDownloadStatus {
                    phase: "downloading".to_string(),
                    preset_id: Some(spec.id.to_string()),
                    file_name: Some(spec.file_name.to_string()),
                    received_bytes: received,
                    total_bytes,
                    percent: (percent * 10.0).round() / 10.0,
                    saved_path: None,
                    message: format!("Đang tải {}...", spec.label),
                    error: None,
                },
            );
        }
    }

    drop(out_file);
    if final_path.exists() {
        let _ = std::fs::remove_file(&final_path);
    }
    std::fs::rename(&tmp_path, &final_path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp_path);
        clear_cancel();
        format!("Không hoàn tất lưu tệp model: {}", e)
    })?;
    clear_cancel();

    // Tự động chọn luôn tệp model vừa tải vào cấu hình Qwen Local
    let saved_str = final_path.to_string_lossy().to_string();
    let mut cfg = load_config();
    cfg.model_path = saved_str.clone();
    let _ = save_config(cfg);

    let done = QwenModelDownloadStatus {
        phase: "completed".to_string(),
        preset_id: Some(spec.id.to_string()),
        file_name: Some(spec.file_name.to_string()),
        received_bytes: received,
        total_bytes: total_bytes.or(Some(received)),
        percent: 100.0,
        saved_path: Some(saved_str),
        message: format!("Đã tải xong {} và tự động chọn làm model mặc định!", spec.label),
        error: None,
    };
    set_and_emit_model_download_status(&app, done.clone());
    Ok(done)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secondary_shard_filter_keeps_only_first_shard() {
        assert!(!is_secondary_gguf_shard("qwen4-35b-q4_k_m-00001-of-00002.gguf"));
        assert!(is_secondary_gguf_shard("qwen4-35b-q4_k_m-00002-of-00002.gguf"));
        assert!(is_secondary_gguf_shard("qwen4-35b-q4_k_m-00003-of-00004.gguf"));
        assert!(!is_secondary_gguf_shard("qwen3-8b-q4_k_m.gguf"));
    }

    #[test]
    fn mmproj_detection_works() {
        assert!(is_mmproj_filename("mmproj-qwen3-vl-f16.gguf"));
        assert!(!is_mmproj_filename("qwen3-8b-q4_k_m.gguf"));
    }
}
