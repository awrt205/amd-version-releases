use crate::{models::Account, utils::protobuf};
use base64::{engine::general_purpose, Engine as _};
use rusqlite::{Connection, OptionalExtension};
use std::path::{Path, PathBuf};

/// 获取 Antigravity IDE 数据库路径
pub fn get_db_path() -> Result<PathBuf, String> {
    #[cfg(target_os = "macos")]
    {
        let home = dirs::home_dir().ok_or("Không thể lấy thư mục Home")?;
        let path =
            home.join("Library/Application Support/Antigravity IDE/User/globalStorage/state.vscdb");
        if path.exists() {
            return Ok(path);
        }
        return Err(format!("Tệp cơ sở dữ liệu không tồn tại: {:?}", path));
    }

    #[cfg(target_os = "windows")]
    {
        let path = crate::modules::instance::get_default_user_data_dir()?
            .join("User")
            .join("globalStorage")
            .join("state.vscdb");
        if path.exists() {
            return Ok(path);
        }
        return Err(format!("Tệp cơ sở dữ liệu không tồn tại: {:?}", path));
    }

    #[cfg(target_os = "linux")]
    {
        let home = dirs::home_dir().ok_or("Không thể lấy thư mục Home")?;
        let path = home.join(".config/Antigravity IDE/User/globalStorage/state.vscdb");
        if path.exists() {
            return Ok(path);
        }
        return Err(format!("Tệp cơ sở dữ liệu không tồn tại: {:?}", path));
    }
}

/// 注入 Token 到指定数据库路径
pub fn inject_token_to_path(
    db_path: &Path,
    access_token: &str,
    refresh_token: &str,
    expiry: i64,
) -> Result<String, String> {
    inject_token_to_path_with_metadata(
        db_path,
        access_token,
        refresh_token,
        expiry,
        None,
        None,
        None,
        None,
    )
}

/// 按账号数据注入 Token 到指定数据库路径。
pub fn inject_account_token_to_path(db_path: &Path, account: &Account) -> Result<String, String> {
    inject_token_to_path_with_metadata(
        db_path,
        &account.token.access_token,
        &account.token.refresh_token,
        account.token.expiry_timestamp,
        account.token.is_gcp_tos,
        account.token.id_token.as_deref(),
        Some(account.email.as_str()),
        account.token.project_id.as_deref(),
    )
}

/// 注入 Token 到 antigravityUnifiedStateSync.oauthToken
pub fn inject_unified_oauth_token_to_path(
    db_path: &Path,
    access_token: &str,
    refresh_token: &str,
    expiry: i64,
) -> Result<(), String> {
    let conn = Connection::open(db_path).map_err(|e| format!("Mở cơ sở dữ liệu thất bại: {}", e))?;
    inject_unified_oauth_token(&conn, access_token, refresh_token, expiry, None, None, None)
}

fn inject_token_to_path_with_metadata(
    db_path: &Path,
    access_token: &str,
    refresh_token: &str,
    expiry: i64,
    is_gcp_tos: Option<bool>,
    id_token: Option<&str>,
    email: Option<&str>,
    project_id: Option<&str>,
) -> Result<String, String> {
    crate::modules::logger::log_info(&format!("Nạp Token vào cơ sở dữ liệu: {:?}", db_path));

    let conn = Connection::open(db_path).map_err(|e| format!("Mở cơ sở dữ liệu thất bại: {}", e))?;
    inject_unified_oauth_token(
        &conn,
        access_token,
        refresh_token,
        expiry,
        is_gcp_tos,
        id_token,
        email,
    )?;

    if let Some(email) = email.map(str::trim).filter(|value| !value.is_empty()) {
        inject_user_status(&conn, email)?;
    }

    if let Some(project_id) = project_id.map(str::trim).filter(|value| !value.is_empty()) {
        inject_enterprise_project_preference(&conn, project_id)?;
    } else {
        clear_enterprise_project_preference(&conn)?;
    }

    // 注入 Onboarding 标记
    let onboarding_key = "antigravityOnboarding";
    conn.execute(
        "INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)",
        [onboarding_key, "true"],
    )
    .map_err(|e| format!("Ghi cờ Onboarding thất bại: {}", e))?;

    crate::modules::logger::log_info("Nạp Token thành công");
    Ok(format!("Nạp Token thành công!\nCơ sở dữ liệu: {:?}", db_path))
}

fn inject_unified_oauth_token(
    conn: &Connection,
    access_token: &str,
    refresh_token: &str,
    expiry: i64,
    is_gcp_tos: Option<bool>,
    id_token: Option<&str>,
    email: Option<&str>,
) -> Result<(), String> {
    let current_topic = conn
        .query_row(
            "SELECT value FROM ItemTable WHERE key = ?",
            ["antigravityUnifiedStateSync.oauthToken"],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|e| format!("Đọc dữ liệu Unified OAuth thất bại: {}", e))?
        .map(|value| {
            general_purpose::STANDARD
                .decode(value)
                .map_err(|e| format!("Giải mã Base64 Unified OAuth thất bại: {}", e))
        })
        .transpose()?
        .unwrap_or_default();
    let mut topic =
        protobuf::remove_unified_topic_entry(&current_topic, "oauthTokenInfoSentinelKey")?;

    // 创建 OAuthTokenInfo（二进制）
    let oauth_info = protobuf::create_oauth_info_with_metadata(
        access_token,
        refresh_token,
        expiry,
        is_gcp_tos,
        id_token,
        email,
    );

    // Topic.data: repeated map entry, field 1 = entry
    topic.extend(protobuf::create_unified_topic_entry(
        "oauthTokenInfoSentinelKey",
        &oauth_info,
    ));
    let topic_b64 = general_purpose::STANDARD.encode(&topic);

    conn.execute(
        "INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)",
        ["antigravityUnifiedStateSync.oauthToken", &topic_b64],
    )
    .map_err(|e| format!("Ghi định dạng mới thất bại: {}", e))?;

    Ok(())
}

fn inject_user_status(conn: &Connection, email: &str) -> Result<(), String> {
    let payload = protobuf::create_minimal_user_status_payload(email);
    let topic = protobuf::create_unified_topic_entry("userStatusSentinelKey", &payload);
    let topic_b64 = general_purpose::STANDARD.encode(topic);
    conn.execute(
        "INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)",
        ["antigravityUnifiedStateSync.userStatus", &topic_b64],
    )
    .map_err(|e| format!("Ghi UserStatus thất bại: {}", e))?;
    Ok(())
}

fn inject_enterprise_project_preference(conn: &Connection, project_id: &str) -> Result<(), String> {
    let payload = protobuf::create_string_value_payload(project_id);
    let topic = protobuf::create_unified_topic_entry("enterpriseGcpProjectId", &payload);
    let topic_b64 = general_purpose::STANDARD.encode(topic);
    conn.execute(
        "INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)",
        [
            "antigravityUnifiedStateSync.enterprisePreferences",
            &topic_b64,
        ],
    )
    .map_err(|e| format!("Ghi Enterprise Preference thất bại: {}", e))?;
    Ok(())
}

fn clear_enterprise_project_preference(conn: &Connection) -> Result<(), String> {
    conn.execute(
        "DELETE FROM ItemTable WHERE key = ?",
        ["antigravityUnifiedStateSync.enterprisePreferences"],
    )
    .map_err(|e| format!("Dọn dẹp Enterprise Preference thất bại: {}", e))?;
    Ok(())
}

/// 写入 serviceMachineId 到数据库
pub fn write_service_machine_id(service_machine_id: &str) -> Result<(), String> {
    let db_path = get_db_path()?;
    let conn = Connection::open(&db_path).map_err(|e| format!("Mở cơ sở dữ liệu thất bại: {}", e))?;

    conn.execute(
        "INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)",
        ["storage.serviceMachineId", service_machine_id],
    )
    .map_err(|e| format!("Ghi serviceMachineId thất bại: {}", e))?;

    crate::modules::logger::log_info(&format!("Đã ghi serviceMachineId: {}", service_machine_id));
    Ok(())
}
