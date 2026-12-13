//! Bộ máy tự động quét sâu toàn máy (4 tầng) & cài đặt thông minh cho mọi AI CLI / IDE trên AMD+.
//!
//! Mục tiêu:
//! 1. Luôn tìm ra app / CLI kể cả khi người dùng cài ở ổ đĩa khác (`D:\`, `E:\`...),
//!    thư mục portable, nvm/fnm/volta/scoop/pnpm/uv/Python Scripts, extension VS Code/Cursor,
//!    hoặc gói WindowsApps — chỉ hiển thị nút "Cài đặt" khi thực sự không có trên máy.
//! 2. Đọc LIVE Windows Registry PATH (`HKCU` + `HKLM`) để phát hiện ngay CLI vừa cài mà không cần
//!    khởi động lại AMD+.
//! 3. Ưu tiên tuyệt đối `.exe` > `.cmd` > `.bat` (tránh `.ps1` bị chặn ExecutionPolicy) và sinh
//!    lệnh thực thi theo đường dẫn tuyệt đối để chấm dứt hoàn toàn lỗi `'codex' is not recognized`.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::Emitter;

use super::atomic_write;

const MEMORY_CACHE_TTL: Duration = Duration::from_secs(60);
const DISK_CACHE_FRESH_MS: i64 = 30 * 60 * 1000; // 30 phút
const DEEP_SCAN_BUDGET: Duration = Duration::from_secs(6);

static CONTINUOUS_SCANNER_STARTED: AtomicBool = AtomicBool::new(false);
static DEEP_SCAN_IN_FLIGHT: AtomicBool = AtomicBool::new(false);
static DEEP_SCAN_CYCLE_COUNT: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CliDeepScanState {
    pub tools: Vec<QuickCliToolStatus>,
    pub scanned_at_ms: i64,
    pub duration_ms: u64,
    pub cycle_count: u64,
    pub scanning: bool,
    pub continuous_active: bool,
}

static LAST_SCAN_STATE: LazyLock<Mutex<CliDeepScanState>> =
    LazyLock::new(|| Mutex::new(CliDeepScanState::default()));

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickCliToolStatus {
    pub id: String,
    pub label: String,
    pub binary_name: String,
    pub installed: bool,
    pub path: Option<String>,
    pub launch_command: String,
    pub install_command: String,
    pub install_hint: String,
    pub requires_runtime: Option<String>,
    pub docs_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct DiskDiscoveryCache {
    updated_at_ms: i64,
    binaries: BTreeMap<String, String>,
    ides: BTreeMap<String, String>,
    extra_dirs: Vec<String>,
}

#[derive(Debug, Clone)]
struct MemoryCache {
    captured_at: Instant,
    _deep_scanned: bool,
    binaries: HashMap<String, Option<PathBuf>>,
    ides: HashMap<String, Option<PathBuf>>,
    extra_dirs: Vec<PathBuf>,
}

static MEM_CACHE: LazyLock<Mutex<Option<MemoryCache>>> = LazyLock::new(|| Mutex::new(None));

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn cache_file_path() -> Option<PathBuf> {
    dirs::home_dir().map(|h| h.join(".amdpit").join("cli_discovery_cache.json"))
}

fn load_disk_cache() -> DiskDiscoveryCache {
    cache_file_path()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|raw| serde_json::from_str::<DiskDiscoveryCache>(&raw).ok())
        .unwrap_or_default()
}

fn save_disk_cache(cache: &DiskDiscoveryCache) {
    let Some(path) = cache_file_path() else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(cache) {
        let _ = atomic_write::write_string_atomic(&path, &json);
    }
}

pub fn invalidate_cache() {
    if let Ok(mut guard) = MEM_CACHE.lock() {
        *guard = None;
    }
}

pub fn is_valid_executable(path: &Path) -> bool {
    let Ok(meta) = fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() || meta.len() == 0 {
        return false;
    }
    #[cfg(windows)]
    {
        path.extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| {
                matches!(
                    ext.to_ascii_lowercase().as_str(),
                    "exe" | "cmd" | "bat" | "com"
                )
            })
    }
    #[cfg(not(windows))]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.permissions().mode() & 0o111 != 0
    }
}

/// Format an executable path cleanly for PowerShell (Windows) or POSIX shell (macOS/Linux).
pub fn format_executable_for_shell(bin_name: &str, resolved: Option<&Path>) -> String {
    match resolved {
        Some(path) => {
            let s = path.to_string_lossy();
            if cfg!(windows) {
                format!("& '{}'", s.replace('\'', "''"))
            } else {
                format!("'{}'", s.replace('\'', "'\\''"))
            }
        }
        None => bin_name.to_string(),
    }
}

#[cfg(windows)]
fn expand_windows_env_vars(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let chars: Vec<char> = raw.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '%' {
            if let Some(end_rel) = chars[i + 1..].iter().position(|&c| c == '%') {
                let var_name: String = chars[i + 1..i + 1 + end_rel].iter().collect();
                if !var_name.is_empty() {
                    if let Ok(val) = env::var(&var_name) {
                        out.push_str(&val);
                        i += end_rel + 2;
                        continue;
                    }
                }
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

/// Layer 1A: Read LIVE Windows Registry PATH (`HKCU\Environment` + `HKLM\...\Environment`)
/// so newly installed CLIs are detected immediately without restarting AMD+.
#[cfg(windows)]
fn read_live_windows_registry_path_dirs() -> Vec<PathBuf> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ};
    use winreg::RegKey;

    let mut dirs = Vec::new();
    let sources = [
        (HKEY_CURRENT_USER, "Environment"),
        (
            HKEY_LOCAL_MACHINE,
            r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment",
        ),
    ];

    for (hive, subkey) in sources {
        if let Ok(key) = RegKey::predef(hive).open_subkey_with_flags(subkey, KEY_READ) {
            if let Ok(raw_path) = key.get_value::<String, _>("Path") {
                for segment in raw_path.split(';') {
                    let trimmed = segment.trim().trim_matches('"');
                    if trimmed.is_empty() {
                        continue;
                    }
                    let expanded = expand_windows_env_vars(trimmed);
                    let pb = PathBuf::from(expanded);
                    if pb.is_dir() {
                        push_unique_path(&mut dirs, pb);
                    }
                }
            }
        }
    }
    dirs
}

#[cfg(not(windows))]
fn read_live_windows_registry_path_dirs() -> Vec<PathBuf> {
    Vec::new()
}

fn push_unique_path(list: &mut Vec<PathBuf>, candidate: PathBuf) {
    let norm = candidate
        .to_string_lossy()
        .trim_end_matches(['\\', '/'])
        .to_ascii_lowercase();
    if norm.is_empty() {
        return;
    }
    let exists = list.iter().any(|p| {
        p.to_string_lossy()
            .trim_end_matches(['\\', '/'])
            .to_ascii_lowercase()
            == norm
    });
    if !exists {
        list.push(candidate);
    }
}

fn read_npmrc_prefix(home: &Path) -> Option<PathBuf> {
    let raw = fs::read_to_string(home.join(".npmrc")).ok()?;
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with(';') {
            continue;
        }
        if let Some((k, v)) = trimmed.split_once('=') {
            if k.trim().eq_ignore_ascii_case("prefix") {
                let val = v.trim().trim_matches('"').trim_matches('\'');
                if !val.is_empty() {
                    let p = PathBuf::from(val);
                    if p.is_dir() {
                        return Some(p);
                    }
                }
            }
        }
    }
    None
}

fn append_python_script_dirs(dirs: &mut Vec<PathBuf>, base: &Path) {
    let Ok(entries) = fs::read_dir(base) else {
        return;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if name.starts_with("python") || name.starts_with("py") {
            let scripts = p.join("Scripts");
            if scripts.is_dir() {
                push_unique_path(dirs, scripts);
            }
            push_unique_path(dirs, p);
        }
    }
}

/// Layer 1: Collect live PATH + all package manager / version manager / runtime bin directories.
pub fn collect_layer1_search_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();

    // 1. Live Windows Registry PATH first (captures installs done after app started)
    for d in read_live_windows_registry_path_dirs() {
        push_unique_path(&mut dirs, d);
    }

    // 2. Current process PATH
    if let Some(path_os) = env::var_os("PATH") {
        for d in env::split_paths(&path_os) {
            if d.is_dir() {
                push_unique_path(&mut dirs, d);
            }
        }
    }

    // 3. Codex wakeup runtime dirs (nvm/fnm/asdf/volta/etc.)
    for d in super::codex_wakeup::collect_runtime_search_dirs() {
        if d.is_dir() {
            push_unique_path(&mut dirs, d);
        }
    }

    // 4. User-home package manager & AI tool locations
    if let Some(home) = dirs::home_dir() {
        if let Some(npm_prefix) = read_npmrc_prefix(&home) {
            push_unique_path(&mut dirs, npm_prefix.clone());
            let npm_bin = npm_prefix.join("bin");
            if npm_bin.is_dir() {
                push_unique_path(&mut dirs, npm_bin);
            }
        }
        for rel in [
            ".local/bin",
            ".cargo/bin",
            ".uv/bin",
            ".fcc/bin",
            ".bun/bin",
            ".volta/bin",
            ".opencode/bin",
            ".claude/local",
            ".npm-global",
            ".npm-global/bin",
            ".yarn/bin",
            "scoop/shims",
            "bin",
            "AppData/Roaming/npm",
            "AppData/Local/pnpm",
            "AppData/Local/agy/bin",
            "AppData/Local/Programs/Antigravity/bin",
            "AppData/Local/Programs/cursor/resources/app/bin",
            "AppData/Local/Programs/Windsurf/bin",
            "AppData/Local/Programs/claude-code",
            "AppData/Local/Programs/nodejs",
            "AppData/Local/Programs/uv",
            "AppData/Local/Programs/Microsoft VS Code/bin",
            "AppData/Local/Microsoft/WindowsApps",
            "AppData/Local/fnm_multishells",
            "miniconda3/Scripts",
            "anaconda3/Scripts",
        ] {
            let p = home.join(rel);
            if p.is_dir() {
                push_unique_path(&mut dirs, p);
            }
        }
        append_python_script_dirs(&mut dirs, &home.join("AppData/Roaming/Python"));
        append_python_script_dirs(&mut dirs, &home.join("AppData/Local/Programs/Python"));
    }

    // 5. Explicit environment variables for package managers
    for env_key in [
        "PNPM_HOME",
        "BUN_INSTALL",
        "VOLTA_HOME",
        "CARGO_HOME",
        "UV_TOOL_BIN_DIR",
        "PIPX_BIN_DIR",
        "SCOOP",
        "NVM_HOME",
        "NVM_SYMLINK",
        "FNM_DIR",
        "FNM_MULTISHELL_PATH",
        "ChocolateyInstall",
        "CONDA_PREFIX",
    ] {
        if let Some(val) = env::var_os(env_key) {
            let base = PathBuf::from(val);
            if base.is_dir() {
                push_unique_path(&mut dirs, base.clone());
                for sub in ["bin", "shims", "Scripts"] {
                    let s = base.join(sub);
                    if s.is_dir() {
                        push_unique_path(&mut dirs, s);
                    }
                }
            }
        }
    }

    #[cfg(windows)]
    {
        for env_key in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA", "APPDATA"] {
            if let Some(val) = env::var_os(env_key) {
                let base = PathBuf::from(val);
                for sub in [
                    "nodejs",
                    "Git/cmd",
                    "npm",
                    "pnpm",
                    "agy/bin",
                    "Programs/nodejs",
                    "Programs/uv",
                    "Programs/Git/cmd",
                    "Microsoft/WindowsApps",
                ] {
                    let s = base.join(sub);
                    if s.is_dir() {
                        push_unique_path(&mut dirs, s);
                    }
                }
            }
        }
        let choco = PathBuf::from(r"C:\ProgramData\chocolatey\bin");
        if choco.is_dir() {
            push_unique_path(&mut dirs, choco);
        }
    }

    #[cfg(not(windows))]
    {
        for p in [
            "/opt/homebrew/bin",
            "/usr/local/bin",
            "/usr/bin",
            "/snap/bin",
        ] {
            let pb = PathBuf::from(p);
            if pb.is_dir() {
                push_unique_path(&mut dirs, pb);
            }
        }
    }

    dirs
}

/// Layer 2A: Scan Windows Registry Uninstall & App Paths to discover install directories on ANY drive.
#[cfg(windows)]
fn collect_registry_install_dirs() -> (Vec<PathBuf>, Vec<PathBuf>) {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ};
    use winreg::RegKey;

    let mut bin_dirs = Vec::new();
    let mut exe_files = Vec::new();

    let keywords = [
        "codex",
        "openai",
        "claude",
        "anthropic",
        "antigravity",
        "agy",
        "opencode",
        "aider",
        "cline",
        "gemini",
        "cursor",
        "windsurf",
        "node",
        "python",
        "git",
        "uv",
        "visual studio code",
        "vscode",
    ];

    let uninstall_roots = [
        (
            HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Uninstall",
        ),
        (
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
        ),
        (
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
        ),
    ];

    for (hive, path) in uninstall_roots {
        let Ok(root) = RegKey::predef(hive).open_subkey_with_flags(path, KEY_READ) else {
            continue;
        };
        for sub_name in root.enum_keys().flatten() {
            let Ok(sub) = root.open_subkey_with_flags(&sub_name, KEY_READ) else {
                continue;
            };
            let display = sub
                .get_value::<String, _>("DisplayName")
                .unwrap_or_default()
                .to_ascii_lowercase();
            let key_low = sub_name.to_ascii_lowercase();
            if !keywords
                .iter()
                .any(|kw| display.contains(kw) || key_low.contains(kw))
            {
                continue;
            }
            if let Ok(loc) = sub.get_value::<String, _>("InstallLocation") {
                let cleaned = loc.trim().trim_matches('"');
                if !cleaned.is_empty() {
                    let p = PathBuf::from(cleaned);
                    if p.is_dir() {
                        push_unique_path(&mut bin_dirs, p.clone());
                        for sub_dir in ["bin", "cmd", "Scripts", "resources", "resources/app/bin"] {
                            let child = p.join(sub_dir);
                            if child.is_dir() {
                                push_unique_path(&mut bin_dirs, child);
                            }
                        }
                    }
                }
            }
            if let Ok(icon) = sub.get_value::<String, _>("DisplayIcon") {
                let cleaned = icon
                    .split(',')
                    .next()
                    .unwrap_or("")
                    .trim()
                    .trim_matches('"');
                if !cleaned.is_empty() {
                    let p = PathBuf::from(cleaned);
                    if is_valid_executable(&p) {
                        push_unique_path(&mut exe_files, p.clone());
                        if let Some(parent) = p.parent() {
                            push_unique_path(&mut bin_dirs, parent.to_path_buf());
                            let bin = parent.join("bin");
                            if bin.is_dir() {
                                push_unique_path(&mut bin_dirs, bin);
                            }
                        }
                    }
                }
            }
        }
    }

    // App Paths registry
    for hive in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
        if let Ok(root) = RegKey::predef(hive).open_subkey_with_flags(
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths",
            KEY_READ,
        ) {
            for sub_name in root.enum_keys().flatten() {
                let low = sub_name.to_ascii_lowercase();
                if !keywords.iter().any(|kw| low.contains(kw)) {
                    continue;
                }
                if let Ok(sub) = root.open_subkey_with_flags(&sub_name, KEY_READ) {
                    if let Ok(default_val) = sub.get_value::<String, _>("") {
                        let cleaned = default_val.trim().trim_matches('"');
                        let p = PathBuf::from(cleaned);
                        if is_valid_executable(&p) {
                            push_unique_path(&mut exe_files, p.clone());
                            if let Some(parent) = p.parent() {
                                push_unique_path(&mut bin_dirs, parent.to_path_buf());
                            }
                        }
                    }
                }
            }
        }
    }

    (bin_dirs, exe_files)
}

#[cfg(not(windows))]
fn collect_registry_install_dirs() -> (Vec<PathBuf>, Vec<PathBuf>) {
    (Vec::new(), Vec::new())
}

/// Layer 2B: Scan IDE extension directories (VS Code, Cursor, Windsurf, Antigravity)
/// for bundled CLI binaries such as OpenAI's `openai.chatgpt` (`codex.exe`) or Anthropic's `claude`.
fn collect_ide_extension_bin_dirs() -> Vec<PathBuf> {
    let mut out = Vec::new();
    let Some(home) = dirs::home_dir() else {
        return out;
    };
    let ext_roots = [
        home.join(".vscode").join("extensions"),
        home.join(".vscode-insiders").join("extensions"),
        home.join(".cursor").join("extensions"),
        home.join(".windsurf").join("extensions"),
        home.join(".antigravity").join("extensions"),
    ];
    let sub_candidates = if cfg!(windows) {
        vec![
            "bin/windows-x86_64",
            "bin/win32-x64",
            "bin/windows-arm64",
            "bin",
            "resources/native-binary",
        ]
    } else if cfg!(target_os = "macos") {
        vec!["bin/macos-aarch64", "bin/macos-x86_64", "bin/darwin-arm64", "bin"]
    } else {
        vec!["bin/linux-x86_64", "bin/linux-arm64", "bin"]
    };

    for root in ext_roots {
        let Ok(entries) = fs::read_dir(&root) else {
            continue;
        };
        let mut ext_dirs: Vec<PathBuf> = entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                p.is_dir()
                    && p.file_name()
                        .and_then(|n| n.to_str())
                        .is_some_and(|n| {
                            let low = n.to_ascii_lowercase();
                            low.starts_with("openai.chatgpt")
                                || low.starts_with("openai.codex")
                                || low.starts_with("anthropic.claude")
                                || low.starts_with("saoudrizwan.claude-dev")
                                || low.starts_with("cline.")
                                || low.starts_with("opencode")
                        })
            })
            .collect();
        // Prefer latest extension version
        ext_dirs.sort();
        ext_dirs.reverse();
        for ext_dir in ext_dirs {
            for sub in &sub_candidates {
                let candidate = ext_dir.join(sub);
                if candidate.is_dir() {
                    push_unique_path(&mut out, candidate);
                }
            }
        }
    }
    out
}

/// Enumerate all fixed local drives on Windows (`C:\` .. `Z:\`).
#[cfg(windows)]
fn list_fixed_drives() -> Vec<PathBuf> {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives};

    const DRIVE_FIXED: u32 = 3;
    let mask = unsafe { GetLogicalDrives() };
    let mut drives = Vec::new();
    for i in 0..26u32 {
        if (mask & (1u32 << i)) == 0 {
            continue;
        }
        let letter = (b'A' + i as u8) as char;
        let root_str = format!("{letter}:\\");
        let wide: Vec<u16> = root_str.encode_utf16().chain(std::iter::once(0)).collect();
        let dtype = unsafe { GetDriveTypeW(PCWSTR(wide.as_ptr())) };
        if dtype == DRIVE_FIXED {
            drives.push(PathBuf::from(root_str));
        }
    }
    drives
}

#[cfg(not(windows))]
fn list_fixed_drives() -> Vec<PathBuf> {
    vec![PathBuf::from("/opt"), PathBuf::from("/usr/local")]
}

fn is_skipped_dir_name(name_lower: &str) -> bool {
    matches!(
        name_lower,
        "windows"
            | "$recycle.bin"
            | "$windows.~bt"
            | "$windows.~ws"
            | "system volume information"
            | "perflogs"
            | "recovery"
            | "msocache"
            | "winsxs"
            | ".git"
            | ".hg"
            | ".svn"
            | "target"
            | "target-amd-build"
            | "__pycache__"
            | "cache"
            | "caches"
            | "temp"
            | "tmp"
            | "logs"
            | "crashpad"
            | "gpucache"
            | "code cache"
            | "service worker"
            | "indexeddb"
    )
}

fn wanted_binary_names_map() -> HashMap<&'static str, Vec<&'static str>> {
    let mut m = HashMap::new();
    if cfg!(windows) {
        m.insert("claude", vec!["claude.exe", "claude.cmd", "claude.bat"]);
        m.insert("codex", vec!["codex.exe", "codex.cmd", "codex.bat"]);
        m.insert("agy", vec!["agy.exe", "agy.cmd", "agy.bat"]);
        m.insert("opencode", vec!["opencode.exe", "opencode.cmd", "opencode.bat"]);
        m.insert("aider", vec!["aider.exe", "aider.cmd", "aider.bat"]);
        m.insert("cline", vec!["cline.exe", "cline.cmd", "cline.bat"]);
        m.insert("gemini_cli", vec!["gemini.exe", "gemini.cmd", "gemini.bat"]);
        m.insert("node", vec!["node.exe"]);
        m.insert("npm", vec!["npm.cmd", "npm.exe"]);
        m.insert("git", vec!["git.exe"]);
        m.insert("uv", vec!["uv.exe"]);
        m.insert("cursor", vec!["cursor.cmd", "cursor.exe"]);
        m.insert("windsurf", vec!["windsurf.cmd", "windsurf.exe"]);
    } else {
        m.insert("claude", vec!["claude"]);
        m.insert("codex", vec!["codex"]);
        m.insert("agy", vec!["agy"]);
        m.insert("opencode", vec!["opencode"]);
        m.insert("aider", vec!["aider"]);
        m.insert("cline", vec!["cline"]);
        m.insert("gemini_cli", vec!["gemini"]);
        m.insert("node", vec!["node"]);
        m.insert("npm", vec!["npm"]);
        m.insert("git", vec!["git"]);
        m.insert("uv", vec!["uv"]);
        m.insert("cursor", vec!["cursor"]);
        m.insert("windsurf", vec!["windsurf"]);
    }
    m
}

fn wanted_ide_names_map() -> HashMap<&'static str, Vec<&'static str>> {
    let mut m = HashMap::new();
    if cfg!(windows) {
        m.insert("antigravity", vec!["antigravity.exe", "antigravity ide.exe"]);
        m.insert("cursor", vec!["cursor.exe"]);
        m.insert("windsurf", vec!["windsurf.exe"]);
        m.insert("claude", vec!["claude.exe"]);
        m.insert("codex", vec!["codex.exe"]);
    }
    m
}

fn scan_directory_tree_bounded(
    root: &Path,
    max_depth: usize,
    deadline: Instant,
    missing_bins: &HashSet<String>,
    bin_names: &HashMap<&'static str, Vec<&'static str>>,
    found_bins: &mut HashMap<String, PathBuf>,
    found_dirs: &mut Vec<PathBuf>,
) {
    if missing_bins.is_empty() || Instant::now() >= deadline {
        return;
    }

    // Build reverse lookup filename -> (tool_id, priority_rank)
    let mut name_lookup: HashMap<String, (&'static str, usize)> = HashMap::new();
    for (&tool_id, names) in bin_names {
        if !missing_bins.contains(tool_id) {
            continue;
        }
        for (rank, name) in names.iter().enumerate() {
            name_lookup.insert(name.to_ascii_lowercase(), (tool_id, rank));
        }
    }
    if name_lookup.is_empty() {
        return;
    }

    let mut best_rank: HashMap<String, usize> = HashMap::new();
    let mut stack: Vec<(PathBuf, usize)> = vec![(root.to_path_buf(), 0)];

    while let Some((dir, depth)) = stack.pop() {
        if Instant::now() >= deadline || found_bins.len() >= missing_bins.len() {
            break;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            let fname = entry.file_name().to_string_lossy().to_string();
            let fname_low = fname.to_ascii_lowercase();
            let path = entry.path();

            if ft.is_file() {
                if let Some(&(tool_id, rank)) = name_lookup.get(&fname_low) {
                    let prev_rank = best_rank.get(tool_id).copied().unwrap_or(usize::MAX);
                    if rank < prev_rank && is_valid_executable(&path) {
                        best_rank.insert(tool_id.to_string(), rank);
                        found_bins.insert(tool_id.to_string(), path.clone());
                        if let Some(parent) = path.parent() {
                            push_unique_path(found_dirs, parent.to_path_buf());
                        }
                    }
                }
            } else if ft.is_dir() && depth < max_depth {
                if is_skipped_dir_name(&fname_low) {
                    continue;
                }
                if fname_low == "node_modules" {
                    // Only inspect node_modules/.bin
                    let dot_bin = path.join(".bin");
                    if dot_bin.is_dir() {
                        stack.push((dot_bin, depth + 1));
                    }
                    continue;
                }
                stack.push((path, depth + 1));
            }
        }
    }
}

/// Layer 3: Parallel ultra-fast multi-drive scan across all fixed drives (`C:\`..`Z:\`).
/// Phase A scans high-probability tool roots across all drives in parallel (<300ms).
/// Phase B (when `full_deep` is true) scans all non-system folders across all drives in parallel
/// using `std::thread::scope`, with instant `AtomicBool` early-stop as soon as every missing binary is found.
fn scan_multi_drive_for_missing(
    missing_bins: &HashSet<String>,
    full_deep: bool,
) -> (HashMap<String, PathBuf>, Vec<PathBuf>) {
    let mut found_bins = HashMap::new();
    let mut found_dirs = Vec::new();
    if missing_bins.is_empty() {
        return (found_bins, found_dirs);
    }

    let bin_names = wanted_binary_names_map();
    let deadline = Instant::now() + if full_deep { DEEP_SCAN_BUDGET } else { Duration::from_millis(900) };
    let drives = list_fixed_drives();

    let common_roots = [
        "Program Files",
        "Program Files (x86)",
        "Programs",
        "Apps",
        "Tools",
        "Dev",
        "Software",
        "Portable",
        "AI",
        "CLI",
        "npm",
        "nodejs",
        "Scoop",
        "Python",
        "Python313",
        "Python312",
        "Python311",
        "Users",
    ];

    // Phase A: Priority tool roots across ALL drives in parallel
    let mut priority_roots: Vec<PathBuf> = Vec::new();
    for drive in &drives {
        for sub in common_roots {
            let candidate = drive.join(sub);
            if candidate.is_dir() {
                priority_roots.push(candidate);
            }
        }
    }

    let shared_bins = Mutex::new(HashMap::<String, PathBuf>::new());
    let shared_dirs = Mutex::new(Vec::<PathBuf>::new());
    let all_found = AtomicBool::new(false);
    let target_count = missing_bins.len();

    let run_parallel_roots = |roots: &[PathBuf], max_depth: usize, phase_deadline: Instant| {
        if roots.is_empty() || all_found.load(Ordering::Relaxed) || Instant::now() >= phase_deadline {
            return;
        }
        let worker_count = roots.len().min(6).max(1);
        let chunk_size = (roots.len() + worker_count - 1) / worker_count;
        std::thread::scope(|s| {
            for chunk in roots.chunks(chunk_size) {
                let shared_bins_ref = &shared_bins;
                let shared_dirs_ref = &shared_dirs;
                let all_found_ref = &all_found;
                let bin_names_ref = &bin_names;
                s.spawn(move || {
                    for root in chunk {
                        if all_found_ref.load(Ordering::Relaxed) || Instant::now() >= phase_deadline {
                            break;
                        }
                        let still_missing: HashSet<String> = {
                            let guard = shared_bins_ref.lock().unwrap_or_else(|e| e.into_inner());
                            missing_bins
                                .iter()
                                .filter(|id| !guard.contains_key(*id))
                                .cloned()
                                .collect()
                        };
                        if still_missing.is_empty() {
                            all_found_ref.store(true, Ordering::Relaxed);
                            break;
                        }
                        let mut local_bins = HashMap::new();
                        let mut local_dirs = Vec::new();
                        scan_directory_tree_bounded(
                            root,
                            max_depth,
                            phase_deadline,
                            &still_missing,
                            bin_names_ref,
                            &mut local_bins,
                            &mut local_dirs,
                        );
                        if !local_bins.is_empty() {
                            let mut guard = shared_bins_ref.lock().unwrap_or_else(|e| e.into_inner());
                            for (k, v) in local_bins {
                                guard.entry(k).or_insert(v);
                            }
                            if guard.len() >= target_count {
                                all_found_ref.store(true, Ordering::Relaxed);
                            }
                        }
                        if !local_dirs.is_empty() {
                            let mut dguard = shared_dirs_ref.lock().unwrap_or_else(|e| e.into_inner());
                            for d in local_dirs {
                                push_unique_path(&mut dguard, d);
                            }
                        }
                    }
                });
            }
        });
    };

    // Fast priority pass across all drives (bounded 1.5s in deep mode, 900ms otherwise)
    let phase_a_deadline = deadline.min(Instant::now() + Duration::from_millis(1500));
    run_parallel_roots(&priority_roots, 3, phase_a_deadline);

    // Phase B: Full parallel multi-drive sweep for any remaining missing binaries
    if full_deep && !all_found.load(Ordering::Relaxed) && Instant::now() < deadline {
        run_parallel_roots(&drives, 5, deadline);
    }

    if let Ok(guard) = shared_bins.into_inner() {
        found_bins = guard;
    }
    if let Ok(guard) = shared_dirs.into_inner() {
        found_dirs = guard;
    }

    (found_bins, found_dirs)
}

fn find_in_dirs(dirs: &[PathBuf], names: &[&str]) -> Option<PathBuf> {
    for name in names {
        for dir in dirs {
            let p = dir.join(name);
            if is_valid_executable(&p) {
                return Some(p);
            }
        }
    }
    None
}

fn resolve_specialized_cli(id: &str) -> Option<PathBuf> {
    match id {
        "claude" => crate::commands::cli_launch_path::resolve_claude_cli().ok(),
        "codex" => super::codex_wakeup::resolve_cli_runtime()
            .ok()
            .map(|rt| PathBuf::from(rt.binary_path))
            .filter(|p| is_valid_executable(p)),
        "agy" => crate::commands::account::cli_launch::detect_cli()
            .filter(|p| is_valid_executable(p)),
        _ => None,
    }
}

fn run_discovery(force_refresh: bool, full_deep: bool) -> MemoryCache {
    if !force_refresh && !full_deep {
        if let Ok(guard) = MEM_CACHE.lock() {
            if let Some(ref cached) = *guard {
                if cached.captured_at.elapsed() < MEMORY_CACHE_TTL {
                    return cached.clone();
                }
            }
        }
    }

    let disk_cache = load_disk_cache();
    let bin_names = wanted_binary_names_map();
    let mut binaries: HashMap<String, Option<PathBuf>> = HashMap::new();
    let mut extra_dirs = collect_layer1_search_dirs();

    // Seed from validated disk cache entries first (unless force_refresh)
    if !force_refresh {
        for (id, raw_path) in &disk_cache.binaries {
            let pb = PathBuf::from(raw_path);
            if is_valid_executable(&pb) {
                if let Some(parent) = pb.parent() {
                    push_unique_path(&mut extra_dirs, parent.to_path_buf());
                }
                binaries.insert(id.clone(), Some(pb));
            }
        }
        for dir in &disk_cache.extra_dirs {
            let pb = PathBuf::from(dir);
            if pb.is_dir() {
                push_unique_path(&mut extra_dirs, pb);
            }
        }
    }

    // Layer 2: Registry Uninstall / App Paths + IDE extensions
    let (reg_dirs, reg_exes) = collect_registry_install_dirs();
    for d in reg_dirs {
        push_unique_path(&mut extra_dirs, d);
    }
    for d in collect_ide_extension_bin_dirs() {
        push_unique_path(&mut extra_dirs, d);
    }

    // Resolve all known binaries via specialized resolvers + Layer 1 & 2 dirs
    for (&tool_id, names) in &bin_names {
        if binaries.get(tool_id).and_then(|v| v.as_ref()).is_some() {
            continue;
        }
        let resolved = resolve_specialized_cli(tool_id)
            .or_else(|| find_in_dirs(&extra_dirs, names))
            .or_else(|| {
                reg_exes
                    .iter()
                    .find(|exe| {
                        exe.file_name()
                            .and_then(|n| n.to_str())
                            .is_some_and(|n| names.iter().any(|w| n.eq_ignore_ascii_case(w)))
                    })
                    .cloned()
            });
        if let Some(ref p) = resolved {
            if let Some(parent) = p.parent() {
                push_unique_path(&mut extra_dirs, parent.to_path_buf());
            }
        }
        binaries.insert(tool_id.to_string(), resolved);
    }

    // Layer 3: Multi-drive scan ONLY for binaries still missing!
    let missing_bins: HashSet<String> = binaries
        .iter()
        .filter(|(_, v)| v.is_none())
        .map(|(k, _)| k.clone())
        .collect();

    if !missing_bins.is_empty() {
        let (found_multi, multi_dirs) = scan_multi_drive_for_missing(&missing_bins, full_deep);
        for d in multi_dirs {
            push_unique_path(&mut extra_dirs, d);
        }
        for (id, path) in found_multi {
            binaries.insert(id, Some(path));
        }
    }

    // Resolve IDE executables from registry exes + extra dirs as well
    let mut ides: HashMap<String, Option<PathBuf>> = HashMap::new();
    let ide_names = wanted_ide_names_map();
    for (&ide_id, names) in &ide_names {
        let found = reg_exes
            .iter()
            .find(|exe| {
                exe.file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| names.iter().any(|w| n.eq_ignore_ascii_case(w)))
            })
            .cloned()
            .or_else(|| find_in_dirs(&extra_dirs, names));
        ides.insert(ide_id.to_string(), found);
    }

    // Persist discovered valid paths to disk cache
    let mut next_disk = DiskDiscoveryCache {
        updated_at_ms: now_ms(),
        binaries: BTreeMap::new(),
        ides: BTreeMap::new(),
        extra_dirs: extra_dirs
            .iter()
            .take(64)
            .map(|p| p.to_string_lossy().to_string())
            .collect(),
    };
    for (id, opt) in &binaries {
        if let Some(p) = opt {
            next_disk
                .binaries
                .insert(id.clone(), p.to_string_lossy().to_string());
        }
    }
    for (id, opt) in &ides {
        if let Some(p) = opt {
            next_disk
                .ides
                .insert(id.clone(), p.to_string_lossy().to_string());
        }
    }
    save_disk_cache(&next_disk);

    let snapshot = MemoryCache {
        captured_at: Instant::now(),
        _deep_scanned: full_deep,
        binaries,
        ides,
        extra_dirs,
    };

    if let Ok(mut guard) = MEM_CACHE.lock() {
        *guard = Some(snapshot.clone());
    }
    snapshot
}

pub fn detect_binary(id: &str) -> Option<PathBuf> {
    let snapshot = run_discovery(false, false);
    snapshot.binaries.get(id).cloned().flatten()
}

pub fn detect_ide_extra(id: &str) -> Option<PathBuf> {
    let snapshot = run_discovery(false, false);
    snapshot.ides.get(id).cloned().flatten()
}

pub fn run_full_deep_scan() -> Vec<QuickCliToolStatus> {
    if DEEP_SCAN_IN_FLIGHT.swap(true, Ordering::SeqCst) {
        return list_quick_cli_tools(false);
    }
    let started = Instant::now();
    if let Ok(mut st) = LAST_SCAN_STATE.lock() {
        st.scanning = true;
        st.continuous_active = CONTINUOUS_SCANNER_STARTED.load(Ordering::Relaxed);
    }
    invalidate_cache();
    let _ = run_discovery(true, true);
    let tools = list_quick_cli_tools(false);
    let elapsed_ms = started.elapsed().as_millis() as u64;
    let cycle = DEEP_SCAN_CYCLE_COUNT.fetch_add(1, Ordering::Relaxed) + 1;
    let next_state = CliDeepScanState {
        tools: tools.clone(),
        scanned_at_ms: now_ms(),
        duration_ms: elapsed_ms,
        cycle_count: cycle,
        scanning: false,
        continuous_active: CONTINUOUS_SCANNER_STARTED.load(Ordering::Relaxed),
    };
    if let Ok(mut st) = LAST_SCAN_STATE.lock() {
        *st = next_state;
    }
    DEEP_SCAN_IN_FLIGHT.store(false, Ordering::SeqCst);
    tools
}

pub fn get_deep_scan_state() -> CliDeepScanState {
    if let Ok(st) = LAST_SCAN_STATE.lock() {
        if !st.tools.is_empty() || st.cycle_count > 0 {
            return st.clone();
        }
    }
    let tools = list_quick_cli_tools(false);
    CliDeepScanState {
        tools,
        scanned_at_ms: now_ms(),
        duration_ms: 0,
        cycle_count: DEEP_SCAN_CYCLE_COUNT.load(Ordering::Relaxed),
        scanning: DEEP_SCAN_IN_FLIGHT.load(Ordering::Relaxed),
        continuous_active: CONTINUOUS_SCANNER_STARTED.load(Ordering::Relaxed),
    }
}

fn quick_tools_signature(tools: &[QuickCliToolStatus]) -> String {
    let mut sig = String::new();
    for t in tools {
        sig.push_str(&t.id);
        sig.push(':');
        sig.push(if t.installed { '1' } else { '0' });
        sig.push(':');
        if let Some(ref p) = t.path {
            sig.push_str(p);
        }
        sig.push('|');
    }
    sig
}

/// Event-driven startup discovery: waits briefly for UI startup to settle,
/// reuses a fresh (<30 min) on-disk cache immediately, or runs a single bounded
/// deep scan once and exits cleanly (0% idle CPU, 0 background disk I/O).
pub fn spawn_continuous_deep_scanner(app_handle: tauri::AppHandle) {
    if CONTINUOUS_SCANNER_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::Builder::new()
        .name("amd-cli-startup-scan".to_string())
        .spawn(move || {
            // Yield 6s so initial window paint and primary account sync finish smoothly.
            std::thread::sleep(Duration::from_secs(6));
            if !super::process_memory::background_work_allowed() {
                return;
            }

            let disk = load_disk_cache();
            let cache_fresh = disk.updated_at_ms > 0
                && !disk.binaries.is_empty()
                && now_ms().saturating_sub(disk.updated_at_ms) <= DISK_CACHE_FRESH_MS;

            if cache_fresh {
                let started = Instant::now();
                let tools = list_quick_cli_tools(false);
                let cycle = DEEP_SCAN_CYCLE_COUNT.fetch_add(1, Ordering::Relaxed) + 1;
                let state = CliDeepScanState {
                    tools,
                    scanned_at_ms: now_ms(),
                    duration_ms: started.elapsed().as_millis() as u64,
                    cycle_count: cycle,
                    scanning: false,
                    continuous_active: false,
                };
                if let Ok(mut st) = LAST_SCAN_STATE.lock() {
                    *st = state.clone();
                }
                let _ = app_handle.emit("cli-deep-scan-updated", &state);
                return;
            }

            let _ = run_full_deep_scan();
            let mut initial_state = get_deep_scan_state();
            initial_state.continuous_active = false;
            if let Ok(mut st) = LAST_SCAN_STATE.lock() {
                *st = initial_state.clone();
            }
            let _ = app_handle.emit("cli-deep-scan-updated", &initial_state);
        })
        .ok();
}

/// Build an enriched PATH string combining LIVE Windows Registry PATH + all discovered CLI bin dirs.
pub fn build_live_enriched_path() -> Option<String> {
    let snapshot = run_discovery(false, false);
    let mut combined: Vec<PathBuf> = Vec::new();
    for d in snapshot.extra_dirs {
        if d.is_dir() {
            push_unique_path(&mut combined, d);
        }
    }
    if let Some(existing) = env::var_os("PATH") {
        for d in env::split_paths(&existing) {
            push_unique_path(&mut combined, d);
        }
    }
    env::join_paths(combined)
        .ok()
        .map(|os| os.to_string_lossy().to_string())
}

/// Build a self-healing PowerShell / Bash install command with runtime preflight,
/// live PATH refresh, official package installation, and post-install verification.
pub fn smart_install_command(id: &str) -> (String, String, Option<String>, String) {
    if cfg!(windows) {
        let refresh_path_ps = "$env:PATH = ([Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User') + ';' + \"$env:APPDATA\\npm;$env:LOCALAPPDATA\\pnpm;$env:USERPROFILE\\.local\\bin;$env:USERPROFILE\\.opencode\\bin;$env:LOCALAPPDATA\\agy\\bin;C:\\Program Files\\nodejs;$env:LOCALAPPDATA\\Programs\\nodejs\")";
        let ensure_npm_ps = format!(
            "{refresh_path_ps}; if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {{ Write-Host '[AMD+] Chưa thấy Node.js/npm — đang cài Node.js LTS qua winget...' -ForegroundColor Yellow; winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements; {refresh_path_ps} }}"
        );
        match id {
            "codex" => (
                format!("{ensure_npm_ps}; Write-Host '[AMD+] Đang cài đặt OpenAI Codex CLI (@openai/codex)...' -ForegroundColor Cyan; npm.cmd install -g @openai/codex; {refresh_path_ps}; $exe = (Get-Command codex.exe,codex.cmd -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source); if ($exe) {{ Write-Host \"[AMD+] Cài đặt thành công: $exe\" -ForegroundColor Green; & $exe --version }} else {{ Write-Host '[AMD+] Cài xong, hãy bấm Làm mới để AMD+ tự nhận.' -ForegroundColor Yellow }}"),
                "Tự kiểm tra Node.js/npm → cài @openai/codex → tự nạp PATH & xác minh".to_string(),
                Some("Node.js / npm".to_string()),
                "https://github.com/openai/codex".to_string(),
            ),
            "claude" => (
                format!("{refresh_path_ps}; Write-Host '[AMD+] Đang cài đặt Claude Code CLI (Native Installer)...' -ForegroundColor Cyan; irm https://claude.ai/install.ps1 | iex; {refresh_path_ps}; $exe = (Get-Command claude.exe,claude.cmd -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source); if ($exe) {{ Write-Host \"[AMD+] Cài đặt thành công: $exe\" -ForegroundColor Green; & $exe --version }}"),
                "Cài bản Native chính thức từ Anthropic (không cần Node.js)".to_string(),
                None,
                "https://code.claude.com/docs/en/overview".to_string(),
            ),
            "agy" => (
                format!("{refresh_path_ps}; Write-Host '[AMD+] Đang cài đặt Antigravity CLI (agy)...' -ForegroundColor Cyan; irm https://antigravity.google/cli/install.ps1 | iex; {refresh_path_ps}; $exe = (Get-Command agy.exe,agy.cmd -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source); if ($exe) {{ Write-Host \"[AMD+] Cài đặt thành công: $exe\" -ForegroundColor Green; & $exe --version }}"),
                "Cài Antigravity CLI chính thức từ Google".to_string(),
                None,
                "https://antigravity.google/download#antigravity-cli".to_string(),
            ),
            "opencode" => (
                format!("{ensure_npm_ps}; Write-Host '[AMD+] Đang cài đặt OpenCode CLI (opencode-ai)...' -ForegroundColor Cyan; npm.cmd install -g opencode-ai; {refresh_path_ps}; $exe = (Get-Command opencode.exe,opencode.cmd -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source); if ($exe) {{ Write-Host \"[AMD+] Cài đặt thành công: $exe\" -ForegroundColor Green; & $exe --version }}"),
                "Tự kiểm tra Node.js/npm → cài gói chính thức opencode-ai → xác minh".to_string(),
                Some("Node.js / npm".to_string()),
                "https://opencode.ai/".to_string(),
            ),
            "aider" => (
                format!("{refresh_path_ps}; if (-not (Get-Command uv.exe -ErrorAction SilentlyContinue)) {{ Write-Host '[AMD+] Chưa thấy uv — đang tự cài uv (cô lập Python sạch)...' -ForegroundColor Yellow; irm https://astral.sh/uv/install.ps1 | iex; {refresh_path_ps} }}; Write-Host '[AMD+] Đang cài đặt Aider (aider-chat) qua uv tool...' -ForegroundColor Cyan; uv.exe tool install --force --python python3.12 aider-chat; {refresh_path_ps}; $exe = (Get-Command aider.exe,aider.cmd -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source); if ($exe) {{ Write-Host \"[AMD+] Cài đặt thành công: $exe\" -ForegroundColor Green; & $exe --version }}"),
                "Tự cài uv nếu thiếu → cài aider-chat cô lập Python 3.12 (tránh lỗi pip)".to_string(),
                Some("uv (tự cài)".to_string()),
                "https://aider.chat/".to_string(),
            ),
            "cline" => (
                format!("{ensure_npm_ps}; Write-Host '[AMD+] Đang cài đặt Cline CLI (cline)...' -ForegroundColor Cyan; npm.cmd install -g cline; {refresh_path_ps}; $exe = (Get-Command cline.exe,cline.cmd -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source); if ($exe) {{ Write-Host \"[AMD+] Cài đặt thành công: $exe\" -ForegroundColor Green; & $exe --version }}"),
                "Tự kiểm tra Node.js/npm → cài gói chính thức cline → xác minh".to_string(),
                Some("Node.js / npm".to_string()),
                "https://docs.cline.bot/".to_string(),
            ),
            "gemini_cli" => (
                format!("{ensure_npm_ps}; Write-Host '[AMD+] Đang cài đặt Google Gemini CLI (@google/gemini-cli)...' -ForegroundColor Cyan; npm.cmd install -g @google/gemini-cli; {refresh_path_ps}; $exe = (Get-Command gemini.exe,gemini.cmd -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source); if ($exe) {{ Write-Host \"[AMD+] Cài đặt thành công: $exe\" -ForegroundColor Green; & $exe --version }}"),
                "Tự kiểm tra Node.js/npm → cài @google/gemini-cli → xác minh".to_string(),
                Some("Node.js / npm".to_string()),
                "https://github.com/google-gemini/gemini-cli".to_string(),
            ),
            _ => (
                String::new(),
                "Cài đặt CLI từ trang chủ chính thức".to_string(),
                None,
                "https://github.com/".to_string(),
            ),
        }
    } else {
        match id {
            "codex" => (
                "npm install -g @openai/codex && codex --version".to_string(),
                "Cài OpenAI Codex CLI qua npm".to_string(),
                Some("Node.js / npm".to_string()),
                "https://github.com/openai/codex".to_string(),
            ),
            "claude" => (
                "curl -fsSL https://claude.ai/install.sh | bash && claude --version".to_string(),
                "Cài Claude Code chính thức".to_string(),
                None,
                "https://code.claude.com/docs/en/overview".to_string(),
            ),
            "agy" => (
                "curl -fsSL https://antigravity.google/cli/install.sh | bash && agy --version".to_string(),
                "Cài Antigravity CLI chính thức".to_string(),
                None,
                "https://antigravity.google/download#antigravity-cli".to_string(),
            ),
            "opencode" => (
                "npm install -g opencode-ai && opencode --version".to_string(),
                "Cài OpenCode CLI (opencode-ai)".to_string(),
                Some("Node.js / npm".to_string()),
                "https://opencode.ai/".to_string(),
            ),
            "aider" => (
                "command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh; export PATH=\"$HOME/.local/bin:$PATH\"; uv tool install --force --python python3.12 aider-chat && aider --version".to_string(),
                "Cài Aider qua uv tool".to_string(),
                Some("uv (tự cài)".to_string()),
                "https://aider.chat/".to_string(),
            ),
            "cline" => (
                "npm install -g cline && cline --version".to_string(),
                "Cài Cline CLI qua npm".to_string(),
                Some("Node.js / npm".to_string()),
                "https://docs.cline.bot/".to_string(),
            ),
            "gemini_cli" => (
                "npm install -g @google/gemini-cli && gemini --version".to_string(),
                "Cài Google Gemini CLI qua npm".to_string(),
                Some("Node.js / npm".to_string()),
                "https://github.com/google-gemini/gemini-cli".to_string(),
            ),
            _ => (
                String::new(),
                "Cài đặt CLI từ trang chủ chính thức".to_string(),
                None,
                "https://github.com/".to_string(),
            ),
        }
    }
}

pub fn list_quick_cli_tools(force_refresh: bool) -> Vec<QuickCliToolStatus> {
    let snapshot = run_discovery(force_refresh, false);
    let specs: [(&str, &str, &str); 7] = [
        ("claude", "Claude Code", "claude"),
        ("codex", "Codex CLI", "codex"),
        ("agy", "Antigravity CLI", "agy"),
        ("gemini_cli", "Gemini CLI", "gemini"),
        ("opencode", "OpenCode", "opencode"),
        ("aider", "Aider", "aider"),
        ("cline", "Cline CLI", "cline"),
    ];

    specs
        .into_iter()
        .map(|(id, label, bin_name)| {
            let resolved = snapshot.binaries.get(id).cloned().flatten();
            let launch_command = format_executable_for_shell(bin_name, resolved.as_deref());
            let (install_command, install_hint, requires_runtime, docs_url) =
                smart_install_command(id);
            QuickCliToolStatus {
                id: id.to_string(),
                label: label.to_string(),
                binary_name: bin_name.to_string(),
                installed: resolved.is_some(),
                path: resolved.map(|p| p.to_string_lossy().to_string()),
                launch_command,
                install_command,
                install_hint,
                requires_runtime,
                docs_url,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_executable_safely_with_spaces_and_quotes() {
        let p = PathBuf::from(r"C:\Program Files\My's Tools\codex.cmd");
        let cmd = format_executable_for_shell("codex", Some(&p));
        if cfg!(windows) {
            assert_eq!(cmd, "& 'C:\\Program Files\\My''s Tools\\codex.cmd'");
        } else {
            assert!(cmd.contains("codex.cmd"));
        }
    }

    #[test]
    fn provides_valid_smart_install_commands_for_all_7_clis() {
        for id in ["claude", "codex", "agy", "opencode", "aider", "cline", "gemini_cli"] {
            let (cmd, hint, _rt, docs) = smart_install_command(id);
            assert!(!cmd.is_empty(), "missing install command for {id}");
            assert!(!hint.is_empty(), "missing install hint for {id}");
            assert!(docs.starts_with("https://"), "missing docs url for {id}");
        }
        let (opencode_cmd, _, _, _) = smart_install_command("opencode");
        assert!(opencode_cmd.contains("opencode-ai"));
        let (codex_cmd, _, _, _) = smart_install_command("codex");
        assert!(codex_cmd.contains("@openai/codex"));
        let (aider_cmd, _, _, _) = smart_install_command("aider");
        assert!(aider_cmd.contains("aider-chat"));
    }

    #[test]
    fn bounded_tree_scan_finds_binary_on_custom_folder() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let custom_dir = tmp.path().join("CustomInstall").join("MyCodex");
        fs::create_dir_all(&custom_dir).unwrap();
        let bin_file = if cfg!(windows) {
            custom_dir.join("codex.exe")
        } else {
            custom_dir.join("codex")
        };
        fs::write(&bin_file, b"stub-binary").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mut perms = fs::metadata(&bin_file).unwrap().permissions();
            perms.set_mode(0o755);
            fs::set_permissions(&bin_file, perms).unwrap();
        }

        let mut missing = HashSet::new();
        missing.insert("codex".to_string());
        let mut found_bins = HashMap::new();
        let mut found_dirs = Vec::new();
        scan_directory_tree_bounded(
            tmp.path(),
            4,
            Instant::now() + Duration::from_secs(2),
            &missing,
            &wanted_binary_names_map(),
            &mut found_bins,
            &mut found_dirs,
        );
        assert_eq!(found_bins.get("codex"), Some(&bin_file));
    }
}
