//! Shared process snapshot cache (P5 / F4) and short-TTL status-probe cache.
//!
//! Keeps a single long-lived `sysinfo::System` instance so `UpdateKind::OnlyIfNotSet`
//! avoids re-reading exe/cmdline for existing PIDs on every scan, and coalesces
//! back-to-back probes within a 1.5s TTL window.
//!
//! Process-closing / launch-verification paths MUST call `processes_fresh()` (never
//! cached) so termination logic always observes the live OS process table.

use std::collections::HashMap;
use std::ffi::OsString;
use std::path::PathBuf;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

const SNAPSHOT_TTL: Duration = Duration::from_secs(3);
const SNAPSHOT_TTL_HIDDEN: Duration = Duration::from_secs(5);
const PS_PROBE_CACHE_TTL: Duration = Duration::from_secs(2);
const PS_PROBE_CACHE_MAX_ENTRIES: usize = 32;

#[derive(Debug, Clone)]
pub struct ProcEntry {
    pub pid: u32,
    pub name_lower: String,
    pub exe: Option<PathBuf>,
    pub cmd: Vec<OsString>,
}

struct SnapshotState {
    system: System,
    captured_at: Option<Instant>,
    entries: Arc<Vec<ProcEntry>>,
}

static SNAPSHOT: LazyLock<Mutex<SnapshotState>> = LazyLock::new(|| {
    Mutex::new(SnapshotState {
        system: System::new(),
        captured_at: None,
        entries: Arc::new(Vec::new()),
    })
});

fn capture_from_system(system: &mut System) -> Arc<Vec<ProcEntry>> {
    system.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing()
            .with_exe(UpdateKind::OnlyIfNotSet)
            .with_cmd(UpdateKind::OnlyIfNotSet),
    );
    let mut list = Vec::with_capacity(system.processes().len());
    for (pid, process) in system.processes() {
        list.push(ProcEntry {
            pid: pid.as_u32(),
            name_lower: process.name().to_string_lossy().to_lowercase(),
            exe: process.exe().map(PathBuf::from),
            cmd: process.cmd().to_vec(),
        });
    }
    Arc::new(list)
}

/// Return a shared process snapshot with a 3s TTL (5s when main window is hidden) for read-only probes.
pub fn processes() -> Arc<Vec<ProcEntry>> {
    let ttl = if super::process_memory::is_main_window_visible() {
        SNAPSHOT_TTL
    } else {
        SNAPSHOT_TTL_HIDDEN
    };
    let mut state = SNAPSHOT.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(ts) = state.captured_at {
        if ts.elapsed() < ttl {
            return Arc::clone(&state.entries);
        }
    }
    let next = capture_from_system(&mut state.system);
    state.entries = Arc::clone(&next);
    state.captured_at = Some(Instant::now());
    next
}

/// Return a guaranteed-fresh process snapshot (for close/launch verification paths).
pub fn processes_fresh() -> Arc<Vec<ProcEntry>> {
    let mut state = SNAPSHOT.lock().unwrap_or_else(|e| e.into_inner());
    let next = capture_from_system(&mut state.system);
    state.entries = Arc::clone(&next);
    state.captured_at = Some(Instant::now());
    next
}

#[cfg(target_os = "windows")]
static PS_PROBE_CACHE: LazyLock<Mutex<HashMap<String, (Instant, std::process::Output)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Cache read-only Windows PowerShell status-probe output for 2s by script key.
/// Never use on process-closing paths!
#[cfg(target_os = "windows")]
pub fn cached_powershell_probe(
    script_key: &str,
    run: impl FnOnce() -> std::io::Result<std::process::Output>,
) -> std::io::Result<std::process::Output> {
    {
        let cache = PS_PROBE_CACHE.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((ts, output)) = cache.get(script_key) {
            if ts.elapsed() < PS_PROBE_CACHE_TTL {
                return Ok(output.clone());
            }
        }
    }
    let result = run()?;
    if result.status.success() {
        let mut cache = PS_PROBE_CACHE.lock().unwrap_or_else(|e| e.into_inner());
        cache.retain(|_, (ts, _)| ts.elapsed() < PS_PROBE_CACHE_TTL);
        if cache.len() >= PS_PROBE_CACHE_MAX_ENTRIES {
            if let Some(oldest_key) = cache
                .iter()
                .min_by_key(|(_, (ts, _))| *ts)
                .map(|(k, _)| k.clone())
            {
                cache.remove(&oldest_key);
            }
        }
        cache.insert(script_key.to_string(), (Instant::now(), result.clone()));
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_process_snapshot_contains_current_pid() {
        let cur = std::process::id();
        let snap = processes();
        assert!(snap.iter().any(|p| p.pid == cur));
    }
}
