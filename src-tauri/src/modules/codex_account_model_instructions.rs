const CODEX_MODEL_INSTRUCTIONS_FILE_KEY: &str = "model_instructions_file";

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexModelInstructionsSetting {
    path: Option<String>,
    deferred: bool,
}

fn read_model_instructions_backup(
    base_dir: &Path,
) -> Result<Option<serde_json::Map<String, serde_json::Value>>, String> {
    match fs::read_to_string(deepseek_compaction_backup_path(base_dir)) {
        Ok(content) => serde_json::from_str(&content)
            .map(Some)
            .map_err(|error| format!("Không thể phân tích bản sao lưu cấu hình DeepSeek: {error}")),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("Không thể đọc bản sao lưu cấu hình DeepSeek: {error}")),
    }
}

pub fn read_model_instructions_setting(base_dir: &Path) -> Result<CodexModelInstructionsSetting, String> {
    let backup = read_model_instructions_backup(base_dir)?;
    let config = get_config_toml_path(base_dir);
    let mut doc = crate::modules::codex_config_format::load_codex_config_doc(&config)?;
    if let Some(record) = &backup {
        restore_deepseek_top_level_backup(&mut doc, record);
    }
    Ok(CodexModelInstructionsSetting {
        path: doc.get(CODEX_MODEL_INSTRUCTIONS_FILE_KEY)
            .and_then(toml_edit::Item::as_str)
            .map(str::to_owned),
        deferred: backup.is_some(),
    })
}

pub fn save_model_instructions_setting(
    base_dir: &Path,
    path: Option<String>,
) -> Result<CodexModelInstructionsSetting, String> {
    let selected = if let Some(path) = path {
        let absolute = std::path::absolute(base_dir.join(path))
            .map_err(|error| format!("Không thể mở tệp chỉ thị: {error}"))?;
        fs::read_to_string(&absolute)
            .map_err(|error| format!("Không thể đọc tệp chỉ thị UTF-8: {error}"))?;
        Some(absolute.into_os_string().into_string()
            .map_err(|_| "Đường dẫn tệp chỉ thị không thể ghi vào cấu hình Codex".to_string())?)
    } else {
        None
    };

    let _guard = CODEX_ACCOUNT_MUTATION_LOCK.lock().unwrap_or_else(|error| error.into_inner());
    let _lease = try_acquire_profile_mutation_lease(base_dir, "model-instructions-file")?;
    if let Some(mut backup) = read_model_instructions_backup(base_dir)? {
        let entry = match &selected {
            Some(path) => serde_json::json!({
                "present": true,
                "raw": toml_edit::Value::from(path.as_str()).to_string()
            }),
            None => serde_json::json!({"present": false}),
        };
        backup.entry(DEEPSEEK_TOP_LEVEL_BACKUP_SECTION)
            .or_insert_with(|| serde_json::json!({}))
            .as_object_mut()
            .ok_or_else(|| "Định dạng bản sao lưu cấu hình DeepSeek không hợp lệ".to_string())?
            .insert(CODEX_MODEL_INSTRUCTIONS_FILE_KEY.into(), entry);
        let content = serde_json::to_string_pretty(&backup).map_err(|error| error.to_string())?;
        write_string_atomic(&deepseek_compaction_backup_path(base_dir), &content)?;
        return Ok(CodexModelInstructionsSetting { path: selected, deferred: true });
    }

    let config = get_config_toml_path(base_dir);
    let mut doc = crate::modules::codex_config_format::load_codex_config_doc(&config)?;
    let changed = if let Some(path) = &selected {
        doc[CODEX_MODEL_INSTRUCTIONS_FILE_KEY] = toml_edit::value(path.as_str());
        true
    } else {
        doc.remove(CODEX_MODEL_INSTRUCTIONS_FILE_KEY).is_some()
    };
    if changed {
        fs::create_dir_all(base_dir).map_err(|error| format!("Tạo thư mục cấu hình Codex thất bại: {error}"))?;
        let content = crate::modules::codex_config_format::codex_config_doc_to_string(&mut doc);
        crate::modules::codex_config_format::write_codex_config_toml_atomic(&config, &content)?;
    }
    Ok(CodexModelInstructionsSetting { path: selected, deferred: false })
}
