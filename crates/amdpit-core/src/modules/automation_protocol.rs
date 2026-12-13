//! Giao thức tự động hóa theo phiên bản dùng chung giữa ứng dụng Desktop AMD+Pit và `amdpit-cli` (tác giả: AMD+).

use serde::{Deserialize, Serialize};
use serde_json::Value;

macro_rules! platforms {
    ($($(#[$attribute:meta])* $variant:ident => $name:literal),+ $(,)?) => {
        #[derive(Debug, Copy, Clone, PartialEq, Eq, Serialize, Deserialize)]
        pub enum AccountPlatform {
            $($(#[$attribute])* #[serde(rename = $name)] $variant),+
        }

        impl AccountPlatform {
            pub const ALL: &'static [Self] = &[$($(#[$attribute])* Self::$variant),+];

            pub fn as_str(self) -> &'static str {
                match self { $($(#[$attribute])* Self::$variant => $name),+ }
            }
        }
    };
}

platforms! {
    Antigravity => "antigravity",
    AntigravityIde => "antigravity_ide",
    #[cfg(target_os = "macos")]
    GeminiDesktop => "gemini_desktop",
    T3Code => "t3code",
    Codex => "codex",
    Claude => "claude_manager",
    Zed => "zed",
    Copilot => "github-copilot",
    Windsurf => "windsurf",
    Kiro => "kiro",
    Cursor => "cursor",
    Grok => "grok",
    Codebuddy => "codebuddy",
    CodebuddyCn => "codebuddy_cn",
    Qoder => "qoder",
    QoderCn => "qoder_cn",
    Zcode => "zcode",
    Trae => "trae",
    TraeSolo => "trae_solo",
    TraeCn => "trae_cn",
    TraeSoloCn => "trae_solo_cn",
    Workbuddy => "workbuddy",
    WorkbuddyAi => "workbuddy_ai",
    Minimax => "minimaxcode",
}

pub const VERSION: u32 = 1;
pub const REQUEST_TYPE: &str = "request.automation";
pub const RESPONSE_TYPE: &str = "response.automation";
pub const CODEBUDDY_CN_CLI_TARGET: &str = "codebuddy_cn_cli";
pub const CLIENT_ACTIONS_FEATURE: &str = "client_actions_v1";
pub const HANDOFF_MESH_FEATURE: &str = "handoff_mesh_v1";

impl AccountPlatform {
    fn requires_client_actions(self) -> bool {
        match self {
            #[cfg(target_os = "macos")]
            Self::GeminiDesktop => true,
            Self::T3Code => true,
            _ => false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(
    tag = "operation",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum Operation {
    Health,
    Platforms,
    List {
        platform: AccountPlatform,
    },
    ListCodebuddyCnCli,
    Quota {
        platform: AccountPlatform,
        account_id: String,
        #[serde(default)]
        refresh: bool,
    },
    CodebuddyCnCliQuota {
        account_id: String,
        #[serde(default)]
        refresh: bool,
    },
    Switch {
        platform: AccountPlatform,
        account_id: String,
    },
    SwitchAndStart {
        platform: AccountPlatform,
        account_id: String,
    },
    CodexDefaultStatus,
    T3CodeInstances,
    T3CodeProviders {
        t3_instance_id: Option<String>,
        driver: Option<String>,
    },
    T3CodeSwitchProvider {
        t3_instance_id: Option<String>,
        driver: String,
        provider_instance_id: Option<String>,
        account_id: String,
    },
    LaunchCodebuddyCnCli {
        account_id: String,
    },
    ApiMembers,
    ApiAdd {
        account_ids: Vec<String>,
    },
    ApiRemove {
        account_ids: Vec<String>,
    },
    HandoffCheckPending {
        workspace_path: String,
        #[serde(default)]
        consumer_app: Option<String>,
    },
    HandoffGetSnapshot {
        #[serde(default)]
        snapshot_id: Option<String>,
        #[serde(default)]
        workspace_path: Option<String>,
    },
    HandoffCreateSnapshot {
        workspace_path: String,
        source_app: String,
        #[serde(default)]
        source_session_id: Option<String>,
        #[serde(default)]
        goal: Option<String>,
        #[serde(default)]
        summary: Option<String>,
        #[serde(default)]
        completed_work: Vec<String>,
        #[serde(default)]
        next_steps: Vec<String>,
        #[serde(default)]
        active_files: Vec<String>,
        #[serde(default)]
        use_transcript_extractor: bool,
    },
    HandoffClaimSnapshot {
        snapshot_id: String,
        consumer_app: String,
    },
    MeshRegisterAgent {
        workspace_path: String,
        app_kind: String,
        role: String,
        #[serde(default)]
        status: Option<String>,
        #[serde(default)]
        context_percent: Option<f64>,
    },
    MeshPublishArtifact {
        workspace_path: String,
        author_app: String,
        kind: String,
        title: String,
        content: String,
        #[serde(default)]
        file_refs: Vec<String>,
    },
    MeshListArtifacts {
        workspace_path: String,
        #[serde(default)]
        kind: Option<String>,
        #[serde(default)]
        author_app: Option<String>,
        #[serde(default)]
        limit: Option<usize>,
    },
    MeshGetArtifact {
        artifact_id: String,
    },
    MeshDelegateTask {
        workspace_path: String,
        from_app: String,
        target_app: String,
        title: String,
        instructions: String,
        #[serde(default)]
        artifact_ids: Vec<String>,
        #[serde(default)]
        handoff_id: Option<String>,
        #[serde(default)]
        priority: Option<String>,
    },
    MeshPollTasks {
        workspace_path: String,
        #[serde(default)]
        target_app: Option<String>,
        #[serde(default)]
        status: Option<String>,
    },
    MeshUpdateTask {
        task_id: String,
        agent_app: String,
        status: String,
        #[serde(default)]
        result_summary: Option<String>,
        #[serde(default)]
        modified_files: Vec<String>,
    },
    MeshLockFiles {
        workspace_path: String,
        owner_app: String,
        owner_role: String,
        paths: Vec<String>,
        #[serde(default)]
        ttl_minutes: Option<u64>,
    },
    MeshReleaseFiles {
        workspace_path: String,
        owner_app: String,
        #[serde(default)]
        paths: Option<Vec<String>>,
    },
    MeshSendNote {
        workspace_path: String,
        from_app: String,
        to_app: String,
        message: String,
        #[serde(default)]
        thread_id: Option<String>,
    },
    MeshReadNotes {
        workspace_path: String,
        recipient_app: String,
        #[serde(default)]
        unread_only: bool,
    },
}

impl Operation {
    pub fn required_feature(&self) -> Option<&'static str> {
        match self {
            Self::HandoffCheckPending { .. }
            | Self::HandoffGetSnapshot { .. }
            | Self::HandoffCreateSnapshot { .. }
            | Self::HandoffClaimSnapshot { .. }
            | Self::MeshRegisterAgent { .. }
            | Self::MeshPublishArtifact { .. }
            | Self::MeshListArtifacts { .. }
            | Self::MeshGetArtifact { .. }
            | Self::MeshDelegateTask { .. }
            | Self::MeshPollTasks { .. }
            | Self::MeshUpdateTask { .. }
            | Self::MeshLockFiles { .. }
            | Self::MeshReleaseFiles { .. }
            | Self::MeshSendNote { .. }
            | Self::MeshReadNotes { .. } => return Some(HANDOFF_MESH_FEATURE),
            _ => {}
        }
        let required = match self {
            Self::Health
            | Self::SwitchAndStart { .. }
            | Self::CodexDefaultStatus
            | Self::T3CodeInstances
            | Self::T3CodeProviders { .. }
            | Self::T3CodeSwitchProvider { .. } => true,
            Self::List { platform }
            | Self::Quota { platform, .. }
            | Self::Switch { platform, .. } => platform.requires_client_actions(),
            _ => false,
        };
        required.then_some(CLIENT_ACTIONS_FEATURE)
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    pub version: u32,
    pub request_id: String,
    pub auth_token: String,
    pub command: Operation,
}

impl std::fmt::Debug for Request {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("Request")
            .field("version", &self.version)
            .field("request_id", &self.request_id)
            .field("command", &self.command)
            .finish_non_exhaustive()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reply {
    pub version: u32,
    pub request_id: String,
    #[serde(flatten)]
    pub outcome: Outcome,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum Outcome {
    Ok { data: Value },
    Error { code: String, message: String },
}
