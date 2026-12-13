//! Windows memory pressure and working-set management for the host and its main WebView.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

static MAIN_WINDOW_VISIBLE: AtomicBool = AtomicBool::new(true);
static SYNC_GENERATION: AtomicU64 = AtomicU64::new(0);

pub(crate) fn is_main_window_visible() -> bool {
    MAIN_WINDOW_VISIBLE.load(Ordering::Relaxed)
}

/// True when the user enabled Resource Saver mode (F2) AND the main window is hidden/minimized.
pub(crate) fn is_resource_saver_active() -> bool {
    !is_main_window_visible() && super::config::get_user_config().resource_saver_enabled
}

/// Stretch a background loop interval when Resource Saver mode (F2) is active and window is hidden.
pub(crate) fn background_interval(
    base: std::time::Duration,
    saver_min: std::time::Duration,
) -> std::time::Duration {
    if is_resource_saver_active() {
        base.max(saver_min)
    } else {
        base
    }
}

pub(crate) fn mark_main_window_hidden() {
    SYNC_GENERATION.fetch_add(1, Ordering::SeqCst);
    MAIN_WINDOW_VISIBLE.store(false, Ordering::Relaxed);
}

/// Schedule non-blocking visibility synchronization outside Win32 WndProc.
/// Debounced by 180ms so rapid minimize/restore transitions coalesce cleanly.
///
/// NOTE: On minimize/resize we intentionally avoid `window.with_webview` and synchronous
/// WebView2 COM calls (`ICoreWebView2_19::SetMemoryUsageTargetLevel`), which can deadlock
/// the Windows STA message pump during Win32 minimize transitions.
/// Tray-only transitions use `schedule_tray_webview_memory_target` (delayed 300ms after
/// explicit `window.hide()` / `window.show()` and gated behind `webview_low_memory_target_enabled`).
#[cfg(target_os = "windows")]
pub(crate) fn sync_main_webview_memory_target<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    use tauri::{Emitter, EventTarget, Manager};
    use windows::Win32::{
        Foundation::HWND,
        UI::WindowsAndMessaging::{IsIconic, IsWindow, IsWindowVisible},
    };

    let gen = SYNC_GENERATION.fetch_add(1, Ordering::SeqCst).wrapping_add(1);
    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(180)).await;
        if SYNC_GENERATION.load(Ordering::SeqCst) != gen
            || super::app_lifecycle::is_shutdown_started()
        {
            return;
        }
        let app_for_main = app_handle.clone();
        let _ = app_handle.run_on_main_thread(move || {
            if SYNC_GENERATION.load(Ordering::SeqCst) != gen
                || super::app_lifecycle::is_shutdown_started()
            {
                return;
            }
            let Some(window) = app_for_main.get_webview_window("main") else {
                MAIN_WINDOW_VISIBLE.store(false, Ordering::Relaxed);
                return;
            };
            let Ok(handle) = window.hwnd() else {
                return;
            };
            let hwnd = HWND(handle.0 as _);
            // SAFETY: Verify HWND is still valid on the UI thread before inspecting state.
            if unsafe { !IsWindow(hwnd).as_bool() } {
                MAIN_WINDOW_VISIBLE.store(false, Ordering::Relaxed);
                return;
            }
            let visible =
                unsafe { !IsIconic(hwnd).as_bool() && IsWindowVisible(hwnd).as_bool() };
            let prev = MAIN_WINDOW_VISIBLE.swap(visible, Ordering::Relaxed);
            if visible != prev {
                let _ = app_for_main.emit_to(
                    EventTarget::webview_window("main"),
                    "main-window-content-visibility",
                    visible,
                );
                if !visible {
                    // Trim working set asynchronously off the UI thread (pure kernel call, no COM).
                    tauri::async_runtime::spawn_blocking(trim_idle_process_memory);
                }
            }
        });
    });
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn sync_main_webview_memory_target<R: tauri::Runtime>(_app: &tauri::AppHandle<R>) {}

static TRAY_MEM_TARGET_GEN: AtomicU64 = AtomicU64::new(0);

/// Safely switch WebView2 `MemoryUsageTargetLevel` between `Low` (tray-hidden) and `Normal` (restored).
///
/// ONLY call on explicit tray `window.hide()` or tray `window.show()`, NEVER from
/// `WindowEvent::Resized` or minimize transitions. Delayed 300ms outside WndProc and
/// gated by `UserConfig.webview_low_memory_target_enabled` (rollback flag).
#[cfg(target_os = "windows")]
pub(crate) fn schedule_tray_webview_memory_target<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    low: bool,
) {
    use tauri::Manager;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows::Win32::{
        Foundation::HWND,
        UI::WindowsAndMessaging::{IsWindow, IsWindowVisible},
    };
    use windows_core::Interface;

    if !super::config::get_user_config().webview_low_memory_target_enabled {
        return;
    }

    let gen = TRAY_MEM_TARGET_GEN
        .fetch_add(1, Ordering::SeqCst)
        .wrapping_add(1);
    let app_handle = app.clone();
    let delay_ms = if low { 300 } else { 80 };
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(delay_ms)).await;
        if TRAY_MEM_TARGET_GEN.load(Ordering::SeqCst) != gen
            || super::app_lifecycle::is_shutdown_started()
        {
            return;
        }
        let app_for_main = app_handle.clone();
        let _ = app_handle.run_on_main_thread(move || {
            if TRAY_MEM_TARGET_GEN.load(Ordering::SeqCst) != gen
                || super::app_lifecycle::is_shutdown_started()
            {
                return;
            }
            let Some(window) = app_for_main.get_webview_window("main") else {
                return;
            };
            let Ok(handle) = window.hwnd() else {
                return;
            };
            let hwnd = HWND(handle.0 as _);
            // SAFETY: Validate HWND and confirm visibility matches requested tray state
            // before touching WebView2 COM interface on the STA thread.
            let is_valid = unsafe { IsWindow(hwnd).as_bool() };
            if !is_valid {
                return;
            }
            let is_visible = unsafe { IsWindowVisible(hwnd).as_bool() };
            if (low && is_visible) || (!low && !is_visible) {
                return;
            }
            let level = if low {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
            } else {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
            };
            let _ = window.with_webview(move |platform_webview| unsafe {
                if let Ok(core) = platform_webview.controller().CoreWebView2() {
                    if let Ok(core19) = core.cast::<ICoreWebView2_19>() {
                        let _ = core19.SetMemoryUsageTargetLevel(level);
                    }
                }
            });
        });
    });
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn schedule_tray_webview_memory_target<R: tauri::Runtime>(
    _app: &tauri::AppHandle<R>,
    _low: bool,
) {
}

/// Defer optional work before Windows exhausts system-wide commit capacity.
#[cfg(target_os = "windows")]
pub(crate) fn background_work_allowed() -> bool {
    use std::sync::atomic::{AtomicBool, Ordering};
    use windows::Win32::System::ProcessStatus::{GetPerformanceInfo, PERFORMANCE_INFORMATION};

    static PAUSED: AtomicBool = AtomicBool::new(false);
    let size = std::mem::size_of::<PERFORMANCE_INFORMATION>() as u32;
    let mut info = PERFORMANCE_INFORMATION {
        cb: size,
        ..Default::default()
    };
    // SAFETY: info is writable and size is the exact size of the Win32 structure.
    if unsafe { GetPerformanceInfo(&mut info, size) }.is_err() || info.PageSize == 0 {
        return !PAUSED.load(Ordering::Relaxed);
    }
    let remaining = info
        .CommitLimit
        .saturating_sub(info.CommitTotal)
        .saturating_mul(info.PageSize);
    let changed = PAUSED.fetch_update(Ordering::Relaxed, Ordering::Relaxed, |paused| {
        let next = pause_for_commit(remaining, paused);
        (next != paused).then_some(next)
    });
    match changed {
        Ok(false) => {
            super::logger::log_warn(
                "[Memory] Windows commit pressure: pausing optional background work",
            );
            false
        }
        Ok(true) => {
            super::logger::log_info(
                "[Memory] Windows commit recovered: resuming optional background work",
            );
            true
        }
        Err(paused) => !paused,
    }
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn background_work_allowed() -> bool {
    true
}

#[cfg(target_os = "windows")]
fn pause_for_commit(remaining: usize, paused: bool) -> bool {
    const MIB: usize = 1024 * 1024;
    remaining < if paused { 512 * MIB } else { 256 * MIB }
}

/// Trim process working set when possible. Safe no-op on unsupported platforms.
pub fn trim_idle_process_memory() {
    #[cfg(target_os = "windows")]
    {
        windows_trim_working_set();
    }
    #[cfg(target_os = "macos")]
    {
        // No stable public API equivalent to EmptyWorkingSet; leave as no-op.
    }
    #[cfg(target_os = "linux")]
    {
        // Hint only — malloc_trim is glibc-specific and optional.
        // SAFETY: malloc_trim is a best-effort glibc extension.
        #[cfg(target_env = "gnu")]
        unsafe {
            extern "C" {
                fn malloc_trim(pad: usize) -> i32;
            }
            let _ = malloc_trim(0);
        }
    }
}

#[cfg(target_os = "windows")]
fn windows_trim_working_set() {
    use windows::Win32::System::ProcessStatus::EmptyWorkingSet;
    use windows::Win32::System::Threading::GetCurrentProcess;

    // SAFETY: EmptyWorkingSet on current process is a documented best-effort API.
    unsafe {
        let handle = GetCurrentProcess();
        let _ = EmptyWorkingSet(handle);
    }
}

#[cfg(test)]
mod tests {
    use super::trim_idle_process_memory;

    #[test]
    fn trim_idle_process_memory_does_not_panic() {
        trim_idle_process_memory();
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn commit_pressure_pauses_and_requires_headroom_to_resume() {
        use super::pause_for_commit;

        let mib = 1024 * 1024;
        assert!(pause_for_commit(0, false));
        assert!(pause_for_commit(255 * mib, false));
        assert!(!pause_for_commit(256 * mib, false));
        assert!(pause_for_commit(300 * mib, true));
        assert!(!pause_for_commit(512 * mib, true));
    }
}
