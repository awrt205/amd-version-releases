//! 跨版本保留的界面偏好。
//! 存在数据目录，不依赖 WebView localStorage。

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::modules::account;
use crate::modules::atomic_write::write_string_atomic;

const UI_PREFERENCES_FILE: &str = "ui_preferences.json";

static PREFERENCES_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UiPreferences {
    #[serde(default)]
    pub values: BTreeMap<String, String>,
    #[serde(default)]
    pub revisions: BTreeMap<String, u64>,
}

fn preferences_path() -> Result<PathBuf, String> {
    Ok(account::get_data_dir()?.join(UI_PREFERENCES_FILE))
}

fn read_preferences_from_path(path: &PathBuf) -> Result<UiPreferences, String> {
    let raw = match std::fs::read_to_string(path) {
        Ok(raw) => raw,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(UiPreferences::default());
        }
        Err(error) => return Err(format!("Đọc tùy chọn giao diện thất bại: {error}")),
    };
    if raw.trim().is_empty() {
        return Err("Tệp tùy chọn giao diện trống, đã giữ lại tệp gốc".into());
    }
    serde_json::from_str(&raw).map_err(|error| format!("Định dạng tùy chọn giao diện không hợp lệ: {error}"))
}

fn write_preferences_to_path(path: &PathBuf, preferences: &UiPreferences) -> Result<(), String> {
    let raw = serde_json::to_string_pretty(preferences)
        .map_err(|error| format!("Tuần tự hóa tùy chọn giao diện thất bại: {error}"))?;
    write_string_atomic(path, &raw)
}

pub fn load_ui_preferences() -> Result<UiPreferences, String> {
    let _guard = PREFERENCES_LOCK
        .try_lock()
        .map_err(|_| "Tùy chọn giao diện đang được đọc/ghi, vui lòng thử lại".to_string())?;
    read_preferences_from_path(&preferences_path()?)
}

fn apply_values(preferences: &mut UiPreferences, values: BTreeMap<String, String>) -> bool {
    let mut changed = false;
    for (key, value) in values {
        if preferences.values.get(&key) != Some(&value) {
            let revision = preferences.revisions.entry(key.clone()).or_default();
            *revision = revision.saturating_add(1);
            preferences.values.insert(key, value);
            changed = true;
        }
    }
    changed
}

fn migrate_missing(preferences: &mut UiPreferences, legacy: BTreeMap<String, String>) -> bool {
    let missing = legacy
        .into_iter()
        .filter(|(key, _)| !preferences.values.contains_key(key))
        .collect();
    apply_values(preferences, missing)
}

fn update_value(
    preferences: &mut UiPreferences,
    key: String,
    value: String,
    expected_revision: u64,
) -> Result<bool, String> {
    if preferences.values.get(&key) == Some(&value) {
        return Ok(false);
    }
    let current_revision = preferences.revisions.get(&key).copied().unwrap_or(0);
    if current_revision != expected_revision {
        return Err("ui_preference_revision_conflict".into());
    }
    Ok(apply_values(preferences, BTreeMap::from([(key, value)])))
}

pub fn migrate_ui_preference_values(
    legacy: BTreeMap<String, String>,
) -> Result<UiPreferences, String> {
    mutate_preferences(|preferences| Ok(migrate_missing(preferences, legacy)))
}

pub fn update_ui_preference(
    key: String,
    value: String,
    expected_revision: u64,
) -> Result<UiPreferences, String> {
    mutate_preferences(|preferences| update_value(preferences, key, value, expected_revision))
}

fn mutate_preferences(
    edit: impl FnOnce(&mut UiPreferences) -> Result<bool, String>,
) -> Result<UiPreferences, String> {
    // Pure writer serialization (no guarded data): recover from poisoning.
    let _guard = PREFERENCES_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let path = preferences_path()?;
    let lock = std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(path.with_extension("lock"))
        .map_err(|error| format!("Mở khóa ghi tùy chọn giao diện thất bại: {error}"))?;
    fs2::FileExt::try_lock_exclusive(&lock)
        .map_err(|error| format!("Lấy khóa ghi tùy chọn giao diện thất bại: {error}"))?;
    let mut preferences = read_preferences_from_path(&path)?;
    if edit(&mut preferences)? {
        write_preferences_to_path(&path, &preferences)?;
    }
    Ok(preferences)
}

fn check_layout_revision(
    preferences: &UiPreferences,
    values: &BTreeMap<String, String>,
) -> Result<(), String> {
    const KEY: &str = "agtools.platform_layout.v1";
    let revision = |raw: Option<&String>| -> u64 {
        raw.and_then(|raw| serde_json::from_str::<serde_json::Value>(raw).ok())
            .and_then(|value| {
                value
                    .get("_layoutUpdatedAt")
                    .and_then(|value| value.as_u64())
            })
            .unwrap_or(0)
    };
    if values.contains_key(KEY) && revision(values.get(KEY)) < revision(preferences.values.get(KEY))
    {
        return Err("Bố cục nền tảng đã được cập nhật ở cửa sổ khác, đã giữ cài đặt mới hơn, vui lòng tải lại rồi thử lại".into());
    }
    Ok(())
}

pub fn save_ui_preferences(values: BTreeMap<String, String>) -> Result<UiPreferences, String> {
    mutate_preferences(|preferences| {
        check_layout_revision(preferences, &values)?;
        Ok(apply_values(preferences, values))
    })
}
