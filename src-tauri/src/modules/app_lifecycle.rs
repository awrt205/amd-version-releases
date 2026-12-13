use std::io::{Error, ErrorKind};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard};

static SHUTDOWN_STARTED: AtomicBool = AtomicBool::new(false);
static FORCE_EXIT_WATCHDOG_STARTED: AtomicBool = AtomicBool::new(false);
static PROCESS_SPAWN_LOCK: Mutex<()> = Mutex::new(());

/// Spawn a last-resort watchdog thread when the user explicitly requests app exit.
/// If the UI event loop or async shutdown hangs past `timeout`, performs best-effort
/// cleanup and terminates the process cleanly so AMD+ never becomes an unkillable zombie.
pub fn arm_force_exit_watchdog(timeout: std::time::Duration) {
    if FORCE_EXIT_WATCHDOG_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    let _ = std::thread::Builder::new()
        .name("amdpit-force-exit-watchdog".to_string())
        .spawn(move || {
            std::thread::sleep(timeout);
            crate::modules::logger::log_warn(&format!(
                "[Lifecycle] Tiến trình thoát quá {}s vẫn chưa kết thúc, thực hiện dọn dẹp dự phòng và buộc thoát",
                timeout.as_secs()
            ));
            let _ = begin_shutdown();
            crate::modules::codex_app_injection::stop_all();
            crate::modules::t3code_app_injection::stop_all();
            crate::modules::antigravity_composer_status::stop_all();
            crate::modules::codex_proxy_engine::shutdown_all();
            crate::modules::http_toolkit::shutdown_for_app_exit();
            std::process::exit(0);
        });
}

pub struct ProcessSpawnGuard {
    _guard: MutexGuard<'static, ()>,
}

fn lock_process_spawn() -> MutexGuard<'static, ()> {
    PROCESS_SPAWN_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn is_shutdown_started() -> bool {
    SHUTDOWN_STARTED.load(Ordering::SeqCst)
}

pub fn begin_shutdown() -> bool {
    let _spawn_guard = lock_process_spawn();
    let first = !SHUTDOWN_STARTED.swap(true, Ordering::SeqCst);
    if first {
        crate::modules::ssh_server::close_api_service_tunnels();
    }
    first
}

#[cfg(target_os = "windows")]
fn cancel_system_shutdown() {
    let _spawn_guard = lock_process_spawn();
    SHUTDOWN_STARTED.store(false, Ordering::SeqCst);
}

pub fn acquire_process_spawn_guard(program: &str) -> std::io::Result<ProcessSpawnGuard> {
    let guard = lock_process_spawn();
    if !process_spawn_allowed(is_shutdown_started()) {
        return Err(Error::new(
            ErrorKind::Interrupted,
            format!("Hệ thống đang tắt, đã hủy khởi chạy {}", program),
        ));
    }
    Ok(ProcessSpawnGuard { _guard: guard })
}

#[cfg(target_os = "windows")]
pub fn install_system_shutdown_listener() -> Result<(), String> {
    use std::sync::mpsc::sync_channel;

    let (shutdown_tx, shutdown_rx) = sync_channel::<()>(1);
    std::thread::Builder::new()
        .name("amdpit-system-shutdown-cleanup".to_string())
        .spawn(move || {
            if shutdown_rx.recv().is_ok() {
                crate::modules::logger::log_info(
                    "[Lifecycle] Windows đang tắt, dừng chèn nền và cấm tạo tiến trình con mới",
                );
                crate::modules::codex_app_injection::stop_all();
                crate::modules::t3code_app_injection::stop_all();
                crate::modules::antigravity_composer_status::stop_all();
                crate::modules::codex_proxy_engine::shutdown_all();
            }
        })
        .map_err(|error| format!("Khởi chạy luồng dọn dẹp khi tắt Windows thất bại: {}", error))?;

    std::thread::Builder::new()
        .name("amdpit-system-shutdown-listener".to_string())
        .spawn(move || {
            if let Err(error) = run_windows_shutdown_message_loop(shutdown_tx) {
                crate::modules::logger::log_warn(&format!(
                    "[Lifecycle] Trình lắng nghe tắt máy Windows đã thoát: {}",
                    error
                ));
            }
        })
        .map_err(|error| format!("Khởi chạy luồng lắng nghe tắt máy Windows thất bại: {}", error))?;

    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn install_system_shutdown_listener() -> Result<(), String> {
    Ok(())
}

#[cfg(target_os = "windows")]
fn run_windows_shutdown_message_loop(
    shutdown_tx: std::sync::mpsc::SyncSender<()>,
) -> Result<(), String> {
    use std::ffi::c_void;
    use std::sync::OnceLock;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW,
        TranslateMessage, MSG, WM_ENDSESSION, WM_QUERYENDSESSION, WNDCLASSW, WS_EX_TOOLWINDOW,
        WS_OVERLAPPED,
    };

    static SHUTDOWN_TX: OnceLock<std::sync::mpsc::SyncSender<()>> = OnceLock::new();

    unsafe extern "system" fn window_proc(
        hwnd: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        match message {
            WM_QUERYENDSESSION => {
                begin_shutdown();
                LRESULT(1)
            }
            WM_ENDSESSION if wparam.0 != 0 => {
                begin_shutdown();
                if let Some(sender) = SHUTDOWN_TX.get() {
                    let _ = sender.try_send(());
                }
                LRESULT(0)
            }
            WM_ENDSESSION => {
                cancel_system_shutdown();
                LRESULT(0)
            }
            _ => unsafe { DefWindowProcW(hwnd, message, wparam, lparam) },
        }
    }

    SHUTDOWN_TX
        .set(shutdown_tx)
        .map_err(|_| "Đã khởi tạo trình lắng nghe tắt máy Windows".to_string())?;

    let class_name = format!("AmdpitToolsShutdownListener-{}\0", std::process::id())
        .encode_utf16()
        .collect::<Vec<_>>();
    let window_name = "Amdpit Tools Shutdown Listener\0"
        .encode_utf16()
        .collect::<Vec<_>>();

    unsafe {
        let module = GetModuleHandleW(None)
            .map_err(|error| format!("Đọc handle mô-đun Windows thất bại: {}", error))?;
        let instance = HINSTANCE(module.0);
        let window_class = WNDCLASSW {
            lpfnWndProc: Some(window_proc),
            hInstance: instance,
            lpszClassName: PCWSTR(class_name.as_ptr()),
            ..Default::default()
        };
        if RegisterClassW(&window_class) == 0 {
            return Err(format!(
                "Đăng ký cửa sổ lắng nghe tắt máy Windows thất bại: {}",
                std::io::Error::last_os_error()
            ));
        }

        let _window = CreateWindowExW(
            WS_EX_TOOLWINDOW,
            PCWSTR(class_name.as_ptr()),
            PCWSTR(window_name.as_ptr()),
            WS_OVERLAPPED,
            0,
            0,
            0,
            0,
            None,
            None,
            instance,
            None::<*const c_void>,
        )
        .map_err(|error| format!("Tạo cửa sổ lắng nghe tắt máy Windows thất bại: {}", error))?;

        let mut message = MSG::default();
        loop {
            let result = GetMessageW(&mut message, None, 0, 0);
            if result.0 == -1 {
                return Err(format!(
                    "Đọc thông điệp tắt máy Windows thất bại: {}",
                    std::io::Error::last_os_error()
                ));
            }
            if !result.as_bool() {
                break;
            }
            let _ = TranslateMessage(&message);
            DispatchMessageW(&message);
        }
    }

    Ok(())
}

fn process_spawn_allowed(shutdown_started: bool) -> bool {
    !shutdown_started
}
