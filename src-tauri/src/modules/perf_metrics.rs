//! In-memory performance & resource monitor for AMD+ (P0 / F1).
//!
//! Zero external crates, zero disk writes, zero background overhead when the
//! Settings → "Giám sát hiệu năng" tab is closed (only a tiny ~5 µs host counter
//! sample every 60s for the long-term in-session trend ring buffer).
//!
//! Combines proven Rust observability patterns inspired by `hotpath-rs`:
//! - Per-task execution timings with Calls / Skipped / Last / Avg / P50 / P95 / Max / Total / % Total
//! - Windows native process memory (`GetProcessMemoryInfo`), CPU (`GetProcessTimes`),
//!   Disk I/O (`GetProcessIoCounters`), and Handle count (`GetProcessHandleCount`)
//! - On-demand Windows per-thread CPU breakdown (`CreateToolhelp32Snapshot` + `GetThreadTimes` + `GetThreadDescription`)
//! - On-demand full process tree breakdown (`AMD+.exe` + WebView2 + CLI + sidecars) via `sysinfo`
//! - Stable Tokio 1.x runtime metrics (`num_workers`, `num_alive_tasks`, `global_queue_depth`, per-worker busy/park)

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use chrono::Utc;
use serde::Serialize;
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

const TASK_WINDOW_CAP: usize = 64;
const HISTORY_CAP: usize = 360; // ~6 hours @ 60s/sample (~18 KB RAM)
const MAX_TOP_THREADS: usize = 24;

static STARTED_AT: LazyLock<Instant> = LazyLock::new(Instant::now);
static HISTORY_SAMPLER_STARTED: AtomicBool = AtomicBool::new(false);

struct TaskEntry {
    runs: u64,
    skipped: u64,
    last_ms: u64,
    max_ms: u64,
    total_ms: u64,
    last_at: i64,
    recent_us: VecDeque<u64>,
}

impl Default for TaskEntry {
    fn default() -> Self {
        Self {
            runs: 0,
            skipped: 0,
            last_ms: 0,
            max_ms: 0,
            total_ms: 0,
            last_at: 0,
            recent_us: VecDeque::with_capacity(TASK_WINDOW_CAP),
        }
    }
}

impl TaskEntry {
    fn record_duration(&mut self, elapsed: Duration) {
        let ms = elapsed.as_millis() as u64;
        let us = elapsed.as_micros().min(u64::MAX as u128) as u64;
        self.runs = self.runs.saturating_add(1);
        self.last_ms = ms;
        if ms > self.max_ms {
            self.max_ms = ms;
        }
        self.total_ms = self.total_ms.saturating_add(ms);
        self.last_at = Utc::now().timestamp_millis();
        if self.recent_us.len() >= TASK_WINDOW_CAP {
            self.recent_us.pop_front();
        }
        self.recent_us.push_back(us);
    }

    fn percentile_ms(&self, pct: f64) -> f64 {
        if self.recent_us.is_empty() {
            return 0.0;
        }
        let mut sorted: Vec<u64> = self.recent_us.iter().copied().collect();
        sorted.sort_unstable();
        let idx = ((sorted.len() as f64 - 1.0) * pct).round() as usize;
        let idx = idx.min(sorted.len() - 1);
        (sorted[idx] as f64) / 1000.0
    }
}

static STATS: LazyLock<Mutex<HashMap<&'static str, TaskEntry>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

#[derive(Default)]
struct CpuDeltaState {
    last_instant: Option<Instant>,
    last_cpu_secs: f64,
    last_read_bytes: u64,
    last_write_bytes: u64,
    last_thread_cpu: HashMap<u32, f64>,
    last_thread_instant: Option<Instant>,
}

static CPU_DELTA: LazyLock<Mutex<CpuDeltaState>> =
    LazyLock::new(|| Mutex::new(CpuDeltaState::default()));

static HISTORY: LazyLock<Mutex<VecDeque<PerfHistoryPoint>>> =
    LazyLock::new(|| Mutex::new(VecDeque::with_capacity(HISTORY_CAP)));

static PROC_TREE_SYS: LazyLock<Mutex<System>> = LazyLock::new(|| Mutex::new(System::new()));

/// RAII scope guard that automatically records elapsed duration on drop (never misses early returns).
pub struct PerfSpan {
    name: &'static str,
    started: Instant,
    active: bool,
}

impl PerfSpan {
    pub fn start(name: &'static str) -> Self {
        Self {
            name,
            started: Instant::now(),
            active: true,
        }
    }

    pub fn cancel(mut self) {
        self.active = false;
    }
}

impl Drop for PerfSpan {
    fn drop(&mut self) {
        if self.active {
            record(self.name, self.started);
        }
    }
}

pub fn record(name: &'static str, started: Instant) {
    let elapsed = started.elapsed();
    let mut guard = STATS.lock().unwrap_or_else(|e| e.into_inner());
    guard.entry(name).or_default().record_duration(elapsed);
}

pub fn record_skip(name: &'static str) {
    let mut guard = STATS.lock().unwrap_or_else(|e| e.into_inner());
    let entry = guard.entry(name).or_default();
    entry.skipped = entry.skipped.saturating_add(1);
    entry.last_at = Utc::now().timestamp_millis();
}

pub fn reset() {
    STATS.lock().unwrap_or_else(|e| e.into_inner()).clear();
    HISTORY.lock().unwrap_or_else(|e| e.into_inner()).clear();
    let mut delta = CPU_DELTA.lock().unwrap_or_else(|e| e.into_inner());
    *delta = CpuDeltaState::default();
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskStatDto {
    pub name: String,
    pub runs: u64,
    pub skipped: u64,
    pub last_ms: u64,
    pub avg_ms: f64,
    pub p50_ms: f64,
    pub p95_ms: f64,
    pub max_ms: u64,
    pub total_ms: u64,
    pub pct_total: f64,
    pub last_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostMetricsDto {
    pub pid: u32,
    pub uptime_secs: u64,
    pub cpu_cores: usize,
    pub rss_bytes: u64,
    pub peak_rss_bytes: u64,
    pub private_bytes: u64,
    pub page_faults: u64,
    pub cpu_percent: f64,
    pub cpu_user_ms: u64,
    pub cpu_kernel_ms: u64,
    pub disk_read_bytes: u64,
    pub disk_write_bytes: u64,
    pub disk_read_ops: u64,
    pub disk_write_ops: u64,
    pub disk_read_kbps: f64,
    pub disk_write_kbps: f64,
    pub handle_count: u32,
    pub thread_count: usize,
    pub main_window_visible: bool,
    pub resource_saver_enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChildProcessDto {
    pub pid: u32,
    pub parent_pid: Option<u32>,
    pub name: String,
    pub group: String,
    pub rss_bytes: u64,
    pub virtual_bytes: u64,
    pub cpu_percent: f32,
    pub disk_read_bytes: u64,
    pub disk_write_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessTreeSummaryDto {
    pub total_processes: usize,
    pub webview_processes: usize,
    pub sidecar_processes: usize,
    pub total_rss_bytes: u64,
    pub webview_rss_bytes: u64,
    pub sidecar_rss_bytes: u64,
    pub total_cpu_percent: f64,
    pub processes: Vec<ChildProcessDto>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadMetricDto {
    pub tid: u32,
    pub name: String,
    pub cpu_user_ms: u64,
    pub cpu_kernel_ms: u64,
    pub cpu_total_ms: u64,
    pub cpu_percent: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TokioWorkerDto {
    pub index: usize,
    pub park_count: u64,
    pub busy_duration_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TokioRuntimeDto {
    pub num_workers: usize,
    pub num_alive_tasks: usize,
    pub global_queue_depth: usize,
    pub workers: Vec<TokioWorkerDto>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PerfHistoryPoint {
    pub timestamp_ms: i64,
    pub host_rss_mb: f64,
    pub private_mb: f64,
    pub total_rss_mb: Option<f64>,
    pub cpu_percent: f64,
    pub disk_write_kbps: f64,
    pub handles: u32,
    pub threads: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PerfSnapshot {
    pub captured_at_ms: i64,
    pub host: HostMetricsDto,
    pub process_tree: ProcessTreeSummaryDto,
    pub tasks: Vec<TaskStatDto>,
    pub top_threads: Vec<ThreadMetricDto>,
    pub tokio_runtime: Option<TokioRuntimeDto>,
    pub history: Vec<PerfHistoryPoint>,
}

#[derive(Default)]
struct RawHostCounters {
    rss_bytes: u64,
    peak_rss_bytes: u64,
    private_bytes: u64,
    page_faults: u64,
    cpu_user_secs: f64,
    cpu_kernel_secs: f64,
    disk_read_bytes: u64,
    disk_write_bytes: u64,
    disk_read_ops: u64,
    disk_write_ops: u64,
    handle_count: u32,
}

#[cfg(target_os = "windows")]
mod win_native {
    use super::RawHostCounters;
    use std::ffi::c_void;
    use std::mem::{size_of, MaybeUninit};

    type DWORD = u32;
    type BOOL = i32;
    type HANDLE = *mut c_void;
    type HRESULT = i32;
    type PWSTR = *mut u16;

    const TH32CS_SNAPTHREAD: DWORD = 0x0000_0004;
    const THREAD_QUERY_LIMITED_INFORMATION: DWORD = 0x0800;
    const INVALID_HANDLE_VALUE: HANDLE = !0usize as HANDLE;
    const ERROR_NO_MORE_FILES: DWORD = 18;
    const ERROR_BAD_LENGTH: DWORD = 24;

    #[repr(C)]
    struct FILETIME {
        dw_low_date_time: DWORD,
        dw_high_date_time: DWORD,
    }

    #[repr(C)]
    struct PROCESS_MEMORY_COUNTERS_EX {
        cb: DWORD,
        page_fault_count: DWORD,
        peak_working_set_size: usize,
        working_set_size: usize,
        quota_peak_paged_pool_usage: usize,
        quota_paged_pool_usage: usize,
        quota_peak_non_paged_pool_usage: usize,
        quota_non_paged_pool_usage: usize,
        pagefile_usage: usize,
        peak_pagefile_usage: usize,
        private_usage: usize,
    }

    #[repr(C)]
    struct IO_COUNTERS {
        read_operation_count: u64,
        write_operation_count: u64,
        other_operation_count: u64,
        read_transfer_count: u64,
        write_transfer_count: u64,
        other_transfer_count: u64,
    }

    #[repr(C)]
    struct THREADENTRY32 {
        dw_size: DWORD,
        c_usage: DWORD,
        th32_thread_id: DWORD,
        th32_owner_process_id: DWORD,
        tp_base_pri: i32,
        tp_delta_pri: i32,
        dw_flags: DWORD,
    }

    #[link(name = "psapi")]
    extern "system" {
        fn GetProcessMemoryInfo(
            h_process: HANDLE,
            ppsm_memcounters: *mut PROCESS_MEMORY_COUNTERS_EX,
            cb: DWORD,
        ) -> BOOL;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> HANDLE;
        fn GetCurrentProcessId() -> DWORD;
        fn GetProcessTimes(
            h_process: HANDLE,
            lp_creation_time: *mut FILETIME,
            lp_exit_time: *mut FILETIME,
            lp_kernel_time: *mut FILETIME,
            lp_user_time: *mut FILETIME,
        ) -> BOOL;
        fn GetProcessIoCounters(h_process: HANDLE, lp_io_counters: *mut IO_COUNTERS) -> BOOL;
        fn GetProcessHandleCount(h_process: HANDLE, pdw_handle_count: *mut DWORD) -> BOOL;
        fn CreateToolhelp32Snapshot(dw_flags: DWORD, th32_process_id: DWORD) -> HANDLE;
        fn Thread32First(h_snapshot: HANDLE, lp_te: *mut THREADENTRY32) -> BOOL;
        fn Thread32Next(h_snapshot: HANDLE, lp_te: *mut THREADENTRY32) -> BOOL;
        fn OpenThread(
            dw_desired_access: DWORD,
            b_inherit_handle: BOOL,
            dw_thread_id: DWORD,
        ) -> HANDLE;
        fn GetProcessIdOfThread(thread: HANDLE) -> DWORD;
        fn GetThreadTimes(
            h_thread: HANDLE,
            lp_creation_time: *mut FILETIME,
            lp_exit_time: *mut FILETIME,
            lp_kernel_time: *mut FILETIME,
            lp_user_time: *mut FILETIME,
        ) -> BOOL;
        fn GetThreadDescription(h_thread: HANDLE, ppsz_thread_description: *mut PWSTR) -> HRESULT;
        fn LocalFree(h_mem: HANDLE) -> HANDLE;
        fn CloseHandle(h_object: HANDLE) -> BOOL;
        fn GetLastError() -> DWORD;
    }

    struct AutoHandle(HANDLE);
    impl Drop for AutoHandle {
        fn drop(&mut self) {
            if !self.0.is_null() && self.0 != INVALID_HANDLE_VALUE {
                unsafe {
                    CloseHandle(self.0);
                }
            }
        }
    }

    fn filetime_to_secs(ft: &FILETIME) -> f64 {
        let ticks = ((ft.dw_high_date_time as u64) << 32) | (ft.dw_low_date_time as u64);
        ticks as f64 / 10_000_000.0
    }

    pub(super) fn read_host_counters() -> RawHostCounters {
        let mut out = RawHostCounters::default();
        unsafe {
            let proc = GetCurrentProcess();

            let mut mem: MaybeUninit<PROCESS_MEMORY_COUNTERS_EX> = MaybeUninit::zeroed();
            let mem_ptr = mem.as_mut_ptr();
            (*mem_ptr).cb = size_of::<PROCESS_MEMORY_COUNTERS_EX>() as DWORD;
            if GetProcessMemoryInfo(proc, mem_ptr, size_of::<PROCESS_MEMORY_COUNTERS_EX>() as DWORD)
                != 0
            {
                let mem = mem.assume_init();
                out.rss_bytes = mem.working_set_size as u64;
                out.peak_rss_bytes = mem.peak_working_set_size as u64;
                out.private_bytes = mem.private_usage as u64;
                out.page_faults = mem.page_fault_count as u64;
            }

            let mut creation = FILETIME {
                dw_low_date_time: 0,
                dw_high_date_time: 0,
            };
            let mut exit = FILETIME {
                dw_low_date_time: 0,
                dw_high_date_time: 0,
            };
            let mut kernel = FILETIME {
                dw_low_date_time: 0,
                dw_high_date_time: 0,
            };
            let mut user = FILETIME {
                dw_low_date_time: 0,
                dw_high_date_time: 0,
            };
            if GetProcessTimes(proc, &mut creation, &mut exit, &mut kernel, &mut user) != 0 {
                out.cpu_user_secs = filetime_to_secs(&user);
                out.cpu_kernel_secs = filetime_to_secs(&kernel);
            }

            let mut io: MaybeUninit<IO_COUNTERS> = MaybeUninit::zeroed();
            if GetProcessIoCounters(proc, io.as_mut_ptr()) != 0 {
                let io = io.assume_init();
                out.disk_read_bytes = io.read_transfer_count;
                out.disk_write_bytes = io.write_transfer_count;
                out.disk_read_ops = io.read_operation_count;
                out.disk_write_ops = io.write_operation_count;
            }

            let mut handles: DWORD = 0;
            if GetProcessHandleCount(proc, &mut handles) != 0 {
                out.handle_count = handles;
            }
        }
        out
    }

    pub(super) struct RawThreadInfo {
        pub tid: u32,
        pub name: String,
        pub cpu_user_secs: f64,
        pub cpu_kernel_secs: f64,
    }

    fn read_thread_description(h_thread: HANDLE) -> Option<String> {
        let mut desc_ptr: PWSTR = std::ptr::null_mut();
        let hr = unsafe { GetThreadDescription(h_thread, &mut desc_ptr) };
        if hr < 0 || desc_ptr.is_null() {
            return None;
        }
        let mut len = 0usize;
        while unsafe { *desc_ptr.add(len) } != 0 {
            len += 1;
            if len > 256 {
                break;
            }
        }
        let slice = unsafe { std::slice::from_raw_parts(desc_ptr, len) };
        let name = String::from_utf16_lossy(slice);
        unsafe {
            LocalFree(desc_ptr as HANDLE);
        }
        (!name.trim().is_empty()).then_some(name)
    }

    pub(super) fn collect_process_threads() -> Vec<RawThreadInfo> {
        unsafe {
            let current_pid = GetCurrentProcessId();
            let mut snapshot = INVALID_HANDLE_VALUE;
            for _ in 0..4 {
                snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
                if snapshot != INVALID_HANDLE_VALUE {
                    break;
                }
                if GetLastError() != ERROR_BAD_LENGTH {
                    return Vec::new();
                }
                std::thread::sleep(std::time::Duration::from_millis(5));
            }
            if snapshot == INVALID_HANDLE_VALUE {
                return Vec::new();
            }
            let _snap_guard = AutoHandle(snapshot);

            let mut entry = THREADENTRY32 {
                dw_size: size_of::<THREADENTRY32>() as DWORD,
                c_usage: 0,
                th32_thread_id: 0,
                th32_owner_process_id: 0,
                tp_base_pri: 0,
                tp_delta_pri: 0,
                dw_flags: 0,
            };
            if Thread32First(snapshot, &mut entry) == 0 {
                return Vec::new();
            }

            let mut out = Vec::new();
            loop {
                if entry.th32_owner_process_id == current_pid {
                    let h_thread =
                        OpenThread(THREAD_QUERY_LIMITED_INFORMATION, 0, entry.th32_thread_id);
                    if !h_thread.is_null() {
                        let _t_guard = AutoHandle(h_thread);
                        if GetProcessIdOfThread(h_thread) == current_pid {
                            let mut c = FILETIME {
                                dw_low_date_time: 0,
                                dw_high_date_time: 0,
                            };
                            let mut e = FILETIME {
                                dw_low_date_time: 0,
                                dw_high_date_time: 0,
                            };
                            let mut k = FILETIME {
                                dw_low_date_time: 0,
                                dw_high_date_time: 0,
                            };
                            let mut u = FILETIME {
                                dw_low_date_time: 0,
                                dw_high_date_time: 0,
                            };
                            if GetThreadTimes(h_thread, &mut c, &mut e, &mut k, &mut u) != 0 {
                                let name = read_thread_description(h_thread)
                                    .unwrap_or_else(|| format!("thread_{}", entry.th32_thread_id));
                                out.push(RawThreadInfo {
                                    tid: entry.th32_thread_id,
                                    name,
                                    cpu_user_secs: filetime_to_secs(&u),
                                    cpu_kernel_secs: filetime_to_secs(&k),
                                });
                            }
                        }
                    }
                }
                if Thread32Next(snapshot, &mut entry) == 0 {
                    let _ = ERROR_NO_MORE_FILES;
                    break;
                }
            }
            out
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn read_host_counters() -> RawHostCounters {
    let mut out = RawHostCounters::default();
    let pid = Pid::from_u32(std::process::id());
    let mut sys = System::new();
    sys.refresh_processes_specifics(
        ProcessesToUpdate::Some(&[pid]),
        false,
        ProcessRefreshKind::nothing()
            .with_memory()
            .with_disk_usage(),
    );
    if let Some(proc) = sys.process(pid) {
        out.rss_bytes = proc.memory();
        out.peak_rss_bytes = proc.memory();
        out.private_bytes = proc.virtual_memory();
        let disk = proc.disk_usage();
        out.disk_read_bytes = disk.total_read_bytes;
        out.disk_write_bytes = disk.total_written_bytes;
    }
    out
}

#[cfg(target_os = "windows")]
fn read_host_counters() -> RawHostCounters {
    win_native::read_host_counters()
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

fn build_host_metrics(
    raw: &RawHostCounters,
    thread_count: usize,
) -> HostMetricsDto {
    let cores = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1)
        .max(1);
    let total_cpu_secs = raw.cpu_user_secs + raw.cpu_kernel_secs;
    let now = Instant::now();

    let (cpu_percent, disk_read_kbps, disk_write_kbps) = {
        let mut delta = CPU_DELTA.lock().unwrap_or_else(|e| e.into_inner());
        let res = if let Some(prev_at) = delta.last_instant {
            let dt = now.saturating_duration_since(prev_at).as_secs_f64();
            if dt >= 0.05 {
                let d_cpu = (total_cpu_secs - delta.last_cpu_secs).max(0.0);
                let pct = ((d_cpu / dt) * 100.0 / (cores as f64)).clamp(0.0, 100.0);
                let d_read = raw.disk_read_bytes.saturating_sub(delta.last_read_bytes) as f64;
                let d_write = raw.disk_write_bytes.saturating_sub(delta.last_write_bytes) as f64;
                (
                    round2(pct),
                    round2(d_read / 1024.0 / dt),
                    round2(d_write / 1024.0 / dt),
                )
            } else {
                (0.0, 0.0, 0.0)
            }
        } else {
            (0.0, 0.0, 0.0)
        };
        delta.last_instant = Some(now);
        delta.last_cpu_secs = total_cpu_secs;
        delta.last_read_bytes = raw.disk_read_bytes;
        delta.last_write_bytes = raw.disk_write_bytes;
        res
    };

    HostMetricsDto {
        pid: std::process::id(),
        uptime_secs: STARTED_AT.elapsed().as_secs(),
        cpu_cores: cores,
        rss_bytes: raw.rss_bytes,
        peak_rss_bytes: raw.peak_rss_bytes,
        private_bytes: raw.private_bytes,
        page_faults: raw.page_faults,
        cpu_percent,
        cpu_user_ms: (raw.cpu_user_secs * 1000.0) as u64,
        cpu_kernel_ms: (raw.cpu_kernel_secs * 1000.0) as u64,
        disk_read_bytes: raw.disk_read_bytes,
        disk_write_bytes: raw.disk_write_bytes,
        disk_read_ops: raw.disk_read_ops,
        disk_write_ops: raw.disk_write_ops,
        disk_read_kbps,
        disk_write_kbps,
        handle_count: raw.handle_count,
        thread_count,
        main_window_visible: super::process_memory::is_main_window_visible(),
        resource_saver_enabled: super::config::get_user_config().resource_saver_enabled,
    }
}

fn push_history_point(host: &HostMetricsDto, total_rss_bytes: Option<u64>) {
    let point = PerfHistoryPoint {
        timestamp_ms: Utc::now().timestamp_millis(),
        host_rss_mb: round2(host.rss_bytes as f64 / (1024.0 * 1024.0)),
        private_mb: round2(host.private_bytes as f64 / (1024.0 * 1024.0)),
        total_rss_mb: total_rss_bytes.map(|b| round2(b as f64 / (1024.0 * 1024.0))),
        cpu_percent: host.cpu_percent,
        disk_write_kbps: host.disk_write_kbps,
        handles: host.handle_count,
        threads: host.thread_count,
    };
    let mut history = HISTORY.lock().unwrap_or_else(|e| e.into_inner());
    if history.len() >= HISTORY_CAP {
        history.pop_front();
    }
    history.push_back(point);
}

/// Start lightweight 60s host-only trend sampler (~5 µs/min, in-RAM ring buffer only).
/// Never scans child processes or writes to disk in the background.
pub fn start_history_sampler() {
    let _ = *STARTED_AT;
    if HISTORY_SAMPLER_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        // Initial point right after startup so the chart is never empty.
        {
            let raw = read_host_counters();
            let host = build_host_metrics(&raw, 0);
            push_history_point(&host, None);
        }
        let mut tick = tokio::time::interval(Duration::from_secs(60));
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        tick.tick().await; // consume immediate first tick
        loop {
            tick.tick().await;
            if super::app_lifecycle::is_shutdown_started() {
                break;
            }
            let raw = read_host_counters();
            let host = build_host_metrics(&raw, 0);
            push_history_point(&host, None);
        }
    });
}

fn classify_process_group(pid: u32, root_pid: u32, name_lower: &str) -> &'static str {
    if pid == root_pid {
        "host"
    } else if name_lower.contains("webview2") || name_lower.contains("webkit") {
        "webview"
    } else if name_lower.contains("mihomo")
        || name_lower.contains("sing-box")
        || name_lower.contains("amdpit-cli")
        || name_lower.contains("node")
        || name_lower.contains("llama")
    {
        "sidecar"
    } else {
        "child"
    }
}

fn collect_process_tree(host_rss_fallback: u64) -> ProcessTreeSummaryDto {
    let root_pid = std::process::id();
    let cores = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1)
        .max(1) as f64;

    let mut sys = PROC_TREE_SYS.lock().unwrap_or_else(|e| e.into_inner());
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing()
            .with_memory()
            .with_cpu()
            .with_disk_usage()
            .with_exe(UpdateKind::OnlyIfNotSet),
    );

    // Build parent -> children map so we capture the entire descendant tree
    // (AMD+.exe -> msedgewebview2.exe browser -> renderer/gpu/utility + sidecars).
    let mut children_by_parent: HashMap<u32, Vec<u32>> = HashMap::new();
    for (pid, proc) in sys.processes() {
        if let Some(parent) = proc.parent() {
            children_by_parent
                .entry(parent.as_u32())
                .or_default()
                .push(pid.as_u32());
        }
    }

    let mut visited = HashSet::new();
    let mut queue = VecDeque::new();
    visited.insert(root_pid);
    queue.push_back(root_pid);
    while let Some(pid) = queue.pop_front() {
        if let Some(kids) = children_by_parent.get(&pid) {
            for &kid in kids {
                if visited.insert(kid) {
                    queue.push_back(kid);
                }
            }
        }
    }

    let mut processes = Vec::with_capacity(visited.len());
    let mut total_rss = 0u64;
    let mut webview_rss = 0u64;
    let mut sidecar_rss = 0u64;
    let mut webview_count = 0usize;
    let mut sidecar_count = 0usize;
    let mut total_cpu = 0.0f64;

    for pid_u32 in visited {
        let Some(proc) = sys.process(Pid::from_u32(pid_u32)) else {
            continue;
        };
        let name = proc.name().to_string_lossy().to_string();
        let name_lower = name.to_ascii_lowercase();
        let group = classify_process_group(pid_u32, root_pid, &name_lower);
        let rss = if pid_u32 == root_pid && host_rss_fallback > 0 {
            host_rss_fallback
        } else {
            proc.memory()
        };
        let cpu_norm = (proc.cpu_usage() as f64 / cores).clamp(0.0, 100.0);
        let disk = proc.disk_usage();

        total_rss = total_rss.saturating_add(rss);
        total_cpu += cpu_norm;
        if group == "webview" {
            webview_count += 1;
            webview_rss = webview_rss.saturating_add(rss);
        } else if group == "sidecar" {
            sidecar_count += 1;
            sidecar_rss = sidecar_rss.saturating_add(rss);
        }

        processes.push(ChildProcessDto {
            pid: pid_u32,
            parent_pid: proc.parent().map(|p| p.as_u32()),
            name,
            group: group.to_string(),
            rss_bytes: rss,
            virtual_bytes: proc.virtual_memory(),
            cpu_percent: round2(cpu_norm) as f32,
            disk_read_bytes: disk.total_read_bytes,
            disk_write_bytes: disk.total_written_bytes,
        });
    }

    processes.sort_by(|a, b| {
        (a.pid != root_pid)
            .cmp(&(b.pid != root_pid))
            .then_with(|| b.rss_bytes.cmp(&a.rss_bytes))
    });

    ProcessTreeSummaryDto {
        total_processes: processes.len(),
        webview_processes: webview_count,
        sidecar_processes: sidecar_count,
        total_rss_bytes: total_rss,
        webview_rss_bytes: webview_rss,
        sidecar_rss_bytes: sidecar_rss,
        total_cpu_percent: round2(total_cpu),
        processes,
    }
}

fn collect_top_threads() -> (usize, Vec<ThreadMetricDto>) {
    #[cfg(target_os = "windows")]
    {
        let raw_threads = win_native::collect_process_threads();
        let total_threads = raw_threads.len();
        let cores = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(1)
            .max(1) as f64;
        let now = Instant::now();

        let mut delta = CPU_DELTA.lock().unwrap_or_else(|e| e.into_inner());
        let dt = delta
            .last_thread_instant
            .map(|prev| now.saturating_duration_since(prev).as_secs_f64())
            .unwrap_or(0.0);

        let mut next_map = HashMap::with_capacity(raw_threads.len());
        let mut out = Vec::with_capacity(raw_threads.len());
        for t in raw_threads {
            let total_secs = t.cpu_user_secs + t.cpu_kernel_secs;
            let cpu_pct = if dt >= 0.05 {
                let prev = delta.last_thread_cpu.get(&t.tid).copied().unwrap_or(total_secs);
                let d = (total_secs - prev).max(0.0);
                round2(((d / dt) * 100.0 / cores).clamp(0.0, 100.0))
            } else {
                0.0
            };
            next_map.insert(t.tid, total_secs);
            out.push(ThreadMetricDto {
                tid: t.tid,
                name: t.name,
                cpu_user_ms: (t.cpu_user_secs * 1000.0) as u64,
                cpu_kernel_ms: (t.cpu_kernel_secs * 1000.0) as u64,
                cpu_total_ms: (total_secs * 1000.0) as u64,
                cpu_percent: cpu_pct,
            });
        }
        delta.last_thread_cpu = next_map;
        delta.last_thread_instant = Some(now);
        drop(delta);

        out.sort_by(|a, b| {
            b.cpu_percent
                .partial_cmp(&a.cpu_percent)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| b.cpu_total_ms.cmp(&a.cpu_total_ms))
        });
        out.truncate(MAX_TOP_THREADS);
        (total_threads, out)
    }
    #[cfg(not(target_os = "windows"))]
    {
        (0, Vec::new())
    }
}

fn collect_task_stats() -> Vec<TaskStatDto> {
    let guard = STATS.lock().unwrap_or_else(|e| e.into_inner());
    let grand_total_ms: u64 = guard.values().map(|e| e.total_ms).sum();
    let mut rows: Vec<TaskStatDto> = guard
        .iter()
        .map(|(name, entry)| {
            let avg_ms = if entry.runs > 0 {
                round2(entry.total_ms as f64 / entry.runs as f64)
            } else {
                0.0
            };
            let pct_total = if grand_total_ms > 0 {
                round2((entry.total_ms as f64 / grand_total_ms as f64) * 100.0)
            } else {
                0.0
            };
            TaskStatDto {
                name: (*name).to_string(),
                runs: entry.runs,
                skipped: entry.skipped,
                last_ms: entry.last_ms,
                avg_ms,
                p50_ms: round2(entry.percentile_ms(0.50)),
                p95_ms: round2(entry.percentile_ms(0.95)),
                max_ms: entry.max_ms,
                total_ms: entry.total_ms,
                pct_total,
                last_at: entry.last_at,
            }
        })
        .collect();
    rows.sort_by(|a, b| b.total_ms.cmp(&a.total_ms).then_with(|| b.runs.cmp(&a.runs)));
    rows
}

pub fn collect_tokio_runtime_metrics() -> Option<TokioRuntimeDto> {
    let handle = tokio::runtime::Handle::try_current().ok()?;
    let m = handle.metrics();
    let num_workers = m.num_workers();
    let workers = (0..num_workers)
        .map(|i| TokioWorkerDto {
            index: i,
            park_count: m.worker_park_count(i),
            busy_duration_ms: m.worker_total_busy_duration(i).as_millis() as u64,
        })
        .collect();
    Some(TokioRuntimeDto {
        num_workers,
        num_alive_tasks: m.num_alive_tasks(),
        global_queue_depth: m.global_queue_depth(),
        workers,
    })
}

/// Capture a full on-demand performance snapshot. Must be called from a blocking thread
/// (e.g. `spawn_blocking`) so process-tree and thread enumeration never stall the UI or async workers.
pub fn snapshot_blocking(tokio_runtime: Option<TokioRuntimeDto>) -> PerfSnapshot {
    let raw = read_host_counters();
    let (thread_count, top_threads) = collect_top_threads();
    let host = build_host_metrics(&raw, thread_count);
    let process_tree = collect_process_tree(host.rss_bytes);
    push_history_point(&host, Some(process_tree.total_rss_bytes));
    let tasks = collect_task_stats();
    let history = HISTORY
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .cloned()
        .collect();

    PerfSnapshot {
        captured_at_ms: Utc::now().timestamp_millis(),
        host,
        process_tree,
        tasks,
        top_threads,
        tokio_runtime,
        history,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_task_percentiles_and_skips() {
        record("test.unit", Instant::now() - Duration::from_millis(12));
        record("test.unit", Instant::now() - Duration::from_millis(40));
        record_skip("test.unit");
        let rows = collect_task_stats();
        let row = rows.iter().find(|r| r.name == "test.unit").expect("row");
        assert!(row.runs >= 2);
        assert!(row.skipped >= 1);
        assert!(row.p95_ms >= row.p50_ms);
    }

    #[test]
    fn host_counters_do_not_panic() {
        let raw = read_host_counters();
        #[cfg(target_os = "windows")]
        assert!(raw.rss_bytes > 0);
        let _ = raw;
    }
}
