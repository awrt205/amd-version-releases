//! Antigravity local token usage module.
//!
//! Scans the primary Antigravity data directory and managed instance data read-only,
//! caching file fingerprints inside Amdpit Tools' own data folder (`antigravity_token_usage/`).
//!
//! Concurrency design:
//! - `SNAPSHOT_STORE` (`RwLock<Option<SnapshotEntry>>`): Lock-free/shared read path for
//!   `query_token_usage` and `get_conversation_detail` — NEVER blocked by an active background scan
//!   once a snapshot exists!
//! - `SCAN_COORDINATOR` (`Mutex<Option<ScannerState>>`): Single-flight scan serializer that
//!   coalesces concurrent or back-to-back incremental `sync_token_usage(false)` requests within
//!   `RECENT_SCAN_REUSE_WINDOW`.

mod account_cost;
pub mod aggregator;
pub mod audit;
pub mod models;
pub mod pricing;
pub mod protobuf;
pub mod quota_calibration;
pub mod rehydrate;
pub mod scanner;
pub mod types;
pub(crate) use account_cost::{
    observe_desktop_usage, query_account_window_costs, AccountWindow, AccountWindowCost,
};
pub use quota_calibration::{
    analyze_quota_capacity, QuotaCalibrationRequest, QuotaCalibrationResponse,
};

use std::collections::HashMap;
#[cfg(target_os = "windows")]
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex, OnceLock, RwLock};
use std::time::{Duration, Instant, UNIX_EPOCH};

use chrono::Utc;
use serde::{Deserialize, Serialize};

use crate::modules::account;

use self::aggregator::{aggregate_dashboard, query_conversation_list};
use self::audit::{merge_companion_scan, resolve_companion_cli_data_dir};
use self::rehydrate::{get_rehydrate_status, set_rehydrate_enabled};
use self::scanner::{
    build_conversation_detail, get_default_antigravity_data_dir, AntigravityScanner,
};
use self::types::{
    AntigravityRehydrateStatus, AntigravityTokenUsageSettings, ClientSourceKind,
    ConversationDetailResponse, DashboardBundleResponse, DashboardQueryRequest, ScanResult,
};

const STORAGE_SUBDIR: &str = "antigravity_token_usage";
const SETTINGS_FILE_NAME: &str = "settings.json";
const RESET_CUTOFF_FILE_NAME: &str = "reset_cutoff.json";
const RECENT_SCAN_REUSE_WINDOW: Duration = Duration::from_millis(2_500);
const MAX_CONVERSATION_DETAIL_CACHE_ENTRIES: usize = 32;

static SNAPSHOT_GENERATION: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct DetailFileStamp {
    exists: bool,
    len: u64,
    mtime_ns: u128,
}

impl DetailFileStamp {
    fn from_path(path: &Path) -> Self {
        match fs::metadata(path) {
            Ok(meta) => {
                let mtime_ns = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_nanos())
                    .unwrap_or(0);
                Self {
                    exists: true,
                    len: meta.len(),
                    mtime_ns,
                }
            }
            Err(_) => Self {
                exists: false,
                len: 0,
                mtime_ns: 0,
            },
        }
    }
}

#[derive(Debug, Clone)]
struct ConversationDetailCacheKey {
    scan_generation: u64,
    effective_root: PathBuf,
    db: DetailFileStamp,
    wal: DetailFileStamp,
    rpc: DetailFileStamp,
    transcript: DetailFileStamp,
}

impl PartialEq for ConversationDetailCacheKey {
    fn eq(&self, other: &Self) -> bool {
        let Self {
            scan_generation,
            effective_root,
            db,
            wal,
            rpc,
            transcript,
        } = self;
        *scan_generation == other.scan_generation
            && effective_root == &other.effective_root
            && *db == other.db
            && *wal == other.wal
            && *rpc == other.rpc
            && *transcript == other.transcript
    }
}

impl Eq for ConversationDetailCacheKey {}

struct ConversationDetailCacheEntry {
    key: ConversationDetailCacheKey,
    last_accessed: Instant,
    response: Arc<ConversationDetailResponse>,
}

static CONVERSATION_DETAIL_CACHE: LazyLock<Mutex<HashMap<String, ConversationDetailCacheEntry>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn clear_conversation_detail_cache() {
    if let Ok(mut guard) = CONVERSATION_DETAIL_CACHE.lock() {
        guard.clear();
    }
}

fn build_conversation_detail_cache_key(
    scan_generation: u64,
    effective_root: &Path,
    conversation_id: &str,
) -> ConversationDetailCacheKey {
    let conv_dir = effective_root.join("conversations");
    let db_path = conv_dir.join(format!("{conversation_id}.db"));
    let wal_path = conv_dir.join(format!("{conversation_id}.db-wal"));
    let rpc_path = effective_root
        .join(".token-monitor")
        .join("rpc-cache")
        .join("v1")
        .join(conversation_id)
        .join("usage.jsonl");
    let tr_path = effective_root
        .join("brain")
        .join(conversation_id)
        .join(".system_generated")
        .join("logs")
        .join("transcript.jsonl");
    ConversationDetailCacheKey {
        scan_generation,
        effective_root: effective_root.to_path_buf(),
        db: DetailFileStamp::from_path(&db_path),
        wal: DetailFileStamp::from_path(&wal_path),
        rpc: DetailFileStamp::from_path(&rpc_path),
        transcript: DetailFileStamp::from_path(&tr_path),
    }
}

fn read_conversation_detail_cache(
    conversation_id: &str,
    key: &ConversationDetailCacheKey,
) -> Option<Arc<ConversationDetailResponse>> {
    let mut guard = CONVERSATION_DETAIL_CACHE.lock().ok()?;
    let entry = guard.get_mut(conversation_id)?;
    if entry.key == *key {
        entry.last_accessed = Instant::now();
        return Some(Arc::clone(&entry.response));
    }
    None
}

fn write_conversation_detail_cache(
    conversation_id: &str,
    key: ConversationDetailCacheKey,
    response: Arc<ConversationDetailResponse>,
) {
    if let Ok(mut guard) = CONVERSATION_DETAIL_CACHE.lock() {
        if guard.len() >= MAX_CONVERSATION_DETAIL_CACHE_ENTRIES
            && !guard.contains_key(conversation_id)
        {
            if let Some(oldest_key) = guard
                .iter()
                .min_by_key(|(_, entry)| entry.last_accessed)
                .map(|(k, _)| k.clone())
            {
                guard.remove(&oldest_key);
            }
        }
        guard.insert(
            conversation_id.to_string(),
            ConversationDetailCacheEntry {
                key,
                last_accessed: Instant::now(),
                response,
            },
        );
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct ResetCutoffFile {
    #[serde(default)]
    reset_at_ms: i64,
}

fn read_reset_cutoff_ms(storage_dir: &Path) -> Option<i64> {
    let raw = fs::read_to_string(storage_dir.join(RESET_CUTOFF_FILE_NAME)).ok()?;
    let parsed = serde_json::from_str::<ResetCutoffFile>(&raw).ok()?;
    (parsed.reset_at_ms > 0).then_some(parsed.reset_at_ms)
}

fn apply_reset_cutoff(result: &mut ScanResult, cutoff_ms: i64) {
    result.conversations.retain_mut(|conv| {
        if !conv.turn_groups.is_empty() {
            conv.turn_groups.retain(|group| {
                group
                    .max_ts_ms
                    .or_else(|| group.minute_slot.map(|slot| slot * 60_000))
                    .is_some_and(|ts| ts >= cutoff_ms)
            });
            !conv.turn_groups.is_empty()
        } else {
            conv.last_modified_ms
                .or(conv.created_at_ms)
                .is_some_and(|ts| ts >= cutoff_ms)
        }
    });
    result.index_by_id.clear();
    for (idx, conv) in result.conversations.iter().enumerate() {
        result
            .index_by_id
            .insert(conv.summary.conversation_id.clone(), idx);
    }
    if result.conversations.is_empty() {
        result.scan.total_db_files = 0;
        result.scan.rpc_cache_sessions_found = 0;
        result.scan.brain_dirs_found = 0;
    }
}

pub fn clear_in_memory_cache() {
    if let Ok(mut guard) = snapshot_lock().write() {
        *guard = None;
    }
    if let Ok(mut guard) = coordinator_lock().lock() {
        *guard = None;
    }
    clear_conversation_detail_cache();
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersistedTokenUsageSettings {
    #[serde(default)]
    custom_data_dir: Option<String>,
}

#[derive(Clone)]
struct SnapshotEntry {
    generation: u64,
    storage_dir: PathBuf,
    custom_data_dir: Option<String>,
    completed_at: Instant,
    scan: Arc<ScanResult>,
}

struct ScannerState {
    storage_dir: PathBuf,
    custom_data_dir: Option<String>,
    scanner: AntigravityScanner,
    cli_scanner: Option<AntigravityScanner>,
    #[cfg(target_os = "windows")]
    instance_scanners: HashMap<PathBuf, AntigravityScanner>,
}

fn create_cli_scanner(
    custom_data_dir: Option<&str>,
    storage_dir: &Path,
) -> Option<AntigravityScanner> {
    if custom_data_dir.is_some() {
        return None;
    }
    let primary_dir = get_default_antigravity_data_dir();
    let cli_dir = resolve_companion_cli_data_dir(&primary_dir)?;
    Some(AntigravityScanner::new(
        Some(cli_dir),
        storage_dir.join("cli_cache"),
        true,
    ))
}

fn scan_with_companions(state: &mut ScannerState, rebuild: bool) -> ScanResult {
    if state.cli_scanner.is_none() {
        state.cli_scanner =
            create_cli_scanner(state.custom_data_dir.as_deref(), &state.storage_dir);
    }
    let mut primary = state.scanner.scan(rebuild, state.cli_scanner.is_none());
    #[cfg(target_os = "windows")]
    scan_windows_instance_roots(state, &mut primary, rebuild);
    if let Some(ref mut cli_sc) = state.cli_scanner {
        let cli_res = cli_sc.scan(rebuild, false);
        merge_companion_scan(&mut primary, cli_res, ClientSourceKind::Cli);
    }
    if let Some(cutoff_ms) = read_reset_cutoff_ms(&state.storage_dir) {
        apply_reset_cutoff(&mut primary, cutoff_ms);
    }
    primary
}

#[cfg(target_os = "windows")]
fn scan_windows_instance_roots(state: &mut ScannerState, primary: &mut ScanResult, rebuild: bool) {
    use super::{antigravity_desktop_isolation, antigravity_legacy_instance};

    let instances = match antigravity_legacy_instance::load_instance_store() {
        Ok(store) => store.instances,
        Err(error) => {
            primary
                .scan
                .warnings
                .push(format!("Antigravity instance data: {error}"));
            return;
        }
    };
    let mut visited = HashSet::new();
    if let Ok(path) = primary.data_dir.canonicalize() {
        visited.insert(path);
    }
    let mut active_scanners = HashSet::new();
    for instance in instances {
        let gemini = match antigravity_desktop_isolation::instance_gemini_dir(&instance.id) {
            Ok(Some(path)) => path,
            Ok(None) => continue,
            Err(error) => {
                primary
                    .scan
                    .warnings
                    .push(format!("{}: {error}", instance.name));
                continue;
            }
        };
        let root = gemini.join("antigravity");
        if !root.is_dir() {
            continue;
        }
        let canonical = match root.canonicalize() {
            Ok(path) => path,
            Err(error) => {
                primary
                    .scan
                    .warnings
                    .push(format!("{}: {error}", root.display()));
                continue;
            }
        };
        if !visited.insert(canonical.clone()) {
            continue;
        }
        active_scanners.insert(canonical.clone());
        let scanner = state.instance_scanners.entry(canonical).or_insert_with(|| {
            AntigravityScanner::new(
                Some(root),
                state.storage_dir.join("instance_cache").join(&instance.id),
                true,
            )
        });
        merge_companion_scan(
            primary,
            scanner.scan(rebuild, false),
            ClientSourceKind::Desktop,
        );
    }
    state
        .instance_scanners
        .retain(|path, _| active_scanners.contains(path));
}

static SNAPSHOT_STORE: OnceLock<RwLock<Option<SnapshotEntry>>> = OnceLock::new();
static SCAN_COORDINATOR: OnceLock<Mutex<Option<ScannerState>>> = OnceLock::new();

fn snapshot_lock() -> &'static RwLock<Option<SnapshotEntry>> {
    SNAPSHOT_STORE.get_or_init(|| RwLock::new(None))
}

fn coordinator_lock() -> &'static Mutex<Option<ScannerState>> {
    SCAN_COORDINATOR.get_or_init(|| Mutex::new(None))
}

fn sanitize_custom_dir(raw: Option<&str>) -> Option<String> {
    raw.and_then(|s| {
        let trimmed = s.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    })
}

fn resolve_storage_dir() -> Result<PathBuf, String> {
    Ok(account::get_data_dir()?.join(STORAGE_SUBDIR))
}

fn read_persisted_settings(storage_dir: &Path) -> PersistedTokenUsageSettings {
    let path = storage_dir.join(SETTINGS_FILE_NAME);
    fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<PersistedTokenUsageSettings>(&raw).ok())
        .unwrap_or_default()
}

fn write_persisted_settings(
    storage_dir: &Path,
    settings: &PersistedTokenUsageSettings,
) -> Result<(), String> {
    fs::create_dir_all(storage_dir).map_err(|e| format!("Failed to create settings dir: {e}"))?;
    let mut raw = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("Failed to serialize settings: {e}"))?;
    raw.push('\n');

    let dest = storage_dir.join(SETTINGS_FILE_NAME);
    let tmp = storage_dir.join(format!(
        ".{SETTINGS_FILE_NAME}.tmp-{}-{}",
        std::process::id(),
        Utc::now().timestamp_subsec_nanos()
    ));
    let res = (|| -> std::io::Result<()> {
        let mut f = File::create(&tmp)?;
        f.write_all(raw.as_bytes())?;
        f.sync_all()?;
        drop(f);
        if fs::rename(&tmp, &dest).is_err() {
            let _ = fs::remove_file(&dest);
            fs::rename(&tmp, &dest)?;
        }
        Ok(())
    })();
    if let Err(err) = res {
        let _ = fs::remove_file(&tmp);
        return Err(format!("Failed to persist settings: {err}"));
    }
    Ok(())
}

fn build_settings_snapshot(custom_data_dir: Option<&str>) -> AntigravityTokenUsageSettings {
    let clean_custom = sanitize_custom_dir(custom_data_dir);
    let default_dir = get_default_antigravity_data_dir()
        .to_string_lossy()
        .to_string();
    let (effective_data_dir, is_custom_data_dir) = match &clean_custom {
        Some(custom) => (custom.clone(), true),
        None => (default_dir.clone(), false),
    };
    AntigravityTokenUsageSettings {
        custom_data_dir: clean_custom,
        effective_data_dir,
        default_data_dir: default_dir,
        is_custom_data_dir,
        rehydrate: get_rehydrate_status(),
    }
}

fn build_bundle(
    scan: &ScanResult,
    custom_data_dir: Option<&str>,
    query: Option<&DashboardQueryRequest>,
) -> DashboardBundleResponse {
    let agg = aggregate_dashboard(scan, query, Utc::now());
    let conversations = query_conversation_list(&agg.filtered_conversations, query);
    let settings = build_settings_snapshot(custom_data_dir);
    DashboardBundleResponse {
        summary: agg.summary,
        conversations,
        settings,
    }
}

fn read_snapshot_if_matching(storage_dir: &Path) -> Option<SnapshotEntry> {
    let guard = snapshot_lock().read().ok()?;
    guard
        .as_ref()
        .filter(|entry| entry.storage_dir == storage_dir)
        .cloned()
}

fn run_coordinated_scan(
    storage_dir: PathBuf,
    rebuild: bool,
    reuse_if_any: bool,
) -> Result<SnapshotEntry, String> {
    let wait_started = Instant::now();

    if !rebuild {
        if let Some(existing) = read_snapshot_if_matching(&storage_dir) {
            if reuse_if_any || existing.completed_at.elapsed() <= RECENT_SCAN_REUSE_WINDOW {
                return Ok(existing);
            }
        }
    }

    let mut coord_guard = coordinator_lock()
        .lock()
        .map_err(|_| "Antigravity token usage scan lock poisoned".to_string())?;

    // Single-flight check after acquiring `SCAN_COORDINATOR`: if another caller just finished
    // scanning while we waited, reuse that fresh snapshot instead of scanning a second time!
    if !rebuild {
        if let Some(existing) = read_snapshot_if_matching(&storage_dir) {
            if reuse_if_any
                || existing.completed_at >= wait_started
                || existing.completed_at.elapsed() <= RECENT_SCAN_REUSE_WINDOW
            {
                return Ok(existing);
            }
        }
    }

    let state = coord_guard.get_or_insert_with(|| {
        let persisted = read_persisted_settings(&storage_dir);
        let custom = sanitize_custom_dir(persisted.custom_data_dir.as_deref());
        let cli_scanner = create_cli_scanner(custom.as_deref(), &storage_dir);
        ScannerState {
            storage_dir: storage_dir.clone(),
            custom_data_dir: custom.clone(),
            scanner: AntigravityScanner::new(custom.map(PathBuf::from), storage_dir.clone(), true),
            cli_scanner,
            #[cfg(target_os = "windows")]
            instance_scanners: HashMap::new(),
        }
    });

    if state.storage_dir != storage_dir {
        let persisted = read_persisted_settings(&storage_dir);
        let custom = sanitize_custom_dir(persisted.custom_data_dir.as_deref());
        state.storage_dir = storage_dir.clone();
        state.custom_data_dir = custom.clone();
        state.scanner =
            AntigravityScanner::new(custom.map(PathBuf::from), storage_dir.clone(), true);
        state.cli_scanner = create_cli_scanner(state.custom_data_dir.as_deref(), &storage_dir);
        #[cfg(target_os = "windows")]
        state.instance_scanners.clear();
    }

    let scan = Arc::new(scan_with_companions(state, rebuild));
    let entry = SnapshotEntry {
        generation: SNAPSHOT_GENERATION.fetch_add(1, Ordering::AcqRel),
        storage_dir,
        custom_data_dir: state.custom_data_dir.clone(),
        completed_at: Instant::now(),
        scan,
    };

    if let Ok(mut snap_guard) = snapshot_lock().write() {
        *snap_guard = Some(entry.clone());
    }
    if rebuild {
        clear_conversation_detail_cache();
    }

    Ok(entry)
}

/// Fast lock-free query: uses in-memory `Arc<ScanResult>` immediately when available
/// (never waiting on a concurrent background `sync`), or runs/joins a single initial scan.
pub fn query_token_usage(
    query: Option<DashboardQueryRequest>,
) -> Result<DashboardBundleResponse, String> {
    let storage_dir = resolve_storage_dir()?;
    let entry = match read_snapshot_if_matching(&storage_dir) {
        Some(hit) => hit,
        None => run_coordinated_scan(storage_dir, false, true)?,
    };
    Ok(build_bundle(
        &entry.scan,
        entry.custom_data_dir.as_deref(),
        query.as_ref(),
    ))
}

/// Incremental WAL-aware sync (`rebuild == false`, single-flight coalesced) or full rescan (`rebuild == true`).
pub fn sync_token_usage(
    rebuild: bool,
    query: Option<DashboardQueryRequest>,
) -> Result<DashboardBundleResponse, String> {
    let storage_dir = resolve_storage_dir()?;
    let entry = run_coordinated_scan(storage_dir, rebuild, false)?;
    Ok(build_bundle(
        &entry.scan,
        entry.custom_data_dir.as_deref(),
        query.as_ref(),
    ))
}

/// Shared cached conversation detail path returning `Arc<ConversationDetailResponse>` so
/// background consumers (`handoff_watchdog`, `amd_live_telemetry`) avoid re-opening SQLite /
/// re-parsing `transcript.jsonl` and avoid cloning `turns` when source files are unchanged.
pub fn get_conversation_detail_arc(
    conversation_id: &str,
) -> Result<Arc<ConversationDetailResponse>, String> {
    let id = conversation_id.trim();
    if id.is_empty() {
        return Err("conversation_id is required".to_string());
    }
    let storage_dir = resolve_storage_dir()?;
    let entry = match read_snapshot_if_matching(&storage_dir) {
        Some(hit) => hit,
        None => run_coordinated_scan(storage_dir, false, true)?,
    };
    let effective_root = entry
        .scan
        .companion_data_dirs
        .get(id)
        .map(AsRef::as_ref)
        .unwrap_or(&entry.scan.data_dir);
    let cache_key = build_conversation_detail_cache_key(entry.generation, effective_root, id);
    if let Some(hit) = read_conversation_detail_cache(id, &cache_key) {
        return Ok(hit);
    }

    let conversation = build_conversation_detail(&entry.scan, id)?;
    let response = Arc::new(ConversationDetailResponse {
        scan: entry.scan.scan.clone(),
        conversation,
    });
    write_conversation_detail_cache(id, cache_key, Arc::clone(&response));
    Ok(response)
}

/// Extracts full per-turn breakdown for a single conversation on demand (~1–2 ms) without blocking scans.
pub fn get_conversation_detail(
    conversation_id: &str,
) -> Result<ConversationDetailResponse, String> {
    get_conversation_detail_arc(conversation_id).map(|arc| (*arc).clone())
}

pub fn get_token_usage_settings() -> Result<AntigravityTokenUsageSettings, String> {
    let storage_dir = resolve_storage_dir()?;
    if let Some(entry) = read_snapshot_if_matching(&storage_dir) {
        return Ok(build_settings_snapshot(entry.custom_data_dir.as_deref()));
    }
    let persisted = read_persisted_settings(&storage_dir);
    Ok(build_settings_snapshot(
        persisted.custom_data_dir.as_deref(),
    ))
}

pub fn set_custom_data_dir(
    custom_dir: Option<String>,
    query: Option<DashboardQueryRequest>,
) -> Result<DashboardBundleResponse, String> {
    let storage_dir = resolve_storage_dir()?;
    let next_custom = sanitize_custom_dir(custom_dir.as_deref());
    write_persisted_settings(
        &storage_dir,
        &PersistedTokenUsageSettings {
            custom_data_dir: next_custom.clone(),
        },
    )?;

    let mut coord_guard = coordinator_lock()
        .lock()
        .map_err(|_| "Antigravity token usage scan lock poisoned".to_string())?;

    let scanner = AntigravityScanner::new(
        next_custom.clone().map(PathBuf::from),
        storage_dir.clone(),
        true,
    );
    let cli_scanner = create_cli_scanner(next_custom.as_deref(), &storage_dir);
    let mut next_state = ScannerState {
        storage_dir: storage_dir.clone(),
        custom_data_dir: next_custom.clone(),
        scanner,
        cli_scanner,
        #[cfg(target_os = "windows")]
        instance_scanners: HashMap::new(),
    };
    let scan = Arc::new(scan_with_companions(&mut next_state, false));
    *coord_guard = Some(next_state);

    let entry = SnapshotEntry {
        generation: SNAPSHOT_GENERATION.fetch_add(1, Ordering::AcqRel),
        storage_dir,
        custom_data_dir: next_custom,
        completed_at: Instant::now(),
        scan,
    };
    if let Ok(mut snap_guard) = snapshot_lock().write() {
        *snap_guard = Some(entry.clone());
    }
    clear_conversation_detail_cache();
    drop(coord_guard);

    Ok(build_bundle(
        &entry.scan,
        entry.custom_data_dir.as_deref(),
        query.as_ref(),
    ))
}

pub fn toggle_rehydrate_hook(enabled: bool) -> Result<AntigravityRehydrateStatus, String> {
    set_rehydrate_enabled(enabled)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ByokProviderUsageRow {
    pub provider_id: String,
    pub provider_label: String,
    pub requests: u64,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub thinking_tokens: u64,
    pub cached_tokens: u64,
    pub total_tokens: u64,
    pub estimated_cost_usd: f64,
    pub avg_latency_ms: u64,
    pub last_used_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ByokModelUsageRow {
    pub provider_id: String,
    pub provider_label: String,
    pub model_id: String,
    pub display_name: String,
    pub requests: u64,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub thinking_tokens: u64,
    pub cached_tokens: u64,
    pub total_tokens: u64,
    pub estimated_cost_usd: f64,
    pub avg_latency_ms: u64,
    pub last_used_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ByokRecentCallItem {
    pub ts: String,
    pub ts_ms: i64,
    pub provider_id: String,
    pub provider_label: String,
    pub model_id: String,
    pub display_name: String,
    pub prompt_tokens: u64,
    pub output_tokens: u64,
    pub thinking_tokens: u64,
    pub cached_tokens: u64,
    pub total_tokens: u64,
    pub latency_ms: u64,
    pub status: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ByokProviderQuotaSnapshot {
    pub provider_id: String,
    pub provider_label: String,
    pub requests_limit: Option<u64>,
    pub requests_remaining: Option<u64>,
    pub requests_remaining_pct: u8,
    pub requests_reset_text: Option<String>,
    pub tokens_limit: Option<u64>,
    pub tokens_remaining: Option<u64>,
    pub tokens_remaining_pct: u8,
    pub tokens_reset_text: Option<String>,
    pub today_requests: u64,
    pub today_tokens: u64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ByokTokenUsageSummary {
    pub days: Option<u32>,
    pub total_requests: u64,
    pub total_input_tokens: u64,
    pub total_output_tokens: u64,
    pub total_thinking_tokens: u64,
    pub total_cached_tokens: u64,
    pub total_tokens: u64,
    pub total_estimated_cost_usd: f64,
    pub by_provider: Vec<ByokProviderUsageRow>,
    pub by_model: Vec<ByokModelUsageRow>,
    pub recent_calls: Vec<ByokRecentCallItem>,
    pub provider_quotas: Vec<ByokProviderQuotaSnapshot>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawByokUsageLine {
    #[serde(default)]
    ts: String,
    #[serde(default)]
    ts_ms: i64,
    #[serde(default)]
    provider_id: String,
    #[serde(default)]
    provider_label: String,
    #[serde(default)]
    model_id: String,
    #[serde(default)]
    display_name: String,
    #[serde(default)]
    prompt_tokens: u64,
    #[serde(default)]
    output_tokens: u64,
    #[serde(default)]
    thinking_tokens: u64,
    #[serde(default)]
    cached_tokens: u64,
    #[serde(default)]
    total_tokens: u64,
    #[serde(default)]
    latency_ms: u64,
    #[serde(default)]
    status: i32,
}

pub fn query_byok_token_usage(days: Option<u32>) -> Result<ByokTokenUsageSummary, String> {
    let mut summary = ByokTokenUsageSummary {
        days,
        total_requests: 0,
        total_input_tokens: 0,
        total_output_tokens: 0,
        total_thinking_tokens: 0,
        total_cached_tokens: 0,
        total_tokens: 0,
        total_estimated_cost_usd: 0.0,
        by_provider: Vec::new(),
        by_model: Vec::new(),
        recent_calls: Vec::new(),
        provider_quotas: Vec::new(),
    };

    let Some(app_data) = dirs::config_dir() else {
        return Ok(summary);
    };
    let dir = app_data.join("BetterGravity").join("gemini");
    // Read live rate-limit quotas persisted by AMD+ Engine proxy (Groq / OpenAI-Compatible)
    let quota_file = dir.join("provider-quotas.json");
    if let Ok(raw_q) = fs::read_to_string(&quota_file) {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw_q) {
            if let Some(map) = val.get("providers").and_then(|v| v.as_object()) {
                let today_key = chrono::Local::now().format("%Y-%m-%d").to_string();
                for (pid, rec) in map {
                    let provider_label = rec
                        .get("providerLabel")
                        .and_then(|v| v.as_str())
                        .unwrap_or(pid.as_str())
                        .to_string();
                    let req_lim = rec.get("requestsLimit").and_then(|v| v.as_u64());
                    let req_rem = rec.get("requestsRemaining").and_then(|v| v.as_u64());
                    let tok_lim = rec.get("tokensLimit").and_then(|v| v.as_u64());
                    let tok_rem = rec.get("tokensRemaining").and_then(|v| v.as_u64());
                    let req_pct = match (req_lim, req_rem) {
                        (Some(lim), Some(rem)) if lim > 0 => ((rem as f64 / lim as f64) * 100.0).round().clamp(0.0, 100.0) as u8,
                        _ => 100,
                    };
                    let tok_pct = match (tok_lim, tok_rem) {
                        (Some(lim), Some(rem)) if lim > 0 => ((rem as f64 / lim as f64) * 100.0).round().clamp(0.0, 100.0) as u8,
                        _ => 100,
                    };
                    let same_day = rec
                        .get("todayDay")
                        .and_then(|v| v.as_str())
                        .map(|d| d == today_key)
                        .unwrap_or(false);
                    summary.provider_quotas.push(ByokProviderQuotaSnapshot {
                        provider_id: pid.clone(),
                        provider_label,
                        requests_limit: req_lim,
                        requests_remaining: req_rem,
                        requests_remaining_pct: req_pct,
                        requests_reset_text: rec
                            .get("requestsResetText")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string()),
                        tokens_limit: tok_lim,
                        tokens_remaining: tok_rem,
                        tokens_remaining_pct: tok_pct,
                        tokens_reset_text: rec
                            .get("tokensResetText")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string()),
                        today_requests: if same_day {
                            rec.get("todayRequests").and_then(|v| v.as_u64()).unwrap_or(0)
                        } else {
                            0
                        },
                        today_tokens: if same_day {
                            rec.get("todayTokens").and_then(|v| v.as_u64()).unwrap_or(0)
                        } else {
                            0
                        },
                        updated_at_ms: rec.get("updatedAtMs").and_then(|v| v.as_i64()).unwrap_or(0),
                    });
                }
                summary.provider_quotas.sort_by(|a, b| a.provider_id.cmp(&b.provider_id));
            }
        }
    }
    let files = [dir.join("byok-usage.jsonl.1"), dir.join("byok-usage.jsonl")];
    let cutoff_ms = days.map(|d| Utc::now().timestamp_millis() - (d as i64) * 86_400_000);

    let mut provider_acc: std::collections::HashMap<String, (ByokProviderUsageRow, u64)> =
        std::collections::HashMap::new();
    let mut model_acc: std::collections::HashMap<String, (ByokModelUsageRow, u64)> =
        std::collections::HashMap::new();
    let mut recent: Vec<ByokRecentCallItem> = Vec::new();

    for file in &files {
        let Ok(content) = fs::read_to_string(file) else {
            continue;
        };
        for line in content.lines() {
            let trimmed = line.trim();
            if !trimmed.starts_with('{') {
                continue;
            }
            let Ok(rec) = serde_json::from_str::<RawByokUsageLine>(trimmed) else {
                continue;
            };
            if let Some(cutoff) = cutoff_ms {
                if rec.ts_ms > 0 && rec.ts_ms < cutoff {
                    continue;
                }
            }
            let total = if rec.total_tokens > 0 {
                rec.total_tokens
            } else {
                rec.prompt_tokens
                    .saturating_add(rec.output_tokens)
                    .saturating_add(rec.thinking_tokens)
            };
            let exact = self::types::ExactTokenTotals {
                input_tokens: rec.prompt_tokens,
                output_tokens: rec.output_tokens,
                thinking_tokens: rec.thinking_tokens,
                cache_read_tokens: rec.cached_tokens,
                cache_write_tokens: 0,
                total_tokens: total,
            };
            let (cost_usd, _) = self::pricing::estimate_exact_cost_usd_at(
                &rec.model_id,
                &exact,
                (rec.ts_ms > 0).then_some(rec.ts_ms),
            );

            let provider_id = if rec.provider_id.trim().is_empty() {
                "byok".to_string()
            } else {
                rec.provider_id.trim().to_string()
            };
            let provider_label = if rec.provider_label.trim().is_empty() {
                provider_id.clone()
            } else {
                rec.provider_label.trim().to_string()
            };
            let model_id = if rec.model_id.trim().is_empty() {
                "unknown".to_string()
            } else {
                rec.model_id.trim().to_string()
            };
            let display_name = if rec.display_name.trim().is_empty() {
                self::models::format_model_display_name(&model_id)
            } else {
                rec.display_name.trim().to_string()
            };

            summary.total_requests += 1;
            summary.total_input_tokens += rec.prompt_tokens;
            summary.total_output_tokens += rec.output_tokens;
            summary.total_thinking_tokens += rec.thinking_tokens;
            summary.total_cached_tokens += rec.cached_tokens;
            summary.total_tokens += total;
            summary.total_estimated_cost_usd += cost_usd;

            let p_entry = provider_acc.entry(provider_id.clone()).or_insert_with(|| {
                (
                    ByokProviderUsageRow {
                        provider_id: provider_id.clone(),
                        provider_label: provider_label.clone(),
                        requests: 0,
                        input_tokens: 0,
                        output_tokens: 0,
                        thinking_tokens: 0,
                        cached_tokens: 0,
                        total_tokens: 0,
                        estimated_cost_usd: 0.0,
                        avg_latency_ms: 0,
                        last_used_at_ms: 0,
                    },
                    0,
                )
            });
            p_entry.0.requests += 1;
            p_entry.0.input_tokens += rec.prompt_tokens;
            p_entry.0.output_tokens += rec.output_tokens;
            p_entry.0.thinking_tokens += rec.thinking_tokens;
            p_entry.0.cached_tokens += rec.cached_tokens;
            p_entry.0.total_tokens += total;
            p_entry.0.estimated_cost_usd += cost_usd;
            p_entry.0.last_used_at_ms = p_entry.0.last_used_at_ms.max(rec.ts_ms);
            p_entry.1 = p_entry.1.saturating_add(rec.latency_ms);

            let m_key = format!("{provider_id}::{model_id}");
            let m_entry = model_acc.entry(m_key).or_insert_with(|| {
                (
                    ByokModelUsageRow {
                        provider_id: provider_id.clone(),
                        provider_label: provider_label.clone(),
                        model_id: model_id.clone(),
                        display_name: display_name.clone(),
                        requests: 0,
                        input_tokens: 0,
                        output_tokens: 0,
                        thinking_tokens: 0,
                        cached_tokens: 0,
                        total_tokens: 0,
                        estimated_cost_usd: 0.0,
                        avg_latency_ms: 0,
                        last_used_at_ms: 0,
                    },
                    0,
                )
            });
            m_entry.0.requests += 1;
            m_entry.0.input_tokens += rec.prompt_tokens;
            m_entry.0.output_tokens += rec.output_tokens;
            m_entry.0.thinking_tokens += rec.thinking_tokens;
            m_entry.0.cached_tokens += rec.cached_tokens;
            m_entry.0.total_tokens += total;
            m_entry.0.estimated_cost_usd += cost_usd;
            m_entry.0.last_used_at_ms = m_entry.0.last_used_at_ms.max(rec.ts_ms);
            m_entry.1 = m_entry.1.saturating_add(rec.latency_ms);

            recent.push(ByokRecentCallItem {
                ts: rec.ts,
                ts_ms: rec.ts_ms,
                provider_id,
                provider_label,
                model_id,
                display_name,
                prompt_tokens: rec.prompt_tokens,
                output_tokens: rec.output_tokens,
                thinking_tokens: rec.thinking_tokens,
                cached_tokens: rec.cached_tokens,
                total_tokens: total,
                latency_ms: rec.latency_ms,
                status: rec.status,
            });
        }
    }

    let mut by_provider: Vec<ByokProviderUsageRow> = provider_acc
        .into_values()
        .map(|(mut row, sum_lat)| {
            row.avg_latency_ms = if row.requests > 0 {
                sum_lat / row.requests
            } else {
                0
            };
            row.estimated_cost_usd = (row.estimated_cost_usd * 10_000.0).round() / 10_000.0;
            row
        })
        .collect();
    by_provider.sort_by(|a, b| b.total_tokens.cmp(&a.total_tokens));

    let mut by_model: Vec<ByokModelUsageRow> = model_acc
        .into_values()
        .map(|(mut row, sum_lat)| {
            row.avg_latency_ms = if row.requests > 0 {
                sum_lat / row.requests
            } else {
                0
            };
            row.estimated_cost_usd = (row.estimated_cost_usd * 10_000.0).round() / 10_000.0;
            row
        })
        .collect();
    by_model.sort_by(|a, b| b.total_tokens.cmp(&a.total_tokens));

    recent.sort_by(|a, b| b.ts_ms.cmp(&a.ts_ms));
    recent.truncate(20);

    summary.total_estimated_cost_usd = (summary.total_estimated_cost_usd * 10_000.0).round() / 10_000.0;
    summary.by_provider = by_provider;
    summary.by_model = by_model;
    summary.recent_calls = recent;
    Ok(summary)
}

#[cfg(test)]
mod detail_cache_tests {
    use super::*;
    use crate::modules::antigravity_token_usage::types::{
        ClientSourceKind, ConversationContextAudit, ConversationDetail, ConversationKind,
        ConversationSummaryItem, DataSourceKind, EstimatedTokenTotals, ExactTokenTotals,
        ScanMetadata,
    };

    fn dummy_detail_response(id: &str) -> Arc<ConversationDetailResponse> {
        Arc::new(ConversationDetailResponse {
            scan: ScanMetadata {
                data_dir: String::new(),
                data_dir_exists: false,
                scanned_at: String::new(),
                scan_duration_ms: 0,
                total_db_files: 0,
                cache_hits: 0,
                cache_misses: 0,
                rpc_cache_sessions_found: 0,
                brain_dirs_found: 0,
                cli_sessions_found: 0,
                instance_data_dirs: Vec::new(),
                warnings: Vec::new(),
            },
            conversation: ConversationDetail {
                summary: ConversationSummaryItem {
                    conversation_id: id.to_string(),
                    title: String::new(),
                    display_title: String::new(),
                    preview: String::new(),
                    kind: ConversationKind::Main,
                    client_source: ClientSourceKind::Desktop,
                    has_swarm_children: false,
                    agent_name: String::new(),
                    parent_conversation_id: String::new(),
                    parent_title: String::new(),
                    nesting_depth: 0,
                    workspace_uri: String::new(),
                    workspace_path: String::new(),
                    workspace_name: String::new(),
                    project_id: String::new(),
                    status: String::new(),
                    created_at: None,
                    last_modified_time: String::new(),
                    step_count: 0,
                    turn_count: 0,
                    exact_turn_count: 0,
                    estimated_turn_count: 0,
                    primary_model_id: String::new(),
                    primary_model_display_name: String::new(),
                    models: Vec::new(),
                    model_display_names: Vec::new(),
                    data_source: DataSourceKind::SqliteDb,
                    exact: ExactTokenTotals::default(),
                    estimated: EstimatedTokenTotals::default(),
                    estimated_cost_usd: 0.0,
                    cache_savings_usd: 0.0,
                },
                model_breakdown: Vec::new(),
                turns: Vec::new(),
                children: Vec::new(),
                audit: ConversationContextAudit::default(),
            },
        })
    }

    #[test]
    fn detail_cache_hits_unchanged_and_misses_on_db_wal_transcript_gen_or_clear() {
        let dir = tempfile::tempdir().unwrap();
        let conv_id = "conv-cache-test";
        let conv_dir = dir.path().join("conversations");
        let log_dir = dir
            .path()
            .join("brain")
            .join(conv_id)
            .join(".system_generated")
            .join("logs");
        fs::create_dir_all(&conv_dir).unwrap();
        fs::create_dir_all(&log_dir).unwrap();
        let db_path = conv_dir.join(format!("{conv_id}.db"));
        let wal_path = conv_dir.join(format!("{conv_id}.db-wal"));
        let tr_path = log_dir.join("transcript.jsonl");
        fs::write(&db_path, b"db-v1").unwrap();
        fs::write(&wal_path, b"wal-v1").unwrap();
        fs::write(&tr_path, b"{\"type\":\"USER_INPUT\"}\n").unwrap();

        clear_conversation_detail_cache();
        let k1 = build_conversation_detail_cache_key(1, dir.path(), conv_id);
        let resp = dummy_detail_response(conv_id);
        write_conversation_detail_cache(conv_id, k1.clone(), Arc::clone(&resp));

        let hit = read_conversation_detail_cache(conv_id, &k1).expect("cache hit");
        assert!(Arc::ptr_eq(&hit, &resp));

        // Mutating .db-wal must invalidate cache key immediately.
        fs::write(&wal_path, b"wal-v2-updated").unwrap();
        let k_wal = build_conversation_detail_cache_key(1, dir.path(), conv_id);
        assert_ne!(k1, k_wal);
        assert!(read_conversation_detail_cache(conv_id, &k_wal).is_none());

        // Mutating transcript.jsonl must invalidate cache key immediately.
        write_conversation_detail_cache(conv_id, k_wal.clone(), Arc::clone(&resp));
        fs::write(&tr_path, b"{\"type\":\"USER_INPUT\"}\n{\"type\":\"PLANNER_RESPONSE\"}\n")
            .unwrap();
        let k_tr = build_conversation_detail_cache_key(1, dir.path(), conv_id);
        assert_ne!(k_wal, k_tr);
        assert!(read_conversation_detail_cache(conv_id, &k_tr).is_none());

        // Advancing scan_generation must invalidate cache key immediately.
        write_conversation_detail_cache(conv_id, k_tr.clone(), Arc::clone(&resp));
        let k_gen = build_conversation_detail_cache_key(2, dir.path(), conv_id);
        assert_ne!(k_tr, k_gen);
        assert!(read_conversation_detail_cache(conv_id, &k_gen).is_none());

        // clear_conversation_detail_cache clears all entries.
        write_conversation_detail_cache(conv_id, k_gen.clone(), Arc::clone(&resp));
        assert!(read_conversation_detail_cache(conv_id, &k_gen).is_some());
        clear_conversation_detail_cache();
        assert!(read_conversation_detail_cache(conv_id, &k_gen).is_none());
    }

    #[test]
    fn detail_cache_evicts_oldest_when_exceeding_capacity() {
        let dir = tempfile::tempdir().unwrap();
        clear_conversation_detail_cache();
        for idx in 0..(MAX_CONVERSATION_DETAIL_CACHE_ENTRIES + 5) {
            let id = format!("evict-conv-{idx}");
            let key = build_conversation_detail_cache_key(1, dir.path(), &id);
            write_conversation_detail_cache(&id, key, dummy_detail_response(&id));
        }
        let len = CONVERSATION_DETAIL_CACHE.lock().unwrap().len();
        assert_eq!(len, MAX_CONVERSATION_DETAIL_CACHE_ENTRIES);
        clear_conversation_detail_cache();
    }
}
