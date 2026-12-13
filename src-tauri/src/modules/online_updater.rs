use crate::modules::{logger, update_checker};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter};

const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");
const BUILD_CHANNEL: &str = match option_env!("AMDPIT_BUILD_CHANNEL") {
    Some(v) => v,
    None => "test",
};
const UPDATE_REPO: &str = match option_env!("AMDPIT_UPDATE_REPO") {
    Some(v) => v,
    None => "",
};

const PROGRESS_EVENT: &str = "online-update://progress";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OnlineUpdaterInfo {
    pub current_version: String,
    pub build_channel: String,
    pub update_repo: String,
    pub configured: bool,
    pub auto_check_supported: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OnlineUpdateCheckResult {
    /// "unconfigured" | "up_to_date" | "has_update"
    pub status: String,
    pub has_update: bool,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub pub_date: Option<String>,
    pub notes: String,
    pub notes_vi: String,
    pub download_url: Option<String>,
    pub sha256: Option<String>,
    pub file_size: Option<u64>,
    pub build_channel: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OnlineUpdateProgressPayload {
    pub version: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: u8,
    /// "downloading" | "verifying" | "ready" | "cancelled" | "error"
    pub phase: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OnlineUpdateDownloadResult {
    pub version: String,
    pub file_path: String,
    pub sha256: String,
    pub file_size: u64,
}

#[derive(Debug, Clone, Deserialize)]
struct ReleasePlatformAsset {
    url: String,
    sha256: String,
    #[serde(default)]
    size: u64,
    #[serde(default)]
    file_name: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct ReleaseManifest {
    version: String,
    #[serde(default)]
    pub_date: Option<String>,
    #[serde(default)]
    notes: String,
    #[serde(default)]
    notes_vi: String,
    #[serde(default)]
    platforms: HashMap<String, ReleasePlatformAsset>,
}

#[derive(Debug, Clone)]
struct ReadyUpdateArtifact {
    version: String,
    file_path: PathBuf,
    sha256: String,
}

static DOWNLOAD_CANCELLED: AtomicBool = AtomicBool::new(false);
static READY_ARTIFACT: OnceLock<Mutex<Option<ReadyUpdateArtifact>>> = OnceLock::new();

fn ready_artifact_slot() -> &'static Mutex<Option<ReadyUpdateArtifact>> {
    READY_ARTIFACT.get_or_init(|| Mutex::new(None))
}

fn normalized_repo() -> String {
    let trimmed = UPDATE_REPO.trim();
    if trimmed.contains('/') && !trimmed.contains(' ') {
        trimmed.to_string()
    } else {
        String::new()
    }
}

pub fn get_info() -> OnlineUpdaterInfo {
    let repo = normalized_repo();
    let configured = !repo.is_empty();
    let is_release = BUILD_CHANNEL.eq_ignore_ascii_case("release");
    OnlineUpdaterInfo {
        current_version: CURRENT_VERSION.to_string(),
        build_channel: BUILD_CHANNEL.to_string(),
        update_repo: repo,
        configured,
        auto_check_supported: configured && is_release,
    }
}

/// So sánh hai chuỗi semver (hỗ trợ tiền tố `v` và hậu tố `-beta`), trả `true` khi `latest > current`.
pub fn is_newer_version(latest: &str, current: &str) -> bool {
    let parse = |raw: &str| -> Vec<u32> {
        raw.trim()
            .trim_start_matches(['v', 'V'])
            .split(['-', '+'])
            .next()
            .unwrap_or("")
            .split('.')
            .filter_map(|part| part.trim().parse::<u32>().ok())
            .collect()
    };

    let l = parse(latest);
    let c = parse(current);
    let max_len = l.len().max(c.len());
    for i in 0..max_len {
        let lv = *l.get(i).unwrap_or(&0);
        let cv = *c.get(i).unwrap_or(&0);
        if lv > cv {
            return true;
        }
        if lv < cv {
            return false;
        }
    }
    false
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{:02x}", b)).collect()
}

fn sha256_file_hex(path: &Path) -> Result<String, String> {
    let mut file = std::fs::File::open(path)
        .map_err(|e| format!("Không mở được tệp để kiểm tra SHA-256: {}", e))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = std::io::Read::read(&mut file, &mut buf)
            .map_err(|e| format!("Lỗi đọc tệp kiểm tra SHA-256: {}", e))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let digest = hasher.finalize();
    Ok(digest.iter().map(|b| format!("{:02x}", b)).collect())
}

fn build_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(format!("AMD-Plus/{}", CURRENT_VERSION))
        .timeout(std::time::Duration::from_secs(30))
        .connect_timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("Không khởi tạo được HTTP client cập nhật: {}", e))
}

fn build_download_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(format!("AMD-Plus/{}", CURRENT_VERSION))
        .connect_timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Không khởi tạo được HTTP client tải xuống: {}", e))
}

fn resolve_manifest_url(repo: &str) -> String {
    format!(
        "https://github.com/{}/releases/latest/download/latest.json",
        repo
    )
}

fn parse_manifest_json(raw: &str) -> Result<ReleaseManifest, String> {
    serde_json::from_str::<ReleaseManifest>(raw)
        .map_err(|e| format!("Tệp manifest latest.json không hợp lệ: {}", e))
}

pub async fn check_for_update(force: bool) -> Result<OnlineUpdateCheckResult, String> {
    let info = get_info();
    if !info.configured {
        return Ok(OnlineUpdateCheckResult {
            status: "unconfigured".to_string(),
            has_update: false,
            current_version: info.current_version,
            latest_version: None,
            pub_date: None,
            notes: String::new(),
            notes_vi: String::new(),
            download_url: None,
            sha256: None,
            file_size: None,
            build_channel: info.build_channel,
        });
    }

    let url = resolve_manifest_url(&info.update_repo);
    logger::log_info(&format!(
        "[OnlineUpdater] Đang kiểm tra cập nhật từ {} (force={}, channel={})",
        url, force, info.build_channel
    ));

    let client = build_http_client()?;
    let response = client
        .get(&url)
        .header("Cache-Control", "no-cache")
        .send()
        .await
        .map_err(|e| format!("Không kết nối được máy chủ cập nhật: {}", e))?;

    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(OnlineUpdateCheckResult {
            status: "up_to_date".to_string(),
            has_update: false,
            current_version: info.current_version,
            latest_version: Some(CURRENT_VERSION.to_string()),
            pub_date: None,
            notes: String::new(),
            notes_vi: String::new(),
            download_url: None,
            sha256: None,
            file_size: None,
            build_channel: info.build_channel,
        });
    }

    if !response.status().is_success() {
        return Err(format!(
            "Máy chủ cập nhật phản hồi mã HTTP {}",
            response.status().as_u16()
        ));
    }

    let body = response
        .text()
        .await
        .map_err(|e| format!("Không đọc được dữ liệu manifest cập nhật: {}", e))?;
    let manifest = parse_manifest_json(&body)?;

    let latest_version = manifest.version.trim().trim_start_matches(['v', 'V']).to_string();
    let newer = is_newer_version(&latest_version, &info.current_version);
    if !newer {
        return Ok(OnlineUpdateCheckResult {
            status: "up_to_date".to_string(),
            has_update: false,
            current_version: info.current_version,
            latest_version: Some(latest_version),
            pub_date: manifest.pub_date,
            notes: manifest.notes,
            notes_vi: manifest.notes_vi,
            download_url: None,
            sha256: None,
            file_size: None,
            build_channel: info.build_channel,
        });
    }

    if !force {
        if let Ok(settings) = update_checker::load_update_settings() {
            if !settings.skipped_version.trim().is_empty()
                && settings.skipped_version.trim() == latest_version
            {
                return Ok(OnlineUpdateCheckResult {
                    status: "up_to_date".to_string(),
                    has_update: false,
                    current_version: info.current_version,
                    latest_version: Some(latest_version),
                    pub_date: manifest.pub_date,
                    notes: String::new(),
                    notes_vi: String::new(),
                    download_url: None,
                    sha256: None,
                    file_size: None,
                    build_channel: info.build_channel,
                });
            }
        }
    }

    let platform_asset = manifest
        .platforms
        .get("windows-x86_64")
        .ok_or_else(|| "Manifest không có gói cập nhật cho Windows x64".to_string())?;
    let _ = &platform_asset.file_name;

    let notes_vi = if manifest.notes_vi.trim().is_empty() {
        manifest.notes.clone()
    } else {
        manifest.notes_vi.clone()
    };

    Ok(OnlineUpdateCheckResult {
        status: "has_update".to_string(),
        has_update: true,
        current_version: info.current_version,
        latest_version: Some(latest_version),
        pub_date: manifest.pub_date,
        notes: manifest.notes,
        notes_vi,
        download_url: Some(platform_asset.url.clone()),
        sha256: Some(platform_asset.sha256.clone()),
        file_size: if platform_asset.size > 0 {
            Some(platform_asset.size)
        } else {
            None
        },
        build_channel: info.build_channel,
    })
}

pub fn cancel_download() {
    DOWNLOAD_CANCELLED.store(true, Ordering::SeqCst);
}

fn updates_staging_dir() -> Result<PathBuf, String> {
    let base = dirs::data_local_dir()
        .ok_or_else(|| "Không xác định được thư mục LocalAppData".to_string())?;
    let dir = base.join("amdpit-tools").join("updates");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Không tạo được thư mục tạm cập nhật: {}", e))?;
    Ok(dir)
}

fn emit_progress(app: &AppHandle, payload: OnlineUpdateProgressPayload) {
    let _ = app.emit(PROGRESS_EVENT, payload);
}

pub async fn download_update(
    app: AppHandle,
    url: String,
    expected_sha256: String,
    expected_version: String,
) -> Result<OnlineUpdateDownloadResult, String> {
    let trimmed_url = url.trim().to_string();
    if !trimmed_url.starts_with("https://") {
        return Err("Đường dẫn tải cập nhật phải sử dụng giao thức HTTPS an toàn.".to_string());
    }
    let expected_hash = expected_sha256.trim().to_ascii_lowercase();
    if expected_hash.len() != 64 || !expected_hash.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("Mã kiểm tra toàn vẹn SHA-256 trong manifest không hợp lệ.".to_string());
    }

    DOWNLOAD_CANCELLED.store(false, Ordering::SeqCst);
    let version = expected_version.trim().trim_start_matches(['v', 'V']).to_string();
    let staging_dir = updates_staging_dir()?;
    let partial_path = staging_dir.join(format!("AMD+-v{}.exe.download", version));
    let ready_path = staging_dir.join(format!("AMD+-v{}.exe.ready", version));

    // Nếu đã tải sẵn bản hợp lệ trước đó thì tái sử dụng ngay
    if ready_path.exists() {
        if let Ok(existing_hash) = sha256_file_hex(&ready_path) {
            if existing_hash == expected_hash {
                let file_size = std::fs::metadata(&ready_path).map(|m| m.len()).unwrap_or(0);
                if let Ok(mut guard) = ready_artifact_slot().lock() {
                    *guard = Some(ReadyUpdateArtifact {
                        version: version.clone(),
                        file_path: ready_path.clone(),
                        sha256: existing_hash.clone(),
                    });
                }
                emit_progress(
                    &app,
                    OnlineUpdateProgressPayload {
                        version: version.clone(),
                        downloaded_bytes: file_size,
                        total_bytes: file_size,
                        percent: 100,
                        phase: "ready".to_string(),
                    },
                );
                return Ok(OnlineUpdateDownloadResult {
                    version,
                    file_path: ready_path.to_string_lossy().to_string(),
                    sha256: existing_hash,
                    file_size,
                });
            }
        }
        let _ = std::fs::remove_file(&ready_path);
    }

    let _ = std::fs::remove_file(&partial_path);
    emit_progress(
        &app,
        OnlineUpdateProgressPayload {
            version: version.clone(),
            downloaded_bytes: 0,
            total_bytes: 0,
            percent: 0,
            phase: "downloading".to_string(),
        },
    );

    let client = build_download_client()?;
    let response = client
        .get(&trimmed_url)
        .send()
        .await
        .map_err(|e| format!("Lỗi kết nối khi tải bản cập nhật: {}", e))?;

    if !response.status().is_success() {
        return Err(format!(
            "Tải tệp cập nhật thất bại (HTTP {})",
            response.status().as_u16()
        ));
    }

    let total_bytes = response.content_length().unwrap_or(0);
    let mut file = std::fs::File::create(&partial_path)
        .map_err(|e| format!("Không tạo được tệp tải tạm: {}", e))?;
    let mut hasher = Sha256::new();
    let mut downloaded_bytes: u64 = 0;
    let mut last_percent: u8 = 0;
    let mut stream = response.bytes_stream();

    while let Some(chunk_res) = stream.next().await {
        if DOWNLOAD_CANCELLED.load(Ordering::SeqCst) {
            drop(file);
            let _ = std::fs::remove_file(&partial_path);
            emit_progress(
                &app,
                OnlineUpdateProgressPayload {
                    version: version.clone(),
                    downloaded_bytes,
                    total_bytes,
                    percent: last_percent,
                    phase: "cancelled".to_string(),
                },
            );
            return Err("UPDATE_CANCELLED".to_string());
        }

        let chunk = chunk_res.map_err(|e| {
            let _ = std::fs::remove_file(&partial_path);
            format!("Lỗi luồng tải tệp cập nhật: {}", e)
        })?;
        file.write_all(&chunk).map_err(|e| {
            let _ = std::fs::remove_file(&partial_path);
            format!("Lỗi ghi tệp cập nhật vào ổ đĩa: {}", e)
        })?;
        hasher.update(&chunk);
        downloaded_bytes += chunk.len() as u64;

        let percent = if total_bytes > 0 {
            ((downloaded_bytes.saturating_mul(100)) / total_bytes).min(99) as u8
        } else {
            0
        };
        if percent != last_percent || downloaded_bytes == total_bytes {
            last_percent = percent;
            emit_progress(
                &app,
                OnlineUpdateProgressPayload {
                    version: version.clone(),
                    downloaded_bytes,
                    total_bytes,
                    percent,
                    phase: "downloading".to_string(),
                },
            );
        }
    }

    file.flush()
        .map_err(|e| format!("Lỗi đồng bộ tệp cập nhật xuống đĩa: {}", e))?;
    drop(file);

    emit_progress(
        &app,
        OnlineUpdateProgressPayload {
            version: version.clone(),
            downloaded_bytes,
            total_bytes: total_bytes.max(downloaded_bytes),
            percent: 99,
            phase: "verifying".to_string(),
        },
    );

    let actual_hash: String = hasher
        .finalize()
        .iter()
        .map(|b| format!("{:02x}", b))
        .collect();
    if actual_hash != expected_hash {
        let _ = std::fs::remove_file(&partial_path);
        emit_progress(
            &app,
            OnlineUpdateProgressPayload {
                version: version.clone(),
                downloaded_bytes,
                total_bytes,
                percent: 0,
                phase: "error".to_string(),
            },
        );
        return Err(format!(
            "Kiểm tra SHA-256 thất bại! Kỳ vọng {} nhưng nhận {}.",
            expected_hash, actual_hash
        ));
    }

    std::fs::rename(&partial_path, &ready_path)
        .map_err(|e| format!("Không thể hoàn tất tệp cập nhật đã xác thực: {}", e))?;

    if let Ok(mut guard) = ready_artifact_slot().lock() {
        *guard = Some(ReadyUpdateArtifact {
            version: version.clone(),
            file_path: ready_path.clone(),
            sha256: actual_hash.clone(),
        });
    }

    emit_progress(
        &app,
        OnlineUpdateProgressPayload {
            version: version.clone(),
            downloaded_bytes,
            total_bytes: total_bytes.max(downloaded_bytes),
            percent: 100,
            phase: "ready".to_string(),
        },
    );

    Ok(OnlineUpdateDownloadResult {
        version,
        file_path: ready_path.to_string_lossy().to_string(),
        sha256: actual_hash,
        file_size: downloaded_bytes,
    })
}

pub fn apply_and_restart(app: AppHandle) -> Result<(), String> {
    let artifact = ready_artifact_slot()
        .lock()
        .map_err(|e| format!("Lỗi khóa trạng thái cập nhật: {}", e))?
        .clone()
        .ok_or_else(|| "Chưa có bản cập nhật nào sẵn sàng để áp dụng.".to_string())?;

    if !artifact.file_path.exists() {
        return Err("Tệp cập nhật đã tải không còn tồn tại trên đĩa.".to_string());
    }

    // Xác thực lại SHA-256 lần cuối ngay trước khi thay thế binary
    let verified_hash = sha256_file_hex(&artifact.file_path)?;
    if verified_hash != artifact.sha256 {
        return Err("Tệp cập nhật đã bị thay đổi bất thường, hủy áp dụng để đảm bảo an toàn.".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;

        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let current_exe = std::env::current_exe()
            .map_err(|e| format!("Không xác định được đường dẫn AMD+.exe hiện tại: {}", e))?;
        let pid = std::process::id();
        let script_path = std::env::temp_dir().join(format!("amd-self-update-{}.cmd", pid));
        let backup_exe = current_exe.with_extension("exe.old");

        let current_exe_str = current_exe.to_string_lossy().replace('"', "");
        let ready_exe_str = artifact.file_path.to_string_lossy().replace('"', "");
        let backup_exe_str = backup_exe.to_string_lossy().replace('"', "");

        let cmd_content = format!(
            "@echo off\r\n\
             setlocal EnableExtensions\r\n\
             set \"PID={pid}\"\r\n\
             set \"DST={dst}\"\r\n\
             set \"SRC={src}\"\r\n\
             set \"BAK={bak}\"\r\n\
             for /L %%I in (1,1,60) do (\r\n\
               tasklist /FI \"PID eq %PID%\" 2>nul | findstr /R \"\\<%PID%\\>\" >nul\r\n\
               if errorlevel 1 goto :pid_exited\r\n\
               powershell -NoProfile -Command \"Start-Sleep -Milliseconds 250\" >nul 2>&1\r\n\
             )\r\n\
             :pid_exited\r\n\
             if exist \"%BAK%\" del /F /Q \"%BAK%\" >nul 2>&1\r\n\
             for /L %%R in (1,1,12) do (\r\n\
               move /Y \"%DST%\" \"%BAK%\" >nul 2>&1\r\n\
               if not errorlevel 1 goto :moved_old\r\n\
               powershell -NoProfile -Command \"Start-Sleep -Milliseconds 400\" >nul 2>&1\r\n\
             )\r\n\
             goto :launch\r\n\
             :moved_old\r\n\
             move /Y \"%SRC%\" \"%DST%\" >nul 2>&1\r\n\
             if errorlevel 1 (\r\n\
               copy /Y \"%SRC%\" \"%DST%\" >nul 2>&1\r\n\
               if errorlevel 1 (\r\n\
                 move /Y \"%BAK%\" \"%DST%\" >nul 2>&1\r\n\
                 goto :launch\r\n\
               )\r\n\
               del /F /Q \"%SRC%\" >nul 2>&1\r\n\
             )\r\n\
             del /F /Q \"%BAK%\" >nul 2>&1\r\n\
             :launch\r\n\
             start \"\" \"%DST%\"\r\n\
             del /F /Q \"%~f0\" >nul 2>&1\r\n",
            pid = pid,
            dst = current_exe_str,
            src = ready_exe_str,
            bak = backup_exe_str,
        );

        std::fs::write(&script_path, cmd_content)
            .map_err(|e| format!("Không tạo được script cập nhật tự động: {}", e))?;

        logger::log_info(&format!(
            "[OnlineUpdater] Khởi chạy trình thay thế AMD+.exe -> V{} tại {}",
            artifact.version, current_exe_str
        ));

        Command::new("cmd.exe")
            .args(["/C", &script_path.to_string_lossy()])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Không thể chạy tiến trình thay thế AMD+.exe: {}", e))?;

        crate::modules::floating_card_window::request_app_exit();
        app.exit(0);
        return Ok(());
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        Err("Cập nhật trực tiếp đơn tệp hiện chỉ hỗ trợ trên Windows.".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_comparison_handles_versions_accurately() {
        assert!(is_newer_version("2.0.1", "2.0.0"));
        assert!(is_newer_version("v2.1.0", "2.0.9"));
        assert!(is_newer_version("3.0.0", "2.9.9"));
        assert!(!is_newer_version("2.0.0", "2.0.0"));
        assert!(!is_newer_version("1.9.9", "2.0.0"));
        assert!(!is_newer_version("2.0.0-beta.1", "2.0.0"));
    }

    #[test]
    fn manifest_parsing_reads_windows_asset() {
        let raw = r#"{
            "version": "2.0.1",
            "pub_date": "2026-12-11T08:00:00Z",
            "notes": "English notes",
            "notes_vi": "Ghi chú tiếng Việt",
            "platforms": {
                "windows-x86_64": {
                    "url": "https://github.com/demo/amd-plus/releases/download/v2.0.1/AMD%2B.exe",
                    "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                    "size": 1024,
                    "file_name": "AMD+.exe"
                }
            }
        }"#;
        let parsed = parse_manifest_json(raw).expect("manifest hợp lệ");
        assert_eq!(parsed.version, "2.0.1");
        assert_eq!(parsed.notes_vi, "Ghi chú tiếng Việt");
        let win = parsed.platforms.get("windows-x86_64").expect("có asset windows");
        assert_eq!(win.size, 1024);
    }

    #[test]
    fn sha256_helper_matches_expected_digest() {
        assert_eq!(
            sha256_hex(b"amd-plus"),
            "1e760a0ee1f79e5a6c765e3b8898d028a1f5bab3a3cd3901285ec60af5cf65b3"
        );
    }

    #[tokio::test]
    async fn unconfigured_repo_returns_gracefully_without_network() {
        let info = get_info();
        if !info.configured {
            let res = check_for_update(true).await.expect("không lỗi khi chưa gắn repo");
            assert_eq!(res.status, "unconfigured");
            assert!(!res.has_update);
        }
    }
}
