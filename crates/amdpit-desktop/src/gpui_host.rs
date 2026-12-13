//! Cài đặt `amdpit_host::Host` cho vỏ ứng dụng GPUI (`GpuiHost`).
//!
//! Mọi sự kiện từ backend (`BackendEvent`) và yêu cầu thao tác UI (clipboard, mở URL,
//! thoát/khởi động lại) đều đi qua `async_channel` để foreground executor của GPUI xử lý
//! an toàn, không bao giờ mượn `App` trực tiếp từ luồng nền.

use std::path::PathBuf;
use std::sync::Arc;

use amdpit_host::{BackendEvent, Host, HostCtx, HostError, Notification, RuntimeBridge, UiKind};
use async_channel::{Receiver, Sender};

/// Lệnh điều khiển từ backend gửi về luồng giao diện chính (foreground GPUI).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HostUiCommand {
    OpenUrl(String),
    WriteClipboardText(String),
    RequestExit(i32),
    RequestRestart,
}

/// Đầu nhận dùng cho vòng lặp nền trên foreground GPUI (`cx.spawn`).
#[derive(Debug)]
pub struct GpuiHostChannels {
    pub events: Receiver<BackendEvent>,
    pub commands: Receiver<HostUiCommand>,
}

/// Bản cài đặt `Host` dùng cho ứng dụng GPUI.
#[derive(Debug)]
pub struct GpuiHost {
    data_dir: PathBuf,
    event_tx: Sender<BackendEvent>,
    command_tx: Sender<HostUiCommand>,
}

impl GpuiHost {
    pub fn new(data_dir: PathBuf) -> (Self, GpuiHostChannels) {
        // Kênh có giới hạn lớn vừa đủ tránh tăng bộ nhớ vô hạn khi UI đang ẩn.
        let (event_tx, events) = async_channel::bounded(2048);
        let (command_tx, commands) = async_channel::bounded(256);
        let host = Self {
            data_dir,
            event_tx,
            command_tx,
        };
        (host, GpuiHostChannels { events, commands })
    }

    pub fn into_ctx(self) -> HostCtx {
        HostCtx::new(Arc::new(self))
    }

    fn send_command(&self, command: HostUiCommand) -> Result<(), HostError> {
        self.command_tx
            .try_send(command)
            .map_err(|err| HostError::Failed(format!("Hàng đợi lệnh GPUI không sẵn sàng: {err}")))
    }
}

impl Host for GpuiHost {
    fn emit(&self, event: BackendEvent) {
        // Khi kênh đầy (UI bận/ẩn lâu), bỏ qua sự kiện mới thay vì chặn luồng backend.
        let _ = self.event_tx.try_send(event);
    }

    fn data_dir(&self) -> PathBuf {
        self.data_dir.clone()
    }

    fn open_url(&self, url: &str) -> Result<(), HostError> {
        self.send_command(HostUiCommand::OpenUrl(url.to_string()))
    }

    fn write_clipboard_text(&self, text: String) -> Result<(), HostError> {
        self.send_command(HostUiCommand::WriteClipboardText(text))
    }

    fn show_notification(&self, notification: Notification) -> Result<(), HostError> {
        let title = notification.title;
        let body = notification.body;
        drop(RuntimeBridge::global().spawn_blocking(move || {
            if let Err(err) = notify_rust::Notification::new()
                .summary(&title)
                .body(&body)
                .show()
            {
                amdpit_tools_lib::boot::log_warn(&format!(
                    "[GpuiHost] Gửi thông báo hệ thống thất bại: {err}"
                ));
            }
        }));
        Ok(())
    }

    fn request_exit(&self, code: i32) {
        let _ = self.send_command(HostUiCommand::RequestExit(code));
    }

    fn request_restart(&self) {
        let _ = self.send_command(HostUiCommand::RequestRestart);
    }

    fn ui_kind(&self) -> UiKind {
        UiKind::Gpui
    }
}
