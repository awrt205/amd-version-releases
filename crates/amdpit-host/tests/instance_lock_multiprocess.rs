use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use amdpit_host::{InstanceLock, InstanceLockError, UiKind};

const ENV_HELPER_DIR: &str = "AMDPIT_HOST_LOCK_HELPER_DIR";
const ENV_HELPER_UI: &str = "AMDPIT_HOST_LOCK_HELPER_UI";

static MP_DIR_SEQ: AtomicU64 = AtomicU64::new(0);

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    fn new(label: &str) -> Self {
        let seq = MP_DIR_SEQ.fetch_add(1, Ordering::Relaxed);
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let path = std::env::temp_dir().join(format!(
            "amdpit-host-mp-{label}-{}-{nanos}-{seq}",
            std::process::id()
        ));
        fs::create_dir_all(&path).expect("create isolated temp dir for multiprocess test");
        Self { path }
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn parse_ui_kind(raw: &str) -> UiKind {
    match raw {
        "tauri" => UiKind::Tauri,
        "gpui" => UiKind::Gpui,
        _ => UiKind::Headless,
    }
}

fn maybe_run_child_holder() -> bool {
    let Ok(dir_str) = std::env::var(ENV_HELPER_DIR) else {
        return false;
    };
    let ui_str = std::env::var(ENV_HELPER_UI).unwrap_or_else(|_| "gpui".to_owned());
    let ui = parse_ui_kind(&ui_str);
    let dir = PathBuf::from(dir_str);

    let lock = InstanceLock::acquire(&dir, ui).expect("child process should acquire lock");
    assert!(
        lock.info_published(),
        "child lock metadata should be published cleanly"
    );

    let mut stdout = std::io::stdout().lock();
    writeln!(stdout, "LOCKED {}", std::process::id()).expect("signal locked to parent");
    stdout.flush().expect("flush locked signal");
    drop(stdout);

    // Chờ cha đóng stdin hoặc gửi dòng tín hiệu để nhả khóa một cách tất định (không sleep).
    let mut line = String::new();
    let _ = std::io::stdin().read_line(&mut line);
    drop(lock);
    true
}

struct ChildHolder {
    child: Child,
    stdout: BufReader<ChildStdout>,
    pid: u32,
}

impl ChildHolder {
    fn release_and_wait(mut self) {
        if let Some(mut stdin) = self.child.stdin.take() {
            let _ = writeln!(stdin, "release");
            let _ = stdin.flush();
        }
        // Đọc hết stdout của tiến trình con trước khi chờ thoát để libtest của con
        // không gặp BrokenPipe hoặc đầy bộ đệm ống.
        let mut sink = Vec::new();
        let _ = self.stdout.read_to_end(&mut sink);
        let status = self.child.wait().expect("wait for child exit");
        assert!(status.success(), "child process exited abnormally: {status}");
    }
}

fn spawn_child_holder(test_name: &str, dir: &PathBuf, ui: &str) -> ChildHolder {
    let exe = std::env::current_exe().expect("resolve current test binary");
    let mut child = Command::new(exe)
        .args(["--exact", test_name, "--nocapture"])
        .env(ENV_HELPER_DIR, dir)
        .env(ENV_HELPER_UI, ui)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()
        .expect("spawn child lock holder process");

    let stdout = child.stdout.take().expect("child stdout piped");
    let mut reader = BufReader::new(stdout);
    let mut line = String::new();
    let mut child_pid = None;
    loop {
        line.clear();
        let read = reader.read_line(&mut line).expect("read child stdout");
        if read == 0 {
            break;
        }
        if let Some(rest) = line.trim().strip_prefix("LOCKED ") {
            child_pid = rest.parse::<u32>().ok();
            break;
        }
    }
    let child_pid = child_pid.expect("child process must emit LOCKED <pid>");
    ChildHolder {
        child,
        stdout: reader,
        pid: child_pid,
    }
}

#[test]
fn instance_lock_two_real_processes_enforce_exclusivity_and_report_child_pid() {
    if maybe_run_child_holder() {
        return;
    }

    let dir = TempDirGuard::new("two-proc");
    let holder = spawn_child_holder(
        "instance_lock_two_real_processes_enforce_exclusivity_and_report_child_pid",
        &dir.path,
        "gpui",
    );
    assert_ne!(holder.pid, std::process::id());

    match InstanceLock::acquire(&dir.path, UiKind::Tauri) {
        Err(InstanceLockError::AlreadyHeld { info }) => {
            let info = info.expect("parent should read child lock info");
            assert_eq!(info.pid, holder.pid);
            assert_eq!(info.ui, UiKind::Gpui);
            assert!(info.since > 0);
        }
        other => panic!("expected AlreadyHeld from child process, got {other:?}"),
    }

    holder.release_and_wait();

    let parent_lock = InstanceLock::acquire(&dir.path, UiKind::Tauri)
        .expect("parent must acquire lock once child exits");
    assert_eq!(parent_lock.info().pid, std::process::id());
    assert_eq!(parent_lock.info().ui, UiKind::Tauri);
    assert!(parent_lock.info_published());
}

#[test]
fn instance_lock_two_real_processes_overwrites_stale_tauri_info_atomically() {
    if maybe_run_child_holder() {
        return;
    }

    let dir = TempDirGuard::new("stale-overwrite");
    let stale_tauri = r#"{"pid":999999,"ui":"tauri","since":1000}"#;
    fs::write(dir.path.join(".app-instance.lock"), stale_tauri).expect("seed stale lock");
    #[cfg(windows)]
    fs::write(dir.path.join(".app-instance.lock.info"), stale_tauri).expect("seed stale mirror");

    let holder = spawn_child_holder(
        "instance_lock_two_real_processes_overwrites_stale_tauri_info_atomically",
        &dir.path,
        "gpui",
    );

    match InstanceLock::acquire(&dir.path, UiKind::Tauri) {
        Err(InstanceLockError::AlreadyHeld { info }) => {
            let info = info.expect("parent should read newly published GPUI info");
            assert_eq!(info.pid, holder.pid);
            assert_eq!(info.ui, UiKind::Gpui);
        }
        other => panic!("expected AlreadyHeld(Gpui), got {other:?}"),
    }

    holder.release_and_wait();
}
