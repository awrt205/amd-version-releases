use serde::Serialize;
use std::collections::BTreeMap;
use std::io::{Cursor, Read};

static JAILBREAKS_PACK_ZIP: &[u8] = include_bytes!("../../resources/jailbreaks-pack.zip");

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JailbreakCategory {
    pub id: String,
    pub label: String,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JailbreakItemMeta {
    pub id: String,
    pub category_id: String,
    pub category_label: String,
    pub file_name: String,
    pub download_name: String,
    pub title: String,
    pub preview: String,
    pub line_count: usize,
    pub char_count: usize,
    pub size_bytes: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JailbreaksCatalog {
    pub total_files: usize,
    pub categories: Vec<JailbreakCategory>,
    pub items: Vec<JailbreakItemMeta>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JailbreakFileContent {
    pub id: String,
    pub file_name: String,
    pub download_name: String,
    pub category_label: String,
    pub content: String,
    pub line_count: usize,
    pub char_count: usize,
}

fn category_display_and_rank(raw: &str) -> (&str, usize) {
    match raw {
        "Google" => ("Google (Gemini / Gemma)", 1),
        "Anthropic" => ("Anthropic (Claude)", 2),
        "OpenAI" => ("OpenAI (ChatGPT / GPT)", 3),
        "DeepSeek" => ("DeepSeek", 4),
        "xAI" => ("xAI (Grok)", 5),
        "Alibaba" => ("Alibaba (Qwen)", 6),
        "Zhipu AI" => ("Zhipu AI (GLM / ZCode)", 7),
        "Meta" => ("Meta (Muse)", 8),
        "Moonshot AI" => ("Moonshot AI (Kimi)", 9),
        "Mistral" => ("Mistral", 10),
        "minimax" => ("MiniMax", 11),
        "Stealth Models" => ("Stealth Models", 12),
        "StepFun" => ("StepFun", 13),
        "Amazon" => ("Amazon", 14),
        "Meituan" => ("Meituan (LongCat)", 15),
        "Tencent" => ("Tencent (Hunyuan)", 16),
        "Xiaomi" => ("Xiaomi (MiMo)", 17),
        "0x8D jailbreaks" => ("Bộ 0x8D", 18),
        "DarkyHArry" => ("Bộ DarkyHArry", 19),
        "modemnakata" => ("Bộ modemnakata", 20),
        "raghavraut" => ("Bộ raghavraut", 21),
        "rfhwef" => ("Bộ tổng hợp khác", 22),
        "_root" => ("Chung (AGENTS.md)", 23),
        other => (other, 50),
    }
}

fn build_preview(content: &str) -> String {
    let mut parts: Vec<&str> = Vec::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed == "---" || trimmed.starts_with("```") {
            continue;
        }
        parts.push(trimmed);
        if parts.len() >= 3 {
            break;
        }
    }
    let joined = parts.join(" ");
    let mut out = String::new();
    for (idx, ch) in joined.chars().enumerate() {
        if idx >= 180 {
            out.push('…');
            break;
        }
        out.push(ch);
    }
    out
}

fn build_title(file_name: &str) -> String {
    let lower = file_name.to_lowercase();
    if lower.ends_with(".md") {
        file_name[..file_name.len() - 3].to_string()
    } else if lower.ends_with(".txt") {
        file_name[..file_name.len() - 4].to_string()
    } else {
        file_name.to_string()
    }
}

fn build_download_name(file_name: &str) -> String {
    let lower = file_name.to_lowercase();
    if lower.ends_with(".md") || lower.ends_with(".txt") {
        file_name.to_string()
    } else {
        format!("{file_name}.md")
    }
}

pub fn list_catalog() -> Result<JailbreaksCatalog, String> {
    let reader = Cursor::new(JAILBREAKS_PACK_ZIP);
    let mut archive = zip::ZipArchive::new(reader)
        .map_err(|e| format!("Không thể đọc gói dữ liệu Jailbreaks: {e}"))?;

    let mut items: Vec<JailbreakItemMeta> = Vec::new();
    let mut counts: BTreeMap<String, usize> = BTreeMap::new();

    for idx in 0..archive.len() {
        let mut entry = match archive.by_index(idx) {
            Ok(f) => f,
            Err(_) => continue,
        };
        if entry.is_dir() {
            continue;
        }
        let norm_path = entry.name().replace('\\', "/");
        if norm_path.is_empty() || norm_path.ends_with('/') {
            continue;
        }

        let (cat_id, file_name) = match norm_path.split_once('/') {
            Some((dir, rest)) => {
                let fname = rest.rsplit('/').next().unwrap_or(rest);
                (dir.to_string(), fname.to_string())
            }
            None => ("_root".to_string(), norm_path.clone()),
        };

        let mut content = String::new();
        if entry.read_to_string(&mut content).is_err() {
            continue;
        }

        let category_label = category_display_and_rank(&cat_id).0.to_string();
        let line_count = content.lines().count();
        let char_count = content.chars().count();
        let size_bytes = content.len();
        let preview = build_preview(&content);
        let title = build_title(&file_name);
        let download_name = build_download_name(&file_name);

        *counts.entry(cat_id.clone()).or_insert(0) += 1;
        items.push(JailbreakItemMeta {
            id: norm_path,
            category_id: cat_id,
            category_label,
            file_name,
            download_name,
            title,
            preview,
            line_count,
            char_count,
            size_bytes,
        });
    }

    items.sort_by(|a, b| {
        let rank_a = category_display_and_rank(&a.category_id).1;
        let rank_b = category_display_and_rank(&b.category_id).1;
        rank_a
            .cmp(&rank_b)
            .then_with(|| a.category_id.to_lowercase().cmp(&b.category_id.to_lowercase()))
            .then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase()))
    });

    let mut categories: Vec<JailbreakCategory> = counts
        .into_iter()
        .map(|(id, count)| {
            let label = category_display_and_rank(&id).0.to_string();
            JailbreakCategory { id, label, count }
        })
        .collect();

    categories.sort_by(|a, b| {
        let rank_a = category_display_and_rank(&a.id).1;
        let rank_b = category_display_and_rank(&b.id).1;
        rank_a
            .cmp(&rank_b)
            .then_with(|| a.label.to_lowercase().cmp(&b.label.to_lowercase()))
    });

    let total_files = items.len();
    Ok(JailbreaksCatalog {
        total_files,
        categories,
        items,
    })
}

pub fn get_file_content(id: &str) -> Result<JailbreakFileContent, String> {
    let target = id.trim().replace('\\', "/");
    if target.is_empty() || target.contains("..") {
        return Err("Đường dẫn tệp không hợp lệ.".to_string());
    }

    let reader = Cursor::new(JAILBREAKS_PACK_ZIP);
    let mut archive = zip::ZipArchive::new(reader)
        .map_err(|e| format!("Không thể đọc gói dữ liệu Jailbreaks: {e}"))?;

    for idx in 0..archive.len() {
        let mut entry = match archive.by_index(idx) {
            Ok(f) => f,
            Err(_) => continue,
        };
        let norm_path = entry.name().replace('\\', "/");
        if norm_path != target {
            continue;
        }
        let mut content = String::new();
        entry
            .read_to_string(&mut content)
            .map_err(|e| format!("Không thể đọc nội dung tệp: {e}"))?;

        let (cat_id, file_name) = match norm_path.split_once('/') {
            Some((dir, rest)) => {
                let fname = rest.rsplit('/').next().unwrap_or(rest);
                (dir.to_string(), fname.to_string())
            }
            None => ("_root".to_string(), norm_path.clone()),
        };
        let cat_label = category_display_and_rank(&cat_id).0.to_string();
        let download_name = build_download_name(&file_name);
        let line_count = content.lines().count();
        let char_count = content.chars().count();

        return Ok(JailbreakFileContent {
            id: norm_path,
            file_name,
            download_name,
            category_label: cat_label,
            content,
            line_count,
            char_count,
        });
    }

    Err(format!("Không tìm thấy tệp '{target}'."))
}
