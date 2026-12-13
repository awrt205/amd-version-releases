//! AMD+ Context Engine V2.0.0 — Clean-Room Rust Context Optimization,
//! Multi-AI Schema Diet, Zero-Overlap `agy-fast` Coexistence & Self-Healing Doctor.

pub mod compressors;
pub mod constants;
pub mod hooks;
pub mod project;
pub mod sandbox;
pub mod schema_diet;
pub mod store;

use std::path::Path;

use serde::{Deserialize, Serialize};

use constants::{ENGINE_VERSION, STATIC_CONTEXT_INSTRUCTIONS};
use project::{context_root_dir, detect_agy_fast_installed, resolve_project};
use schema_diet::{
    audit_all_apps_schema_diet, clear_stale_antigravity_cli_schema_cache, AppSchemaDietReport,
};
use store::{ContextAnalyticsReport, ContextStore};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DoctorCheckItem {
    pub code: String,
    pub status: String, // "OK" | "WARN" | "FAIL"
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextDoctorReport {
    pub engine_version: String,
    pub agy_fast_coexisting: bool,
    pub auto_synced: bool,
    pub project_key: String,
    pub git_branch: String,
    pub db_path: String,
    pub checks: Vec<DoctorCheckItem>,
    pub schema_diet: Vec<AppSchemaDietReport>,
    pub analytics: ContextAnalyticsReport,
}

/// Runs D1-D8 diagnostics including SQLite FTS5 self-healing, `agy-fast` Zero-Overlap check,
/// stale Antigravity CLI schema cache cleanup, and Multi-AI MCP Schema Tax audit.
pub fn run_doctor(workspace: &Path, clean_agy_cache: bool) -> ContextDoctorReport {
    let project = resolve_project(workspace);
    let agy_fast = detect_agy_fast_installed();
    let mut checks = Vec::new();

    checks.push(DoctorCheckItem {
        code: "D1".to_string(),
        status: "OK".to_string(),
        message: format!("AMD+ Context Engine v{ENGINE_VERSION} (Rust Clean-Room)"),
    });

    checks.push(DoctorCheckItem {
        code: "D2".to_string(),
        status: "OK".to_string(),
        message: if agy_fast {
            "Co-op with agy-fast: OK (Zero-Overlap active — code tools deferred to agy-fast, max 2 eager tools)".to_string()
        } else {
            "Standalone mode: agy-fast not detected (full AMD+ toolset active)".to_string()
        },
    });

    match ContextStore::open(&project.db_path, false) {
        Ok(store) => {
            let drained = hooks::drain_spool(&project.spool_dir, &store);
            let ok = store.quick_integrity_check().unwrap_or(false);
            checks.push(DoctorCheckItem {
                code: "D3".to_string(),
                status: if ok { "OK" } else { "WARN" }.to_string(),
                message: format!(
                    "SQLite WAL + FTS5 (Porter + Trigram + line_units) integrity={}, spool_drained={drained}",
                    if ok { "OK" } else { "NEEDS_REBUILD" }
                ),
            });
            if let Ok(st) = store.stats() {
                checks.push(DoctorCheckItem {
                    code: "D4".to_string(),
                    status: "OK".to_string(),
                    message: format!(
                        "Sources={}, Chunks={}, Events={}, Facts={}, Saved={} tok ({:.1}%), DupReadsBlocked={}",
                        st.sources_count,
                        st.chunks_count,
                        st.events_count,
                        st.facts_count,
                        st.estimated_tokens_saved,
                        st.savings_percent,
                        st.duplicate_reads_prevented
                    ),
                });
            }
        }
        Err(err) => {
            checks.push(DoctorCheckItem {
                code: "D3".to_string(),
                status: "FAIL".to_string(),
                message: format!("SQLite store error: {err}"),
            });
        }
    }

    checks.push(DoctorCheckItem {
        code: "D5".to_string(),
        status: "OK".to_string(),
        message: format!(
            "Prompt-Cache Determinism: static instructions = {} chars (0 dynamic tokens)",
            STATIC_CONTEXT_INSTRUCTIONS.len()
        ),
    });

    let home = dirs::home_dir().unwrap_or_else(|| workspace.to_path_buf());
    if clean_agy_cache {
        let removed = clear_stale_antigravity_cli_schema_cache(&home);
        checks.push(DoctorCheckItem {
            code: "D6".to_string(),
            status: "OK".to_string(),
            message: format!("Cleared {removed} stale Antigravity CLI MCP schema cache dir(s)"),
        });
    }

    let schema_diet = audit_all_apps_schema_diet(&home);
    let high_tax_apps: Vec<String> = schema_diet
        .iter()
        .filter(|a| a.total_estimated_schema_tokens > 8_000)
        .map(|a| format!("{} (~{} tok/turn)", a.app_name, a.total_estimated_schema_tokens))
        .collect();
    checks.push(DoctorCheckItem {
        code: "D7".to_string(),
        status: if high_tax_apps.is_empty() { "OK" } else { "WARN" }.to_string(),
        message: if high_tax_apps.is_empty() {
            "MCP Schema Tax across detected AI apps is healthy (<=8k tok/turn)".to_string()
        } else {
            format!("High MCP Schema Tax detected: {}", high_tax_apps.join(", "))
        },
    });

    let analytics = ContextStore::aggregate_analytics_in_dir(&context_root_dir(), &project.db_path);

    // D8: Verify Antigravity plugin `hooks.json` uses valid grouped `{ matcher, hooks: [...] }` schema
    let hooks_path = home
        .join(".gemini")
        .join("config")
        .join("plugins")
        .join("amd-plus")
        .join("hooks.json");
    let (d8_status, d8_msg) = match std::fs::read_to_string(&hooks_path) {
        Ok(raw) => {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                let spec = val.get("amd-plus-context-v2");
                let pre_ok = spec
                    .and_then(|s| s.get("PreToolUse"))
                    .and_then(|a| a.as_array())
                    .and_then(|a| a.first())
                    .and_then(|g| g.get("hooks"))
                    .and_then(|h| h.as_array())
                    .is_some_and(|h| !h.is_empty());
                let post_ok = spec
                    .and_then(|s| s.get("PostToolUse"))
                    .and_then(|a| a.as_array())
                    .and_then(|a| a.first())
                    .and_then(|g| g.get("hooks"))
                    .and_then(|h| h.as_array())
                    .is_some_and(|h| !h.is_empty());
                if pre_ok && post_ok {
                    (
                        "OK",
                        format!(
                            "Antigravity Lifecycle Hooks active (grouped PreToolUse/PostToolUse + PreInvocation/SessionStart, {} DB(s) scanned, {} total events)",
                            analytics.projects_scanned, analytics.stats.events_count
                        ),
                    )
                } else {
                    (
                        "WARN",
                        "hooks.json uses outdated flat format (missing grouped `hooks` wrapper) — auto-sync will repair it".to_string(),
                    )
                }
            } else {
                ("WARN", "hooks.json is not valid JSON".to_string())
            }
        }
        Err(_) => (
            "WARN",
            "hooks.json not installed yet under ~/.gemini/config/plugins/amd-plus/".to_string(),
        ),
    };
    checks.push(DoctorCheckItem {
        code: "D8".to_string(),
        status: d8_status.to_string(),
        message: d8_msg,
    });

    // Update D4 to reflect global aggregated stats across all scanned project stores
    if let Some(d4) = checks.iter_mut().find(|c| c.code == "D4") {
        let st = &analytics.stats;
        d4.message = format!(
            "Projects={}, Sources={}, Chunks={}, Events={}, Facts={}, Saved={} tok ({:.1}%), DupReadsBlocked={}",
            analytics.projects_scanned,
            st.sources_count,
            st.chunks_count,
            st.events_count,
            st.facts_count,
            st.estimated_tokens_saved,
            st.savings_percent,
            st.duplicate_reads_prevented
        );
    }

    ContextDoctorReport {
        engine_version: ENGINE_VERSION.to_string(),
        agy_fast_coexisting: agy_fast,
        auto_synced: false,
        project_key: project.project_key,
        git_branch: project.git_branch,
        db_path: project.db_path.to_string_lossy().to_string(),
        checks,
        schema_diet,
        analytics,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tempfile::tempdir;

    #[test]
    fn agy_fast_coexistence_zero_overlap() {
        let dir = tempdir().unwrap();
        std::env::set_var("AMD_CONTEXT_DIR", dir.path().join("ctx"));

        // 1. SessionStart emits {} when agy-fast is present and no pending facts exist
        let ss = hooks::dispatch_hook("SessionStart", "antigravity", dir.path(), &json!({}), true);
        assert_eq!(ss, json!({}));

        // 2. PreToolUse ignores 100% of mcp_agy-fast_* calls (explicit allow on Antigravity)
        let fast_call = hooks::dispatch_hook(
            "PreToolUse",
            "antigravity",
            dir.path(),
            &json!({ "toolName": "mcp_agy-fast_fast_batch_search", "toolInput": {} }),
            true,
        );
        assert_eq!(fast_call, json!({ "decision": "allow" }));

        // 3. PreToolUse allows first ranged read_file, then blocks unchanged duplicate of the exact same slice
        let ranged_file = dir.path().join("demo.rs");
        std::fs::write(&ranged_file, "fn main() {\n    println!(\"hi\");\n}\n").unwrap();
        let ranged_payload = json!({
            "sessionId": "sess-ranged",
            "toolName": "read_file",
            "toolInput": {
                "Path": ranged_file.to_string_lossy().to_string(),
                "StartLine": 1,
                "EndLine": 50
            }
        });
        let ranged_first =
            hooks::dispatch_hook("PreToolUse", "antigravity", dir.path(), &ranged_payload, true);
        assert_eq!(ranged_first, json!({ "decision": "allow" }));
        let ranged_dup =
            hooks::dispatch_hook("PreToolUse", "antigravity", dir.path(), &ranged_payload, true);
        assert_eq!(ranged_dup["decision"], "deny");
        assert!(ranged_dup["reason"].as_str().unwrap().contains("Duplicate-Read Guard"));

        // 4. PreToolUse redirects blind lockfile read, auto-indexes into FTS5 & emits positive wording (never "BLOCKED")
        let lock_path = dir.path().join("package-lock.json");
        std::fs::write(&lock_path, "{\"name\":\"demo\",\"lockfileVersion\":3,\"packages\":{}}").unwrap();
        let lock_read = hooks::dispatch_hook(
            "PreToolUse",
            "antigravity",
            dir.path(),
            &json!({
                "toolName": "read_file",
                "toolInput": { "Path": lock_path.to_string_lossy().to_string() }
            }),
            true,
        );
        assert_eq!(lock_read["decision"], "deny");
        let reason = lock_read["reason"].as_str().unwrap();
        assert!(reason.contains("Redirected"));
        assert!(reason.contains("s1"));
        assert!(!reason.contains("BLOCKED"));

        // 4b. PostToolUse edit auto-populates branch project_facts on drain
        let _ = hooks::dispatch_hook(
            "PostToolUse",
            "antigravity",
            dir.path(),
            &json!({
                "toolCall": {
                    "name": "edit_file",
                    "args": { "Path": ranged_file.to_string_lossy().to_string() }
                }
            }),
            true,
        );

        // 4c. PostToolUse active NO-LOSSY-CUT compression on large run_command output (> 4 KB)
        let art_dir = dir.path().join("artifacts");
        let step_dir = art_dir.join(".system_generated").join("steps").join("42");
        std::fs::create_dir_all(&step_dir).unwrap();
        let mut big_log = String::from("Starting cargo build...\n");
        for i in 0..700 {
            big_log.push_str(&format!(
                "\x1b[33mwarning: unused variable `tmp_{i}` in src/module_{i}.rs:{i}\x1b[0m\n"
            ));
        }
        big_log.push_str("error[E0382]: borrow of moved value at src/app.rs:99\nBUILD FAILED\n");
        std::fs::write(step_dir.join("output.txt"), &big_log).unwrap();

        let post_cmd = hooks::dispatch_hook(
            "PostToolUse",
            "antigravity",
            dir.path(),
            &json!({
                "sessionId": "sess-ranged",
                "stepIdx": 42,
                "artifactDirectoryPath": art_dir.to_string_lossy().to_string(),
                "toolCall": {
                    "name": "run_command",
                    "args": { "CommandLine": "cargo build", "toolSummary": "Biên dịch Rust" }
                }
            }),
            true,
        );
        let overwritten = post_cmd["overwriteResult"]
            .as_str()
            .expect("expected active NO-LOSSY-CUT overwriteResult for >4KB command log");
        assert!(overwritten.len() * 4 < big_log.len());
        assert!(overwritten.contains("NO-LOSSY-CUT"));
        assert!(overwritten.contains("ctx_search(source:"));

        // Verify PreToolUse guard + PostToolUse active compression enqueued real savings & zero-byte edit checkpoints stay out of recent_events!
        let ctx_root = dir.path().join("ctx");
        let project = project::resolve_project(dir.path());
        let agg = ContextStore::aggregate_analytics_in_dir(&ctx_root, &project.db_path);
        assert!(agg.projects_scanned >= 1);
        assert!(agg.stats.events_count >= 3);
        assert!(agg.stats.checkpoints_count >= 1);
        assert!(agg.stats.sources_count >= 2);
        assert!(agg.stats.facts_count >= 1);
        assert!(agg.stats.duplicate_reads_prevented >= 1);
        assert!(agg.stats.bytes_avoided > 30_000);
        assert!(agg.stats.estimated_tokens_saved > 7_500);
        assert!(!agg.daily_series.is_empty());
        assert!(agg.recent_events.iter().any(|e| e.category == "cmd_compress" && e.saved_tokens > 5_000));
        assert!(agg.recent_events.iter().all(|e| e.category != "edit"));

        // 5. PreInvocation >150k emits 0-token user_markdown with empty systemMessage
        let warn = hooks::dispatch_hook(
            "PreInvocation",
            "antigravity",
            dir.path(),
            &json!({ "invocationNum": 0, "contextTokens": 165_000 }),
            true,
        );
        let sm = &warn["injectSteps"][0]["systemMessage"];
        assert_eq!(sm["systemMessage"], "");
        assert!(sm["metadata"]["user_markdown"]
            .as_str()
            .unwrap()
            .contains("165k"));
    }

    #[test]
    fn compressors_reduce_logs_dom_and_skeleton() {
        let mut noisy = String::new();
        for i in 0..120 {
            noisy.push_str(&format!(
                "\x1b[31merror[E0382]: borrow of moved value at src/app.rs:{i}\x1b[0m\n"
            ));
        }
        let compressed = compressors::compress_terminal_logs(&noisy, 2048);
        assert!(compressed.len() * 5 < noisy.len());
        assert!(!compressed.contains("\x1b["));

        let mut dom = String::new();
        for i in 0..80 {
            dom.push_str(&format!("  - generic [aria-hidden=\"true\"] decorative-{i}\n"));
        }
        dom.push_str("  - button \"Submit Order\" [ref=b1]\n");
        let compact_dom = compressors::compact_dom_snapshot(&dom, 2048);
        assert!(compact_dom.contains("Submit Order"));
        assert!(!compact_dom.contains("decorative-40"));

        let skel = compressors::extract_code_skeleton(
            "pub fn hello(x: i32) -> i32 {\n  let a = x + 1;\n  let b = a * 2;\n  b\n}\n",
            1024,
        );
        assert!(skel.contains("L1: pub fn hello"));
        assert!(!skel.contains("let a = x + 1"));
    }

    #[test]
    fn fts_rrf_dedup_facts_and_compaction_work() {
        let dir = tempdir().unwrap();
        let db_path = dir.path().join("context.db");
        let mut store = ContextStore::open(&db_path, false).unwrap();

        // Index & Hybrid FTS5 search
        let src = store
            .index_content(
                "guide.md",
                "content",
                None,
                "# Auth\nUse Noise_XX_25519_AESGCM_SHA256 for Muse gateway tunnel.\n\n# Quota\nWeekly tokens reset at midnight.",
                "sess-1",
                "main",
                "t1",
            )
            .unwrap();
        assert_eq!(src.handle, "s1");

        let res = store
            .search("Noise_XX_25519", Some("s1"), Some("main"), 3, "sess-test-a")
            .unwrap();
        assert!(!res.hits.is_empty());
        assert!(res.hits[0].snippet.contains("Noise_XX_25519"));

        // Ordered read
        let ord = store
            .search("", Some("s1"), None, 2, "sess-test-b")
            .unwrap();
        assert!(!ord.hits.is_empty());

        // Duplicate-Read Tracker
        let sample_file = dir.path().join("sample.txt");
        std::fs::write(&sample_file, "hello world").unwrap();
        let first = store.check_and_track_read("sess-1", &sample_file, 1).unwrap();
        assert!(!first.is_duplicate);
        let second = store.check_and_track_read("sess-1", &sample_file, 2).unwrap();
        assert!(second.is_duplicate && second.unchanged);

        // Project Facts auto-stale check
        store
            .upsert_fact(
                "main",
                "t1",
                "arch",
                "Uses Rust SQLite WAL",
                &[sample_file.to_string_lossy().to_string()],
            )
            .unwrap();
        let fresh = store.list_facts("main", Some("t1")).unwrap();
        assert_eq!(fresh.len(), 1);
        assert!(!fresh[0].stale);
        std::fs::write(&sample_file, "modified content").unwrap();
        let after_edit = store.list_facts("main", Some("t1")).unwrap();
        assert!(after_edit[0].stale);

        // Compaction state budget <= 2048 B & NO-LOSSY-CUT pointer
        let big = "x".repeat(900);
        store
            .record_event("sess-1", "main", "t1", "decision", "Keep Zero-Overlap", &big, 20_000, 1_000, "", "")
            .unwrap();
        let state_xml = store.render_compaction_state("sess-1", "main").unwrap();
        assert!(state_xml.len() <= constants::STATE_BUDGET_BYTES);
        assert!(state_xml.contains("ctx_resume(seq:"));

        // ADR-0004 stats
        let st = store.stats().unwrap();
        assert_eq!(st.bytes_avoided, 19_000);
        assert_eq!(st.bytes_returned, 1_000);
        assert_eq!(st.savings_percent, 95.0);

        // Gemini Schema Sanitizer
        let mut schema = json!({
            "$schema": "http://json-schema.org/draft-07/schema#",
            "type": "object",
            "additionalProperties": false,
            "properties": {
                "mode": { "const": "clean" }
            }
        });
        schema_diet::sanitize_schema_for_gemini(&mut schema);
        assert!(schema.get("additionalProperties").is_none());
        assert_eq!(schema["properties"]["mode"]["enum"], json!(["clean"]));
    }
}
