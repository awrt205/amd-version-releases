//! AMD+ Antigravity Engine V2.0.0 — 100% Unified Offline Mod, Context & Plugin Platform.
//! Provides installation detection, safe ASAR patching/repair/uninstallation,
//! CSS & Themes management, JavaScript Plugins & React/RPC scaffolding,
//! 100% offline embedded built-in catalog, live telemetry, and backup/restore.

use base64::Engine;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex, OnceLock};
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::Emitter;

static CACHED_NODE_BIN: OnceLock<Option<String>> = OnceLock::new();
static CACHED_UI_STATE: LazyLock<
    Mutex<
        Option<(
            Instant,
            Option<String>,
            (u128, u64),
            (u128, u64),
            Vec<(u128, u64)>,
            AntigravityUiUpgradeState,
        )>,
    >,
> = LazyLock::new(|| Mutex::new(None));
static BUNDLED_SYNC_HASHES: OnceLock<HashMap<String, [u8; 32]>> = OnceLock::new();
static RUNTIME_SYNC_CACHE: LazyLock<Mutex<Option<(Vec<(PathBuf, u128, u64)>, bool)>>> =
    LazyLock::new(|| Mutex::new(None));
static SETTINGS_WATCHER_STARTED: AtomicBool = AtomicBool::new(false);

const RUNTIME_SYNC_FILES: [&str; 4] = ["main.cjs", "preload.cjs", "overlay.html", "repair.cjs"];
const PETS_SYNC_FILES: [&str; 4] = ["index.js", "plugin.json", "styles/hud.css", "styles/pet.css"];
const MANAGED_SYNC_PLUGINS: [(&str, &[&str]); 5] = [
    ("langpack", &["index.js", "plugin.json", "locales/base.vi.json", "locales/patterns.json"]),
    ("wallpaper-studio", &["index.js", "styles/wallpaper.css"]),
    ("animated-chat-frame", &["index.js", "styles/chat-frame.css"]),
    ("in-built-browser", &["index.js", "styles/browser.css"]),
    ("gemini-app", &["index.js", "plugin.json", "styles/schedules.css"]),
];
const BYOK_SYNC_PLUGINS: [&str; 2] = ["ai-providers", "gemini-api-key"];

pub fn invalidate_state_cache() {
    if let Ok(mut guard) = CACHED_UI_STATE.lock() {
        *guard = None;
    }
    if let Ok(mut guard) = RUNTIME_SYNC_CACHE.lock() {
        *guard = None;
    }
}

fn sha256_bytes(bytes: &[u8]) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let out = hasher.finalize();
    let mut arr = [0u8; 32];
    arr.copy_from_slice(&out);
    arr
}

fn bundled_sync_hashes() -> &'static HashMap<String, [u8; 32]> {
    BUNDLED_SYNC_HASHES.get_or_init(|| {
        let mut map = HashMap::new();
        if let Ok(mut archive) = zip::ZipArchive::new(Cursor::new(BETTERGRAVITY_PATCHER_ZIP)) {
            for fname in RUNTIME_SYNC_FILES {
                let key = format!("runtime/{fname}");
                if let Ok(mut f) = archive.by_name(&key) {
                    let mut buf = Vec::new();
                    if f.read_to_end(&mut buf).is_ok() {
                        map.insert(key, sha256_bytes(&buf));
                    }
                }
            }
        }
        if let Ok(mut archive) = zip::ZipArchive::new(Cursor::new(BETTERGRAVITY_COMMUNITY_ZIP)) {
            let mut community_keys: Vec<String> = Vec::new();
            for rel in PETS_SYNC_FILES {
                community_keys.push(format!("community/plugins/pets/{rel}"));
            }
            for (pid, files) in MANAGED_SYNC_PLUGINS {
                for rel in files {
                    community_keys.push(format!("community/plugins/{pid}/{rel}"));
                }
            }
            for pid in BYOK_SYNC_PLUGINS {
                community_keys.push(format!("community/plugins/{pid}/index.js"));
            }
            for key in community_keys {
                if let Ok(mut f) = archive.by_name(&key) {
                    let mut buf = Vec::new();
                    if f.read_to_end(&mut buf).is_ok() {
                        map.insert(key, sha256_bytes(&buf));
                    }
                }
            }
        }
        map
    })
}

fn antigravity_install_sig(custom_path: Option<&str>) -> Vec<(u128, u64)> {
    let Some(target) = detect_antigravity_install_path(custom_path) else {
        return Vec::new();
    };
    let Some(res_dir) = resolve_resources_dir(&target) else {
        return Vec::new();
    };
    let dst_runtime = res_dir.join(".bettergravity").join("runtime");
    let mut sigs = Vec::with_capacity(6);
    sigs.push(file_sig(&res_dir.join("app.asar")));
    sigs.push(file_sig(&res_dir.join("_app.asar")));
    for fname in RUNTIME_SYNC_FILES {
        sigs.push(file_sig(&dst_runtime.join(fname)));
    }
    sigs
}

/// Chỉ đọc: kiểm tra 4 file runtime và các plugin quản lý đã cài có trùng khớp byte
/// với bản nhúng trong AMD+ hay không (có cache theo mtime + kích thước file).
fn compute_runtime_in_sync(
    res_dir: &Path,
    user_data_dir: &Path,
    settings: &BetterGravitySettings,
) -> bool {
    let expected = bundled_sync_hashes();
    let dst_runtime = res_dir.join(".bettergravity").join("runtime");
    let mut pairs: Vec<(String, PathBuf)> = Vec::new();

    for fname in RUNTIME_SYNC_FILES {
        pairs.push((format!("runtime/{fname}"), dst_runtime.join(fname)));
    }

    let installed_pets_dir = user_data_dir.join("plugins").join("pets");
    if installed_pets_dir.join("index.js").is_file() {
        for rel in PETS_SYNC_FILES {
            pairs.push((
                format!("community/plugins/pets/{rel}"),
                installed_pets_dir.join(rel),
            ));
        }
    }

    for (pid, check_files) in MANAGED_SYNC_PLUGINS {
        let dst_dir = user_data_dir.join("plugins").join(pid);
        if dst_dir.join("index.js").is_file() {
            for rel in check_files {
                pairs.push((format!("community/plugins/{pid}/{rel}"), dst_dir.join(rel)));
            }
        }
    }

    for byok_pid in BYOK_SYNC_PLUGINS {
        let dst_byok = user_data_dir.join("plugins").join(byok_pid);
        let byok_enabled = settings.plugins.enabled.iter().any(|id| id == byok_pid);
        if dst_byok.is_dir() || byok_enabled {
            pairs.push((
                format!("community/plugins/{byok_pid}/index.js"),
                dst_byok.join("index.js"),
            ));
        }
    }

    let sig_vec: Vec<(PathBuf, u128, u64)> = pairs
        .iter()
        .map(|(_, path)| {
            let (mtime, len) = file_sig(path);
            (path.clone(), mtime, len)
        })
        .collect();

    if let Ok(guard) = RUNTIME_SYNC_CACHE.lock() {
        if let Some((cached_sigs, cached_result)) = guard.as_ref() {
            if *cached_sigs == sig_vec {
                return *cached_result;
            }
        }
    }

    let mut in_sync = true;
    for (zip_key, dst_path) in &pairs {
        let Some(expected_hash) = expected.get(zip_key) else {
            continue;
        };
        let Ok(dst_bytes) = fs::read(dst_path) else {
            in_sync = false;
            break;
        };
        if sha256_bytes(&dst_bytes) != *expected_hash {
            in_sync = false;
            break;
        }
    }

    if let Ok(mut guard) = RUNTIME_SYNC_CACHE.lock() {
        *guard = Some((sig_vec, in_sync));
    }

    in_sync
}

fn file_sig(path: &Path) -> (u128, u64) {
    match fs::metadata(path) {
        Ok(m) => {
            let mtime = m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            (mtime, m.len())
        }
        Err(_) => (0, 0),
    }
}

fn write_file_atomic(path: &Path, content: &[u8]) -> Result<(), std::io::Error> {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let tmp = path.with_extension("amd.tmp");
    if fs::write(&tmp, content).is_ok() {
        if fs::rename(&tmp, path).is_ok() {
            return Ok(());
        }
        let _ = fs::remove_file(&tmp);
    }
    fs::write(path, content)
}

const BETTERGRAVITY_PATCHER_ZIP: &[u8] =
    include_bytes!("../../resources/bettergravity-patcher.zip");
const BETTERGRAVITY_COMMUNITY_ZIP: &[u8] =
    include_bytes!("../../resources/bettergravity-community.zip");
const BETTERGRAVITY_CATALOG_JSON: &str =
    include_str!("../../resources/bettergravity-catalog.json");
const BUNDLED_RUNTIME_VERSION: &str = "2.0.0";
const BUNDLED_ARCHIVE_REV: &str = "2.0.0-r4-multi-api-groq-byok";

static PATCHER_ARCHIVE_REVISION_TAG: OnceLock<String> = OnceLock::new();
static COMMUNITY_ARCHIVE_REVISION_TAG: OnceLock<String> = OnceLock::new();

fn archive_revision_tag(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = format!("{:x}", hasher.finalize());
    format!("{}-{}", BUNDLED_ARCHIVE_REV, &digest[..16])
}

fn patcher_archive_revision_tag() -> &'static str {
    PATCHER_ARCHIVE_REVISION_TAG
        .get_or_init(|| archive_revision_tag(BETTERGRAVITY_PATCHER_ZIP))
        .as_str()
}

fn community_archive_revision_tag() -> &'static str {
    COMMUNITY_ARCHIVE_REVISION_TAG
        .get_or_init(|| archive_revision_tag(BETTERGRAVITY_COMMUNITY_ZIP))
        .as_str()
}

fn model_quota_eq(
    a: &crate::models::quota::ModelQuota,
    b: &crate::models::quota::ModelQuota,
) -> bool {
    let crate::models::quota::ModelQuota {
        name,
        display_name,
        percentage,
        reset_time,
        summary_exhausted,
    } = a;
    name == &b.name
        && display_name == &b.display_name
        && *percentage == b.percentage
        && reset_time == &b.reset_time
        && *summary_exhausted == b.summary_exhausted
}

fn credit_info_eq(a: &crate::models::quota::CreditInfo, b: &crate::models::quota::CreditInfo) -> bool {
    let crate::models::quota::CreditInfo {
        credit_type,
        credit_amount,
        minimum_credit_amount_for_usage,
    } = a;
    credit_type == &b.credit_type
        && credit_amount == &b.credit_amount
        && minimum_credit_amount_for_usage == &b.minimum_credit_amount_for_usage
}

fn quota_summary_window_eq(
    a: &crate::models::quota::QuotaSummaryWindow,
    b: &crate::models::quota::QuotaSummaryWindow,
) -> bool {
    let crate::models::quota::QuotaSummaryWindow {
        id,
        period,
        percentage,
        reset_time,
        summary_exhausted,
    } = a;
    id == &b.id
        && period == &b.period
        && *percentage == b.percentage
        && reset_time == &b.reset_time
        && *summary_exhausted == b.summary_exhausted
}

fn quota_summary_group_eq(
    a: &crate::models::quota::QuotaSummaryGroup,
    b: &crate::models::quota::QuotaSummaryGroup,
) -> bool {
    let crate::models::quota::QuotaSummaryGroup {
        id,
        name,
        models,
        windows,
    } = a;
    id == &b.id
        && name == &b.name
        && models == &b.models
        && windows.len() == b.windows.len()
        && windows
            .iter()
            .zip(b.windows.iter())
            .all(|(lhs, rhs)| quota_summary_window_eq(lhs, rhs))
}

/// Compares semantic `QuotaData` fields while ignoring pure wall-clock refresh timestamps
/// (`last_updated`, `quota_summary_updated_at`). Destructures every field so the compiler
/// catches future additions to `QuotaData`.
fn quota_content_unchanged(
    prev: &crate::models::quota::QuotaData,
    next: &crate::models::quota::QuotaData,
) -> bool {
    let crate::models::quota::QuotaData {
        models,
        last_updated: _,
        queried_with_agy,
        quota_data_stale,
        quota_summary_stale,
        quota_summary_updated_at: _,
        quota_summary_groups,
        is_forbidden,
        subscription_tier,
        credits,
        tier_id,
        is_gcp_tos,
        project_id,
    } = prev;

    let groups_equal = match (quota_summary_groups, &next.quota_summary_groups) {
        (Some(lhs), Some(rhs)) => {
            lhs.len() == rhs.len()
                && lhs
                    .iter()
                    .zip(rhs.iter())
                    .all(|(a, b)| quota_summary_group_eq(a, b))
        }
        (None, None) => true,
        _ => false,
    };

    models.len() == next.models.len()
        && models
            .iter()
            .zip(next.models.iter())
            .all(|(a, b)| model_quota_eq(a, b))
        && *queried_with_agy == next.queried_with_agy
        && *quota_data_stale == next.quota_data_stale
        && *quota_summary_stale == next.quota_summary_stale
        && groups_equal
        && *is_forbidden == next.is_forbidden
        && subscription_tier == &next.subscription_tier
        && credits.len() == next.credits.len()
        && credits
            .iter()
            .zip(next.credits.iter())
            .all(|(a, b)| credit_info_eq(a, b))
        && tier_id == &next.tier_id
        && *is_gcp_tos == next.is_gcp_tos
        && project_id == &next.project_id
}
const AMD_UNIFIED_MAIN_MARKER: &str = "/*__AMD_UNIFIED_RUNTIME_1_0_7__*/";
const AMD_UNIFIED_PETS_MARKER: &str = "/*__AMD_UNIFIED_PETS_1_7_0__*/";
const AMD_UNIFIED_LANGPACK_MARKER: &str = "/*__AMD_UNIFIED_LANGPACK_1_0_0__*/";
const AMD_UNIFIED_WALLPAPER_MARKER: &str = "/*__AMD_UNIFIED_WALLPAPER_1_2_0__*/";
const AMD_UNIFIED_CHAT_FRAME_MARKER: &str = "/*__AMD_UNIFIED_CHAT_FRAME_1_4_1__*/";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BetterGravityThemesSettings {
    pub enabled: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BetterGravityPluginsSettings {
    pub developer_mode: bool,
    pub enabled: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BetterGravitySettings {
    pub schema_version: u32,
    pub themes: BetterGravityThemesSettings,
    pub plugins: BetterGravityPluginsSettings,
    pub reapply_after_host_update: bool,
}

impl Default for BetterGravitySettings {
    fn default() -> Self {
        Self {
            schema_version: 1,
            themes: BetterGravityThemesSettings {
                enabled: Vec::new(),
            },
            plugins: BetterGravityPluginsSettings {
                developer_mode: true,
                enabled: Vec::new(),
            },
            reapply_after_host_update: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledThemeInfo {
    pub id: String,
    pub name: String,
    pub description: String,
    pub author: String,
    pub version: String,
    pub source: String,
    pub is_folder: bool,
    pub enabled: bool,
    pub path: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledPluginInfo {
    pub id: String,
    pub name: String,
    pub description: String,
    pub author: String,
    pub version: String,
    pub main_file: String,
    pub styles_file: Option<String>,
    pub has_patches: bool,
    pub patches_count: usize,
    pub enabled: bool,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityFileEntry {
    pub path: String,
    pub sha256: String,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityCatalogItem {
    pub kind: String, // "plugin" | "theme"
    pub id: String,
    pub name: String,
    pub description: String,
    pub author: String,
    pub version: String,
    pub files: Vec<CommunityFileEntry>,
    pub total_size: u64,
    pub installed: bool,
    pub enabled: bool,
    pub category_vi: String,
    pub summary_vi: String,
    pub requires_developer_mode: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupItemInfo {
    pub id: String,
    pub kind: String, // "asar" | "snapshot"
    pub label: String,
    pub path: String,
    pub size_bytes: u64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AntigravityInstallInspection {
    pub detected_path: Option<String>,
    pub valid: bool,
    pub is_ide_not_desktop: bool,
    pub patch_status: String, // "not_found" | "ide_unsupported" | "stock" | "patched" | "needs_repair"
    pub host_version: Option<String>,
    pub installed_runtime_version: Option<String>,
    pub bundled_runtime_version: String,
    pub has_app_asar: bool,
    pub has_original_backup: bool,
    pub has_guardian_script: bool,
    pub node_available: bool,
    pub node_path: Option<String>,
    pub warning_message: Option<String>,
    #[serde(default)]
    pub runtime_in_sync: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PetRecordInfo {
    pub id: String,
    pub display_name: String,
    pub description: String,
    pub is_default: bool,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperItemInfo {
    pub file_name: String,
    pub full_path: String,
    pub mime_type: String,
    pub size_bytes: u64,
    pub is_animated: bool,
    pub is_video: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AntigravityUiUpgradeState {
    pub inspection: AntigravityInstallInspection,
    pub user_data_dir: String,
    pub themes_dir: String,
    pub plugins_dir: String,
    pub pets_dir: String,
    pub settings: BetterGravitySettings,
    pub plugin_storage: serde_json::Value,
    pub themes: Vec<InstalledThemeInfo>,
    pub plugins: Vec<InstalledPluginInfo>,
    pub installed_pets: Vec<PetRecordInfo>,
    pub wallpapers: Vec<WallpaperItemInfo>,
    pub legacy_langpack_detected: bool,
    pub community_items: Vec<CommunityCatalogItem>,
    pub backups: Vec<BackupItemInfo>,
    pub catalog_generated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatcherActionResult {
    pub ok: bool,
    pub action: String,
    pub message: String,
    pub stdout: String,
    pub stderr: String,
    pub state: AntigravityUiUpgradeState,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginSourceFiles {
    pub id: String,
    pub manifest_json: String,
    pub script_js: String,
    pub styles_css: String,
    pub main_file: String,
    pub styles_file: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpstreamReleaseInfo {
    pub current_bundled_version: String,
    pub installed_runtime_version: Option<String>,
    pub latest_tag: String,
    pub published_at: Option<String>,
    pub html_url: String,
    pub release_notes: String,
    pub update_available: bool,
}

fn validate_safe_id(value: &str) -> Result<(), String> {
    let trimmed = value.trim();
    if trimmed.is_empty()
        || trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.starts_with('.')
    {
        return Err(format!("Tên định danh không hợp lệ: `{value}`"));
    }
    Ok(())
}

fn bettergravity_user_data_dir() -> Result<PathBuf, String> {
    let base = dirs::config_dir()
        .ok_or_else(|| "Không xác định được thư mục AppData của người dùng.".to_string())?;
    let root = base.join("BetterGravity");
    let _ = fs::create_dir_all(root.join("themes"));
    let _ = fs::create_dir_all(root.join("plugins"));
    let _ = fs::create_dir_all(root.join("pets"));
    let _ = fs::create_dir_all(root.join("amd-backups"));
    Ok(root)
}

fn find_node_executable() -> Option<String> {
    CACHED_NODE_BIN
        .get_or_init(find_node_executable_uncached)
        .clone()
}

fn find_node_executable_uncached() -> Option<String> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    #[cfg(target_os = "windows")]
    {
        candidates.push(PathBuf::from("node.exe"));
        candidates.push(PathBuf::from("node"));
        if let Ok(pf) = std::env::var("ProgramFiles") {
            candidates.push(PathBuf::from(&pf).join("nodejs").join("node.exe"));
        }
        if let Ok(pf86) = std::env::var("ProgramFiles(x86)") {
            candidates.push(PathBuf::from(&pf86).join("nodejs").join("node.exe"));
        }
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            candidates.push(
                PathBuf::from(&local)
                    .join("Programs")
                    .join("nodejs")
                    .join("node.exe"),
            );
            candidates.push(PathBuf::from(&local).join("volta").join("bin").join("node.exe"));
        }
        if let Ok(nvm) = std::env::var("NVM_SYMLINK") {
            candidates.push(PathBuf::from(nvm).join("node.exe"));
        }
        if let Ok(home) = std::env::var("USERPROFILE") {
            candidates.push(
                PathBuf::from(home)
                    .join("scoop")
                    .join("apps")
                    .join("nodejs")
                    .join("current")
                    .join("node.exe"),
            );
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        candidates.push(PathBuf::from("node"));
        candidates.push(PathBuf::from("/usr/local/bin/node"));
        candidates.push(PathBuf::from("/opt/homebrew/bin/node"));
        candidates.push(PathBuf::from("/usr/bin/node"));
    }

    for cand in candidates {
        let mut cmd = Command::new(&cand);
        cmd.arg("--version");
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        if let Ok(out) = cmd.output() {
            if out.status.success() {
                return Some(cand.to_string_lossy().to_string());
            }
        }
    }
    None
}

fn ensure_extracted_patcher(user_data_dir: &Path) -> Result<PathBuf, String> {
    let patcher_dir = user_data_dir.join(".amd-patcher");
    let marker_file = patcher_dir.join(".amd_version");
    let expected_rev = patcher_archive_revision_tag();
    let needs_extract = !patcher_dir.join("patcher-cli.cjs").is_file()
        || !patcher_dir.join("runtime").join("main.cjs").is_file()
        || fs::read_to_string(&marker_file)
            .map(|s| s.trim() != expected_rev)
            .unwrap_or(true);

    if needs_extract {
        fs::create_dir_all(&patcher_dir)
            .map_err(|e| format!("Không tạo được thư mục patcher: {e}"))?;
        let reader = Cursor::new(BETTERGRAVITY_PATCHER_ZIP);
        let mut archive = zip::ZipArchive::new(reader)
            .map_err(|e| format!("Không mở được gói BetterGravity Patcher: {e}"))?;
        for idx in 0..archive.len() {
            let mut file = archive
                .by_index(idx)
                .map_err(|e| format!("Lỗi đọc mục patcher: {e}"))?;
            let norm = file.name().replace('\\', "/");
            if norm.is_empty() || norm.contains("..") {
                continue;
            }
            let target = patcher_dir.join(&norm);
            if file.is_dir() || norm.ends_with('/') {
                fs::create_dir_all(&target).ok();
                continue;
            }
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent).ok();
            }
            let mut buf = Vec::new();
            file.read_to_end(&mut buf)
                .map_err(|e| format!("Lỗi giải nén {norm}: {e}"))?;
            fs::write(&target, &buf)
                .map_err(|e| format!("Không ghi được {}: {e}", target.display()))?;
        }
        let _ = fs::write(&marker_file, &expected_rev);
    }

    Ok(patcher_dir)
}

fn resolve_resources_dir(target: &Path) -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        let mac_res = target.join("Contents").join("Resources");
        if mac_res.is_dir() {
            return Some(mac_res);
        }
    }
    let res = target.join("resources");
    if res.is_dir() {
        return Some(res);
    }
    if target
        .file_name()
        .and_then(|s| s.to_str())
        .is_some_and(|n| n.eq_ignore_ascii_case("resources"))
        && target.is_dir()
    {
        return Some(target.to_path_buf());
    }
    None
}

fn is_ide_install(target: &Path) -> bool {
    #[cfg(target_os = "windows")]
    {
        let has_ide_exe = target.join("Antigravity IDE.exe").is_file();
        let has_desktop_exe = target.join("Antigravity.exe").is_file();
        if has_ide_exe && !has_desktop_exe {
            return true;
        }
        if target
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.to_ascii_lowercase().contains("antigravity ide"))
        {
            return true;
        }
    }
    if let Some(res) = resolve_resources_dir(target) {
        // VS Code / Antigravity IDE ships resources/app/product.json without Electron app.asar
        if res.join("app").join("product.json").is_file() && !res.join("app.asar").is_file() {
            return true;
        }
    }
    false
}

fn detect_antigravity_candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    #[cfg(target_os = "windows")]
    {
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            out.push(PathBuf::from(&local).join("Programs").join("Antigravity"));
            out.push(PathBuf::from(&local).join("Antigravity"));
            out.push(
                PathBuf::from(&local)
                    .join("Programs")
                    .join("Google Antigravity"),
            );
        }
        if let Ok(pf) = std::env::var("ProgramFiles") {
            out.push(PathBuf::from(&pf).join("Antigravity"));
            out.push(PathBuf::from(&pf).join("Google Antigravity"));
        }
        if let Ok(pf86) = std::env::var("ProgramFiles(x86)") {
            out.push(PathBuf::from(&pf86).join("Antigravity"));
        }
    }
    #[cfg(target_os = "macos")]
    {
        out.push(PathBuf::from("/Applications/Antigravity.app"));
        if let Some(home) = dirs::home_dir() {
            out.push(home.join("Applications").join("Antigravity.app"));
        }
    }
    #[cfg(target_os = "linux")]
    {
        out.push(PathBuf::from("/opt/Antigravity"));
        out.push(PathBuf::from("/usr/lib/antigravity"));
        out.push(PathBuf::from("/usr/share/antigravity"));
    }
    out
}

fn detect_antigravity_install_path(custom_path: Option<&str>) -> Option<PathBuf> {
    if let Some(raw) = custom_path.map(str::trim).filter(|s| !s.is_empty()) {
        let p = PathBuf::from(raw);
        if p.exists() {
            return Some(p);
        }
    }

    // Check saved custom path inside BetterGravity/amd-target.txt if any
    if let Ok(ud) = bettergravity_user_data_dir() {
        if let Ok(saved) = fs::read_to_string(ud.join("amd-target.txt")) {
            let trimmed = saved.trim();
            if !trimmed.is_empty() && Path::new(trimmed).exists() {
                return Some(PathBuf::from(trimmed));
            }
        }
    }

    // Check desktop candidates first (prefer real standalone desktop over IDE)
    let mut ide_fallback: Option<PathBuf> = None;
    for cand in detect_antigravity_candidates() {
        if !cand.exists() {
            continue;
        }
        if is_ide_install(&cand) {
            if ide_fallback.is_none() {
                ide_fallback = Some(cand);
            }
            continue;
        }
        if let Some(res) = resolve_resources_dir(&cand) {
            if res.join("app.asar").is_file() || res.join("_app.asar").is_file() {
                return Some(cand);
            }
        }
    }

    // Also try node patcher-cli.cjs detect if available
    if let (Ok(ud), Some(node_bin)) = (bettergravity_user_data_dir(), find_node_executable()) {
        if let Ok(patcher_dir) = ensure_extracted_patcher(&ud) {
            let mut cmd = Command::new(node_bin);
            cmd.arg(patcher_dir.join("patcher-cli.cjs")).arg("detect");
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x0800_0000);
            }
            if let Ok(output) = cmd.output() {
                if output.status.success() {
                    if let Ok(val) = serde_json::from_slice::<serde_json::Value>(&output.stdout) {
                        if let Some(path_str) = val
                            .get("selected")
                            .or_else(|| val.get("path"))
                            .and_then(|v| v.as_str())
                        {
                            let p = PathBuf::from(path_str);
                            if p.exists() {
                                return Some(p);
                            }
                        }
                        if let Some(arr) = val.get("candidates").and_then(|v| v.as_array()) {
                            for item in arr {
                                if let Some(p_str) = item
                                    .get("path")
                                    .or_else(|| item.as_str().map(|_| item))
                                    .and_then(|v| v.as_str())
                                {
                                    let p = PathBuf::from(p_str);
                                    if p.exists() {
                                        return Some(p);
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    ide_fallback
}

fn find_antigravity_electron_runner(target: Option<&Path>) -> Option<PathBuf> {
    let target = target?;
    let mut candidates = Vec::new();
    if target.is_file() {
        candidates.push(target.to_path_buf());
    } else if target.is_dir() {
        #[cfg(target_os = "windows")]
        {
            candidates.push(target.join("Antigravity.exe"));
        }
        #[cfg(target_os = "macos")]
        {
            candidates.push(target.join("Contents").join("MacOS").join("Antigravity"));
            candidates.push(target.join("Contents").join("MacOS").join("Electron"));
        }
        #[cfg(target_os = "linux")]
        {
            candidates.push(target.join("antigravity"));
            candidates.push(target.join("Antigravity"));
        }
    }
    candidates.into_iter().find(|p| p.is_file())
}

/// Resolves a JavaScript runtime for `patcher-cli.cjs`:
/// 1) System `node` if installed;
/// 2) Embedded Electron runtime of Antigravity Desktop itself via `ELECTRON_RUN_AS_NODE=1`
///    so users never have to install Node.js externally.
fn resolve_js_runner_for_target(target: Option<&Path>) -> Option<(String, bool)> {
    if let Some(node) = find_node_executable() {
        return Some((node, false));
    }
    let electron = find_antigravity_electron_runner(target)?;
    Some((electron.to_string_lossy().to_string(), true))
}

fn inspect_installation(custom_path: Option<&str>) -> AntigravityInstallInspection {
    let target_opt = detect_antigravity_install_path(custom_path);
    let runner = resolve_js_runner_for_target(target_opt.as_deref());
    let node_path = runner.as_ref().map(|(p, _)| p.clone());
    let node_available = runner.is_some();

    let Some(target) = target_opt else {
        return AntigravityInstallInspection {
            detected_path: None,
            valid: false,
            is_ide_not_desktop: false,
            patch_status: "not_found".to_string(),
            host_version: None,
            installed_runtime_version: None,
            bundled_runtime_version: BUNDLED_RUNTIME_VERSION.to_string(),
            has_app_asar: false,
            has_original_backup: false,
            has_guardian_script: false,
            node_available,
            node_path,
            warning_message: Some(
                "Chưa tự động phát hiện Google Antigravity 2.0 Desktop. Hãy chọn thủ công thư mục cài đặt Antigravity (chứa Antigravity.exe và resources/app.asar)."
                    .to_string(),
            ),
            runtime_in_sync: false,
        };
    };

    let target_str = target.to_string_lossy().to_string();
    if is_ide_install(&target) {
        return AntigravityInstallInspection {
            detected_path: Some(target_str),
            valid: false,
            is_ide_not_desktop: true,
            patch_status: "ide_unsupported".to_string(),
            host_version: None,
            installed_runtime_version: None,
            bundled_runtime_version: BUNDLED_RUNTIME_VERSION.to_string(),
            has_app_asar: false,
            has_original_backup: false,
            has_guardian_script: false,
            node_available,
            node_path,
            warning_message: Some(
                "Thư mục này là Antigravity IDE (nhánh VS Code), không phải ứng dụng Antigravity 2.0 Desktop độc lập. BetterGravity chỉ hỗ trợ Google Antigravity 2.0 Desktop (chứa Antigravity.exe và resources/app.asar)."
                    .to_string(),
            ),
            runtime_in_sync: false,
        };
    }

    let Some(res_dir) = resolve_resources_dir(&target) else {
        return AntigravityInstallInspection {
            detected_path: Some(target_str),
            valid: false,
            is_ide_not_desktop: false,
            patch_status: "not_found".to_string(),
            host_version: None,
            installed_runtime_version: None,
            bundled_runtime_version: BUNDLED_RUNTIME_VERSION.to_string(),
            has_app_asar: false,
            has_original_backup: false,
            has_guardian_script: false,
            node_available,
            node_path,
            warning_message: Some(
                "Không tìm thấy thư mục `resources` bên trong đường dẫn Antigravity đã chọn."
                    .to_string(),
            ),
            runtime_in_sync: false,
        };
    };

    let has_app_asar = res_dir.join("app.asar").is_file();
    let has_original_backup = res_dir.join("_app.asar").is_file();
    let bg_dir = res_dir.join(".bettergravity");
    let runtime_main = bg_dir.join("runtime").join("main.cjs");
    let has_guardian_script = bg_dir.join("runtime").join("repair.cjs").is_file();

    let mut installed_runtime_version: Option<String> = None;
    let mut host_version: Option<String> = None;

    // Try reading manifest / marker inside .bettergravity or inspecting via patcher-cli
    for meta_candidate in [
        bg_dir.join("install.json"),
        bg_dir.join("marker.json"),
        bg_dir.join("manifest.json"),
        bg_dir.join("runtime").join("manifest.json"),
    ] {
        if let Ok(raw) = fs::read_to_string(&meta_candidate) {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                if installed_runtime_version.is_none() {
                    installed_runtime_version = v
                        .get("version")
                        .or_else(|| v.get("runtimeVersion"))
                        .and_then(|s| s.as_str())
                        .map(|s| s.to_string());
                }
                if host_version.is_none() {
                    host_version = v
                        .get("hostVersion")
                        .and_then(|s| s.as_str())
                        .map(|s| s.to_string());
                }
            }
        }
    }

    let has_amd_unified_marker = fs::read(&runtime_main)
        .ok()
        .map(|bytes| {
            let head = &bytes[..bytes.len().min(256)];
            String::from_utf8_lossy(head).contains(AMD_UNIFIED_MAIN_MARKER)
        })
        .unwrap_or(false);

    if has_amd_unified_marker {
        installed_runtime_version = Some(BUNDLED_RUNTIME_VERSION.to_string());
    }

    // Check if app.asar contains BetterGravity bootstrap marker (chỉ đọc tối đa 32 KB đầu, tránh nạp cả 50-200 MB vào RAM)
    let app_asar_has_bootstrap = fs::File::open(res_dir.join("app.asar"))
        .ok()
        .and_then(|file| {
            let mut head = Vec::with_capacity(32_768);
            file.take(32_768).read_to_end(&mut head).ok()?;
            let text = String::from_utf8_lossy(&head);
            Some(text.contains("bettergravity") || text.contains("BetterGravity"))
        })
        .unwrap_or(false);

    let patch_status = if !has_app_asar {
        "not_found"
    } else if app_asar_has_bootstrap && has_original_backup && runtime_main.is_file() {
        "patched"
    } else if has_original_backup || runtime_main.is_file() {
        "needs_repair"
    } else {
        "stock"
    };

    let runtime_in_sync = if patch_status == "patched" {
        if let Ok(user_data_dir) = bettergravity_user_data_dir() {
            let settings = read_settings(&user_data_dir);
            compute_runtime_in_sync(&res_dir, &user_data_dir, &settings)
        } else {
            false
        }
    } else {
        false
    };

    let warning_message = if !node_available {
        Some(
            "Không tìm thấy runtime thực thi cho trình vá ASAR. Hãy chọn đúng thư mục Google Antigravity 2.0 Desktop (chứa Antigravity.exe)."
                .to_string(),
        )
    } else if patch_status == "needs_repair" {
        Some(
            "Phát hiện Antigravity vừa tự cập nhật hoặc bản vá chưa đồng bộ. Nhấn 'Cập nhật / Vá lại' để khôi phục AMD+ Antigravity Engine V2.0.0."
                .to_string(),
        )
    } else {
        None
    };

    AntigravityInstallInspection {
        detected_path: Some(target_str),
        valid: has_app_asar,
        is_ide_not_desktop: false,
        patch_status: patch_status.to_string(),
        host_version,
        installed_runtime_version: installed_runtime_version.or_else(|| {
            if patch_status == "patched" {
                Some(if has_amd_unified_marker {
                    BUNDLED_RUNTIME_VERSION.to_string()
                } else {
                    "3.0.0".to_string()
                })
            } else {
                None
            }
        }),
        bundled_runtime_version: BUNDLED_RUNTIME_VERSION.to_string(),
        has_app_asar,
        has_original_backup,
        has_guardian_script,
        node_available,
        node_path,
        warning_message,
        runtime_in_sync,
    }
}

/// Bắt buộc AMD+ Engine đã được kích hoạt (đã vá) trước khi bật tính năng phụ thuộc Engine.
pub fn ensure_engine_activated(custom_path: Option<&str>) -> Result<(), String> {
    let inspection = inspect_installation(custom_path);
    match inspection.patch_status.as_str() {
        "patched" => Ok(()),
        "needs_repair" => Err(
            "AMD+ Engine cần được vá lại sau khi Antigravity cập nhật. Hãy bấm \"Cập nhật / Vá lại Engine\" trước khi bật tính năng này."
                .to_string(),
        ),
        _ => Err(
            "Chức năng này yêu cầu kích hoạt AMD+ Engine. Hãy bấm \"Kích hoạt AMD+ Engine\" trước khi sử dụng."
                .to_string(),
        ),
    }
}

/// `true` nếu danh sách mới bật thêm theme/plugin chưa được bật (tắt bớt thì không cần Engine).
pub fn enables_new_items(themes: Option<&[String]>, plugins: Option<&[String]>) -> bool {
    let Ok(user_data_dir) = bettergravity_user_data_dir() else {
        return false;
    };
    let settings = read_settings(&user_data_dir);
    let theme_key = |id: &str| id.trim_end_matches(".css").to_string();
    let enabled_themes: Vec<String> = settings.themes.enabled.iter().map(|id| theme_key(id)).collect();
    let new_theme = themes.is_some_and(|list| {
        list.iter().any(|id| !enabled_themes.contains(&theme_key(id)))
    });
    let new_plugin = plugins.is_some_and(|list| {
        list.iter().any(|id| !settings.plugins.enabled.iter().any(|enabled| enabled == id))
    });
    new_theme || new_plugin
}

fn read_settings(user_data_dir: &Path) -> BetterGravitySettings {
    let file = user_data_dir.join("settings.json");
    let Ok(raw) = fs::read_to_string(&file) else {
        return BetterGravitySettings::default();
    };
    let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return BetterGravitySettings::default();
    };
    let themes_enabled = val
        .get("themes")
        .and_then(|t| t.get("enabled"))
        .and_then(|a| a.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let plugins_obj = val.get("plugins");
    let dev_mode = plugins_obj
        .and_then(|p| p.get("developerMode"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let plugins_enabled = plugins_obj
        .and_then(|p| p.get("enabled"))
        .and_then(|a| a.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let reapply = val
        .get("reapplyAfterHostUpdate")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);

    BetterGravitySettings {
        schema_version: 1,
        themes: BetterGravityThemesSettings {
            enabled: dedup_strings(themes_enabled),
        },
        plugins: BetterGravityPluginsSettings {
            developer_mode: dev_mode,
            enabled: dedup_strings(plugins_enabled),
        },
        reapply_after_host_update: reapply,
    }
}

fn dedup_strings(list: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in list {
        if seen.insert(item.clone()) {
            out.push(item);
        }
    }
    out
}

fn write_settings(user_data_dir: &Path, settings: &BetterGravitySettings) -> Result<(), String> {
    fs::create_dir_all(user_data_dir)
        .map_err(|e| format!("Không tạo được thư mục cấu hình BetterGravity: {e}"))?;
    let file = user_data_dir.join("settings.json");
    let pretty = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("Lỗi tuần tự hóa settings.json: {e}"))?;
    write_file_atomic(&file, format!("{pretty}\n").as_bytes())
        .map_err(|e| format!("Không ghi được settings.json: {e}"))?;
    invalidate_state_cache();
    Ok(())
}

fn read_storage(user_data_dir: &Path) -> serde_json::Value {
    let file = user_data_dir.join("storage.json");
    let mut val = fs::read_to_string(&file)
        .ok()
        .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
        .filter(|v| v.is_object())
        .unwrap_or_else(|| serde_json::json!({}));

    // Chuẩn hóa locale cũ khác "vi"/"en" (vd: zh-CN, ja...) về "vi" khi đọc (không đổi tên khóa)
    if let Some(lp) = val.get_mut("langpack").and_then(|v| v.as_object_mut()) {
        for key in ["locale", "setting:locale"] {
            if let Some(cur) = lp.get(key).and_then(|v| v.as_str()) {
                let trimmed = cur.trim();
                if trimmed != "vi" && trimmed != "en" {
                    lp.insert(key.to_string(), serde_json::json!("vi"));
                }
            }
        }
    }
    val
}

fn write_storage(user_data_dir: &Path, value: &serde_json::Value) -> Result<(), String> {
    fs::create_dir_all(user_data_dir)
        .map_err(|e| format!("Không tạo được thư mục BetterGravity: {e}"))?;
    let file = user_data_dir.join("storage.json");
    let pretty = serde_json::to_string_pretty(value)
        .map_err(|e| format!("Lỗi tuần tự hóa storage.json: {e}"))?;
    write_file_atomic(&file, format!("{pretty}\n").as_bytes())
        .map_err(|e| format!("Không ghi được storage.json: {e}"))?;
    invalidate_state_cache();
    Ok(())
}

/// Extracts the entire bundled AMD+ built-in plugins & themes archive to
/// `%APPDATA%/BetterGravity/.amd-builtin/` so both AMD+ and Antigravity's
/// in-app Settings UI can toggle any built-in feature ON/OFF 100% offline.
pub fn ensure_builtin_catalog_extracted(user_data_dir: &Path) -> Result<PathBuf, String> {
    let builtin_dir = user_data_dir.join(".amd-builtin");
    let marker_file = builtin_dir.join(".amd_builtin_version");
    let catalog_file = builtin_dir.join("catalog.json");
    let expected_rev = community_archive_revision_tag();
    let needs_extract = !catalog_file.is_file()
        || fs::read_to_string(&marker_file)
            .map(|s| s.trim() != expected_rev)
            .unwrap_or(true);

    if needs_extract {
        fs::create_dir_all(&builtin_dir)
            .map_err(|e| format!("Không tạo được thư mục kho tích hợp AMD+: {e}"))?;
        let reader = Cursor::new(BETTERGRAVITY_COMMUNITY_ZIP);
        let mut archive = zip::ZipArchive::new(reader)
            .map_err(|e| format!("Không mở được gói tiện ích tích hợp AMD+: {e}"))?;
        for idx in 0..archive.len() {
            let mut file = archive
                .by_index(idx)
                .map_err(|e| format!("Lỗi đọc mục tiện ích tích hợp: {e}"))?;
            let norm = file.name().replace('\\', "/");
            if norm.is_empty() || norm.contains("..") {
                continue;
            }
            let target = builtin_dir.join(&norm);
            if file.is_dir() || norm.ends_with('/') {
                fs::create_dir_all(&target).ok();
                continue;
            }
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent).ok();
            }
            let mut buf = Vec::new();
            file.read_to_end(&mut buf)
                .map_err(|e| format!("Lỗi giải nén {norm}: {e}"))?;
            let _ = write_file_atomic(&target, &buf);
        }
        let _ = write_file_atomic(&catalog_file, BETTERGRAVITY_CATALOG_JSON.as_bytes());
        let _ = fs::write(&marker_file, &expected_rev);
    }
    Ok(builtin_dir)
}

/// Copies a built-in plugin or theme from `.amd-builtin/` to `plugins/` or `themes/` offline.
fn provision_builtin_item_offline(user_data_dir: &Path, kind: &str, id: &str) -> bool {
    let Ok(builtin_dir) = ensure_builtin_catalog_extracted(user_data_dir) else {
        return false;
    };
    if kind == "theme" {
        let css_name = if id.ends_with(".css") {
            id.to_string()
        } else {
            format!("{id}.css")
        };
        let src = builtin_dir.join("community").join("themes").join(&css_name);
        let dst = user_data_dir.join("themes").join(&css_name);
        if src.is_file() && !dst.is_file() {
            if let Ok(bytes) = fs::read(&src) {
                return write_file_atomic(&dst, &bytes).is_ok();
            }
        }
        return dst.is_file();
    }

    let src = builtin_dir.join("community").join("plugins").join(id);
    let dst = user_data_dir.join("plugins").join(id);
    if src.is_dir() && !dst.join("plugin.json").is_file() {
        return copy_dir_recursive(&src, &dst).is_ok();
    }
    dst.is_dir()
}

/// Automatically upgrades an already-patched Antigravity installation's runtime files
/// (`main.cjs`, `preload.cjs`, `overlay.html`, `repair.cjs`), extracts `.amd-builtin/`,
/// and upgrades installed `pets/` to AMD+ Antigravity Engine V2.0.0.
pub fn sync_amd_runtime_to_installation(custom_path: Option<&str>) -> bool {
    let Ok(user_data_dir) = bettergravity_user_data_dir() else {
        return false;
    };
    let _ = ensure_builtin_catalog_extracted(&user_data_dir);
    let Ok(patcher_dir) = ensure_extracted_patcher(&user_data_dir) else {
        return false;
    };
    let src_runtime = patcher_dir.join("runtime");
    let mut upgraded = false;

    // Clean up legacy duplicate rocky-companion folder so Rocky only appears once in Pets library
    let legacy_rocky_dup = user_data_dir.join("pets").join("rocky-companion");
    if legacy_rocky_dup.is_dir() {
        let _ = fs::remove_dir_all(&legacy_rocky_dup);
    }
    // Extract all 10 bundled Chibi pets (5 boys + 5 girls) offline so every install has full resources
    if ensure_default_pet_seeded(&user_data_dir).unwrap_or(false) {
        upgraded = true;
    }

    // 1. Upgrade <Antigravity>/resources/.bettergravity/runtime/* whenever bundled bytes differ
    if let Some(target_path) = detect_antigravity_install_path(custom_path) {
        if let Some(res_dir) = resolve_resources_dir(&target_path) {
            let dst_runtime = res_dir.join(".bettergravity").join("runtime");
            let dst_main = dst_runtime.join("main.cjs");
            if dst_main.is_file() {
                let mut runtime_differs = false;
                for fname in ["main.cjs", "preload.cjs", "overlay.html", "repair.cjs"] {
                    let s = src_runtime.join(fname);
                    let d = dst_runtime.join(fname);
                    if let Ok(src_bytes) = fs::read(&s) {
                        let dst_bytes = fs::read(&d).ok();
                        if dst_bytes.as_deref() != Some(src_bytes.as_slice()) {
                            runtime_differs = true;
                            if write_file_atomic(&d, &src_bytes).is_ok() {
                                upgraded = true;
                            }
                        }
                    }
                }
                if runtime_differs {
                    let recovery_dir = user_data_dir.join("recovery");
                    if recovery_dir.is_dir() {
                        for fname in ["main.cjs", "preload.cjs", "overlay.html", "repair.cjs"] {
                            let s = src_runtime.join(fname);
                            let d = recovery_dir.join(fname);
                            if let Ok(bytes) = fs::read(&s) {
                                let _ = write_file_atomic(&d, &bytes);
                            }
                        }
                    }
                }
            }
        }
    }

    // 2. Upgrade installed Pets plugin (`plugins/pets/{index.js,plugin.json,styles/*}`) by byte diff
    let installed_pets_dir = user_data_dir.join("plugins").join("pets");
    let installed_pets_js = installed_pets_dir.join("index.js");
    if installed_pets_js.is_file() {
        for rel in ["index.js", "plugin.json", "styles/hud.css", "styles/pet.css"] {
            let zip_key = format!("community/plugins/pets/{rel}");
            if let Some(bytes) = read_embedded_community_file(&zip_key) {
                let dst = installed_pets_dir.join(rel);
                let cur = fs::read(&dst).ok();
                if cur.as_deref() != Some(bytes.as_slice()) {
                    if write_file_atomic(&dst, &bytes).is_ok() {
                        upgraded = true;
                    }
                }
            }
        }
    }

    // 2b. Upgrade installed langpack / wallpaper-studio / animated-chat-frame / in-built-browser / gemini-app / gemini-api-key plugins
    //     Compare actual embedded bytes (not just static header markers) so updated locales, CSS,
    //     and JS improvements are always synced on re-patch.
    if let Ok(builtin_dir) = ensure_builtin_catalog_extracted(&user_data_dir) {
        for (pid, check_files) in MANAGED_SYNC_PLUGINS {
            let dst_dir = user_data_dir.join("plugins").join(pid);
            let dst_js = dst_dir.join("index.js");
            let src_dir = builtin_dir.join("community").join("plugins").join(pid);
            if dst_js.is_file() && src_dir.is_dir() {
                let needs_sync = check_files.iter().any(|rel| {
                    let src_bytes = fs::read(src_dir.join(rel)).ok();
                    let dst_bytes = fs::read(dst_dir.join(rel)).ok();
                    src_bytes.is_some() && src_bytes != dst_bytes
                });
                if needs_sync && copy_dir_recursive(&src_dir, &dst_dir).is_ok() {
                    upgraded = true;
                }
            }
        }

        // Luôn đồng bộ bản mới nhất của plugin ai-providers & gemini-api-key (Đa nhà cung cấp AI BYOK)
        for byok_pid in ["ai-providers", "gemini-api-key"] {
            let src_byok = builtin_dir.join("community").join("plugins").join(byok_pid);
            let dst_byok = user_data_dir.join("plugins").join(byok_pid);
            let byok_enabled = read_settings(&user_data_dir)
                .plugins
                .enabled
                .iter()
                .any(|id| id == byok_pid);
            if src_byok.is_dir() && (dst_byok.is_dir() || byok_enabled) {
                let src_js = fs::read(src_byok.join("index.js")).ok();
                let dst_js = fs::read(dst_byok.join("index.js")).ok();
                if src_js.is_some() && src_js != dst_js && copy_dir_recursive(&src_byok, &dst_byok).is_ok() {
                    upgraded = true;
                }
            }
        }
    }

    // 3. Synchronize installed bundled plugins' plugin.json & themes to V2.0.0
    if let Ok(builtin_dir) = ensure_builtin_catalog_extracted(&user_data_dir) {
        let builtin_plugins = builtin_dir.join("community").join("plugins");
        if let Ok(entries) = fs::read_dir(&builtin_plugins) {
            for entry in entries.flatten() {
                let Some(id) = entry.file_name().to_str().map(|s| s.to_string()) else {
                    continue;
                };
                if id == "pets" || id.starts_with('.') {
                    continue;
                }
                let src_mf = entry.path().join("plugin.json");
                let dst_mf = user_data_dir.join("plugins").join(&id).join("plugin.json");
                if src_mf.is_file() && dst_mf.is_file() {
                    let needs_v1 = fs::read_to_string(&dst_mf)
                        .ok()
                        .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
                        .and_then(|v| v.get("version").and_then(|x| x.as_str()).map(|s| s != BUNDLED_RUNTIME_VERSION))
                        .unwrap_or(false);
                    if needs_v1 {
                        if let Ok(bytes) = fs::read(&src_mf) {
                            if write_file_atomic(&dst_mf, &bytes).is_ok() {
                                upgraded = true;
                            }
                        }
                    }
                }
            }
        }
        let builtin_themes = builtin_dir.join("community").join("themes");
        if let Ok(entries) = fs::read_dir(&builtin_themes) {
            for entry in entries.flatten() {
                let Some(fname) = entry.file_name().to_str().map(|s| s.to_string()) else {
                    continue;
                };
                if !fname.to_ascii_lowercase().ends_with(".css") {
                    continue;
                }
                let src_css = entry.path();
                let dst_css = user_data_dir.join("themes").join(&fname);
                if src_css.is_file() && dst_css.is_file() {
                    let needs_v1 = fs::read_to_string(&dst_css)
                        .ok()
                        .map(|raw| {
                            let meta = parse_theme_header(&raw);
                            meta.get("version").map(|v| v != BUNDLED_RUNTIME_VERSION).unwrap_or(false)
                        })
                        .unwrap_or(false);
                    if needs_v1 {
                        if let Ok(bytes) = fs::read(&src_css) {
                            if write_file_atomic(&dst_css, &bytes).is_ok() {
                                upgraded = true;
                            }
                        }
                    }
                }
            }
        }
    }

    if upgraded {
        invalidate_state_cache();
    }
    upgraded
}

/// Spawns a lightweight background watcher that detects external changes to
/// `%APPDATA%/BetterGravity/{settings.json,storage.json}` (for example, when the user
/// toggles a plugin or theme inside Antigravity Desktop's settings) and emits
/// `antigravity-ui-state-changed` to AMD+ immediately.
pub fn spawn_settings_sync_watcher(app_handle: tauri::AppHandle) {
    if SETTINGS_WATCHER_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::Builder::new()
        .name("amd-agui-sync-watcher".to_string())
        .spawn(move || {
            let Ok(user_data_dir) = bettergravity_user_data_dir() else {
                return;
            };
            let settings_path = user_data_dir.join("settings.json");
            let storage_path = user_data_dir.join("storage.json");
            let live_quota_bridge_path = user_data_dir.join("ag-live-quota-bridge.json");
            let daily_usage_path = user_data_dir.join("ag-daily-usage.json");
            let file_sig = |p: &Path| -> Option<(Option<std::time::SystemTime>, u64)> {
                fs::metadata(p).ok().map(|m| (m.modified().ok(), m.len()))
            };
            let mut last_settings_sig = file_sig(&settings_path);
            let mut last_storage_sig = file_sig(&storage_path);
            let mut last_bridge_sig = file_sig(&live_quota_bridge_path);
            let mut last_usage_sig = file_sig(&daily_usage_path);
            let mut pending_ui_state_emit = false;

            loop {
                let poll_ms = if super::process_memory::is_main_window_visible() {
                    2500
                } else {
                    10_000
                };
                std::thread::sleep(Duration::from_millis(poll_ms));
                if !super::process_memory::background_work_allowed() {
                    continue;
                }
                let visible = super::process_memory::is_main_window_visible();
                let cur_settings_sig = file_sig(&settings_path);
                let cur_storage_sig = file_sig(&storage_path);
                let cur_bridge_sig = file_sig(&live_quota_bridge_path);
                let cur_usage_sig = file_sig(&daily_usage_path);
                if cur_settings_sig != last_settings_sig || cur_storage_sig != last_storage_sig {
                    let settings_changed = cur_settings_sig != last_settings_sig;
                    last_settings_sig = cur_settings_sig;
                    last_storage_sig = cur_storage_sig;
                    invalidate_state_cache();
                    if settings_changed {
                        let settings = read_settings(&user_data_dir);
                        if !settings
                            .plugins
                            .enabled
                            .iter()
                            .any(|id| id == "discord-rich-presence")
                        {
                            super::discord_user_presence::disconnect_sync();
                        }
                    }
                    if visible {
                        pending_ui_state_emit = false;
                        if let Ok(fresh) = get_state(None) {
                            let _ = app_handle.emit("antigravity-ui-state-changed", &fresh);
                        }
                    } else {
                        pending_ui_state_emit = true;
                    }
                } else if visible && pending_ui_state_emit {
                    pending_ui_state_emit = false;
                    if let Ok(fresh) = get_state(None) {
                        let _ = app_handle.emit("antigravity-ui-state-changed", &fresh);
                    }
                }
                if cur_usage_sig != last_usage_sig && cur_usage_sig.is_some() {
                    last_usage_sig = cur_usage_sig;
                    if visible {
                        let _ = app_handle.emit("antigravity:token-usage-live-updated", ());
                    }
                }
                if cur_bridge_sig != last_bridge_sig && cur_bridge_sig.is_some() {
                    last_bridge_sig = cur_bridge_sig;
                    if visible {
                        let _ = app_handle.emit("antigravity:token-usage-live-updated", ());
                    }
                    if let Ok(Some(mut active_acc)) = super::account::get_current_account() {
                        if let Some(mut live_quota) =
                            super::quota::read_fresh_antigravity_live_quota_for_email(
                                &active_acc.email,
                            )
                        {
                            if let Some(prev) = active_acc.quota.as_ref() {
                                if live_quota.credits.is_empty() && !prev.credits.is_empty() {
                                    live_quota.credits = prev.credits.clone();
                                }
                                if live_quota.subscription_tier.is_none() {
                                    live_quota.subscription_tier = prev.subscription_tier.clone();
                                }
                                if live_quota.tier_id.is_none() {
                                    live_quota.tier_id = prev.tier_id.clone();
                                }
                                if live_quota.project_id.is_none() {
                                    live_quota.project_id = prev.project_id.clone();
                                }
                                if live_quota.is_gcp_tos.is_none() {
                                    live_quota.is_gcp_tos = prev.is_gcp_tos;
                                }
                            }
                            let prev_quota = active_acc.quota.clone();
                            active_acc.update_quota(live_quota);
                            let unchanged = prev_quota
                                .as_ref()
                                .zip(active_acc.quota.as_ref())
                                .is_some_and(|(prev, next)| quota_content_unchanged(prev, next));
                            if !unchanged {
                                let _ = super::account::save_account(&active_acc);
                                let _ = app_handle
                                    .emit("antigravity:live-quota-bridge-updated", &active_acc.id);
                            }
                        }
                    }
                }
            }
        })
        .ok();
}

fn parse_theme_header(css: &str) -> HashMap<String, String> {
    let mut meta = HashMap::new();
    for line in css.lines().take(32) {
        let trimmed = line.trim().trim_start_matches("/*").trim_start_matches('*').trim();
        if let Some(rest) = trimmed.strip_prefix('@') {
            let mut parts = rest.splitn(2, char::is_whitespace);
            if let (Some(key), Some(val)) = (parts.next(), parts.next()) {
                let v = val.trim().trim_end_matches("*/").trim();
                if !v.is_empty() {
                    meta.insert(key.to_ascii_lowercase(), v.to_string());
                }
            }
        }
    }
    meta
}

fn scan_installed_themes(
    themes_dir: &Path,
    settings: &BetterGravitySettings,
) -> Vec<InstalledThemeInfo> {
    let enabled_set: HashSet<&str> = settings.themes.enabled.iter().map(|s| s.as_str()).collect();
    let mut out = Vec::new();
    let Ok(entries) = fs::read_dir(themes_dir) else {
        return out;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        let Some(fname) = path.file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        if fname.starts_with('.') {
            continue;
        }

        if path.is_file()
            && path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("css"))
        {
            let css = fs::read_to_string(&path).unwrap_or_default();
            let meta = parse_theme_header(&css);
            let id = fname.to_string();
            let stem = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or(fname)
                .to_string();
            let enabled = enabled_set.contains(id.as_str()) || enabled_set.contains(stem.as_str());
            let size_bytes = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
            out.push(InstalledThemeInfo {
                id: id.clone(),
                name: meta.get("name").cloned().unwrap_or(stem),
                description: meta.get("description").cloned().unwrap_or_default(),
                author: meta.get("author").cloned().unwrap_or_else(|| "Custom".to_string()),
                version: meta.get("version").cloned().unwrap_or_else(|| "2.0.0".to_string()),
                source: meta.get("source").cloned().unwrap_or_default(),
                is_folder: false,
                enabled,
                path: path.to_string_lossy().to_string(),
                size_bytes,
            });
        } else if path.is_dir() {
            let entry_css = if path.join("theme.css").is_file() {
                path.join("theme.css")
            } else if path.join("index.css").is_file() {
                path.join("index.css")
            } else {
                continue;
            };
            let css = fs::read_to_string(&entry_css).unwrap_or_default();
            let meta = parse_theme_header(&css);
            let id = fname.to_string();
            let enabled = enabled_set.contains(id.as_str());
            let size_bytes = fs::metadata(&entry_css).map(|m| m.len()).unwrap_or(0);
            out.push(InstalledThemeInfo {
                id: id.clone(),
                name: meta.get("name").cloned().unwrap_or_else(|| id.clone()),
                description: meta.get("description").cloned().unwrap_or_default(),
                author: meta.get("author").cloned().unwrap_or_else(|| "Custom".to_string()),
                version: meta.get("version").cloned().unwrap_or_else(|| "2.0.0".to_string()),
                source: meta.get("source").cloned().unwrap_or_default(),
                is_folder: true,
                enabled,
                path: entry_css.to_string_lossy().to_string(),
                size_bytes,
            });
        }
    }

    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

fn scan_installed_plugins(
    plugins_dir: &Path,
    settings: &BetterGravitySettings,
) -> Vec<InstalledPluginInfo> {
    let enabled_set: HashSet<&str> = settings.plugins.enabled.iter().map(|s| s.as_str()).collect();
    let mut out = Vec::new();
    let Ok(entries) = fs::read_dir(plugins_dir) else {
        return out;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Some(id) = path.file_name().and_then(|s| s.to_str()).map(|s| s.to_string()) else {
            continue;
        };
        if id.starts_with('.') {
            continue;
        }
        let manifest_path = path.join("plugin.json");
        let manifest: serde_json::Value = fs::read_to_string(&manifest_path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_else(|| serde_json::json!({}));

        let name = manifest
            .get("name")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&id)
            .to_string();
        let description = manifest
            .get("description")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let author = manifest
            .get("author")
            .and_then(|v| v.as_str())
            .unwrap_or("Local")
            .to_string();
        let version = manifest
            .get("version")
            .and_then(|v| v.as_str())
            .unwrap_or("2.0.0")
            .to_string();
        let main_file = manifest
            .get("main")
            .and_then(|v| v.as_str())
            .unwrap_or("index.js")
            .to_string();
        let styles_file = manifest
            .get("styles")
            .and_then(|v| {
                if let Some(s) = v.as_str() {
                    Some(s.to_string())
                } else if let Some(arr) = v.as_array() {
                    arr.first().and_then(|x| x.as_str()).map(|s| s.to_string())
                } else {
                    None
                }
            });
        let patches_count = manifest
            .get("patches")
            .and_then(|v| v.as_array())
            .map(|a| a.len())
            .unwrap_or(0);

        out.push(InstalledPluginInfo {
            enabled: enabled_set.contains(id.as_str()),
            id,
            name,
            description,
            author,
            version,
            main_file,
            styles_file,
            has_patches: patches_count > 0,
            patches_count,
            path: path.to_string_lossy().to_string(),
        });
    }

    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

fn community_metadata_vi(kind: &str, id: &str) -> (&'static str, &'static str, bool) {
    if kind == "theme" {
        return match id {
            "catppuccin-turbo" | "catppuccin-turbo.css" => (
                "Theme",
                "Bảng màu Catppuccin Mocha rực rỡ kết hợp hiệu ứng nhấn tốc độ cao cho toàn bộ giao diện Antigravity.",
                false,
            ),
            "midnight" | "midnight.css" => (
                "Theme",
                "Giao diện đêm sâu (Midnight) tương phản tinh tế, dịu mắt cho phiên làm việc dài.",
                false,
            ),
            _ => ("Theme", "Chủ đề CSS tùy chỉnh từ cộng đồng BetterGravity.", false),
        };
    }

    match id {
        "langpack" => (
            "Việt hóa Antigravity",
            "Việt hóa toàn diện 100% Antigravity Desktop (4.180+ mục) kèm nút tắt về Tiếng Anh gốc: dịch sạch mọi bước đang làm dự án (Executed/Reading/Hook/...), đồng bộ ngôn ngữ suy luận AI (Thinking/toolSummary) và menu chuột phải tức thì.",
            false,
        ),
        "wallpaper-studio" => (
            "Ảnh nền & GIF động",
            "Đổi ảnh nền Antigravity bằng ảnh tĩnh, GIF động, WebP động, Video MP4/WebM tự tải lên hoặc 5 nền động GPU cài sẵn kèm điều chỉnh Blur, Dim và kính mờ Glassmorphism thời gian thực.",
            false,
        ),
        "animated-chat-frame" => (
            "Mod Khung Chat Động",
            "Nâng cấp khung chat trò chuyện siêu đẹp động với 5 phong cách (Neon Cyber, Aurora Glass, Sakura Dream, RGB Spectrum, Minimal Hologram): viền xoay gradient 60fps, bong bóng kính mờ shimmer, sóng năng lượng AI và hạt sáng.",
            false,
        ),
        "gemini-app" => (
            "Mod khung chat Gemini",
            "Tái thiết kế toàn diện khung chat Antigravity theo phong cách Gemini App (Willow UI): hộp nhập lệnh bo tròn nổi, phông chữ Google Sans Flex, dải gradient và khoảng thở tinh gọn.",
            false,
        ),
        "pets" => (
            "Desktop Pets Pixel Art",
            "Nuôi thú cưng Pixel Art tương tác ngay trong Antigravity (mặc định Rocky + tạo Pet tùy chỉnh bằng Hatch Pet). Tự động bật Developer Mode và đăng ký skill Hatch Pet.",
            true,
        ),
        "in-built-browser" => (
            "Trình duyệt Chromium",
            "Nhúng trình duyệt Chromium đa tab trực tiếp vào Antigravity — xem trước localhost, duyệt tài liệu và chia sẻ tab giữa các cuộc hội thoại.",
            false,
        ),
        "computer-use" => (
            "Trình duyệt & Tự động hóa",
            "Cấp khả năng điều khiển giao diện & trình duyệt trực quan (Computer Use) cho agent ngay bên trong Antigravity.",
            true,
        ),
        "discord-rich-presence" => (
            "Discord Rich Presence",
            "Hiển thị trạng thái đang làm việc trên Antigravity (tên dự án, model, thời gian phiên) trực tiếp lên hồ sơ Discord.",
            false,
        ),
        "ai-providers" => (
            "API & Kết nối",
            "Đa nhà cung cấp AI (Groq, OpenAI, xAI, Mistral, DeepSeek, OpenRouter, Cerebras & Custom) với DPAPI KeyVault, logo màu chính thức, đổi model giữ nguyên phiên chat và Trung tâm tài liệu.",
            false,
        ),
        "gemini-api-key" => (
            "API & Kết nối",
            "Dùng Gemini API Key cá nhân (BYOK) qua bộ chuyển dịch loopback TLS nội bộ của BetterGravity.",
            false,
        ),
        "gemini-live" => (
            "Giọng nói & Trực tiếp",
            "Bật chế độ đối thoại Gemini Live thời gian thực ngay trong giao diện Antigravity.",
            false,
        ),
        "fork-chat" => (
            "Năng suất Chat",
            "Nhân bản (Fork) bất kỳ mốc hội thoại nào thành nhánh mới để thử nghiệm nhiều hướng giải quyết mà không mất ngữ cảnh gốc.",
            false,
        ),
        "team-swarm" => (
            "Teamwork 3 Cột",
            "Nút bật/tắt Teamwork gọn ngay dưới khung chat mở ra 3 bộ chọn model cùng hàng, thanh chọn đích gửi nhanh phía trên khung chat và chia trực tiếp khung hiển thị thành 3 cột chạy song song chung 1 phiên (không clone iframe).",
            true,
        ),
        "compact" => (
            "Giao diện gọn",
            "Thu gọn khoảng đệm sidebar, thanh tiêu đề và bong bóng tin nhắn để tối đa hóa không gian hiển thị code.",
            false,
        ),
        "timeslip" => (
            "Năng suất Chat",
            "Hiển thị dấu thời gian chi tiết và mốc thời gian tương đối trên từng lượt hội thoại.",
            false,
        ),
        "catppuccin-accent" => (
            "Tùy chỉnh màu",
            "Chọn nhanh 14 màu nhấn Catppuccin (Mauve, Peach, Teal, Sapphire, Rosewater...) ngay trong Antigravity.",
            false,
        ),
        "yolo" => (
            "Tự động hóa",
            "Tự động chấp thuận các bước an toàn giúp luồng agent chạy liền mạch không bị ngắt quãng (cần Developer Mode).",
            true,
        ),
        _ => ("Plugin cộng đồng", "Plugin JavaScript mở rộng cho Antigravity.", false),
    }
}

fn load_raw_catalog_json(_user_data_dir: &Path) -> serde_json::Value {
    // Always use AMD+'s built-in bundled catalog (100% offline, owned by AMD+)
    serde_json::from_str(BETTERGRAVITY_CATALOG_JSON).unwrap_or_else(|_| serde_json::json!({}))
}

pub fn ensure_default_pet_seeded(user_data_dir: &Path) -> Result<bool, String> {
    // Rocky is built into plugins/pets/assets/rocky.webp, and all 10 bundled Chibi pets
    // (5 boys + 5 girls) are embedded inside BETTERGRAVITY_COMMUNITY_ZIP under community/pets/<id>/.
    let pets_dir = user_data_dir.join("pets");
    fs::create_dir_all(&pets_dir)
        .map_err(|e| format!("Không tạo được thư mục Pets: {e}"))?;
    let _ = fs::create_dir_all(pets_dir.join(".hatching"));

    let mut seeded_any = false;
    if let Ok(builtin_dir) = ensure_builtin_catalog_extracted(user_data_dir) {
        let src_pets_root = builtin_dir.join("community").join("pets");
        if let Ok(entries) = fs::read_dir(&src_pets_root) {
            for entry in entries.flatten() {
                let src_pet_dir = entry.path();
                if !src_pet_dir.is_dir() {
                    continue;
                }
                let Some(pet_id) = src_pet_dir.file_name().and_then(|s| s.to_str()) else {
                    continue;
                };
                if pet_id.starts_with('.') || !src_pet_dir.join("pet.json").is_file() {
                    continue;
                }
                let dst_pet_dir = pets_dir.join(pet_id);
                let _ = fs::create_dir_all(&dst_pet_dir);
                for fname in ["pet.json", "spritesheet.webp"] {
                    let s = src_pet_dir.join(fname);
                    let d = dst_pet_dir.join(fname);
                    if !s.is_file() {
                        continue;
                    }
                    let same_size = fs::metadata(&s)
                        .ok()
                        .zip(fs::metadata(&d).ok())
                        .map(|(ms, md)| ms.len() == md.len() && md.len() > 0)
                        .unwrap_or(false);
                    if !same_size {
                        if let Ok(bytes) = fs::read(&s) {
                            if write_file_atomic(&d, &bytes).is_ok() {
                                seeded_any = true;
                            }
                        }
                    }
                }
            }
        }
    }
    Ok(seeded_any)
}

pub fn seed_default_pets(custom_path: Option<&str>) -> Result<AntigravityUiUpgradeState, String> {
    let user_data_dir = bettergravity_user_data_dir()?;
    let rocky_dir = user_data_dir.join("pets").join("rocky-companion");
    if rocky_dir.exists() {
        let _ = fs::remove_dir_all(&rocky_dir);
    }
    let _ = ensure_builtin_catalog_extracted(&user_data_dir)?;
    let _ = sync_amd_runtime_to_installation(custom_path);
    ensure_default_pet_seeded(&user_data_dir)?;
    invalidate_state_cache();
    get_state(custom_path)
}

pub fn get_pet_spritesheet_data_url(pet_id: &str) -> Result<String, String> {
    let sanitized = pet_id.trim();
    if sanitized.is_empty() || sanitized.contains("..") || sanitized.contains('/') || sanitized.contains('\\') {
        return Err("ID thú cưng không hợp lệ.".to_string());
    }
    let user_data_dir = bettergravity_user_data_dir()?;
    let mut candidates: Vec<PathBuf> = Vec::new();
    if sanitized.eq_ignore_ascii_case("rocky") {
        candidates.push(
            user_data_dir
                .join("plugins")
                .join("pets")
                .join("assets")
                .join("rocky.webp"),
        );
        if let Ok(builtin_dir) = ensure_builtin_catalog_extracted(&user_data_dir) {
            candidates.push(
                builtin_dir
                    .join("community")
                    .join("plugins")
                    .join("pets")
                    .join("assets")
                    .join("rocky.webp"),
            );
        }
    } else {
        candidates.push(user_data_dir.join("pets").join(sanitized).join("spritesheet.webp"));
        candidates.push(user_data_dir.join("pets").join(sanitized).join("spritesheet.png"));
        if let Ok(builtin_dir) = ensure_builtin_catalog_extracted(&user_data_dir) {
            candidates.push(
                builtin_dir
                    .join("community")
                    .join("pets")
                    .join(sanitized)
                    .join("spritesheet.webp"),
            );
            candidates.push(
                builtin_dir
                    .join("community")
                    .join("pets")
                    .join(sanitized)
                    .join("spritesheet.png"),
            );
        }
    }

    for path in candidates {
        if path.is_file() {
            if let Ok(bytes) = fs::read(&path) {
                if !bytes.is_empty() {
                    let mime = if path.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("png")).unwrap_or(false) {
                        "image/png"
                    } else {
                        "image/webp"
                    };
                    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
                    return Ok(format!("data:{mime};base64,{b64}"));
                }
            }
        }
    }
    Err(format!("Không tìm thấy spritesheet cho thú cưng '{sanitized}'."))
}

pub fn select_active_pet(
    pet_id: &str,
    custom_path: Option<&str>,
) -> Result<AntigravityUiUpgradeState, String> {
    let sanitized = pet_id.trim();
    if sanitized.is_empty() {
        return Err("ID thú cưng không hợp lệ.".to_string());
    }
    let mut entries = BTreeMap::new();
    entries.insert(
        "selectedPet".to_string(),
        serde_json::Value::String(sanitized.to_string()),
    );
    update_plugin_storage("pets", entries, custom_path)
}

fn scan_installed_pets(user_data_dir: &Path, pets_plugin_installed: bool) -> Vec<PetRecordInfo> {
    let mut out = Vec::new();
    let pets_dir = user_data_dir.join("pets");
    if pets_plugin_installed {
        out.push(PetRecordInfo {
            id: "rocky".to_string(),
            display_name: "Rocky (Mặc định)".to_string(),
            description: "Thú cưng Pixel Art đi kèm sẵn — đi lại, phản hồi theo trạng thái AI đang gõ / suy nghĩ.".to_string(),
            is_default: true,
            path: user_data_dir
                .join("plugins")
                .join("pets")
                .join("assets")
                .join("rocky.webp")
                .to_string_lossy()
                .to_string(),
        });
    }
    if let Ok(entries) = fs::read_dir(&pets_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_dir() {
                continue;
            }
            let Some(id) = p.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            if id.starts_with('.') {
                continue;
            }
            let manifest = p.join("pet.json");
            if !manifest.is_file() {
                continue;
            }
            let val: serde_json::Value = fs::read_to_string(&manifest)
                .ok()
                .and_then(|raw| serde_json::from_str(&raw).ok())
                .unwrap_or_else(|| serde_json::json!({}));
            let display_name = val
                .get("displayName")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(id)
                .to_string();
            let description = val
                .get("description")
                .and_then(|v| v.as_str())
                .unwrap_or("Thú cưng Pixel Art tùy chỉnh trong thư viện Pets.")
                .to_string();
            out.push(PetRecordInfo {
                id: id.to_string(),
                display_name,
                description,
                is_default: id.starts_with("chibi-") || id.starts_with("gundam-"),
                path: p.to_string_lossy().to_string(),
            });
        }
    }
    out
}

fn sync_hatch_pet_skill_registration(user_data_dir: &Path, enabled: bool) {
    let Some(home) = dirs::home_dir() else {
        return;
    };
    let skill_dir = user_data_dir.join("plugins").join("pets").join("skills");
    if enabled && !skill_dir.join("hatch-pet").join("SKILL.md").is_file() {
        return;
    }
    let cfg_path = home.join(".gemini").join("config").join("skills.json");
    let mut root: serde_json::Value = fs::read_to_string(&cfg_path)
        .ok()
        .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
        .filter(|v| v.is_object())
        .unwrap_or_else(|| serde_json::json!({}));
    let skill_dir_str = skill_dir.to_string_lossy().to_string();
    let entries = root
        .get("entries")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let mut next: Vec<serde_json::Value> = entries
        .into_iter()
        .filter(|e| {
            e.get("path")
                .and_then(|p| p.as_str())
                .is_none_or(|p| !p.eq_ignore_ascii_case(&skill_dir_str))
        })
        .collect();
    if enabled {
        next.push(serde_json::json!({ "path": skill_dir_str }));
        let _ = fs::create_dir_all(user_data_dir.join("pets").join(".hatching"));
    }
    if let Some(obj) = root.as_object_mut() {
        obj.insert("entries".to_string(), serde_json::Value::Array(next));
    }
    if let Some(parent) = cfg_path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(pretty) = serde_json::to_string_pretty(&root) {
        let _ = fs::write(&cfg_path, format!("{pretty}\n"));
    }
}

fn read_embedded_community_file(rel_path: &str) -> Option<Vec<u8>> {
    let norm = rel_path.replace('\\', "/");
    let reader = Cursor::new(BETTERGRAVITY_COMMUNITY_ZIP);
    let mut archive = zip::ZipArchive::new(reader).ok()?;
    let mut file = archive.by_name(&norm).ok()?;
    let mut buf = Vec::new();
    file.read_to_end(&mut buf).ok()?;
    Some(buf)
}

fn build_community_catalog(
    user_data_dir: &Path,
    installed_themes: &[InstalledThemeInfo],
    installed_plugins: &[InstalledPluginInfo],
    settings: &BetterGravitySettings,
) -> (Vec<CommunityCatalogItem>, Option<String>) {
    let raw = load_raw_catalog_json(user_data_dir);
    let generated_at = raw
        .get("generatedAt")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let theme_ids: HashSet<String> = installed_themes
        .iter()
        .flat_map(|t| {
            let stem = t.id.trim_end_matches(".css").to_string();
            vec![t.id.clone(), stem]
        })
        .collect();
    let plugin_ids: HashSet<&str> = installed_plugins.iter().map(|p| p.id.as_str()).collect();
    let enabled_themes: HashSet<&str> = settings.themes.enabled.iter().map(|s| s.as_str()).collect();
    let enabled_plugins: HashSet<&str> =
        settings.plugins.enabled.iter().map(|s| s.as_str()).collect();

    let mut items = Vec::new();

    // Official catalog.json schema uses top-level `"entries": [{ id, kind, path, bytes, files: [{ name, bytes, sha256 }] }]`
    let mut raw_entries: Vec<(String, &serde_json::Value)> = Vec::new();
    if let Some(arr) = raw.get("entries").and_then(|v| v.as_array()) {
        for entry in arr {
            let kind = entry
                .get("kind")
                .and_then(|v| v.as_str())
                .unwrap_or("plugin")
                .to_string();
            raw_entries.push((kind, entry));
        }
    } else {
        for (section, kind) in [("plugins", "plugin"), ("themes", "theme")] {
            if let Some(arr) = raw.get(section).and_then(|v| v.as_array()) {
                for entry in arr {
                    raw_entries.push((kind.to_string(), entry));
                }
            }
        }
    }

    for (kind, entry) in raw_entries {
        let Some(id) = entry.get("id").and_then(|v| v.as_str()) else {
            continue;
        };
        let name = entry
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or(id)
            .to_string();
        let description = entry
            .get("description")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let author = entry
            .get("author")
            .and_then(|v| v.as_str())
            .unwrap_or("AMD+")
            .to_string();
        let version = entry
            .get("version")
            .and_then(|v| v.as_str())
            .unwrap_or("2.0.0")
            .to_string();
        let base_path = entry
            .get("path")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim_end_matches('/');

        let mut files = Vec::new();
        let mut total_size = 0u64;
        if let Some(f_arr) = entry.get("files").and_then(|v| v.as_array()) {
            for f in f_arr {
                let sha = f.get("sha256").and_then(|v| v.as_str()).unwrap_or("");
                let size = f
                    .get("bytes")
                    .or_else(|| f.get("size"))
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0);
                let resolved_path = if let Some(p) = f.get("path").and_then(|v| v.as_str()) {
                    p.to_string()
                } else if let Some(fname) = f.get("name").and_then(|v| v.as_str()) {
                    if !base_path.is_empty() && base_path.ends_with(fname) {
                        base_path.to_string()
                    } else if !base_path.is_empty() {
                        format!("{base_path}/{fname}")
                    } else {
                        fname.to_string()
                    }
                } else {
                    continue;
                };
                total_size += size;
                files.push(CommunityFileEntry {
                    path: resolved_path,
                    sha256: sha.to_string(),
                    size,
                });
            }
        }
        if total_size == 0 {
            total_size = entry.get("bytes").and_then(|v| v.as_u64()).unwrap_or(0);
        }

        let stem = id.trim_end_matches(".css");
        let installed = if kind == "theme" {
            theme_ids.contains(id)
                || theme_ids.contains(stem)
                || theme_ids.contains(&format!("{stem}.css"))
        } else {
            plugin_ids.contains(id)
        };
        let enabled = if kind == "theme" {
            enabled_themes.contains(id)
                || enabled_themes.contains(stem)
                || enabled_themes.contains(format!("{stem}.css").as_str())
        } else {
            enabled_plugins.contains(id)
        };

        let (cat_vi, summary_vi, req_dev) = community_metadata_vi(&kind, id);

        items.push(CommunityCatalogItem {
            kind,
            id: id.to_string(),
            name,
            description,
            author,
            version,
            files,
            total_size,
            installed,
            enabled,
            category_vi: cat_vi.to_string(),
            summary_vi: summary_vi.to_string(),
            requires_developer_mode: req_dev,
        });
    }

    (items, generated_at)
}

fn dir_size_bytes(path: &Path) -> u64 {
    if path.is_file() {
        return fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    }
    let mut sum = 0u64;
    if let Ok(rd) = fs::read_dir(path) {
        for e in rd.flatten() {
            sum += dir_size_bytes(&e.path());
        }
    }
    sum
}

fn scan_backups(
    user_data_dir: &Path,
    detected_target: Option<&str>,
) -> Vec<BackupItemInfo> {
    let mut out = Vec::new();

    // 1. BetterGravity ASAR backups inside <target>/resources/.bettergravity/backups/
    if let Some(target_str) = detected_target {
        if let Some(res_dir) = resolve_resources_dir(Path::new(target_str)) {
            let asar_backup_dir = res_dir.join(".bettergravity").join("backups");
            if let Ok(entries) = fs::read_dir(&asar_backup_dir) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if !p.is_file() {
                        continue;
                    }
                    let Some(fname) = p.file_name().and_then(|s| s.to_str()) else {
                        continue;
                    };
                    let meta = fs::metadata(&p).ok();
                    let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
                    let created_at = meta
                        .and_then(|m| m.modified().ok())
                        .map(|t| chrono::DateTime::<Utc>::from(t).to_rfc3339())
                        .unwrap_or_default();
                    out.push(BackupItemInfo {
                        id: format!("asar:{fname}"),
                        kind: "asar".to_string(),
                        label: format!("ASAR Backup — {fname}"),
                        path: p.to_string_lossy().to_string(),
                        size_bytes,
                        created_at,
                    });
                }
            }
        }
    }

    // 2. AMD+ User Snapshots inside %APPDATA%/BetterGravity/amd-backups/
    let snap_dir = user_data_dir.join("amd-backups");
    if let Ok(entries) = fs::read_dir(&snap_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_dir() {
                continue;
            }
            let Some(id) = p.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            let meta_file = p.join("snapshot-meta.json");
            let meta_val: serde_json::Value = fs::read_to_string(&meta_file)
                .ok()
                .and_then(|raw| serde_json::from_str(&raw).ok())
                .unwrap_or_else(|| serde_json::json!({}));
            let label = meta_val
                .get("label")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .unwrap_or_else(|| format!("Snapshot — {id}"));
            let created_at = meta_val
                .get("createdAt")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .unwrap_or_else(|| id.to_string());
            let size_bytes = dir_size_bytes(&p);
            out.push(BackupItemInfo {
                id: format!("snapshot:{id}"),
                kind: "snapshot".to_string(),
                label,
                path: p.to_string_lossy().to_string(),
                size_bytes,
                created_at,
            });
        }
    }

    out.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    out
}

pub fn get_state(custom_path: Option<&str>) -> Result<AntigravityUiUpgradeState, String> {
    let norm_key = custom_path
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());

    let user_data_dir = bettergravity_user_data_dir()?;
    let cur_settings_sig = file_sig(&user_data_dir.join("settings.json"));
    let cur_storage_sig = file_sig(&user_data_dir.join("storage.json"));
    let cur_install_sig = antigravity_install_sig(custom_path);

    if let Ok(guard) = CACHED_UI_STATE.lock() {
        if let Some((
            ts,
            cached_key,
            cached_s_sig,
            cached_st_sig,
            cached_install_sig,
            cached_state,
        )) = guard.as_ref()
        {
            if ts.elapsed() < Duration::from_secs(30)
                && *cached_key == norm_key
                && *cached_s_sig == cur_settings_sig
                && *cached_st_sig == cur_storage_sig
                && *cached_install_sig == cur_install_sig
            {
                return Ok(cached_state.clone());
            }
        }
    }

    if let Some(ref raw) = norm_key {
        if Path::new(raw).exists() {
            let _ = fs::write(user_data_dir.join("amd-target.txt"), raw);
        }
    }

    // Ensure settings.json exists with developerMode: true by default so Antigravity never shows the inert warning
    if !user_data_dir.join("settings.json").is_file() {
        let _ = write_settings(&user_data_dir, &BetterGravitySettings::default());
    }

    // Always ensure %APPDATA%/BetterGravity/pets/ has Rocky seeded so the Pets folder is never empty
    let _ = ensure_default_pet_seeded(&user_data_dir);

    let inspection = inspect_installation(custom_path);
    let settings = read_settings(&user_data_dir);
    let plugin_storage = read_storage(&user_data_dir);
    let themes_dir = user_data_dir.join("themes");
    let plugins_dir = user_data_dir.join("plugins");
    let pets_dir = user_data_dir.join("pets");

    let themes = scan_installed_themes(&themes_dir, &settings);
    let plugins = scan_installed_plugins(&plugins_dir, &settings);
    let pets_plugin_installed = plugins.iter().any(|p| p.id == "pets");
    let installed_pets = scan_installed_pets(&user_data_dir, pets_plugin_installed);
    let wallpapers = scan_wallpapers(&user_data_dir);
    let legacy_langpack_detected = detect_legacy_langpack_daemon();
    let (community_items, catalog_generated_at) =
        build_community_catalog(&user_data_dir, &themes, &plugins, &settings);
    let backups = scan_backups(&user_data_dir, inspection.detected_path.as_deref());

    let state = AntigravityUiUpgradeState {
        inspection,
        user_data_dir: user_data_dir.to_string_lossy().to_string(),
        themes_dir: themes_dir.to_string_lossy().to_string(),
        plugins_dir: plugins_dir.to_string_lossy().to_string(),
        pets_dir: pets_dir.to_string_lossy().to_string(),
        settings,
        plugin_storage,
        themes,
        plugins,
        installed_pets,
        wallpapers,
        legacy_langpack_detected,
        community_items,
        backups,
        catalog_generated_at,
    };

    let final_settings_sig = file_sig(&user_data_dir.join("settings.json"));
    let final_storage_sig = file_sig(&user_data_dir.join("storage.json"));
    let final_install_sig = antigravity_install_sig(custom_path);
    if let Ok(mut guard) = CACHED_UI_STATE.lock() {
        *guard = Some((
            Instant::now(),
            norm_key,
            final_settings_sig,
            final_storage_sig,
            final_install_sig,
            state.clone(),
        ));
    }

    Ok(state)
}

pub fn run_patcher_action(
    action: &str,
    target_path: Option<&str>,
) -> Result<PatcherActionResult, String> {
    let valid_actions = ["install", "update", "reinstall", "repair", "uninstall"];
    if !valid_actions.contains(&action) {
        return Err(format!("Hành động patcher không hợp lệ: `{action}`"));
    }

    let user_data_dir = bettergravity_user_data_dir()?;
    let inspection = inspect_installation(target_path);
    if inspection.is_ide_not_desktop {
        return Err(
            "Từ chối vá Antigravity IDE: BetterGravity chỉ hỗ trợ Google Antigravity 2.0 Desktop độc lập."
                .to_string(),
        );
    }
    let resolved_target = inspection
        .detected_path
        .clone()
        .ok_or_else(|| "Không tìm thấy thư mục cài đặt Google Antigravity 2.0 Desktop.".to_string())?;
    let (runner_bin, use_electron_as_node) =
        resolve_js_runner_for_target(Some(Path::new(&resolved_target))).ok_or_else(|| {
            "Không tìm thấy runtime thực thi (Node.js hoặc Antigravity.exe) để chạy trình vá ASAR."
                .to_string()
        })?;

    let patcher_dir = ensure_extracted_patcher(&user_data_dir)?;
    let cli_path = patcher_dir.join("patcher-cli.cjs");
    let runtime_dir = patcher_dir.join("runtime");

    // Tự động tạo bản sao lưu trọn bộ ngay lập tức trước khi Cập nhật / Vá lại / Kích hoạt Engine
    let auto_backup_created = if matches!(action, "install" | "update" | "reinstall" | "repair") {
        let now_local = chrono::Local::now().format("%d/%m %H:%M:%S").to_string();
        let action_label = match action {
            "install" => "Kích hoạt Engine",
            "repair" => "Sửa lỗi Engine",
            _ => "Cập nhật / Vá lại Engine",
        };
        let auto_label = format!("Tự động trước khi {action_label} ({now_local})");
        create_backup_snapshot_internal(Some(&auto_label), Some(&resolved_target), true).is_ok()
    } else {
        false
    };

    // Tự động đóng gọn Antigravity Desktop trước khi vá/cập nhật/gỡ để giải phóng lock trên app.asar & runtime
    close_antigravity_desktop_for_restore();

    let mut cmd = Command::new(&runner_bin);
    if use_electron_as_node {
        cmd.env("ELECTRON_RUN_AS_NODE", "1");
    }
    cmd.arg(&cli_path)
        .arg("run")
        .arg(action)
        .arg(&resolved_target);
    if action != "uninstall" {
        cmd.arg(&runtime_dir);
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }

    let output = cmd
        .output()
        .map_err(|e| format!("Không chạy được BetterGravity patcher: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();

    let mut ok = output.status.success();
    let mut message = if ok {
        match action {
            "install" => {
                if auto_backup_created {
                    "Đã tự động sao lưu trạng thái cũ, kích hoạt AMD+ Engine và tự mở lại Antigravity Desktop!".to_string()
                } else {
                    "Đã cài đặt AMD+ Engine và tự mở lại Antigravity Desktop!".to_string()
                }
            }
            "update" | "reinstall" | "repair" => {
                if auto_backup_created {
                    "Đã tự động tạo bản sao lưu trước đó, cập nhật / vá lại AMD+ Engine và tự mở lại Antigravity Desktop!".to_string()
                } else {
                    "Đã cập nhật / vá lại AMD+ Engine và tự mở lại Antigravity Desktop!".to_string()
                }
            }
            "uninstall" => "Đã gỡ AMD+ Engine, khôi phục app.asar gốc nguyên vẹn và tự mở lại Antigravity Desktop!".to_string(),
            _ => "Hoàn tất thao tác AMD+ Engine.".to_string(),
        }
    } else {
        format!("Thao tác `{action}` gặp lỗi. Kiểm tra Antigravity đã đóng hoàn toàn trước khi vá.")
    };

    if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(stdout.trim()) {
        if let Some(p_ok) = parsed.get("ok").and_then(|v| v.as_bool()) {
            ok = p_ok;
        }
        if let Some(msg) = parsed
            .get("message")
            .or_else(|| parsed.get("error"))
            .and_then(|v| v.as_str())
        {
            if !msg.trim().is_empty() {
                message = msg.trim().to_string();
            }
        }
    } else if !stderr.trim().is_empty() && !ok {
        message = format!("{message} ({})", stderr.trim());
    }

    if ok && action != "uninstall" {
        // Ensure developerMode is ON and gemini-api-key (native Groq/API Keys + Model Picker + Usage) is enabled
        let mut settings = read_settings(&user_data_dir);
        let mut settings_changed = false;
        if !settings.plugins.developer_mode {
            settings.plugins.developer_mode = true;
            settings_changed = true;
        }
        if !settings.plugins.enabled.iter().any(|id| id == "ai-providers") {
            settings.plugins.enabled.push("ai-providers".to_string());
            settings_changed = true;
        }
        if !settings.plugins.enabled.iter().any(|id| id == "gemini-api-key") {
            settings.plugins.enabled.push("gemini-api-key".to_string());
            settings_changed = true;
        }
        if settings_changed {
            let _ = write_settings(&user_data_dir, &settings);
        }
        let _ = ensure_default_pet_seeded(&user_data_dir);
        let _ = sync_amd_runtime_to_installation(Some(&resolved_target));
    }

    if ok {
        let _ = launch_antigravity_desktop(Path::new(&resolved_target));
    }

    invalidate_state_cache();
    let state = get_state(Some(&resolved_target))?;
    Ok(PatcherActionResult {
        ok,
        action: action.to_string(),
        message,
        stdout,
        stderr,
        state,
    })
}

pub fn update_settings(
    themes_enabled: Option<Vec<String>>,
    plugins_enabled: Option<Vec<String>>,
    developer_mode: Option<bool>,
    reapply_after_host_update: Option<bool>,
    custom_path: Option<&str>,
) -> Result<AntigravityUiUpgradeState, String> {
    let user_data_dir = bettergravity_user_data_dir()?;
    let mut settings = read_settings(&user_data_dir);
    let was_pets_active =
        settings.plugins.developer_mode && settings.plugins.enabled.iter().any(|id| id == "pets");
    if let Some(te) = themes_enabled {
        let mut normalized = Vec::with_capacity(te.len());
        for theme_id in dedup_strings(te) {
            let provisioned = provision_builtin_item_offline(&user_data_dir, "theme", &theme_id);
            if provisioned && !theme_id.ends_with(".css") {
                let with_css = format!("{theme_id}.css");
                if user_data_dir.join("themes").join(&with_css).is_file() {
                    normalized.push(with_css);
                    continue;
                }
            }
            normalized.push(theme_id);
        }
        settings.themes.enabled = dedup_strings(normalized);
    }
    if let Some(pe) = plugins_enabled {
        let deduped = dedup_strings(pe);
        for plugin_id in &deduped {
            let _ = provision_builtin_item_offline(&user_data_dir, "plugin", plugin_id);
        }
        settings.plugins.enabled = deduped;
        if !settings.plugins.enabled.is_empty() {
            settings.plugins.developer_mode = true;
        }
    }
    if let Some(dev) = developer_mode {
        settings.plugins.developer_mode = dev;
    }
    if let Some(reapply) = reapply_after_host_update {
        settings.reapply_after_host_update = reapply;
    }
    let pets_active =
        settings.plugins.developer_mode && settings.plugins.enabled.iter().any(|id| id == "pets");
    if pets_active {
        let _ = ensure_default_pet_seeded(&user_data_dir);
        // When re-enabling Pets (or if Pets was previously hidden via paw toggle),
        // ensure `shown: true` in storage.json so Rocky visibly reappears immediately.
        if !was_pets_active {
            let mut st = read_storage(&user_data_dir);
            if !st.is_object() {
                st = serde_json::json!({});
            }
            let needs_show = st
                .get("pets")
                .and_then(|p| p.get("shown"))
                .and_then(|v| v.as_bool())
                == Some(false);
            if needs_show {
                if let Some(root_obj) = st.as_object_mut() {
                    let pets_ns = root_obj
                        .entry("pets".to_string())
                        .or_insert_with(|| serde_json::json!({}));
                    if let Some(pets_obj) = pets_ns.as_object_mut() {
                        pets_obj.insert("shown".to_string(), serde_json::json!(true));
                    }
                }
                let _ = write_storage(&user_data_dir, &st);
            }
        }
    }
    write_settings(&user_data_dir, &settings)?;
    sync_hatch_pet_skill_registration(&user_data_dir, pets_active);
    let _ = sync_amd_runtime_to_installation(custom_path);
    invalidate_state_cache();
    get_state(custom_path)
}

pub fn update_plugin_storage(
    plugin_id: &str,
    entries: BTreeMap<String, serde_json::Value>,
    custom_path: Option<&str>,
) -> Result<AntigravityUiUpgradeState, String> {
    validate_safe_id(plugin_id)?;
    let user_data_dir = bettergravity_user_data_dir()?;
    let mut root = read_storage(&user_data_dir);
    if !root.is_object() {
        root = serde_json::json!({});
    }
    if let Some(root_obj) = root.as_object_mut() {
        let ns = root_obj
            .entry(plugin_id.to_string())
            .or_insert_with(|| serde_json::json!({}));
        if !ns.is_object() {
            *ns = serde_json::json!({});
        }
        if let Some(ns_obj) = ns.as_object_mut() {
            for (k, v) in entries {
                let key = if k.starts_with("setting:") {
                    k
                } else {
                    format!("setting:{k}")
                };
                ns_obj.insert(key, v);
            }
        }
    }
    write_storage(&user_data_dir, &root)?;
    if plugin_id == "gemini-api-key" || plugin_id == "ai-providers" {
        let _ = sync_amd_runtime_to_installation(custom_path);
    }
    invalidate_state_cache();
    get_state(custom_path)
}

pub fn read_theme_content(theme_id: &str) -> Result<String, String> {
    validate_safe_id(theme_id)?;
    let user_data_dir = bettergravity_user_data_dir()?;
    let themes_dir = user_data_dir.join("themes");
    let direct = themes_dir.join(theme_id);
    let target = if direct.is_file() {
        direct
    } else if direct.is_dir() && direct.join("theme.css").is_file() {
        direct.join("theme.css")
    } else if direct.is_dir() && direct.join("index.css").is_file() {
        direct.join("index.css")
    } else if themes_dir.join(format!("{theme_id}.css")).is_file() {
        themes_dir.join(format!("{theme_id}.css"))
    } else {
        return Err(format!("Không tìm thấy file theme `{theme_id}`."));
    };
    fs::read_to_string(&target).map_err(|e| format!("Không đọc được theme `{theme_id}`: {e}"))
}

pub fn save_theme_content(
    file_name: &str,
    css_content: &str,
    enable: bool,
    custom_path: Option<&str>,
) -> Result<AntigravityUiUpgradeState, String> {
    let trimmed = file_name.trim();
    validate_safe_id(trimmed)?;
    let normalized = if trimmed.ends_with(".css") {
        trimmed.to_string()
    } else {
        format!("{trimmed}.css")
    };
    let user_data_dir = bettergravity_user_data_dir()?;
    let themes_dir = user_data_dir.join("themes");
    fs::create_dir_all(&themes_dir).map_err(|e| format!("Không tạo được thư mục themes: {e}"))?;

    let direct = themes_dir.join(trimmed);
    let target_file = if direct.is_dir() && direct.join("theme.css").is_file() {
        direct.join("theme.css")
    } else if direct.is_dir() && direct.join("index.css").is_file() {
        direct.join("index.css")
    } else {
        themes_dir.join(&normalized)
    };
    fs::write(&target_file, css_content)
        .map_err(|e| format!("Không lưu được theme `{normalized}`: {e}"))?;
    invalidate_state_cache();

    if enable {
        let mut settings = read_settings(&user_data_dir);
        let enable_key = if direct.is_dir() {
            trimmed.to_string()
        } else {
            normalized
        };
        if !settings.themes.enabled.contains(&enable_key) {
            settings.themes.enabled.push(enable_key);
            write_settings(&user_data_dir, &settings)?;
        }
    }
    get_state(custom_path)
}

pub fn delete_theme(
    theme_id: &str,
    custom_path: Option<&str>,
) -> Result<AntigravityUiUpgradeState, String> {
    validate_safe_id(theme_id)?;
    let user_data_dir = bettergravity_user_data_dir()?;
    let themes_dir = user_data_dir.join("themes");
    let direct = themes_dir.join(theme_id);
    if direct.is_file() {
        fs::remove_file(&direct).map_err(|e| format!("Không xóa được theme: {e}"))?;
    } else if direct.is_dir() {
        fs::remove_dir_all(&direct).map_err(|e| format!("Không xóa được thư mục theme: {e}"))?;
    } else {
        let alt = themes_dir.join(format!("{theme_id}.css"));
        if alt.is_file() {
            fs::remove_file(&alt).map_err(|e| format!("Không xóa được theme: {e}"))?;
        }
    }
    let mut settings = read_settings(&user_data_dir);
    let stem = theme_id.trim_end_matches(".css");
    settings
        .themes
        .enabled
        .retain(|t| t != theme_id && t.trim_end_matches(".css") != stem);
    write_settings(&user_data_dir, &settings)?;
    get_state(custom_path)
}

pub fn read_plugin_files(plugin_id: &str) -> Result<PluginSourceFiles, String> {
    validate_safe_id(plugin_id)?;
    let user_data_dir = bettergravity_user_data_dir()?;
    let pdir = user_data_dir.join("plugins").join(plugin_id);
    if !pdir.is_dir() {
        return Err(format!("Không tìm thấy thư mục plugin `{plugin_id}`."));
    }
    let manifest_json = fs::read_to_string(pdir.join("plugin.json")).unwrap_or_else(|_| {
        serde_json::to_string_pretty(&serde_json::json!({
            "name": plugin_id,
            "description": "",
            "version": "2.0.0",
            "author": "Custom",
            "main": "index.js"
        }))
        .unwrap_or_default()
    });
    let parsed: serde_json::Value =
        serde_json::from_str(&manifest_json).unwrap_or_else(|_| serde_json::json!({}));
    let main_file = parsed
        .get("main")
        .and_then(|v| v.as_str())
        .unwrap_or("index.js")
        .to_string();
    let styles_file = parsed.get("styles").and_then(|v| {
        if let Some(s) = v.as_str() {
            Some(s.to_string())
        } else if let Some(arr) = v.as_array() {
            arr.first().and_then(|x| x.as_str()).map(|s| s.to_string())
        } else {
            None
        }
    });
    let script_js = fs::read_to_string(pdir.join(&main_file)).unwrap_or_default();
    let styles_css = styles_file
        .as_ref()
        .and_then(|sf| fs::read_to_string(pdir.join(sf)).ok())
        .unwrap_or_default();

    Ok(PluginSourceFiles {
        id: plugin_id.to_string(),
        manifest_json,
        script_js,
        styles_css,
        main_file,
        styles_file,
    })
}

pub fn save_plugin_files(
    plugin_id: &str,
    manifest_json: &str,
    script_js: &str,
    styles_css: Option<&str>,
    custom_path: Option<&str>,
) -> Result<AntigravityUiUpgradeState, String> {
    validate_safe_id(plugin_id)?;
    let parsed: serde_json::Value = serde_json::from_str(manifest_json)
        .map_err(|e| format!("plugin.json không đúng cú pháp JSON: {e}"))?;
    let main_file = parsed
        .get("main")
        .and_then(|v| v.as_str())
        .unwrap_or("index.js");
    validate_safe_id(main_file)?;

    let user_data_dir = bettergravity_user_data_dir()?;
    let pdir = user_data_dir.join("plugins").join(plugin_id);
    fs::create_dir_all(&pdir).map_err(|e| format!("Không tạo được thư mục plugin: {e}"))?;

    fs::write(pdir.join("plugin.json"), manifest_json)
        .map_err(|e| format!("Không lưu được plugin.json: {e}"))?;
    fs::write(pdir.join(main_file), script_js)
        .map_err(|e| format!("Không lưu được {main_file}: {e}"))?;
    invalidate_state_cache();

    if let Some(css) = styles_css {
        if let Some(sf) = parsed.get("styles").and_then(|v| v.as_str()) {
            if validate_safe_id(sf).is_ok() {
                fs::write(pdir.join(sf), css)
                    .map_err(|e| format!("Không lưu được {sf}: {e}"))?;
            }
        }
    }

    get_state(custom_path)
}

pub fn create_plugin_from_template(
    plugin_id: &str,
    name: &str,
    description: &str,
    author: &str,
    template: &str,
    enable_now: bool,
    custom_path: Option<&str>,
) -> Result<AntigravityUiUpgradeState, String> {
    let slug = plugin_id
        .trim()
        .to_ascii_lowercase()
        .replace(' ', "-");
    validate_safe_id(&slug)?;

    let display_name = if name.trim().is_empty() {
        slug.clone()
    } else {
        name.trim().to_string()
    };
    let desc = if description.trim().is_empty() {
        "Plugin JavaScript tùy chỉnh tạo từ AMD+ BetterGravity Studio.".to_string()
    } else {
        description.trim().to_string()
    };
    let auth = if author.trim().is_empty() {
        "AMD+ User".to_string()
    } else {
        author.trim().to_string()
    };

    let (manifest_val, script_js, styles_css) = match template {
        "react-fiber" => (
            serde_json::json!({
                "name": display_name,
                "description": desc,
                "version": "2.0.0",
                "author": auth,
                "main": "index.js"
            }),
            r#"// BetterGravity React Fiber & Function Patcher Template
// Đọc cây React qua data-testid và can thiệp hàm bằng plugin.patcher.before / after / instead

export async function start(plugin) {
  plugin.log.info("Khởi chạy plugin can thiệp React Fiber...");

  const inputBox = await plugin.dom.waitFor('[data-testid="agent-input-box"]');
  const props = plugin.react.getProps(inputBox);
  plugin.log.info("Props của agent-input-box:", Object.keys(props || {}));

  // Tìm component cha sở hữu callback onSubmit
  const owner = plugin.react.findOwner(inputBox, (fiber) => Boolean(fiber?.memoizedProps?.onSubmit));
  if (owner) {
    plugin.log.info("Đã tìm thấy React Fiber chủ quản onSubmit!");
  }

  // Quét toàn bộ hàng hội thoại trên sidebar bằng React Fiber
  const rows = plugin.react.findAll(document.body, (fiber) =>
    fiber?.memoizedProps?.["data-testid"] === "conversation-row-sidebar"
  );
  plugin.log.info(`Tìm thấy ${rows.length} conversation Fiber nodes.`);

  // Ví dụ can thiệp hàm an toàn (tự động gỡ khi plugin dừng)
  plugin.patcher.before(console, "warn", (ctx) => {
    if (typeof ctx.args[0] === "string" && ctx.args[0].includes("deprecated")) {
      // Có thể kiểm tra hoặc chỉnh sửa ctx.args tại đây
    }
  });
}

export function stop() {
  // BetterGravity tự động dọn dẹp mọi patcher & listener khi stop()
}
"#
            .to_string(),
            String::new(),
        ),
        "rpc-intercept" => (
            serde_json::json!({
                "name": display_name,
                "description": desc,
                "version": "2.0.0",
                "author": auth,
                "main": "index.js",
                "patches": [
                    {
                        "find": "id:\"openScheduledTasks\"",
                        "replace": [
                            { "match": "\"Scheduled Tasks\"", "with": "\"Scheduled Tasks\"", "all": false }
                        ]
                    }
                ]
            }),
            r#"// BetterGravity Connect-RPC & Network Interceptor Template
// Antigravity giao tiếp với Language Server qua connect-rpc (/exa.language_server_pb.LanguageServerService/*)

export function start(plugin) {
  plugin.log.info("Kích hoạt bộ lắng nghe & can thiệp Connect-RPC...");

  plugin.net.onFetch(async (request, next) => {
    const url = new URL(request.url);
    const method = url.pathname.split("/").pop() || "";

    // Ví dụ: Chặn sự kiện telemetry không cần thiết
    if (method === "RecordAnalyticsEvent") {
      return new Response(null, { status: 200 });
    }

    const started = performance.now();
    const response = await next(request);
    if (url.pathname.includes("LanguageServerService")) {
      const ms = Math.round(performance.now() - started);
      plugin.log.info(`[RPC] ${method} -> HTTP ${response.status} (${ms}ms)`);
    }
    return response;
  });
}

export function stop() {}
"#
            .to_string(),
            String::new(),
        ),
        _ => (
            serde_json::json!({
                "name": display_name,
                "description": desc,
                "version": "2.0.0",
                "author": auth,
                "main": "index.js",
                "styles": "styles.css"
            }),
            r#"// BetterGravity DOM & UI Hook Plugin Template
export function start(plugin) {
  plugin.log.info("Plugin DOM & UI đã khởi chạy!");

  const unsub = plugin.dom.observe('[data-testid="agent-input-box"]', (el) => {
    el.classList.add("amd-custom-enhanced-input");
  });

  return () => {
    if (typeof unsub === "function") unsub();
  };
}

export function stop() {}
"#
            .to_string(),
            r#"/* Stylesheet riêng của plugin (tự động nạp & hot-reload) */
.amd-custom-enhanced-input {
  border-radius: 16px !important;
  transition: box-shadow 0.2s ease !important;
}
.amd-custom-enhanced-input:focus-within {
  box-shadow: 0 0 22px rgba(99, 102, 241, 0.35) !important;
}
"#
            .to_string(),
        ),
    };

    let manifest_json = serde_json::to_string_pretty(&manifest_val)
        .map_err(|e| format!("Lỗi tạo manifest JSON: {e}"))?;

    let state = save_plugin_files(
        &slug,
        &manifest_json,
        &script_js,
        if styles_css.is_empty() {
            None
        } else {
            Some(&styles_css)
        },
        custom_path,
    )?;

    if enable_now {
        let user_data_dir = bettergravity_user_data_dir()?;
        let mut settings = read_settings(&user_data_dir);
        if !settings.plugins.enabled.contains(&slug) {
            settings.plugins.enabled.push(slug);
        }
        if template == "rpc-intercept" {
            settings.plugins.developer_mode = true;
        }
        write_settings(&user_data_dir, &settings)?;
        return get_state(custom_path);
    }

    Ok(state)
}

pub fn delete_plugin(
    plugin_id: &str,
    custom_path: Option<&str>,
) -> Result<AntigravityUiUpgradeState, String> {
    validate_safe_id(plugin_id)?;
    let user_data_dir = bettergravity_user_data_dir()?;
    let pdir = user_data_dir.join("plugins").join(plugin_id);
    if pdir.is_dir() {
        fs::remove_dir_all(&pdir).map_err(|e| format!("Không xóa được plugin `{plugin_id}`: {e}"))?;
    }
    let mut settings = read_settings(&user_data_dir);
    settings.plugins.enabled.retain(|p| p != plugin_id);
    write_settings(&user_data_dir, &settings)?;
    get_state(custom_path)
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

pub fn refresh_community_catalog(
    custom_path: Option<&str>,
) -> Result<AntigravityUiUpgradeState, String> {
    let user_data_dir = bettergravity_user_data_dir()?;
    let _ = ensure_builtin_catalog_extracted(&user_data_dir);
    invalidate_state_cache();
    get_state(custom_path)
}

pub fn install_community_item(
    kind: &str,
    id: &str,
    auto_enable: bool,
    custom_path: Option<&str>,
) -> Result<AntigravityUiUpgradeState, String> {
    validate_safe_id(id)?;
    let user_data_dir = bettergravity_user_data_dir()?;
    let state_now = get_state(custom_path)?;
    let entry = state_now
        .community_items
        .into_iter()
        .find(|item| item.kind == kind && item.id == id)
        .ok_or_else(|| format!("Không tìm thấy mục tích hợp `{kind}/{id}` trong gói AMD+."))?;

    let dest_root = if kind == "theme" {
        user_data_dir.join("themes")
    } else {
        user_data_dir.join("plugins").join(id)
    };
    fs::create_dir_all(&dest_root)
        .map_err(|e| format!("Không tạo được thư mục cài đặt: {e}"))?;

    let mut installed_theme_key = format!("{id}.css");

    for file_entry in &entry.files {
        let rel_path = file_entry.path.replace('\\', "/");
        if rel_path.contains("..") {
            return Err(format!("Đường dẫn tệp không an toàn: {rel_path}"));
        }

        // 100% offline embedded AMD+ built-in bundle — never downloads from GitHub
        let bytes = read_embedded_community_file(&rel_path)
            .filter(|buf| {
                file_entry.sha256.is_empty()
                    || sha256_hex(buf).eq_ignore_ascii_case(&file_entry.sha256)
            })
            .ok_or_else(|| {
                format!("Không tìm thấy tệp nội bộ `{rel_path}` trong gói tích hợp AMD+.")
            })?;

        let target_path = if kind == "theme" {
            let trimmed = rel_path
                .strip_prefix("community/themes/")
                .unwrap_or(&rel_path);
            if let Some(first_seg) = trimmed.split('/').next() {
                installed_theme_key = first_seg.to_string();
            }
            dest_root.join(trimmed)
        } else {
            let prefix = format!("community/plugins/{id}/");
            let trimmed = rel_path
                .strip_prefix(&prefix)
                .or_else(|| rel_path.strip_prefix("community/plugins/"))
                .unwrap_or(&rel_path);
            dest_root.join(trimmed)
        };

        if let Some(parent) = target_path.parent() {
            fs::create_dir_all(parent).ok();
        }
        fs::write(&target_path, &bytes)
            .map_err(|e| format!("Không ghi được {}: {e}", target_path.display()))?;
    }

    if auto_enable {
        let mut settings = read_settings(&user_data_dir);
        if kind == "theme" {
            if !settings.themes.enabled.contains(&installed_theme_key) {
                settings.themes.enabled.push(installed_theme_key);
            }
        } else {
            if !settings.plugins.enabled.contains(&id.to_string()) {
                settings.plugins.enabled.push(id.to_string());
            }
            // BetterGravity runtime keeps every plugin inert unless developerMode is ON
            settings.plugins.developer_mode = true;
        }
        write_settings(&user_data_dir, &settings)?;
        if id == "pets" {
            let _ = ensure_default_pet_seeded(&user_data_dir);
            sync_hatch_pet_skill_registration(&user_data_dir, true);
        }
    }

    invalidate_state_cache();
    get_state(custom_path)
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    if !src.exists() {
        return Ok(());
    }
    fs::create_dir_all(dst).map_err(|e| format!("Không tạo được {}: {e}", dst.display()))?;
    for entry in fs::read_dir(src)
        .map_err(|e| format!("Không đọc được {}: {e}", src.display()))?
        .flatten()
    {
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if from.is_dir() {
            copy_dir_recursive(&from, &to)?;
        } else {
            fs::copy(&from, &to).map_err(|e| format!("Không sao chép {}: {e}", from.display()))?;
        }
    }
    Ok(())
}

fn close_antigravity_desktop_for_restore() {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let _ = Command::new("taskkill")
            .args(["/IM", "Antigravity.exe", "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        // Chờ Windows nhả file lock trên app.asar & runtime/*.cjs
        std::thread::sleep(Duration::from_millis(900));
    }
    #[cfg(target_os = "macos")]
    {
        let _ = Command::new("pkill").args(["-f", "Antigravity"]).output();
        std::thread::sleep(Duration::from_millis(700));
    }
    #[cfg(target_os = "linux")]
    {
        let _ = Command::new("pkill").args(["-f", "antigravity"]).output();
        std::thread::sleep(Duration::from_millis(700));
    }
}

fn launch_antigravity_desktop(target_dir: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x00000008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x00000200;
        let exe = target_dir.join("Antigravity.exe");
        if !exe.is_file() {
            return Err(format!("Không tìm thấy Antigravity.exe tại `{}`.", exe.display()));
        }
        let profile = dirs::config_dir()
            .map(|d| d.join("Antigravity").to_string_lossy().to_string())
            .unwrap_or_else(|| "default".to_string());
        crate::modules::antigravity_composer_status::launch(&profile, &[], |launch_args| {
            let child = Command::new(&exe)
                .current_dir(target_dir)
                .args(launch_args)
                .creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP)
                .spawn()
                .map_err(|e| format!("Không thể tự mở lại Antigravity Desktop: {e}"))?;
            Ok(child.id())
        })
        .map(|_| ())
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg("-a")
            .arg(target_dir)
            .spawn()
            .map_err(|e| format!("Không thể tự mở lại Antigravity Desktop: {e}"))?;
        Ok(())
    }
    #[cfg(target_os = "linux")]
    {
        let bin = target_dir.join("antigravity");
        Command::new(&bin)
            .current_dir(target_dir)
            .spawn()
            .map_err(|e| format!("Không thể tự mở lại Antigravity Desktop: {e}"))?;
        Ok(())
    }
}

fn prune_old_auto_backups(backups_root: &Path, keep_max: usize) {
    let Ok(entries) = fs::read_dir(backups_root) else {
        return;
    };
    let mut autos: Vec<(String, PathBuf)> = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_dir() {
            continue;
        }
        let meta_path = p.join("snapshot-meta.json");
        let is_auto = fs::read_to_string(&meta_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
            .and_then(|v| v.get("isAuto").and_then(|b| b.as_bool()))
            .unwrap_or(false);
        if is_auto {
            let name = p
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_string();
            autos.push((name, p));
        }
    }
    if autos.len() <= keep_max {
        return;
    }
    autos.sort_by(|a, b| b.0.cmp(&a.0));
    for (_, old_path) in autos.into_iter().skip(keep_max) {
        let _ = fs::remove_dir_all(old_path);
    }
}

fn create_backup_snapshot_internal(
    label: Option<&str>,
    custom_path: Option<&str>,
    is_auto: bool,
) -> Result<PathBuf, String> {
    let user_data_dir = bettergravity_user_data_dir()?;
    let backups_root = user_data_dir.join("amd-backups");
    let ts_base = Utc::now().format("%Y%m%d-%H%M%S").to_string();
    let mut ts = ts_base.clone();
    let mut suffix = 1usize;
    while backups_root.join(&ts).exists() {
        ts = format!("{ts_base}-{suffix}");
        suffix += 1;
    }
    let snap_dir = backups_root.join(&ts);
    fs::create_dir_all(&snap_dir)
        .map_err(|e| format!("Không tạo được thư mục sao lưu: {e}"))?;

    for fname in ["settings.json", "storage.json"] {
        let src = user_data_dir.join(fname);
        if src.is_file() {
            let _ = fs::copy(&src, snap_dir.join(fname));
        }
    }
    copy_dir_recursive(&user_data_dir.join("themes"), &snap_dir.join("themes"))?;
    copy_dir_recursive(&user_data_dir.join("plugins"), &snap_dir.join("plugins"))?;

    // Sao lưu luôn app.asar và thư mục runtime của Antigravity Desktop để khôi phục trọn vẹn 1 chạm
    let mut has_asar = false;
    let mut has_runtime = false;
    let inspection = inspect_installation(custom_path);
    if let Some(target_str) = inspection.detected_path.as_deref() {
        if let Some(res_dir) = resolve_resources_dir(Path::new(target_str)) {
            let asar_src = res_dir.join("app.asar");
            if asar_src.is_file() && fs::copy(&asar_src, snap_dir.join("app.asar")).is_ok() {
                has_asar = true;
            }
            let rt_src = res_dir.join(".bettergravity").join("runtime");
            if rt_src.is_dir() && copy_dir_recursive(&rt_src, &snap_dir.join("engine-runtime")).is_ok() {
                has_runtime = true;
            }
        }
    }

    let nice_label = label
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("Bản sao lưu AMD+ Engine ({ts})"));

    let meta = serde_json::json!({
        "id": ts,
        "label": nice_label,
        "createdAt": Utc::now().to_rfc3339(),
        "isAuto": is_auto,
        "hasAsar": has_asar,
        "hasRuntime": has_runtime,
        "hostVersion": inspection.host_version,
    });
    let _ = fs::write(
        snap_dir.join("snapshot-meta.json"),
        serde_json::to_string_pretty(&meta).unwrap_or_default(),
    );

    if is_auto {
        prune_old_auto_backups(&backups_root, 15);
    }
    invalidate_state_cache();
    Ok(snap_dir)
}

pub fn create_backup(
    label: Option<&str>,
    custom_path: Option<&str>,
) -> Result<AntigravityUiUpgradeState, String> {
    create_backup_snapshot_internal(label, custom_path, false)?;
    get_state(custom_path)
}

pub fn restore_backup(
    backup_id: &str,
    custom_path: Option<&str>,
) -> Result<AntigravityUiUpgradeState, String> {
    let user_data_dir = bettergravity_user_data_dir()?;
    let inspection = inspect_installation(custom_path);
    let detected_target = inspection.detected_path.clone();

    if let Some(snap_id) = backup_id.strip_prefix("snapshot:") {
        validate_safe_id(snap_id)?;
        let snap_dir = user_data_dir.join("amd-backups").join(snap_id);
        if !snap_dir.is_dir() {
            return Err(format!("Không tìm thấy bản sao lưu `{snap_id}`."));
        }

        let snap_asar = snap_dir.join("app.asar");
        let snap_runtime = snap_dir.join("engine-runtime");
        let restores_engine_files = snap_asar.is_file() || snap_runtime.is_dir();

        // Luôn đóng gọn Antigravity trước khi khôi phục để đảm bảo nhả lock tệp và mở lại sạch sẽ
        close_antigravity_desktop_for_restore();

        for fname in ["settings.json", "storage.json"] {
            let src = snap_dir.join(fname);
            if src.is_file() {
                fs::copy(&src, user_data_dir.join(fname))
                    .map_err(|e| format!("Lỗi khôi phục {fname}: {e}"))?;
            }
        }
        if snap_dir.join("themes").is_dir() {
            let dst = user_data_dir.join("themes");
            if dst.is_dir() {
                let _ = fs::remove_dir_all(&dst);
            }
            copy_dir_recursive(&snap_dir.join("themes"), &dst)?;
        }
        if snap_dir.join("plugins").is_dir() {
            let dst = user_data_dir.join("plugins");
            if dst.is_dir() {
                let _ = fs::remove_dir_all(&dst);
            }
            copy_dir_recursive(&snap_dir.join("plugins"), &dst)?;
        }

        if restores_engine_files {
            if let Some(target_str) = detected_target.as_deref() {
                if let Some(res_dir) = resolve_resources_dir(Path::new(target_str)) {
                    if snap_runtime.is_dir() {
                        let dst_rt = res_dir.join(".bettergravity").join("runtime");
                        if dst_rt.is_dir() {
                            let _ = fs::remove_dir_all(&dst_rt);
                        }
                        copy_dir_recursive(&snap_runtime, &dst_rt)?;
                    }
                    if snap_asar.is_file() {
                        fs::copy(&snap_asar, res_dir.join("app.asar")).map_err(|e| {
                            format!("Không ghi đè được app.asar khi khôi phục: {e}")
                        })?;
                    }
                }
            }
        }

        invalidate_state_cache();
        if let Some(target_str) = detected_target.as_deref() {
            let _ = launch_antigravity_desktop(Path::new(target_str));
        }
        return get_state(custom_path);
    }

    if let Some(asar_name) = backup_id.strip_prefix("asar:") {
        validate_safe_id(asar_name)?;
        let target_str = detected_target
            .ok_or_else(|| "Không xác định được thư mục Antigravity để khôi phục ASAR.".to_string())?;
        let target_path = Path::new(&target_str);
        let res_dir = resolve_resources_dir(target_path)
            .ok_or_else(|| "Không tìm thấy thư mục resources của Antigravity.".to_string())?;
        let src = res_dir
            .join(".bettergravity")
            .join("backups")
            .join(asar_name);
        if !src.is_file() {
            return Err(format!("Không tìm thấy file ASAR backup `{asar_name}`."));
        }
        close_antigravity_desktop_for_restore();
        fs::copy(&src, res_dir.join("app.asar"))
            .map_err(|e| format!("Không ghi đè được app.asar (hãy đóng Antigravity trước): {e}"))?;
        invalidate_state_cache();
        let _ = launch_antigravity_desktop(target_path);
        return get_state(custom_path);
    }

    Err(format!("Định dạng mã sao lưu không hợp lệ: `{backup_id}`"))
}

pub fn delete_backup(
    backup_id: &str,
    custom_path: Option<&str>,
) -> Result<AntigravityUiUpgradeState, String> {
    let user_data_dir = bettergravity_user_data_dir()?;

    if let Some(snap_id) = backup_id.strip_prefix("snapshot:") {
        validate_safe_id(snap_id)?;
        let snap_dir = user_data_dir.join("amd-backups").join(snap_id);
        if !snap_dir.is_dir() {
            return Err(format!("Không tìm thấy bản sao lưu `{snap_id}` để xóa."));
        }
        fs::remove_dir_all(&snap_dir)
            .map_err(|e| format!("Không thể xóa bản sao lưu `{snap_id}`: {e}"))?;
        invalidate_state_cache();
        return get_state(custom_path);
    }

    if let Some(asar_name) = backup_id.strip_prefix("asar:") {
        validate_safe_id(asar_name)?;
        let inspection = inspect_installation(custom_path);
        let target_str = inspection
            .detected_path
            .ok_or_else(|| "Không xác định được thư mục Antigravity để xóa bản sao lưu ASAR.".to_string())?;
        let res_dir = resolve_resources_dir(Path::new(&target_str))
            .ok_or_else(|| "Không tìm thấy thư mục resources của Antigravity.".to_string())?;
        let target_file = res_dir
            .join(".bettergravity")
            .join("backups")
            .join(asar_name);
        if !target_file.is_file() {
            return Err(format!("Không tìm thấy tệp sao lưu ASAR `{asar_name}`."));
        }
        fs::remove_file(&target_file)
            .map_err(|e| format!("Không thể xóa tệp sao lưu ASAR `{asar_name}`: {e}"))?;
        invalidate_state_cache();
        return get_state(custom_path);
    }

    Err(format!("Định dạng mã sao lưu không hợp lệ: `{backup_id}`"))
}

pub fn check_upstream_release(custom_path: Option<&str>) -> Result<UpstreamReleaseInfo, String> {
    let inspection = inspect_installation(custom_path);
    let installed_ver = inspection.installed_runtime_version.clone();
    let update_available = inspection.patch_status == "needs_repair"
        || (inspection.patch_status == "patched" && !inspection.runtime_in_sync);

    Ok(UpstreamReleaseInfo {
        current_bundled_version: BUNDLED_RUNTIME_VERSION.to_string(),
        installed_runtime_version: installed_ver,
        latest_tag: format!("v{BUNDLED_RUNTIME_VERSION}"),
        published_at: None,
        html_url: String::new(),
        release_notes: "AMD+ Antigravity Engine v2.0.0 — Tối ưu Context chuyên sâu (Zero-Overlap với agy-fast), Clean Task Fork, Structured /compact, Explicit Gemini BYOK Context Caching, Live Prefix Alignment & Cache TTL HUD, cùng trọn bộ Việt hóa Antigravity, Ảnh nền/GIF, Mod Khung Chat và Desktop Pets.".to_string(),
        update_available,
    })
}

fn wallpaper_mime_for_ext(ext: &str) -> Option<(&'static str, bool, bool)> {
    match ext.to_ascii_lowercase().as_str() {
        "gif" => Some(("image/gif", true, false)),
        "webp" => Some(("image/webp", true, false)),
        "apng" => Some(("image/apng", true, false)),
        "png" => Some(("image/png", false, false)),
        "jpg" | "jpeg" => Some(("image/jpeg", false, false)),
        "mp4" => Some(("video/mp4", true, true)),
        "webm" => Some(("video/webm", true, true)),
        _ => None,
    }
}

fn scan_wallpapers(user_data_dir: &Path) -> Vec<WallpaperItemInfo> {
    let wp_dir = user_data_dir.join("wallpapers");
    let mut list = Vec::new();
    let Ok(entries) = fs::read_dir(&wp_dir) else {
        return list;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(file_name) = path.file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        if file_name.starts_with('.') {
            continue;
        }
        let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
        let Some((mime, is_animated, is_video)) = wallpaper_mime_for_ext(ext) else {
            continue;
        };
        let size_bytes = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        list.push(WallpaperItemInfo {
            file_name: file_name.to_string(),
            full_path: path.to_string_lossy().to_string(),
            mime_type: mime.to_string(),
            size_bytes,
            is_animated,
            is_video,
        });
    }
    list.sort_by(|a, b| a.file_name.cmp(&b.file_name));
    list
}

pub fn import_wallpaper(
    source_path: &str,
    custom_path: Option<&str>,
) -> Result<AntigravityUiUpgradeState, String> {
    let src = PathBuf::from(source_path.trim());
    if !src.is_file() {
        return Err("Không tìm thấy tệp ảnh/GIF nguồn.".to_string());
    }
    let ext = src
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if wallpaper_mime_for_ext(&ext).is_none() {
        return Err("Định dạng không hỗ trợ. Hãy chọn GIF, WebP, PNG, JPG, MP4 hoặc WebM.".to_string());
    }
    let meta = fs::metadata(&src).map_err(|e| format!("Không đọc được thông tin tệp: {e}"))?;
    if meta.len() > 30 * 1024 * 1024 {
        return Err("Tệp ảnh nền vượt quá giới hạn 30 MB.".to_string());
    }

    let user_data_dir = bettergravity_user_data_dir()?;
    let wp_dir = user_data_dir.join("wallpapers");
    fs::create_dir_all(&wp_dir).map_err(|e| format!("Không tạo được thư mục wallpapers: {e}"))?;

    let stem_raw = src
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("wallpaper");
    let safe_stem: String = stem_raw
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .take(48)
        .collect();
    let stem = if safe_stem.trim_matches('_').is_empty() {
        "wallpaper".to_string()
    } else {
        safe_stem
    };
    let stamp = Utc::now().format("%Y%m%d%H%M%S");
    let file_name = format!("{stem}-{stamp}.{ext}");
    let dst = wp_dir.join(&file_name);

    let bytes = fs::read(&src).map_err(|e| format!("Không đọc được tệp nguồn: {e}"))?;
    write_file_atomic(&dst, &bytes).map_err(|e| format!("Không lưu được ảnh nền: {e}"))?;

    let mut storage = read_storage(&user_data_dir);
    if !storage.is_object() {
        storage = serde_json::json!({});
    }
    if let Some(root) = storage.as_object_mut() {
        let ns = root
            .entry("wallpaper-studio".to_string())
            .or_insert_with(|| serde_json::json!({}));
        if let Some(obj) = ns.as_object_mut() {
            obj.insert("setting:sourceType".to_string(), serde_json::json!("local"));
            obj.insert("setting:localFile".to_string(), serde_json::json!(file_name));
            obj.remove("sourceType");
            obj.remove("localFile");
        }
    }
    write_storage(&user_data_dir, &storage)?;

    provision_builtin_item_offline(&user_data_dir, "plugin", "wallpaper-studio");
    let mut settings = read_settings(&user_data_dir);
    settings.plugins.developer_mode = true;
    if !settings.plugins.enabled.iter().any(|p| p == "wallpaper-studio") {
        settings.plugins.enabled.push("wallpaper-studio".to_string());
        write_settings(&user_data_dir, &settings)?;
    }

    let _ = sync_amd_runtime_to_installation(custom_path);
    invalidate_state_cache();
    get_state(custom_path)
}

pub fn delete_wallpaper(
    file_name: &str,
    custom_path: Option<&str>,
) -> Result<AntigravityUiUpgradeState, String> {
    let clean = file_name.trim();
    if clean.is_empty()
        || clean.contains('/')
        || clean.contains('\\')
        || clean.contains("..")
        || clean.starts_with('.')
    {
        return Err("Tên tệp ảnh nền không hợp lệ.".to_string());
    }
    let user_data_dir = bettergravity_user_data_dir()?;
    let target = user_data_dir.join("wallpapers").join(clean);
    if target.is_file() {
        let _ = fs::remove_file(&target);
    }
    let mut storage = read_storage(&user_data_dir);
    if let Some(obj) = storage.get_mut("wallpaper-studio").and_then(|v| v.as_object_mut()) {
        let cur_file = obj
            .get("setting:localFile")
            .or_else(|| obj.get("localFile"))
            .and_then(|v| v.as_str());
        if cur_file == Some(clean) {
            obj.insert("setting:localFile".to_string(), serde_json::json!(""));
            obj.insert("setting:sourceType".to_string(), serde_json::json!("preset"));
            obj.remove("localFile");
            obj.remove("sourceType");
            let _ = write_storage(&user_data_dir, &storage);
        }
    }
    invalidate_state_cache();
    get_state(custom_path)
}

pub fn get_wallpaper_data_url(file_name: &str) -> Result<String, String> {
    let clean = file_name.trim();
    if clean.is_empty()
        || clean.contains('/')
        || clean.contains('\\')
        || clean.contains("..")
        || clean.starts_with('.')
    {
        return Err("Tên tệp ảnh nền không hợp lệ.".to_string());
    }
    let user_data_dir = bettergravity_user_data_dir()?;
    let target = user_data_dir.join("wallpapers").join(clean);
    if !target.is_file() {
        return Err("Không tìm thấy tệp ảnh nền.".to_string());
    }
    let ext = target.extension().and_then(|e| e.to_str()).unwrap_or("");
    let Some((mime, _, _)) = wallpaper_mime_for_ext(ext) else {
        return Err("Định dạng tệp không hợp lệ.".to_string());
    };
    let meta = fs::metadata(&target).map_err(|e| format!("Lỗi đọc metadata: {e}"))?;
    if meta.len() > 20 * 1024 * 1024 {
        return Err("Tệp quá lớn để xem trước trực tiếp (>20 MB).".to_string());
    }
    let bytes = fs::read(&target).map_err(|e| format!("Không đọc được ảnh nền: {e}"))?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:{mime};base64,{b64}"))
}

fn legacy_langpack_pid_file() -> PathBuf {
    std::env::temp_dir().join("antigravity-langpack-daemon.pid")
}

fn detect_legacy_langpack_daemon() -> bool {
    if legacy_langpack_pid_file().is_file() {
        return true;
    }
    if let Some(home) = dirs::home_dir() {
        let cfg_path = home.join(".antigravity-langpack").join("dict").join("config.json");
        if let Ok(raw) = fs::read_to_string(&cfg_path) {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                if val.get("enabled").and_then(|v| v.as_bool()) == Some(true) {
                    return true;
                }
            }
        }
    }
    false
}

pub fn stop_legacy_langpack_daemon(
    custom_path: Option<&str>,
) -> Result<AntigravityUiUpgradeState, String> {
    let pid_file = legacy_langpack_pid_file();
    if let Ok(raw) = fs::read_to_string(&pid_file) {
        if let Ok(pid) = raw.trim().parse::<u32>() {
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                const CREATE_NO_WINDOW: u32 = 0x0800_0000;
                let _ = Command::new("taskkill")
                    .args(["/PID", &pid.to_string(), "/F"])
                    .creation_flags(CREATE_NO_WINDOW)
                    .output();
            }
            #[cfg(not(target_os = "windows"))]
            {
                let _ = Command::new("kill").args(["-TERM", &pid.to_string()]).output();
            }
        }
        let _ = fs::remove_file(&pid_file);
    }

    if let Some(home) = dirs::home_dir() {
        let cfg_path = home.join(".antigravity-langpack").join("dict").join("config.json");
        if let Ok(raw) = fs::read_to_string(&cfg_path) {
            if let Ok(mut val) = serde_json::from_str::<serde_json::Value>(&raw) {
                if let Some(obj) = val.as_object_mut() {
                    obj.insert("enabled".to_string(), serde_json::json!(false));
                    obj.insert("autoRelaunchCdp".to_string(), serde_json::json!(false));
                }
                if let Ok(text) = serde_json::to_string_pretty(&val) {
                    let _ = write_file_atomic(&cfg_path, format!("{text}\n").as_bytes());
                }
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(app_data) = dirs::config_dir() {
            let startup_vbs = app_data
                .join("Microsoft")
                .join("Windows")
                .join("Start Menu")
                .join("Programs")
                .join("Startup")
                .join("antigravity-langpack.vbs");
            if startup_vbs.is_file() {
                let _ = fs::remove_file(&startup_vbs);
            }
        }
    }

    invalidate_state_cache();
    get_state(custom_path)
}

fn ai_language_rule_copy(locale: &str) -> Option<&'static str> {
    match locale {
        "vi" => Some("Luôn sử dụng 100% Tiếng Việt tự nhiên cho toàn bộ: (1) quá trình suy luận nội bộ và bản tóm tắt suy nghĩ (Thinking), (2) thông báo trạng thái đang làm dự án (`update_focus`, `update_steps`), (3) nhãn tóm tắt mọi lời gọi công cụ & lệnh (`toolSummary`), (4) tên vai trò subagent và (5) toàn bộ câu trả lời & tài liệu cho người dùng. Tuyệt đối không lẫn tiếng Trung hoặc tiếng Anh vào câu mô tả; chỉ giữ nguyên tiếng Anh cho tên biến/hàm mã nguồn, đường dẫn tệp, tên API, tham số CLI và thông báo lỗi gốc."),
        _ => None,
    }
}

fn write_ai_language_rule_file(locale: &str, enabled: bool) {
    let Some(home) = dirs::home_dir() else {
        return;
    };
    let rules_dir = home.join(".gemini").join("config").join("rules");
    let rule_path = rules_dir.join("99_antigravity_langpack_lang.md");
    let Some(copy) = ai_language_rule_copy(locale) else {
        if rule_path.is_file() {
            let _ = fs::remove_file(&rule_path);
        }
        return;
    };
    if !enabled || locale == "en" {
        if rule_path.is_file() {
            let _ = fs::remove_file(&rule_path);
        }
        return;
    }
    let content = format!(
        "---\ntrigger: always_on\n---\n<!-- amd-antigravity-langpack:syncAiOutputLang -->\n# AI Thinking, Progress & Output Language ({locale})\n\n- {copy}\n"
    );
    let _ = fs::create_dir_all(&rules_dir);
    let _ = write_file_atomic(&rule_path, content.as_bytes());
}

fn sync_ide_argv_locale(locale: &str) {
    let Some(home) = dirs::home_dir() else {
        return;
    };
    let ide_loc = if locale == "en" { "en" } else { "vi" };
    let argv_path = home.join(".antigravity").join("argv.json");
    if !argv_path.parent().map(|p| p.exists()).unwrap_or(false) {
        return;
    }
    let existing = fs::read_to_string(&argv_path).unwrap_or_default();
    let updated = if existing.trim().is_empty() {
        format!("{{\n\t\"locale\": \"{ide_loc}\"\n}}\n")
    } else if let Ok(mut parsed) = serde_json::from_str::<serde_json::Value>(&existing) {
        if let Some(obj) = parsed.as_object_mut() {
            obj.insert("locale".to_string(), serde_json::json!(ide_loc));
        }
        serde_json::to_string_pretty(&parsed).unwrap_or(existing)
    } else {
        existing
    };
    let _ = write_file_atomic(&argv_path, updated.as_bytes());
}

pub fn sync_langpack_config(
    _locale: &str,
    sync_ai_output_lang: bool,
    auto_translate_thinking: bool,
    enable_plugin: bool,
    _stop_legacy_daemon: bool,
    sync_ide: bool,
    custom_path: Option<&str>,
) -> Result<AntigravityUiUpgradeState, String> {
    // Mọi cấu hình đều chuẩn hóa về Tiếng Việt ("vi"); bật/tắt thông qua enable_plugin
    let clean_locale = "vi";

    if enable_plugin {
        let _ = stop_legacy_langpack_daemon(custom_path);
    }

    let user_data_dir = bettergravity_user_data_dir()?;
    if enable_plugin {
        provision_builtin_item_offline(&user_data_dir, "plugin", "langpack");
    }

    let mut storage = read_storage(&user_data_dir);
    if !storage.is_object() {
        storage = serde_json::json!({});
    }
    if let Some(root) = storage.as_object_mut() {
        let ns = root
            .entry("langpack".to_string())
            .or_insert_with(|| serde_json::json!({}));
        if let Some(obj) = ns.as_object_mut() {
            obj.insert("locale".to_string(), serde_json::json!(clean_locale));
            if obj.contains_key("setting:locale") {
                obj.insert("setting:locale".to_string(), serde_json::json!(clean_locale));
            }
            obj.insert("syncAiOutputLang".to_string(), serde_json::json!(sync_ai_output_lang));
            obj.insert("autoTranslateThinking".to_string(), serde_json::json!(auto_translate_thinking));
            obj.insert("syncIde".to_string(), serde_json::json!(sync_ide));
        }
    }
    write_storage(&user_data_dir, &storage)?;

    let mut settings = read_settings(&user_data_dir);
    if enable_plugin {
        settings.plugins.developer_mode = true;
        if !settings.plugins.enabled.iter().any(|p| p == "langpack") {
            settings.plugins.enabled.push("langpack".to_string());
        }
    } else {
        settings.plugins.enabled.retain(|p| p != "langpack");
    }
    write_settings(&user_data_dir, &settings)?;

    write_ai_language_rule_file(clean_locale, enable_plugin && sync_ai_output_lang);
    if sync_ide {
        sync_ide_argv_locale(if enable_plugin { clean_locale } else { "en" });
    }

    let _ = sync_amd_runtime_to_installation(custom_path);
    invalidate_state_cache();
    get_state(custom_path)
}

#[cfg(test)]
mod ui_upgrade_perf_tests {
    use super::*;
    use crate::models::quota::{
        CreditInfo, ModelQuota, QuotaData, QuotaSummaryGroup, QuotaSummaryWindow,
    };

    #[test]
    fn memoized_archive_revision_tags_match_fresh_computation() {
        assert_eq!(
            patcher_archive_revision_tag(),
            archive_revision_tag(BETTERGRAVITY_PATCHER_ZIP)
        );
        assert_eq!(
            community_archive_revision_tag(),
            archive_revision_tag(BETTERGRAVITY_COMMUNITY_ZIP)
        );
        assert!(std::ptr::eq(
            patcher_archive_revision_tag(),
            patcher_archive_revision_tag()
        ));
        assert!(std::ptr::eq(
            community_archive_revision_tag(),
            community_archive_revision_tag()
        ));
    }

    #[test]
    fn quota_content_unchanged_ignores_timestamps_and_detects_semantic_changes() {
        let mut base = QuotaData::new();
        base.last_updated = 100;
        base.quota_summary_updated_at = Some(100);
        base.subscription_tier = Some("PRO".to_string());
        base.models.push(ModelQuota {
            name: "gemini-3-pro".to_string(),
            display_name: Some("Gemini 3 Pro".to_string()),
            percentage: 80,
            reset_time: "2026-12-14T10:00:00Z".to_string(),
            summary_exhausted: Some(false),
        });
        base.credits.push(CreditInfo {
            credit_type: "PROMPT".to_string(),
            credit_amount: Some("500".to_string()),
            minimum_credit_amount_for_usage: None,
        });
        base.quota_summary_groups = Some(vec![QuotaSummaryGroup {
            id: "gemini".to_string(),
            name: "Gemini".to_string(),
            models: vec!["gemini-3-pro".to_string()],
            windows: vec![QuotaSummaryWindow {
                id: "gemini_5h".to_string(),
                period: "5h".to_string(),
                percentage: 80,
                reset_time: "2026-12-14T10:00:00Z".to_string(),
                summary_exhausted: Some(false),
            }],
        }]);

        let mut same_semantic = base.clone();
        same_semantic.last_updated = 999;
        same_semantic.quota_summary_updated_at = Some(999);
        assert!(quota_content_unchanged(&base, &same_semantic));

        let mut pct_changed = same_semantic.clone();
        pct_changed.models[0].percentage = 79;
        assert!(!quota_content_unchanged(&base, &pct_changed));

        let mut window_changed = same_semantic.clone();
        window_changed.quota_summary_groups.as_mut().unwrap()[0].windows[0].percentage = 75;
        assert!(!quota_content_unchanged(&base, &window_changed));

        let mut credit_changed = same_semantic.clone();
        credit_changed.credits[0].credit_amount = Some("490".to_string());
        assert!(!quota_content_unchanged(&base, &credit_changed));

        let mut forbidden_changed = same_semantic.clone();
        forbidden_changed.is_forbidden = true;
        assert!(!quota_content_unchanged(&base, &forbidden_changed));
    }
}
