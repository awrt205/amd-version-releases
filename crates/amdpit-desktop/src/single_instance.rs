//! Single-instance riêng cho `AMD+ Native` (GPUI):
//! - Trên Windows: dùng Named Mutex có tên khác hoàn toàn app Tauri (`Local\AmdpitNativeGpui_<hash>`).
//! - Kênh đánh thức (bring-to-front): phiên bản đầu nghe TCP loopback `127.0.0.1:0` trên
//!   `RuntimeBridge` (0% CPU nhàn rỗi); phiên bản mở lần 2 gửi token đánh thức để đưa cửa sổ
//!   phiên bản đầu lên trước (hoặc mở lại nếu đang ẩn ở khay) rồi thoát sạch.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use amdpit_host::RuntimeBridge;
use async_channel::Sender;
use tokio::io::AsyncReadExt;
use tokio::net::TcpListener;
use tokio::task::JoinHandle;

use crate::tray::TrayCommand;

const ACTIVATE_ADDR_FILE: &str = "gpui-activate.addr";
const MUTEX_PREFIX: &str = "Local\\AmdpitNativeGpuiSingleInstance_";

/// Kết quả kiểm tra single-instance khi khởi chạy `amdpit-desktop`.
#[derive(Debug)]
pub enum SingleInstanceOutcome {
    /// Đây là phiên bản GPUI đầu tiên — giữ guard sống suốt vòng đời ứng dụng.
    Primary(GpuiSingleInstance),
    /// Đã có một phiên bản GPUI khác đang chạy trên cùng `data_dir` (đã gửi tín hiệu đưa lên trước).
    SecondaryNotified { signaled: bool },
}

/// Tạo tên mutex ổn định theo đường dẫn `data_dir` (khác hoàn toàn tên mutex của Tauri).
pub fn mutex_name_for_data_dir(data_dir: &Path) -> String {
    let mut hasher = DefaultHasher::new();
    let normalized = data_dir
        .to_string_lossy()
        .to_ascii_lowercase()
        .replace('\\', "/");
    normalized.hash(&mut hasher);
    format!("{MUTEX_PREFIX}{:016x}", hasher.finish())
}

fn generate_nonce() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id();
    format!("{pid:x}-{nanos:x}")
}

#[cfg(windows)]
mod win_mutex {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    use windows::Win32::Foundation::{CloseHandle, ERROR_ALREADY_EXISTS, GetLastError, HANDLE};
    use windows::Win32::System::Threading::CreateMutexW;
    use windows::core::PCWSTR;

    #[derive(Debug)]
    pub struct NamedMutexGuard {
        handle: HANDLE,
    }

    // HANDLE của Win32 Mutex chỉ dùng để giữ quyền sở hữu cho tới khi Drop.
    #[allow(unsafe_code)]
    unsafe impl Send for NamedMutexGuard {}

    impl NamedMutexGuard {
        #[allow(unsafe_code)]
        pub fn try_acquire(name: &str) -> Result<Option<Self>, String> {
            let wide: Vec<u16> = OsStr::new(name)
                .encode_wide()
                .chain(std::iter::once(0))
                .collect();
            let handle = unsafe { CreateMutexW(None, false, PCWSTR(wide.as_ptr())) }
                .map_err(|err| format!("CreateMutexW thất bại: {err}"))?;
            let last_err = unsafe { GetLastError() };
            if last_err == ERROR_ALREADY_EXISTS {
                let _ = unsafe { CloseHandle(handle) };
                return Ok(None);
            }
            Ok(Some(Self { handle }))
        }
    }

    impl Drop for NamedMutexGuard {
        #[allow(unsafe_code)]
        fn drop(&mut self) {
            if !self.handle.is_invalid() {
                let _ = unsafe { CloseHandle(self.handle) };
            }
        }
    }
}

#[cfg(not(windows))]
mod win_mutex {
    #[derive(Debug)]
    pub struct NamedMutexGuard;

    impl NamedMutexGuard {
        pub fn try_acquire(_name: &str) -> Result<Option<Self>, String> {
            Ok(Some(Self))
        }
    }
}

/// Guard giữ Named Mutex + listener đánh thức của phiên bản GPUI chính.
pub struct GpuiSingleInstance {
    _mutex: win_mutex::NamedMutexGuard,
    addr_file: PathBuf,
    listener_task: Option<JoinHandle<()>>,
}

impl std::fmt::Debug for GpuiSingleInstance {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("GpuiSingleInstance")
            .field("addr_file", &self.addr_file)
            .finish_non_exhaustive()
    }
}

impl Drop for GpuiSingleInstance {
    fn drop(&mut self) {
        if let Some(task) = self.listener_task.take() {
            task.abort();
        }
        let _ = std::fs::remove_file(&self.addr_file);
    }
}

impl GpuiSingleInstance {
    /// Lấy quyền single-instance GPUI trên `data_dir`.
    /// - Nếu chưa có bản GPUI nào chạy: khởi chạy loopback listener đẩy [`TrayCommand::Open`] vào `activate_tx`.
    /// - Nếu đã có bản GPUI chạy: gửi token đánh thức sang bản đang chạy rồi trả [`SingleInstanceOutcome::SecondaryNotified`].
    pub fn acquire_or_notify(
        data_dir: &Path,
        activate_tx: Sender<TrayCommand>,
    ) -> Result<SingleInstanceOutcome, String> {
        let mutex_name = mutex_name_for_data_dir(data_dir);
        let addr_file = data_dir.join(ACTIVATE_ADDR_FILE);

        let Some(mutex) = win_mutex::NamedMutexGuard::try_acquire(&mutex_name)? else {
            let signaled = notify_existing_instance(&addr_file);
            return Ok(SingleInstanceOutcome::SecondaryNotified { signaled });
        };

        let _ = std::fs::create_dir_all(data_dir);
        let nonce = generate_nonce();
        let listener_task = start_activation_listener(addr_file.clone(), nonce, activate_tx)?;

        Ok(SingleInstanceOutcome::Primary(Self {
            _mutex: mutex,
            addr_file,
            listener_task: Some(listener_task),
        }))
    }
}

fn start_activation_listener(
    addr_file: PathBuf,
    expected_nonce: String,
    activate_tx: Sender<TrayCommand>,
) -> Result<JoinHandle<()>, String> {
    let std_listener = std::net::TcpListener::bind("127.0.0.1:0")
        .map_err(|err| format!("Bind single-instance loopback thất bại: {err}"))?;
    std_listener
        .set_nonblocking(true)
        .map_err(|err| format!("Đặt nonblocking cho listener thất bại: {err}"))?;
    let port = std_listener
        .local_addr()
        .map_err(|err| format!("Đọc cổng listener thất bại: {err}"))?
        .port();

    let payload = format!("{port}:{expected_nonce}");
    let _ = std::fs::write(&addr_file, payload);

    let handle = RuntimeBridge::global().handle();
    let task = handle.spawn(async move {
        let Ok(listener) = TcpListener::from_std(std_listener) else {
            return;
        };
        loop {
            let Ok((mut stream, _)) = listener.accept().await else {
                break;
            };
            let mut buf = [0u8; 128];
            let Ok(Ok(n)) = tokio::time::timeout(
                Duration::from_millis(500),
                stream.read(&mut buf),
            )
            .await
            else {
                continue;
            };
            let received = String::from_utf8_lossy(&buf[..n]).trim().to_string();
            if received == expected_nonce {
                let _ = activate_tx.try_send(TrayCommand::Open);
            }
        }
    });
    Ok(task)
}

/// Đọc `<data_dir>/gpui-activate.addr` và gửi token đánh thức sang phiên bản GPUI đang chạy.
pub fn notify_existing_instance(addr_file: &Path) -> bool {
    let Ok(raw) = std::fs::read_to_string(addr_file) else {
        return false;
    };
    let Some((port_str, nonce)) = raw.trim().split_once(':') else {
        return false;
    };
    let Ok(port) = port_str.parse::<u16>() else {
        return false;
    };
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(500)) else {
        return false;
    };
    let _ = stream.set_write_timeout(Some(Duration::from_millis(500)));
    let _ = stream.set_read_timeout(Some(Duration::from_millis(200)));
    if stream.write_all(nonce.as_bytes()).is_err() {
        return false;
    }
    let _ = stream.flush();
    // Chờ nhẹ peer đóng hoặc nhận xong để gói TCP không bị reset trước khi kịp đọc.
    let mut ack = [0u8; 8];
    let _ = stream.read(&mut ack);
    true
}
