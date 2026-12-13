use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use amdpit_host::{
    BackendEvent, BridgeError, EventCoalescer, EventName, EventTarget, InstanceLock,
    InstanceLockError, LockInfo, RuntimeBridge, UiKind,
};
use serde::Serialize;

static TEST_DIR_SEQ: AtomicU64 = AtomicU64::new(0);

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    fn new(label: &str) -> Self {
        let seq = TEST_DIR_SEQ.fetch_add(1, Ordering::Relaxed);
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let path = std::env::temp_dir().join(format!(
            "amdpit-host-test-{label}-{}-{nanos}-{seq}",
            std::process::id()
        ));
        fs::create_dir_all(&path).expect("failed to create temp dir for test");
        Self { path }
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

#[derive(Serialize)]
struct SamplePayload<'a> {
    account: &'a str,
    quota_pct: u8,
}

#[test]
fn backend_event_serializes_and_event_name_hashes_consistently() {
    let event = BackendEvent::all(
        "quota:updated",
        SamplePayload {
            account: "acc-1",
            quota_pct: 82,
        },
    )
    .expect("serialize all event");

    assert_eq!(event.name.as_str(), "quota:updated");
    assert_eq!(event.target, EventTarget::All);
    assert_eq!(
        event.payload,
        serde_json::json!({ "account": "acc-1", "quota_pct": 82 })
    );

    let win_event = BackendEvent::to_window("floating", String::from("quota:updated"), 42)
        .expect("serialize window event");
    assert_eq!(win_event.target, EventTarget::Window("floating".to_owned()));
    assert_eq!(win_event.payload, serde_json::json!(42));

    let borrowed = EventName::from("quota:updated");
    let owned = EventName::from(String::from("quota:updated"));
    assert_eq!(borrowed, owned);

    let mut set = HashSet::new();
    set.insert(borrowed);
    assert!(set.contains(&owned));
}

#[test]
fn runtime_bridge_runs_without_tokio_context_and_reports_panic() {
    assert!(
        tokio::runtime::Handle::try_current().is_err(),
        "test thread must not have a tokio context"
    );

    let bridge = RuntimeBridge::global();
    assert!(std::ptr::eq(bridge, RuntimeBridge::global()));

    let value = futures::executor::block_on(bridge.run(async {
        tokio::task::yield_now().await;
        21 * 2
    }))
    .expect("bridge.run should resolve ok");
    assert_eq!(value, 42);

    let err = futures::executor::block_on(bridge.run(async {
        panic!("boom-from-tokio-task");
    }))
    .expect_err("panicking task should return BridgeError");
    match err {
        BridgeError::Panicked(msg) => assert!(
            msg.contains("boom-from-tokio-task"),
            "unexpected panic message: {msg}"
        ),
        other => panic!("expected BridgeError::Panicked, got {other:?}"),
    }
}

#[test]
fn instance_lock_prevents_double_acquire_reports_pid_and_reacquires_after_drop() {
    let dir = TempDirGuard::new("instance-lock");

    let first = InstanceLock::acquire(&dir.path, UiKind::Tauri).expect("first acquire should pass");
    assert_eq!(first.info().pid, std::process::id());
    assert_eq!(first.info().ui, UiKind::Tauri);
    assert!(first.info_published());
    assert!(first.path().ends_with(".app-instance.lock"));

    let second = InstanceLock::acquire(&dir.path, UiKind::Gpui);
    match second {
        Err(InstanceLockError::AlreadyHeld { info }) => {
            let info = info.expect("lock holder info should be readable");
            assert_eq!(info.pid, std::process::id());
            assert_eq!(info.ui, UiKind::Tauri);
            assert!(info.since > 0);
        }
        other => panic!("expected AlreadyHeld, got {other:?}"),
    }

    let lock_path = first.path().to_path_buf();
    drop(first);

    assert!(
        lock_path.exists(),
        "lock file must not be deleted on drop to avoid races"
    );
    let raw = fs::read_to_string(&lock_path).expect("lock file should be readable after drop");
    assert!(
        !raw.contains('\n'),
        "lock file payload should be single-line JSON: {raw:?}"
    );
    let parsed: LockInfo = serde_json::from_str(&raw).expect("valid single-line LockInfo JSON");
    assert_eq!(parsed.pid, std::process::id());
    assert_eq!(parsed.ui, UiKind::Tauri);

    let reacquired =
        InstanceLock::acquire(&dir.path, UiKind::Gpui).expect("reacquire after drop should pass");
    assert_eq!(reacquired.info().ui, UiKind::Gpui);
    assert_eq!(reacquired.info().pid, std::process::id());
    assert!(reacquired.info_published());
}

#[test]
fn runtime_bridge_run_aborts_task_when_future_is_dropped() {
    struct DropSignal(Option<futures::channel::oneshot::Sender<()>>);
    impl Drop for DropSignal {
        fn drop(&mut self) {
            if let Some(tx) = self.0.take() {
                let _ = tx.send(());
            }
        }
    }

    let bridge = RuntimeBridge::global();
    let (started_tx, started_rx) = futures::channel::oneshot::channel::<()>();
    let (dropped_tx, dropped_rx) = futures::channel::oneshot::channel::<()>();

    let run_fut = bridge.run(async move {
        let _guard = DropSignal(Some(dropped_tx));
        let _ = started_tx.send(());
        futures::future::pending::<()>().await;
    });

    futures::executor::block_on(started_rx).expect("task should have started on tokio runtime");
    drop(run_fut);
    futures::executor::block_on(dropped_rx)
        .expect("dropping RuntimeBridge::run future must abort the tokio task");
}

#[test]
fn runtime_bridge_run_detached_continues_after_future_is_dropped() {
    let bridge = RuntimeBridge::global();
    let (started_tx, started_rx) = futures::channel::oneshot::channel::<()>();
    let (release_tx, release_rx) = futures::channel::oneshot::channel::<()>();
    let (finished_tx, finished_rx) = futures::channel::oneshot::channel::<u32>();

    let detached_fut = bridge.run_detached(async move {
        let _ = started_tx.send(());
        let _ = release_rx.await;
        let _ = finished_tx.send(99);
        99
    });

    futures::executor::block_on(started_rx).expect("detached task should start");
    drop(detached_fut);
    release_tx
        .send(())
        .expect("detached task must remain alive after future drop");
    let value = futures::executor::block_on(finished_rx)
        .expect("detached task must finish independently");
    assert_eq!(value, 99);
}

#[test]
fn instance_lock_rejects_oversized_metadata_file() {
    let dir = TempDirGuard::new("oversized-metadata");
    let oversized = format!(
        "{}{}",
        " ".repeat(64 * 1024),
        r#"{"pid":12345,"ui":"gpui","since":1700000000000}"#
    );
    fs::write(dir.path.join(".app-instance.lock"), &oversized).expect("write oversized lock file");
    #[cfg(windows)]
    fs::write(dir.path.join(".app-instance.lock.info"), &oversized)
        .expect("write oversized mirror file");

    assert_eq!(InstanceLock::read_info(&dir.path), None);
}

#[test]
fn event_coalescer_keeps_latest_payload_and_preserves_first_seen_order() {
    let mut coalescer = EventCoalescer::new();

    coalescer.push(BackendEvent::all("quota:tick", 1).expect("ev 1"));
    coalescer.push(BackendEvent::all("log:append", "line-a").expect("ev 2"));
    coalescer.push(BackendEvent::all("quota:tick", 2).expect("ev 3"));
    coalescer.push(BackendEvent::to_window("main", "quota:tick", 99).expect("ev 4"));
    coalescer.push(BackendEvent::all("quota:tick", 3).expect("ev 5"));
    coalescer.push(BackendEvent::all("status:sync", true).expect("ev 6"));

    assert_eq!(coalescer.len(), 4);

    let drained = coalescer.drain();
    assert!(coalescer.is_empty());
    assert_eq!(drained.len(), 4);

    assert_eq!(drained[0].name.as_str(), "quota:tick");
    assert_eq!(drained[0].target, EventTarget::All);
    assert_eq!(drained[0].payload, serde_json::json!(3));

    assert_eq!(drained[1].name.as_str(), "log:append");
    assert_eq!(drained[1].target, EventTarget::All);
    assert_eq!(drained[1].payload, serde_json::json!("line-a"));

    assert_eq!(drained[2].name.as_str(), "quota:tick");
    assert_eq!(drained[2].target, EventTarget::Window("main".to_owned()));
    assert_eq!(drained[2].payload, serde_json::json!(99));

    assert_eq!(drained[3].name.as_str(), "status:sync");
    assert_eq!(drained[3].payload, serde_json::json!(true));
}

#[cfg(feature = "test-support")]
#[test]
fn host_ctx_clone_shares_recording_host_via_test_support_feature() {
    use std::sync::Arc;
    use amdpit_host::{HostCtx, Notification, RecordingHost};

    let recorder = Arc::new(RecordingHost::new().with_ui_kind(UiKind::Gpui));
    let ctx1 = HostCtx::new(recorder.clone());
    let ctx2 = ctx1.clone();

    ctx1.emit_json("account:switched", serde_json::json!({ "id": "a1" }))
        .expect("emit_json");
    ctx2.show_notification(Notification::new("AMD+", "Switched"))
        .expect("show_notification");
    ctx2.open_url("https://example.com").expect("open_url");
    ctx1.write_clipboard_text("copied".to_owned())
        .expect("clipboard");
    ctx1.request_exit(0);
    ctx2.request_restart();

    assert_eq!(ctx1.ui_kind(), UiKind::Gpui);
    assert_eq!(ctx1.data_dir(), ctx2.data_dir());
    assert!(ctx1.data_dir().starts_with(std::env::temp_dir()));
    assert_eq!(recorder.events().len(), 1);
    assert_eq!(recorder.events()[0].name.as_str(), "account:switched");
    assert_eq!(recorder.notifications().len(), 1);
    assert_eq!(recorder.notifications()[0].title, "AMD+");
    assert_eq!(recorder.opened_urls(), vec!["https://example.com"]);
    assert_eq!(recorder.clipboard_writes(), vec!["copied"]);
    assert_eq!(recorder.exit_codes(), vec![0]);
    assert_eq!(recorder.restart_count(), 1);
}
