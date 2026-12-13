use crate::modules::{codex_proxy_runtime, logger};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, RwLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::net::TcpStream;
use url::Url;

const SMTP_STEP_TIMEOUT: Duration = Duration::from_secs(10);
const EMAIL_CHECK_INTERVAL: Duration = Duration::from_secs(3);
const EMAIL_CACHE_TTL: Duration = Duration::from_secs(24 * 60 * 60);
const GMAIL_PRIMARY_MX: &str = "gmail-smtp-in.l.google.com";
pub const EMAIL_CHECK_PROGRESS_EVENT: &str = "codex-team-email-check-progress";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum EmailLiveStatus {
    Live,
    DieNotFound,
    DieDisabled,
    DieNoMx,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmailCheckResult {
    pub email: String,
    pub status: EmailLiveStatus,
    pub reason: String,
    pub smtp_code: Option<u16>,
    pub enhanced_code: Option<String>,
    pub mx: Option<String>,
    pub checked_at: String,
    pub from_cache: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmailCheckProgressEvent {
    pub account_id: String,
    pub job_id: String,
    pub current: usize,
    pub total: usize,
    pub done: bool,
    pub cancelled: bool,
    pub result: Option<EmailCheckResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmailCheckNetworkProbe {
    pub port25_reachable: bool,
    pub via_socks5: bool,
    pub banner: Option<String>,
    pub message: String,
}

struct CachedEmailCheck {
    inserted_at: Instant,
    result: EmailCheckResult,
}

/// RAM-only 24-hour email check cache. Never persisted to disk.
static EMAIL_CACHE: LazyLock<RwLock<HashMap<String, CachedEmailCheck>>> =
    LazyLock::new(|| RwLock::new(HashMap::new()));

/// Active cancel flags per account_id so closing the panel or clicking Stop aborts immediately.
static ACTIVE_CANCELS: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

pub fn cancel_active_check(account_id: &str) {
    if let Ok(map) = ACTIVE_CANCELS.lock() {
        if let Some(flag) = map.get(account_id) {
            flag.store(true, Ordering::SeqCst);
        }
    }
}

fn register_cancel_flag(account_id: &str) -> Arc<AtomicBool> {
    let flag = Arc::new(AtomicBool::new(false));
    if let Ok(mut map) = ACTIVE_CANCELS.lock() {
        if let Some(prev) = map.insert(account_id.to_string(), flag.clone()) {
            prev.store(true, Ordering::SeqCst);
        }
    }
    flag
}

fn cache_get_email(email: &str) -> Option<EmailCheckResult> {
    let key = email.trim().to_ascii_lowercase();
    let guard = EMAIL_CACHE.read().ok()?;
    let entry = guard.get(&key)?;
    if entry.inserted_at.elapsed() <= EMAIL_CACHE_TTL {
        let mut r = entry.result.clone();
        r.from_cache = true;
        Some(r)
    } else {
        None
    }
}

fn cache_put_email(result: &EmailCheckResult) {
    let key = result.email.trim().to_ascii_lowercase();
    if let Ok(mut guard) = EMAIL_CACHE.write() {
        if guard.len() > 2000 {
            guard.retain(|_, v| v.inserted_at.elapsed() <= EMAIL_CACHE_TTL);
        }
        guard.insert(
            key,
            CachedEmailCheck {
                inserted_at: Instant::now(),
                result: result.clone(),
            },
        );
    }
}

trait AsyncIo: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> AsyncIo for T {}
type BoxIo = Box<dyn AsyncIo>;

async fn resolve_socks5_proxy_for_account(account_id: Option<&str>) -> Option<Url> {
    let id = account_id?;
    if let Ok(Some((raw_url, _lease))) = codex_proxy_runtime::desktop_target(id).await {
        if let Ok(parsed) = Url::parse(&raw_url) {
            if matches!(parsed.scheme(), "socks5" | "socks5h") {
                return Some(parsed);
            }
        }
    }
    None
}

async fn connect_via_socks5(proxy: &Url, target_host: &str, target_port: u16) -> Result<BoxIo, String> {
    let proxy_host = proxy.host_str().ok_or("SOCKS5 proxy thiếu host")?;
    let proxy_port = proxy.port().unwrap_or(1080);
    let mut stream = tokio::time::timeout(
        SMTP_STEP_TIMEOUT,
        TcpStream::connect((proxy_host, proxy_port)),
    )
    .await
    .map_err(|_| "Quá thời gian kết nối SOCKS5 proxy".to_string())?
    .map_err(|e| format!("Không kết nối được SOCKS5 proxy: {}", e))?;

    let has_auth = !proxy.username().is_empty() || proxy.password().is_some();
    let greeting = if has_auth {
        [5u8, 1, 2]
    } else {
        [5u8, 1, 0]
    };
    tokio::time::timeout(SMTP_STEP_TIMEOUT, stream.write_all(&greeting))
        .await
        .map_err(|_| "SOCKS5 timeout".to_string())?
        .map_err(|e| e.to_string())?;

    let mut reply = [0u8; 2];
    tokio::time::timeout(SMTP_STEP_TIMEOUT, stream.read_exact(&mut reply))
        .await
        .map_err(|_| "SOCKS5 timeout".to_string())?
        .map_err(|e| e.to_string())?;
    if reply != [5, if has_auth { 2 } else { 0 }] {
        return Err("SOCKS5 proxy từ chối phương thức xác thực".to_string());
    }

    if has_auth {
        let user = urlencoding::decode(proxy.username())
            .map_err(|_| "SOCKS5 username lỗi".to_string())?
            .into_owned();
        let pass = urlencoding::decode(proxy.password().unwrap_or(""))
            .map_err(|_| "SOCKS5 password lỗi".to_string())?
            .into_owned();
        if user.len() > 255 || pass.len() > 255 {
            return Err("Thông tin xác thực SOCKS5 quá dài".to_string());
        }
        let mut req = vec![1u8, user.len() as u8];
        req.extend_from_slice(user.as_bytes());
        req.push(pass.len() as u8);
        req.extend_from_slice(pass.as_bytes());
        tokio::time::timeout(SMTP_STEP_TIMEOUT, stream.write_all(&req))
            .await
            .map_err(|_| "SOCKS5 auth timeout".to_string())?
            .map_err(|e| e.to_string())?;
        tokio::time::timeout(SMTP_STEP_TIMEOUT, stream.read_exact(&mut reply))
            .await
            .map_err(|_| "SOCKS5 auth timeout".to_string())?
            .map_err(|e| e.to_string())?;
        if reply[1] != 0 {
            return Err("Xác thực SOCKS5 thất bại".to_string());
        }
    }

    let mut req = vec![5u8, 1, 0];
    if let Ok(ip) = target_host.parse::<IpAddr>() {
        match ip {
            IpAddr::V4(v4) => {
                req.push(1);
                req.extend_from_slice(&v4.octets());
            }
            IpAddr::V6(v6) => {
                req.push(4);
                req.extend_from_slice(&v6.octets());
            }
        }
    } else {
        if target_host.len() > 255 {
            return Err("Tên máy chủ MX quá dài".to_string());
        }
        req.push(3);
        req.push(target_host.len() as u8);
        req.extend_from_slice(target_host.as_bytes());
    }
    req.extend_from_slice(&target_port.to_be_bytes());
    tokio::time::timeout(SMTP_STEP_TIMEOUT, stream.write_all(&req))
        .await
        .map_err(|_| "SOCKS5 connect timeout".to_string())?
        .map_err(|e| e.to_string())?;

    let mut head = [0u8; 4];
    tokio::time::timeout(SMTP_STEP_TIMEOUT, stream.read_exact(&mut head))
        .await
        .map_err(|_| "SOCKS5 connect timeout".to_string())?
        .map_err(|e| e.to_string())?;
    if head[0] != 5 || head[1] != 0 {
        return Err(format!("SOCKS5 không nối được cổng 25 (code={})", head[1]));
    }
    let addr_len: usize = match head[3] {
        1 => 4,
        4 => 16,
        3 => {
            let mut l = [0u8; 1];
            stream.read_exact(&mut l).await.map_err(|e| e.to_string())?;
            l[0] as usize
        }
        _ => return Err("Phản hồi SOCKS5 không hợp lệ".to_string()),
    };
    let mut skip = vec![0u8; addr_len + 2];
    tokio::time::timeout(SMTP_STEP_TIMEOUT, stream.read_exact(&mut skip))
        .await
        .map_err(|_| "SOCKS5 connect timeout".to_string())?
        .map_err(|e| e.to_string())?;

    Ok(Box::new(stream))
}

async fn connect_smtp(host: &str, socks5: Option<&Url>) -> Result<BoxIo, String> {
    if let Some(proxy) = socks5 {
        connect_via_socks5(proxy, host, 25).await
    } else {
        let stream = tokio::time::timeout(SMTP_STEP_TIMEOUT, TcpStream::connect((host, 25)))
            .await
            .map_err(|_| "Cổng 25 bị chặn hoặc quá thời gian kết nối (10s)".to_string())?
            .map_err(|e| format!("Không mở được kết nối cổng 25: {}", e))?;
        Ok(Box::new(stream))
    }
}

#[derive(Debug, Clone)]
pub struct SmtpReply {
    pub code: u16,
    pub enhanced: Option<String>,
    pub text: String,
}

fn parse_enhanced_code(text: &str) -> Option<String> {
    for token in text.split_whitespace() {
        let clean = token.trim_matches(|c: char| !c.is_ascii_digit() && c != '.');
        let parts: Vec<&str> = clean.split('.').collect();
        if parts.len() == 3
            && parts[0].len() == 1
            && matches!(parts[0], "2" | "4" | "5")
            && parts.iter().all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()))
        {
            return Some(clean.to_string());
        }
    }
    None
}

async fn read_smtp_reply(reader: &mut BufReader<BoxIo>) -> Result<SmtpReply, String> {
    let mut code = 0u16;
    let mut lines = Vec::new();
    for _ in 0..32 {
        let mut line = String::new();
        let n = tokio::time::timeout(SMTP_STEP_TIMEOUT, reader.read_line(&mut line))
            .await
            .map_err(|_| "SMTP quá thời gian đọc phản hồi (10s)".to_string())?
            .map_err(|e| format!("Lỗi đọc SMTP: {}", e))?;
        if n == 0 {
            return Err("Máy chủ thư đóng kết nối sớm".to_string());
        }
        let trimmed = line.trim_end_matches(&['\r', '\n'][..]);
        if trimmed.len() >= 3 {
            if let Ok(c) = trimmed[..3].parse::<u16>() {
                code = c;
            }
        }
        let rest = if trimmed.len() > 4 {
            &trimmed[4..]
        } else {
            ""
        };
        lines.push(rest.to_string());
        let is_multiline = trimmed.as_bytes().get(3) == Some(&b'-');
        if !is_multiline {
            break;
        }
    }
    let text = lines.join(" ");
    let enhanced = parse_enhanced_code(&text);
    Ok(SmtpReply {
        code,
        enhanced,
        text,
    })
}

async fn send_smtp_cmd(reader: &mut BufReader<BoxIo>, cmd: &str) -> Result<SmtpReply, String> {
    let wire = format!("{}\r\n", cmd);
    tokio::time::timeout(SMTP_STEP_TIMEOUT, reader.get_mut().write_all(wire.as_bytes()))
        .await
        .map_err(|_| "SMTP quá thời gian gửi lệnh (10s)".to_string())?
        .map_err(|e| format!("Lỗi ghi SMTP: {}", e))?;
    read_smtp_reply(reader).await
}

/// Pure classifier matching Gmail / standard SMTP response codes (`PLAN_CODEX_TEAM_MEMBERS.md` Section 5B.1).
pub fn classify_smtp_rcpt(
    code: u16,
    enhanced: Option<&str>,
    text: &str,
) -> (EmailLiveStatus, String) {
    let lower = text.to_ascii_lowercase();
    let enh = enhanced.unwrap_or("");

    if code == 250 || code == 251 {
        return (EmailLiveStatus::Live, "Máy chủ thư xác nhận địa chỉ tồn tại (250).".to_string());
    }

    if code == 550 && enh == "5.1.1" {
        return (
            EmailLiveStatus::DieNotFound,
            "Email không tồn tại hoặc đã bị xóa (550 5.1.1).".to_string(),
        );
    }

    if code == 550 && enh == "5.2.1" {
        if lower.contains("disabled") || lower.contains("inactive") || lower.contains("suspended") {
            return (
                EmailLiveStatus::DieDisabled,
                "Tài khoản email đã bị vô hiệu hóa (550 5.2.1).".to_string(),
            );
        }
        return (
            EmailLiveStatus::Unknown,
            "Google đang giới hạn tốc độ nhận thư (550 5.2.1), thử lại sau.".to_string(),
        );
    }

    if (code == 450 && enh == "4.2.1") || (code == 421 && enh == "4.4.5") || code == 421 || code == 450 || code == 451 {
        return (
            EmailLiveStatus::Unknown,
            format!("Máy chủ thư tạm giới hạn tốc độ ({} {}), thử lại sau.", code, enh).trim().to_string(),
        );
    }

    if enh.starts_with("5.7.") || lower.contains("spamhaus") || lower.contains("blocked") || lower.contains("policy") {
        return (
            EmailLiveStatus::Unknown,
            format!("IP hoặc mạng đang bị máy chủ thư từ chối ({} {}).", code, enh).trim().to_string(),
        );
    }

    if code == 550 && (lower.contains("does not exist") || lower.contains("no such user") || lower.contains("user unknown")) {
        return (
            EmailLiveStatus::DieNotFound,
            "Email không tồn tại (550).".to_string(),
        );
    }

    (
        EmailLiveStatus::Unknown,
        format!("Không xác định được trạng thái ({} {}).", code, enh).trim().to_string(),
    )
}

#[derive(Debug, Deserialize)]
struct DohResponse {
    #[serde(rename = "Answer")]
    answer: Option<Vec<DohAnswer>>,
}

#[derive(Debug, Deserialize)]
struct DohAnswer {
    #[serde(rename = "type")]
    record_type: Option<u16>,
    data: Option<String>,
}

/// Resolve highest-priority MX host via Google DNS-over-HTTPS (`https://dns.google/resolve`).
pub async fn resolve_primary_mx(domain: &str) -> Result<Option<String>, String> {
    let url = format!(
        "https://dns.google/resolve?name={}&type=MX",
        urlencoding::encode(domain)
    );
    let client = reqwest::Client::builder()
        .timeout(SMTP_STEP_TIMEOUT)
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .get(&url)
        .header("Accept", "application/dns-json")
        .send()
        .await
        .map_err(|e| format!("Tra MX qua Google DoH thất bại: {}", e))?;
    if !resp.status().is_success() {
        return Err(format!("Google DoH trả lỗi HTTP {}", resp.status().as_u16()));
    }
    let parsed: DohResponse = resp.json().await.map_err(|e| e.to_string())?;
    let mut records: Vec<(u16, String)> = Vec::new();
    for ans in parsed.answer.unwrap_or_default() {
        if ans.record_type != Some(15) {
            continue;
        }
        let Some(data) = ans.data else { continue };
        let mut parts = data.split_whitespace();
        let Some(prio_str) = parts.next() else { continue };
        let Some(host_raw) = parts.next() else { continue };
        let Ok(prio) = prio_str.parse::<u16>() else { continue };
        let host = host_raw.trim_end_matches('.').to_ascii_lowercase();
        if !host.is_empty() {
            records.push((prio, host));
        }
    }
    records.sort_by_key(|(prio, _)| *prio);
    Ok(records.into_iter().next().map(|(_, h)| h))
}

/// T0 network capability probe: tries opening TCP:25 to `gmail-smtp-in.l.google.com`
/// without querying any email address.
pub async fn probe_port_25_network(account_id: Option<&str>) -> EmailCheckNetworkProbe {
    let socks5 = resolve_socks5_proxy_for_account(account_id).await;
    let via_socks5 = socks5.is_some();
    match connect_smtp(GMAIL_PRIMARY_MX, socks5.as_ref()).await {
        Ok(io) => {
            let mut reader = BufReader::new(io);
            let banner = read_smtp_reply(&mut reader).await.ok();
            let _ = send_smtp_cmd(&mut reader, "QUIT").await;
            EmailCheckNetworkProbe {
                port25_reachable: true,
                via_socks5,
                banner: banner.map(|b| format!("{} {}", b.code, b.text.chars().take(80).collect::<String>())),
                message: if via_socks5 {
                    "Cổng 25 khả dụng qua SOCKS5 proxy của tài khoản.".to_string()
                } else {
                    "Cổng 25 khả dụng trực tiếp tới Gmail MX.".to_string()
                },
            }
        }
        Err(err) => EmailCheckNetworkProbe {
            port25_reachable: false,
            via_socks5,
            banner: None,
            message: format!(
                "Cổng 25 bị chặn hoặc không nối được ({}). Nếu muốn kiểm tra email, hãy gán proxy SOCKS5 cho tài khoản có mở cổng 25.",
                err
            ),
        },
    }
}

async fn check_single_email_live(
    email: &str,
    socks5: Option<&Url>,
) -> EmailCheckResult {
    let checked_at = Utc::now().to_rfc3339();
    let trimmed = email.trim().to_ascii_lowercase();
    let Some((_local, domain)) = trimmed.split_once('@') else {
        return EmailCheckResult {
            email: trimmed,
            status: EmailLiveStatus::Unknown,
            reason: "Địa chỉ email không hợp lệ.".to_string(),
            smtp_code: None,
            enhanced_code: None,
            mx: None,
            checked_at,
            from_cache: false,
        };
    };

    let mx = match resolve_primary_mx(domain).await {
        Ok(Some(mx)) => mx,
        Ok(None) => {
            return EmailCheckResult {
                email: trimmed,
                status: EmailLiveStatus::DieNoMx,
                reason: "Tên miền không có bản ghi MX (không nhận thư).".to_string(),
                smtp_code: None,
                enhanced_code: None,
                mx: None,
                checked_at,
                from_cache: false,
            };
        }
        Err(err) => {
            return EmailCheckResult {
                email: trimmed,
                status: EmailLiveStatus::Unknown,
                reason: err,
                smtp_code: None,
                enhanced_code: None,
                mx: None,
                checked_at,
                from_cache: false,
            };
        }
    };

    let io = match connect_smtp(&mx, socks5).await {
        Ok(io) => io,
        Err(err) => {
            return EmailCheckResult {
                email: trimmed,
                status: EmailLiveStatus::Unknown,
                reason: format!("Không kết nối được cổng 25 ({})", err),
                smtp_code: None,
                enhanced_code: None,
                mx: Some(mx),
                checked_at,
                from_cache: false,
            };
        }
    };

    let mut reader = BufReader::new(io);
    if let Err(err) = read_smtp_reply(&mut reader).await {
        return EmailCheckResult {
            email: trimmed,
            status: EmailLiveStatus::Unknown,
            reason: err,
            smtp_code: None,
            enhanced_code: None,
            mx: Some(mx),
            checked_at,
            from_cache: false,
        };
    }

    if let Err(err) = send_smtp_cmd(&mut reader, "EHLO amdpit.local").await {
        let _ = send_smtp_cmd(&mut reader, "QUIT").await;
        return EmailCheckResult {
            email: trimmed,
            status: EmailLiveStatus::Unknown,
            reason: err,
            smtp_code: None,
            enhanced_code: None,
            mx: Some(mx),
            checked_at,
            from_cache: false,
        };
    }

    if let Err(err) = send_smtp_cmd(&mut reader, "MAIL FROM:<>").await {
        let _ = send_smtp_cmd(&mut reader, "QUIT").await;
        return EmailCheckResult {
            email: trimmed,
            status: EmailLiveStatus::Unknown,
            reason: err,
            smtp_code: None,
            enhanced_code: None,
            mx: Some(mx),
            checked_at,
            from_cache: false,
        };
    }

    // NEVER send DATA — only RCPT TO followed by optional catch-all RCPT TO and QUIT.
    let rcpt = match send_smtp_cmd(&mut reader, &format!("RCPT TO:<{}>", trimmed)).await {
        Ok(r) => r,
        Err(err) => {
            let _ = send_smtp_cmd(&mut reader, "QUIT").await;
            return EmailCheckResult {
                email: trimmed,
                status: EmailLiveStatus::Unknown,
                reason: err,
                smtp_code: None,
                enhanced_code: None,
                mx: Some(mx),
                checked_at,
                from_cache: false,
            };
        }
    };

    let (mut status, mut reason) = classify_smtp_rcpt(rcpt.code, rcpt.enhanced.as_deref(), &rcpt.text);

    // For non-consumer custom domains that answer 250, test a random bogus address on the same domain
    // to detect catch-all servers so we do not falsely mark catch-all addresses as Live.
    let is_consumer_gmail = domain == "gmail.com" || domain == "googlemail.com";
    if status == EmailLiveStatus::Live && !is_consumer_gmail {
        let bogus = format!(
            "amdpit-nonexistent-{}@{}",
            &uuid::Uuid::new_v4().simple().to_string()[..12],
            domain
        );
        if let Ok(probe_reply) = send_smtp_cmd(&mut reader, &format!("RCPT TO:<{}>", bogus)).await {
            if probe_reply.code == 250 || probe_reply.code == 251 {
                status = EmailLiveStatus::Unknown;
                reason = "Domain bật catch-all (nhận mọi địa chỉ), không thể xác nhận Live.".to_string();
            }
        }
    }

    let _ = send_smtp_cmd(&mut reader, "QUIT").await;

    EmailCheckResult {
        email: trimmed,
        status,
        reason,
        smtp_code: Some(rcpt.code),
        enhanced_code: rcpt.enhanced,
        mx: Some(mx),
        checked_at,
        from_cache: false,
    }
}

/// Sequentially checks up to 1 email every 3 seconds, emitting `codex-team-email-check-progress`
/// events for responsive UI updates, and caching results in RAM for 24 hours.
pub async fn check_emails_batch(
    app: AppHandle,
    account_id: String,
    emails: Vec<String>,
    force_refresh: bool,
) -> Result<Vec<EmailCheckResult>, String> {
    let cancel_flag = register_cancel_flag(&account_id);
    let job_id = uuid::Uuid::new_v4().to_string();
    let mut unique = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for raw in emails {
        let norm = raw.trim().to_ascii_lowercase();
        if !norm.is_empty() && seen.insert(norm.clone()) {
            unique.push(norm);
        }
    }

    let total = unique.len();
    let socks5 = resolve_socks5_proxy_for_account(Some(&account_id)).await;
    let mut results = Vec::with_capacity(total);
    let mut network_checks_done = 0usize;

    for (idx, email) in unique.iter().enumerate() {
        if cancel_flag.load(Ordering::SeqCst) {
            let _ = app.emit(
                EMAIL_CHECK_PROGRESS_EVENT,
                EmailCheckProgressEvent {
                    account_id: account_id.clone(),
                    job_id: job_id.clone(),
                    current: idx,
                    total,
                    done: true,
                    cancelled: true,
                    result: None,
                },
            );
            return Ok(results);
        }

        let res = if !force_refresh {
            if let Some(cached) = cache_get_email(email) {
                cached
            } else {
                if network_checks_done > 0 {
                    // Respect max 1 email / 3 seconds rate limit; wake early on cancel.
                    let ticks = (EMAIL_CHECK_INTERVAL.as_millis() / 100) as usize;
                    for _ in 0..ticks {
                        if cancel_flag.load(Ordering::SeqCst) {
                            break;
                        }
                        tokio::time::sleep(Duration::from_millis(100)).await;
                    }
                    if cancel_flag.load(Ordering::SeqCst) {
                        continue;
                    }
                }
                network_checks_done += 1;
                let fresh = check_single_email_live(email, socks5.as_ref()).await;
                cache_put_email(&fresh);
                fresh
            }
        } else {
            if network_checks_done > 0 {
                for _ in 0..30 {
                    if cancel_flag.load(Ordering::SeqCst) {
                        break;
                    }
                    tokio::time::sleep(Duration::from_millis(100)).await;
                }
                if cancel_flag.load(Ordering::SeqCst) {
                    continue;
                }
            }
            network_checks_done += 1;
            let fresh = check_single_email_live(email, socks5.as_ref()).await;
            cache_put_email(&fresh);
            fresh
        };

        results.push(res.clone());
        let _ = app.emit(
            EMAIL_CHECK_PROGRESS_EVENT,
            EmailCheckProgressEvent {
                account_id: account_id.clone(),
                job_id: job_id.clone(),
                current: idx + 1,
                total,
                done: idx + 1 == total,
                cancelled: false,
                result: Some(res),
            },
        );
    }

    if total == 0 {
        let _ = app.emit(
            EMAIL_CHECK_PROGRESS_EVENT,
            EmailCheckProgressEvent {
                account_id: account_id.clone(),
                job_id,
                current: 0,
                total: 0,
                done: true,
                cancelled: false,
                result: None,
            },
        );
    }

    logger::log_info(&format!(
        "[CodexTeam][EmailCheck] Hoàn tất kiểm tra {} email (network_probes={}).",
        results.len(),
        network_checks_done
    ));

    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_gmail_smtp_codes_accurately() {
        let (st, _) = classify_smtp_rcpt(250, Some("2.1.5"), "2.1.5 OK");
        assert_eq!(st, EmailLiveStatus::Live);

        let (st, _) = classify_smtp_rcpt(
            550,
            Some("5.1.1"),
            "5.1.1 The email account that you tried to reach does not exist.",
        );
        assert_eq!(st, EmailLiveStatus::DieNotFound);

        let (st, _) = classify_smtp_rcpt(
            550,
            Some("5.2.1"),
            "5.2.1 The email account that you tried to reach is disabled.",
        );
        assert_eq!(st, EmailLiveStatus::DieDisabled);

        let (st, _) = classify_smtp_rcpt(
            550,
            Some("5.2.1"),
            "5.2.1 The user you are trying to contact is receiving mail at a rate that prevents additional messages.",
        );
        assert_eq!(st, EmailLiveStatus::Unknown);

        let (st, _) = classify_smtp_rcpt(450, Some("4.2.1"), "4.2.1 Rate limited");
        assert_eq!(st, EmailLiveStatus::Unknown);

        let (st, _) = classify_smtp_rcpt(421, Some("4.4.5"), "4.4.5 Server busy");
        assert_eq!(st, EmailLiveStatus::Unknown);

        let (st, _) = classify_smtp_rcpt(550, Some("5.7.1"), "5.7.1 Blocked IP");
        assert_eq!(st, EmailLiveStatus::Unknown);
    }

    #[test]
    fn parses_enhanced_smtp_status_code() {
        assert_eq!(
            parse_enhanced_code("5.1.1 The email account does not exist").as_deref(),
            Some("5.1.1")
        );
        assert_eq!(
            parse_enhanced_code("2.1.5 OK gsmtp").as_deref(),
            Some("2.1.5")
        );
        assert_eq!(parse_enhanced_code("OK no code"), None);
    }
}
