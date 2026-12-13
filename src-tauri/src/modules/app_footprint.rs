//! Đo dung lượng AMD+ đang chiếm trên máy: tệp chương trình, dữ liệu, bộ nhớ đệm, nhật ký
//! và các thành phần đã cài (CLI, Proxy Engine, plugin, AMD+ Engine, Qwen…).
//!
//! Chỉ đọc (trừ `clear` cho mục được phép dọn). Quét có giới hạn thời gian/số tệp để không treo,
//! không theo symlink/junction. Luôn gọi từ `spawn_blocking`.

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

const SCAN_DEADLINE: Duration = Duration::from_secs(12);
const MAX_FILES: usize = 600_000;
const MAX_CHILDREN: usize = 12;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FootprintChild {
    pub name: String,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FootprintItem {
    pub id: String,
    pub label: String,
    pub description: String,
    /// app | data | cache | log | component
    pub kind: String,
    pub path: Option<String>,
    pub exists: bool,
    pub bytes: u64,
    pub file_count: u64,
    pub incomplete: bool,
    pub cleanable: bool,
    pub children: Vec<FootprintChild>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FootprintReport {
    pub scanned_at_ms: i64,
    pub total_bytes: u64,
    pub disk_available_bytes: Option<u64>,
    pub disk_total_bytes: Option<u64>,
    pub incomplete: bool,
    pub items: Vec<FootprintItem>,
}

struct Budget {
    deadline: Instant,
    files: usize,
}

impl Budget {
    fn exhausted(&self) -> bool {
        self.files >= MAX_FILES || Instant::now() >= self.deadline
    }
}

#[derive(Default)]
struct Measure {
    bytes: u64,
    files: u64,
    incomplete: bool,
}

fn is_link(meta: &fs::Metadata) -> bool {
    if meta.file_type().is_symlink() {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
        if meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return true;
        }
    }
    false
}

fn measure_path(path: &Path, budget: &mut Budget, out: &mut Measure) {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return;
    };
    if is_link(&meta) {
        return;
    }
    if meta.is_file() {
        out.bytes = out.bytes.saturating_add(meta.len());
        out.files += 1;
        budget.files += 1;
        return;
    }
    if !meta.is_dir() {
        return;
    }
    let mut stack = vec![path.to_path_buf()];
    while let Some(dir) = stack.pop() {
        if budget.exhausted() {
            out.incomplete = true;
            return;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            out.incomplete = true;
            continue;
        };
        for entry in entries.flatten() {
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if is_link(&meta) {
                continue;
            }
            if meta.is_dir() {
                stack.push(entry.path());
            } else if meta.is_file() {
                out.bytes = out.bytes.saturating_add(meta.len());
                out.files += 1;
                budget.files += 1;
            }
        }
    }
}

fn build_item(
    id: &str,
    label: &str,
    description: &str,
    kind: &str,
    path: Option<PathBuf>,
    cleanable: bool,
    with_children: bool,
    budget: &mut Budget,
) -> FootprintItem {
    let exists = path.as_ref().is_some_and(|p| p.exists());
    let mut measure = Measure::default();
    let mut children = Vec::new();
    if let Some(root) = path.as_ref().filter(|_| exists) {
        if with_children && root.is_dir() {
            if let Ok(entries) = fs::read_dir(root) {
                for entry in entries.flatten() {
                    let mut child = Measure::default();
                    measure_path(&entry.path(), budget, &mut child);
                    measure.bytes = measure.bytes.saturating_add(child.bytes);
                    measure.files += child.files;
                    measure.incomplete |= child.incomplete;
                    children.push(FootprintChild {
                        name: entry.file_name().to_string_lossy().to_string(),
                        bytes: child.bytes,
                    });
                }
            }
            children.sort_by(|a, b| b.bytes.cmp(&a.bytes));
            children.truncate(MAX_CHILDREN);
        } else {
            measure_path(root, budget, &mut measure);
        }
    }
    FootprintItem {
        id: id.to_string(),
        label: label.to_string(),
        description: description.to_string(),
        kind: kind.to_string(),
        path: path.map(|p| p.to_string_lossy().to_string()),
        exists,
        bytes: measure.bytes,
        file_count: measure.files,
        incomplete: measure.incomplete,
        cleanable: cleanable && exists,
        children,
    }
}

fn webview_data_dir() -> Option<PathBuf> {
    use tauri::Manager;
    crate::get_app_handle().and_then(|app| app.path().app_local_data_dir().ok())
}

/// Đường dẫn ứng với từng mục (dùng chung cho quét / mở thư mục / dọn).
fn item_path(id: &str) -> Option<PathBuf> {
    let home = dirs::home_dir();
    let local = dirs::data_local_dir();
    match id {
        "program" => std::env::current_exe().ok(),
        "data" => crate::modules::account::get_data_dir().ok(),
        "logs" => crate::modules::logger::get_log_dir().ok(),
        "activity" => crate::modules::activity_log::activity_dir().ok(),
        "webview" => webview_data_dir(),
        "proxy-engine" => crate::modules::account::get_data_dir().ok().map(|d| d.join("proxy-engine")),
        "desktop-cli" => local.clone().map(|d| {
            #[cfg(windows)]
            {
                d.join("AMD+").join("bin").join("amdpit-cli.exe")
            }
            #[cfg(not(windows))]
            {
                d.join("AMD+").join("bin").join("amdpit-cli")
            }
        }),
        "native-surface" => crate::modules::native_surface::installed_binary_path(),
        "antigravity-cli" => crate::modules::antigravity_cli_install::default_install_path()
            .and_then(|p| p.parent().and_then(|bin| bin.parent()).map(Path::to_path_buf)),
        "context-plugin" => home.map(|h| h.join(".gemini").join("config").join("plugins").join("amd-plus")),
        "amd-engine" => dirs::config_dir().map(|d| d.join("BetterGravity")),
        "qwen" => local.map(|d| d.join("amdpit-tools")),
        _ => None,
    }
}

pub fn scan() -> FootprintReport {
    let mut budget = Budget {
        deadline: Instant::now() + SCAN_DEADLINE,
        files: 0,
    };
    let specs: [(&str, &str, &str, &str, bool, bool); 12] = [
        ("program", "Tệp chương trình AMD+.exe", "Tệp chạy đơn của ứng dụng (đã nhúng giao diện, lõi và tài nguyên).", "app", false, false),
        ("data", "Dữ liệu ứng dụng", "Tài khoản, cấu hình, phiên bản, phiên làm việc, runtime và bộ nhớ đệm nội bộ.", "data", false, true),
        ("webview", "Bộ nhớ đệm giao diện (WebView2)", "Bộ nhớ đệm trình duyệt nhúng hiển thị giao diện AMD+.", "cache", false, false),
        ("logs", "Nhật ký hệ thống", "Tệp nhật ký vận hành (tự giữ 3 ngày).", "log", true, false),
        ("activity", "Lịch sử hoạt động", "Lịch sử thao tác (tự giữ 30 ngày).", "log", true, false),
        ("proxy-engine", "Codex Proxy Engine (Mihomo)", "Nhân proxy đã cài cho Codex.", "component", false, false),
        ("desktop-cli", "Desktop CLI (amdpit-cli)", "Công cụ dòng lệnh & máy chủ MCP của AMD+.", "component", false, false),
        ("native-surface", "Thẻ nổi native GPUI (amdpit-native)", "Tiến trình giao diện native GPUI cho thẻ nổi hạn mức (tùy chọn).", "component", false, false),
        ("antigravity-cli", "Antigravity CLI (agy)", "CLI chính thức dùng đọc hạn mức Antigravity.", "component", false, false),
        ("context-plugin", "Plugin AMD+ Context & Mesh V2", "Plugin tối ưu ngữ cảnh cài vào Antigravity.", "component", false, false),
        ("amd-engine", "AMD+ Engine (Theme, Plugin, Pets, Sao lưu)", "Dữ liệu AMD+ Engine cho Antigravity Desktop.", "component", false, true),
        ("qwen", "Qwen AI cục bộ (mô hình & dữ liệu)", "Mô hình, cơ sở dữ liệu và kỹ năng của Qwen chạy cục bộ.", "component", false, true),
    ];
    let mut items = Vec::with_capacity(specs.len());
    for (id, label, description, kind, cleanable, children) in specs {
        let mut item = build_item(id, label, description, kind, item_path(id), cleanable, children, &mut budget);
        // Proxy Engine, nhật ký, lịch sử nằm trong thư mục dữ liệu → trừ khỏi mục "Dữ liệu ứng dụng" để không đếm trùng.
        if id == "data" {
            item.children.retain(|c| !matches!(c.name.as_str(), "logs" | "activity" | "proxy-engine"));
        }
        items.push(item);
    }
    let nested: u64 = items
        .iter()
        .filter(|i| matches!(i.id.as_str(), "logs" | "activity" | "proxy-engine"))
        .map(|i| i.bytes)
        .sum();
    if let Some(data) = items.iter_mut().find(|i| i.id == "data") {
        data.bytes = data.bytes.saturating_sub(nested);
    }
    let total = items.iter().map(|i| i.bytes).fold(0u64, u64::saturating_add);
    let (available, disk_total) = disk_space(item_path("data").as_deref());
    FootprintReport {
        scanned_at_ms: chrono::Local::now().timestamp_millis(),
        total_bytes: total,
        disk_available_bytes: available,
        disk_total_bytes: disk_total,
        incomplete: items.iter().any(|i| i.incomplete),
        items,
    }
}

#[cfg(windows)]
fn disk_space(path: Option<&Path>) -> (Option<u64>, Option<u64>) {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let Some(path) = path else {
        return (None, None);
    };
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let mut available = 0u64;
    let mut total = 0u64;
    let ok = unsafe {
        GetDiskFreeSpaceExW(PCWSTR(wide.as_ptr()), Some(&mut available), Some(&mut total), None)
    };
    if ok.is_ok() {
        (Some(available), Some(total))
    } else {
        (None, None)
    }
}

#[cfg(not(windows))]
fn disk_space(_path: Option<&Path>) -> (Option<u64>, Option<u64>) {
    (None, None)
}

pub fn path_for(id: &str) -> Result<PathBuf, String> {
    let path = item_path(id).ok_or_else(|| "Mục dung lượng không hợp lệ".to_string())?;
    let target = if path.is_file() {
        path.parent().map(Path::to_path_buf).unwrap_or(path)
    } else {
        path
    };
    if !target.exists() {
        return Err("Thư mục chưa tồn tại (thành phần có thể chưa được cài).".into());
    }
    Ok(target)
}

/// Dọn mục được phép: nhật ký cũ (giữ tệp đang ghi hôm nay) và lịch sử hoạt động.
pub fn clear(id: &str) -> Result<u64, String> {
    match id {
        "logs" => {
            let dir = crate::modules::logger::get_log_dir()?;
            let today = chrono::Local::now().format("%Y-%m-%d").to_string();
            let mut freed = 0u64;
            for entry in fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                let Ok(meta) = entry.metadata() else { continue };
                if !meta.is_file() || name.ends_with(&today) {
                    continue;
                }
                // Bỏ qua tệp đang được ghi (đổi tên theo ngày lúc nửa đêm) — xóa lỗi thì bỏ qua.
                if fs::remove_file(entry.path()).is_ok() {
                    freed = freed.saturating_add(meta.len());
                }
            }
            Ok(freed)
        }
        "activity" => {
            let dir = crate::modules::activity_log::activity_dir()?;
            let mut before = Measure::default();
            let mut budget = Budget { deadline: Instant::now() + SCAN_DEADLINE, files: 0 };
            measure_path(&dir, &mut budget, &mut before);
            crate::modules::activity_log::clear(None)?;
            Ok(before.bytes)
        }
        _ => Err("Mục này không hỗ trợ dọn tự động.".into()),
    }
}
