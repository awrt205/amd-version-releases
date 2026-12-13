//! Low-priority thread helpers for heavy background work (P2 / F3).
//!
//! Ensures background scans, migrations, and telemetry never starve the UI thread
//! or other desktop applications on Windows. Safe no-op on non-Windows targets.

/// Lower the current OS thread's priority to `THREAD_PRIORITY_BELOW_NORMAL`.
/// Use for dedicated short-lived worker threads (e.g., `std::thread::scope` workers).
pub fn lower_current_thread() {
    #[cfg(target_os = "windows")]
    unsafe {
        use windows::Win32::System::Threading::{
            GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL,
        };
        let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    }
}

/// RAII guard that lowers the current thread priority to `BELOW_NORMAL` and restores
/// the previous priority on drop. Required for pooled threads (`tokio::task::spawn_blocking`)
/// that are reused across tasks.
pub struct LowPriorityGuard {
    #[cfg(target_os = "windows")]
    previous: i32,
}

impl LowPriorityGuard {
    pub fn enter() -> Self {
        #[cfg(target_os = "windows")]
        unsafe {
            use windows::Win32::System::Threading::{
                GetCurrentThread, GetThreadPriority, SetThreadPriority,
                THREAD_PRIORITY_BELOW_NORMAL, THREAD_PRIORITY_NORMAL,
            };
            // WinBase.h: #define THREAD_PRIORITY_ERROR_RETURN (MAXLONG)
            const THREAD_PRIORITY_ERROR_RETURN: i32 = i32::MAX;
            let thread = GetCurrentThread();
            let raw_prev = GetThreadPriority(thread);
            let previous = if raw_prev == THREAD_PRIORITY_ERROR_RETURN {
                THREAD_PRIORITY_NORMAL.0
            } else {
                raw_prev
            };
            let _ = SetThreadPriority(thread, THREAD_PRIORITY_BELOW_NORMAL);
            Self { previous }
        }
        #[cfg(not(target_os = "windows"))]
        {
            Self {}
        }
    }
}

impl Drop for LowPriorityGuard {
    fn drop(&mut self) {
        #[cfg(target_os = "windows")]
        unsafe {
            use windows::Win32::System::Threading::{
                GetCurrentThread, SetThreadPriority, THREAD_PRIORITY,
            };
            let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY(self.previous));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn low_priority_guard_roundtrips_cleanly() {
        let _guard = LowPriorityGuard::enter();
    }
}
