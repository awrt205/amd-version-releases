use std::io::Write;
use std::sync::atomic::{AtomicU64, Ordering};

use gpui::{Context, Task, WeakEntity};

use crate::protocol::{
    AccountId, FloatingCardAction, FloatingCardSnapshot, HostToNative, NativeToHost, RequestId,
};

static NEXT_REQ_ID: AtomicU64 = AtomicU64::new(1);
const OPACITY_STEPS: [f64; 5] = [1.0, 0.92, 0.82, 0.70, 0.55];

pub struct FloatingCardModel {
    pub snapshot: FloatingCardSnapshot,
    pub busy_account_id: Option<AccountId>,
    pub busy_platform: bool,
    pub confirm_close_open: bool,
    pub last_error: Option<String>,
    _ipc_task: Option<Task<()>>,
}

impl FloatingCardModel {
    pub fn new(
        rx: async_channel::Receiver<HostToNative>,
        cx: &mut Context<Self>,
    ) -> Self {
        let ipc_task = cx.spawn(async move |this: WeakEntity<Self>, cx| {
            while let Ok(message) = rx.recv().await {
                let should_quit = matches!(message, HostToNative::Shutdown);
                let update_res = this.update(cx, |model, cx| {
                    model.handle_host_message(message, cx);
                });
                if should_quit || update_res.is_err() {
                    let _ = cx.update(|app| app.quit());
                    break;
                }
            }
            let _ = cx.update(|app| app.quit());
        });

        Self {
            snapshot: FloatingCardSnapshot::default(),
            busy_account_id: None,
            busy_platform: false,
            confirm_close_open: false,
            last_error: None,
            _ipc_task: Some(ipc_task),
        }
    }

    fn handle_host_message(&mut self, message: HostToNative, cx: &mut Context<Self>) {
        match message {
            HostToNative::Snapshot { state } => {
                if self.snapshot != *state {
                    self.last_error = state.status_error.clone();
                    self.snapshot = *state;
                    self.busy_account_id = None;
                    self.busy_platform = false;
                    cx.notify();
                }
            }
            HostToNative::ActionResult {
                req_id: _,
                ok,
                error,
            } => {
                self.busy_account_id = None;
                self.busy_platform = false;
                if !ok {
                    self.last_error = error;
                } else {
                    self.last_error = None;
                }
                cx.notify();
            }
            HostToNative::Show => {
                cx.notify();
            }
            HostToNative::Hide => {
                self.confirm_close_open = false;
                cx.notify();
            }
            HostToNative::Shutdown => {}
        }
    }

    pub fn send_action(&mut self, action: FloatingCardAction, cx: &mut Context<Self>) {
        match &action {
            FloatingCardAction::SwitchAccount { account_id, .. }
            | FloatingCardAction::RefreshAccount { account_id, .. } => {
                self.busy_account_id = Some(account_id.clone());
                self.last_error = None;
                cx.notify();
            }
            FloatingCardAction::RefreshPlatform { .. } => {
                self.busy_platform = true;
                self.last_error = None;
                cx.notify();
            }
            FloatingCardAction::TogglePrivacy { enabled } => {
                self.snapshot.privacy_mode = *enabled;
                cx.notify();
            }
            FloatingCardAction::ToggleMinimal { minimal } => {
                self.snapshot.minimal = *minimal;
                cx.notify();
            }
            FloatingCardAction::ToggleAlwaysOnTop { enabled } => {
                self.snapshot.always_on_top = *enabled;
                cx.notify();
            }
            FloatingCardAction::CycleOpacity { next_opacity } => {
                self.snapshot.background_opacity = *next_opacity;
                cx.notify();
            }
            FloatingCardAction::SelectPlatform { platform } => {
                self.snapshot.selected_platform = platform.clone();
                cx.notify();
            }
            FloatingCardAction::OpenMainWindow { .. }
            | FloatingCardAction::SetConfirmOnClose { .. }
            | FloatingCardAction::RequestClose => {}
        }

        let req_id = RequestId(NEXT_REQ_ID.fetch_add(1, Ordering::Relaxed));
        let msg = NativeToHost::Action { req_id, action };
        write_ipc_line(&msg);
    }

    pub fn next_opacity(&self) -> f64 {
        let cur = self.snapshot.background_opacity;
        for step in OPACITY_STEPS {
            if step < cur - 0.02 {
                return step;
            }
        }
        OPACITY_STEPS[0]
    }

    pub fn cycle_platform(&mut self, delta: isize, cx: &mut Context<Self>) {
        let len = self.snapshot.platforms.len();
        if len <= 1 || self.snapshot.instance_context.is_some() {
            return;
        }
        let current_idx = self
            .snapshot
            .platforms
            .iter()
            .position(|p| p.id == self.snapshot.selected_platform)
            .unwrap_or(0);
        let next_idx = ((current_idx as isize + delta).rem_euclid(len as isize)) as usize;
        let next_platform = self.snapshot.platforms[next_idx].id.clone();
        self.send_action(
            FloatingCardAction::SelectPlatform {
                platform: next_platform,
            },
            cx,
        );
    }
}

pub fn write_ipc_line(message: &NativeToHost) {
    if let Ok(json) = serde_json::to_string(message) {
        let stdout = std::io::stdout();
        let mut handle = stdout.lock();
        let _ = writeln!(handle, "{json}");
        let _ = handle.flush();
    }
}
