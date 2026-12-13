use std::fmt;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
#[cfg(windows)]
use std::sync::atomic::{AtomicU64, Ordering};
#[cfg(windows)]
use std::time::Duration;
use std::time::{SystemTime, UNIX_EPOCH};

use fs2::FileExt;
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::host::UiKind;

const LOCK_FILE_NAME: &str = ".app-instance.lock";
#[cfg(windows)]
const LOCK_INFO_MIRROR_NAME: &str = ".app-instance.lock.info";
/// Giới hạn đọc metadata tối đa 4 KiB để tránh cấp phát lớn hoặc treo trên tệp hỏng.
pub const MAX_LOCK_INFO_BYTES: usize = 4096;
#[cfg(windows)]
static MIRROR_TMP_SEQ: AtomicU64 = AtomicU64::new(0);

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
    info_published: bool,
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
                let mut info_published = false;
                match serde_json::to_string(&info) {
                    Ok(line) => {
                        let mut ok = true;
                        if let Err(err) = write_lock_payload(&mut file, &line) {
                            tracing::warn!(
                                path = %path.display(),
                                error = %err,
                                "failed to write metadata to instance lock file"
                            );
                            ok = false;
                        }
                        // Trên Windows, `fs2::try_lock_exclusive` dùng `LockFileEx(0, !0, !0)` là khóa bắt buộc
                        // chặn luôn `ReadFile` từ handle khác với `ERROR_LOCK_VIOLATION`. Công bố bản sao
                        // metadata nguyên tử (ghi tệp tạm + rename) để tiến trình thứ hai không bao giờ đọc
                        // thấy tệp cắt ngắn/nửa chừng.
                        #[cfg(windows)]
                        {
                            if let Err(err) = write_mirror_atomic(data_dir, &line) {
                                tracing::warn!(
                                    dir = %data_dir.display(),
                                    error = %err,
                                    "failed to publish atomic Windows instance lock metadata mirror"
                                );
                                ok = false;
                            }
                        }
                        info_published = ok;
                    }
                    Err(err) => {
                        tracing::warn!(
                            error = %err,
                            "failed to serialize instance lock metadata"
                        );
                    }
                }
                Ok(Self {
                    file,
                    path,
                    info,
                    info_published,
                })
            }
            Err(err) if is_lock_contended(&err) => {
                let info = read_holder_info(&mut file, data_dir);
                Err(InstanceLockError::AlreadyHeld { info })
            }
            Err(err) => Err(InstanceLockError::Io(err)),
        }
    }

    /// Đọc metadata chủ khóa hiện tại trong `data_dir` (giới hạn ≤ 4 KiB), không lấy/nhả khóa.
    pub fn read_info(data_dir: &Path) -> Option<LockInfo> {
        let lock_path = data_dir.join(LOCK_FILE_NAME);
        if let Ok(mut file) = File::open(&lock_path) {
            return read_holder_info(&mut file, data_dir);
        }
        #[cfg(windows)]
        {
            read_mirror_info(data_dir)
        }
        #[cfg(not(windows))]
        None
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn info(&self) -> &LockInfo {
        &self.info
    }

    /// Cho biết metadata chủ khóa đã được ghi/công bố đầy đủ (gồm cả bản sao `.info` trên Windows) hay chưa.
    pub fn info_published(&self) -> bool {
        self.info_published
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
            .field("info_published", &self.info_published)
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

#[cfg(windows)]
fn write_mirror_atomic(data_dir: &Path, line: &str) -> io::Result<()> {
    let seq = MIRROR_TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_path = data_dir.join(format!(
        "{LOCK_INFO_MIRROR_NAME}.{}.{seq}.tmp",
        std::process::id()
    ));
    let mirror_path = data_dir.join(LOCK_INFO_MIRROR_NAME);

    {
        let mut tmp = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)?;
        if let Err(err) = tmp.write_all(line.as_bytes()).and_then(|()| tmp.flush()) {
            drop(tmp);
            let _ = fs::remove_file(&tmp_path);
            return Err(err);
        }
    }

    let mut last_err = None;
    for attempt in 0..4 {
        match fs::rename(&tmp_path, &mirror_path) {
            Ok(()) => return Ok(()),
            Err(err) if err.kind() == io::ErrorKind::PermissionDenied && attempt < 3 => {
                last_err = Some(err);
                std::thread::sleep(Duration::from_millis(5));
            }
            Err(err) => {
                let _ = fs::remove_file(&tmp_path);
                return Err(err);
            }
        }
    }

    let _ = fs::remove_file(&tmp_path);
    Err(last_err.unwrap_or_else(|| io::Error::other("atomic rename of lock info mirror failed")))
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

/// Đọc tối đa `MAX_LOCK_INFO_BYTES` byte (đọc +1 byte để phát hiện vượt ngưỡng).
/// Trả về `Err` khi có lỗi I/O (ví dụ `ERROR_LOCK_VIOLATION` trên Windows),
/// trả về `Ok(None)` khi vượt ngưỡng, UTF-8 không hợp lệ hoặc JSON hỏng.
fn read_bounded_lock_info<R: Read>(reader: R) -> io::Result<Option<LockInfo>> {
    let mut buf = Vec::with_capacity(256);
    let limit = (MAX_LOCK_INFO_BYTES as u64) + 1;
    reader.take(limit).read_to_end(&mut buf)?;
    if buf.len() > MAX_LOCK_INFO_BYTES {
        tracing::warn!(
            bytes = buf.len(),
            max_bytes = MAX_LOCK_INFO_BYTES,
            "instance lock metadata exceeded maximum allowed size; ignoring"
        );
        return Ok(None);
    }
    let Ok(raw) = std::str::from_utf8(&buf) else {
        return Ok(None);
    };
    Ok(parse_lock_info(raw))
}

#[cfg(windows)]
fn read_mirror_info(data_dir: &Path) -> Option<LockInfo> {
    let mirror_path = data_dir.join(LOCK_INFO_MIRROR_NAME);
    let file = File::open(mirror_path).ok()?;
    read_bounded_lock_info(file).ok().flatten()
}

fn read_holder_info(file: &mut File, data_dir: &Path) -> Option<LockInfo> {
    if file.seek(SeekFrom::Start(0)).is_ok() {
        match read_bounded_lock_info(Read::by_ref(file)) {
            Ok(info) => return info,
            Err(_) => {
                // Trên Windows, đọc trực tiếp tệp đang bị `LockFileEx` khóa trả về `ERROR_LOCK_VIOLATION`
                // → chuyển sang đọc bản sao `.app-instance.lock.info`.
            }
        }
    }

    #[cfg(windows)]
    {
        read_mirror_info(data_dir)
    }
    #[cfg(not(windows))]
    {
        let _ = data_dir;
        None
    }
}

#[cfg(test)]
mod tests {
    use std::io::{self, Cursor, Read};

    use super::{parse_lock_info, read_bounded_lock_info, MAX_LOCK_INFO_BYTES};
    use crate::UiKind;

    struct CountingReader<R> {
        inner: R,
        bytes_read: usize,
    }

    impl<R: Read> Read for CountingReader<R> {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            let n = self.inner.read(buf)?;
            self.bytes_read += n;
            Ok(n)
        }
    }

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

    #[test]
    fn read_bounded_lock_info_rejects_oversized_input_and_caps_bytes_read() {
        let mut oversized = " ".repeat(64 * 1024);
        oversized.push_str(r#"{"pid":4242,"ui":"gpui","since":1700000000000}"#);
        let mut reader = CountingReader {
            inner: Cursor::new(oversized.into_bytes()),
            bytes_read: 0,
        };
        let parsed = read_bounded_lock_info(&mut reader).expect("io ok");
        assert_eq!(parsed, None);
        assert!(
            reader.bytes_read <= MAX_LOCK_INFO_BYTES + 1,
            "reader consumed {} bytes, exceeding cap {}",
            reader.bytes_read,
            MAX_LOCK_INFO_BYTES + 1
        );

        let valid_padded = format!(
            "{}{}",
            " ".repeat(1024),
            r#"{"pid":77,"ui":"tauri","since":123}"#
        );
        let parsed_ok = read_bounded_lock_info(Cursor::new(valid_padded.into_bytes()))
            .expect("io ok")
            .expect("valid within 4 KiB");
        assert_eq!(parsed_ok.pid, 77);
        assert_eq!(parsed_ok.ui, UiKind::Tauri);
    }
}
