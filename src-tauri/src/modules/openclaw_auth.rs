use crate::models::codex::CodexAccount;
use crate::modules::{codex_account, codex_oauth, logger};
use serde_json::{json, Value};
#[cfg(target_os = "macos")]
use sha2::{Digest, Sha256};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::process::Command;

const OPENCLAW_AUTH_PROFILES_FILENAME: &str = "auth-profiles.json";
const OPENCLAW_DEFAULT_AGENT_ID: &str = "main";
const OPENCLAW_CODEX_PROVIDER: &str = "openai-codex";
const OPENCLAW_CODEX_PROFILE_ID: &str = "openai-codex:default";
const OPENCLAW_CODEX_PROFILE_PREFIX: &str = "openai-codex:";
const OPENCLAW_AUTH_STORE_VERSION: i32 = 1;
#[cfg(target_os = "macos")]
const CODEX_KEYCHAIN_SERVICE: &str = "Codex Auth";

fn push_unique_path(paths: &mut Vec<PathBuf>, path: PathBuf) {
    if !paths.iter().any(|item| item == &path) {
        paths.push(path);
    }
}

fn resolve_user_path(raw: &str) -> PathBuf {
    let trimmed = raw.trim();
    if trimmed == "~" {
        if let Some(home) = dirs::home_dir() {
            return home;
        }
    }

    if let Some(stripped) = trimmed
        .strip_prefix("~/")
        .or_else(|| trimmed.strip_prefix("~\\"))
    {
        if let Some(home) = dirs::home_dir() {
            return home.join(stripped);
        }
    }

    PathBuf::from(trimmed)
}

fn get_openclaw_state_dir_candidates() -> Result<Vec<PathBuf>, String> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    for env_key in ["OPENCLAW_STATE_DIR", "CLAWDBOT_STATE_DIR"] {
        if let Ok(value) = std::env::var(env_key) {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                push_unique_path(&mut candidates, resolve_user_path(trimmed));
            }
        }
    }

    if let Some(home) = dirs::home_dir() {
        push_unique_path(&mut candidates, home.join(".openclaw"));
        push_unique_path(&mut candidates, home.join(".clawdbot"));
        push_unique_path(&mut candidates, home.join(".moldbot"));
        push_unique_path(&mut candidates, home.join(".moltbot"));
    }

    if candidates.is_empty() {
        return Err("Không thể suy ra thư mục state của OpenClaw".to_string());
    }

    Ok(candidates)
}

fn get_openclaw_auth_profiles_path_candidates() -> Result<Vec<PathBuf>, String> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    for env_key in ["OPENCLAW_AGENT_DIR", "PI_CODING_AGENT_DIR"] {
        if let Ok(value) = std::env::var(env_key) {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                push_unique_path(
                    &mut candidates,
                    resolve_user_path(trimmed).join(OPENCLAW_AUTH_PROFILES_FILENAME),
                );
            }
        }
    }

    let state_dir_candidates = get_openclaw_state_dir_candidates()?;
    let explicit_state_dir = ["OPENCLAW_STATE_DIR", "CLAWDBOT_STATE_DIR"]
        .iter()
        .find_map(|env_key| std::env::var(env_key).ok())
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .map(|value| resolve_user_path(&value));

    let preferred_state_dir = explicit_state_dir.unwrap_or_else(|| {
        state_dir_candidates
            .iter()
            .find(|path| path.exists())
            .cloned()
            .unwrap_or_else(|| state_dir_candidates[0].clone())
    });

    push_unique_path(
        &mut candidates,
        preferred_state_dir
            .join("agents")
            .join(OPENCLAW_DEFAULT_AGENT_ID)
            .join("agent")
            .join(OPENCLAW_AUTH_PROFILES_FILENAME),
    );

    for state_dir in state_dir_candidates {
        push_unique_path(
            &mut candidates,
            state_dir
                .join("agents")
                .join(OPENCLAW_DEFAULT_AGENT_ID)
                .join("agent")
                .join(OPENCLAW_AUTH_PROFILES_FILENAME),
        );
    }

    if candidates.is_empty() {
        return Err("Không thể suy luận đường dẫn OpenClaw auth-profiles.json".to_string());
    }

    Ok(candidates)
}

fn get_openclaw_auth_profiles_path() -> Result<PathBuf, String> {
    let candidates = get_openclaw_auth_profiles_path_candidates()?;
    Ok(candidates
        .first()
        .cloned()
        .ok_or_else(|| "Không thể suy luận đường dẫn OpenClaw auth-profiles.json".to_string())?)
}

fn atomic_write(path: &Path, content: &str) -> Result<(), String> {
    crate::modules::atomic_write::write_string_atomic(path, content)
        .map_err(|e| format!("Ghi auth-profiles.json thất bại: {}", e))
}

fn decode_token_exp_ms(access_token: &str) -> Option<i64> {
    let payload = codex_account::decode_jwt_payload(access_token).ok()?;
    payload.exp.map(|exp| exp * 1000)
}

fn build_openclaw_codex_payload(account: &CodexAccount) -> Result<Value, String> {
    let refresh = account
        .tokens
        .refresh_token
        .clone()
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| "Thiếu Codex refresh_token, không thể đồng bộ sang OpenClaw".to_string())?;
    let expires = decode_token_exp_ms(&account.tokens.access_token)
        .ok_or_else(|| "Codex access_token thiếu exp, không thể đồng bộ sang OpenClaw".to_string())?;

    let mut payload = json!({
        "type": "oauth",
        "provider": OPENCLAW_CODEX_PROVIDER,
        "access": account.tokens.access_token,
        "refresh": refresh,
        "expires": expires,
    });

    if let Some(account_id) = account
        .account_id
        .clone()
        .filter(|value| !value.trim().is_empty())
    {
        payload["accountId"] = json!(account_id);
    }
    if !account.email.trim().is_empty() {
        payload["email"] = json!(account.email.clone());
    }

    Ok(payload)
}

fn upsert_openclaw_codex_profile(auth_json: &mut Value, payload: Value) {
    if !auth_json.is_object() {
        *auth_json = json!({});
    }

    let Some(root) = auth_json.as_object_mut() else {
        return;
    };

    let profiles_value = root.entry("profiles").or_insert_with(|| json!({}));
    if !profiles_value.is_object() {
        *profiles_value = json!({});
    }

    if let Some(profiles) = profiles_value.as_object_mut() {
        let stale_profile_ids: Vec<String> = profiles
            .keys()
            .filter(|profile_id| {
                profile_id.starts_with(OPENCLAW_CODEX_PROFILE_PREFIX)
                    && profile_id.as_str() != OPENCLAW_CODEX_PROFILE_ID
            })
            .cloned()
            .collect();
        for profile_id in stale_profile_ids {
            profiles.remove(&profile_id);
        }
        profiles.insert(OPENCLAW_CODEX_PROFILE_ID.to_string(), payload);
    }

    let order_value = root.entry("order").or_insert_with(|| json!({}));
    if !order_value.is_object() {
        *order_value = json!({});
    }

    if let Some(order_map) = order_value.as_object_mut() {
        order_map.insert(
            OPENCLAW_CODEX_PROVIDER.to_string(),
            Value::Array(vec![Value::String(OPENCLAW_CODEX_PROFILE_ID.to_string())]),
        );
    }

    if let Some(last_good_value) = root.get_mut("lastGood") {
        if !last_good_value.is_object() {
            *last_good_value = json!({});
        }
    } else {
        root.insert("lastGood".to_string(), json!({}));
    }
    if let Some(last_good_map) = root.get_mut("lastGood").and_then(Value::as_object_mut) {
        last_good_map.insert(
            OPENCLAW_CODEX_PROVIDER.to_string(),
            Value::String(OPENCLAW_CODEX_PROFILE_ID.to_string()),
        );
    }

    if let Some(usage_stats_value) = root.get_mut("usageStats") {
        if !usage_stats_value.is_object() {
            *usage_stats_value = json!({});
        }
        if let Some(usage_stats_map) = usage_stats_value.as_object_mut() {
            let stale_profile_ids: Vec<String> = usage_stats_map
                .keys()
                .filter(|profile_id| profile_id.starts_with(OPENCLAW_CODEX_PROFILE_PREFIX))
                .cloned()
                .collect();
            for profile_id in stale_profile_ids {
                usage_stats_map.remove(&profile_id);
            }
        }
    }

    if root.get("version").is_none() {
        root.insert(
            "version".to_string(),
            Value::Number(serde_json::Number::from(OPENCLAW_AUTH_STORE_VERSION)),
        );
    }
}

#[derive(Debug, Clone)]
struct CodexCredentialSnapshot {
    account_id: Option<String>,
    email: Option<String>,
    expires_ms: Option<i64>,
}

fn normalize_non_empty(value: Option<&str>) -> Option<String> {
    let raw = value?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn normalize_email(value: Option<&str>) -> Option<String> {
    normalize_non_empty(value).map(|text| text.to_ascii_lowercase())
}

fn value_to_i64(value: Option<&Value>) -> Option<i64> {
    if let Some(as_i64) = value.and_then(Value::as_i64) {
        return Some(as_i64);
    }
    value
        .and_then(Value::as_u64)
        .and_then(|as_u64| i64::try_from(as_u64).ok())
}

fn has_active_openclaw_codex_lockout(auth_json: &Value) -> bool {
    let now_ms = chrono::Utc::now().timestamp_millis();
    let Some(stats) = auth_json
        .get("usageStats")
        .and_then(Value::as_object)
        .and_then(|usage| usage.get(OPENCLAW_CODEX_PROFILE_ID))
        .and_then(Value::as_object)
    else {
        return false;
    };

    let cooldown_until = value_to_i64(stats.get("cooldownUntil"));
    let disabled_until = value_to_i64(stats.get("disabledUntil"));
    cooldown_until.is_some_and(|ts| ts > now_ms) || disabled_until.is_some_and(|ts| ts > now_ms)
}

fn expected_snapshot_from_account(account: &CodexAccount) -> CodexCredentialSnapshot {
    CodexCredentialSnapshot {
        account_id: normalize_non_empty(account.account_id.as_deref()).or_else(|| {
            codex_account::extract_chatgpt_account_id_from_access_token(
                &account.tokens.access_token,
            )
        }),
        email: normalize_email(Some(account.email.as_str())),
        expires_ms: decode_token_exp_ms(&account.tokens.access_token),
    }
}

fn snapshot_from_access_token(
    access_token: &str,
    account_id_hint: Option<String>,
    email_hint: Option<String>,
    expires_hint: Option<i64>,
) -> CodexCredentialSnapshot {
    let payload = codex_account::decode_jwt_payload(access_token).ok();
    let account_id = account_id_hint
        .or_else(|| codex_account::extract_chatgpt_account_id_from_access_token(access_token));
    let email = email_hint
        .or_else(|| normalize_email(payload.as_ref().and_then(|item| item.email.as_deref())));
    let expires_ms = expires_hint.or_else(|| decode_token_exp_ms(access_token));
    CodexCredentialSnapshot {
        account_id,
        email,
        expires_ms,
    }
}

fn read_codex_auth_snapshot() -> Result<CodexCredentialSnapshot, String> {
    let auth_path = codex_account::get_auth_json_path();
    let content = fs::read_to_string(&auth_path)
        .map_err(|e| format!("Đọc Codex auth.json thất bại ({}): {}", auth_path.display(), e))?;
    let parsed: Value = serde_json::from_str(&content)
        .map_err(|e| format!("Phân tích Codex auth.json thất bại ({}): {}", auth_path.display(), e))?;
    let tokens = parsed
        .get("tokens")
        .and_then(Value::as_object)
        .ok_or_else(|| format!("Codex auth.json thiếu trường tokens ({})", auth_path.display()))?;
    let access_token = tokens
        .get("access_token")
        .and_then(Value::as_str)
        .ok_or_else(|| {
            format!(
                "Codex auth.json thiếu tokens.access_token ({})",
                auth_path.display()
            )
        })?;
    Ok(snapshot_from_access_token(
        access_token,
        normalize_non_empty(tokens.get("account_id").and_then(Value::as_str)),
        normalize_email(tokens.get("email").and_then(Value::as_str)),
        None,
    ))
}

#[cfg(target_os = "macos")]
fn build_codex_keychain_account(base_dir: &Path) -> String {
    let resolved_home = fs::canonicalize(base_dir).unwrap_or_else(|_| base_dir.to_path_buf());
    let mut hasher = Sha256::new();
    hasher.update(resolved_home.to_string_lossy().as_bytes());
    let digest = hasher.finalize();
    let digest_hex = format!("{:x}", digest);
    format!("cli|{}", &digest_hex[..16])
}

#[cfg(target_os = "macos")]
fn read_codex_keychain_snapshot() -> Result<Option<CodexCredentialSnapshot>, String> {
    let codex_home = codex_account::get_codex_home();
    let keychain_account = build_codex_keychain_account(&codex_home);
    let output = Command::new("security")
        .arg("find-generic-password")
        .arg("-s")
        .arg(CODEX_KEYCHAIN_SERVICE)
        .arg("-a")
        .arg(&keychain_account)
        .arg("-w")
        .output()
        .map_err(|e| format!("Gọi security để đọc Codex keychain thất bại: {}", e))?;

    if !output.status.success() {
        return Err(format!(
            "Đọc Codex keychain thất bại: status={}, stderr={}",
            output.status,
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }

    let secret = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if secret.is_empty() {
        return Err("Đọc Codex keychain thất bại: giá trị trả về trống".to_string());
    }

    let parsed: Value = serde_json::from_str(&secret)
        .map_err(|e| format!("Phân tích JSON của Codex keychain thất bại: {}", e))?;
    let tokens = parsed
        .get("tokens")
        .and_then(Value::as_object)
        .ok_or_else(|| "Codex keychain thiếu trường tokens".to_string())?;
    let access_token = tokens
        .get("access_token")
        .and_then(Value::as_str)
        .ok_or_else(|| "Codex keychain thiếu tokens.access_token".to_string())?;

    Ok(Some(snapshot_from_access_token(
        access_token,
        normalize_non_empty(tokens.get("account_id").and_then(Value::as_str)),
        normalize_email(tokens.get("email").and_then(Value::as_str)),
        None,
    )))
}

#[cfg(not(target_os = "macos"))]
fn read_codex_keychain_snapshot() -> Result<Option<CodexCredentialSnapshot>, String> {
    Ok(None)
}

fn read_openclaw_default_snapshot(path: &Path) -> Result<CodexCredentialSnapshot, String> {
    let content = fs::read_to_string(path).map_err(|e| {
        format!(
            "Đọc OpenClaw auth-profiles.json thất bại ({}): {}",
            path.display(),
            e
        )
    })?;
    let parsed: Value = serde_json::from_str(&content).map_err(|e| {
        format!(
            "Phân tích OpenClaw auth-profiles.json thất bại ({}): {}",
            path.display(),
            e
        )
    })?;
    let profile = parsed
        .get("profiles")
        .and_then(Value::as_object)
        .and_then(|profiles| profiles.get(OPENCLAW_CODEX_PROFILE_ID))
        .and_then(Value::as_object)
        .ok_or_else(|| {
            format!(
                "OpenClaw auth-profiles.json thiếu {} ({})",
                OPENCLAW_CODEX_PROFILE_ID,
                path.display()
            )
        })?;

    let access_token = profile
        .get("access")
        .and_then(Value::as_str)
        .ok_or_else(|| {
            format!(
                "OpenClaw {} thiếu access ({})",
                OPENCLAW_CODEX_PROFILE_ID,
                path.display()
            )
        })?;
    Ok(snapshot_from_access_token(
        access_token,
        normalize_non_empty(profile.get("accountId").and_then(Value::as_str)),
        normalize_email(profile.get("email").and_then(Value::as_str)),
        value_to_i64(profile.get("expires")),
    ))
}

fn snapshot_matches(
    expected: &CodexCredentialSnapshot,
    actual: &CodexCredentialSnapshot,
    require_email: bool,
) -> bool {
    let account_id_matches = match expected.account_id.as_ref() {
        Some(expected_account_id) => actual.account_id.as_ref() == Some(expected_account_id),
        None => true,
    };
    let email_matches = if require_email {
        match expected.email.as_ref() {
            Some(expected_email) => actual.email.as_ref() == Some(expected_email),
            None => true,
        }
    } else {
        true
    };
    let expires_matches = match expected.expires_ms {
        Some(expected_expires) => actual.expires_ms == Some(expected_expires),
        None => true,
    };
    account_id_matches && email_matches && expires_matches
}

fn snapshot_to_log(snapshot: &CodexCredentialSnapshot) -> String {
    format!(
        "account_id={:?}, email={:?}, expires_ms={:?}",
        snapshot.account_id, snapshot.email, snapshot.expires_ms
    )
}

fn verify_openclaw_codex_sync(
    account: &CodexAccount,
    openclaw_auth_path: &Path,
) -> Result<(), String> {
    let expected = expected_snapshot_from_account(account);
    let codex_auth_snapshot = read_codex_auth_snapshot()?;
    let openclaw_snapshot = read_openclaw_default_snapshot(openclaw_auth_path)?;
    let keychain_snapshot = read_codex_keychain_snapshot()?;

    let mut issues: Vec<String> = Vec::new();
    if !snapshot_matches(&expected, &codex_auth_snapshot, false) {
        issues.push(format!(
            "Codex auth.json không nhất quán: expected[{}], actual[{}]",
            snapshot_to_log(&expected),
            snapshot_to_log(&codex_auth_snapshot)
        ));
    }

    if let Some(keychain) = keychain_snapshot.as_ref() {
        if !snapshot_matches(&expected, keychain, false) {
            issues.push(format!(
                "Codex keychain không nhất quán: expected[{}], actual[{}]",
                snapshot_to_log(&expected),
                snapshot_to_log(keychain)
            ));
        }
    }

    if !snapshot_matches(&expected, &openclaw_snapshot, true) {
        issues.push(format!(
            "OpenClaw auth-profiles(default) không nhất quán: expected[{}], actual[{}]",
            snapshot_to_log(&expected),
            snapshot_to_log(&openclaw_snapshot)
        ));
    }

    if issues.is_empty() {
        Ok(())
    } else {
        Err(issues.join(" | "))
    }
}

fn try_reload_openclaw_secrets() -> bool {
    #[derive(Clone)]
    struct ReloadCommand {
        program: String,
        args: Vec<String>,
        label: String,
    }

    fn push_reload_command(commands: &mut Vec<ReloadCommand>, command: ReloadCommand) {
        if commands
            .iter()
            .any(|item| item.program == command.program && item.args == command.args)
        {
            return;
        }
        commands.push(command);
    }

    fn get_reload_commands() -> Vec<ReloadCommand> {
        let mut commands: Vec<ReloadCommand> = Vec::new();

        if let Ok(cli_path) = std::env::var("OPENCLAW_CLI_PATH") {
            let trimmed = cli_path.trim();
            if !trimmed.is_empty() {
                push_reload_command(
                    &mut commands,
                    ReloadCommand {
                        program: trimmed.to_string(),
                        args: vec!["secrets".to_string(), "reload".to_string()],
                        label: format!("OPENCLAW_CLI_PATH ({})", trimmed),
                    },
                );
            }
        }

        push_reload_command(
            &mut commands,
            ReloadCommand {
                program: "openclaw".to_string(),
                args: vec!["secrets".to_string(), "reload".to_string()],
                label: "openclaw secrets reload".to_string(),
            },
        );

        let mut mjs_candidates: Vec<PathBuf> = Vec::new();
        if let Ok(repo_dir) = std::env::var("OPENCLAW_REPO_DIR") {
            let trimmed = repo_dir.trim();
            if !trimmed.is_empty() {
                mjs_candidates.push(resolve_user_path(trimmed).join("openclaw.mjs"));
            }
        }
        mjs_candidates.push(PathBuf::from("/private/var/www/openclaw/openclaw.mjs"));

        if let Ok(current_dir) = std::env::current_dir() {
            mjs_candidates.push(current_dir.join("openclaw.mjs"));
            if let Some(parent) = current_dir.parent() {
                mjs_candidates.push(parent.join("openclaw").join("openclaw.mjs"));
            }
        }

        if let Some(home) = dirs::home_dir() {
            mjs_candidates.push(home.join("openclaw").join("openclaw.mjs"));
        }

        for script_path in mjs_candidates {
            if !script_path.exists() {
                continue;
            }
            let script = script_path.to_string_lossy().to_string();
            push_reload_command(
                &mut commands,
                ReloadCommand {
                    program: "node".to_string(),
                    args: vec![script.clone(), "secrets".to_string(), "reload".to_string()],
                    label: format!("node {} secrets reload", script),
                },
            );
            push_reload_command(
                &mut commands,
                ReloadCommand {
                    program: script.clone(),
                    args: vec!["secrets".to_string(), "reload".to_string()],
                    label: format!("{} secrets reload", script),
                },
            );
        }

        commands
    }

    let commands = get_reload_commands();
    let mut not_found_labels: Vec<String> = Vec::new();

    for reload_command in commands {
        let mut command = Command::new(&reload_command.program);
        command.args(&reload_command.args);
        command.env("CODEX_HOME", codex_account::get_codex_home());

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }

        match command.output() {
            Ok(output) => {
                if output.status.success() {
                    logger::log_info(&format!(
                        "Đã kích hoạt OpenClaw secrets.reload ({})",
                        reload_command.label
                    ));
                    return true;
                } else {
                    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
                    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
                    logger::log_warn(&format!(
                        "Thực thi OpenClaw secrets.reload thất bại ({}, status={}): stderr={}, stdout={}",
                        reload_command.label,
                        output.status,
                        if stderr.is_empty() {
                            "<empty>"
                        } else {
                            &stderr
                        },
                        if stdout.is_empty() {
                            "<empty>"
                        } else {
                            &stdout
                        }
                    ));
                }
                continue;
            }
            Err(err) if err.kind() == ErrorKind::NotFound => {
                not_found_labels.push(reload_command.label.clone());
                continue;
            }
            Err(err) => {
                logger::log_info(&format!(
                    "Chưa thực thi OpenClaw secrets.reload ({}, gọi thất bại): {}",
                    reload_command.label, err
                ));
                continue;
            }
        }
    }

    logger::log_info(&format!(
        "Chưa thực thi OpenClaw secrets.reload (không tìm thấy lệnh thực thi): {}",
        if not_found_labels.is_empty() {
            "<none>".to_string()
        } else {
            not_found_labels.join(" | ")
        }
    ));
    false
}

fn try_restart_openclaw_gateway() -> bool {
    #[derive(Clone)]
    struct RestartCommand {
        program: String,
        args: Vec<String>,
        label: String,
    }

    fn push_restart_command(commands: &mut Vec<RestartCommand>, command: RestartCommand) {
        if commands
            .iter()
            .any(|item| item.program == command.program && item.args == command.args)
        {
            return;
        }
        commands.push(command);
    }

    fn get_restart_commands() -> Vec<RestartCommand> {
        let mut commands: Vec<RestartCommand> = Vec::new();

        if let Ok(cli_path) = std::env::var("OPENCLAW_CLI_PATH") {
            let trimmed = cli_path.trim();
            if !trimmed.is_empty() {
                push_restart_command(
                    &mut commands,
                    RestartCommand {
                        program: trimmed.to_string(),
                        args: vec!["gateway".to_string(), "restart".to_string()],
                        label: format!("OPENCLAW_CLI_PATH ({}) gateway restart", trimmed),
                    },
                );
            }
        }

        push_restart_command(
            &mut commands,
            RestartCommand {
                program: "openclaw".to_string(),
                args: vec!["gateway".to_string(), "restart".to_string()],
                label: "openclaw gateway restart".to_string(),
            },
        );

        let mut mjs_candidates: Vec<PathBuf> = Vec::new();
        if let Ok(repo_dir) = std::env::var("OPENCLAW_REPO_DIR") {
            let trimmed = repo_dir.trim();
            if !trimmed.is_empty() {
                mjs_candidates.push(resolve_user_path(trimmed).join("openclaw.mjs"));
            }
        }
        mjs_candidates.push(PathBuf::from("/private/var/www/openclaw/openclaw.mjs"));

        if let Ok(current_dir) = std::env::current_dir() {
            mjs_candidates.push(current_dir.join("openclaw.mjs"));
            if let Some(parent) = current_dir.parent() {
                mjs_candidates.push(parent.join("openclaw").join("openclaw.mjs"));
            }
        }

        if let Some(home) = dirs::home_dir() {
            mjs_candidates.push(home.join("openclaw").join("openclaw.mjs"));
        }

        for script_path in mjs_candidates {
            if !script_path.exists() {
                continue;
            }
            let script = script_path.to_string_lossy().to_string();
            push_restart_command(
                &mut commands,
                RestartCommand {
                    program: "node".to_string(),
                    args: vec![script.clone(), "gateway".to_string(), "restart".to_string()],
                    label: format!("node {} gateway restart", script),
                },
            );
            push_restart_command(
                &mut commands,
                RestartCommand {
                    program: script.clone(),
                    args: vec!["gateway".to_string(), "restart".to_string()],
                    label: format!("{} gateway restart", script),
                },
            );
        }

        commands
    }

    let commands = get_restart_commands();
    let mut not_found_labels: Vec<String> = Vec::new();

    for restart_command in commands {
        let mut command = Command::new(&restart_command.program);
        command.args(&restart_command.args);
        command.env("CODEX_HOME", codex_account::get_codex_home());

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }

        match command.output() {
            Ok(output) => {
                if output.status.success() {
                    logger::log_info(&format!(
                        "Đã kích hoạt OpenClaw gateway.restart ({})",
                        restart_command.label
                    ));
                    return true;
                } else {
                    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
                    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
                    logger::log_warn(&format!(
                        "Thực thi OpenClaw gateway.restart thất bại ({}, status={}): stderr={}, stdout={}",
                        restart_command.label,
                        output.status,
                        if stderr.is_empty() {
                            "<empty>"
                        } else {
                            &stderr
                        },
                        if stdout.is_empty() {
                            "<empty>"
                        } else {
                            &stdout
                        }
                    ));
                }
                continue;
            }
            Err(err) if err.kind() == ErrorKind::NotFound => {
                not_found_labels.push(restart_command.label.clone());
                continue;
            }
            Err(err) => {
                logger::log_info(&format!(
                    "Chưa thực thi OpenClaw gateway.restart ({}, gọi thất bại): {}",
                    restart_command.label, err
                ));
                continue;
            }
        }
    }

    logger::log_info(&format!(
        "Chưa thực thi OpenClaw gateway.restart (không tìm thấy lệnh thực thi): {}",
        if not_found_labels.is_empty() {
            "<none>".to_string()
        } else {
            not_found_labels.join(" | ")
        }
    ));
    false
}

/// 使用 Codex 账号的 token 覆盖 OpenClaw auth-profiles.json 中的 openai-codex:default 记录
pub fn replace_openai_codex_entry_from_codex(account: &CodexAccount) -> Result<(), String> {
    if codex_oauth::is_token_expired(&account.tokens.access_token) {
        return Err("Codex access_token đã hết hạn, không thể đồng bộ sang OpenClaw".to_string());
    }

    let auth_paths = get_openclaw_auth_profiles_path_candidates()?;
    let target_auth_path = get_openclaw_auth_profiles_path()?;
    let source_auth_path = auth_paths.iter().find(|path| path.exists()).cloned();

    let mut auth_json = if let Some(source_path) = source_auth_path.as_ref() {
        let content = fs::read_to_string(source_path).map_err(|e| {
            format!(
                "Đọc OpenClaw auth-profiles.json thất bại ({}): {}",
                source_path.display(),
                e
            )
        })?;
        serde_json::from_str::<Value>(&content).map_err(|e| {
            format!(
                "Phân tích OpenClaw auth-profiles.json thất bại ({}): {}",
                source_path.display(),
                e
            )
        })?
    } else {
        json!({
            "version": OPENCLAW_AUTH_STORE_VERSION,
            "profiles": {}
        })
    };

    let had_active_codex_lockout = has_active_openclaw_codex_lockout(&auth_json);
    let payload = build_openclaw_codex_payload(account)?;
    upsert_openclaw_codex_profile(&mut auth_json, payload);

    let content = serde_json::to_string_pretty(&auth_json)
        .map_err(|e| format!("Tuần tự hóa OpenClaw auth-profiles.json thất bại: {}", e))?;
    atomic_write(&target_auth_path, &content)?;

    for extra_path in &auth_paths {
        if extra_path == &target_auth_path || !extra_path.exists() {
            continue;
        }
        if let Err(err) = atomic_write(extra_path, &content) {
            logger::log_warn(&format!(
                "Đồng bộ auth-profiles.json dự phòng của OpenClaw thất bại ({}): {}",
                extra_path.display(),
                err
            ));
        }
    }

    if let Some(source_path) = source_auth_path {
        if source_path != target_auth_path {
            logger::log_info(&format!(
                "Đã di chuyển OpenClaw auth-profiles.json: {} -> {}",
                source_path.display(),
                target_auth_path.display()
            ));
        }
    }

    logger::log_info(&format!(
        "Đã cập nhật {} trong OpenClaw auth-profiles.json: {}",
        OPENCLAW_CODEX_PROFILE_ID,
        target_auth_path.display()
    ));

    let first_reload_ok = try_reload_openclaw_secrets();
    let first_restart_ok = try_restart_openclaw_gateway();
    if !first_restart_ok {
        logger::log_warn(
            "Không thể kích hoạt gateway.restart sau khi OpenClaw chạy secrets.reload; nếu chưa có hiệu lực ngay sau khi chuyển tài khoản, vui lòng chạy thủ công openclaw gateway restart",
        );
    }

    match verify_openclaw_codex_sync(account, &target_auth_path) {
        Ok(()) => {
            logger::log_info("Kiểm tra tính nhất quán thông tin xác thực OpenClaw/Codex thành công");
        }
        Err(first_err) => {
            logger::log_warn(&format!(
                "Kiểm tra tính nhất quán thông tin xác thực OpenClaw/Codex thất bại lần đầu, đang chuẩn bị reload + gateway restart lần hai: {}",
                first_err
            ));
            let second_reload_ok = try_reload_openclaw_secrets();
            let second_restart_ok = try_restart_openclaw_gateway();
            if !second_restart_ok {
                logger::log_warn(
                    "Không thể kích hoạt gateway.restart sau lần secrets.reload thứ hai của OpenClaw; nếu chưa có hiệu lực ngay sau khi chuyển tài khoản, vui lòng chạy thủ công openclaw gateway restart",
                );
            }
            match verify_openclaw_codex_sync(account, &target_auth_path) {
                Ok(()) => {
                    logger::log_info("Kiểm tra tính nhất quán thông tin xác thực OpenClaw/Codex thành công sau lần thử lại thứ hai");
                }
                Err(second_err) => {
                    let reload_status = if first_reload_ok || second_reload_ok {
                        "Đã thử reload"
                    } else {
                        "Kích hoạt reload không thành công"
                    };
                    let restart_status = if first_restart_ok || second_restart_ok {
                        "Đã thử gateway restart"
                    } else {
                        "Kích hoạt gateway restart không thành công"
                    };
                    return Err(format!(
                        "Kiểm tra tính nhất quán thông tin xác thực OpenClaw/Codex thất bại ({}, {}): {}",
                        reload_status, restart_status, second_err
                    ));
                }
            }
        }
    }

    if had_active_codex_lockout && !first_restart_ok {
        logger::log_info("Phát hiện OpenClaw openai-codex:default đang ở trạng thái lỗi hoạt động, đang thử gateway restart để xóa bộ nhớ đệm runtime");
        if try_restart_openclaw_gateway() {
            let _ = try_reload_openclaw_secrets();
            match verify_openclaw_codex_sync(account, &target_auth_path) {
                Ok(()) => {
                    logger::log_info("Kiểm tra tính nhất quán thông tin xác thực OpenClaw/Codex thành công sau khi sửa trạng thái lỗi hoạt động");
                }
                Err(err) => {
                    logger::log_warn(&format!(
                        "Kiểm tra vẫn không đạt sau khi sửa trạng thái lỗi hoạt động OpenClaw/Codex: {}",
                        err
                    ));
                }
            }
        } else {
            logger::log_warn("Không thể kích hoạt OpenClaw gateway.restart; nếu danh sách thả xuống của model vẫn chưa chọn được, vui lòng chạy thủ công openclaw gateway restart");
        }
    }

    Ok(())
}
