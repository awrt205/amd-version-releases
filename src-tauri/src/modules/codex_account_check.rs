// Codex 账号模块：Official account-check request and response validation。
// 通过 include! 保持原 modules::codex_account 作用域，完整保留私有调用关系。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CodexAccountCheckErrorKind {
    Unauthorized,
    Forbidden,
    Network,
    InvalidResponse,
}

#[derive(Debug)]
struct CodexAccountCheckError {
    kind: CodexAccountCheckErrorKind,
    message: String,
}

fn account_check_candidate_ids(payload: &serde_json::Value) -> HashSet<String> {
    let mut ids = HashSet::new();
    if let Some(ordering) = payload
        .get("account_ordering")
        .and_then(|value| value.as_array())
    {
        for value in ordering {
            if let Some(id) = value
                .as_str()
                .and_then(|value| normalize_optional_ref(Some(value)))
            {
                ids.insert(id);
            }
        }
    }
    if let Some(accounts) = payload.get("accounts").and_then(|value| value.as_object()) {
        for (key, value) in accounts {
            let key_looks_like_account_id = key.starts_with("org-")
                || key.starts_with("account-")
                || key.starts_with("acct_")
                || (key.len() == 36 && key.chars().filter(|ch| *ch == '-').count() == 4);
            if key_looks_like_account_id {
                if let Some(id) = normalize_optional_ref(Some(key)) {
                    ids.insert(id);
                }
            }
            if let Some(record) = value.as_object() {
                if let Some(id) = extract_account_record_field(record, ACCOUNT_CHECK_ID_KEYS)
                    .and_then(|value| normalize_optional_ref(Some(&value)))
                {
                    ids.insert(id);
                }
            }
        }
    }
    for item in collect_account_records(payload) {
        let Some(record) = item.node.as_object() else {
            continue;
        };
        if let Some(id) = extract_account_record_field(
            record,
            &["id", "account_id", "chatgpt_account_id", "workspace_id"],
        )
        .and_then(|value| normalize_optional_ref(Some(&value)))
        {
            ids.insert(id);
        }
    }
    ids
}

fn validate_account_check_payload(
    payload: &serde_json::Value,
    account: &CodexAccount,
) -> Result<(), CodexAccountCheckError> {
    let records = collect_account_records(payload);
    let candidate_ids = account_check_candidate_ids(payload);
    if records.is_empty() && candidate_ids.is_empty() {
        return Err(CodexAccountCheckError {
            kind: CodexAccountCheckErrorKind::InvalidResponse,
            message: "API kiểm tra tài khoản chính thức không trả về thông tin tài khoản khả dụng".to_string(),
        });
    }

    let expected_account_id = resolve_account_check_target_account_id(account);
    if let Some(expected_account_id) = expected_account_id {
        if !candidate_ids.is_empty() && !candidate_ids.contains(&expected_account_id) {
            return Err(CodexAccountCheckError {
                kind: CodexAccountCheckErrorKind::Unauthorized,
                message: format!(
                    "Kết quả kiểm tra tài khoản chính thức không khớp với tài khoản đích: expected_account_id={}, returned_account_count={}",
                    expected_account_id,
                    candidate_ids.len()
                ),
            });
        }
        if let Some(record) = payload
            .get("accounts")
            .and_then(serde_json::Value::as_object)
            .and_then(|accounts| accounts.get(&expected_account_id))
            .and_then(serde_json::Value::as_object)
        {
            if record
                .get("can_access_with_session")
                .and_then(serde_json::Value::as_bool)
                == Some(false)
            {
                return Err(CodexAccountCheckError {
                    kind: CodexAccountCheckErrorKind::Forbidden,
                    message: format!(
                        "Kết quả kiểm tra tài khoản chính thức không cho phép phiên đăng nhập hiện tại truy cập tài khoản đích: account_id={}",
                        expected_account_id
                    ),
                });
            }
            if let Some(returned_account_id) = record
                .get("account")
                .and_then(serde_json::Value::as_object)
                .and_then(|account| account.get("account_id"))
                .and_then(serde_json::Value::as_str)
                .and_then(|value| normalize_optional_ref(Some(value)))
            {
                if returned_account_id != expected_account_id {
                    return Err(CodexAccountCheckError {
                        kind: CodexAccountCheckErrorKind::Unauthorized,
                        message: format!(
                            "Kết quả kiểm tra tài khoản chính thức không khớp với tài khoản đích: expected_account_id={}, returned_account_id={}",
                            expected_account_id, returned_account_id
                        ),
                    });
                }
            }
        }
    }
    Ok(())
}

fn build_account_check_headers(account: &CodexAccount) -> Result<HeaderMap, CodexAccountCheckError> {
    let access_token = account.tokens.access_token.trim();
    if access_token.is_empty() {
        return Err(CodexAccountCheckError {
            kind: CodexAccountCheckErrorKind::Unauthorized,
            message: "access_token trống, không thể thực hiện kiểm tra tài khoản chính thức".to_string(),
        });
    }

    let mut headers = HeaderMap::new();
    headers.insert(
        AUTHORIZATION,
        HeaderValue::from_str(&format!("Bearer {}", access_token)).map_err(|error| {
            CodexAccountCheckError {
                kind: CodexAccountCheckErrorKind::InvalidResponse,
                message: format!("Tạo header Authorization thất bại: {}", error),
            }
        })?,
    );
    headers.insert(ACCEPT, HeaderValue::from_static("application/json"));

    if let Some(account_id) = resolve_account_check_target_account_id(account) {
        headers.insert(
            "ChatGPT-Account-Id",
            HeaderValue::from_str(&account_id).map_err(|error| CodexAccountCheckError {
                kind: CodexAccountCheckErrorKind::InvalidResponse,
                message: format!("Tạo header ChatGPT-Account-Id thất bại: {}", error),
            })?,
        );
    }

    Ok(headers)
}

async fn request_remote_account_check(
    account: &CodexAccount,
) -> Result<serde_json::Value, CodexAccountCheckError> {
    let headers = build_account_check_headers(account)?;

    let client = crate::modules::codex_proxy_runtime::client_builder(account, reqwest::Client::builder()
        .timeout(Duration::from_secs(10))).await.map_err(|_| CodexAccountCheckError {
            kind: CodexAccountCheckErrorKind::Network,
            message: "PROXY_CLIENT_FAILED".into(),
        })?
        .build()
        .map_err(|error| CodexAccountCheckError {
            kind: CodexAccountCheckErrorKind::Network,
            message: format!("Tạo client kiểm tra tài khoản chính thức thất bại: {}", error),
        })?;

    let response = client
        .get(ACCOUNT_CHECK_URL)
        .headers(headers)
        .send()
        .await
        .map_err(|error| CodexAccountCheckError {
            kind: CodexAccountCheckErrorKind::Network,
            message: format!("Yêu cầu kiểm tra tài khoản chính thức thất bại: {}", error),
        })?;
    let status = response.status();
    let body = response
        .text()
        .await
        .map_err(|error| CodexAccountCheckError {
            kind: CodexAccountCheckErrorKind::Network,
            message: format!("Đọc phản hồi kiểm tra tài khoản chính thức thất bại: {}", error),
        })?;

    if !status.is_success() {
        let kind = match status.as_u16() {
            401 => CodexAccountCheckErrorKind::Unauthorized,
            403 => CodexAccountCheckErrorKind::Forbidden,
            _ => CodexAccountCheckErrorKind::InvalidResponse,
        };
        return Err(CodexAccountCheckError {
            kind,
            message: format!(
                "API kiểm tra tài khoản chính thức trả về lỗi: status={}, body_len={}",
                status,
                body.len()
            ),
        });
    }

    serde_json::from_str(&body).map_err(|error| CodexAccountCheckError {
        kind: CodexAccountCheckErrorKind::InvalidResponse,
        message: format!("Phân tích JSON phản hồi kiểm tra tài khoản chính thức thất bại: {}", error),
    })
}

async fn fetch_remote_account_profile(
    account: &CodexAccount,
) -> Result<(Option<String>, Option<String>, Option<String>), String> {
    if account.is_api_key_auth() {
        return Err("Tài khoản API Key không hỗ trợ làm mới thông tin từ xa".to_string());
    }

    let payload = request_remote_account_check(account)
        .await
        .map_err(|error| error.message)?;
    parse_account_profile_from_check_response(&payload, account)
}
