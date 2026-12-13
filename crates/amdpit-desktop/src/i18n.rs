//! Bộ dịch i18n dùng chung nguyên bản các tệp `src/locales/vi.json` + `src/locales/chunks/*.json`.
//!
//! Nhúng trực tiếp bằng `include_str!`, hợp nhất sâu theo thứ tự của `src/i18n/index.ts`,
//! và hỗ trợ nội suy `{{var}}` tương thích i18next.

use std::collections::BTreeMap;
use std::sync::OnceLock;

use serde_json::Value;

const VI_ROOT_JSON: &str = include_str!("../../../src/locales/vi.json");
const VI_CORE_JSON: &str = include_str!("../../../src/locales/chunks/vi-core.json");
const VI_CODEX_JSON: &str = include_str!("../../../src/locales/chunks/vi-codex.json");
const VI_SETTINGS_JSON: &str = include_str!("../../../src/locales/chunks/vi-settings.json");
const VI_PLATFORMS_JSON: &str = include_str!("../../../src/locales/chunks/vi-platforms.json");

static CATALOG: OnceLock<BTreeMap<String, String>> = OnceLock::new();

fn deep_merge(base: &mut Value, overlay: Value) {
    match (base, overlay) {
        (Value::Object(base_map), Value::Object(overlay_map)) => {
            for (k, v) in overlay_map {
                match base_map.get_mut(&k) {
                    Some(existing) => deep_merge(existing, v),
                    None => {
                        base_map.insert(k, v);
                    }
                }
            }
        }
        (target, replacement) => {
            *target = replacement;
        }
    }
}

fn flatten_leaves(prefix: &str, value: &Value, out: &mut BTreeMap<String, String>) {
    match value {
        Value::Object(map) => {
            for (k, v) in map {
                let next = if prefix.is_empty() {
                    k.clone()
                } else {
                    format!("{prefix}.{k}")
                };
                flatten_leaves(&next, v, out);
            }
        }
        Value::String(text) => {
            out.insert(prefix.to_string(), text.clone());
        }
        Value::Number(num) => {
            out.insert(prefix.to_string(), num.to_string());
        }
        Value::Bool(flag) => {
            out.insert(prefix.to_string(), flag.to_string());
        }
        Value::Null | Value::Array(_) => {}
    }
}

/// Hợp nhất toàn bộ JSON tiếng Việt theo đúng thứ tự `vi.json` ← `vi-core` ← `vi-codex` ← `vi-settings` ← `vi-platforms`.
pub fn merged_locale_tree() -> Result<Value, String> {
    let mut root: Value = serde_json::from_str(VI_ROOT_JSON)
        .map_err(|err| format!("Lỗi phân tích src/locales/vi.json: {err}"))?;
    for (name, raw) in [
        ("vi-core.json", VI_CORE_JSON),
        ("vi-codex.json", VI_CODEX_JSON),
        ("vi-settings.json", VI_SETTINGS_JSON),
        ("vi-platforms.json", VI_PLATFORMS_JSON),
    ] {
        let chunk: Value = serde_json::from_str(raw)
            .map_err(|err| format!("Lỗi phân tích src/locales/chunks/{name}: {err}"))?;
        deep_merge(&mut root, chunk);
    }
    Ok(root)
}

fn catalog() -> &'static BTreeMap<String, String> {
    CATALOG.get_or_init(|| {
        let mut flat = BTreeMap::new();
        if let Ok(tree) = merged_locale_tree() {
            flatten_leaves("", &tree, &mut flat);
        }
        flat
    })
}

/// Tổng số khóa lá đã nạp vào bảng dịch.
pub fn key_count() -> usize {
    catalog().len()
}

/// Kiểm tra khóa có tồn tại trong bảng dịch không.
pub fn contains_key(key: &str) -> bool {
    catalog().contains_key(key)
}

/// Dịch khóa `key` với danh sách tham số nội suy `{{var}}` (tương thích i18next).
/// Nếu khóa chưa tồn tại, trả về chính `key` để tránh panic.
pub fn t(key: &str, args: &[(&str, &str)]) -> String {
    let template = match catalog().get(key) {
        Some(value) => value.as_str(),
        None => return key.to_string(),
    };
    interpolate(template, args)
}

/// Nội suy chuỗi mẫu có placeholder `{{name}}` (hỗ trợ cả khoảng trắng `{{ name }}`).
pub fn interpolate(template: &str, args: &[(&str, &str)]) -> String {
    if args.is_empty() || !template.contains("{{") {
        return template.to_string();
    }
    let mut out = String::with_capacity(template.len());
    let mut rest = template;
    while let Some(start) = rest.find("{{") {
        out.push_str(&rest[..start]);
        let after_open = &rest[start + 2..];
        if let Some(end) = after_open.find("}}") {
            let var_name = after_open[..end].trim();
            if let Some((_, replacement)) = args.iter().find(|(k, _)| *k == var_name) {
                out.push_str(replacement);
            } else {
                out.push_str(&rest[start..start + 2 + end + 2]);
            }
            rest = &after_open[end + 2..];
        } else {
            out.push_str(&rest[start..]);
            return out;
        }
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn locale_key_count_matches_merged_source_json() {
        let tree = merged_locale_tree().expect("merged locale tree must parse");
        let mut expected = BTreeMap::new();
        flatten_leaves("", &tree, &mut expected);
        assert!(expected.len() > 1000, "unexpectedly small locale: {}", expected.len());
        assert_eq!(key_count(), expected.len());
        assert_eq!(t("common.appName", &[]), "AMD+");
        assert_eq!(t("nav.dashboard", &[]), "Bảng điều khiển");
        assert_eq!(t("nav.settings", &[]), "Cài đặt");
    }

    #[test]
    fn interpolation_matches_i18next_placeholders() {
        assert_eq!(
            t("common.activeFilters", &[("count", "3")]),
            "Bộ lọc · 3"
        );
        assert_eq!(
            interpolate("Xin chào {{ name }}, còn {{count}} mục", &[("name", "AMD+"), ("count", "5")]),
            "Xin chào AMD+, còn 5 mục"
        );
        assert_eq!(t("missing.key.example", &[]), "missing.key.example");
    }
}
