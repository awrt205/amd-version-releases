//! Call Details Inspector across AI coding platforms.
//! Faithfully ports AMD+ plugin's step-by-step call analyzer for Antigravity
//! and extends it to Codex, Claude Code, Gemini CLI, and other AI platforms.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CallDetailSessionOption {
    pub conversation_id: String,
    pub title: String,
    pub run_state: String,
    pub last_active_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CallStepItem {
    pub id: String,
    pub conversation_id: String,
    pub step_index: usize,
    pub turn_group: usize,
    pub role_kind: String, // "main" | "sub" | "swarm"
    pub role_tag: String,
    pub model: String,
    pub model_short: String,
    pub speed_tok_per_sec: Option<f64>,
    pub duration_sec: Option<f64>,
    pub context_tokens: u64,
    pub input_tokens: u64,
    pub cache_read_tokens: u64,
    pub output_tokens: u64,
    pub thinking_tokens: u64,
    pub content_tokens: u64,
    pub cache_hit_rate: f64,
    pub cost_usd: f64,
    pub created_at: String,
    pub created_at_ms: i64,
    pub rail_pos: String, // "top" | "mid" | "bottom" | "single"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CallSummaryRow {
    pub role_kind: String,
    pub role_tag: String,
    pub model: String,
    pub steps: usize,
    pub avg_speed: Option<f64>,
    pub total_context: u64,
    pub total_thinking: u64,
    pub total_content: u64,
    pub total_cache: u64,
    pub cache_hit_rate: f64,
    pub cost_usd: f64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CallDetailsTotals {
    pub avg_speed: Option<f64>,
    pub total_context: u64,
    pub total_input: u64,
    pub total_cache: u64,
    pub total_output: u64,
    pub total_thinking: u64,
    pub total_content: u64,
    pub cache_hit_rate: f64,
    pub cost_usd: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CallDetailsSnapshot {
    pub platform: String,
    pub conversation_id: String,
    pub title: String,
    pub run_state: String,
    pub sessions: Vec<CallDetailSessionOption>,
    pub available_models: Vec<String>,
    pub available_roles: Vec<String>,
    pub total_steps: usize,
    pub totals: CallDetailsTotals,
    pub steps: Vec<CallStepItem>,
    pub summary_rows: Vec<CallSummaryRow>,
}

fn estimate_cost_usd(
    model: &str,
    input_tokens: u64,
    cache_read_tokens: u64,
    output_tokens: u64,
) -> f64 {
    let m = model.to_lowercase();
    let (in_rate, cache_rate, out_rate) = if m.contains("opus") {
        (15.0, 1.5, 75.0)
    } else if m.contains("sonnet") {
        (3.0, 0.3, 15.0)
    } else if m.contains("haiku") || m.contains("flash") || m.contains("hydrogen") || m.contains("mini") {
        (0.15, 0.015, 0.6)
    } else if m.contains("carbon") || m.contains("argon") {
        (0.5, 0.05, 3.0)
    } else if m.contains("o3") || m.contains("o1") {
        (2.0, 0.5, 8.0)
    } else {
        (1.25, 0.125, 10.0)
    };

    ((input_tokens as f64) * in_rate
        + (cache_read_tokens as f64) * cache_rate
        + (output_tokens as f64) * out_rate)
        / 1_000_000.0
}

fn short_model_name(model: &str) -> String {
    model
        .trim()
        .strip_prefix("gemini-")
        .unwrap_or(model.trim())
        .to_string()
}

fn parse_iso_ms(raw: &str) -> Option<i64> {
    DateTime::parse_from_rfc3339(raw)
        .ok()
        .map(|dt| dt.timestamp_millis())
}

fn mtime_ms(path: &Path) -> i64 {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn format_ms_iso(ms: i64) -> String {
    DateTime::<Utc>::from_timestamp_millis(ms)
        .unwrap_or_else(Utc::now)
        .to_rfc3339()
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn split_thinking_and_body(
    output_tokens: u64,
    thinking_chars: usize,
    body_chars: usize,
) -> (u64, u64) {
    if output_tokens == 0 {
        return (0, 0);
    }
    if thinking_chars == 0 {
        return (0, output_tokens);
    }
    if body_chars == 0 {
        return (output_tokens, 0);
    }
    let ratio = (thinking_chars as f64) / ((thinking_chars + body_chars) as f64);
    let thinking = ((output_tokens as f64) * ratio).round() as u64;
    (thinking.min(output_tokens), output_tokens.saturating_sub(thinking))
}

fn finalize_snapshot(
    platform: &str,
    selected_id: String,
    selected_title: String,
    selected_run_state: String,
    sessions: Vec<CallDetailSessionOption>,
    mut steps: Vec<CallStepItem>,
) -> CallDetailsSnapshot {
    steps.sort_by(|a, b| {
        b.created_at_ms
            .cmp(&a.created_at_ms)
            .then_with(|| b.step_index.cmp(&a.step_index))
    });

    // Assign railPos for vertical tree rail grouping by turnGroup
    let len = steps.len();
    for i in 0..len {
        let prev_same = i > 0
            && steps[i - 1].turn_group == steps[i].turn_group
            && steps[i - 1].conversation_id == steps[i].conversation_id;
        let next_same = i + 1 < len
            && steps[i + 1].turn_group == steps[i].turn_group
            && steps[i + 1].conversation_id == steps[i].conversation_id;
        steps[i].rail_pos = match (prev_same, next_same) {
            (true, true) => "mid".to_string(),
            (false, true) => "top".to_string(),
            (true, false) => "bottom".to_string(),
            (false, false) => "single".to_string(),
        };
    }

    let mut model_set = BTreeSet::new();
    let mut role_order: Vec<String> = Vec::new();
    let mut role_seen = std::collections::HashSet::new();

    #[derive(Default)]
    struct Acc {
        role_kind: String,
        role_tag: String,
        model: String,
        steps: usize,
        speed_sum: f64,
        speed_count: usize,
        total_context: u64,
        total_thinking: u64,
        total_content: u64,
        total_cache: u64,
        cost_usd: f64,
    }
    let mut by_model: HashMap<String, Acc> = HashMap::new();

    let mut totals = CallDetailsTotals::default();
    let mut speed_sum = 0.0_f64;
    let mut speed_count = 0usize;

    for s in &steps {
        model_set.insert(s.model_short.clone());
        if role_seen.insert(s.role_tag.clone()) {
            role_order.push(s.role_tag.clone());
        }
        totals.cost_usd += s.cost_usd;
        totals.total_context += s.context_tokens;
        totals.total_input += s.input_tokens;
        totals.total_cache += s.cache_read_tokens;
        totals.total_output += s.output_tokens;
        totals.total_thinking += s.thinking_tokens;
        totals.total_content += s.content_tokens;
        if let Some(sp) = s.speed_tok_per_sec {
            speed_sum += sp;
            speed_count += 1;
        }

        let key = format!("{}::{}", s.role_tag, s.model_short);
        let acc = by_model.entry(key).or_insert_with(|| Acc {
            role_kind: s.role_kind.clone(),
            role_tag: s.role_tag.clone(),
            model: s.model_short.clone(),
            ..Default::default()
        });
        acc.steps += 1;
        acc.total_context += s.context_tokens;
        acc.total_thinking += s.thinking_tokens;
        acc.total_content += s.content_tokens;
        acc.total_cache += s.cache_read_tokens;
        acc.cost_usd += s.cost_usd;
        if let Some(sp) = s.speed_tok_per_sec {
            acc.speed_sum += sp;
            acc.speed_count += 1;
        }
    }

    totals.avg_speed = if speed_count > 0 {
        Some(round1(speed_sum / speed_count as f64))
    } else {
        None
    };
    totals.cache_hit_rate = if totals.total_context > 0 {
        round1((totals.total_cache as f64 / totals.total_context as f64) * 100.0)
    } else {
        0.0
    };

    let mut summary_rows: Vec<CallSummaryRow> = by_model
        .into_values()
        .map(|acc| CallSummaryRow {
            role_kind: acc.role_kind,
            role_tag: acc.role_tag,
            model: acc.model,
            steps: acc.steps,
            avg_speed: if acc.speed_count > 0 {
                Some(round1(acc.speed_sum / acc.speed_count as f64))
            } else {
                None
            },
            total_context: acc.total_context,
            total_thinking: acc.total_thinking,
            total_content: acc.total_content,
            total_cache: acc.total_cache,
            cache_hit_rate: if acc.total_context > 0 {
                round1((acc.total_cache as f64 / acc.total_context as f64) * 100.0)
            } else {
                0.0
            },
            cost_usd: acc.cost_usd,
        })
        .collect();
    summary_rows.sort_by(|a, b| {
        b.cost_usd
            .partial_cmp(&a.cost_usd)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let total_steps = steps.len();
    if steps.len() > 200 {
        steps.truncate(200);
    }

    CallDetailsSnapshot {
        platform: platform.to_string(),
        conversation_id: selected_id,
        title: selected_title,
        run_state: selected_run_state,
        sessions,
        available_models: model_set.into_iter().collect(),
        available_roles: role_order,
        total_steps,
        totals,
        steps,
        summary_rows,
    }
}

// =============================================================================
// 1. Antigravity Analyzer (exact match with amd-plus plugin)
// =============================================================================

fn discover_antigravity_brain_roots(home: &Path) -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(env_dir) = std::env::var("ANTIGRAVITY_APP_DATA_DIR") {
        let trimmed = env_dir.trim();
        if !trimmed.is_empty() {
            candidates.push(PathBuf::from(trimmed).join("brain"));
        }
    }
    candidates.push(home.join(".gemini").join("antigravity").join("brain"));
    candidates.push(home.join(".gemini").join("antigravity-ide").join("brain"));
    candidates.push(home.join(".gemini").join("antigravity-cli").join("brain"));

    let mut unique = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for dir in candidates {
        if !dir.is_dir() {
            continue;
        }
        let key = dir.to_string_lossy().to_lowercase();
        if seen.insert(key) {
            unique.push(dir);
        }
    }
    unique
}

fn parse_antigravity_transcript(
    conversation_id: &str,
    file_path: &Path,
    role_kind: &str,
    role_tag: &str,
) -> Vec<CallStepItem> {
    let Ok(raw) = fs::read_to_string(file_path) else {
        return Vec::new();
    };
    let parsed: Vec<Value> = raw
        .lines()
        .filter_map(|line| {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                return None;
            }
            serde_json::from_str::<Value>(trimmed).ok()
        })
        .collect();

    let mut items = Vec::new();
    let mut turn_group = 0usize;

    for i in 0..parsed.len() {
        let row = &parsed[i];
        let row_type = row.get("type").and_then(|v| v.as_str()).unwrap_or("");
        if row_type == "USER_INPUT" {
            turn_group += 1;
            continue;
        }
        if row_type != "PLANNER_RESPONSE" {
            continue;
        }

        let input_tokens = row.get("input_tokens").and_then(|v| v.as_u64()).unwrap_or(0);
        let cache_read_tokens = row
            .get("cache_read_tokens")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        let output_tokens = row
            .get("output_tokens")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        if input_tokens + cache_read_tokens + output_tokens == 0 {
            continue;
        }

        let model = row
            .get("model")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("unknown");
        let created_at = row
            .get("created_at")
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .unwrap_or_else(|| Utc::now().to_rfc3339());
        let created_at_ms = parse_iso_ms(&created_at).unwrap_or(0);

        let mut duration_sec: Option<f64> = None;
        if let Some(next_row) = parsed.get(i + 1) {
            let next_type = next_row.get("type").and_then(|v| v.as_str()).unwrap_or("");
            if next_type != "USER_INPUT" {
                if let Some(next_ms) = next_row
                    .get("created_at")
                    .and_then(|v| v.as_str())
                    .and_then(parse_iso_ms)
                {
                    if next_ms >= created_at_ms {
                        let diff = (next_ms - created_at_ms) as f64 / 1000.0;
                        if (0.2..=180.0).contains(&diff) {
                            duration_sec = Some(round1(diff));
                        }
                    }
                }
            }
        }

        let speed_tok_per_sec = duration_sec.and_then(|d| {
            if d > 0.0 && output_tokens > 0 {
                Some(round1(output_tokens as f64 / d))
            } else {
                None
            }
        });

        let context_tokens = input_tokens + cache_read_tokens;
        let cache_hit_rate = if context_tokens > 0 {
            round1((cache_read_tokens as f64 / context_tokens as f64) * 100.0)
        } else {
            0.0
        };

        let think_chars = row
            .get("thinking")
            .and_then(|v| v.as_str())
            .map(|s| s.len())
            .unwrap_or(0);
        let content_chars = row
            .get("content")
            .and_then(|v| v.as_str())
            .map(|s| s.len())
            .unwrap_or(0);
        let tool_chars = row
            .get("tool_calls")
            .filter(|v| v.is_array())
            .map(|v| v.to_string().len())
            .unwrap_or(0);
        let (thinking_tokens, content_tokens) =
            split_thinking_and_body(output_tokens, think_chars, content_chars + tool_chars);

        let cost_usd = estimate_cost_usd(model, input_tokens, cache_read_tokens, output_tokens);
        let step_index = row
            .get("step_index")
            .and_then(|v| v.as_u64())
            .map(|n| n as usize)
            .unwrap_or(i);

        items.push(CallStepItem {
            id: format!("{conversation_id}:{step_index}"),
            conversation_id: conversation_id.to_string(),
            step_index,
            turn_group,
            role_kind: role_kind.to_string(),
            role_tag: role_tag.to_string(),
            model: model.to_string(),
            model_short: short_model_name(model),
            speed_tok_per_sec,
            duration_sec,
            context_tokens,
            input_tokens,
            cache_read_tokens,
            output_tokens,
            thinking_tokens,
            content_tokens,
            cache_hit_rate,
            cost_usd,
            created_at,
            created_at_ms,
            rail_pos: "single".to_string(),
        });
    }

    items
}

fn get_antigravity_call_details(
    home: &Path,
    requested_conversation_id: Option<&str>,
) -> CallDetailsSnapshot {
    let mut found: Vec<(String, PathBuf, i64)> = Vec::new();
    let mut seen = std::collections::HashSet::new();

    for root in discover_antigravity_brain_roots(home) {
        let Ok(entries) = fs::read_dir(&root) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            let id = entry.file_name().to_string_lossy().to_string();
            let tp = path
                .join(".system_generated")
                .join("logs")
                .join("transcript.jsonl");
            if let Ok(meta) = fs::metadata(&tp) {
                if meta.len() > 0 && seen.insert(id.clone()) {
                    found.push((id, tp, mtime_ms(&path.join(".system_generated").join("logs").join("transcript.jsonl"))));
                }
            }
        }
    }

    found.sort_by(|a, b| b.2.cmp(&a.2));

    let now_ms = Utc::now().timestamp_millis();
    let sessions: Vec<CallDetailSessionOption> = found
        .iter()
        .take(25)
        .map(|(id, _, mt)| {
            let short = &id[..id.len().min(8)];
            let run_state = if now_ms - *mt < 15_000 {
                "RUN_STATE_RUNNING"
            } else {
                "RUN_STATE_IDLE"
            };
            CallDetailSessionOption {
                conversation_id: id.clone(),
                title: format!("Phiên {short}"),
                run_state: run_state.to_string(),
                last_active_at: format_ms_iso(*mt),
            }
        })
        .collect();

    let selected = requested_conversation_id
        .and_then(|req| found.iter().find(|(id, _, _)| id == req))
        .or_else(|| found.first());

    let Some((sel_id, sel_path, sel_mt)) = selected else {
        return finalize_snapshot(
            "antigravity",
            String::new(),
            "Chưa có phiên".to_string(),
            "RUN_STATE_IDLE".to_string(),
            sessions,
            Vec::new(),
        );
    };

    let short = &sel_id[..sel_id.len().min(8)];
    let run_state = if now_ms - *sel_mt < 15_000 {
        "RUN_STATE_RUNNING"
    } else {
        "RUN_STATE_IDLE"
    };

    let steps = parse_antigravity_transcript(sel_id, sel_path, "main", "Chính");

    finalize_snapshot(
        "antigravity",
        sel_id.clone(),
        format!("Phiên {short}"),
        run_state.to_string(),
        sessions,
        steps,
    )
}

// =============================================================================
// 2. Codex Analyzer (~/.codex/sessions/**/*.jsonl)
// =============================================================================

fn collect_files_recursive(dir: &Path, ext: &str, max_depth: usize, out: &mut Vec<(PathBuf, i64)>) {
    if max_depth == 0 || !dir.is_dir() {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_dir() {
            collect_files_recursive(&path, ext, max_depth - 1, out);
        } else if ft.is_file()
            && path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case(ext))
        {
            if let Ok(m) = fs::metadata(&path) {
                if m.len() > 0 {
                    out.push((path.clone(), mtime_ms(&path)));
                }
            }
        }
    }
}

fn parse_codex_session(session_id: &str, file_path: &Path) -> Vec<CallStepItem> {
    let Ok(raw) = fs::read_to_string(file_path) else {
        return Vec::new();
    };
    let mut items = Vec::new();
    let mut current_model = "codex".to_string();
    let mut turn_group = 0usize;
    let mut step_counter = 0usize;
    let mut prev_total_in = 0u64;
    let mut prev_total_cache = 0u64;
    let mut prev_total_out = 0u64;
    let mut prev_total_reason = 0u64;
    let mut last_event_ms: Option<i64> = None;

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(v) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };
        let ts_str = v.get("timestamp").and_then(|t| t.as_str()).unwrap_or("");
        let ts_ms = parse_iso_ms(ts_str).unwrap_or(0);
        let ev_type = v.get("type").and_then(|t| t.as_str()).unwrap_or("");
        let payload = v.get("payload");

        if ev_type == "turn_context" {
            if let Some(m) = payload
                .and_then(|p| p.get("model"))
                .and_then(|m| m.as_str())
                .filter(|s| !s.is_empty())
            {
                current_model = m.to_string();
            }
            turn_group += 1;
            if ts_ms > 0 {
                last_event_ms = Some(ts_ms);
            }
            continue;
        }

        if ev_type == "event_msg" {
            let ptype = payload
                .and_then(|p| p.get("type"))
                .and_then(|t| t.as_str())
                .unwrap_or("");
            if ptype == "user_message" {
                turn_group += 1;
                if ts_ms > 0 {
                    last_event_ms = Some(ts_ms);
                }
                continue;
            }
            if ptype == "token_count" {
                let info = payload.and_then(|p| p.get("info"));
                let last_u = info.and_then(|i| i.get("last_token_usage"));
                let total_u = info.and_then(|i| i.get("total_token_usage"));

                let (raw_in, cache_read, out_tok, reason_tok) = if let Some(lu) = last_u {
                    let i_t = lu.get("input_tokens").and_then(|x| x.as_u64()).unwrap_or(0);
                    let c_t = lu
                        .get("cached_input_tokens")
                        .and_then(|x| x.as_u64())
                        .unwrap_or(0);
                    let o_t = lu.get("output_tokens").and_then(|x| x.as_u64()).unwrap_or(0);
                    let r_t = lu
                        .get("reasoning_output_tokens")
                        .and_then(|x| x.as_u64())
                        .unwrap_or(0);
                    (i_t, c_t, o_t, r_t)
                } else if let Some(tu) = total_u {
                    let ti = tu.get("input_tokens").and_then(|x| x.as_u64()).unwrap_or(0);
                    let tc = tu
                        .get("cached_input_tokens")
                        .and_then(|x| x.as_u64())
                        .unwrap_or(0);
                    let to = tu.get("output_tokens").and_then(|x| x.as_u64()).unwrap_or(0);
                    let tr = tu
                        .get("reasoning_output_tokens")
                        .and_then(|x| x.as_u64())
                        .unwrap_or(0);
                    let di = ti.saturating_sub(prev_total_in);
                    let dc = tc.saturating_sub(prev_total_cache);
                    let do_ = to.saturating_sub(prev_total_out);
                    let dr = tr.saturating_sub(prev_total_reason);
                    prev_total_in = ti;
                    prev_total_cache = tc;
                    prev_total_out = to;
                    prev_total_reason = tr;
                    (di, dc, do_, dr)
                } else {
                    continue;
                };

                if raw_in + out_tok == 0 {
                    continue;
                }
                step_counter += 1;
                let uncached_in = raw_in.saturating_sub(cache_read);
                let context_tokens = raw_in.max(uncached_in + cache_read);
                let thinking_tokens = reason_tok.min(out_tok);
                let content_tokens = out_tok.saturating_sub(thinking_tokens);
                let cache_hit_rate = if context_tokens > 0 {
                    round1((cache_read as f64 / context_tokens as f64) * 100.0)
                } else {
                    0.0
                };
                let duration_sec = last_event_ms.and_then(|prev| {
                    if ts_ms > prev {
                        let d = (ts_ms - prev) as f64 / 1000.0;
                        if (0.2..=180.0).contains(&d) {
                            Some(round1(d))
                        } else {
                            None
                        }
                    } else {
                        None
                    }
                });
                let speed_tok_per_sec = duration_sec.and_then(|d| {
                    if d > 0.0 && out_tok > 0 {
                        Some(round1(out_tok as f64 / d))
                    } else {
                        None
                    }
                });
                let cost_usd = estimate_cost_usd(&current_model, uncached_in, cache_read, out_tok);
                if ts_ms > 0 {
                    last_event_ms = Some(ts_ms);
                }

                items.push(CallStepItem {
                    id: format!("{session_id}:{step_counter}"),
                    conversation_id: session_id.to_string(),
                    step_index: step_counter,
                    turn_group: turn_group.max(1),
                    role_kind: "main".to_string(),
                    role_tag: "Chính".to_string(),
                    model: current_model.clone(),
                    model_short: short_model_name(&current_model),
                    speed_tok_per_sec,
                    duration_sec,
                    context_tokens,
                    input_tokens: uncached_in,
                    cache_read_tokens: cache_read,
                    output_tokens: out_tok,
                    thinking_tokens,
                    content_tokens,
                    cache_hit_rate,
                    cost_usd,
                    created_at: if ts_str.is_empty() {
                        format_ms_iso(mtime_ms(file_path))
                    } else {
                        ts_str.to_string()
                    },
                    created_at_ms: ts_ms,
                    rail_pos: "single".to_string(),
                });
            }
        }
    }

    items
}

fn get_codex_call_details(
    home: &Path,
    requested_conversation_id: Option<&str>,
) -> CallDetailsSnapshot {
    let mut files = Vec::new();
    collect_files_recursive(&home.join(".codex").join("sessions"), "jsonl", 5, &mut files);
    files.sort_by(|a, b| b.1.cmp(&a.1));

    let now_ms = Utc::now().timestamp_millis();
    let entries: Vec<(String, PathBuf, i64, String)> = files
        .into_iter()
        .take(25)
        .map(|(p, mt)| {
            let stem = p
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("session")
                .to_string();
            let short = if stem.len() > 24 {
                format!("{}...", &stem[..24])
            } else {
                stem.clone()
            };
            (stem, p, mt, format!("Codex · {short}"))
        })
        .collect();

    let sessions: Vec<CallDetailSessionOption> = entries
        .iter()
        .map(|(id, _, mt, title)| CallDetailSessionOption {
            conversation_id: id.clone(),
            title: title.clone(),
            run_state: if now_ms - *mt < 15_000 {
                "RUN_STATE_RUNNING".to_string()
            } else {
                "RUN_STATE_IDLE".to_string()
            },
            last_active_at: format_ms_iso(*mt),
        })
        .collect();

    let selected = requested_conversation_id
        .and_then(|req| entries.iter().find(|(id, _, _, _)| id == req))
        .or_else(|| entries.first());

    let Some((sel_id, sel_path, sel_mt, sel_title)) = selected else {
        return finalize_snapshot(
            "codex",
            String::new(),
            "Chưa có phiên Codex".to_string(),
            "RUN_STATE_IDLE".to_string(),
            sessions,
            Vec::new(),
        );
    };

    let steps = parse_codex_session(sel_id, sel_path);
    finalize_snapshot(
        "codex",
        sel_id.clone(),
        sel_title.clone(),
        if now_ms - *sel_mt < 15_000 {
            "RUN_STATE_RUNNING".to_string()
        } else {
            "RUN_STATE_IDLE".to_string()
        },
        sessions,
        steps,
    )
}

// =============================================================================
// 3. Claude Code Analyzer (~/.claude/projects/**/*.jsonl)
// =============================================================================

fn parse_claude_session(session_id: &str, file_path: &Path) -> Vec<CallStepItem> {
    let Ok(raw) = fs::read_to_string(file_path) else {
        return Vec::new();
    };
    let mut items = Vec::new();
    let mut turn_group = 0usize;
    let mut step_counter = 0usize;
    let mut prev_ms: Option<i64> = None;

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(v) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };
        let ts_str = v.get("timestamp").and_then(|t| t.as_str()).unwrap_or("");
        let ts_ms = parse_iso_ms(ts_str).unwrap_or(0);
        let row_type = v.get("type").and_then(|t| t.as_str()).unwrap_or("");

        if row_type == "user" {
            turn_group += 1;
            if ts_ms > 0 {
                prev_ms = Some(ts_ms);
            }
            continue;
        }
        if row_type != "assistant" {
            continue;
        }
        let Some(msg) = v.get("message") else {
            continue;
        };
        let Some(usage) = msg.get("usage") else {
            continue;
        };

        let in_tok = usage
            .get("input_tokens")
            .and_then(|x| x.as_u64())
            .unwrap_or(0);
        let cache_create = usage
            .get("cache_creation_input_tokens")
            .and_then(|x| x.as_u64())
            .unwrap_or(0);
        let cache_read = usage
            .get("cache_read_input_tokens")
            .and_then(|x| x.as_u64())
            .unwrap_or(0);
        let out_tok = usage
            .get("output_tokens")
            .and_then(|x| x.as_u64())
            .unwrap_or(0);
        let uncached_in = in_tok + cache_create;
        if uncached_in + cache_read + out_tok == 0 {
            continue;
        }

        let model = msg
            .get("model")
            .and_then(|m| m.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("claude");
        let is_sidechain = v
            .get("isSidechain")
            .and_then(|b| b.as_bool())
            .unwrap_or(false);

        let mut think_chars = 0usize;
        let mut body_chars = 0usize;
        if let Some(arr) = msg.get("content").and_then(|c| c.as_array()) {
            for block in arr {
                let btype = block.get("type").and_then(|t| t.as_str()).unwrap_or("");
                if btype == "thinking" {
                    think_chars += block
                        .get("thinking")
                        .and_then(|s| s.as_str())
                        .map(|s| s.len())
                        .unwrap_or(0);
                } else {
                    body_chars += block.to_string().len();
                }
            }
        }
        let (thinking_tokens, content_tokens) =
            split_thinking_and_body(out_tok, think_chars, body_chars);

        let context_tokens = uncached_in + cache_read;
        let cache_hit_rate = if context_tokens > 0 {
            round1((cache_read as f64 / context_tokens as f64) * 100.0)
        } else {
            0.0
        };
        let duration_sec = prev_ms.and_then(|pm| {
            if ts_ms > pm {
                let d = (ts_ms - pm) as f64 / 1000.0;
                if (0.2..=180.0).contains(&d) {
                    Some(round1(d))
                } else {
                    None
                }
            } else {
                None
            }
        });
        let speed_tok_per_sec = duration_sec.and_then(|d| {
            if d > 0.0 && out_tok > 0 {
                Some(round1(out_tok as f64 / d))
            } else {
                None
            }
        });
        if ts_ms > 0 {
            prev_ms = Some(ts_ms);
        }

        step_counter += 1;
        let cost_usd = estimate_cost_usd(model, uncached_in, cache_read, out_tok);

        items.push(CallStepItem {
            id: format!("{session_id}:{step_counter}"),
            conversation_id: session_id.to_string(),
            step_index: step_counter,
            turn_group: turn_group.max(1),
            role_kind: if is_sidechain { "sub" } else { "main" }.to_string(),
            role_tag: if is_sidechain { "Phụ" } else { "Chính" }.to_string(),
            model: model.to_string(),
            model_short: short_model_name(model),
            speed_tok_per_sec,
            duration_sec,
            context_tokens,
            input_tokens: uncached_in,
            cache_read_tokens: cache_read,
            output_tokens: out_tok,
            thinking_tokens,
            content_tokens,
            cache_hit_rate,
            cost_usd,
            created_at: if ts_str.is_empty() {
                format_ms_iso(mtime_ms(file_path))
            } else {
                ts_str.to_string()
            },
            created_at_ms: ts_ms,
            rail_pos: "single".to_string(),
        });
    }

    items
}

fn get_claude_call_details(
    home: &Path,
    requested_conversation_id: Option<&str>,
) -> CallDetailsSnapshot {
    let mut files = Vec::new();
    collect_files_recursive(&home.join(".claude").join("projects"), "jsonl", 4, &mut files);
    files.sort_by(|a, b| b.1.cmp(&a.1));

    let now_ms = Utc::now().timestamp_millis();
    let entries: Vec<(String, PathBuf, i64, String)> = files
        .into_iter()
        .take(25)
        .map(|(p, mt)| {
            let stem = p
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("session")
                .to_string();
            let short: String = stem.chars().take(8).collect();
            let title = format!("Claude · Phiên {short}");
            (stem, p, mt, title)
        })
        .collect();

    let sessions: Vec<CallDetailSessionOption> = entries
        .iter()
        .map(|(id, _, mt, title)| CallDetailSessionOption {
            conversation_id: id.clone(),
            title: title.clone(),
            run_state: if now_ms - *mt < 15_000 {
                "RUN_STATE_RUNNING".to_string()
            } else {
                "RUN_STATE_IDLE".to_string()
            },
            last_active_at: format_ms_iso(*mt),
        })
        .collect();

    let selected = requested_conversation_id
        .and_then(|req| entries.iter().find(|(id, _, _, _)| id == req))
        .or_else(|| entries.first());

    let Some((sel_id, sel_path, sel_mt, sel_title)) = selected else {
        return finalize_snapshot(
            "claude",
            String::new(),
            "Chưa có phiên Claude".to_string(),
            "RUN_STATE_IDLE".to_string(),
            sessions,
            Vec::new(),
        );
    };

    let steps = parse_claude_session(sel_id, sel_path);
    finalize_snapshot(
        "claude",
        sel_id.clone(),
        sel_title.clone(),
        if now_ms - *sel_mt < 15_000 {
            "RUN_STATE_RUNNING".to_string()
        } else {
            "RUN_STATE_IDLE".to_string()
        },
        sessions,
        steps,
    )
}

// =============================================================================
// 4. Gemini CLI Analyzer (~/.gemini/tmp/*/chats/*.json)
// =============================================================================

fn parse_gemini_chat(session_id: &str, file_path: &Path) -> Vec<CallStepItem> {
    let Ok(raw) = fs::read_to_string(file_path) else {
        return Vec::new();
    };
    let Ok(doc) = serde_json::from_str::<Value>(&raw) else {
        return Vec::new();
    };
    let Some(messages) = doc.get("messages").and_then(|m| m.as_array()) else {
        return Vec::new();
    };

    let mut items = Vec::new();
    let mut turn_group = 0usize;
    let mut step_counter = 0usize;
    let mut prev_ms: Option<i64> = None;

    for msg in messages {
        let mtype = msg.get("type").and_then(|t| t.as_str()).unwrap_or("");
        let ts_str = msg.get("timestamp").and_then(|t| t.as_str()).unwrap_or("");
        let ts_ms = parse_iso_ms(ts_str).unwrap_or(0);
        if mtype == "user" {
            turn_group += 1;
            if ts_ms > 0 {
                prev_ms = Some(ts_ms);
            }
            continue;
        }
        if mtype != "gemini" {
            continue;
        }
        let Some(tokens) = msg.get("tokens") else {
            continue;
        };
        let in_tok = tokens.get("input").and_then(|x| x.as_u64()).unwrap_or(0);
        let cache_tok = tokens.get("cached").and_then(|x| x.as_u64()).unwrap_or(0);
        let out_tok = tokens.get("output").and_then(|x| x.as_u64()).unwrap_or(0);
        let thought_tok = tokens.get("thoughts").and_then(|x| x.as_u64()).unwrap_or(0);
        let total_out = out_tok + thought_tok;
        if in_tok + cache_tok + total_out == 0 {
            continue;
        }

        let model = msg
            .get("model")
            .and_then(|m| m.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("gemini");
        let uncached_in = in_tok.saturating_sub(cache_tok);
        let context_tokens = in_tok.max(uncached_in + cache_tok);
        let cache_hit_rate = if context_tokens > 0 {
            round1((cache_tok as f64 / context_tokens as f64) * 100.0)
        } else {
            0.0
        };
        let duration_sec = prev_ms.and_then(|pm| {
            if ts_ms > pm {
                let d = (ts_ms - pm) as f64 / 1000.0;
                if (0.2..=180.0).contains(&d) {
                    Some(round1(d))
                } else {
                    None
                }
            } else {
                None
            }
        });
        let speed_tok_per_sec = duration_sec.and_then(|d| {
            if d > 0.0 && total_out > 0 {
                Some(round1(total_out as f64 / d))
            } else {
                None
            }
        });
        if ts_ms > 0 {
            prev_ms = Some(ts_ms);
        }

        step_counter += 1;
        let cost_usd = estimate_cost_usd(model, uncached_in, cache_tok, total_out);

        items.push(CallStepItem {
            id: format!("{session_id}:{step_counter}"),
            conversation_id: session_id.to_string(),
            step_index: step_counter,
            turn_group: turn_group.max(1),
            role_kind: "main".to_string(),
            role_tag: "Chính".to_string(),
            model: model.to_string(),
            model_short: short_model_name(model),
            speed_tok_per_sec,
            duration_sec,
            context_tokens,
            input_tokens: uncached_in,
            cache_read_tokens: cache_tok,
            output_tokens: total_out,
            thinking_tokens: thought_tok,
            content_tokens: out_tok,
            cache_hit_rate,
            cost_usd,
            created_at: if ts_str.is_empty() {
                format_ms_iso(mtime_ms(file_path))
            } else {
                ts_str.to_string()
            },
            created_at_ms: ts_ms,
            rail_pos: "single".to_string(),
        });
    }

    items
}

fn get_gemini_call_details(
    home: &Path,
    requested_conversation_id: Option<&str>,
) -> CallDetailsSnapshot {
    let mut files = Vec::new();
    collect_files_recursive(&home.join(".gemini").join("tmp"), "json", 4, &mut files);
    files.retain(|(p, _)| {
        p.parent()
            .and_then(|d| d.file_name())
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.eq_ignore_ascii_case("chats"))
    });
    files.sort_by(|a, b| b.1.cmp(&a.1));

    let now_ms = Utc::now().timestamp_millis();
    let entries: Vec<(String, PathBuf, i64, String)> = files
        .into_iter()
        .take(25)
        .map(|(p, mt)| {
            let stem = p
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("session")
                .to_string();
            let short = if stem.len() > 22 {
                format!("{}...", &stem[..22])
            } else {
                stem.clone()
            };
            (stem, p, mt, format!("Gemini · {short}"))
        })
        .collect();

    let sessions: Vec<CallDetailSessionOption> = entries
        .iter()
        .map(|(id, _, mt, title)| CallDetailSessionOption {
            conversation_id: id.clone(),
            title: title.clone(),
            run_state: if now_ms - *mt < 15_000 {
                "RUN_STATE_RUNNING".to_string()
            } else {
                "RUN_STATE_IDLE".to_string()
            },
            last_active_at: format_ms_iso(*mt),
        })
        .collect();

    let selected = requested_conversation_id
        .and_then(|req| entries.iter().find(|(id, _, _, _)| id == req))
        .or_else(|| entries.first());

    let Some((sel_id, sel_path, sel_mt, sel_title)) = selected else {
        return finalize_snapshot(
            "gemini",
            String::new(),
            "Chưa có phiên Gemini".to_string(),
            "RUN_STATE_IDLE".to_string(),
            sessions,
            Vec::new(),
        );
    };

    let steps = parse_gemini_chat(sel_id, sel_path);
    finalize_snapshot(
        "gemini",
        sel_id.clone(),
        sel_title.clone(),
        if now_ms - *sel_mt < 15_000 {
            "RUN_STATE_RUNNING".to_string()
        } else {
            "RUN_STATE_IDLE".to_string()
        },
        sessions,
        steps,
    )
}

// =============================================================================
// 5. Generic JSONL Session Scanner for Other AI Platforms
// =============================================================================

fn platform_scan_roots(home: &Path, platform: &str) -> Vec<PathBuf> {
    match platform {
        "cursor" => vec![home.join(".cursor").join("chats"), home.join(".cursor").join("projects")],
        "windsurf" => vec![home.join(".codeium").join("windsurf").join("cascade")],
        "kiro" => vec![home.join(".kiro").join("sessions"), home.join(".kiro").join("logs")],
        "github-copilot" => vec![home.join(".copilot").join("session-state")],
        "trae" | "trae_solo" | "trae_cn" | "trae_solo_cn" => {
            vec![home.join(".trae").join("sessions"), home.join(".trae").join("logs")]
        }
        "qoder" | "qoder_cn" => vec![home.join(".qoder").join("sessions")],
        "codebuddy" | "codebuddy_cn" => vec![home.join(".codebuddy").join("sessions")],
        "workbuddy" | "workbuddy_ai" => vec![home.join(".workbuddy").join("sessions")],
        "zed" => vec![home.join(".config").join("zed").join("conversations")],
        "opencode" => vec![home.join(".local").join("share").join("opencode")],
        "grok" => vec![home.join(".grok").join("sessions")],
        "minimaxcode" => vec![home.join(".minimax").join("sessions")],
        "t3code" => vec![home.join(".t3code").join("sessions")],
        "zcode" => vec![home.join(".zcode").join("sessions")],
        _ => Vec::new(),
    }
}

fn parse_generic_jsonl(session_id: &str, file_path: &Path, default_model: &str) -> Vec<CallStepItem> {
    let Ok(raw) = fs::read_to_string(file_path) else {
        return Vec::new();
    };
    let mut items = Vec::new();
    let mut turn_group = 1usize;
    let mut step_counter = 0usize;

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(v) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };
        let usage = v
            .get("usage")
            .or_else(|| v.get("message").and_then(|m| m.get("usage")))
            .or_else(|| v.get("tokens"));
        let Some(u) = usage else {
            if v.get("role").and_then(|r| r.as_str()) == Some("user") {
                turn_group += 1;
            }
            continue;
        };
        let in_tok = u
            .get("input_tokens")
            .or_else(|| u.get("prompt_tokens"))
            .or_else(|| u.get("input"))
            .and_then(|x| x.as_u64())
            .unwrap_or(0);
        let cache_tok = u
            .get("cache_read_input_tokens")
            .or_else(|| u.get("cache_read_tokens"))
            .or_else(|| u.get("cached_input_tokens"))
            .or_else(|| u.get("cached"))
            .and_then(|x| x.as_u64())
            .unwrap_or(0);
        let out_tok = u
            .get("output_tokens")
            .or_else(|| u.get("completion_tokens"))
            .or_else(|| u.get("output"))
            .and_then(|x| x.as_u64())
            .unwrap_or(0);
        let think_tok = u
            .get("reasoning_output_tokens")
            .or_else(|| u.get("thinking_tokens"))
            .or_else(|| u.get("thoughts"))
            .and_then(|x| x.as_u64())
            .unwrap_or(0);
        if in_tok + cache_tok + out_tok == 0 {
            continue;
        }
        let model = v
            .get("model")
            .or_else(|| v.get("message").and_then(|m| m.get("model")))
            .and_then(|m| m.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(default_model);
        let ts_str = v
            .get("timestamp")
            .or_else(|| v.get("created_at"))
            .and_then(|t| t.as_str())
            .unwrap_or("");
        let ts_ms = parse_iso_ms(ts_str).unwrap_or_else(|| mtime_ms(file_path));
        let context_tokens = in_tok + cache_tok;
        let cache_hit_rate = if context_tokens > 0 {
            round1((cache_tok as f64 / context_tokens as f64) * 100.0)
        } else {
            0.0
        };
        let thinking = think_tok.min(out_tok);
        let content = out_tok.saturating_sub(thinking);
        step_counter += 1;

        items.push(CallStepItem {
            id: format!("{session_id}:{step_counter}"),
            conversation_id: session_id.to_string(),
            step_index: step_counter,
            turn_group,
            role_kind: "main".to_string(),
            role_tag: "Chính".to_string(),
            model: model.to_string(),
            model_short: short_model_name(model),
            speed_tok_per_sec: None,
            duration_sec: None,
            context_tokens,
            input_tokens: in_tok,
            cache_read_tokens: cache_tok,
            output_tokens: out_tok,
            thinking_tokens: thinking,
            content_tokens: content,
            cache_hit_rate,
            cost_usd: estimate_cost_usd(model, in_tok, cache_tok, out_tok),
            created_at: if ts_str.is_empty() {
                format_ms_iso(ts_ms)
            } else {
                ts_str.to_string()
            },
            created_at_ms: ts_ms,
            rail_pos: "single".to_string(),
        });
    }

    items
}

fn get_generic_platform_call_details(
    home: &Path,
    platform: &str,
    requested_conversation_id: Option<&str>,
) -> CallDetailsSnapshot {
    let mut files = Vec::new();
    for root in platform_scan_roots(home, platform) {
        collect_files_recursive(&root, "jsonl", 4, &mut files);
    }
    files.sort_by(|a, b| b.1.cmp(&a.1));

    let now_ms = Utc::now().timestamp_millis();
    let entries: Vec<(String, PathBuf, i64, String)> = files
        .into_iter()
        .take(25)
        .map(|(p, mt)| {
            let stem = p
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("session")
                .to_string();
            let short: String = stem.chars().take(12).collect();
            let title = format!("Phiên {short}");
            (stem, p, mt, title)
        })
        .collect();

    let sessions: Vec<CallDetailSessionOption> = entries
        .iter()
        .map(|(id, _, mt, title)| CallDetailSessionOption {
            conversation_id: id.clone(),
            title: title.clone(),
            run_state: if now_ms - *mt < 15_000 {
                "RUN_STATE_RUNNING".to_string()
            } else {
                "RUN_STATE_IDLE".to_string()
            },
            last_active_at: format_ms_iso(*mt),
        })
        .collect();

    let selected = requested_conversation_id
        .and_then(|req| entries.iter().find(|(id, _, _, _)| id == req))
        .or_else(|| entries.first());

    let Some((sel_id, sel_path, sel_mt, sel_title)) = selected else {
        return finalize_snapshot(
            platform,
            String::new(),
            "Chưa có phiên ghi nhận".to_string(),
            "RUN_STATE_IDLE".to_string(),
            sessions,
            Vec::new(),
        );
    };

    let steps = parse_generic_jsonl(sel_id, sel_path, platform);
    finalize_snapshot(
        platform,
        sel_id.clone(),
        sel_title.clone(),
        if now_ms - *sel_mt < 15_000 {
            "RUN_STATE_RUNNING".to_string()
        } else {
            "RUN_STATE_IDLE".to_string()
        },
        sessions,
        steps,
    )
}

struct CachedCallDetailsEntry {
    captured_at: std::time::Instant,
    snapshot: CallDetailsSnapshot,
}

static CALL_DETAILS_CACHE: std::sync::OnceLock<
    std::sync::Mutex<HashMap<String, CachedCallDetailsEntry>>,
> = std::sync::OnceLock::new();

const CALL_DETAILS_CACHE_TTL: std::time::Duration = std::time::Duration::from_secs(10);

pub fn get_call_details(
    platform: &str,
    conversation_id: Option<&str>,
) -> Result<CallDetailsSnapshot, String> {
    let norm = platform.trim().to_lowercase();
    let cache_key = format!("{}::{}", norm, conversation_id.unwrap_or(""));
    let cache = CALL_DETAILS_CACHE.get_or_init(|| std::sync::Mutex::new(HashMap::new()));
    if let Ok(guard) = cache.lock() {
        if let Some(entry) = guard.get(&cache_key) {
            if entry.captured_at.elapsed() < CALL_DETAILS_CACHE_TTL {
                return Ok(entry.snapshot.clone());
            }
        }
    }

    let home = dirs::home_dir().ok_or_else(|| "Không xác định được thư mục người dùng.".to_string())?;
    let snap = match norm.as_str() {
        "antigravity" | "antigravity_ide" | "overview" | "" => {
            get_antigravity_call_details(&home, conversation_id)
        }
        "codex" => get_codex_call_details(&home, conversation_id),
        "claude" | "claude-cli" | "claude_cli" => get_claude_call_details(&home, conversation_id),
        "gemini" | "gemini_desktop" | "gemini-desktop" => {
            get_gemini_call_details(&home, conversation_id)
        }
        other => get_generic_platform_call_details(&home, other, conversation_id),
    };
    if let Ok(mut guard) = cache.lock() {
        guard.insert(
            cache_key,
            CachedCallDetailsEntry {
                captured_at: std::time::Instant::now(),
                snapshot: snap.clone(),
            },
        );
    }
    Ok(snap)
}
