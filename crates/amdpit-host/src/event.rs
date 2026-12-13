use std::borrow::Cow;
use std::fmt;

use serde::{Deserialize, Serialize};

/// Tên sự kiện phát từ backend tới UI.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct EventName(Cow<'static, str>);

impl EventName {
    pub const fn new_static(name: &'static str) -> Self {
        Self(Cow::Borrowed(name))
    }

    pub fn as_str(&self) -> &str {
        self.0.as_ref()
    }
}

impl From<&'static str> for EventName {
    fn from(value: &'static str) -> Self {
        Self(Cow::Borrowed(value))
    }
}

impl From<String> for EventName {
    fn from(value: String) -> Self {
        Self(Cow::Owned(value))
    }
}

impl From<Cow<'static, str>> for EventName {
    fn from(value: Cow<'static, str>) -> Self {
        Self(value)
    }
}

impl AsRef<str> for EventName {
    fn as_ref(&self) -> &str {
        self.as_str()
    }
}

impl fmt::Display for EventName {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// Đích nhận sự kiện từ backend.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum EventTarget {
    All,
    Window(String),
}

/// Sự kiện trung lập phát từ backend sang UI (Tauri / GPUI / Headless).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BackendEvent {
    pub name: EventName,
    pub payload: serde_json::Value,
    pub target: EventTarget,
}

impl BackendEvent {
    pub fn all(
        name: impl Into<EventName>,
        payload: impl Serialize,
    ) -> Result<Self, serde_json::Error> {
        let value = serde_json::to_value(payload)?;
        Ok(Self {
            name: name.into(),
            payload: value,
            target: EventTarget::All,
        })
    }

    pub fn to_window(
        label: impl Into<String>,
        name: impl Into<EventName>,
        payload: impl Serialize,
    ) -> Result<Self, serde_json::Error> {
        let value = serde_json::to_value(payload)?;
        Ok(Self {
            name: name.into(),
            payload: value,
            target: EventTarget::Window(label.into()),
        })
    }

    pub fn from_value(
        name: impl Into<EventName>,
        payload: serde_json::Value,
        target: EventTarget,
    ) -> Self {
        Self {
            name: name.into(),
            payload,
            target,
        }
    }
}
