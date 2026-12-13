use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc;
use std::thread::{self, JoinHandle};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use amdpit_host::{InstanceLock, InstanceLockError, UiKind};

const ENV_HELPER_DIR: &str = "AMDPIT_HOST_LOCK_HELPER_DIR";
const ENV_HELPER_UI: &str = "AMDPIT_HOST_LOCK_HELPER_UI";
const LOCKED_PREFIX: &str = "LOCKED ";
const CHILD_IO_TIMEOUT: Duration = Duration::from_secs(20);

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
    // Bắt đầu bằng ký tự xuống dòng để tách khỏi tiền tố `test <tên> ... ` mà libtest in cùng dòng
    // khi `RUST_TEST_THREADS=1`.
    writeln!(stdout, "\n{LOCKED_PREFIX}{}", std::process::id()).expect("signal locked to parent");
    stdout.flush().expect("flush locked signal");
    drop(stdout);

    // Chờ cha đóng stdin hoặc gửi dòng tín hiệu để nhả khóa một cách tất định (không sleep).
    let mut line = String::new();
    let _ = std::io::stdin().read_line(&mut line);
    drop(lock);
    true
}

fn extract_locked_pid(line: &str) -> Option<u32> {
    let idx = line.find(LOCKED_PREFIX)?;
    let rest = line[idx + LOCKED_PREFIX.len()..].trim_start();
    let digits_end = rest.bytes().take_while(|b| b.is_ascii_digit()).count();
    if digits_end == 0 {
        return None;
    }
    rest[..digits_end].parse::<u32>().ok()
}

struct ChildHolder {
    child: Child,
    eof_rx: mpsc::Receiver<()>,
    reader_thread: Option<JoinHandle<()>>,
    pid: u32,
    released: bool,
}

impl ChildHolder {
    fn release_and_wait(mut self) {
        self.released = true;
        if let Some(mut stdin) = self.child.stdin.take() {
            let _ = writeln!(stdin, "release");
            let _ = stdin.flush();
        }
        // Chờ luồng đọc stdout thấy EOF (tất định, không sleep, có hạn chót 20 giây)
        // rồi mới `wait()` để không bao giờ treo vô hạn.
        if self.eof_rx.recv_timeout(CHILD_IO_TIMEOUT).is_err() {
            let _ = self.child.kill();
            let _ = self.child.wait();
            if let Some(handle) = self.reader_thread.take() {
                let _ = handle.join();
            }
            panic!(
                "child process {} did not close stdout within {:?}",
                self.pid, CHILD_IO_TIMEOUT
            );
        }
        if let Some(handle) = self.reader_thread.take() {
            let _ = handle.join();
        }
        let status = self.child.wait().expect("wait for child exit");
        assert!(status.success(), "child process exited abnormally: {status}");
    }
}

impl Drop for ChildHolder {
    fn drop(&mut self) {
        if !self.released {
            drop(self.child.stdin.take());
            let _ = self.child.kill();
            let _ = self.child.wait();
            if let Some(handle) = self.reader_thread.take() {
                let _ = handle.join();
            }
        }
    }
}

fn spawn_child_holder(test_name: &str, dir: &PathBuf, ui: &str) -> ChildHolder {
    let exe = std::env::current_exe().expect("resolve current test binary");
    let mut child = Command::new(exe)
        .args([
            "--exact",
            test_name,
            "--nocapture",
            "--test-threads=1",
            "--quiet",
        ])
        .env(ENV_HELPER_DIR, dir)
        .env(ENV_HELPER_UI, ui)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()
        .expect("spawn child lock holder process");

    let expected_pid = child.id();
    let stdout = child.stdout.take().expect("child stdout piped");
    let (locked_tx, locked_rx) = mpsc::channel::<u32>();
    let (eof_tx, eof_rx) = mpsc::channel::<()>();

    let reader_thread = thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        let mut line = String::new();
        let mut notified = false;
        loop {
            line.clear();
            match reader.read_line(&mut line) {
                Ok(0) | Err(_) => break,
                Ok(_) => {
                    if !notified && let Some(pid) = extract_locked_pid(&line) {
                        notified = true;
                        let _ = locked_tx.send(pid);
                    }
                }
            }
        }
        let _ = eof_tx.send(());
    });

    let child_pid = match locked_rx.recv_timeout(CHILD_IO_TIMEOUT) {
        Ok(pid) => pid,
        Err(err) => {
            drop(child.stdin.take());
            let _ = child.kill();
            let _ = child.wait();
            let _ = reader_thread.join();
            panic!(
                "child process {expected_pid} did not emit LOCKED <pid> within {:?}: {err}",
                CHILD_IO_TIMEOUT
            );
        }
    };
    assert_eq!(
        child_pid, expected_pid,
        "child LOCKED pid must match spawned OS pid"
    );

    ChildHolder {
        child,
        eof_rx,
        reader_thread: Some(reader_thread),
        pid: child_pid,
        released: false,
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

#[test]
fn extract_locked_pid_parses_both_clean_and_libtest_prefixed_lines() {
    assert_eq!(extract_locked_pid("LOCKED 12345\n"), Some(12345));
    assert_eq!(
        extract_locked_pid("test instance_lock_two_real_processes ... LOCKED 67890\n"),
        Some(67890)
    );
    assert_eq!(extract_locked_pid("running 1 test\n"), None);
    assert_eq!(extract_locked_pid("LOCKED abc\n"), None);
}
