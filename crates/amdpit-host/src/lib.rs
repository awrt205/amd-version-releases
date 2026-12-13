pub mod coalesce;
pub mod event;
pub mod host;
pub mod instance_lock;
pub mod runtime;
#[cfg(any(test, feature = "test-support"))]
pub mod testing;

pub use coalesce::EventCoalescer;
pub use event::{BackendEvent, EventName, EventTarget};
pub use host::{Host, HostCtx, HostError, Notification, UiKind};
pub use instance_lock::{InstanceLock, InstanceLockError, LockInfo};
pub use runtime::{BridgeError, RuntimeBridge};
#[cfg(any(test, feature = "test-support"))]
pub use testing::RecordingHost;

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use crate::{BackendEvent, EventTarget, Host, HostCtx, Notification, RecordingHost, UiKind};

    #[test]
    fn host_ctx_clone_shares_single_recording_host() {
        let recorder = Arc::new(RecordingHost::new().with_ui_kind(UiKind::Tauri));
        let ctx_a = HostCtx::new(recorder.clone());
        let ctx_b = ctx_a.clone();

        ctx_a.emit(BackendEvent::all("quota:refresh", 100).expect("event"));
        ctx_b
            .emit_json("account:active", serde_json::json!({ "email": "a@b.c" }))
            .expect("emit_json");
        ctx_b
            .emit_json_to_window("floating", "card:ping", true)
            .expect("emit_json_to_window");
        ctx_a
            .show_notification(Notification::new("AMD+", "Done"))
            .expect("notification");
        ctx_b.open_url("https://amd.local").expect("open_url");
        ctx_a
            .write_clipboard_text("token-123".to_owned())
            .expect("clipboard");
        ctx_a.request_exit(0);
        ctx_b.request_restart();

        assert_eq!(ctx_a.ui_kind(), UiKind::Tauri);
        assert_eq!(ctx_a.data_dir(), ctx_b.data_dir());
        assert!(ctx_a.data_dir().starts_with(std::env::temp_dir()));

        let events = recorder.events();
        assert_eq!(events.len(), 3);
        assert_eq!(events[0].name.as_str(), "quota:refresh");
        assert_eq!(events[1].name.as_str(), "account:active");
        assert_eq!(events[2].target, EventTarget::Window("floating".to_owned()));

        assert_eq!(
            recorder.notifications(),
            vec![Notification::new("AMD+", "Done")]
        );
        assert_eq!(recorder.opened_urls(), vec!["https://amd.local"]);
        assert_eq!(recorder.clipboard_writes(), vec!["token-123"]);
        assert_eq!(recorder.exit_codes(), vec![0]);
        assert_eq!(recorder.restart_count(), 1);
    }

    #[test]
    fn recording_host_temp_dir_is_cleaned_up_on_drop() {
        let dir = {
            let host = RecordingHost::new();
            let dir = host.data_dir();
            assert!(dir.exists());
            dir
        };
        assert!(!dir.exists());
    }
}
