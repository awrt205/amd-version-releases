//! Centralized budget constants for AMD+ Context Engine V2.0.0 (Clean-Room Rust).

pub const ENGINE_VERSION: &str = "2.0.0";

/// Inline cap for sandbox/search responses before auto-externalization (16 KB).
pub const OUTPUT_CAP_BYTES: usize = 16 * 1024;
/// Preview returned inline when an output exceeds `OUTPUT_CAP_BYTES` (4 KB).
pub const EXEC_PREVIEW_BYTES: usize = 4 * 1024;
/// Trigger threshold when `intent` is supplied (5 KB).
pub const INTENT_EXTERNALIZE_BYTES: usize = 5 * 1024;
/// PostToolUse replacement threshold on hosts that support output replacement (4 KB).
pub const REPLACE_TRIGGER_BYTES: usize = 4 * 1024;
/// Hard budget for `<amd_context_state>` compaction block (2 KB).
pub const STATE_BUDGET_BYTES: usize = 2 * 1024;
/// Minimum line length converted into a `NO-LOSSY-CUT` pointer (`#seq -> ctx_resume`).
pub const POINTER_MIN_BYTES: usize = 640;
/// Maximum size for a single indexed chunk (4 KB).
pub const CHUNK_MAX_BYTES: usize = 4 * 1024;
/// Snippet extraction window around each matched keyword (+/- 300 chars).
pub const SNIPPET_WINDOW_CHARS: usize = 300;
/// Maximum snippet length per search hit (1,500 chars).
pub const SNIPPET_MAX_CHARS: usize = 1_500;
/// Hard cap for sandbox captured stdout+stderr (100 MB).
pub const SANDBOX_HARD_CAP_BYTES: usize = 100 * 1024 * 1024;
/// Maximum HTTP fetch body size for `safe_fetch` (20 MB).
pub const FETCH_MAX_BYTES: usize = 20 * 1024 * 1024;
/// Maximum redirect hops for `safe_fetch`.
pub const FETCH_MAX_REDIRECTS: usize = 5;
/// Cache TTL for fetched URLs (24 hours).
pub const FETCH_CACHE_TTL_SECS: i64 = 24 * 60 * 60;

/// Reciprocal Rank Fusion constant.
pub const RRF_K: f64 = 60.0;
/// Maximal Marginal Relevance trade-off parameter for post-compact recall.
pub const MMR_LAMBDA: f64 = 0.7;
/// Small-source share limit: returned search bytes stay <= 50% of small source unless ordered read.
pub const SMALL_SOURCE_SHARE: f64 = 0.5;
/// Lean hit cap when top hit matches all query terms.
pub const LEAN_HITS_CAP: usize = 3;

/// Per-subagent FloodGuard window (seconds), throttle count, and hard-block count.
pub const FLOOD_WINDOW_SECS: u64 = 60;
pub const FLOOD_THROTTLE_CALLS: usize = 3;
pub const FLOOD_BLOCK_CALLS: usize = 8;

/// SQLite busy timeout for hooks (250ms) vs MCP server (30s).
pub const HOOK_BUSY_TIMEOUT_MS: u64 = 250;
pub const SERVER_BUSY_TIMEOUT_MS: u64 = 30_000;

/// Context pressure thresholds (tokens).
pub const CONTEXT_WARN_TOKENS: u64 = 120_000;
pub const CONTEXT_CLIFF_TOKENS: u64 = 150_000;
/// Line threshold matching `agy-fast` & Antigravity built-in `read_file` allowlist.
pub const NATIVE_READ_MAX_LINES: usize = 800;
/// Byte threshold for blind full-file read protection (~46 KB).
pub const NATIVE_READ_MAX_BYTES: u64 = 46 * 1024;

/// Integer age decay table (x1000, half-life ~4 turns) for deterministic compaction ranking.
pub const DECAY_X1000: [u64; 16] = [
    1000, 841, 707, 595, 500, 420, 354, 297, 250, 210, 177, 149, 125, 105, 88, 74,
];

/// Token blackhole filenames blocked from blind full-file ingestion.
pub const BLACKHOLE_FILENAMES: &[&str] = &[
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "cargo.lock",
    "composer.lock",
    "poetry.lock",
    "gemfile.lock",
    "bun.lockb",
    "bun.lock",
];

/// Token blackhole suffixes blocked from blind full-file ingestion.
pub const BLACKHOLE_SUFFIXES: &[&str] = &[
    ".min.js",
    ".min.css",
    ".js.map",
    ".css.map",
    ".bundle.js",
    ".chunk.js",
];

/// Environment variables stripped before launching sandboxed subprocesses.
pub const PRELOAD_STRIP_ENV_VARS: &[&str] = &[
    "NODE_OPTIONS",
    "NODE_EXTRA_CA_CERTS",
    "NODE_V8_COVERAGE",
    "BUN_OPTIONS",
    "DENO_OPTIONS",
    "PYTHONSTARTUP",
    "PYTHONPATH",
    "BASH_ENV",
    "ENV",
    "RUBYOPT",
    "RUSTC_WRAPPER",
    "LD_PRELOAD",
    "DYLD_INSERT_LIBRARIES",
    "CORECLR_PROFILER",
];

/// Static MCP instructions (kept strictly constant for 100% prompt-cache determinism).
pub const STATIC_CONTEXT_INSTRUCTIONS: &str = concat!(
    "AMD+ Context Engine V2.0 (Zero-Overlap with agy-fast):\n",
    "- Code search/outline/edits/checks on Antigravity: keep agy-fast + built-in read_file (<=800 lines).\n",
    "- Heavy data (URLs, logs, JSON/CSV, DOM snapshots, >800-line files, agy-fast spill files): use ctx_index + ctx_search (NO-LOSSY-CUT handles s1..sN).\n",
    "- Cross-turn/cross-app memory: use ctx_task_scope(facts) & ctx_resume instead of re-reading unchanged files.\n",
    "- Context >150k: delegate image/log audits to subagents returning text-only summaries."
);
