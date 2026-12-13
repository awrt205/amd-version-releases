/// Best-effort IANA timezone name for the `timezone_id` query parameter.
/// MiniMax rejects requests without it (`1406010011 invalid timezone_id`).
pub fn iana_timezone() -> String {
    iana_time_zone::get_timezone()
        .unwrap_or_else(|_| "Asia/Shanghai".to_string())
}

use serde::Serialize;
use serde_json::Value;

const STATUS_PATH: &str = "/minimax-cloud/api/v1/signin/status";
const CLAIM_PATH: &str = "/minimax-cloud/api/v1/signin/claim";
const STATUS_UPCOMING: i64 = 1;
const STATUS_CLAIMABLE: i64 = 2;
const STATUS_CLAIMED: i64 = 3;
const STATUS_DISABLED: i64 = 4;

#[derive(Debug, Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MinimaxCodeCheckinStatus {
    pub today_checked_in: bool,
    pub active: bool,
    pub points: i64,
    pub bonus_points: i64,
    pub streak_days: i32,
    pub day_index: Option<i32>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MinimaxCodeCheckinResult {
    pub success: bool,
    #[serde(default)]
    pub already_claimed: bool,
    #[serde(default)]
    pub warning: Option<String>,
    pub message: Option<String>,
    pub credit: Option<i64>,
    pub streak_days: Option<i32>,
}

// A retry cannot repair an expired bearer token. Refresh belongs to the account
// layer; never replay a claim after an ambiguous network failure.
async fn request_json(
    client: &reqwest::Client,
    url: &str,
    access_token: &str,
    is_post: bool,
) -> Result<Value, String> {
    let request = if is_post {
        client.post(url).json(&serde_json::json!({}))
    } else {
        client.get(url)
    };
    let response = request.bearer_auth(access_token)
        .header("accept", "application/json")
        .send().await.map_err(|error| error.to_string())?;
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status().as_u16()));
    }
    response.json::<Value>().await.map_err(|error| format!("Phân tích phản hồi thất bại: {error}"))
}

fn check_base_resp(body: &Value) -> Result<(), String> {
    if let Some(code) = body.get("base_resp").and_then(|v| v.get("status_code")).and_then(|v| v.as_i64()) {
        if code == 0 { return Ok(()); }
        let msg = body.get("base_resp").and_then(|v| v.get("status_msg")).and_then(|v| v.as_str()).unwrap_or("Lỗi không xác định");
        return Err(format!("Máy chủ nguồn trả về lỗi {code}: {msg}"));
    }
    Ok(())
}

/// Maps an upstream `status` code to `(today_checked_in, active, message)`.
/// `points` is the day's total reward, used only for the claimable message.
fn classify_status(status: i64, points: i64) -> (bool, bool, String) {
    match status {
        STATUS_CLAIMABLE => (false, true, format!("Có thể điểm danh +{points} điểm")),
        STATUS_CLAIMED => (true, true, "Hôm nay đã điểm danh".to_string()),
        STATUS_UPCOMING => (false, false, "Hôm nay tạm chưa thể điểm danh".to_string()),
        STATUS_DISABLED => (false, false, "Điểm danh hôm nay không khả dụng".to_string()),
        _ => (false, true, "Trạng thái điểm danh không xác định".to_string()),
    }
}

fn encode_timezone() -> String {
    url::form_urlencoded::byte_serialize(iana_timezone().as_bytes()).collect::<String>()
}

pub async fn get_checkin_status(access_token: &str, region: &str) -> Result<MinimaxCodeCheckinStatus, String> {
    let origin = super::minimax_code_oauth::resolve_agent_origin(region);
    let tz = encode_timezone();
    let url = format!("{origin}{STATUS_PATH}?timezone_id={tz}");
    let client = super::minimax_code_oauth::build_client()?;
    let body = request_json(&client, &url, access_token, false).await?;
    parse_checkin_status(&body)
}

fn parse_checkin_status(body: &Value) -> Result<MinimaxCodeCheckinStatus, String> {
    check_base_resp(body)?;
    let days = body.get("data").and_then(|d| d.get("days")).and_then(Value::as_array)
        .ok_or_else(|| "Phản hồi điểm danh MiniMax thiếu days".to_string())?;
    let Some(today) = days.iter().find(|d| d.get("is_today").and_then(|v| v.as_bool()).unwrap_or(false)) else {
        return Ok(MinimaxCodeCheckinStatus {
            today_checked_in: false, active: false, points: 0, bonus_points: 0,
            streak_days: 0, day_index: None, message: "Máy chủ nguồn không trả về thông tin điểm danh hôm nay".to_string(),
        });
    };
    let status = today.get("status").and_then(Value::as_i64).filter(|status| (1..=4).contains(status))
        .ok_or_else(|| "MiniMax trả về trạng thái điểm danh không xác định".to_string())?;
    let points = today.get("points").and_then(Value::as_i64).filter(|points| *points >= 0)
        .ok_or_else(|| "Phản hồi điểm danh MiniMax thiếu điểm hợp lệ".to_string())?;
    let bonus = today.get("bonus_points").and_then(|v| v.as_i64()).unwrap_or(0);
    let day_index = today.get("day_no").and_then(|v| v.as_i64()).map(|v| v as i32);

    let (today_checked_in, active, message) = classify_status(status, points + bonus);

    Ok(MinimaxCodeCheckinStatus {
        today_checked_in,
        active,
        points: points + bonus,
        bonus_points: bonus,
        streak_days: compute_streak(days),
        day_index,
        message,
    })
}

pub async fn perform_checkin(access_token: &str, region: &str) -> Result<MinimaxCodeCheckinResult, String> {
    let origin = super::minimax_code_oauth::resolve_agent_origin(region);
    let tz = encode_timezone();
    let url = format!("{origin}{CLAIM_PATH}?timezone_id={tz}");
    let client = super::minimax_code_oauth::build_client()?;
    let body = request_json(&client, &url, access_token, true).await?;
    parse_checkin_result(&body)
}

fn parse_checkin_result(body: &Value) -> Result<MinimaxCodeCheckinResult, String> {
    check_base_resp(body)?;
    let data = &body["data"];
    let result = data.get("claim_result").and_then(Value::as_i64)
        .filter(|value| matches!(value, 1 | 2)).ok_or_else(|| "MiniMax không trả về kết quả nhận hợp lệ".to_string())?;
    let points = data.get("points").and_then(Value::as_i64).filter(|value| *value >= 0)
        .ok_or_else(|| "MiniMax không trả về điểm điểm danh hợp lệ".to_string())?;
    let days = data.get("panel").and_then(|panel| panel.get("days")).and_then(Value::as_array)
        .ok_or_else(|| "MiniMax không trả về bảng điểm danh".to_string())?;
    let already_claimed = result == 2;
    Ok(MinimaxCodeCheckinResult {
        success: true, already_claimed, warning: None,
        message: Some(if already_claimed { "Hôm nay đã điểm danh".to_string() } else { format!("Điểm danh thành công +{points} điểm") }),
        credit: Some(points), streak_days: Some(compute_streak(days)),
    })
}

pub async fn get_account_checkin_status(account_id: &str) -> Result<MinimaxCodeCheckinStatus, String> {
    let account = super::minimax_code_account::load_account(account_id).ok_or_else(|| format!("Tài khoản không tồn tại: {account_id}"))?;
    match get_checkin_status(&account.access_token, account.region.as_deref().unwrap_or("cn")).await {
        Err(error) if error.contains("HTTP 401") => {
            let updated = super::minimax_code_account::refresh_account_token(account_id).await?;
            get_checkin_status(&updated.access_token, updated.region.as_deref().unwrap_or("cn")).await
        }
        result => result,
    }
}

/// Manual and scheduled claims share the same serialization, persistence and quota refresh.
pub async fn checkin_account(account_id: &str) -> Result<MinimaxCodeCheckinResult, String> {
    use std::sync::{Arc, LazyLock, Mutex};
    static LOCKS: LazyLock<Mutex<std::collections::HashMap<String, Arc<tokio::sync::Mutex<()>>>>> =
        LazyLock::new(|| Mutex::new(std::collections::HashMap::new()));
    let lock = LOCKS.lock().map_err(|error| error.to_string())?.entry(account_id.into())
        .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(()))).clone();
    let _guard = lock.lock().await;
    let account = super::minimax_code_account::refresh_account_token(account_id).await?;
    let mut result = perform_checkin(&account.access_token, account.region.as_deref().unwrap_or("cn")).await?;
    if result.success {
        super::minimax_code_account::update_checkin_info(account_id, Some(chrono::Utc::now().timestamp()),
            result.streak_days.unwrap_or(0), result.credit.map(|credit| serde_json::json!({"credit":credit})))
            .map_err(|error| format!("Đã điểm danh xong, nhưng lưu bản ghi cục bộ thất bại: {error}"))?;
        match super::minimax_code_account::refresh_account_token(account_id).await {
            Ok(updated) if updated.quota_query_last_error.is_none() => {},
            Ok(updated) => result.warning = Some(format!("Đã điểm danh xong, làm mới điểm thất bại: {}",updated.quota_query_last_error.unwrap_or_default())),
            Err(error) => result.warning = Some(format!("Đã điểm danh xong, làm mới điểm thất bại: {error}")),
        }
    }
    Ok(result)
}

fn compute_streak(days: &[Value]) -> i32 {
    let mut sorted: Vec<&Value> = days.iter().collect();
    sorted.sort_by_key(|d| d.get("day_no").and_then(|v| v.as_i64()).unwrap_or(0));
    let Some(today_index) = sorted.iter().position(|d| d.get("is_today").and_then(|v| v.as_bool()).unwrap_or(false)) else { return 0; };
    let today_status = sorted[today_index].get("status").and_then(|v| v.as_i64()).unwrap_or(0);
    let mut index = match today_status {
        STATUS_CLAIMED => today_index as i64,
        STATUS_CLAIMABLE => today_index as i64 - 1,
        _ => -1,
    };
    let mut streak = 0i32;
    while index >= 0 {
        if sorted[index as usize].get("status").and_then(|v| v.as_i64()).unwrap_or(0) != STATUS_CLAIMED { break; }
        streak += 1;
        index -= 1;
    }
    streak
}
