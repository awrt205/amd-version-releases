//! Host-side supervisor & JSON-line IPC bridge for the GPUI native surface (`amdpit-native`).
//!
//! - Extracts embedded `amdpit-native.exe.gz` (verified by SHA-256) into `%LOCALAPPDATA%\AMD+\bin\amdpit-native.exe`.
//! - Spawns `amdpit-native` with piped stdin/stdout (Windows `CREATE_NO_WINDOW`) and enforces a bounded
//!   crash restart budget (max 3 restarts per 30s).
//! - Any spawn/extraction/IPC failure or crash-loop cleanly falls back to the legacy WebView2
//!   `FloatingCardWindow` without losing any functionality.

use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Runtime};

use crate::modules::{config, floating_card_window, logger};

#[cfg(all(windows, has_embedded_native_surface))]
const EMBEDDED_NATIVE_GZ: Option<&[u8]> =
    Some(include_bytes!("../../resources/embedded/amdpit-native.exe.gz"));
#[cfg(all(windows, has_embedded_native_surface))]
const EMBEDDED_NATIVE_MANIFEST_RAW: Option<&str> =
    Some(include_str!("../../resources/embedded/amdpit-native.manifest.json"));

#[cfg(not(all(windows, has_embedded_native_surface)))]
const EMBEDDED_NATIVE_GZ: Option<&[u8]> = None;
#[cfg(not(all(windows, has_embedded_native_surface)))]
const EMBEDDED_NATIVE_MANIFEST_RAW: Option<&str> = None;

const MAX_CRASHES_IN_WINDOW: usize = 3;
const CRASH_WINDOW: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EmbeddedNativeManifest {
    version: String,
    sha256: String,
    #[allow(dead_code)]
    raw_bytes: u64,
    #[allow(dead_code)]
    compressed_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SnapshotPayload {
    platforms: Vec<PlatformTabDto>,
    selected_platform: String,
    accounts: Vec<serde_json::Value>,
    theme: String,
    background_opacity: f64,
    minimal: bool,
    always_on_top: bool,
    privacy_mode: bool,
    reduced_motion: bool,
    confirm_on_close: bool,
    instance_context: Option<serde_json::Value>,
    client_init_status: Option<serde_json::Value>,
    status_error: Option<String>,
    position_x: Option<i32>,
    position_y: Option<i32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PlatformTabDto {
    id: String,
    label: String,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum NativeEvent {
    Ready {
        pid: u32,
        version: String,
    },
    Action {
        req_id: u64,
        action: serde_json::Value,
    },
    PositionChanged {
        x: i32,
        y: i32,
    },
    Closed,
}

struct NativeProcessState {
    child: Option<Child>,
    stdin: Option<ChildStdin>,
    recent_crashes: VecDeque<Instant>,
    fallback_latched: bool,
}

impl Default for NativeProcessState {
    fn default() -> Self {
        Self {
            child: None,
            stdin: None,
            recent_crashes: VecDeque::new(),
            fallback_latched: false,
        }
    }
}

static STATE: LazyLock<Mutex<NativeProcessState>> =
    LazyLock::new(|| Mutex::new(NativeProcessState::default()));

pub fn installed_binary_path() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        dirs::data_local_dir().map(|d| d.join("AMD+").join("bin").join("amdpit-native.exe"))
    }
    #[cfg(not(windows))]
    {
        dirs::data_local_dir().map(|d| d.join("AMD+").join("bin").join("amdpit-native"))
    }
}

fn verify_sha256(path: &Path, expected_hex: &str) -> bool {
    use sha2::{Digest, Sha256};
    let Ok(bytes) = std::fs::read(path) else {
        return false;
    };
    let digest = Sha256::digest(&bytes);
    let actual = format!("{digest:x}");
    actual.eq_ignore_ascii_case(expected_hex)
}

fn extract_embedded_binary() -> Result<PathBuf, String> {
    let dest = installed_binary_path()
        .ok_or_else(|| "Không xác định được thư mục %LOCALAPPDATA%\\AMD+\\bin".to_string())?;

    if let (Some(gz_bytes), Some(manifest_raw)) = (EMBEDDED_NATIVE_GZ, EMBEDDED_NATIVE_MANIFEST_RAW)
    {
        let manifest: EmbeddedNativeManifest = serde_json::from_str(manifest_raw)
            .map_err(|e| format!("Manifest amdpit-native không hợp lệ: {e}"))?;
        if dest.exists() && verify_sha256(&dest, &manifest.sha256) {
            return Ok(dest);
        }
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Tạo thư mục bin cho amdpit-native thất bại: {e}"))?;
        }
        let mut decoder = flate2::read::GzDecoder::new(gz_bytes);
        let mut raw = Vec::new();
        std::io::Read::read_to_end(&mut decoder, &mut raw)
            .map_err(|e| format!("Giải nén amdpit-native thất bại: {e}"))?;

        let tmp = dest.with_extension("exe.tmp");
        std::fs::write(&tmp, &raw)
            .map_err(|e| format!("Ghi tệp tạm amdpit-native thất bại: {e}"))?;
        if !verify_sha256(&tmp, &manifest.sha256) {
            let _ = std::fs::remove_file(&tmp);
            return Err(format!(
                "SHA-256 amdpit-native v{} không khớp",
                manifest.version
            ));
        }
        let _ = std::fs::remove_file(&dest);
        std::fs::rename(&tmp, &dest)
            .map_err(|e| format!("Cài đặt amdpit-native thất bại: {e}"))?;
        return Ok(dest);
    }

    // Dev / pre-installed fallback: check installed path or sibling build output
    if dest.exists() {
        return Ok(dest);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            #[cfg(windows)]
            let sibling = dir.join("amdpit-native.exe");
            #[cfg(not(windows))]
            let sibling = dir.join("amdpit-native");
            if sibling.exists() {
                return Ok(sibling);
            }
        }
    }

    Err("Chưa tìm thấy tệp thực thi amdpit-native (sẽ tự lùi về thẻ nổi WebView)".to_string())
}

fn build_initial_snapshot() -> SnapshotPayload {
    let cfg = config::get_user_config();
    let theme = if cfg.theme.eq_ignore_ascii_case("light") {
        "light"
    } else {
        "dark"
    };
    SnapshotPayload {
        platforms: vec![
            PlatformTabDto { id: "antigravity".into(), label: "Antigravity".into() },
            PlatformTabDto { id: "codex".into(), label: "Codex".into() },
            PlatformTabDto { id: "claude".into(), label: "Claude".into() },
            PlatformTabDto { id: "gemini".into(), label: "Gemini".into() },
            PlatformTabDto { id: "cursor".into(), label: "Cursor".into() },
            PlatformTabDto { id: "kiro".into(), label: "Kiro".into() },
            PlatformTabDto { id: "github_copilot".into(), label: "Copilot".into() },
            PlatformTabDto { id: "windsurf".into(), label: "Windsurf".into() },
        ],
        selected_platform: "antigravity".into(),
        accounts: Vec::new(),
        theme: theme.into(),
        background_opacity: config::normalize_floating_card_background_opacity(
            cfg.floating_card_background_opacity,
        ),
        minimal: cfg.floating_card_minimal,
        always_on_top: cfg.floating_card_always_on_top,
        privacy_mode: false,
        reduced_motion: cfg.reduced_motion_enabled,
        confirm_on_close: cfg.floating_card_confirm_on_close,
        instance_context: None,
        client_init_status: None,
        status_error: None,
        position_x: cfg.floating_card_position_x,
        position_y: cfg.floating_card_position_y,
    }
}

fn send_json_locked(state: &mut NativeProcessState, payload: &serde_json::Value) -> Result<(), String> {
    let Some(stdin) = state.stdin.as_mut() else {
        return Err("native_surface_stdin_closed".into());
    };
    let line = serde_json::to_string(payload).map_err(|e| e.to_string())?;
    writeln!(stdin, "{line}").map_err(|e| e.to_string())?;
    stdin.flush().map_err(|e| e.to_string())
}

pub fn show_floating_card<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    let mut state = STATE.lock().unwrap_or_else(|e| e.into_inner());
    if state.fallback_latched {
        return Err("amdpit-native đã vượt ngưỡng khởi động lại, lùi về WebView".into());
    }

    // Check if existing process is still alive
    if let Some(child) = state.child.as_mut() {
        match child.try_wait() {
            Ok(None) => {
                let _ = send_json_locked(&mut state, &serde_json::json!({ "type": "show" }));
                return Ok(());
            }
            _ => {
                state.child = None;
                state.stdin = None;
            }
        }
    }

    let bin = extract_embedded_binary()?;
    let mut cmd = Command::new(&bin);
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Khởi chạy amdpit-native thất bại: {e}"))?;
    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| "Không mở được stdin cho amdpit-native".to_string())?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Không mở được stdout cho amdpit-native".to_string())?;

    state.child = Some(child);
    state.stdin = Some(stdin);

    let snapshot = build_initial_snapshot();
    let _ = send_json_locked(
        &mut state,
        &serde_json::json!({ "type": "snapshot", "state": snapshot }),
    );
    drop(state);

    let app_handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let reader = BufReader::new(stdout);
        for line in reader.lines() {
            let Ok(raw) = line else {
                break;
            };
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Ok(event) = serde_json::from_str::<NativeEvent>(trimmed) {
                handle_native_event(&app_handle, event);
            }
        }

        // Process exited: record crash budget and fall back to WebView if user still wants native
        let should_fallback = {
            let mut st = STATE.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(mut c) = st.child.take() {
                let _ = c.try_wait();
            }
            st.stdin = None;
            let now = Instant::now();
            st.recent_crashes.retain(|t| now.duration_since(*t) < CRASH_WINDOW);
            st.recent_crashes.push_back(now);
            if st.recent_crashes.len() >= MAX_CRASHES_IN_WINDOW {
                st.fallback_latched = true;
                true
            } else {
                false
            }
        };

        if should_fallback && config::get_user_config().floating_card_native_gpui_enabled {
            logger::log_warn(
                "[NativeSurface] amdpit-native thoát bất thường nhiều lần; tự động lùi về thẻ nổi WebView",
            );
            let _ = floating_card_window::show_legacy_webview_floating_card(&app_handle, false);
        }
    });

    Ok(())
}

pub fn hide_floating_card() {
    let mut state = STATE.lock().unwrap_or_else(|e| e.into_inner());
    let _ = send_json_locked(&mut state, &serde_json::json!({ "type": "shutdown" }));
    state.stdin = None;
    if let Some(mut child) = state.child.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

pub fn reset_fallback_latch() {
    let mut state = STATE.lock().unwrap_or_else(|e| e.into_inner());
    state.fallback_latched = false;
    state.recent_crashes.clear();
}

pub fn push_snapshot_json(state_value: serde_json::Value) -> Result<(), String> {
    let mut state = STATE.lock().unwrap_or_else(|e| e.into_inner());
    if state.stdin.is_none() {
        return Ok(());
    }
    send_json_locked(
        &mut state,
        &serde_json::json!({ "type": "snapshot", "state": state_value }),
    )
}

fn handle_native_event<R: Runtime>(app: &AppHandle<R>, event: NativeEvent) {
    match event {
        NativeEvent::Ready { pid, version } => {
            logger::log_info(&format!(
                "[NativeSurface] amdpit-native v{version} sẵn sàng (PID {pid})"
            ));
        }
        NativeEvent::PositionChanged { x, y } => {
            let _ = config::patch_user_config(|current| {
                current.floating_card_position_x = Some(x);
                current.floating_card_position_y = Some(y);
                Ok(())
            });
        }
        NativeEvent::Closed => {
            hide_floating_card();
        }
        NativeEvent::Action { req_id, action } => {
            let op = action.get("op").and_then(|v| v.as_str()).unwrap_or("");
            match op {
                "open_main_window" => {
                    let platform = action
                        .get("platform")
                        .and_then(|v| v.as_str())
                        .unwrap_or("dashboard");
                    let _ = floating_card_window::show_main_window_and_navigate(app, platform);
                }
                "toggle_always_on_top" => {
                    if let Some(enabled) = action.get("enabled").and_then(|v| v.as_bool()) {
                        let _ = config::patch_user_config(|c| {
                            c.floating_card_always_on_top = enabled;
                            Ok(())
                        });
                    }
                }
                "toggle_minimal" => {
                    if let Some(minimal) = action.get("minimal").and_then(|v| v.as_bool()) {
                        let _ = config::patch_user_config(|c| {
                            c.floating_card_minimal = minimal;
                            Ok(())
                        });
                    }
                }
                "cycle_opacity" => {
                    if let Some(opacity) = action.get("next_opacity").and_then(|v| v.as_f64()) {
                        let _ = config::patch_user_config(|c| {
                            c.floating_card_background_opacity =
                                config::normalize_floating_card_background_opacity(opacity);
                            Ok(())
                        });
                    }
                }
                "request_close" => {
                    hide_floating_card();
                }
                _ => {
                    // Forward platform-specific actions (switch/refresh) to main frontend bridge
                    let _ = app.emit(
                        "native-floating-card:action",
                        serde_json::json!({ "reqId": req_id, "action": action }),
                    );
                }
            }
        }
    }
}
