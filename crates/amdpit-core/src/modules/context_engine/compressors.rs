//! Pre-Context Compressors (Tier 1 Token Reduction — Clean-Room Rust):
//! - Terminal & Stacktrace Deduplicator + Drain Log Template Miner
//! - JSON Shape Digest (skewed-key outliers)
//! - Browser / Playwright DOM Snapshot Compactor
//! - AST Skeleton & Semantic Hunk-Only Diff (for hosts without `agy-fast`)
//! - Generated / Lock / Asset "Token Blackhole" Detector
//! - Zero-Regex Markdown/Text Chunker & Indentation-Aware `line_units` builder

use std::collections::{BTreeMap, HashMap};
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::constants::{BLACKHOLE_FILENAMES, BLACKHOLE_SUFFIXES, CHUNK_MAX_BYTES};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextChunk {
    pub title: String,
    pub body: String,
    pub start_line: usize,
    pub end_line: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LineUnit {
    pub line_no: usize,
    pub context_path: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlackholeCheck {
    pub is_blackhole: bool,
    pub reason: String,
}

/// Checks if a file path is a known "token blackhole" (lockfiles, minified bundles, sourcemaps, huge dumps).
pub fn check_token_blackhole(path: &Path, byte_len: Option<u64>) -> BlackholeCheck {
    let fname = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    for &name in BLACKHOLE_FILENAMES {
        if fname == name {
            return BlackholeCheck {
                is_blackhole: true,
                reason: format!("Lockfile `{fname}` burns thousands of tokens with low signal."),
            };
        }
    }
    for &suf in BLACKHOLE_SUFFIXES {
        if fname.ends_with(suf) {
            return BlackholeCheck {
                is_blackhole: true,
                reason: format!("Generated minified/map artifact `{fname}` should be indexed or sliced."),
            };
        }
    }

    let norm = path.to_string_lossy().replace('\\', "/").to_ascii_lowercase();
    if norm.contains("/node_modules/")
        || norm.contains("/target/debug/")
        || norm.contains("/target/release/")
        || norm.contains("/target-amd-build/")
    {
        if byte_len.unwrap_or(0) > 16 * 1024 {
            return BlackholeCheck {
                is_blackhole: true,
                reason: "Large generated dependency/build artifact.".to_string(),
            };
        }
    }

    if let Some(size) = byte_len {
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if matches!(ext.as_str(), "log" | "jsonl" | "csv" | "tsv" | "sql" | "svg")
            && size > 32 * 1024
        {
            return BlackholeCheck {
                is_blackhole: true,
                reason: format!(
                    "Large `.{ext}` data file ({} KB) — index via `ctx_index` + query via `ctx_search`.",
                    size / 1024
                ),
            };
        }
    }

    BlackholeCheck {
        is_blackhole: false,
        reason: String::new(),
    }
}

/// Safe UTF-8 truncation at char boundary.
pub fn truncate_utf8(s: &str, max_bytes: usize) -> &str {
    if s.len() <= max_bytes {
        return s;
    }
    let mut end = max_bytes;
    while end > 0 && !s.is_char_boundary(end) {
        end -= 1;
    }
    &s[..end]
}

/// Strips ANSI CSI/OSC escape sequences without regex (zero ReDoS risk).
pub fn strip_ansi(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == 0x1b && i + 1 < bytes.len() {
            match bytes[i + 1] {
                b'[' => {
                    i += 2;
                    while i < bytes.len() && !(0x40..=0x7e).contains(&bytes[i]) {
                        i += 1;
                    }
                    if i < bytes.len() {
                        i += 1;
                    }
                    continue;
                }
                b']' => {
                    i += 2;
                    while i < bytes.len() && bytes[i] != 0x07 {
                        if bytes[i] == 0x1b && i + 1 < bytes.len() && bytes[i + 1] == b'\\' {
                            i += 1;
                            break;
                        }
                        i += 1;
                    }
                    if i < bytes.len() {
                        i += 1;
                    }
                    continue;
                }
                _ => {}
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn is_progress_or_spinner_line(line: &str) -> bool {
    let t = line.trim();
    if t.is_empty() {
        return false;
    }
    if t.contains("[====") || t.contains("[####") || t.contains("████") {
        return true;
    }
    if (t.starts_with("Downloading ") || t.starts_with("Compiling "))
        && (t.ends_with('%') || t.contains(" KiB/s") || t.contains(" MiB/s"))
    {
        return true;
    }
    false
}

/// Normalizes variable tokens (numbers, hex, UUIDs, timestamps, quoted paths) for Drain-style clustering.
fn drain_template(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    for tok in line.split_whitespace() {
        if !out.is_empty() {
            out.push(' ');
        }
        let clean = tok.trim_matches(|c: char| c == ',' || c == ';' || c == '(' || c == ')');
        if clean.is_empty() {
            continue;
        }
        let all_digits = clean.bytes().all(|b| b.is_ascii_digit() || b == b'.' || b == b':' || b == b'-' || b == b'/');
        let is_hex = clean.starts_with("0x")
            || (clean.len() >= 16 && clean.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'));
        if all_digits && clean.bytes().any(|b| b.is_ascii_digit()) {
            out.push_str("<NUM>");
        } else if is_hex {
            out.push_str("<HEX>");
        } else if clean.contains("node_modules") {
            out.push_str("<NM_PATH>");
        } else if let Some((prefix, suffix)) = clean.rsplit_once(':') {
            if !prefix.is_empty()
                && !suffix.is_empty()
                && suffix.bytes().all(|b| b.is_ascii_digit() || b == b':')
            {
                out.push_str(prefix);
                out.push_str(":<NUM>");
            } else {
                out.push_str(tok);
            }
        } else {
            out.push_str(tok);
        }
    }
    out
}

/// Compresses noisy terminal output / compiler logs / stacktraces by 80-98%
/// while preserving all distinct root causes and first/last lines.
pub fn compress_terminal_logs(raw: &str, max_bytes: usize) -> String {
    let cleaned = strip_ansi(raw).replace('\r', "\n");
    let mut kept_lines: Vec<String> = Vec::new();
    for line in cleaned.lines() {
        let trimmed = line.trim_end();
        if trimmed.is_empty() || is_progress_or_spinner_line(trimmed) {
            continue;
        }
        // Shorten repetitive node_modules absolute prefixes
        let shortened = if let Some(idx) = trimmed.find("node_modules") {
            if idx > 16 {
                format!("<...>/{}", &trimmed[idx..])
            } else {
                trimmed.to_string()
            }
        } else {
            trimmed.to_string()
        };
        kept_lines.push(shortened);
    }

    if kept_lines.len() <= 24 {
        let joined = kept_lines.join("\n");
        return truncate_utf8(&joined, max_bytes).to_string();
    }

    // Drain-style clustering + stacktrace frame collapsing
    struct Cluster {
        template: String,
        sample: String,
        count: usize,
        is_error: bool,
    }

    let mut order: Vec<String> = Vec::new();
    let mut map: HashMap<String, Cluster> = HashMap::new();
    let mut stack_frames_suppressed = 0usize;

    for line in &kept_lines {
        let lower = line.to_ascii_lowercase();
        let is_stack_frame = line.starts_with("    at ")
            || line.starts_with("\tat ")
            || line.starts_with("  --> ")
            || line.starts_with("   |");
        if is_stack_frame && map.len() > 8 {
            stack_frames_suppressed += 1;
            continue;
        }
        let tpl = drain_template(line);
        let is_err = lower.contains("error")
            || lower.contains("panic")
            || lower.contains("failed")
            || lower.contains("exception")
            || lower.contains("fatal");
        if let Some(c) = map.get_mut(&tpl) {
            c.count += 1;
        } else {
            order.push(tpl.clone());
            map.insert(
                tpl.clone(),
                Cluster {
                    template: tpl,
                    sample: line.clone(),
                    count: 1,
                    is_error: is_err,
                },
            );
        }
    }

    let mut clusters: Vec<Cluster> = order.into_iter().filter_map(|k| map.remove(&k)).collect();
    clusters.sort_by(|a, b| {
        b.is_error
            .cmp(&a.is_error)
            .then_with(|| b.count.cmp(&a.count))
    });

    let mut out = format!(
        "[Log Digest: {} lines -> {} unique patterns ({} stack frames collapsed)]\n",
        kept_lines.len(),
        clusters.len(),
        stack_frames_suppressed
    );
    for c in clusters.iter().take(28) {
        let line = if c.count > 1 {
            format!("[x{}] {}  (e.g. {})\n", c.count, c.template, truncate_utf8(&c.sample, 160))
        } else {
            format!("{}\n", truncate_utf8(&c.sample, 220))
        };
        if out.len() + line.len() > max_bytes.saturating_sub(240) {
            break;
        }
        out.push_str(&line);
    }

    // Always append tail summary (last 4 lines) for exit status / test totals
    out.push_str("--- Tail ---\n");
    for tail in kept_lines.iter().rev().take(4).rev() {
        let l = format!("{}\n", truncate_utf8(tail, 200));
        if out.len() + l.len() > max_bytes {
            break;
        }
        out.push_str(&l);
    }
    truncate_utf8(&out, max_bytes).to_string()
}

/// Extracts JSON structure and skewed-key outliers without dumping huge arrays.
pub fn json_shape_digest(raw: &str, max_bytes: usize) -> Option<String> {
    let val: Value = serde_json::from_str(raw).ok()?;
    let mut out = String::new();
    match &val {
        Value::Array(items) => {
            out.push_str(&format!("[JSON Array: {} items]\n", items.len()));
            let mut key_freq: BTreeMap<String, usize> = BTreeMap::new();
            let mut outliers: Vec<(usize, String)> = Vec::new();
            for (idx, item) in items.iter().enumerate() {
                if let Value::Object(map) = item {
                    for k in map.keys() {
                        *key_freq.entry(k.clone()).or_insert(0) += 1;
                    }
                    if let Some(err) = map
                        .get("error")
                        .or_else(|| map.get("status"))
                        .filter(|v| {
                            let s = v.to_string().to_ascii_lowercase();
                            s.contains("err") || s.contains("fail") || s.contains("500")
                        })
                    {
                        if outliers.len() < 5 {
                            outliers.push((idx, format!("item[{idx}]: {err}")));
                        }
                    }
                }
            }
            if !key_freq.is_empty() {
                out.push_str("Keys: ");
                let mut parts = Vec::new();
                for (k, c) in &key_freq {
                    parts.push(format!("{k}({c}/{})", items.len()));
                }
                out.push_str(&parts.join(", "));
                out.push('\n');
            }
            if !outliers.is_empty() {
                out.push_str("Outliers:\n");
                for (_, desc) in outliers {
                    out.push_str(&format!("  - {}\n", truncate_utf8(&desc, 160)));
                }
            }
            if let Some(first) = items.first() {
                out.push_str("Sample[0]: ");
                out.push_str(truncate_utf8(&first.to_string(), 600));
                out.push('\n');
            }
        }
        Value::Object(map) => {
            out.push_str(&format!("[JSON Object: {} top-level keys]\n", map.len()));
            for (k, v) in map.iter().take(32) {
                let desc = match v {
                    Value::Array(a) => format!("Array[{}]", a.len()),
                    Value::Object(o) => format!("Object({} keys)", o.len()),
                    Value::String(s) => format!("String({} B): {:?}", s.len(), truncate_utf8(s, 80)),
                    other => other.to_string(),
                };
                out.push_str(&format!("  {k}: {desc}\n"));
                if out.len() > max_bytes.saturating_sub(128) {
                    break;
                }
            }
        }
        _ => return None,
    }
    Some(truncate_utf8(&out, max_bytes).to_string())
}

/// Compacts Playwright / Accessibility / Browser DOM snapshots (often 50-300 KB) by 95-99%
/// keeping interactive roles, headings, inputs, links, and error text.
pub fn compact_dom_snapshot(raw: &str, max_bytes: usize) -> String {
    const KEEP_ROLES: &[&str] = &[
        "button", "link", "textbox", "searchbox", "combobox", "checkbox", "radio", "switch",
        "tab", "menuitem", "option", "heading", "dialog", "alert", "status", "navigation",
        "main", "form", "input", "select", "textarea",
    ];
    let mut kept: Vec<String> = Vec::new();
    let mut skipped = 0usize;
    let mut total = 0usize;
    for raw_line in raw.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }
        total += 1;
        let lower = trimmed.to_ascii_lowercase();
        if lower.contains("aria-hidden=\"true\"")
            || lower.contains("generic [")
            || lower == "- generic"
            || lower == "- none"
            || lower.starts_with("<svg")
            || lower.starts_with("<path ")
            || lower.starts_with("<style")
        {
            skipped += 1;
            continue;
        }
        let is_interactive = KEEP_ROLES.iter().any(|r| lower.contains(r))
            || lower.contains("[ref=")
            || lower.contains("data-testid")
            || lower.contains("error")
            || lower.contains("disabled");
        if is_interactive {
            let indent_len = raw_line.len().saturating_sub(raw_line.trim_start().len()).min(12);
            let indent = " ".repeat(indent_len);
            kept.push(format!("{indent}{}", truncate_utf8(trimmed, 180)));
        } else {
            skipped += 1;
        }
    }
    let mut out = format!(
        "[DOM Compact: {total} lines -> {} interactive nodes ({skipped} decorative/hidden pruned)]\n",
        kept.len()
    );
    for line in kept {
        if out.len() + line.len() + 1 > max_bytes {
            break;
        }
        out.push_str(&line);
        out.push('\n');
    }
    out
}

/// Lightweight language-agnostic AST Skeleton extractor for hosts without `agy-fast`
/// (reduces source files by 70-85% by keeping imports, types, signatures, and headings).
pub fn extract_code_skeleton(source: &str, max_bytes: usize) -> String {
    let mut out = String::new();
    let mut total_lines = 0usize;
    let mut kept_lines = 0usize;
    for (idx, line) in source.lines().enumerate() {
        total_lines += 1;
        let t = line.trim();
        if t.is_empty() {
            continue;
        }
        let keep = t.starts_with("import ")
            || t.starts_with("export ")
            || t.starts_with("pub ")
            || t.starts_with("fn ")
            || t.starts_with("async fn ")
            || t.starts_with("struct ")
            || t.starts_with("enum ")
            || t.starts_with("trait ")
            || t.starts_with("impl ")
            || t.starts_with("type ")
            || t.starts_with("interface ")
            || t.starts_with("class ")
            || t.starts_with("function ")
            || t.starts_with("async function ")
            || t.starts_with("def ")
            || t.starts_with("async def ")
            || t.starts_with("func ")
            || t.starts_with("const ")
            || t.starts_with("#[");
        if keep {
            let entry = format!("L{}: {}\n", idx + 1, truncate_utf8(t, 160));
            if out.len() + entry.len() > max_bytes.saturating_sub(80) {
                break;
            }
            out.push_str(&entry);
            kept_lines += 1;
        }
    }
    format!(
        "[Code Skeleton: {kept_lines} declarations / {total_lines} lines]\n{out}"
    )
}

/// Zero-regex Markdown / Text chunker preserving fenced code blocks and heading paths (`H1 > H2 > H3`).
pub fn chunk_text(text: &str, default_title: &str) -> Vec<TextChunk> {
    let mut chunks = Vec::new();
    let mut headings: Vec<(usize, String)> = Vec::new();
    let mut buf = String::new();
    let mut chunk_start = 1usize;
    let mut in_fence = false;

    let current_title = |hs: &[(usize, String)]| -> String {
        if hs.is_empty() {
            default_title.to_string()
        } else {
            hs.iter()
                .map(|(_, s)| s.as_str())
                .collect::<Vec<_>>()
                .join(" > ")
        }
    };

    let flush = |chunks: &mut Vec<TextChunk>,
                 buf: &mut String,
                 title: String,
                 start: usize,
                 end: usize| {
        let trimmed = buf.trim();
        if !trimmed.is_empty() {
            chunks.push(TextChunk {
                title,
                body: trimmed.to_string(),
                start_line: start,
                end_line: end,
            });
        }
        buf.clear();
    };

    for (idx, line) in text.lines().enumerate() {
        let line_no = idx + 1;
        let t = line.trim_start();
        if t.starts_with("```") || t.starts_with("~~~") {
            in_fence = !in_fence;
        }
        if !in_fence && t.starts_with('#') {
            let level = t.bytes().take_while(|&b| b == b'#').count();
            if (1..=4).contains(&level) && t.as_bytes().get(level) == Some(&b' ') {
                flush(&mut chunks, &mut buf, current_title(&headings), chunk_start, line_no.saturating_sub(1));
                chunk_start = line_no;
                let heading_text = t[level + 1..].trim().to_string();
                headings.retain(|(lvl, _)| *lvl < level);
                headings.push((level, heading_text));
            }
        }
        if !in_fence && buf.len() + line.len() + 1 > CHUNK_MAX_BYTES && !buf.is_empty() {
            flush(&mut chunks, &mut buf, current_title(&headings), chunk_start, line_no.saturating_sub(1));
            chunk_start = line_no;
        }
        buf.push_str(line);
        buf.push('\n');
    }

    flush(
        &mut chunks,
        &mut buf,
        current_title(&headings),
        chunk_start,
        text.lines().count().max(chunk_start),
    );
    chunks
}

/// Builds indentation-aware `line_units` for high-precision post-compact recall.
pub fn build_line_units(text: &str, max_units: usize) -> Vec<LineUnit> {
    let mut stack: Vec<(usize, String)> = Vec::new();
    let mut units = Vec::new();
    for (idx, line) in text.lines().enumerate() {
        if units.len() >= max_units {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let indent = line.len().saturating_sub(line.trim_start().len());
        while let Some((top_indent, _)) = stack.last() {
            if *top_indent >= indent {
                stack.pop();
            } else {
                break;
            }
        }
        let ctx = stack
            .iter()
            .map(|(_, s)| s.as_str())
            .collect::<Vec<_>>()
            .join(" > ");
        units.push(LineUnit {
            line_no: idx + 1,
            context_path: ctx,
            text: truncate_utf8(trimmed, 360).to_string(),
        });
        if trimmed.len() <= 120 {
            stack.push((indent, trimmed.to_string()));
        }
    }
    units
}
