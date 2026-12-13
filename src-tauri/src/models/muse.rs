//! Data contracts for the integrated Muse platform (Accounts, Proxies, Quota, Studio Jobs,
//! Extend Chains, AI Employees 7-Step Swap, and Local/LAN API & MCP Gateway).
//! Ported and adapted from muse4ai (MIT License).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MuseQuotaTier {
    Ok,
    Low,
    Additional,
    WeeklyFull,
    Exhausted,
    Unknown,
}

impl MuseQuotaTier {
    pub fn rank(self) -> u8 {
        match self {
            Self::Ok => 0,
            Self::Unknown => 1,
            Self::Low => 2,
            Self::Additional => 3,
            Self::WeeklyFull => 4,
            Self::Exhausted => 5,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseQuota {
    pub plan: Option<String>,
    pub weekly_used_percent: Option<f64>,
    pub weekly_resets_on: Option<String>,
    pub weekly_reset_at_ms: Option<i64>,
    pub additional_used_percent: Option<f64>,
    pub additional_remaining_label: Option<String>,
    pub additional_remaining_approx: Option<f64>,
    pub additional_expiry_label: Option<String>,
    pub tier: Option<MuseQuotaTier>,
    pub read_at_ms: Option<i64>,
    pub last_error: Option<String>,
}

impl MuseQuota {
    pub fn compute_tier(&self) -> MuseQuotaTier {
        let Some(w) = self.weekly_used_percent else {
            return MuseQuotaTier::Unknown;
        };
        if w >= 100.0 {
            if let Some(rem) = self.additional_remaining_approx {
                if rem > 0.0 {
                    return MuseQuotaTier::Additional;
                }
                return MuseQuotaTier::Exhausted;
            }
            if let Some(a) = self.additional_used_percent {
                if a >= 100.0 {
                    return MuseQuotaTier::Exhausted;
                }
                return MuseQuotaTier::Additional;
            }
            return MuseQuotaTier::WeeklyFull;
        }
        if w >= 80.0 {
            MuseQuotaTier::Low
        } else {
            MuseQuotaTier::Ok
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseProxy {
    pub id: String,
    pub label: String,
    pub scheme: String, // http | https | socks5
    pub host: String,
    pub port: u16,
    pub username: Option<String>,
    pub has_auth: bool,
    pub health: String, // unknown | ok | error
    pub exit_ip_masked: Option<String>,
    pub country: Option<String>,
    pub latency_ms: Option<u64>,
    pub last_tested_at_ms: Option<i64>,
    pub last_error: Option<String>,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseAccount {
    pub id: String,
    pub alias: String,
    pub avatar: u8,
    pub state: String, // new|logging_in|ready|busy|takeover|cooling_down|limit_reached|needs_login|checkpoint|proxy_error|paused
    pub state_note: Option<String>,
    pub state_until_ms: Option<i64>,
    pub proxy_id: Option<String>,
    pub vm_id: Option<String>,
    pub endpoint_url: Option<String>,
    pub vm_state: Option<String>,
    pub http_health: String, // healthy | degraded | down
    pub has_cookies: bool,
    pub quota: MuseQuota,
    pub today_count: u32,
    pub max_concurrent: u32,
    pub running_jobs: u32,
    pub exec_mode: String, // auto | http | ui
    pub media_when_staffed: bool,
    pub employee_id: Option<String>,
    pub tags: Vec<String>,
    pub last_active_at_ms: Option<i64>,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseJob {
    pub id: String,
    pub kind: String, // image | video | chat | video_extend
    pub prompt: String,
    pub status: String, // queued|running|completed|failed|cancelled|needs_review
    pub account_id: Option<String>,
    pub account_alias: Option<String>,
    pub conversation_id: Option<String>,
    pub muse_session_id: Option<String>,
    pub idempotency_key: Option<String>,
    pub batch_id: Option<String>,
    pub batch_name: Option<String>,
    pub extend_chain_id: Option<String>,
    pub step_index: Option<u32>,
    pub response_text: Option<String>,
    pub error_message: Option<String>,
    pub asset_ids: Vec<String>,
    pub reference_paths: Vec<String>,
    pub created_at_ms: i64,
    pub started_at_ms: Option<i64>,
    pub finished_at_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseAsset {
    pub id: String,
    pub job_id: String,
    pub account_id: Option<String>,
    pub conversation_id: Option<String>,
    pub extend_chain_id: Option<String>,
    pub kind: String, // image | video | file
    pub filename: String,
    pub mime_type: String,
    pub local_path: String,
    pub size_bytes: u64,
    pub duration_ms: Option<u64>,
    pub missing: bool,
    pub favorite: bool,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseExtendChain {
    pub id: String,
    pub source_asset_id: String,
    pub bound_account_id: String,
    pub conversation_id: String,
    pub mode: String, // auto | directive
    pub directive: Option<String>,
    pub target_steps: u32,
    pub completed_steps: u32,
    pub status: String, // running | completed | failed | cancelled
    pub asset_ids: Vec<String>,
    pub last_error: Option<String>,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseEmployee {
    pub id: String,
    pub handle: String, // e.g. @scriptwriter
    pub name: String,
    pub role: String,
    pub account_id: Option<String>,
    pub account_alias: Option<String>,
    pub auto_swap: bool,
    pub files_count: usize,
    pub snapshots_count: usize,
    pub last_synced_at_ms: Option<i64>,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseEmployeeFile {
    pub path: String,
    pub sha256: String,
    pub size_bytes: usize,
    pub updated_at_ms: i64,
    pub readonly_config: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseEmployeeSnapshot {
    pub id: String,
    pub employee_id: String,
    pub kind: String, // manual | sync | account_backup | pre_restore | import
    pub note: String,
    pub files_count: usize,
    pub total_bytes: u64,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseEmployeeSwap {
    pub id: String,
    pub employee_id: String,
    pub from_account_id: Option<String>,
    pub to_account_id: String,
    pub mode: String, // merge | clean
    pub status: String, // running | completed | failed | undone
    pub current_step: u8, // 1..=7
    pub step_label: String,
    pub target_backup_snapshot_id: Option<String>,
    pub files_written: usize,
    pub files_deleted: usize,
    pub error_message: Option<String>,
    pub created_at_ms: i64,
    pub finished_at_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseEmployeeTask {
    pub code: String, // V-0001
    pub employee_id: String,
    pub employee_handle: String,
    pub title: String,
    pub status: String, // queued | running | completed | failed | cancelled
    pub account_id: Option<String>,
    pub muse_session_id: Option<String>,
    pub carried: bool,
    pub turns_count: usize,
    pub last_reply: Option<String>,
    pub last_error: Option<String>,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseTaskTurn {
    pub id: i64,
    pub task_code: String,
    pub role: String, // user | assistant | system
    pub content: String,
    pub asset_ids: Vec<String>,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseApiKeyRecord {
    pub id: String,
    pub name: String,
    pub key_prefix: String, // msk_xxxxxxxx
    pub scope: String,      // read | generate | staff
    pub revoked: bool,
    pub last_used_at_ms: Option<i64>,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseGatewaySettings {
    pub enabled: bool,
    pub port: u16,
    pub access_mode: String, // local | lan (extensible: cloudflare_quick | cloudflare_named | caddy_domain)
    pub global_concurrency: u32,
    pub per_account_concurrency: u32,
    pub extend_max_steps: u32,
    pub library_dir: String,
    pub ingress_provider: String, // none | cloudflare | caddy (future-ready hook)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseGatewayStatus {
    pub running: bool,
    pub bind_addr: String,
    pub base_url: String,
    pub mcp_url: String,
    pub oauth_discovery_url: String,
    pub active_pairing_code: Option<String>,
    pub pairing_expires_at_ms: Option<i64>,
    pub ingress_provider: String,
    pub settings: MuseGatewaySettings,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseDashboardState {
    pub accounts: Vec<MuseAccount>,
    pub proxies: Vec<MuseProxy>,
    pub jobs: Vec<MuseJob>,
    pub assets: Vec<MuseAsset>,
    pub extend_chains: Vec<MuseExtendChain>,
    pub employees: Vec<MuseEmployee>,
    pub tasks: Vec<MuseEmployeeTask>,
    pub api_keys: Vec<MuseApiKeyRecord>,
    pub gateway: MuseGatewayStatus,
    pub circuit_breaker_open: bool,
}
