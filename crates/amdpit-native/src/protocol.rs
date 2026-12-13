use serde::{Deserialize, Serialize};

/// Newtype identifiers per GPUI / AGENT.md type safety standard.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct PlatformId(pub String);

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct AccountId(pub String);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct RequestId(pub u64);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    Dark,
    Light,
}

impl Default for ThemeMode {
    fn default() -> Self {
        Self::Dark
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaMetric {
    pub label: String,
    pub percent: f32,
    pub detail: Option<String>,
    pub reset_text: Option<String>,
}

impl PartialEq for QuotaMetric {
    fn eq(&self, other: &Self) -> bool {
        let Self {
            label,
            percent,
            detail,
            reset_text,
        } = self;
        label == &other.label
            && percent.to_bits() == other.percent.to_bits()
            && detail == &other.detail
            && reset_text == &other.reset_text
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FloatingCardAccountItem {
    pub id: AccountId,
    pub display_name: String,
    pub masked_name: String,
    pub tier_label: Option<String>,
    pub is_current: bool,
    pub is_recommended: bool,
    pub quotas: Vec<QuotaMetric>,
    pub error_message: Option<String>,
}

impl PartialEq for FloatingCardAccountItem {
    fn eq(&self, other: &Self) -> bool {
        let Self {
            id,
            display_name,
            masked_name,
            tier_label,
            is_current,
            is_recommended,
            quotas,
            error_message,
        } = self;
        id == &other.id
            && display_name == &other.display_name
            && masked_name == &other.masked_name
            && tier_label == &other.tier_label
            && is_current == &other.is_current
            && is_recommended == &other.is_recommended
            && quotas == &other.quotas
            && error_message == &other.error_message
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformTab {
    pub id: PlatformId,
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceContextInfo {
    pub platform_id: PlatformId,
    pub instance_id: String,
    pub instance_name: String,
    pub bound_account_id: AccountId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientInitStatus {
    pub active: bool,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FloatingCardSnapshot {
    pub platforms: Vec<PlatformTab>,
    pub selected_platform: PlatformId,
    pub accounts: Vec<FloatingCardAccountItem>,
    pub theme: ThemeMode,
    pub background_opacity: f64,
    pub minimal: bool,
    pub always_on_top: bool,
    pub privacy_mode: bool,
    pub reduced_motion: bool,
    pub confirm_on_close: bool,
    pub instance_context: Option<InstanceContextInfo>,
    pub client_init_status: Option<ClientInitStatus>,
    pub status_error: Option<String>,
    pub position_x: Option<i32>,
    pub position_y: Option<i32>,
}

impl Default for FloatingCardSnapshot {
    fn default() -> Self {
        Self {
            platforms: vec![PlatformTab {
                id: PlatformId("antigravity".into()),
                label: "Antigravity".into(),
            }],
            selected_platform: PlatformId("antigravity".into()),
            accounts: Vec::new(),
            theme: ThemeMode::Dark,
            background_opacity: 0.92,
            minimal: false,
            always_on_top: true,
            privacy_mode: false,
            reduced_motion: false,
            confirm_on_close: true,
            instance_context: None,
            client_init_status: None,
            status_error: None,
            position_x: None,
            position_y: None,
        }
    }
}

impl PartialEq for FloatingCardSnapshot {
    fn eq(&self, other: &Self) -> bool {
        let Self {
            platforms,
            selected_platform,
            accounts,
            theme,
            background_opacity,
            minimal,
            always_on_top,
            privacy_mode,
            reduced_motion,
            confirm_on_close,
            instance_context,
            client_init_status,
            status_error,
            position_x,
            position_y,
        } = self;
        platforms == &other.platforms
            && selected_platform == &other.selected_platform
            && accounts == &other.accounts
            && theme == &other.theme
            && background_opacity.to_bits() == other.background_opacity.to_bits()
            && minimal == &other.minimal
            && always_on_top == &other.always_on_top
            && privacy_mode == &other.privacy_mode
            && reduced_motion == &other.reduced_motion
            && confirm_on_close == &other.confirm_on_close
            && instance_context == &other.instance_context
            && client_init_status == &other.client_init_status
            && status_error == &other.status_error
            && position_x == &other.position_x
            && position_y == &other.position_y
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum HostToNative {
    Snapshot {
        state: Box<FloatingCardSnapshot>,
    },
    ActionResult {
        req_id: RequestId,
        ok: bool,
        error: Option<String>,
    },
    Show,
    Hide,
    Shutdown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum FloatingCardAction {
    SelectPlatform { platform: PlatformId },
    SwitchAccount { platform: PlatformId, account_id: AccountId },
    RefreshAccount { platform: PlatformId, account_id: AccountId },
    RefreshPlatform { platform: PlatformId },
    ToggleAlwaysOnTop { enabled: bool },
    ToggleMinimal { minimal: bool },
    CycleOpacity { next_opacity: f64 },
    TogglePrivacy { enabled: bool },
    OpenMainWindow { platform: PlatformId },
    SetConfirmOnClose { enabled: bool },
    RequestClose,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum NativeToHost {
    Ready {
        pid: u32,
        version: String,
    },
    Action {
        req_id: RequestId,
        action: FloatingCardAction,
    },
    PositionChanged {
        x: i32,
        y: i32,
    },
    Closed,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn protocol_roundtrip_snapshot_and_action() {
        let snap = FloatingCardSnapshot::default();
        let msg = HostToNative::Snapshot {
            state: Box::new(snap.clone()),
        };
        let encoded = serde_json::to_string(&msg).expect("serialize snapshot");
        let decoded: HostToNative = serde_json::from_str(&encoded).expect("deserialize snapshot");
        match decoded {
            HostToNative::Snapshot { state } => assert_eq!(*state, snap),
            other => panic!("unexpected variant: {other:?}"),
        }

        let action = NativeToHost::Action {
            req_id: RequestId(7),
            action: FloatingCardAction::SwitchAccount {
                platform: PlatformId("codex".into()),
                account_id: AccountId("acc-1".into()),
            },
        };
        let action_json = serde_json::to_string(&action).expect("serialize action");
        let action_decoded: NativeToHost =
            serde_json::from_str(&action_json).expect("deserialize action");
        match action_decoded {
            NativeToHost::Action { req_id, .. } => assert_eq!(req_id, RequestId(7)),
            other => panic!("unexpected action variant: {other:?}"),
        }
    }

    #[test]
    fn snapshot_equality_detects_opacity_and_minimal_changes() {
        let a = FloatingCardSnapshot::default();
        let mut b = a.clone();
        assert_eq!(a, b);
        b.minimal = true;
        assert_ne!(a, b);
        b.minimal = false;
        b.background_opacity = 0.75;
        assert_ne!(a, b);
    }
}
