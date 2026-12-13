//! Persist an explicitly chosen backup directory outside the application data
//! directory, so an unavailable data root cannot block backup-directory recovery.
//! This preference never changes the account/configuration data root.

use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

const OVERRIDE_SUFFIX: &str = ".backup-directory.json";
const MAX_OVERRIDE_BYTES: u64 = 128 * 1024;
const DATA_ROOT_ENV_KEYS: [&str; 3] = [
    "AMDPIT_TOOLS_TEST_DATA_DIR",
    "AMDPIT_TEST_DATA_DIR",
    "AMDPIT_TOOLS_DATA_DIR",
];

#[derive(Serialize, Deserialize)]
struct BackupDirectoryOverride {
    directory_path: PathBuf,
}

fn environment_data_root(mut read: impl FnMut(&str) -> Option<String>) -> Option<PathBuf> {
    DATA_ROOT_ENV_KEYS.iter().find_map(|key| {
        read(key)
            .map(|value| value.trim().to_owned())
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
    })
}

fn adjacent_override_path(root: &Path) -> Result<PathBuf, String> {
    // Append to the root's name instead of placing anything inside the root:
    // it can be an occupied file or a dangling link during recovery.
    let name = root
        .file_name()
        .ok_or_else(|| format!("Không thể định vị thư mục sao lưu để khôi phục cấu hình: {}", root.display()))?;
    let parent = root
        .parent()
        .ok_or_else(|| format!("Không thể định vị thư mục sao lưu để khôi phục cấu hình: {}", root.display()))?;
    let mut file_name = name.to_os_string();
    file_name.push(OVERRIDE_SUFFIX);
    Ok(parent.join(file_name))
}

fn override_path() -> Result<PathBuf, String> {
    if let Some(root) = environment_data_root(|key| std::env::var(key).ok()) {
        return adjacent_override_path(&root);
    }
    {
        if let Some(root) = crate::modules::data_paths::active_custom_data_dir()? {
            // A drive root has no sibling directory in which to store its preference.
            return if root.file_name().is_none() {
                Ok(root.join(".amd+.backup-directory.json"))
            } else {
                adjacent_override_path(&root)
            };
        }
        let home = dirs::home_dir().ok_or("Không thể lấy thư mục chính của người dùng")?;
        let name = if crate::modules::data_paths::is_dev_profile() {
            crate::modules::data_paths::DEV_DATA_DIR
        } else {
            crate::modules::data_paths::DATA_DIR
        };
        adjacent_override_path(&home.join(name))
    }
}

fn read_override_at(path: &Path) -> Result<Option<PathBuf>, String> {
    match fs::symlink_metadata(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => {
            return Err(format!(
                "Đọc thư mục sao lưu để khôi phục cấu hình thất bại ({}): {error}",
                path.display()
            ));
        }
        Ok(_) => {}
    }
    // A dangling configuration link is an error, rather than an absent setting.
    let file = fs::File::open(path)
        .map_err(|error| format!("Đọc thư mục sao lưu để khôi phục cấu hình thất bại ({}): {error}", path.display()))?;
    let mut contents = String::new();
    file.take(MAX_OVERRIDE_BYTES + 1)
        .read_to_string(&mut contents)
        .map_err(|error| format!("Đọc thư mục sao lưu để khôi phục cấu hình thất bại ({}): {error}", path.display()))?;
    if contents.len() as u64 > MAX_OVERRIDE_BYTES {
        return Err(format!("Cấu hình khôi phục thư mục sao lưu quá lớn: {}", path.display()));
    }
    let preference: BackupDirectoryOverride = serde_json::from_str(&contents)
        .map_err(|error| format!("Cấu hình khôi phục thư mục sao lưu bị hỏng ({}): {error}", path.display()))?;
    if !preference.directory_path.is_absolute() {
        return Err(format!(
            "Cấu hình khôi phục thư mục sao lưu phải dùng đường dẫn tuyệt đối: {}",
            path.display()
        ));
    }
    // Do not probe/create the backup target on the read path. An unavailable
    // target must remain visible and selectable for a subsequent explicit change.
    Ok(Some(preference.directory_path))
}

pub fn read_override() -> Result<Option<PathBuf>, String> {
    read_override_at(&override_path()?)
}

pub fn has_override() -> Result<bool, String> {
    override_exists_at(&override_path()?)
}

fn override_exists_at(path: &Path) -> Result<bool, String> {
    match fs::symlink_metadata(path) {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(format!(
            "Đọc trạng thái cấu hình khôi phục thư mục sao lưu thất bại ({}): {error}",
            path.display()
        )),
    }
}

struct WriteProbe {
    path: PathBuf,
    active: bool,
}

impl Drop for WriteProbe {
    fn drop(&mut self) {
        // Best-effort cleanup on write/sync failure; normal cleanup is checked.
        if self.active {
            let _ = fs::remove_file(&self.path);
        }
    }
}

pub fn prepare_target(target: &Path) -> Result<(), String> {
    if !target.is_absolute() {
        return Err("Thư mục sao lưu phải là đường dẫn tuyệt đối không rỗng".to_string());
    }
    match fs::symlink_metadata(target) {
        Ok(_) if !target.is_dir() => {
            return Err(format!("Thư mục sao lưu không khả dụng: {}", target.display()));
        }
        Ok(_) => {}
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            fs::create_dir_all(target)
                .map_err(|error| format!("Tạo thư mục sao lưu mới thất bại ({}): {error}", target.display()))?;
        }
        Err(error) => {
            return Err(format!("Đọc thư mục sao lưu thất bại ({}): {error}", target.display()));
        }
    }
    let probe_path = target.join(format!(
        ".amdpit-backup-write-probe-{}-{}",
        std::process::id(),
        uuid::Uuid::new_v4()
    ));
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe_path)
        .map_err(|error| format!("Thư mục sao lưu không thể ghi ({}): {error}", target.display()))?;
    // Claim cleanup ownership only after create_new succeeded, so even an
    // unexpected name collision cannot remove a pre-existing file.
    let mut probe = WriteProbe {
        path: probe_path,
        active: true,
    };
    let written = file
        .write_all(b"Amdpit backup directory write probe\n")
        .and_then(|_| file.sync_all());
    // Windows requires closing the probe before removing it.
    drop(file);
    written.map_err(|error| format!("Thư mục sao lưu không thể ghi ({}): {error}", target.display()))?;
    fs::remove_file(&probe.path)
        .map_err(|error| format!("Dọn dẹp tệp kiểm tra ghi thư mục sao lưu thất bại ({}): {error}", target.display()))?;
    probe.active = false;
    Ok(())
}

fn save_override_at_with(
    path: &Path,
    target: &Path,
    persist: impl FnOnce(&Path, &str) -> Result<(), String>,
) -> Result<(), String> {
    prepare_target(target)?;
    let contents = serde_json::to_string_pretty(&BackupDirectoryOverride {
        directory_path: target.to_path_buf(),
    })
    .map_err(|error| format!("Tuần tự hóa cấu hình khôi phục thư mục sao lưu thất bại: {error}"))?;
    persist(path, &contents)
}

pub fn save_override(target: &Path) -> Result<(), String> {
    save_override_at_with(&override_path()?, target, persist_override)
}

fn persist_override(path: &Path, contents: &str) -> Result<(), String> {
    crate::modules::atomic_write::update_string_atomic(path, |current| {
        if let Some(previous) = current {
            if serde_json::from_str::<serde_json::Value>(previous).is_err() {
                // The ordinary atomic writer only backs up valid JSON. Keep a
                // damaged preference too, before the user's explicit recovery.
                let mut backup_name = path.as_os_str().to_os_string();
                backup_name.push(".bak");
                crate::modules::atomic_write::write_bytes_atomic(
                    &PathBuf::from(backup_name),
                    previous.as_bytes(),
                )?;
            }
        }
        Ok(contents.to_owned())
    })
}
