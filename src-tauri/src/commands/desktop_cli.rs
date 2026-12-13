use serde::{Deserialize, Serialize};

#[cfg(target_os = "macos")]
#[path = "desktop_cli/macos.rs"]
mod platform;
#[cfg(windows)]
#[path = "desktop_cli/windows.rs"]
mod platform;

#[cfg(any(target_os = "macos", windows))]
use std::{
    collections::HashMap,
    fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU8, Ordering},
        Arc, LazyLock, Mutex,
    },
    time::{Duration, Instant, SystemTime},
};

#[cfg(windows)]
const EMBEDDED_CLI_GZ: Option<&[u8]> =
    Some(include_bytes!("../../resources/embedded/amdpit-cli.exe.gz"));
#[cfg(windows)]
const EMBEDDED_CLI_MANIFEST_RAW: Option<&str> =
    Some(include_str!("../../resources/embedded/amdpit-cli.manifest.json"));

#[cfg(not(windows))]
const EMBEDDED_CLI_GZ: Option<&[u8]> = None;
#[cfg(not(windows))]
const EMBEDDED_CLI_MANIFEST_RAW: Option<&str> = None;

#[cfg(any(target_os = "macos", windows))]
const INSTALL_TIMEOUT: Duration = Duration::from_secs(120);
#[cfg(any(target_os = "macos", windows))]
const VERIFY_RUN_TIMEOUT: Duration = Duration::from_secs(10);

#[cfg(any(target_os = "macos", windows))]
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EmbeddedCliManifest {
    version: String,
    sha256: String,
    raw_bytes: u64,
    #[allow(dead_code)]
    compressed_bytes: u64,
}

#[cfg(any(target_os = "macos", windows))]
fn embedded_manifest() -> Option<EmbeddedCliManifest> {
    let raw = EMBEDDED_CLI_MANIFEST_RAW?;
    serde_json::from_str::<EmbeddedCliManifest>(raw).ok()
}

#[derive(Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CliStatus {
    supported: bool,
    bundled: bool,
    installed: bool,
    update_available: bool,
    on_path: Option<bool>,
    can_add_to_path: bool,
    host_ready: bool,
    install_path: Option<String>,
    shadowed_by: Option<String>,
    verification_command: Option<String>,
    skill_command: Option<String>,
    version: String,
    installed_version: Option<String>,
    archive_bytes: Option<u64>,
    job_id: Option<String>,
    phase: String,
    received_bytes: u64,
    total_bytes: Option<u64>,
    error: Option<String>,
}

#[cfg(any(target_os = "macos", windows))]
#[derive(Clone)]
struct CliJobState {
    job_id: String,
    phase: String,
    received_bytes: u64,
    total_bytes: Option<u64>,
    error: Option<String>,
    control: CliInstallControl,
}

#[cfg(any(target_os = "macos", windows))]
#[derive(Clone)]
struct CliInstallControl {
    /// 0 = running, 1 = cancelled, 2 = committing (no cancel)
    state: Arc<AtomicU8>,
    deadline: Instant,
    job_id: String,
}

#[cfg(any(target_os = "macos", windows))]
static CLI_JOB: LazyLock<Mutex<Option<CliJobState>>> = LazyLock::new(|| Mutex::new(None));

#[cfg(any(target_os = "macos", windows))]
fn is_busy_phase(phase: &str) -> bool {
    matches!(phase, "preparing" | "extracting" | "verifying" | "checking" | "installing")
}

#[cfg(any(target_os = "macos", windows))]
impl CliInstallControl {
    fn check(&self) -> Result<(), String> {
        if self.state.load(Ordering::Acquire) == 1 {
            return Err("CLI_INSTALL_CANCELLED".into());
        }
        if Instant::now() >= self.deadline {
            return Err("CLI_INSTALL_TIMEOUT".into());
        }
        Ok(())
    }

    fn update(&self, mutate: impl FnOnce(&mut CliJobState)) {
        if let Ok(mut guard) = CLI_JOB.lock() {
            if let Some(job) = guard.as_mut().filter(|j| j.job_id == self.job_id) {
                mutate(job);
            }
        }
    }

    fn phase(&self, next: &str) {
        self.update(|job| {
            if is_busy_phase(&job.phase) {
                job.phase = next.to_string();
            }
        });
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum McpConfigFormat {
    Codex,
    Json,
}

#[tauri::command(async)]
pub(crate) fn desktop_cli_mcp_config(format: McpConfigFormat) -> Result<String, String> {
    #[cfg(any(target_os = "macos", windows))]
    {
        let executable = CliPaths::resolve()?.installed;
        let environment = ["AMDPIT_TOOLS_PROFILE", "AMDPIT_TOOLS_DATA_DIR"]
            .into_iter()
            .filter_map(|key| {
                std::env::var(key)
                    .ok()
                    .filter(|value| !value.is_empty())
                    .map(|value| (key, value))
            })
            .collect();
        format_mcp_config(executable.to_string_lossy().as_ref(), format, environment)
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = format;
        Err("unsupported_platform".into())
    }
}

#[cfg(any(target_os = "macos", windows))]
fn format_mcp_config(
    command: &str,
    format: McpConfigFormat,
    environment: std::collections::BTreeMap<&str, String>,
) -> Result<String, String> {
    match format {
        McpConfigFormat::Codex => {
            let mut config = format!(
                "[mcp_servers.amdpit]\ncommand = {}\nargs = [\"mcp\"]\n",
                toml_edit::Value::from(command)
            );
            if !environment.is_empty() {
                config.push_str("\n[mcp_servers.amdpit.env]\n");
                for (key, value) in environment {
                    config.push_str(&format!("{key} = {}\n", toml_edit::Value::from(value)));
                }
            }
            Ok(config)
        }
        McpConfigFormat::Json => {
            let mut server = serde_json::json!({ "command": command, "args": ["mcp"] });
            if !environment.is_empty() {
                server["env"] = serde_json::json!(environment);
            }
            serde_json::to_string_pretty(
                &serde_json::json!({ "mcpServers": { "amdpit": server } }),
            )
            .map_err(|error| error.to_string())
        }
    }
}

#[tauri::command]
pub(crate) async fn desktop_cli_export_skill(app: tauri::AppHandle) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;

    const SKILL: &str = include_str!("../../../skills/amdpit-local/SKILL.md");
    tauri::async_runtime::spawn_blocking(move || {
        let Some(file) = app
            .dialog()
            .file()
            .set_file_name("SKILL.md")
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = file.into_path().map_err(|error| error.to_string())?;
        crate::modules::atomic_write::write_string_atomic(&path, SKILL)?;
        Ok(true)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(any(target_os = "macos", windows))]
const CLI_NAME: &str = if cfg!(windows) {
    "amdpit-cli.exe"
} else {
    "amdpit-cli"
};

#[cfg(any(target_os = "macos", windows))]
const BUNDLED_CLI_NAME: &str = if cfg!(windows) {
    "amdpit-cli-bundled.exe"
} else {
    "amdpit-cli-bundled"
};

#[tauri::command]
pub(crate) async fn desktop_cli_status() -> Result<CliStatus, String> {
    #[cfg(any(target_os = "macos", windows))]
    {
        let paths = CliPaths::resolve()?;
        let shell = platform::read_shell_path().await;
        tauri::async_runtime::spawn_blocking(move || paths.status(&shell))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    Ok(CliStatus::default())
}

#[tauri::command]
pub(crate) async fn desktop_cli_install() -> Result<CliStatus, String> {
    #[cfg(any(target_os = "macos", windows))]
    {
        let paths = CliPaths::resolve()?;
        if !paths.has_bundled_source() {
            return Err("CLI_INSTALL_NOT_BUNDLED".into());
        }

        let job_id = uuid::Uuid::new_v4().to_string();
        let total_bytes = paths.expected_raw_bytes();
        let control = CliInstallControl {
            state: Arc::new(AtomicU8::new(0)),
            deadline: Instant::now() + INSTALL_TIMEOUT,
            job_id: job_id.clone(),
        };

        {
            let mut guard = CLI_JOB.lock().map_err(|_| "CLI_INSTALL_IO".to_string())?;
            if guard.as_ref().is_some_and(|job| is_busy_phase(&job.phase)) {
                return Err("CLI_INSTALL_BUSY".into());
            }
            *guard = Some(CliJobState {
                job_id: job_id.clone(),
                phase: "extracting".into(),
                received_bytes: 0,
                total_bytes,
                error: None,
                control: control.clone(),
            });
        }

        let bg_paths = paths.clone();
        let bg_control = control.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let outcome = bg_paths.install_with_progress(Some(&bg_control));
            bg_control.update(|job| match outcome {
                Ok(()) => {
                    job.phase = "completed".into();
                    if let Some(total) = job.total_bytes {
                        job.received_bytes = total;
                    }
                    job.error = None;
                }
                Err(code) => {
                    job.phase = if code == "CLI_INSTALL_CANCELLED" {
                        "cancelled".into()
                    } else {
                        "failed".into()
                    };
                    job.error = Some(code);
                }
            });
        });

        desktop_cli_status().await
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    Err("unsupported_platform".into())
}

#[tauri::command]
pub(crate) async fn desktop_cli_install_cancel(job_id: Option<String>) -> Result<CliStatus, String> {
    #[cfg(any(target_os = "macos", windows))]
    {
        if let Ok(guard) = CLI_JOB.lock() {
            if let Some(job) = guard.as_ref().filter(|j| {
                is_busy_phase(&j.phase)
                    && (job_id.is_none() || job_id.as_deref() == Some(j.job_id.as_str()))
            }) {
                let _ = job
                    .control
                    .state
                    .compare_exchange(0, 1, Ordering::AcqRel, Ordering::Acquire);
            }
        }
        desktop_cli_status().await
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = job_id;
        Err("unsupported_platform".into())
    }
}

/// Gỡ `amdpit-cli` đã cài vào máy và gỡ thư mục của nó khỏi PATH người dùng (Windows).
#[tauri::command]
pub(crate) async fn desktop_cli_uninstall() -> Result<CliStatus, String> {
    #[cfg(any(target_os = "macos", windows))]
    {
        if let Ok(guard) = CLI_JOB.lock() {
            if guard.as_ref().is_some_and(|job| is_busy_phase(&job.phase)) {
                return Err("CLI_INSTALL_BUSY".into());
            }
        }
        let paths = CliPaths::resolve()?;
        let installed = paths.installed.clone();
        tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
            let directory = paths.directory().to_path_buf();
            if installed.is_file() {
                fs::remove_file(&installed)
                    .map_err(|e| format!("Không thể gỡ amdpit-cli (có thể đang chạy): {e}"))?;
            }
            invalidate_file_sha256_cache(Some(&installed));
            crate::modules::mcp_bridge_installer::invalidate_overview_cache();
            platform::remove_from_path(&directory)
                .map_err(|e| format!("Gỡ amdpit-cli khỏi PATH thất bại: {e}"))?;
            // Chỉ xóa thư mục khi đã trống.
            let _ = fs::remove_dir(&directory);
            Ok(())
        })
        .await
        .map_err(|e| e.to_string())??;
        if let Ok(mut guard) = CLI_JOB.lock() {
            *guard = None;
        }
        crate::modules::activity_log::record(
            crate::modules::activity_log::ActivityRecord::new("install", "Gỡ cài đặt amdpit-cli (Desktop CLI)", "success")
                .platform("desktop_cli"),
        );
        desktop_cli_status().await
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    Err("unsupported_platform".into())
}

/// Resolve the installed `amdpit-cli` path, automatically extracting or upgrading
/// from the binary embedded inside `AMD+.exe` whenever `auto_install` is true.
pub(crate) fn ensure_installed_cli_path(auto_install: bool) -> Result<(PathBuf, bool), String> {
    #[cfg(any(target_os = "macos", windows))]
    {
        let paths = CliPaths::resolve()?;
        let mut installed = platform::is_executable(&paths.installed);
        let needs_sync = !installed
            || (paths.has_bundled_source() && !paths.matches_expected().unwrap_or(false));
        if needs_sync && auto_install && paths.has_bundled_source() {
            paths.install_with_progress(None)?;
            installed = platform::is_executable(&paths.installed);
        }
        Ok((paths.installed, installed))
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = auto_install;
        Err("unsupported_platform".into())
    }
}

#[tauri::command]
pub(crate) async fn desktop_cli_add_to_path() -> Result<CliStatus, String> {
    #[cfg(any(target_os = "macos", windows))]
    {
        let paths = CliPaths::resolve()?;
        let shell = platform::read_shell_path().await;
        tauri::async_runtime::spawn_blocking(move || {
            if !platform::is_executable(&paths.installed) {
                return Err(io::Error::new(io::ErrorKind::NotFound, "amdpit-cli"));
            }
            shell.add_to_path(paths.directory())
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
        desktop_cli_status().await
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    Err("unsupported_platform".into())
}

#[cfg(any(target_os = "macos", windows))]
#[derive(Clone)]
struct CliPaths {
    bundled: Option<PathBuf>,
    installed: PathBuf,
    use_embedded: bool,
}

#[cfg(any(target_os = "macos", windows))]
impl CliPaths {
    fn resolve() -> Result<Self, String> {
        let directory = platform::install_dir().ok_or("cli_install_directory_unavailable")?;
        let use_embedded = EMBEDDED_CLI_GZ.is_some() && embedded_manifest().is_some();
        let bundled = if tauri::is_dev() {
            None
        } else {
            std::env::current_exe()
                .ok()
                .map(|exe| exe.with_file_name(BUNDLED_CLI_NAME))
                .filter(|path| platform::is_executable(path))
        };
        Ok(Self {
            bundled,
            installed: directory.join(CLI_NAME),
            use_embedded,
        })
    }

    fn has_bundled_source(&self) -> bool {
        (self.use_embedded && EMBEDDED_CLI_GZ.is_some() && embedded_manifest().is_some())
            || self
                .bundled
                .as_deref()
                .is_some_and(platform::is_executable)
    }

    fn expected_raw_bytes(&self) -> Option<u64> {
        if self.use_embedded {
            if let Some(mf) = embedded_manifest() {
                return Some(mf.raw_bytes);
            }
        }
        self.bundled
            .as_deref()
            .and_then(|p| fs::metadata(p).ok().map(|m| m.len()))
    }

    fn directory(&self) -> &Path {
        self.installed
            .parent()
            .expect("CLI path has an installation directory")
    }

    fn matches_expected(&self) -> io::Result<bool> {
        if !platform::is_executable(&self.installed) {
            return Ok(false);
        }
        if self.use_embedded {
            if let Some(mf) = embedded_manifest() {
                let meta = fs::metadata(&self.installed)?;
                if meta.len() != mf.raw_bytes {
                    return Ok(false);
                }
                let actual = file_sha256_hex(&self.installed)?;
                return Ok(actual.eq_ignore_ascii_case(&mf.sha256));
            }
        }
        if let Some(source) = self.bundled.as_deref().filter(|p| platform::is_executable(p)) {
            return same_binary(source, &self.installed);
        }
        Ok(true)
    }

    fn status(&self, shell: &platform::ShellPath) -> Result<CliStatus, String> {
        let bundled = self.has_bundled_source();
        let installed = platform::is_executable(&self.installed);
        let matches = if installed && bundled {
            self.matches_expected().map_err(|e| e.to_string())?
        } else {
            false
        };
        let update_available = installed && bundled && !matches;
        let resolved = shell.first_cli();
        let (on_path, shadowed_by) = match resolved {
            Some(path) if platform::same_path(&path, &self.installed) => (Some(true), None),
            Some(path) => (Some(false), Some(path.to_string_lossy().into_owned())),
            None => (shell.known().then_some(false), None),
        };
        let verification_command = installed.then(|| {
            let command = if on_path == Some(true) {
                "amdpit-cli".into()
            } else {
                platform::quote_command(&self.installed)
            };
            format!("{command} doctor --json")
        });
        let skill_command =
            installed.then(|| format!("{} skill", platform::quote_command(&self.installed)));

        let version = embedded_manifest()
            .map(|m| m.version)
            .unwrap_or_else(|| env!("CARGO_PKG_VERSION").to_string());
        let installed_version = installed.then(|| {
            if update_available {
                "outdated".to_string()
            } else {
                version.clone()
            }
        });
        let archive_bytes = self.expected_raw_bytes();

        let (job_id, phase, received_bytes, total_bytes, error) = CLI_JOB
            .lock()
            .ok()
            .and_then(|g| g.clone())
            .map(|j| (Some(j.job_id), j.phase, j.received_bytes, j.total_bytes, j.error))
            .unwrap_or_else(|| (None, "idle".into(), 0, archive_bytes, None));

        Ok(CliStatus {
            supported: true,
            bundled,
            installed,
            update_available,
            on_path,
            can_add_to_path: shell.can_add_to_path(),
            host_ready: host_ready(),
            install_path: Some(self.installed.to_string_lossy().into_owned()),
            shadowed_by,
            verification_command,
            skill_command,
            version,
            installed_version,
            archive_bytes,
            job_id,
            phase,
            received_bytes,
            total_bytes,
            error,
        })
    }

    #[allow(dead_code)]
    fn install(&self) -> io::Result<()> {
        self.install_with_progress(None)
            .map_err(|err| io::Error::other(err))
    }

    fn install_with_progress(&self, control: Option<&CliInstallControl>) -> Result<(), String> {
        if let Some(ctrl) = control {
            ctrl.check()?;
        }
        fs::create_dir_all(self.directory()).map_err(|_| "CLI_INSTALL_IO".to_string())?;
        let lock = fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(false)
            .open(self.directory().join(".install.lock"))
            .map_err(|_| "CLI_INSTALL_IO".to_string())?;
        fs2::FileExt::try_lock_exclusive(&lock).map_err(|_| "CLI_INSTALL_BUSY".to_string())?;

        match fs::symlink_metadata(&self.installed) {
            Ok(metadata) if !metadata.is_file() => {
                return Err("CLI_INSTALL_CONFLICT".into());
            }
            Ok(_) if self.matches_expected().unwrap_or(false) => {
                if let Some(ctrl) = control {
                    ctrl.phase("installing");
                }
                return Ok(());
            }
            Ok(_) => {}
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(_) => return Err("CLI_INSTALL_IO".into()),
        }

        let mut temporary =
            tempfile::Builder::new()
                .prefix(".amdpit-cli-staging-")
                .suffix(if cfg!(windows) { ".exe" } else { "" })
                .tempfile_in(self.directory())
                .map_err(|_| "CLI_INSTALL_IO".to_string())?;

        if self.use_embedded {
            let gz_bytes = EMBEDDED_CLI_GZ.ok_or_else(|| "CLI_INSTALL_NOT_BUNDLED".to_string())?;
            let manifest = embedded_manifest().ok_or_else(|| "CLI_INSTALL_NOT_BUNDLED".to_string())?;
            if let Some(ctrl) = control {
                ctrl.phase("extracting");
                ctrl.update(|j| {
                    j.total_bytes = Some(manifest.raw_bytes);
                    j.received_bytes = 0;
                });
            }
            let actual_sha = extract_gzip_and_hash(gz_bytes, temporary.as_file_mut(), control)?;
            if let Some(ctrl) = control {
                ctrl.check()?;
                ctrl.phase("verifying");
            }
            if !actual_sha.eq_ignore_ascii_case(&manifest.sha256) {
                return Err("CLI_INSTALL_CHECKSUM".into());
            }
        } else {
            let source = self
                .bundled
                .as_deref()
                .filter(|path| platform::is_executable(path))
                .ok_or_else(|| "CLI_INSTALL_NOT_BUNDLED".to_string())?;
            if let Some(ctrl) = control {
                ctrl.phase("extracting");
            }
            let mut reader = fs::File::open(source).map_err(|_| "CLI_INSTALL_IO".to_string())?;
            let total = reader.metadata().ok().map(|m| m.len());
            if let Some(ctrl) = control {
                ctrl.update(|j| {
                    j.total_bytes = total;
                    j.received_bytes = 0;
                });
            }
            let mut buf = [0u8; 64 * 1024];
            let mut copied = 0u64;
            loop {
                if let Some(ctrl) = control {
                    ctrl.check()?;
                }
                let n = reader.read(&mut buf).map_err(|_| "CLI_INSTALL_IO".to_string())?;
                if n == 0 {
                    break;
                }
                temporary
                    .as_file_mut()
                    .write_all(&buf[..n])
                    .map_err(|_| "CLI_INSTALL_IO".to_string())?;
                copied += n as u64;
                if let Some(ctrl) = control {
                    ctrl.update(|j| j.received_bytes = copied);
                }
            }
        }

        temporary
            .as_file()
            .sync_all()
            .map_err(|_| "CLI_INSTALL_IO".to_string())?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(temporary.path(), fs::Permissions::from_mode(0o755));
        }

        if self.use_embedded {
            if let Some(ctrl) = control {
                ctrl.check()?;
                ctrl.phase("checking");
            }
            // Release write handle before launching on Windows (ERROR_SHARING_VIOLATION guard)
            let staged_path = temporary.into_temp_path();
            verify_staged_cli_binary(&staged_path)?;
            if let Some(ctrl) = control {
                ctrl.check()?;
                ctrl.state
                    .compare_exchange(0, 2, Ordering::AcqRel, Ordering::Acquire)
                    .map_err(|_| "CLI_INSTALL_CANCELLED".to_string())?;
                ctrl.phase("installing");
            }
            persist_with_retry(staged_path, &self.installed)?;
        } else {
            if let Some(ctrl) = control {
                ctrl.check()?;
                ctrl.state
                    .compare_exchange(0, 2, Ordering::AcqRel, Ordering::Acquire)
                    .map_err(|_| "CLI_INSTALL_CANCELLED".to_string())?;
                ctrl.phase("installing");
            }
            temporary
                .persist(&self.installed)
                .map_err(|_| "CLI_INSTALL_IO".to_string())?;
        }
        invalidate_file_sha256_cache(Some(&self.installed));
        crate::modules::mcp_bridge_installer::invalidate_overview_cache();
        Ok(())
    }
}

#[cfg(any(target_os = "macos", windows))]
fn extract_gzip_and_hash(
    gz_bytes: &[u8],
    dest: &mut fs::File,
    control: Option<&CliInstallControl>,
) -> Result<String, String> {
    use flate2::read::GzDecoder;
    use sha2::{Digest, Sha256};

    let mut decoder = GzDecoder::new(gz_bytes);
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    let mut written = 0u64;
    loop {
        if let Some(ctrl) = control {
            ctrl.check()?;
        }
        let n = decoder
            .read(&mut buf)
            .map_err(|_| "CLI_INSTALL_ARCHIVE".to_string())?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        dest.write_all(&buf[..n])
            .map_err(|_| "CLI_INSTALL_IO".to_string())?;
        written += n as u64;
        if let Some(ctrl) = control {
            ctrl.update(|j| j.received_bytes = written);
        }
    }
    Ok(format!("{:x}", hasher.finalize()))
}

#[cfg(any(target_os = "macos", windows))]
fn verify_staged_cli_binary(path: &Path) -> Result<(), String> {
    let mut cmd = std::process::Command::new(path);
    cmd.arg("--version")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let mut child = cmd
        .spawn()
        .map_err(|_| "CLI_INSTALL_START_FAILED".to_string())?;
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                if status.success() {
                    return Ok(());
                }
                return Err("CLI_INSTALL_START_FAILED".into());
            }
            Ok(None) => {
                if started.elapsed() >= VERIFY_RUN_TIMEOUT {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err("CLI_INSTALL_TIMEOUT".into());
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(_) => return Err("CLI_INSTALL_START_FAILED".into()),
        }
    }
}

#[cfg(any(target_os = "macos", windows))]
fn persist_with_retry(mut staged: tempfile::TempPath, target: &Path) -> Result<(), String> {
    let mut delay = Duration::from_millis(60);
    for attempt in 1..=10 {
        match staged.persist(target) {
            Ok(()) => return Ok(()),
            Err(err) => {
                let transient = err.error.kind() == io::ErrorKind::PermissionDenied
                    || matches!(err.error.raw_os_error(), Some(5) | Some(32));
                staged = err.path;

                // On Windows, a running MCP `amdpit-cli.exe` locks overwrite/unlink,
                // but Win32 allows atomically renaming the running binary out of the way.
                #[cfg(windows)]
                if transient && target.is_file() {
                    let backup = target.with_extension("old.exe");
                    let _ = fs::remove_file(&backup);
                    let moved = fs::rename(target, &backup).is_ok() || {
                        let ts = std::time::SystemTime::now()
                            .duration_since(std::time::UNIX_EPOCH)
                            .map(|d| d.as_millis())
                            .unwrap_or(0);
                        let unique_backup = target.with_extension(format!("old-{ts}.exe"));
                        fs::rename(target, &unique_backup).is_ok()
                    };
                    if moved {
                        match staged.persist(target) {
                            Ok(()) => return Ok(()),
                            Err(e2) => staged = e2.path,
                        }
                    }
                }

                if attempt == 10 || !transient {
                    return Err("CLI_INSTALL_IO".into());
                }
                std::thread::sleep(delay);
                delay = (delay * 2).min(Duration::from_millis(400));
            }
        }
    }
    Err("CLI_INSTALL_IO".into())
}

#[cfg(any(target_os = "macos", windows))]
#[derive(Debug, Clone)]
struct FileSha256CacheEntry {
    len: u64,
    mtime: SystemTime,
    sha256: String,
}

#[cfg(any(target_os = "macos", windows))]
impl FileSha256CacheEntry {
    fn matches(&self, len: u64, mtime: SystemTime) -> bool {
        let Self {
            len: cached_len,
            mtime: cached_mtime,
            sha256: _,
        } = self;
        *cached_len == len && *cached_mtime == mtime
    }
}

#[cfg(any(target_os = "macos", windows))]
const FILE_SHA256_CACHE_MAX_ENTRIES: usize = 16;

#[cfg(any(target_os = "macos", windows))]
static FILE_SHA256_CACHE: LazyLock<Mutex<HashMap<PathBuf, FileSha256CacheEntry>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

#[cfg(any(target_os = "macos", windows))]
pub(crate) fn invalidate_file_sha256_cache(path: Option<&Path>) {
    if let Ok(mut guard) = FILE_SHA256_CACHE.lock() {
        match path {
            Some(target) => {
                guard.remove(target);
            }
            None => guard.clear(),
        }
    }
}

#[cfg(any(target_os = "macos", windows))]
fn file_sha256_hex(path: &Path) -> io::Result<String> {
    use sha2::{Digest, Sha256};

    let meta = fs::metadata(path)?;
    let len = meta.len();
    let mtime = meta.modified().ok();

    if let Some(mt) = mtime {
        if let Ok(guard) = FILE_SHA256_CACHE.lock() {
            if let Some(entry) = guard.get(path) {
                if entry.matches(len, mt) {
                    return Ok(entry.sha256.clone());
                }
            }
        }
    }

    let mut file = fs::File::open(path)?;
    let mut hasher = Sha256::new();
    io::copy(&mut file, &mut hasher)?;
    let digest = format!("{:x}", hasher.finalize());

    if let Some(mt) = mtime {
        if let Ok(mut guard) = FILE_SHA256_CACHE.lock() {
            if guard.len() >= FILE_SHA256_CACHE_MAX_ENTRIES && !guard.contains_key(path) {
                guard.clear();
            }
            guard.insert(
                path.to_path_buf(),
                FileSha256CacheEntry {
                    len,
                    mtime: mt,
                    sha256: digest.clone(),
                },
            );
        }
    }

    Ok(digest)
}

#[cfg(any(target_os = "macos", windows))]
fn same_binary(first: &Path, second: &Path) -> io::Result<bool> {
    if fs::metadata(first)?.len() != fs::metadata(second)?.len() {
        return Ok(false);
    }
    Ok(file_sha256_hex(first)? == file_sha256_hex(second)?)
}

#[cfg(any(target_os = "macos", windows))]
fn host_ready() -> bool {
    use crate::modules::{automation_protocol, config};

    let Some(port) = config::get_actual_port() else {
        return false;
    };
    config::get_server_status_path()
        .ok()
        .and_then(|path| fs::File::open(path).ok())
        .and_then(|file| {
            serde_json::from_reader::<_, config::ServerStatus>(io::Read::take(file, 16 * 1024)).ok()
        })
        .is_some_and(|status| {
            status.pid == std::process::id()
                && status.ws_port == port
                && status.automation_version == automation_protocol::VERSION
                && !status.auth_token.is_empty()
        })
}

#[cfg(all(test, any(target_os = "macos", windows)))]
mod tests {
    use super::*;

    #[test]
    fn mcp_config_preserves_paths_and_the_desktop_profile_in_both_formats() {
        let command = r"C:\Users\Example User\Amdpit Tools\bin\amdpit-cli.exe";
        let directory = r"D:\Amdpit Data\Work";
        let environment = std::collections::BTreeMap::from([
            ("AMDPIT_TOOLS_PROFILE", "dev".to_owned()),
            ("AMDPIT_TOOLS_DATA_DIR", directory.to_owned()),
        ]);

        let codex =
            format_mcp_config(command, McpConfigFormat::Codex, environment.clone()).unwrap();
        let codex: toml_edit::Document = codex.parse().unwrap();
        let server = &codex["mcp_servers"]["amdpit"];
        assert_eq!(server["command"].as_str(), Some(command));
        assert_eq!(
            server["args"].as_array().unwrap().get(0).unwrap().as_str(),
            Some("mcp")
        );
        assert_eq!(
            server["env"]["AMDPIT_TOOLS_DATA_DIR"].as_str(),
            Some(directory)
        );

        let json = format_mcp_config(command, McpConfigFormat::Json, environment).unwrap();
        let json: serde_json::Value = serde_json::from_str(&json).unwrap();
        let server = &json["mcpServers"]["amdpit"];
        assert_eq!(server["command"], command);
        assert_eq!(server["args"][0], "mcp");
        assert_eq!(server["env"]["AMDPIT_TOOLS_PROFILE"], "dev");
        assert_eq!(server["env"]["AMDPIT_TOOLS_DATA_DIR"], directory);
    }

    fn write_binary(path: &Path, content: &[u8]) {
        fs::write(path, content).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
        }
    }

    #[test]
    fn installs_and_updates_the_user_copy_with_a_valid_executable() {
        let directory = tempfile::tempdir().unwrap();
        let bundled = directory.path().join(BUNDLED_CLI_NAME);
        let paths = CliPaths {
            installed: directory.path().join("bin").join(CLI_NAME),
            bundled: Some(bundled.clone()),
            use_embedded: false,
        };
        assert!(paths.install().is_err());
        write_binary(&bundled, b"old");
        paths.install().unwrap();
        paths.install().unwrap();
        assert!(platform::is_executable(&paths.installed));
        assert!(same_binary(&bundled, &paths.installed).unwrap());

        write_binary(&bundled, b"new");
        assert!(!same_binary(&bundled, &paths.installed).unwrap());
        paths.install().unwrap();
        assert!(platform::is_executable(&paths.installed));
        assert_eq!(fs::read(&paths.installed).unwrap(), b"new");
    }

    #[test]
    fn extracts_gzip_payload_and_matches_sha256() {
        use flate2::write::GzEncoder;
        use flate2::Compression;
        use sha2::{Digest, Sha256};

        let payload = b"amdpit-cli-embedded-test-payload-v1.0.0";
        let expected_sha = format!("{:x}", Sha256::digest(payload));
        let mut encoder = GzEncoder::new(Vec::new(), Compression::best());
        encoder.write_all(payload).unwrap();
        let gz = encoder.finish().unwrap();

        let dir = tempfile::tempdir().unwrap();
        let out_path = dir.path().join("extracted.bin");
        let mut out_file = fs::File::create(&out_path).unwrap();
        let actual_sha = extract_gzip_and_hash(&gz, &mut out_file, None).unwrap();
        assert_eq!(actual_sha, expected_sha);
        assert_eq!(fs::read(&out_path).unwrap(), payload);
    }

    #[cfg(unix)]
    #[test]
    fn leaves_a_foreign_symbolic_link_and_its_target_intact() {
        let directory = tempfile::tempdir().unwrap();
        let bundled = directory.path().join(BUNDLED_CLI_NAME);
        let foreign = directory.path().join("foreign");
        let paths = CliPaths {
            installed: directory.path().join(CLI_NAME),
            bundled: Some(bundled.clone()),
            use_embedded: false,
        };
        write_binary(&bundled, b"bundled");
        write_binary(&foreign, b"foreign");
        std::os::unix::fs::symlink(&foreign, &paths.installed).unwrap();

        assert!(paths.install().is_err());
        assert_eq!(fs::read_link(&paths.installed).unwrap(), foreign);
        assert_eq!(fs::read(&foreign).unwrap(), b"foreign");
    }

    #[test]
    fn file_sha256_cache_hits_on_unchanged_and_misses_on_change_or_invalidate() {
        use sha2::{Digest, Sha256};

        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("amdpit-cli-cache-test.bin");
        let payload_v1 = b"cli-binary-v1";
        fs::write(&path, payload_v1).unwrap();
        invalidate_file_sha256_cache(Some(&path));

        let h1 = file_sha256_hex(&path).unwrap();
        assert_eq!(h1, format!("{:x}", Sha256::digest(payload_v1)));

        // Inject sentinel digest under identical (len, mtime) to verify cache hit avoids re-hashing.
        {
            let mut guard = FILE_SHA256_CACHE.lock().unwrap();
            let entry = guard.get_mut(&path).expect("entry cached");
            entry.sha256 = "cached-sentinel".to_string();
        }
        assert_eq!(file_sha256_hex(&path).unwrap(), "cached-sentinel");

        // Changing length must invalidate cache automatically.
        let payload_v2 = b"cli-binary-v2-longer";
        fs::write(&path, payload_v2).unwrap();
        let h2 = file_sha256_hex(&path).unwrap();
        assert_eq!(h2, format!("{:x}", Sha256::digest(payload_v2)));

        // Explicit invalidate must remove entry and recompute.
        {
            let mut guard = FILE_SHA256_CACHE.lock().unwrap();
            guard.get_mut(&path).expect("entry cached").sha256 = "stale-sentinel".to_string();
        }
        invalidate_file_sha256_cache(Some(&path));
        assert_eq!(file_sha256_hex(&path).unwrap(), h2);
        invalidate_file_sha256_cache(Some(&path));
    }
}
