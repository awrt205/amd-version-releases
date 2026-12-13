use amdpit_core::modules::automation_protocol::{Operation, Outcome};
use amdpit_core::modules::context_engine::{
    self,
    compressors::{compact_dom_snapshot, compress_terminal_logs, extract_code_skeleton, json_shape_digest},
    constants::{EXEC_PREVIEW_BYTES, STATIC_CONTEXT_INSTRUCTIONS},
    project::resolve_project,
    sandbox::{run_data_sandbox, safe_fetch_markdown},
    store::ContextStore,
};
use rmcp::handler::server::common::schema_for_output;
use rmcp::handler::server::{router::tool::ToolRouter, wrapper::Parameters};
use rmcp::model::{CallToolResult, Implementation, ServerCapabilities, ServerConfig};
use rmcp::schemars::{self, JsonSchema};
use rmcp::{tool, tool_handler, tool_router, ServerHandler, ServiceExt};
use serde::Deserialize;
use serde_json::json;

use crate::automation::{self, AccountCommand, ApiServiceCommand, RequestError};

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct PlatformInput {
    /// Exact platform or target ID returned by list_platforms.
    platform: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct AccountInput {
    /// Exact platform or target ID returned by list_platforms.
    platform: String,
    /// Saved account ID returned by list_accounts for this target.
    account_id: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct SwitchAccountInput {
    /// Exact client target ID from check_connection or list_platforms.
    platform: String,
    /// Saved account ID from list_accounts for that target.
    account_id: String,
    /// Explicitly start or restart the target. When omitted, use the existing platform switch behavior.
    #[serde(default)]
    launch_after_switch: bool,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct T3InstanceInput {
    /// ID from list_t3code_instances. Defaults to the default T3 Code instance.
    t3_instance_id: Option<String>,
    /// Limit the response to one driver when known, for example antigravity.
    driver: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct T3SwitchInput {
    /// ID from list_t3code_instances. Defaults to the default T3 Code instance.
    t3_instance_id: Option<String>,
    /// Exact driver ID from list_t3code_providers.
    driver: String,
    /// Existing provider instance ID. Omit to change the driver's default account.
    provider_instance_id: Option<String>,
    /// Eligible Amdpit account ID returned by list_t3code_providers for the driver.
    account_id: String,
}

#[derive(JsonSchema)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
struct ConnectionResult {
    connected: bool,
    protocol_version: u32,
    targets: Vec<ClientTarget>,
}

#[derive(JsonSchema)]
#[allow(dead_code)]
struct ClientTarget {
    id: String,
    launch: LaunchBehavior,
}

#[derive(JsonSchema)]
#[serde(rename_all = "snake_case")]
#[allow(dead_code)]
enum LaunchBehavior {
    /// The client normally starts or restarts as part of switching.
    Native,
    /// Switching follows platform settings. Pass launchAfterSwitch to request a launch.
    Optional,
    /// The target can dispatch a terminal session.
    Terminal,
    /// Desktop or terminal behavior depends on the saved account's sign-in type.
    DependsOnAccount,
}

#[derive(JsonSchema)]
#[serde(rename_all = "snake_case")]
#[allow(dead_code)]
enum SwitchEffect {
    ClientCredentialsApplied,
    ClientStarted,
    CliLaunchDispatched,
    AccountProfilePrepared,
}

#[derive(JsonSchema)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
struct SwitchResult {
    platform: String,
    account_id: String,
    effect: SwitchEffect,
    /// Warning codes, including client_launch_failed if the account changed but launching failed.
    warnings: Vec<String>,
}

#[derive(JsonSchema)]
#[serde(rename_all = "snake_case")]
#[allow(dead_code)]
enum T3SwitchEffect {
    ProviderAccountAppliedLive,
    ProviderBindingSaved,
    DefaultSelectionQueued,
}

#[derive(JsonSchema)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
struct CodexDefaultStatus {
    instance_id: String,
    /// Configured account binding, which may differ from the process's live login.
    bound_account_id: Option<String>,
    running: bool,
    launch_mode: String,
}

#[derive(JsonSchema)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
struct T3SwitchResult {
    t3_instance_id: String,
    driver: String,
    provider_instance_id: String,
    account_id: String,
    effect: T3SwitchEffect,
    applied_live: bool,
    restart_required: bool,
    running: bool,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct AccountIds {
    /// IDs from list_accounts for the codex platform.
    account_ids: Vec<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct MemberIds {
    /// accountId values from list_api_service_members.
    member_ids: Vec<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct HandoffCheckPendingInput {
    /// Absolute workspace/project path.
    workspace_path: String,
    /// Optional consumer app identifier (e.g. "claude", "codex", "antigravity", "cursor").
    consumer_app: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct HandoffGetSnapshotInput {
    /// Specific snapshot ID. Omit to fetch the latest snapshot for workspacePath.
    snapshot_id: Option<String>,
    /// Absolute workspace/project path when snapshotId is omitted.
    workspace_path: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct HandoffCreateSnapshotInput {
    /// Absolute workspace/project path.
    workspace_path: String,
    /// Source app identifier (e.g. "antigravity", "codex", "claude", "cursor").
    source_app: String,
    /// Optional source session ID to extract telemetry/transcript from.
    source_session_id: Option<String>,
    /// Concise goal statement of what the user is building or fixing.
    goal: Option<String>,
    /// Compact technical summary of findings, architecture, and current progress.
    summary: Option<String>,
    /// Completed steps or changes already verified.
    #[serde(default)]
    completed_work: Vec<String>,
    /// Concrete remaining next steps for the receiving AI app.
    #[serde(default)]
    next_steps: Vec<String>,
    /// Relevant file paths for the receiving AI app to inspect first.
    #[serde(default)]
    active_files: Vec<String>,
    /// Also run AMD+'s local transcript + git extractor to enrich the snapshot.
    #[serde(default = "default_true")]
    use_transcript_extractor: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct HandoffClaimSnapshotInput {
    /// Snapshot ID returned by handoff_check_pending or handoff_get_snapshot.
    snapshot_id: String,
    /// Receiving app identifier (e.g. "claude", "codex", "antigravity", "cursor").
    consumer_app: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct MeshRegisterAgentInput {
    /// Absolute workspace/project path.
    workspace_path: String,
    /// App kind (e.g. "antigravity", "codex", "claude", "cursor", "windsurf", "gemini_cli").
    app_kind: String,
    /// Short role name for this agent (e.g. "architect", "backend-builder", "reviewer").
    role: String,
    /// Optional live status: "idle", "working", "waiting", "blocked".
    status: Option<String>,
    /// Optional current context window usage percent (0-100).
    context_percent: Option<f64>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct MeshPublishArtifactInput {
    /// Absolute workspace/project path.
    workspace_path: String,
    /// Author app identifier (e.g. "codex", "antigravity", "claude").
    author_app: String,
    /// Artifact kind: "analysis", "plan", "spec", "review", "patch_summary".
    kind: String,
    /// Concise title of this shared knowledge packet.
    title: String,
    /// Markdown content summarizing findings so other AI apps avoid re-reading the whole repo.
    content: String,
    /// Key file paths referenced by this artifact.
    #[serde(default)]
    file_refs: Vec<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct MeshListArtifactsInput {
    /// Absolute workspace/project path.
    workspace_path: String,
    /// Optional filter by kind ("analysis", "plan", "spec", "review", "patch_summary").
    kind: Option<String>,
    /// Optional filter by author app.
    author_app: Option<String>,
    /// Max items to return (default 20).
    limit: Option<usize>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct MeshGetArtifactInput {
    /// Artifact ID returned by mesh_list_artifacts or mesh_poll_tasks.
    artifact_id: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct MeshDelegateTaskInput {
    /// Absolute workspace/project path.
    workspace_path: String,
    /// Delegating app identifier (e.g. "codex").
    from_app: String,
    /// Target app identifier (e.g. "antigravity", "claude", "codex", or "any").
    target_app: String,
    /// Short task title.
    title: String,
    /// Clear instructions and acceptance criteria for the target AI app.
    instructions: String,
    /// Shared artifact IDs containing prior analysis/specs to attach.
    #[serde(default)]
    artifact_ids: Vec<String>,
    /// Optional handoff snapshot ID to attach.
    handoff_id: Option<String>,
    /// Optional priority: "low", "normal", "high", "urgent".
    priority: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct MeshPollTasksInput {
    /// Absolute workspace/project path.
    workspace_path: String,
    /// Filter tasks targeting this app (also includes "any" tasks).
    target_app: Option<String>,
    /// Optional status filter ("pending", "claimed", "in_progress", "completed", "failed").
    status: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct MeshUpdateTaskInput {
    /// Task ID returned by mesh_poll_tasks or mesh_delegate_task.
    task_id: String,
    /// App identifier updating the task.
    agent_app: String,
    /// New status: "claimed", "in_progress", "completed", or "failed".
    status: String,
    /// Result summary or blocker note.
    result_summary: Option<String>,
    /// Files created or modified while executing the task.
    #[serde(default)]
    modified_files: Vec<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct MeshLockFilesInput {
    /// Absolute workspace/project path.
    workspace_path: String,
    /// App identifier acquiring the lock.
    owner_app: String,
    /// Role or agent label holding the lock.
    owner_role: String,
    /// Workspace-relative or absolute file paths to lock exclusively.
    paths: Vec<String>,
    /// Optional lease duration in minutes (default 30).
    ttl_minutes: Option<u64>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct MeshReleaseFilesInput {
    /// Absolute workspace/project path.
    workspace_path: String,
    /// App identifier releasing locks.
    owner_app: String,
    /// Specific paths to release, or omit to release all locks held by ownerApp in this workspace.
    paths: Option<Vec<String>>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct MeshSendNoteInput {
    /// Absolute workspace/project path.
    workspace_path: String,
    /// Sender app identifier.
    from_app: String,
    /// Recipient app identifier or "all".
    to_app: String,
    /// Short coordination message.
    message: String,
    /// Optional thread identifier.
    thread_id: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct MeshReadNotesInput {
    /// Absolute workspace/project path.
    workspace_path: String,
    /// Recipient app identifier (also receives "all" broadcasts).
    recipient_app: String,
    /// Only return unread notes (marks returned notes as read).
    #[serde(default = "default_true")]
    unread_only: bool,
}

struct AmdpitMcp {
    tool_router: ToolRouter<Self>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct CtxIndexInput {
    /// Absolute workspace path (defaults to current working directory).
    workspace_path: Option<String>,
    /// Local file path to index (logs, CSV, JSON, DOM snapshot, or agy-fast spill file).
    path: Option<String>,
    /// Inline text content to index into SQLite FTS5.
    content: Option<String>,
    /// Remote HTTP/HTTPS URL to fetch via SSRF-safe fetcher and index as clean Markdown.
    url: Option<String>,
    /// Optional human-readable label for this indexed source.
    label: Option<String>,
    /// Optional mode: "auto" (default), "dom" (compact Playwright/DOM snapshot), "logs" (Drain dedup), "skeleton" (AST declarations).
    mode: Option<String>,
    /// Optional task ID scope for task isolation.
    task_id: Option<String>,
    /// Optional session ID.
    session_id: Option<String>,
    /// Force bypass 24h URL fetch cache.
    #[serde(default)]
    force_refresh: bool,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct CtxSearchInput {
    /// Absolute workspace path (defaults to current working directory).
    workspace_path: Option<String>,
    /// One or more search queries; pass [""] to read sequentially from byte 0.
    queries: Vec<String>,
    /// Optional short source handle (e.g. "s1") returned by ctx_index or ctx_sandbox_run.
    source: Option<String>,
    /// Limit results to current git branch when true.
    #[serde(default)]
    branch_only: bool,
    /// Maximum hits per query (1..6, default 3).
    limit: Option<usize>,
    /// Optional session/subagent identifier for per-subagent FloodGuard.
    session_id: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct CtxSandboxRunInput {
    /// Absolute workspace path (defaults to current working directory).
    workspace_path: Option<String>,
    /// Runtime language: "powershell", "shell", "python", or "javascript".
    language: String,
    /// Code or command to execute inside isolated Win32 JobObject sandbox.
    code: String,
    /// Optional file path passed via CTX_FILE env var.
    file_path: Option<String>,
    /// Optional intent string (lowers externalization threshold to 5 KB).
    intent: Option<String>,
    /// Execution timeout in seconds (2..120, default 30).
    timeout_secs: Option<u64>,
    /// Optional task ID scope.
    task_id: Option<String>,
    /// Optional session ID.
    session_id: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct CtxResumeInput {
    /// Absolute workspace path (defaults to current working directory).
    workspace_path: Option<String>,
    /// Specific event sequence number (`#seq`) to retrieve verbatim; omit to get `<amd_context_state>` (<=2 KB).
    seq: Option<i64>,
    /// Optional session ID.
    session_id: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct CtxTaskScopeInput {
    /// Absolute workspace path (defaults to current working directory).
    workspace_path: Option<String>,
    /// Action: "list" (default) or "upsert".
    action: Option<String>,
    /// Task ID scope (defaults to "default").
    task_id: Option<String>,
    /// Fact key when action="upsert" (e.g. "architecture", "api_contract").
    key: Option<String>,
    /// Concise verified summary when action="upsert".
    summary: Option<String>,
    /// File paths whose SHA-256 hashes auto-invalidate this fact when edited.
    #[serde(default)]
    dep_files: Vec<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct CtxWorkspaceOnlyInput {
    /// Absolute workspace path (defaults to current working directory).
    workspace_path: Option<String>,
    /// Optional flag for ctx_doctor: clear stale Antigravity CLI MCP schema cache.
    #[serde(default)]
    clean_agy_cache: bool,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct CtxPurgeInput {
    /// Absolute workspace path (defaults to current working directory).
    workspace_path: Option<String>,
    /// Purge scope: "source", "branch", "session", or "project".
    scope: String,
    /// Target handle/branch/session value when scope != "project".
    value: Option<String>,
}

#[tool_router]
impl AmdpitMcp {
    fn new() -> Self {
        Self {
            tool_router: Self::tool_router(),
        }
    }

    #[tool(
        description = "Verify the authenticated connection to the Amdpit desktop app in the configured local profile. Returns the supported client targets and how they launch, without listing accounts.",
        output_schema = schema_for_output::<ConnectionResult>(),
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn check_connection(&self) -> CallToolResult {
        tool_result(automation::call(Operation::Health).await, None)
    }

    #[tool(
        description = "List the local Amdpit CLI's supported platform and target IDs.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn list_platforms(&self) -> CallToolResult {
        tool_result(
            automation::call_account(AccountCommand::Platforms).await,
            Some("platforms"),
        )
    }

    #[tool(
        description = "List a platform's saved Amdpit accounts with IDs, display information, original plans, and tags.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn list_accounts(&self, Parameters(input): Parameters<PlatformInput>) -> CallToolResult {
        tool_result(
            automation::call_account(AccountCommand::List {
                platform: input.platform,
            })
            .await,
            Some("accounts"),
        )
    }

    #[tool(
        description = "Read one account's last saved quota. quota.status describes availability and quota.data is platform-specific.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn get_account_quota(
        &self,
        Parameters(input): Parameters<AccountInput>,
    ) -> CallToolResult {
        account_quota(input, false).await
    }

    #[tool(
        description = "Request a live quota refresh for one account, then return its quota and refresh status. May contact the platform.",
        annotations(
            read_only_hint = false,
            destructive_hint = false,
            open_world_hint = true
        )
    )]
    async fn refresh_account_quota(
        &self,
        Parameters(input): Parameters<AccountInput>,
    ) -> CallToolResult {
        account_quota(input, true).await
    }

    #[tool(
        description = "Apply a saved account to the target's default client. Set launchAfterSwitch to explicitly start or restart the client. Omitting it keeps the platform's normal switch behavior, which may already start the client. Use switch_t3code_provider_account for an account inside T3 Code.",
        output_schema = schema_for_output::<SwitchResult>(),
        annotations(
            read_only_hint = false,
            destructive_hint = true,
            idempotent_hint = false
        )
    )]
    async fn switch_account(
        &self,
        Parameters(input): Parameters<SwitchAccountInput>,
    ) -> CallToolResult {
        tool_result(
            automation::call_account(AccountCommand::Switch {
                platform: input.platform,
                account_id: input.account_id,
                launch: input.launch_after_switch,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "Read the default Codex instance's configured account binding, process running state and launch mode.",
        output_schema = schema_for_output::<CodexDefaultStatus>(),
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn get_codex_default_status(&self) -> CallToolResult {
        tool_result(automation::call(Operation::CodexDefaultStatus).await, None)
    }

    #[tool(
        description = "List T3 Code desktop instances, their IDs and running status. Use the returned ID to target a named instance.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn list_t3code_instances(&self) -> CallToolResult {
        tool_result(
            automation::call(Operation::T3CodeInstances).await,
            Some("instances"),
        )
    }

    #[tool(
        description = "List providers, current bindings and eligible Amdpit accounts with cached quota windows inside the chosen T3 Code instance. The default T3 Code instance is used when no ID is provided.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn list_t3code_providers(
        &self,
        Parameters(input): Parameters<T3InstanceInput>,
    ) -> CallToolResult {
        tool_result(
            automation::call(Operation::T3CodeProviders {
                t3_instance_id: input.t3_instance_id,
                driver: input.driver,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "Change a provider account inside T3 Code. Omit providerInstanceId to set the driver's default account. An account already bound to a parallel provider can be queued for promotion. Return whether the binding applied live, was saved, or was queued.",
        output_schema = schema_for_output::<T3SwitchResult>(),
        annotations(read_only_hint = false, destructive_hint = true, idempotent_hint = false)
    )]
    async fn switch_t3code_provider_account(
        &self,
        Parameters(input): Parameters<T3SwitchInput>,
    ) -> CallToolResult {
        tool_result(
            automation::call(Operation::T3CodeSwitchProvider {
                t3_instance_id: input.t3_instance_id,
                driver: input.driver,
                provider_instance_id: input.provider_instance_id,
                account_id: input.account_id,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "List configured Codex API Service members, including member and source account IDs, access mode, and pause state.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn list_api_service_members(&self) -> CallToolResult {
        tool_result(
            automation::call_api_service(ApiServiceCommand::Members).await,
            Some("members"),
        )
    }

    #[tool(
        description = "Add saved Codex accounts to the local Codex API Service with its existing access rules. Returns added IDs and skip reasons.",
        annotations(read_only_hint = false, destructive_hint = false)
    )]
    async fn add_api_service_members(
        &self,
        Parameters(input): Parameters<AccountIds>,
    ) -> CallToolResult {
        tool_result(
            automation::call_api_service(ApiServiceCommand::Add {
                account_ids: input.account_ids,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "Remove specified members from the Codex API Service. Use member accountId values. Saved source accounts are retained.",
        annotations(read_only_hint = false, destructive_hint = true)
    )]
    async fn remove_api_service_members(
        &self,
        Parameters(input): Parameters<MemberIds>,
    ) -> CallToolResult {
        tool_result(
            automation::call_api_service(ApiServiceCommand::Remove {
                account_ids: input.member_ids,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "Check if AMD+ has a pending compressed handoff snapshot or delegated tasks waiting for this workspace so you can seamlessly continue unfinished work from another desktop AI app.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn handoff_check_pending(
        &self,
        Parameters(input): Parameters<HandoffCheckPendingInput>,
    ) -> CallToolResult {
        tool_result(
            automation::call(Operation::HandoffCheckPending {
                workspace_path: input.workspace_path,
                consumer_app: input.consumer_app,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "Fetch the full compact markdown handoff capsule (goal, completed work, git state, active files, and next steps) by snapshotId or latest for a workspace.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn handoff_get_snapshot(
        &self,
        Parameters(input): Parameters<HandoffGetSnapshotInput>,
    ) -> CallToolResult {
        tool_result(
            automation::call(Operation::HandoffGetSnapshot {
                snapshot_id: input.snapshot_id,
                workspace_path: input.workspace_path,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "Create and persist a compressed handoff capsule for the current workspace so another desktop AI app (Claude, Codex, Antigravity, Cursor) can immediately continue your work.",
        annotations(read_only_hint = false, destructive_hint = false, open_world_hint = false)
    )]
    async fn handoff_create_snapshot(
        &self,
        Parameters(input): Parameters<HandoffCreateSnapshotInput>,
    ) -> CallToolResult {
        tool_result(
            automation::call(Operation::HandoffCreateSnapshot {
                workspace_path: input.workspace_path,
                source_app: input.source_app,
                source_session_id: input.source_session_id,
                goal: input.goal,
                summary: input.summary,
                completed_work: input.completed_work,
                next_steps: input.next_steps,
                active_files: input.active_files,
                use_transcript_extractor: input.use_transcript_extractor,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "Mark a pending handoff snapshot as claimed by this AI app so subsequent sessions do not re-apply it.",
        annotations(read_only_hint = false, destructive_hint = false, open_world_hint = false)
    )]
    async fn handoff_claim_snapshot(
        &self,
        Parameters(input): Parameters<HandoffClaimSnapshotInput>,
    ) -> CallToolResult {
        tool_result(
            automation::call(Operation::HandoffClaimSnapshot {
                snapshot_id: input.snapshot_id,
                consumer_app: input.consumer_app,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "Register this desktop AI app in the AMD+ Cross-App MCP Mesh for a workspace and return currently active peer AI apps and file locks.",
        annotations(read_only_hint = false, destructive_hint = false, open_world_hint = false)
    )]
    async fn mesh_register_agent(
        &self,
        Parameters(input): Parameters<MeshRegisterAgentInput>,
    ) -> CallToolResult {
        tool_result(
            automation::call(Operation::MeshRegisterAgent {
                workspace_path: input.workspace_path,
                app_kind: input.app_kind,
                role: input.role,
                status: input.status,
                context_percent: input.context_percent,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "Publish a shared project analysis, architecture spec, or code review artifact to AMD+ MCP Mesh so other AI apps (e.g. Antigravity or Claude) can use your findings without re-reading the codebase.",
        annotations(read_only_hint = false, destructive_hint = false, open_world_hint = false)
    )]
    async fn mesh_publish_artifact(
        &self,
        Parameters(input): Parameters<MeshPublishArtifactInput>,
    ) -> CallToolResult {
        tool_result(
            automation::call(Operation::MeshPublishArtifact {
                workspace_path: input.workspace_path,
                author_app: input.author_app,
                kind: input.kind,
                title: input.title,
                content: input.content,
                file_refs: input.file_refs,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "List shared analysis/plan/review artifacts published by any AI app for a workspace.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn mesh_list_artifacts(
        &self,
        Parameters(input): Parameters<MeshListArtifactsInput>,
    ) -> CallToolResult {
        tool_result(
            automation::call(Operation::MeshListArtifacts {
                workspace_path: input.workspace_path,
                kind: input.kind,
                author_app: input.author_app,
                limit: input.limit,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "Read the full markdown content and file references of a shared MCP Mesh artifact by ID.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn mesh_get_artifact(
        &self,
        Parameters(input): Parameters<MeshGetArtifactInput>,
    ) -> CallToolResult {
        tool_result(
            automation::call(Operation::MeshGetArtifact {
                artifact_id: input.artifact_id,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "Delegate a concrete task from this AI app to another desktop AI app (e.g. Codex delegating implementation to Antigravity or Claude) with optional attached artifactIds or handoffId.",
        annotations(read_only_hint = false, destructive_hint = false, open_world_hint = false)
    )]
    async fn mesh_delegate_task(
        &self,
        Parameters(input): Parameters<MeshDelegateTaskInput>,
    ) -> CallToolResult {
        tool_result(
            automation::call(Operation::MeshDelegateTask {
                workspace_path: input.workspace_path,
                from_app: input.from_app,
                target_app: input.target_app,
                title: input.title,
                instructions: input.instructions,
                artifact_ids: input.artifact_ids,
                handoff_id: input.handoff_id,
                priority: input.priority,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "Poll delegated tasks assigned to this AI app (or 'any') in a workspace.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn mesh_poll_tasks(
        &self,
        Parameters(input): Parameters<MeshPollTasksInput>,
    ) -> CallToolResult {
        tool_result(
            automation::call(Operation::MeshPollTasks {
                workspace_path: input.workspace_path,
                target_app: input.target_app,
                status: input.status,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "Claim, update progress on, or complete a delegated task and report resultSummary and modifiedFiles back to the delegating AI app.",
        annotations(read_only_hint = false, destructive_hint = false, open_world_hint = false)
    )]
    async fn mesh_update_task(
        &self,
        Parameters(input): Parameters<MeshUpdateTaskInput>,
    ) -> CallToolResult {
        tool_result(
            automation::call(Operation::MeshUpdateTask {
                task_id: input.task_id,
                agent_app: input.agent_app,
                status: input.status,
                result_summary: input.result_summary,
                modified_files: input.modified_files,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "Acquire exclusive file locks before editing files when multiple AI desktop apps work on the same workspace concurrently. Returns granted locks and any conflicts.",
        annotations(read_only_hint = false, destructive_hint = false, open_world_hint = false)
    )]
    async fn mesh_lock_files(
        &self,
        Parameters(input): Parameters<MeshLockFilesInput>,
    ) -> CallToolResult {
        tool_result(
            automation::call(Operation::MeshLockFiles {
                workspace_path: input.workspace_path,
                owner_app: input.owner_app,
                owner_role: input.owner_role,
                paths: input.paths,
                ttl_minutes: input.ttl_minutes,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "Release file locks held by this AI app in a workspace after finishing edits.",
        annotations(read_only_hint = false, destructive_hint = false, open_world_hint = false)
    )]
    async fn mesh_release_files(
        &self,
        Parameters(input): Parameters<MeshReleaseFilesInput>,
    ) -> CallToolResult {
        tool_result(
            automation::call(Operation::MeshReleaseFiles {
                workspace_path: input.workspace_path,
                owner_app: input.owner_app,
                paths: input.paths,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "Send a short coordination note to another AI desktop app (or 'all') working on the same workspace.",
        annotations(read_only_hint = false, destructive_hint = false, open_world_hint = false)
    )]
    async fn mesh_send_note(
        &self,
        Parameters(input): Parameters<MeshSendNoteInput>,
    ) -> CallToolResult {
        tool_result(
            automation::call(Operation::MeshSendNote {
                workspace_path: input.workspace_path,
                from_app: input.from_app,
                to_app: input.to_app,
                message: input.message,
                thread_id: input.thread_id,
            })
            .await,
            None,
        )
    }

    #[tool(
        description = "Read coordination notes addressed to this AI app (or 'all') in a workspace.",
        annotations(read_only_hint = false, destructive_hint = false, open_world_hint = false)
    )]
    async fn mesh_read_notes(
        &self,
        Parameters(input): Parameters<MeshReadNotesInput>,
    ) -> CallToolResult {
        tool_result(
            automation::call(Operation::MeshReadNotes {
                workspace_path: input.workspace_path,
                recipient_app: input.recipient_app,
                unread_only: input.unread_only,
            })
            .await,
            None,
        )
    }

    // -------------------------------------------------------------------------
    // AMD+ Context Engine V2.0.0 Tools (Zero-Overlap with agy-fast)
    // -------------------------------------------------------------------------

    #[tool(
        description = "WHEN: Indexing URLs (SSRF-safe HTML->MD), large logs/JSON/CSV, Playwright/DOM snapshots, or agy-fast spill files into SQLite FTS5. WHEN NOT: Small code files <=800 lines (use built-in read_file or agy-fast). RETURNS: Compact preview + NO-LOSSY-CUT short handle (s1..sN) for ctx_search.",
        annotations(read_only_hint = false, destructive_hint = false, open_world_hint = true)
    )]
    async fn ctx_index(&self, Parameters(input): Parameters<CtxIndexInput>) -> CallToolResult {
        let ws = resolve_ws(input.workspace_path.as_deref());
        let project = resolve_project(&ws);
        let session_id = input.session_id.as_deref().unwrap_or("default");
        let task_id = input.task_id.as_deref().unwrap_or("default");
        let mode = input.mode.as_deref().unwrap_or("auto");

        let (raw_content, kind, label, file_path) = if let Some(ref url) = input.url {
            match safe_fetch_markdown(&project.db_path, url, input.force_refresh).await {
                Ok((md, from_cache)) => (
                    md,
                    if from_cache { "url_cached" } else { "url" }.to_string(),
                    input.label.unwrap_or_else(|| url.clone()),
                    None,
                ),
                Err(e) => return CallToolResult::structured_error(json!({ "error": e })),
            }
        } else if let Some(ref p_str) = input.path {
            let p = std::path::PathBuf::from(p_str);
            match std::fs::read_to_string(&p) {
                Ok(text) => (
                    text,
                    "file".to_string(),
                    input.label.unwrap_or_else(|| {
                        p.file_name()
                            .and_then(|s| s.to_str())
                            .unwrap_or(p_str)
                            .to_string()
                    }),
                    Some(p_str.clone()),
                ),
                Err(e) => {
                    return CallToolResult::structured_error(
                        json!({ "error": format!("Failed reading `{p_str}`: {e}") }),
                    )
                }
            }
        } else if let Some(text) = input.content {
            (
                text,
                "content".to_string(),
                input.label.unwrap_or_else(|| "inline".to_string()),
                None,
            )
        } else {
            return CallToolResult::structured_error(
                json!({ "error": "Provide exactly one of `url`, `path`, or `content`." }),
            );
        };

        let mut store = match ContextStore::open(&project.db_path, false) {
            Ok(s) => s,
            Err(e) => return CallToolResult::structured_error(json!({ "error": e })),
        };

        let raw_bytes = raw_content.len();
        let summary = match store.index_content(
            &label,
            &kind,
            file_path.as_deref(),
            &raw_content,
            session_id,
            &project.git_branch,
            task_id,
        ) {
            Ok(s) => s,
            Err(e) => return CallToolResult::structured_error(json!({ "error": e })),
        };

        let preview = match mode {
            "dom" => compact_dom_snapshot(&raw_content, EXEC_PREVIEW_BYTES),
            "logs" => compress_terminal_logs(&raw_content, EXEC_PREVIEW_BYTES),
            "skeleton" => extract_code_skeleton(&raw_content, EXEC_PREVIEW_BYTES),
            _ => json_shape_digest(&raw_content, EXEC_PREVIEW_BYTES)
                .unwrap_or_else(|| compress_terminal_logs(&raw_content, EXEC_PREVIEW_BYTES)),
        };

        let _ = store.record_event(
            session_id,
            &project.git_branch,
            task_id,
            "index",
            &format!("Indexed `{label}` as {}", summary.handle),
            "",
            raw_bytes as u64,
            preview.len() as u64,
            "",
            "",
        );

        CallToolResult::structured(json!({
            "handle": summary.handle,
            "label": summary.label,
            "kind": summary.kind,
            "bytesTotal": summary.bytes_total,
            "chunkCount": summary.chunk_count,
            "gitBranch": summary.git_branch,
            "taskId": summary.task_id,
            "preview": preview
        }))
    }

    #[tool(
        description = "WHEN: Querying indexed URLs, logs, JSON/CSV, DOM snapshots, or spill files by handle (s1) or keywords. Pass queries:[\"\"] to read sequentially. RETURNS: Hybrid FTS5 (Porter+Trigram+RRF) windowed snippets with per-subagent FloodGuard.",
        annotations(read_only_hint = true, destructive_hint = false, open_world_hint = false)
    )]
    async fn ctx_search(&self, Parameters(input): Parameters<CtxSearchInput>) -> CallToolResult {
        let ws = resolve_ws(input.workspace_path.as_deref());
        let project = resolve_project(&ws);
        let store = match ContextStore::open(&project.db_path, false) {
            Ok(s) => s,
            Err(e) => return CallToolResult::structured_error(json!({ "error": e })),
        };
        let session_key = input.session_id.as_deref().unwrap_or("default");
        let branch_filter = input.branch_only.then_some(project.git_branch.as_str());
        let limit = input.limit.unwrap_or(3);
        let mut results = Vec::new();
        for q in input.queries.iter().take(12) {
            match store.search(q, input.source.as_deref(), branch_filter, limit, session_key) {
                Ok(r) => results.push(r),
                Err(e) => return CallToolResult::structured_error(json!({ "error": e })),
            }
        }
        CallToolResult::structured(json!({
            "projectKey": project.project_key,
            "gitBranch": project.git_branch,
            "results": results
        }))
    }

    #[tool(
        description = "WHEN: Processing large data files (logs/CSV/JSON/dumps) in an isolated Win32 JobObject sandbox so only the filtered digest enters context. WHEN NOT: Standard build/test checks on Antigravity (use agy-fast run_checks). RETURNS: Digest + handle sN.",
        annotations(read_only_hint = false, destructive_hint = false, open_world_hint = false)
    )]
    async fn ctx_sandbox_run(
        &self,
        Parameters(input): Parameters<CtxSandboxRunInput>,
    ) -> CallToolResult {
        let ws = resolve_ws(input.workspace_path.as_deref());
        let project = resolve_project(&ws);
        let mut store = match ContextStore::open(&project.db_path, false) {
            Ok(s) => s,
            Err(e) => return CallToolResult::structured_error(json!({ "error": e })),
        };
        let file_pb = input.file_path.as_deref().map(std::path::PathBuf::from);
        match run_data_sandbox(
            &mut store,
            &project.workspace_root,
            &input.language,
            &input.code,
            file_pb.as_deref(),
            input.intent.as_deref(),
            input.timeout_secs.unwrap_or(30),
            input.session_id.as_deref().unwrap_or("default"),
            &project.git_branch,
            input.task_id.as_deref().unwrap_or("default"),
        ) {
            Ok(res) => CallToolResult::structured(json!(res)),
            Err(e) => CallToolResult::structured_error(json!({ "error": e })),
        }
    }

    #[tool(
        description = "WHEN: Recovering session state after compaction (omit seq for <=2KB <amd_context_state>) or reading a specific #seq event verbatim without lossy truncation.",
        annotations(read_only_hint = true, destructive_hint = false, open_world_hint = false)
    )]
    async fn ctx_resume(&self, Parameters(input): Parameters<CtxResumeInput>) -> CallToolResult {
        let ws = resolve_ws(input.workspace_path.as_deref());
        let project = resolve_project(&ws);
        let store = match ContextStore::open(&project.db_path, false) {
            Ok(s) => s,
            Err(e) => return CallToolResult::structured_error(json!({ "error": e })),
        };
        if let Some(seq) = input.seq {
            match store.get_event_verbatim(seq) {
                Ok(Some((kind, summary, detail))) => CallToolResult::structured(json!({
                    "seq": seq,
                    "kind": kind,
                    "summary": summary,
                    "detail": detail
                })),
                Ok(None) => CallToolResult::structured_error(json!({ "error": format!("Event #{seq} not found") })),
                Err(e) => CallToolResult::structured_error(json!({ "error": e })),
            }
        } else {
            let sid = input.session_id.as_deref().unwrap_or("default");
            match store.render_compaction_state(sid, &project.git_branch) {
                Ok(state) => CallToolResult::structured(json!({
                    "gitBranch": project.git_branch,
                    "state": state
                })),
                Err(e) => CallToolResult::structured_error(json!({ "error": e })),
            }
        }
    }

    #[tool(
        description = "WHEN: Storing or reading branch/task-isolated verified project facts (`project_facts`) with automatic file SHA-256 staleness detection so any AI app avoids re-reading the codebase.",
        annotations(read_only_hint = false, destructive_hint = false, open_world_hint = false)
    )]
    async fn ctx_task_scope(
        &self,
        Parameters(input): Parameters<CtxTaskScopeInput>,
    ) -> CallToolResult {
        let ws = resolve_ws(input.workspace_path.as_deref());
        let project = resolve_project(&ws);
        let store = match ContextStore::open(&project.db_path, false) {
            Ok(s) => s,
            Err(e) => return CallToolResult::structured_error(json!({ "error": e })),
        };
        let action = input.action.as_deref().unwrap_or("list");
        let task_id = input.task_id.as_deref().unwrap_or("default");
        if action == "upsert" {
            let Some(key) = input.key.as_deref() else {
                return CallToolResult::structured_error(json!({ "error": "`key` is required for upsert" }));
            };
            let Some(summary) = input.summary.as_deref() else {
                return CallToolResult::structured_error(json!({ "error": "`summary` is required for upsert" }));
            };
            match store.upsert_fact(&project.git_branch, task_id, key, summary, &input.dep_files) {
                Ok(fact) => CallToolResult::structured(json!({ "fact": fact })),
                Err(e) => CallToolResult::structured_error(json!({ "error": e })),
            }
        } else {
            match store.list_facts(&project.git_branch, input.task_id.as_deref()) {
                Ok(facts) => CallToolResult::structured(json!({
                    "gitBranch": project.git_branch,
                    "facts": facts
                })),
                Err(e) => CallToolResult::structured_error(json!({ "error": e })),
            }
        }
    }

    #[tool(
        description = "Report honest ADR-0004 token savings statistics, indexed sources count, and duplicate reads prevented for this workspace.",
        annotations(read_only_hint = true, destructive_hint = false, open_world_hint = false)
    )]
    async fn ctx_stats(
        &self,
        Parameters(input): Parameters<CtxWorkspaceOnlyInput>,
    ) -> CallToolResult {
        let ws = resolve_ws(input.workspace_path.as_deref());
        let project = resolve_project(&ws);
        let store = match ContextStore::open(&project.db_path, false) {
            Ok(s) => s,
            Err(e) => return CallToolResult::structured_error(json!({ "error": e })),
        };
        match store.stats() {
            Ok(st) => CallToolResult::structured(json!(st)),
            Err(e) => CallToolResult::structured_error(json!({ "error": e })),
        }
    }

    #[tool(
        description = "Run AMD+ Context Engine V2.0 diagnostics (D1-D7): verify SQLite FTS5 integrity, agy-fast Zero-Overlap coexistence, Multi-AI MCP Schema Tax, and optionally clear stale Antigravity CLI schema caches.",
        annotations(read_only_hint = true, destructive_hint = false, open_world_hint = false)
    )]
    async fn ctx_doctor(
        &self,
        Parameters(input): Parameters<CtxWorkspaceOnlyInput>,
    ) -> CallToolResult {
        let ws = resolve_ws(input.workspace_path.as_deref());
        let report = context_engine::run_doctor(&ws, input.clean_agy_cache);
        CallToolResult::structured(json!(report))
    }

    #[tool(
        description = "Purge indexed context data by scope ('source', 'branch', 'session', or 'project').",
        annotations(read_only_hint = false, destructive_hint = true, open_world_hint = false)
    )]
    async fn ctx_purge(&self, Parameters(input): Parameters<CtxPurgeInput>) -> CallToolResult {
        let ws = resolve_ws(input.workspace_path.as_deref());
        let project = resolve_project(&ws);
        let store = match ContextStore::open(&project.db_path, false) {
            Ok(s) => s,
            Err(e) => return CallToolResult::structured_error(json!({ "error": e })),
        };
        match store.purge(&input.scope, input.value.as_deref()) {
            Ok(deleted) => CallToolResult::structured(json!({ "deleted": deleted, "scope": input.scope })),
            Err(e) => CallToolResult::structured_error(json!({ "error": e })),
        }
    }
}

fn resolve_ws(workspace_path: Option<&str>) -> std::path::PathBuf {
    workspace_path
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| std::path::PathBuf::from(".")))
}

#[tool_handler(router = self.tool_router)]
impl ServerHandler for AmdpitMcp {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new("amdpit-tools", env!("AMDPIT_CLI_VERSION")))
            .with_instructions(STATIC_CONTEXT_INSTRUCTIONS)
    }
}

async fn account_quota(input: AccountInput, refresh: bool) -> CallToolResult {
    tool_result(
        automation::call_account(AccountCommand::Quota {
            platform: input.platform,
            account_id: input.account_id,
            refresh,
        })
        .await,
        None,
    )
}

fn tool_result(result: Result<Outcome, RequestError>, field: Option<&str>) -> CallToolResult {
    match result {
        Ok(Outcome::Ok { data }) => {
            let data = match field {
                Some(field) => json!({ field: data }),
                None => data,
            };
            CallToolResult::structured(data)
        }
        Ok(Outcome::Error { code, message }) => {
            CallToolResult::structured_error(json!({ "code": code, "message": message }))
        }
        Err(error) => CallToolResult::structured_error(
            json!({ "code": error.code, "message": error.to_string() }),
        ),
    }
}

pub(crate) async fn serve() -> anyhow::Result<()> {
    AmdpitMcp::new()
        .serve(rmcp::transport::stdio_pipes())
        .await?
        .waiting()
        .await?;
    Ok(())
}
