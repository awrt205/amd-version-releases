//! Isolated Sandbox Data Runner (with Win32 JobObject tree kill) & SSRF-Safe Web Fetcher.

use std::io::Read;
use std::net::ToSocketAddrs;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use url::Url;

use super::compressors::{compress_terminal_logs, json_shape_digest, truncate_utf8};
use super::constants::{
    EXEC_PREVIEW_BYTES, FETCH_CACHE_TTL_SECS, FETCH_MAX_BYTES, FETCH_MAX_REDIRECTS,
    INTENT_EXTERNALIZE_BYTES, OUTPUT_CAP_BYTES, PRELOAD_STRIP_ENV_VARS, SANDBOX_HARD_CAP_BYTES,
};
use super::store::{is_blocked_ssrf_ip, ContextStore};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SandboxRunResult {
    pub exit_code: i32,
    pub duration_ms: u64,
    pub raw_bytes: usize,
    pub returned_bytes: usize,
    pub externalized: bool,
    pub handle: Option<String>,
    pub output: String,
}

fn pick_runtime_command(language: &str, code: &str) -> Result<(String, Vec<String>), String> {
    match language.trim().to_ascii_lowercase().as_str() {
        "powershell" | "pwsh" | "ps1" => Ok((
            "powershell.exe".to_string(),
            vec![
                "-NoProfile".to_string(),
                "-NonInteractive".to_string(),
                "-Command".to_string(),
                code.to_string(),
            ],
        )),
        "shell" | "sh" | "bash" => {
            #[cfg(windows)]
            {
                Ok((
                    "cmd.exe".to_string(),
                    vec!["/C".to_string(), code.to_string()],
                ))
            }
            #[cfg(not(windows))]
            {
                Ok((
                    "sh".to_string(),
                    vec!["-c".to_string(), code.to_string()],
                ))
            }
        }
        "python" | "py" => Ok((
            "python".to_string(),
            vec!["-c".to_string(), code.to_string()],
        )),
        "javascript" | "js" | "node" => Ok((
            "node".to_string(),
            vec!["-e".to_string(), code.to_string()],
        )),
        other => Err(format!(
            "Unsupported sandbox language `{other}` (use powershell, shell, python, javascript)."
        )),
    }
}

#[cfg(windows)]
struct WinJobGuard {
    handle: windows::Win32::Foundation::HANDLE,
}

#[cfg(windows)]
impl WinJobGuard {
    fn create_and_assign(child_pid: u32) -> Option<Self> {
        use windows::Win32::System::JobObjects::{
            AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
            SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        };
        use windows::Win32::System::Threading::{OpenProcess, PROCESS_SET_QUOTA, PROCESS_TERMINATE};
        unsafe {
            let job = CreateJobObjectW(None, None).ok()?;
            let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let _ = SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const std::ffi::c_void,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            if let Ok(proc_handle) =
                OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, false, child_pid)
            {
                let _ = AssignProcessToJobObject(job, proc_handle);
                let _ = windows::Win32::Foundation::CloseHandle(proc_handle);
            }
            Some(Self { handle: job })
        }
    }
}

#[cfg(windows)]
impl Drop for WinJobGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = windows::Win32::Foundation::CloseHandle(self.handle);
        }
    }
}

/// Runs a data-filtering command/script in an isolated subprocess (no console window, stripped preload env,
/// Win32 JobObject tree cleanup, 100 MB stream cap) and auto-externalizes large output into SQLite FTS5.
pub fn run_data_sandbox(
    store: &mut ContextStore,
    workspace_root: &Path,
    language: &str,
    code: &str,
    file_env: Option<&Path>,
    intent: Option<&str>,
    timeout_secs: u64,
    session_id: &str,
    git_branch: &str,
    task_id: &str,
) -> Result<SandboxRunResult, String> {
    let (bin, args) = pick_runtime_command(language, code)?;
    let mut cmd = Command::new(&bin);
    cmd.current_dir(workspace_root)
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("PYTHONUTF8", "1")
        .env("NO_COLOR", "1")
        .env("FORCE_COLOR", "0");

    for var in PRELOAD_STRIP_ENV_VARS {
        cmd.env_remove(var);
    }
    if let Some(f) = file_env {
        cmd.env("CTX_FILE", f);
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }

    let started = Instant::now();
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed spawning sandbox `{bin}`: {e}"))?;

    #[cfg(windows)]
    let _job = WinJobGuard::create_and_assign(child.id());

    let mut stdout_pipe = child.stdout.take();
    let mut stderr_pipe = child.stderr.take();
    let deadline = started + Duration::from_secs(timeout_secs.clamp(2, 120));

    let out_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(ref mut p) = stdout_pipe {
            let mut limited = p.take(SANDBOX_HARD_CAP_BYTES as u64);
            let _ = limited.read_to_end(&mut buf);
        }
        buf
    });
    let err_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(ref mut p) = stderr_pipe {
            let mut limited = p.take((SANDBOX_HARD_CAP_BYTES / 4) as u64);
            let _ = limited.read_to_end(&mut buf);
        }
        buf
    });

    let exit_code = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.code().unwrap_or(-1),
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    break 124;
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            Err(_) => break -1,
        }
    };

    let stdout_bytes = out_handle.join().unwrap_or_default();
    let stderr_bytes = err_handle.join().unwrap_or_default();
    let duration_ms = started.elapsed().as_millis() as u64;

    let mut combined = String::from_utf8_lossy(&stdout_bytes).into_owned();
    if !stderr_bytes.is_empty() {
        if !combined.is_empty() {
            combined.push_str("\n--- stderr ---\n");
        }
        combined.push_str(&String::from_utf8_lossy(&stderr_bytes));
    }

    let raw_bytes = combined.len();
    let externalize_threshold = if intent.is_some_and(|s| !s.trim().is_empty()) {
        INTENT_EXTERNALIZE_BYTES
    } else {
        OUTPUT_CAP_BYTES
    };

    if raw_bytes <= externalize_threshold {
        let _ = store.record_event(
            session_id,
            git_branch,
            task_id,
            "cmd",
            &format!("sandbox({language}) exit={exit_code} ({raw_bytes} B)"),
            truncate_utf8(&combined, 500),
            raw_bytes as u64,
            raw_bytes as u64,
            "",
            "",
        );
        return Ok(SandboxRunResult {
            exit_code,
            duration_ms,
            raw_bytes,
            returned_bytes: raw_bytes,
            externalized: false,
            handle: None,
            output: combined,
        });
    }

    // NO-LOSSY-CUT: index full raw output into SQLite FTS5 & return smart digest + handle
    let label = format!("sandbox:{language}:exit{exit_code}");
    let summary = store.index_content(
        &label,
        "sandbox",
        file_env.and_then(|p| p.to_str()),
        &combined,
        session_id,
        git_branch,
        task_id,
    )?;

    let digest = json_shape_digest(&combined, EXEC_PREVIEW_BYTES)
        .unwrap_or_else(|| compress_terminal_logs(&combined, EXEC_PREVIEW_BYTES));

    let formatted = format!(
        "{digest}\n\n[NO-LOSSY-CUT: {raw_bytes} B indexed as `{}` ({} chunks). Call `ctx_search(queries:[\"...\"], source:\"{}\")` or `queries:[\"\"]` to read sequentially.]",
        summary.handle, summary.chunk_count, summary.handle
    );
    let returned_bytes = formatted.len();

    let _ = store.record_event(
        session_id,
        git_branch,
        task_id,
        "index",
        &format!("sandbox({language}) -> {} ({raw_bytes} B -> {returned_bytes} B)", summary.handle),
        "",
        raw_bytes as u64,
        returned_bytes as u64,
        "",
        "",
    );

    Ok(SandboxRunResult {
        exit_code,
        duration_ms,
        raw_bytes,
        returned_bytes,
        externalized: true,
        handle: Some(summary.handle),
        output: formatted,
    })
}

/// Validates every redirect hop against SSRF (blocks loopback/private/IMDS, allows Mihomo Fake-IP `198.18.0.0/15`).
fn validate_url_ssrf(url: &Url) -> Result<(), String> {
    if !matches!(url.scheme(), "http" | "https") {
        return Err(format!("Blocked non-HTTP scheme `{}`", url.scheme()));
    }
    let host = url
        .host_str()
        .ok_or_else(|| "URL is missing a valid host".to_string())?;
    let lower = host.to_ascii_lowercase();
    if lower == "localhost" || lower.ends_with(".localhost") || lower.ends_with(".local") {
        return Err(format!("Blocked local hostname `{host}`"));
    }
    let port = url.port_or_known_default().unwrap_or(80);
    let addrs = (host, port)
        .to_socket_addrs()
        .map_err(|e| format!("DNS resolution failed for `{host}`: {e}"))?;
    let mut saw_any = false;
    for addr in addrs {
        saw_any = true;
        if is_blocked_ssrf_ip(addr.ip()) {
            return Err(format!("SSRF guard blocked private/internal IP {}", addr.ip()));
        }
    }
    if !saw_any {
        return Err(format!("No DNS records resolved for `{host}`"));
    }
    Ok(())
}

/// Converts HTML to clean readable text/Markdown without heavy DOM dependencies.
pub fn html_to_clean_markdown(html: &str) -> String {
    let mut out = String::with_capacity(html.len() / 2);
    let bytes = html.as_bytes();
    let mut i = 0;
    let mut skip_tag: Option<&'static str> = None;

    while i < bytes.len() {
        if bytes[i] == b'<' {
            let start = i;
            while i < bytes.len() && bytes[i] != b'>' {
                i += 1;
            }
            if i < bytes.len() {
                i += 1;
            }
            let tag_raw = &html[start..i];
            let tag_lower = tag_raw.to_ascii_lowercase();

            if let Some(sk) = skip_tag {
                if tag_lower.starts_with(&format!("</{sk}")) {
                    skip_tag = None;
                }
                continue;
            }

            if tag_lower.starts_with("<script") {
                skip_tag = Some("script");
            } else if tag_lower.starts_with("<style") {
                skip_tag = Some("style");
            } else if tag_lower.starts_with("<nav") {
                skip_tag = Some("nav");
            } else if tag_lower.starts_with("<svg") {
                skip_tag = Some("svg");
            } else if tag_lower.starts_with("<h1") {
                out.push_str("\n# ");
            } else if tag_lower.starts_with("<h2") {
                out.push_str("\n## ");
            } else if tag_lower.starts_with("<h3") {
                out.push_str("\n### ");
            } else if tag_lower.starts_with("<li") {
                out.push_str("\n- ");
            } else if tag_lower.starts_with("<pre") {
                out.push_str("\n```\n");
            } else if tag_lower.starts_with("</pre") {
                out.push_str("\n```\n");
            } else if tag_lower.starts_with("<p")
                || tag_lower.starts_with("<br")
                || tag_lower.starts_with("<div")
                || tag_lower.starts_with("</p")
                || tag_lower.starts_with("</h")
            {
                out.push('\n');
            }
            continue;
        }
        if skip_tag.is_some() {
            i += 1;
            continue;
        }
        let ch_start = i;
        while i < bytes.len() && bytes[i] != b'<' {
            i += 1;
        }
        let segment = &html[ch_start..i];
        let decoded = segment
            .replace("&amp;", "&")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&#39;", "'")
            .replace("&nbsp;", " ");
        out.push_str(&decoded);
    }

    // Collapse excessive blank lines
    let mut cleaned = String::with_capacity(out.len());
    let mut blank_run = 0usize;
    for line in out.lines() {
        let t = line.trim();
        if t.is_empty() {
            blank_run += 1;
            if blank_run <= 1 && !cleaned.is_empty() {
                cleaned.push('\n');
            }
        } else {
            blank_run = 0;
            cleaned.push_str(t);
            cleaned.push('\n');
        }
    }
    cleaned
}

/// Fetches a URL with per-hop SSRF validation, 24h SQLite cache, and HTML -> Markdown conversion.
/// Opens SQLite briefly before and after async I/O so the future remains strictly `Send`.
pub async fn safe_fetch_markdown(
    db_path: &Path,
    raw_url: &str,
    force_refresh: bool,
) -> Result<(String, bool), String> {
    if !force_refresh {
        if let Ok(store) = ContextStore::open(db_path, false) {
            if let Some(cached) = store.get_cached_fetch(raw_url, FETCH_CACHE_TTL_SECS) {
                return Ok((cached, true));
            }
        }
    }

    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(20))
        .user_agent("AMD+ContextEngine/2.0")
        .build()
        .map_err(|e| format!("Failed creating HTTP client: {e}"))?;

    let mut current = Url::parse(raw_url).map_err(|e| format!("Invalid URL `{raw_url}`: {e}"))?;
    let mut hops = 0usize;

    let resp = loop {
        validate_url_ssrf(&current)?;
        let res = client
            .get(current.clone())
            .send()
            .await
            .map_err(|e| format!("HTTP fetch failed for `{current}`: {e}"))?;
        if res.status().is_redirection() {
            hops += 1;
            if hops > FETCH_MAX_REDIRECTS {
                return Err(format!("Too many redirects (>{FETCH_MAX_REDIRECTS})"));
            }
            let loc = res
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| "Redirect missing Location header".to_string())?;
            current = current
                .join(loc)
                .map_err(|e| format!("Invalid redirect URL `{loc}`: {e}"))?;
            continue;
        }
        if !res.status().is_success() {
            return Err(format!("HTTP {} for `{current}`", res.status()));
        }
        break res;
    };

    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Reading response body failed: {e}"))?;
    if bytes.len() > FETCH_MAX_BYTES {
        return Err(format!(
            "Response exceeds max fetch size ({} MB)",
            FETCH_MAX_BYTES / (1024 * 1024)
        ));
    }

    let text = String::from_utf8_lossy(&bytes).into_owned();
    let markdown = if content_type.contains("html") || text.trim_start().starts_with('<') {
        html_to_clean_markdown(&text)
    } else {
        text
    };
    if let Ok(store) = ContextStore::open(db_path, false) {
        store.put_cached_fetch(raw_url, &markdown);
    }
    Ok((markdown, false))
}
