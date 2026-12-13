use std::fmt;
use std::ops::Deref;
use std::path::PathBuf;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::event::{BackendEvent, EventName};

/// Loại giao diện đang vận hành backend.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum UiKind {
    Tauri,
    Gpui,
    Headless,
}

impl UiKind {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Tauri => "tauri",
            Self::Gpui => "gpui",
            Self::Headless => "headless",
        }
    }
}

impl fmt::Display for UiKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// Nội dung thông báo hệ thống do backend yêu cầu hiển thị.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct Notification {
    pub title: String,
    pub body: String,
}

impl Notification {
    pub fn new(title: impl Into<String>, body: impl Into<String>) -> Self {
        Self {
            title: title.into(),
            body: body.into(),
        }
    }
}

/// Lỗi phát sinh từ các thao tác phía Host (mở URL, clipboard, thông báo, v.v.).
#[derive(Debug, Error)]
pub enum HostError {
    #[error("host operation is unsupported: {0}")]
    Unsupported(&'static str),
    #[error("failed to serialize event payload: {0}")]
    Serialize(#[from] serde_json::Error),
    #[error("invalid url: {0}")]
    InvalidUrl(String),
    #[error("host I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("host operation failed: {0}")]
    Failed(String),
}

/// Giao diện trừu tượng hóa môi trường UI để backend không phụ thuộc trực tiếp vào Tauri hay GPUI.
pub trait Host: Send + Sync + 'static {
    fn emit(&self, event: BackendEvent);
    fn data_dir(&self) -> PathBuf;
    fn open_url(&self, url: &str) -> Result<(), HostError>;
    fn write_clipboard_text(&self, text: String) -> Result<(), HostError>;
    fn show_notification(&self, n: Notification) -> Result<(), HostError>;
    fn request_exit(&self, code: i32);
    fn request_restart(&self);
    fn ui_kind(&self) -> UiKind;
}

/// Tay cầm nhẹ, clone được để truyền `Host` xuyên suốt các module backend.
#[derive(Clone)]
pub struct HostCtx(Arc<dyn Host>);

impl HostCtx {
    pub fn new(host: Arc<dyn Host>) -> Self {
        Self(host)
    }

    pub fn from_host<H: Host>(host: H) -> Self {
        Self(Arc::new(host))
    }

    pub fn inner(&self) -> &Arc<dyn Host> {
        &self.0
    }

    pub fn emit(&self, event: BackendEvent) {
        self.0.emit(event);
    }

    pub fn emit_json(
        &self,
        name: impl Into<EventName>,
        payload: impl Serialize,
    ) -> Result<(), serde_json::Error> {
        let event = BackendEvent::all(name, payload)?;
        self.0.emit(event);
        Ok(())
    }

    pub fn emit_json_to_window(
        &self,
        label: impl Into<String>,
        name: impl Into<EventName>,
        payload: impl Serialize,
    ) -> Result<(), serde_json::Error> {
        let event = BackendEvent::to_window(label, name, payload)?;
        self.0.emit(event);
        Ok(())
    }
}

impl Deref for HostCtx {
    type Target = dyn Host;

    fn deref(&self) -> &Self::Target {
        self.0.as_ref()
    }
}

impl fmt::Debug for HostCtx {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("HostCtx")
            .field("ui_kind", &self.0.ui_kind())
            .field("data_dir", &self.0.data_dir())
            .finish()
    }
}
