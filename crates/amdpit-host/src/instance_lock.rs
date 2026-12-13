use std::fmt;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use fs2::FileExt;
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::host::UiKind;

const LOCK_FILE_NAME: &str = ".app-instance.lock";
#[cfg(windows)]
const LOCK_INFO_MIRROR_NAME: &str = ".app-instance.lock.info";

/// Thông tin tiến trình đang giữ khóa thực thể ứng dụng.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct LockInfo {
    pub pid: u32,
    pub ui: UiKind,
    pub since: u64,
}

/// Lỗi khi lấy khóa thực thể `InstanceLock`.
#[derive(Debug, Error)]
pub enum InstanceLockError {
    #[error("another AMD+ instance already holds the data directory lock")]
    AlreadyHeld { info: Option<LockInfo> },
    #[error("failed to access instance lock file: {0}")]
    Io(#[from] io::Error),
}

/// Khóa độc quyền trên `data_dir/.app-instance.lock` bảo đảm không chạy song song 2 bộ dịch vụ
/// nền (ví dụ Tauri và GPUI) trên cùng thư mục dữ liệu.
pub struct InstanceLock {
    file: File,
    path: PathBuf,
    info: LockInfo,
}

impl InstanceLock {
    /// Mở/tạo `data_dir/.app-instance.lock` và lấy khóa độc quyền không chặn.
    /// Thành công sẽ ghi JSON 1 dòng `{"pid":..,"ui":"tauri|gpui|headless","since":<unix ms>}`.
    pub fn acquire(data_dir: &Path, owner: UiKind) -> Result<Self, InstanceLockError> {
        fs::create_dir_all(data_dir)?;
        let path = data_dir.join(LOCK_FILE_NAME);
        let mut file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(&path)?;

        match file.try_lock_exclusive() {
            Ok(()) => {
                let info = LockInfo {
                    pid: std::process::id(),
                    ui: owner,
                    since: current_unix_ms(),
                };
                if let Ok(line) = serde_json::to_string(&info) {
                    if let Err(err) = write_lock_payload(&mut file, &line) {
                        tracing::warn!(
                            path = %path.display(),
                            error = %err,
                            "failed to write metadata to instance lock file"
                        );
                    }
                    // Trên Windows, `fs2::try_lock_exclusive` dùng `LockFileEx(0, !0, !0)` là khóa bắt buộc
                    // chặn luôn `ReadFile` từ handle khác với `ERROR_LOCK_VIOLATION`. Ghi thêm bản sao
                    // metadata khi đang giữ khóa độc quyền để tiến trình/handle thứ hai vẫn đọc được `LockInfo`.
                    #[cfg(windows)]
                    {
                        let mirror_path = data_dir.join(LOCK_INFO_MIRROR_NAME);
                        if let Err(err) = fs::write(&mirror_path, line.as_bytes()) {
                            tracing::debug!(
                                path = %mirror_path.display(),
                                error = %err,
                                "failed to write Windows instance lock metadata mirror"
                            );
                        }
                    }
                }
                Ok(Self { file, path, info })
            }
            Err(err) if is_lock_contended(&err) => {
                let info = read_holder_info(&mut file, data_dir);
                Err(InstanceLockError::AlreadyHeld { info })
            }
            Err(err) => Err(InstanceLockError::Io(err)),
        }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn info(&self) -> &LockInfo {
        &self.info
    }
}

impl Drop for InstanceLock {
    fn drop(&mut self) {
        // Chỉ mở khóa, tuyệt đối không xóa tệp khóa để tránh race condition khi tiến trình khác đang mở.
        if let Err(err) = self.file.unlock() {
            tracing::warn!(
                path = %self.path.display(),
                error = %err,
                "failed to release instance lock on drop"
            );
        }
    }
}

impl fmt::Debug for InstanceLock {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("InstanceLock")
            .field("path", &self.path)
            .field("info", &self.info)
            .finish()
    }
}

fn current_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

fn write_lock_payload(file: &mut File, line: &str) -> io::Result<()> {
    file.set_len(0)?;
    file.seek(SeekFrom::Start(0))?;
    file.write_all(line.as_bytes())?;
    file.flush()
}

fn is_lock_contended(err: &io::Error) -> bool {
    err.kind() == io::ErrorKind::WouldBlock
        || err.raw_os_error() == fs2::lock_contended_error().raw_os_error()
}

fn parse_lock_info(raw: &str) -> Option<LockInfo> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    serde_json::from_str::<LockInfo>(trimmed).ok()
}

fn read_holder_info(file: &mut File, data_dir: &Path) -> Option<LockInfo> {
    if file.seek(SeekFrom::Start(0)).is_ok() {
        let mut content = String::new();
        if file.read_to_string(&mut content).is_ok() {
            return parse_lock_info(&content);
        }
    }

    #[cfg(windows)]
    {
        let mirror_path = data_dir.join(LOCK_INFO_MIRROR_NAME);
        if let Ok(content) = fs::read_to_string(mirror_path) {
            return parse_lock_info(&content);
        }
    }
    #[cfg(not(windows))]
    let _ = data_dir;

    None
}

#[cfg(test)]
mod tests {
    use super::parse_lock_info;
    use crate::UiKind;

    #[test]
    fn parse_lock_info_handles_corrupted_and_valid_payloads() {
        assert_eq!(parse_lock_info(""), None);
        assert_eq!(parse_lock_info("   \n  "), None);
        assert_eq!(parse_lock_info("{not valid json"), None);
        assert_eq!(parse_lock_info(r#"{"pid":"wrong"}"#), None);

        let parsed = parse_lock_info(r#"{"pid":4242,"ui":"gpui","since":1700000000000}"#)
            .expect("valid json");
        assert_eq!(parsed.pid, 4242);
        assert_eq!(parsed.ui, UiKind::Gpui);
        assert_eq!(parsed.since, 1_700_000_000_000);
    }
}
