//! AMD+ Live Telemetry Publisher for Antigravity Pets HUD v4.0.
//!
//! Periodically snapshots active account quota windows, daily token usage, and
//! per-conversation context window metrics into `%APPDATA%/BetterGravity/amd-live-telemetry.json`
//! using atomic file replacement so the Antigravity Pets HUD can display continuous
//! Context Limit & Usage bars with zero latency.

use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;

use super::account;
use super::antigravity_token_usage::{self, types::DashboardQueryRequest};

static TELEMETRY_STARTED: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AmdQuotaWindow {
    label: String,
    remaining_percent: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    reset_text: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AmdConversationTelemetry {
    conversation_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    model_display_name: Option<String>,
    latest_context_tokens: u64,
    context_limit_tokens: u64,
    context_percent: f64,
    total_tokens: u64,
    turn_count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AmdLiveTelemetry {
    updated_at_ms: u64,
    amd_connected: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    account_email: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    account_tier: Option<String>,
    quota_windows: Vec<AmdQuotaWindow>,
    today_tokens: u64,
    today_turns: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    active_conversation: Option<AmdConversationTelemetry>,
    conversations_by_id: BTreeMap<String, AmdConversationTelemetry>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn telemetry_file_path() -> Option<PathBuf> {
    let base = dirs::config_dir()?;
    let root = base.join("BetterGravity");
    let _ = fs::create_dir_all(&root);
    Some(root.join("amd-live-telemetry.json"))
}

fn format_reset_short(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(trimmed) {
        let now = chrono::Utc::now();
        let diff = dt.with_timezone(&chrono::Utc) - now;
        let secs = diff.num_seconds();
        if secs <= 0 {
            return Some("Sắp đặt lại".to_string());
        }
        let days = secs / 86_400;
        let hours = (secs % 86_400) / 3_600;
        let mins = (secs % 3_600) / 60;
        if days > 0 {
            return Some(format!("Còn {days}n {hours}g"));
        }
        if hours > 0 {
            return Some(format!("Còn {hours}g {mins}p"));
        }
        return Some(format!("Còn {mins}p"));
    }
    None
}

fn clean_tier(tier: Option<&str>, tier_id: Option<&str>) -> Option<String> {
    let raw = tier
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| tier_id.map(str::trim).filter(|s| !s.is_empty()))?;
    let low = raw.to_ascii_lowercase();
    if low.contains("ultra") {
        Some("ULTRA".to_string())
    } else if low.contains("pro") {
        Some("PRO".to_string())
    } else if low.contains("free") {
        Some("FREE".to_string())
    } else {
        Some(raw.to_ascii_uppercase())
    }
}

fn collect_snapshot() -> AmdLiveTelemetry {
    let mut account_email = None;
    let mut account_tier = None;
    let mut quota_windows: Vec<AmdQuotaWindow> = Vec::new();

    if let Ok(Some(acc)) = account::get_current_account() {
        account_email = Some(acc.email.clone());
        if let Some(q) = acc.quota {
            account_tier = clean_tier(q.subscription_tier.as_deref(), q.tier_id.as_deref());

            // 1. Prefer structured quota summary groups (5h / Weekly / 3rd-party)
            if let Some(groups) = q.quota_summary_groups.as_ref() {
                for group in groups {
                    let is_gemini = group.name.to_ascii_lowercase().contains("gemini")
                        || group.id.to_ascii_lowercase().contains("gemini")
                        || group.id.to_ascii_lowercase().contains("google");
                    for win in &group.windows {
                        let p = win.period.to_ascii_lowercase();
                        let label = if p == "5h" || win.id.to_ascii_lowercase().contains("5h") {
                            if is_gemini { "5 giờ" } else { "Khác 5g" }.to_string()
                        } else if p == "weekly" || win.id.to_ascii_lowercase().contains("week") {
                            if is_gemini { "Tuần" } else { "Khác tuần" }.to_string()
                        } else {
                            group.name.chars().take(10).collect()
                        };
                        if !quota_windows.iter().any(|w| w.label == label) {
                            quota_windows.push(AmdQuotaWindow {
                                label,
                                remaining_percent: win.percentage.clamp(0, 100),
                                reset_text: format_reset_short(&win.reset_time),
                            });
                        }
                        if quota_windows.len() >= 3 {
                            break;
                        }
                    }
                    if quota_windows.len() >= 3 {
                        break;
                    }
                }
            }

            // 2. Fallback to model-level quotas when summary groups are absent
            if quota_windows.is_empty() && !q.models.is_empty() {
                for m in q.models.iter().take(3) {
                    let raw_name = m
                        .display_name
                        .as_deref()
                        .unwrap_or(&m.name)
                        .trim();
                    let short: String = if raw_name.to_ascii_lowercase().contains("gemini") {
                        "Gemini".to_string()
                    } else if raw_name.to_ascii_lowercase().contains("claude") {
                        "Claude".to_string()
                    } else {
                        raw_name.chars().take(10).collect()
                    };
                    if !quota_windows.iter().any(|w| w.label == short) {
                        quota_windows.push(AmdQuotaWindow {
                            label: short,
                            remaining_percent: m.percentage.clamp(0, 100),
                            reset_text: format_reset_short(&m.reset_time),
                        });
                    }
                }
            }
        }
    }

    let mut today_tokens: u64 = 0;
    let mut today_turns: u64 = 0;
    let mut active_conversation: Option<AmdConversationTelemetry> = None;
    let mut conversations_by_id: BTreeMap<String, AmdConversationTelemetry> = BTreeMap::new();

    let req = DashboardQueryRequest {
        preset: Some("today".to_string()),
        page: Some(1),
        page_size: Some(6),
        sort: Some("lastModifiedTime".to_string()),
        order: Some("desc".to_string()),
        ..Default::default()
    };

    if let Ok(bundle) = antigravity_token_usage::query_token_usage(Some(req)) {
        today_tokens = if bundle.summary.kpi.exact.total_tokens > 0 {
            bundle.summary.kpi.exact.total_tokens
        } else {
            bundle.summary.kpi.estimated.total_tokens
        };
        today_turns = bundle.summary.kpi.total_turns as u64;

        for item in bundle.conversations.items.iter().take(5) {
            let mut latest_ctx = 0u64;
            let mut ctx_limit = 1_000_000u64;
            let mut ctx_pct = 0.0f64;

            if let Ok(detail) =
                antigravity_token_usage::get_conversation_detail_arc(&item.conversation_id)
            {
                let audit = &detail.conversation.audit;
                latest_ctx = audit.latest_context_tokens;
                if audit.context_limit_tokens > 0 {
                    ctx_limit = audit.context_limit_tokens;
                }
                ctx_pct = if ctx_limit > 0 {
                    ((latest_ctx as f64) / (ctx_limit as f64) * 100.0).clamp(0.0, 100.0)
                } else {
                    audit.peak_context_percent
                };
            }

            let total_tok = if item.exact.total_tokens > 0 {
                item.exact.total_tokens
            } else {
                item.estimated.total_tokens
            };

            let conv = AmdConversationTelemetry {
                conversation_id: item.conversation_id.clone(),
                title: (!item.display_title.trim().is_empty()).then(|| item.display_title.clone()),
                model_display_name: (!item.primary_model_display_name.trim().is_empty())
                    .then(|| item.primary_model_display_name.clone()),
                latest_context_tokens: latest_ctx,
                context_limit_tokens: ctx_limit,
                context_percent: (ctx_pct * 10.0).round() / 10.0,
                total_tokens: total_tok,
                turn_count: item.turn_count as u64,
            };

            if active_conversation.is_none() {
                active_conversation = Some(conv.clone());
            }
            conversations_by_id.insert(item.conversation_id.clone(), conv);
        }
    }

    AmdLiveTelemetry {
        updated_at_ms: now_ms(),
        amd_connected: true,
        account_email,
        account_tier,
        quota_windows,
        today_tokens,
        today_turns,
        active_conversation,
        conversations_by_id,
    }
}

fn write_atomic(path: &PathBuf, bytes: &[u8]) {
    let tmp = path.with_extension("amd.tmp");
    if fs::write(&tmp, bytes).is_ok() {
        if fs::rename(&tmp, path).is_ok() {
            return;
        }
        let _ = fs::remove_file(&tmp);
    }
    let _ = fs::write(path, bytes);
}

pub fn publish_once() {
    let Some(path) = telemetry_file_path() else {
        return;
    };
    let snap = collect_snapshot();
    if let Ok(json) = serde_json::to_string(&snap) {
        write_atomic(&path, json.as_bytes());
    }
}

pub fn spawn_telemetry_publisher() {
    if TELEMETRY_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::Builder::new()
        .name("amd-live-telemetry".to_string())
        .spawn(|| {
            // Brief startup yield so primary UI warmup finishes first
            std::thread::sleep(Duration::from_secs(4));
            let mut last_body_sig = String::new();

            loop {
                let visible = super::process_memory::is_main_window_visible();
                if super::process_memory::background_work_allowed() {
                    if let Some(path) = telemetry_file_path() {
                        let pets_installed = path
                            .parent()
                            .map(|p| p.join("plugins").join("pets").join("index.js").is_file())
                            .unwrap_or(false);
                        if pets_installed {
                            let snap = collect_snapshot();
                            let body_sig = format!(
                                "{:?}|{:?}|{}|{}|{:?}|{:?}",
                                snap.account_email,
                                snap.account_tier,
                                snap.today_tokens,
                                snap.today_turns,
                                snap.quota_windows.len(),
                                snap.active_conversation.as_ref().map(|c| (
                                    c.conversation_id.as_str(),
                                    c.latest_context_tokens,
                                    c.turn_count
                                ))
                            );
                            if body_sig != last_body_sig {
                                if let Ok(json) = serde_json::to_string(&snap) {
                                    write_atomic(&path, json.as_bytes());
                                    last_body_sig = body_sig;
                                }
                            }
                        }
                    }
                }
                let sleep_secs = if visible { 15 } else { 45 };
                std::thread::sleep(Duration::from_secs(sleep_secs));
            }
        })
        .ok();
}
