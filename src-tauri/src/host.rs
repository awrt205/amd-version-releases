use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use amdpit_host::{
    BackendEvent, EventTarget, Host, HostCtx, HostError, InstanceLock, InstanceLockError,
    LockInfo, Notification, UiKind,
};
use tauri::{Emitter, Manager};

pub(crate) const GPUI_CONFLICT_MESSAGE: &str =
    "AMD+ Native đang chạy trên cùng dữ liệu. Hãy đóng nó trước.";
const GPUI_PROCESS_NAMES: &[&str] = &[
    "amd+ native.exe",
    "amd+ native",
    "amdpit-desktop.exe",
    "amdpit-desktop",
];
const LOCK_RETRY_BUDGET: Duration = Duration::from_millis(300);
const LOCK_RETRY_INTERVAL: Duration = Duration::from_millis(50);
const SETUP_LOCK_RETRY_BUDGET: Duration = Duration::from_secs(2);
const SETUP_LOCK_RETRY_INTERVAL: Duration = Duration::from_millis(50);

static HOST_CTX: OnceLock<HostCtx> = OnceLock::new();
static INSTANCE_LOCK: OnceLock<InstanceLock> = OnceLock::new();
static STARTUP_REJECTED: AtomicBool = AtomicBool::new(false);

/// Bản cài đặt `amdpit_host::Host` bọc `tauri::AppHandle` để backend dùng chung cho cả Tauri và GPUI.
pub struct TauriHost {
    app: tauri::AppHandle,
}

impl TauriHost {
    pub fn new(app: tauri::AppHandle) -> Self {
        Self { app }
    }
}

impl Host for TauriHost {
    fn emit(&self, event: BackendEvent) {
        let name = event.name.as_str();
        let result = match event.target {
            EventTarget::All => self.app.emit(name, event.payload),
            EventTarget::Window(label) => self.app.emit_to(label, name, event.payload),
        };
        if let Err(err) = result {
            crate::modules::logger::log_warn(&format!(
                "[Host] Phát sự kiện '{}' qua Tauri thất bại: {}",
                name, err
            ));
        }
    }

    fn data_dir(&self) -> PathBuf {
        resolve_host_data_dir()
    }

    fn open_url(&self, url: &str) -> Result<(), HostError> {
        use tauri_plugin_opener::OpenerExt;

        self.app
            .opener()
            .open_url(url, None::<&str>)
            .map_err(|err| HostError::Failed(err.to_string()))
    }

    fn write_clipboard_text(&self, text: String) -> Result<(), HostError> {
        use tauri_plugin_clipboard_manager::ClipboardExt;

        self.app
            .clipboard()
            .write_text(text)
            .map_err(|err| HostError::Failed(err.to_string()))
    }

    fn show_notification(&self, n: Notification) -> Result<(), HostError> {
        send_host_notification(&self.app, n)
    }

    fn request_exit(&self, code: i32) {
        crate::modules::floating_card_window::request_app_exit();
        crate::modules::app_lifecycle::arm_force_exit_watchdog(Duration::from_secs(15));
        self.app.exit(code);
    }

    fn request_restart(&self) {
        crate::modules::floating_card_window::request_app_exit();
        crate::modules::app_lifecycle::arm_force_exit_watchdog(Duration::from_secs(15));
        self.app.request_restart();
    }

    fn ui_kind(&self) -> UiKind {
        UiKind::Tauri
    }
}

fn resolve_host_data_dir() -> PathBuf {
    crate::modules::config::get_data_dir()
        .unwrap_or_else(|_| crate::modules::config::get_shared_dir())
}

#[cfg(not(target_os = "macos"))]
fn send_host_notification(app: &tauri::AppHandle, n: Notification) -> Result<(), HostError> {
    use tauri_plugin_notification::NotificationExt;

    app.notification()
        .builder()
        .title(n.title)
        .body(n.body)
        .show()
        .map_err(|err| HostError::Failed(err.to_string()))
}

#[cfg(target_os = "macos")]
fn send_host_notification(app: &tauri::AppHandle, n: Notification) -> Result<(), HostError> {
    use tauri::Manager;

    let bundle_identifier = app.config().identifier.clone();
    std::thread::Builder::new()
        .name("amdpit-host-notification".to_string())
        .spawn(move || {
            let mut notification = mac_notification_sys::Notification::new();
            notification
                .title(&n.title)
                .message(&n.body)
                .wait_for_click(false)
                .asynchronous(true);

            if let Err(err) = mac_notification_sys::set_application(&bundle_identifier) {
                crate::modules::logger::log_warn(&format!(
                    "[Host] Thiết lập mã định danh thông báo macOS thất bại: {}",
                    err
                ));
            }
            if let Err(err) = notification.send() {
                crate::modules::logger::log_warn(&format!(
                    "[Host] Gửi thông báo hệ thống macOS thất bại: {}",
                    err
                ));
            }
        })
        .map(|_| ())
        .map_err(|err| HostError::Io(err))
}

/// Khởi tạo `HostCtx` toàn cục từ `tauri::AppHandle` trong `.setup`.
pub fn init(app: tauri::AppHandle) -> &'static HostCtx {
    HOST_CTX.get_or_init(|| HostCtx::new(Arc::new(TauriHost::new(app))))
}

/// Khởi tạo `HostCtx` toàn cục từ bản cài đặt `Host` tùy biến (dùng cho `amdpit-desktop` GPUI).
pub fn init_custom(host: HostCtx) -> &'static HostCtx {
    HOST_CTX.get_or_init(|| host)
}

/// Truy cập `HostCtx` toàn cục sau khi ứng dụng đã khởi tạo trong `.setup`.
pub fn ctx() -> Option<&'static HostCtx> {
    HOST_CTX.get()
}

pub(crate) fn is_gpui_process_name(name_lower: &str) -> bool {
    GPUI_PROCESS_NAMES
        .iter()
        .any(|candidate| *candidate == name_lower)
}

fn is_pid_alive_live(pid: u32) -> bool {
    crate::modules::process::is_pid_running(pid)
}

fn is_gpui_process_running_fresh() -> bool {
    let procs = crate::modules::process_snapshot::processes_fresh();
    procs
        .iter()
        .any(|entry| is_gpui_process_name(&entry.name_lower))
}

/// Trả về `true` khi tiến trình bị từ chối trong `.setup` do GPUI đang giữ khóa dữ liệu,
/// để `RunEvent::ExitRequested` và `RunEvent::Exit` bỏ qua toàn bộ dọn dẹp nghiệp vụ.
pub(crate) fn is_startup_rejected() -> bool {
    STARTUP_REJECTED.load(Ordering::Acquire)
}

#[derive(Debug)]
pub(crate) enum StartupLockNote {
    Info(String),
    Warn(String),
}

#[derive(Debug)]
pub(crate) enum LockStartupDecision {
    Acquired(InstanceLock),
    WarnAndContinue(String),
    BlockByGpui {
        info: Option<LockInfo>,
        message: &'static str,
    },
}

/// Phân giải trạng thái `InstanceLock` với ngân sách thời gian tổng (`budget`) tính từ lúc bắt đầu:
/// - Kiểm tra PID sống bằng `is_pid_alive` O(1) thay vì quét toàn bộ tiến trình ở từng lượt thử.
/// - Kiểm tra `info.ui == UiKind::Gpui` PHẢI xác minh PID GPUI còn sống trước khi chặn (tránh metadata cũ chặn nhầm).
/// - Chỉ gọi `is_gpui_running` (`processes_fresh()`) **tối đa 1 lần** cho cả vòng (nhánh dự phòng khi hết hạn chót).
/// - Khi `allow_live_tauri_continue == true` (giai đoạn đầu `run()`): nếu thấy PID Tauri/Headless còn sống,
///   trả `WarnAndContinue` ngay để `tauri-plugin-single-instance` chuyển tiếp tham số / kích hoạt cửa sổ hiện có.
/// - Khi `allow_live_tauri_continue == false` (giai đoạn `.setup`, sau khi tiến trình này đã thắng single-instance):
///   tiếp tục thử lấy khóa trong `budget` (≤ 2 giây) cho tới khi tiến trình cũ thoát và nhả khóa.
pub(crate) fn resolve_lock_with_budget<F, P, G, N, S>(
    budget: Duration,
    retry_interval: Duration,
    allow_live_tauri_continue: bool,
    mut try_acquire: F,
    mut is_pid_alive: P,
    mut is_gpui_running: G,
    mut now_fn: N,
    mut sleep_fn: S,
) -> LockStartupDecision
where
    F: FnMut() -> Result<InstanceLock, InstanceLockError>,
    P: FnMut(u32) -> bool,
    G: FnMut() -> bool,
    N: FnMut() -> Instant,
    S: FnMut(Duration),
{
    let started = now_fn();
    let mut cached_gpui_running: Option<bool> = None;

    loop {
        match try_acquire() {
            Ok(lock) => return LockStartupDecision::Acquired(lock),
            Err(InstanceLockError::Io(err)) => {
                return LockStartupDecision::WarnAndContinue(format!(
                    "[InstanceLock] Không thể tạo/mở tệp khóa dữ liệu ({}), tiếp tục chạy",
                    err
                ));
            }
            Err(InstanceLockError::AlreadyHeld { info }) => {
                if let Some(ref holder) = info {
                    let alive = is_pid_alive(holder.pid);
                    if holder.ui == UiKind::Gpui {
                        if alive {
                            return LockStartupDecision::BlockByGpui {
                                info,
                                message: GPUI_CONFLICT_MESSAGE,
                            };
                        }
                        // Metadata GPUI cũ có PID đã tắt: không chặn nhầm, coi như không rõ và thử lại.
                    } else if allow_live_tauri_continue && alive {
                        return LockStartupDecision::WarnAndContinue(format!(
                            "[InstanceLock] Khóa dữ liệu đang được giữ bởi ui={} (pid={}, since={}), tiếp tục để single-instance xử lý",
                            holder.ui, holder.pid, holder.since
                        ));
                    }
                }

                let elapsed = now_fn().saturating_duration_since(started);
                if elapsed < budget {
                    let remaining = budget.saturating_sub(elapsed);
                    sleep_fn(retry_interval.min(remaining));
                    continue;
                }

                // Hết ngân sách thời gian: chỉ gọi `processes_fresh()` tối đa 1 lần duy nhất ở nhánh dự phòng.
                let gpui_running = *cached_gpui_running.get_or_insert_with(&mut is_gpui_running);
                if gpui_running {
                    return LockStartupDecision::BlockByGpui {
                        info,
                        message: GPUI_CONFLICT_MESSAGE,
                    };
                }

                return match info {
                    Some(holder) => LockStartupDecision::WarnAndContinue(format!(
                        "[InstanceLock] Khóa dữ liệu đang bị giữ với metadata ui={} (pid={}, since={}) và không thấy tiến trình GPUI, tiếp tục chạy",
                        holder.ui, holder.pid, holder.since
                    )),
                    None => LockStartupDecision::WarnAndContinue(
                        "[InstanceLock] Khóa dữ liệu đang bị giữ nhưng không đọc được thông tin chủ sở hữu và không thấy tiến trình GPUI, tiếp tục chạy"
                            .to_string(),
                    ),
                };
            }
        }
    }
}

/// Ghi nhận lại các thông điệp khóa khởi động sau khi `logger::init_logger()` đã chạy.
pub(crate) fn log_startup_lock_notes(notes: Vec<StartupLockNote>) {
    for note in notes {
        match note {
            StartupLockNote::Info(msg) => crate::modules::logger::log_info(&msg),
            StartupLockNote::Warn(msg) => crate::modules::logger::log_warn(&msg),
        }
    }
}

/// Lấy khóa `InstanceLock` sớm ngay đầu `run()` **trước cả `logger::init_logger()`**,
/// `activity_log`, `get_user_config`, `tauri::async_runtime::set` và `tauri::Builder`.
///
/// - Nếu lấy được khóa: giữ đến hết tiến trình trong `INSTANCE_LOCK` và trả danh sách thông điệp
///   để ghi vào `app.log` ngay sau khi `logger::init_logger()` chạy.
/// - Nếu `AMD+ Native` (GPUI) đang giữ khóa (đã xác minh PID sống hoặc tiến trình GPUI đang chạy):
///   hiện hộp thoại cảnh báo Win32 thuần (`MessageBoxW`) và thoát ngay bằng `std::process::exit(0)`
///   với **0 thao tác ghi tệp** (kể cả không tạo `logs/` hay mở `app.log`), không dựng Tauri,
///   không mở IPC, không chạy `ExitRequested`/`Exit`.
/// - Nếu chính Tauri đang giữ khóa (hoặc không có GPUI đang chạy): cho Tauri tiếp tục để
///   `tauri-plugin-single-instance` chuyển tiếp tham số / kích hoạt cửa sổ hiện có; nếu tiến trình
///   này sau đó lại thắng single-instance và vào `.setup`, `ensure_setup_instance_lock` sẽ tiếp quản khóa.
pub(crate) fn ensure_startup_instance_lock_or_exit() -> Vec<StartupLockNote> {
    let data_dir = resolve_host_data_dir();
    let decision = resolve_lock_with_budget(
        LOCK_RETRY_BUDGET,
        LOCK_RETRY_INTERVAL,
        true,
        || InstanceLock::acquire(&data_dir, UiKind::Tauri),
        is_pid_alive_live,
        is_gpui_process_running_fresh,
        Instant::now,
        std::thread::sleep,
    );

    let mut notes = Vec::new();
    match decision {
        LockStartupDecision::Acquired(lock) => {
            let path_display = lock.path().display().to_string();
            let pid = lock.info().pid;
            if !lock.info_published() {
                notes.push(StartupLockNote::Warn(format!(
                    "[InstanceLock] Đã giữ khóa dữ liệu cho Tauri (pid={}) nhưng ghi metadata khóa thất bại",
                    pid
                )));
            }
            if INSTANCE_LOCK.set(lock).is_err() {
                notes.push(StartupLockNote::Warn(
                    "[InstanceLock] INSTANCE_LOCK đã được khởi tạo trước đó".to_string(),
                ));
            } else {
                notes.push(StartupLockNote::Info(format!(
                    "[InstanceLock] Đã giữ khóa dữ liệu cho Tauri (pid={}, path={})",
                    pid, path_display
                )));
            }
        }
        LockStartupDecision::WarnAndContinue(warning) => {
            notes.push(StartupLockNote::Warn(warning));
        }
        LockStartupDecision::BlockByGpui { info, message } => {
            match info {
                Some(info) => eprintln!(
                    "[AMD+] [InstanceLock] Phát hiện AMD+ Native (ui={}, pid={}, since={}) đang giữ cùng thư mục dữ liệu ({}); dừng khởi chạy Tauri trước mọi ghi",
                    info.ui,
                    info.pid,
                    info.since,
                    data_dir.display()
                ),
                None => eprintln!(
                    "[AMD+] [InstanceLock] Khóa dữ liệu đang bị giữ và phát hiện tiến trình AMD+ Native đang chạy trên cùng thư mục dữ liệu ({}); dừng khởi chạy Tauri trước mọi ghi",
                    data_dir.display()
                ),
            }
            show_gpui_conflict_notice(message);
            std::process::exit(0);
        }
    }
    notes
}

/// Bảo đảm tiến trình Tauri đã thắng `tauri-plugin-single-instance` (vào được `.setup`)
/// thực sự nắm giữ `InstanceLock` trên thư mục dữ liệu.
///
/// Xử lý tình huống 2 bản Tauri A & B mở sát nhau: A lấy khóa sớm ở đầu `run()`, nhưng B tạo
/// mutex single-instance trước, khiến A chuyển tiếp tham số sang B rồi thoát (nhả khóa).
/// Luồng nền trên `RuntimeBridge` (không chặn `.setup`/UI) sẽ thử lấy lại khóa trong ≤ 2 giây:
/// - Lấy được → lưu vào `INSTANCE_LOCK`.
/// - Chủ khóa thực sự là GPUI → đánh dấu `STARTUP_REJECTED = true` (để `ExitRequested`/`Exit`
///   bỏ qua toàn bộ dọn dẹp nghiệp vụ), ẩn cửa sổ `"main"`, thông báo và gọi `app.exit(0)`.
pub(crate) fn ensure_setup_instance_lock(app: tauri::AppHandle) {
    if INSTANCE_LOCK.get().is_some() {
        return;
    }

    let data_dir = resolve_host_data_dir();
    let handle = amdpit_host::RuntimeBridge::global().handle();
    handle.spawn_blocking(move || {
        let decision = resolve_lock_with_budget(
            SETUP_LOCK_RETRY_BUDGET,
            SETUP_LOCK_RETRY_INTERVAL,
            false,
            || InstanceLock::acquire(&data_dir, UiKind::Tauri),
            is_pid_alive_live,
            is_gpui_process_running_fresh,
            Instant::now,
            std::thread::sleep,
        );

        match decision {
            LockStartupDecision::Acquired(lock) => {
                let path_display = lock.path().display().to_string();
                let pid = lock.info().pid;
                if !lock.info_published() {
                    crate::modules::logger::log_warn(&format!(
                        "[InstanceLock] Đã tiếp quản khóa dữ liệu trong .setup (pid={}) nhưng ghi metadata thất bại",
                        pid
                    ));
                }
                if INSTANCE_LOCK.set(lock).is_ok() {
                    crate::modules::logger::log_info(&format!(
                        "[InstanceLock] Đã tiếp quản khóa dữ liệu trong .setup cho Tauri (pid={}, path={})",
                        pid, path_display
                    ));
                }
            }
            LockStartupDecision::WarnAndContinue(warning) => {
                crate::modules::logger::log_warn(&format!(
                    "[InstanceLock] (.setup) {}",
                    warning
                ));
            }
            LockStartupDecision::BlockByGpui { info, message } => {
                STARTUP_REJECTED.store(true, Ordering::Release);
                match info {
                    Some(info) => crate::modules::logger::log_warn(&format!(
                        "[InstanceLock] (.setup) Phát hiện AMD+ Native (ui={}, pid={}, since={}) đang giữ cùng thư mục dữ liệu ({}); hủy phiên này không chạy dọn dẹp",
                        info.ui,
                        info.pid,
                        info.since,
                        data_dir.display()
                    )),
                    None => crate::modules::logger::log_warn(&format!(
                        "[InstanceLock] (.setup) Khóa dữ liệu đang bị GPUI giữ trên ({}); hủy phiên này không chạy dọn dẹp",
                        data_dir.display()
                    )),
                }
                if let Some(main) = app.get_webview_window("main") {
                    let _ = main.hide();
                }
                show_gpui_conflict_notice(message);
                app.exit(0);
            }
        }
    });
}

#[cfg(target_os = "windows")]
fn show_gpui_conflict_notice(message: &'static str) {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::UI::WindowsAndMessaging::{
        MessageBoxW, MB_ICONWARNING, MB_OK, MB_SETFOREGROUND, MB_TOPMOST,
    };

    let text_wide: Vec<u16> = OsStr::new(message)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let title_wide: Vec<u16> = OsStr::new("AMD+")
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    // SAFETY: `text_wide` và `title_wide` là buffer UTF-16 kết thúc bằng NUL tồn tại suốt lời gọi `MessageBoxW`.
    unsafe {
        let _ = MessageBoxW(
            None,
            PCWSTR(text_wide.as_ptr()),
            PCWSTR(title_wide.as_ptr()),
            MB_OK | MB_ICONWARNING | MB_SETFOREGROUND | MB_TOPMOST,
        );
    }
}

#[cfg(not(target_os = "windows"))]
fn show_gpui_conflict_notice(message: &'static str) {
    eprintln!("[AMD+] {}", message);
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;
    use std::fs;
    use std::io;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

    use amdpit_host::{InstanceLock, InstanceLockError, LockInfo, UiKind};

    use super::{
        is_gpui_process_name, resolve_lock_with_budget, LockStartupDecision, GPUI_CONFLICT_MESSAGE,
        LOCK_RETRY_BUDGET, LOCK_RETRY_INTERVAL, SETUP_LOCK_RETRY_BUDGET, SETUP_LOCK_RETRY_INTERVAL,
    };

    static TEMP_SEQ: AtomicU64 = AtomicU64::new(0);

    struct TempDirGuard(PathBuf);

    impl TempDirGuard {
        fn new(tag: &str) -> Self {
            let seq = TEMP_SEQ.fetch_add(1, Ordering::Relaxed);
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            let path = std::env::temp_dir().join(format!(
                "amdpit-tools-host-test-{tag}-{}-{nanos}-{seq}",
                std::process::id()
            ));
            fs::create_dir_all(&path).expect("create isolated temp dir");
            Self(path)
        }
    }

    impl Drop for TempDirGuard {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn resolve_lock_blocks_immediately_when_held_by_live_gpui() {
        let gpui_info = LockInfo {
            pid: 9876,
            ui: UiKind::Gpui,
            since: 1_765_600_000_000,
        };
        let clock = Cell::new(Instant::now());
        let mut sleeps = 0usize;
        let mut gpui_scans = 0usize;
        let decision = resolve_lock_with_budget(
            LOCK_RETRY_BUDGET,
            LOCK_RETRY_INTERVAL,
            true,
            || {
                Err(InstanceLockError::AlreadyHeld {
                    info: Some(gpui_info.clone()),
                })
            },
            |pid| pid == 9876,
            || {
                gpui_scans += 1;
                false
            },
            || clock.get(),
            |d| {
                sleeps += 1;
                clock.set(clock.get() + d);
            },
        );
        assert_eq!(sleeps, 0);
        assert_eq!(gpui_scans, 0);
        match decision {
            LockStartupDecision::BlockByGpui { info, message } => {
                assert_eq!(info, Some(gpui_info));
                assert_eq!(message, GPUI_CONFLICT_MESSAGE);
            }
            other => panic!("expected BlockByGpui, got {other:?}"),
        }
    }

    #[test]
    fn resolve_lock_does_not_false_block_on_stale_gpui_metadata_with_dead_pid() {
        let stale_gpui = LockInfo {
            pid: 99999,
            ui: UiKind::Gpui,
            since: 100,
        };
        let clock = Cell::new(Instant::now());
        let mut total_slept = Duration::ZERO;
        let mut gpui_scans = 0usize;
        let decision = resolve_lock_with_budget(
            LOCK_RETRY_BUDGET,
            LOCK_RETRY_INTERVAL,
            true,
            || {
                Err(InstanceLockError::AlreadyHeld {
                    info: Some(stale_gpui.clone()),
                })
            },
            |_| false,
            || {
                gpui_scans += 1;
                false
            },
            || clock.get(),
            |d| {
                total_slept += d;
                clock.set(clock.get() + d);
            },
        );
        assert_eq!(gpui_scans, 1, "processes_fresh fallback must run at most once");
        assert!(total_slept <= LOCK_RETRY_BUDGET);
        match decision {
            LockStartupDecision::WarnAndContinue(msg) => assert!(!msg.is_empty()),
            other => panic!("expected WarnAndContinue for dead GPUI pid, got {other:?}"),
        }
    }

    #[test]
    fn resolve_lock_continues_immediately_for_live_tauri_or_headless_and_io_error() {
        for err in [
            InstanceLockError::AlreadyHeld {
                info: Some(LockInfo {
                    pid: 1111,
                    ui: UiKind::Tauri,
                    since: 1,
                }),
            },
            InstanceLockError::AlreadyHeld {
                info: Some(LockInfo {
                    pid: 2222,
                    ui: UiKind::Headless,
                    since: 2,
                }),
            },
            InstanceLockError::Io(io::Error::new(io::ErrorKind::PermissionDenied, "denied")),
        ] {
            let clock = Cell::new(Instant::now());
            let mut sleeps = 0usize;
            let mut gpui_scans = 0usize;
            let mut slot = Some(err);
            let decision = resolve_lock_with_budget(
                LOCK_RETRY_BUDGET,
                LOCK_RETRY_INTERVAL,
                true,
                || Err(slot.take().expect("single attempt")),
                |_| true,
                || {
                    gpui_scans += 1;
                    false
                },
                || clock.get(),
                |d| {
                    sleeps += 1;
                    clock.set(clock.get() + d);
                },
            );
            assert_eq!(sleeps, 0);
            assert_eq!(gpui_scans, 0);
            match decision {
                LockStartupDecision::WarnAndContinue(msg) => assert!(!msg.is_empty()),
                other => panic!("expected WarnAndContinue, got {other:?}"),
            }
        }
    }

    #[test]
    fn resolve_lock_retries_on_stale_tauri_info_and_blocks_when_gpui_publishes() {
        let stale_tauri = LockInfo {
            pid: 4444,
            ui: UiKind::Tauri,
            since: 10,
        };
        let gpui_info = LockInfo {
            pid: 5555,
            ui: UiKind::Gpui,
            since: 20,
        };
        let clock = Cell::new(Instant::now());
        let mut attempts = 0usize;
        let mut sleeps = 0usize;
        let mut gpui_scans = 0usize;
        let decision = resolve_lock_with_budget(
            LOCK_RETRY_BUDGET,
            LOCK_RETRY_INTERVAL,
            true,
            || {
                attempts += 1;
                if attempts < 3 {
                    Err(InstanceLockError::AlreadyHeld {
                        info: Some(stale_tauri.clone()),
                    })
                } else {
                    Err(InstanceLockError::AlreadyHeld {
                        info: Some(gpui_info.clone()),
                    })
                }
            },
            |pid| pid == 5555,
            || {
                gpui_scans += 1;
                true
            },
            || clock.get(),
            |d| {
                sleeps += 1;
                clock.set(clock.get() + d);
            },
        );
        assert_eq!(attempts, 3);
        assert_eq!(sleeps, 2);
        assert_eq!(gpui_scans, 0);
        match decision {
            LockStartupDecision::BlockByGpui { info, message } => {
                assert_eq!(info, Some(gpui_info));
                assert_eq!(message, GPUI_CONFLICT_MESSAGE);
            }
            other => panic!("expected BlockByGpui after retry, got {other:?}"),
        }
    }

    #[test]
    fn resolve_lock_caps_total_budget_and_calls_gpui_scan_at_most_once() {
        let clock = Cell::new(Instant::now());
        let mut total_slept = Duration::ZERO;
        let mut gpui_scans = 0usize;
        let decision = resolve_lock_with_budget(
            LOCK_RETRY_BUDGET,
            LOCK_RETRY_INTERVAL,
            true,
            || Err(InstanceLockError::AlreadyHeld { info: None }),
            |_| false,
            || {
                gpui_scans += 1;
                true
            },
            || clock.get(),
            |d| {
                total_slept += d;
                clock.set(clock.get() + d);
            },
        );
        assert_eq!(gpui_scans, 1);
        assert_eq!(total_slept, LOCK_RETRY_BUDGET);
        match decision {
            LockStartupDecision::BlockByGpui { info, message } => {
                assert!(info.is_none());
                assert_eq!(message, GPUI_CONFLICT_MESSAGE);
            }
            other => panic!("expected fallback BlockByGpui, got {other:?}"),
        }
    }

    #[test]
    fn resolve_setup_lock_reacquires_after_forwarding_tauri_instance_exits() {
        let dir = TempDirGuard::new("setup-reacquire");
        let clock = Cell::new(Instant::now());
        let mut attempts = 0usize;
        let decision = resolve_lock_with_budget(
            SETUP_LOCK_RETRY_BUDGET,
            SETUP_LOCK_RETRY_INTERVAL,
            false,
            || {
                attempts += 1;
                if attempts <= 2 {
                    Err(InstanceLockError::AlreadyHeld {
                        info: Some(LockInfo {
                            pid: 1234,
                            ui: UiKind::Tauri,
                            since: 10,
                        }),
                    })
                } else {
                    InstanceLock::acquire(&dir.0, UiKind::Tauri)
                }
            },
            |_| true,
            || false,
            || clock.get(),
            |d| clock.set(clock.get() + d),
        );
        assert_eq!(attempts, 3);
        match decision {
            LockStartupDecision::Acquired(lock) => {
                assert_eq!(lock.info().ui, UiKind::Tauri);
                assert!(lock.info_published());
            }
            other => panic!("expected Acquired in .setup after peer exit, got {other:?}"),
        }
    }

    #[test]
    fn resolve_lock_detects_real_gpui_holder_in_temp_dir() {
        let dir = TempDirGuard::new("gpui-holder");
        let gpui_lock = InstanceLock::acquire(&dir.0, UiKind::Gpui).expect("gpui acquires lock");
        assert!(gpui_lock.info_published());

        let clock = Cell::new(Instant::now());
        let decision = resolve_lock_with_budget(
            LOCK_RETRY_BUDGET,
            LOCK_RETRY_INTERVAL,
            true,
            || InstanceLock::acquire(&dir.0, UiKind::Tauri),
            |pid| pid == std::process::id(),
            || false,
            || clock.get(),
            |d| clock.set(clock.get() + d),
        );
        match decision {
            LockStartupDecision::BlockByGpui {
                info: Some(info),
                message,
            } => {
                assert_eq!(info.ui, UiKind::Gpui);
                assert_eq!(info.pid, std::process::id());
                assert_eq!(message, GPUI_CONFLICT_MESSAGE);
            }
            other => panic!("expected BlockByGpui for real GPUI lock, got {other:?}"),
        }

        drop(gpui_lock);

        let reacquired = resolve_lock_with_budget(
            LOCK_RETRY_BUDGET,
            LOCK_RETRY_INTERVAL,
            true,
            || InstanceLock::acquire(&dir.0, UiKind::Tauri),
            |_| false,
            || false,
            || clock.get(),
            |d| clock.set(clock.get() + d),
        );
        match reacquired {
            LockStartupDecision::Acquired(lock) => {
                assert_eq!(lock.info().ui, UiKind::Tauri);
                assert!(lock.info_published());
            }
            other => panic!("expected Acquired after GPUI lock dropped, got {other:?}"),
        }
    }

    #[test]
    fn gpui_process_name_matcher_covers_expected_binaries() {
        assert!(is_gpui_process_name("amd+ native.exe"));
        assert!(is_gpui_process_name("amd+ native"));
        assert!(is_gpui_process_name("amdpit-desktop.exe"));
        assert!(is_gpui_process_name("amdpit-desktop"));
        assert!(!is_gpui_process_name("amd+.exe"));
        assert!(!is_gpui_process_name("amdpit-tools.exe"));
    }
}
