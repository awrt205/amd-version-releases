//! Emilia-Powered High-Speed Concurrent Proxy Scanner (Async Rust Edition).
//!
//! Port & nâng cấp từ dự án `Emilia-main` (`main.go`, `api_check_workers.js`, `useragent/uagen.go`):
//! - Hỗ trợ đồng thời lên tới 500 luồng async (`tokio::sync::Semaphore`) với hủy tức thời.
//! - Chế độ Emilia CF Raw TLS Socket 3 tầng: Custom Worker API → Cloudflare Trace → AWS CheckIP.
//! - Chế độ Standard Proxy (`HTTP` / `HTTPS` / `SOCKS5` / `Auto`) kèm kiểm tra ẩn danh, rò rỉ Real IP,
//!   GeoIP/ASN/ISP/Org, TLS Version, CF Colo và phân tách độ trễ TCP / TLS / Tổng.

use std::collections::{HashMap, HashSet};
use std::net::IpAddr;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use rand::Rng;
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{ClientConfig, DigitallySignedStruct, Error as RustlsError, SignatureScheme};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::Semaphore;
use tokio_rustls::TlsConnector;

const TRACE_URL: &str = "https://1.1.1.1/cdn-cgi/trace";
const AWS_URL: &str = "https://checkip.amazonaws.com";

pub const EVENT_SCAN_PROGRESS: &str = "proxy-scanner:progress";
pub const EVENT_SCAN_BATCH: &str = "proxy-scanner:batch";
pub const EVENT_SCAN_DONE: &str = "proxy-scanner:done";

const USER_AGENTS: &[&str] = &[
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:135.0) Gecko/20100101 Firefox/135.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36 Edg/133.0.0.0",
];

#[derive(Debug)]
struct NoCertificateVerification;

impl ServerCertVerifier for NoCertificateVerification {
    fn verify_server_cert(
        &self,
        _end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, RustlsError> {
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, RustlsError> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn verify_tls13_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, RustlsError> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        vec![
            SignatureScheme::RSA_PKCS1_SHA256,
            SignatureScheme::RSA_PKCS1_SHA384,
            SignatureScheme::RSA_PKCS1_SHA512,
            SignatureScheme::ECDSA_NISTP256_SHA256,
            SignatureScheme::ECDSA_NISTP384_SHA384,
            SignatureScheme::ECDSA_NISTP521_SHA512,
            SignatureScheme::RSA_PSS_SHA256,
            SignatureScheme::RSA_PSS_SHA384,
            SignatureScheme::RSA_PSS_SHA512,
            SignatureScheme::ED25519,
        ]
    }
}

static INSECURE_TLS_CONNECTOR: LazyLock<TlsConnector> = LazyLock::new(|| {
    let provider = rustls::crypto::ring::default_provider();
    let config = ClientConfig::builder_with_provider(Arc::new(provider))
        .with_safe_default_protocol_versions()
        .expect("valid TLS versions")
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(NoCertificateVerification))
        .with_no_client_auth();
    TlsConnector::from(Arc::new(config))
});

static ACTIVE_SCANS: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyScanRequest {
    pub scan_id: String,
    pub raw_input: String,
    /// `emilia_cf` | `http` | `socks5` | `auto`
    #[serde(default = "default_scan_mode")]
    pub mode: String,
    #[serde(default = "default_concurrency")]
    pub concurrency: usize,
    #[serde(default = "default_timeout_ms")]
    pub timeout_ms: u64,
    #[serde(default)]
    pub worker_urls: Vec<String>,
    #[serde(default)]
    pub exclude_rules: String,
    #[allow(dead_code)]
    #[serde(default)]
    pub priority_countries: Vec<String>,
}

fn default_scan_mode() -> String {
    "emilia_cf".to_string()
}
fn default_concurrency() -> usize {
    150
}
fn default_timeout_ms() -> u64 {
    4500
}

#[derive(Debug, Clone)]
pub struct ParsedProxyInput {
    pub ip: String,
    pub port: u16,
    pub scheme: Option<String>,
    pub username: Option<String>,
    pub password: Option<String>,
    pub country_hint: String,
    pub org_hint: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedProxyResult {
    pub id: String,
    pub ip: String,
    pub port: u16,
    pub protocol: String,
    pub proxy_url: String,
    pub exit_ip: String,
    pub ipv4: Option<String>,
    pub ipv6: Option<String>,
    pub has_dual_stack: bool,
    pub country: String,
    pub country_name: String,
    pub city: String,
    pub region: String,
    pub timezone: String,
    pub continent: String,
    pub latitude: Option<String>,
    pub longitude: Option<String>,
    pub asn: Option<String>,
    pub org: String,
    pub colo: String,
    pub http_protocol: String,
    pub tls_version: String,
    pub tls_cipher: String,
    pub tcp_ms: u64,
    pub tls_ms: u64,
    pub latency_ms: u64,
    pub anonymity: String,
    pub real_ip_leaked: bool,
    pub source: String,
    pub alive: bool,
    pub checked_at_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyScanProgressPayload {
    pub scan_id: String,
    pub total: usize,
    pub checked: usize,
    pub live: usize,
    pub dead: usize,
    pub speed_per_sec: f64,
    pub eta_sec: u64,
    pub real_ip: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyScanBatchPayload {
    pub scan_id: String,
    pub items: Vec<ScannedProxyResult>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyScanDonePayload {
    pub scan_id: String,
    pub total: usize,
    pub checked: usize,
    pub live: usize,
    pub cancelled: bool,
    pub elapsed_ms: u64,
    pub real_ip: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyScanStartedInfo {
    pub scan_id: String,
    pub total_queued: usize,
    pub real_ip: String,
}

#[derive(Debug, Deserialize)]
struct EmiliaWorkerJson {
    #[serde(default)]
    ip: Option<String>,
    #[serde(default)]
    ipv4: Option<String>,
    #[serde(default)]
    ipv6: Option<String>,
    #[serde(default)]
    has_dual_stack: Option<bool>,
    #[serde(default)]
    country: Option<String>,
    #[serde(default)]
    country_name: Option<String>,
    #[serde(default)]
    city: Option<String>,
    #[serde(default)]
    region: Option<String>,
    #[serde(default)]
    timezone: Option<String>,
    #[serde(default)]
    continent: Option<String>,
    #[serde(default)]
    latitude: Option<serde_json::Value>,
    #[serde(default)]
    longitude: Option<serde_json::Value>,
    #[serde(default)]
    asn: Option<serde_json::Value>,
    #[serde(default)]
    as_organization: Option<String>,
    #[serde(default)]
    colo: Option<String>,
    #[serde(default)]
    http_protocol: Option<String>,
    #[serde(default)]
    tls_version: Option<String>,
    #[serde(default)]
    tls_cipher: Option<String>,
}

fn random_user_agent() -> &'static str {
    let mut rng = rand::thread_rng();
    let idx = rng.gen_range(0..USER_AGENTS.len());
    USER_AGENTS[idx]
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn is_valid_public_ip(raw: &str) -> bool {
    let Ok(ip) = raw.trim().parse::<IpAddr>() else {
        return false;
    };
    match ip {
        IpAddr::V4(v4) => {
            !(v4.is_private()
                || v4.is_loopback()
                || v4.is_unspecified()
                || v4.is_link_local()
                || v4.is_multicast())
        }
        IpAddr::V6(v6) => !(v6.is_loopback() || v6.is_unspecified() || v6.is_multicast()),
    }
}

pub fn normalize_country_code(raw: &str) -> String {
    let up = raw.trim().to_ascii_uppercase();
    if up.len() > 2 {
        up.chars().take(2).collect()
    } else {
        up
    }
}

pub fn country_name_from_code(code: &str) -> &'static str {
    match code {
        "VN" => "Vietnam",
        "SG" => "Singapore",
        "HK" => "Hong Kong",
        "JP" => "Japan",
        "KR" => "South Korea",
        "ID" => "Indonesia",
        "MY" => "Malaysia",
        "TH" => "Thailand",
        "PH" => "Philippines",
        "TW" => "Taiwan",
        "CN" => "China",
        "IN" => "India",
        "US" => "United States",
        "GB" | "UK" => "United Kingdom",
        "DE" => "Germany",
        "FR" => "France",
        "NL" => "Netherlands",
        "CA" => "Canada",
        "AU" => "Australia",
        "RU" => "Russia",
        "BR" => "Brazil",
        "FI" => "Finland",
        "SE" => "Sweden",
        "CH" => "Switzerland",
        "PL" => "Poland",
        "IT" => "Italy",
        "ES" => "Spain",
        "TR" => "Turkey",
        "AE" => "United Arab Emirates",
        _ => "",
    }
}

fn clean_org(org: &str) -> String {
    org.chars()
        .filter(|c| c.is_ascii_alphanumeric() || c.is_ascii_whitespace() || *c == '-' || *c == '.')
        .collect::<String>()
        .trim()
        .to_string()
}

pub fn parse_exclude_rules(raw: &str) -> HashMap<String, usize> {
    let mut map = HashMap::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let parts: Vec<&str> = trimmed.split(',').collect();
        let code = normalize_country_code(parts[0]);
        if code.is_empty() {
            continue;
        }
        let limit = parts
            .get(1)
            .and_then(|v| v.trim().parse::<usize>().ok())
            .unwrap_or(0);
        map.insert(code, limit);
    }
    map
}

pub fn parse_proxy_input_lines(
    raw: &str,
    exclude_rules: &HashMap<String, usize>,
) -> Vec<ParsedProxyInput> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let mut country_count: HashMap<String, usize> = HashMap::new();

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }

        let parsed = if trimmed.contains("://") {
            // URL format: socks5://user:pass@1.2.3.4:1080 or http://1.2.3.4:8080
            url::Url::parse(trimmed).ok().and_then(|u| {
                let host = u.host_str()?.to_string();
                let port = u.port_or_known_default()?;
                let username = if u.username().is_empty() {
                    None
                } else {
                    Some(u.username().to_string())
                };
                let password = u.password().map(str::to_string);
                Some(ParsedProxyInput {
                    ip: host,
                    port,
                    scheme: Some(u.scheme().to_ascii_lowercase()),
                    username,
                    password,
                    country_hint: String::new(),
                    org_hint: String::new(),
                })
            })
        } else if trimmed.contains(',') {
            // Emilia CSV format: IP,Port,Country,Org
            let parts: Vec<&str> = trimmed.split(',').collect();
            if parts.len() >= 2 {
                let ip = parts[0].trim().to_string();
                parts[1].trim().parse::<u16>().ok().map(|port| ParsedProxyInput {
                    ip,
                    port,
                    scheme: None,
                    username: None,
                    password: None,
                    country_hint: parts
                        .get(2)
                        .map(|c| normalize_country_code(c))
                        .unwrap_or_default(),
                    org_hint: parts.get(3).map(|o| clean_org(o)).unwrap_or_default(),
                })
            } else {
                None
            }
        } else if let Some((creds, hostport)) = trimmed.split_once('@') {
            // user:pass@ip:port
            let (user, pass) = creds.split_once(':').unwrap_or((creds, ""));
            hostport.rsplit_once(':').and_then(|(ip, p)| {
                p.parse::<u16>().ok().map(|port| ParsedProxyInput {
                    ip: ip.trim().to_string(),
                    port,
                    scheme: None,
                    username: Some(user.to_string()),
                    password: if pass.is_empty() {
                        None
                    } else {
                        Some(pass.to_string())
                    },
                    country_hint: String::new(),
                    org_hint: String::new(),
                })
            })
        } else if let Some((ip, p)) = trimmed.rsplit_once(':') {
            // IP:Port
            p.parse::<u16>().ok().map(|port| ParsedProxyInput {
                ip: ip.trim().trim_matches(|c| c == '[' || c == ']').to_string(),
                port,
                scheme: None,
                username: None,
                password: None,
                country_hint: String::new(),
                org_hint: String::new(),
            })
        } else {
            None
        };

        let Some(item) = parsed else {
            continue;
        };

        // Allow valid public IPs or valid domain hostnames for standard proxy URLs
        let is_ip_ok = is_valid_public_ip(&item.ip);
        let is_domain_ok = item.scheme.is_some()
            && item.ip.contains('.')
            && !item.ip.eq_ignore_ascii_case("localhost");
        if !is_ip_ok && !is_domain_ok {
            continue;
        }

        if !item.country_hint.is_empty() {
            if let Some(&limit) = exclude_rules.get(&item.country_hint) {
                let current = *country_count.get(&item.country_hint).unwrap_or(&0);
                if limit == 0 || current >= limit {
                    continue;
                }
            }
        }

        let key = format!("{}:{}", item.ip, item.port);
        if seen.insert(key) {
            if !item.country_hint.is_empty() {
                *country_count.entry(item.country_hint.clone()).or_insert(0) += 1;
            }
            out.push(item);
        }
    }

    out
}

async fn detect_real_public_ip(worker_urls: &[String]) -> String {
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .no_proxy()
        .build()
    {
        Ok(c) => c,
        Err(_) => return String::new(),
    };

    for w in worker_urls {
        if let Ok(resp) = client.get(w).send().await {
            if resp.status().is_success() {
                if let Ok(json) = resp.json::<EmiliaWorkerJson>().await {
                    if let Some(ip) = json.ip.filter(|s| is_valid_public_ip(s)) {
                        return ip;
                    }
                }
            }
        }
    }

    if let Ok(resp) = client.get(TRACE_URL).send().await {
        if resp.status().is_success() {
            if let Ok(text) = resp.text().await {
                let details = parse_cf_trace(&text);
                if let Some(ip) = details.get("ip").filter(|s| is_valid_public_ip(s)) {
                    return ip.clone();
                }
            }
        }
    }

    if let Ok(resp) = client.get(AWS_URL).send().await {
        if resp.status().is_success() {
            if let Ok(text) = resp.text().await {
                let ip = text.trim().to_string();
                if is_valid_public_ip(&ip) {
                    return ip;
                }
            }
        }
    }

    String::new()
}

fn parse_cf_trace(body: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for line in body.lines() {
        if let Some((k, v)) = line.split_once('=') {
            map.insert(k.trim().to_string(), v.trim().to_string());
        }
    }
    map
}

struct RawSocketResponse {
    status_code: u16,
    body: String,
    tcp_ms: u64,
    tls_ms: u64,
    total_ms: u64,
}

async fn raw_tls_socket_get(
    target_url: &str,
    proxy_ip: &str,
    proxy_port: u16,
    timeout: Duration,
) -> Option<RawSocketResponse> {
    let parsed = url::Url::parse(target_url).ok()?;
    let host = parsed.host_str()?.to_string();
    let path = if parsed.path().is_empty() {
        "/"
    } else {
        parsed.path()
    };
    let server_name = ServerName::try_from(host.clone()).ok()?;

    let total_start = Instant::now();
    let tcp_start = Instant::now();
    let addr = format!("{proxy_ip}:{proxy_port}");
    let stream = tokio::time::timeout(timeout, TcpStream::connect(&addr))
        .await
        .ok()?
        .ok()?;
    let tcp_ms = tcp_start.elapsed().as_millis() as u64;

    let tls_start = Instant::now();
    let mut tls_stream = tokio::time::timeout(
        timeout,
        INSECURE_TLS_CONNECTOR.connect(server_name, stream),
    )
    .await
    .ok()?
    .ok()?;
    let tls_ms = tls_start.elapsed().as_millis() as u64;

    let req = format!(
        "GET {path} HTTP/1.1\r\nHost: {host}\r\nUser-Agent: {}\r\nAccept: */*\r\nConnection: close\r\n\r\n",
        random_user_agent()
    );
    tokio::time::timeout(timeout, tls_stream.write_all(req.as_bytes()))
        .await
        .ok()?
        .ok()?;

    let mut buf = Vec::with_capacity(2048);
    let mut chunk = [0u8; 2048];
    loop {
        match tokio::time::timeout(timeout, tls_stream.read(&mut chunk)).await {
            Ok(Ok(0)) => break,
            Ok(Ok(n)) => {
                buf.extend_from_slice(&chunk[..n]);
                if buf.len() >= 32 * 1024 {
                    break;
                }
            }
            _ => break,
        }
    }
    let total_ms = total_start.elapsed().as_millis() as u64;
    let raw_text = String::from_utf8_lossy(&buf).to_string();
    let (header_part, body_part) = raw_text.split_once("\r\n\r\n")?;
    let status_code = header_part
        .lines()
        .next()?
        .split_whitespace()
        .nth(1)?
        .parse::<u16>()
        .ok()?;

    Some(RawSocketResponse {
        status_code,
        body: body_part.to_string(),
        tcp_ms,
        tls_ms,
        total_ms,
    })
}

fn json_val_to_string(v: Option<serde_json::Value>) -> Option<String> {
    match v? {
        serde_json::Value::String(s) => Some(s),
        serde_json::Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

async fn check_emilia_cf_proxy(
    input: &ParsedProxyInput,
    worker_urls: &[String],
    real_ip: &str,
    timeout: Duration,
) -> Option<ScannedProxyResult> {
    // Layer 1: Custom Emilia Worker API(s)
    for (idx, worker_url) in worker_urls.iter().enumerate() {
        if let Some(resp) = raw_tls_socket_get(worker_url, &input.ip, input.port, timeout).await {
            if resp.status_code == 200 {
                if let Ok(w) = serde_json::from_str::<EmiliaWorkerJson>(&resp.body) {
                    let exit_ip = w.ip.unwrap_or_default();
                    if is_valid_public_ip(&exit_ip) && (real_ip.is_empty() || exit_ip != real_ip) {
                        let country = w
                            .country
                            .as_deref()
                            .map(normalize_country_code)
                            .filter(|c| !c.is_empty())
                            .unwrap_or_else(|| input.country_hint.clone());
                        let country_name = w
                            .country_name
                            .filter(|s| !s.is_empty())
                            .unwrap_or_else(|| country_name_from_code(&country).to_string());
                        let org = w
                            .as_organization
                            .as_deref()
                            .map(clean_org)
                            .filter(|s| !s.is_empty())
                            .unwrap_or_else(|| input.org_hint.clone());

                        return Some(ScannedProxyResult {
                            id: format!("{}:{}", input.ip, input.port),
                            ip: input.ip.clone(),
                            port: input.port,
                            protocol: "CF-TLS".to_string(),
                            proxy_url: format!("{}:{}", input.ip, input.port),
                            exit_ip,
                            ipv4: w.ipv4,
                            ipv6: w.ipv6,
                            has_dual_stack: w.has_dual_stack.unwrap_or(false),
                            country,
                            country_name,
                            city: w.city.unwrap_or_default(),
                            region: w.region.unwrap_or_default(),
                            timezone: w.timezone.unwrap_or_default(),
                            continent: w.continent.unwrap_or_default(),
                            latitude: json_val_to_string(w.latitude),
                            longitude: json_val_to_string(w.longitude),
                            asn: json_val_to_string(w.asn),
                            org,
                            colo: w.colo.unwrap_or_default(),
                            http_protocol: w.http_protocol.unwrap_or_else(|| "HTTP/1.1".to_string()),
                            tls_version: w.tls_version.unwrap_or_else(|| "TLSv1.3".to_string()),
                            tls_cipher: w.tls_cipher.unwrap_or_default(),
                            tcp_ms: resp.tcp_ms,
                            tls_ms: resp.tls_ms,
                            latency_ms: resp.total_ms,
                            anonymity: "Elite".to_string(),
                            real_ip_leaked: false,
                            source: format!("Worker-{}", idx + 1),
                            alive: true,
                            checked_at_ms: now_ms(),
                        });
                    }
                }
            }
        }
    }

    // Layer 2: Cloudflare Trace
    if let Some(resp) = raw_tls_socket_get(TRACE_URL, &input.ip, input.port, timeout).await {
        if resp.status_code == 200 {
            let trace = parse_cf_trace(&resp.body);
            let exit_ip = trace.get("ip").cloned().unwrap_or_default();
            if is_valid_public_ip(&exit_ip) && (real_ip.is_empty() || exit_ip != real_ip) {
                let loc = trace
                    .get("loc")
                    .map(|c| normalize_country_code(c))
                    .filter(|c| !c.is_empty())
                    .unwrap_or_else(|| input.country_hint.clone());
                return Some(ScannedProxyResult {
                    id: format!("{}:{}", input.ip, input.port),
                    ip: input.ip.clone(),
                    port: input.port,
                    protocol: "CF-TLS".to_string(),
                    proxy_url: format!("{}:{}", input.ip, input.port),
                    exit_ip: exit_ip.clone(),
                    ipv4: if exit_ip.contains('.') { Some(exit_ip) } else { None },
                    ipv6: None,
                    has_dual_stack: false,
                    country_name: country_name_from_code(&loc).to_string(),
                    country: loc,
                    city: String::new(),
                    region: String::new(),
                    timezone: String::new(),
                    continent: String::new(),
                    latitude: None,
                    longitude: None,
                    asn: None,
                    org: input.org_hint.clone(),
                    colo: trace.get("colo").cloned().unwrap_or_default(),
                    http_protocol: trace.get("http").cloned().unwrap_or_else(|| "http/1.1".to_string()),
                    tls_version: trace.get("tls").cloned().unwrap_or_else(|| "TLSv1.3".to_string()),
                    tls_cipher: String::new(),
                    tcp_ms: resp.tcp_ms,
                    tls_ms: resp.tls_ms,
                    latency_ms: resp.total_ms,
                    anonymity: "Elite".to_string(),
                    real_ip_leaked: false,
                    source: "CF Trace".to_string(),
                    alive: true,
                    checked_at_ms: now_ms(),
                });
            }
        }
    }

    // Layer 3: AWS CheckIP
    if let Some(resp) = raw_tls_socket_get(AWS_URL, &input.ip, input.port, timeout).await {
        if resp.status_code == 200 {
            let exit_ip = resp.body.trim().to_string();
            if is_valid_public_ip(&exit_ip) && (real_ip.is_empty() || exit_ip != real_ip) {
                let country = input.country_hint.clone();
                return Some(ScannedProxyResult {
                    id: format!("{}:{}", input.ip, input.port),
                    ip: input.ip.clone(),
                    port: input.port,
                    protocol: "CF-TLS".to_string(),
                    proxy_url: format!("{}:{}", input.ip, input.port),
                    exit_ip: exit_ip.clone(),
                    ipv4: if exit_ip.contains('.') { Some(exit_ip) } else { None },
                    ipv6: None,
                    has_dual_stack: false,
                    country_name: country_name_from_code(&country).to_string(),
                    country,
                    city: String::new(),
                    region: String::new(),
                    timezone: String::new(),
                    continent: String::new(),
                    latitude: None,
                    longitude: None,
                    asn: None,
                    org: input.org_hint.clone(),
                    colo: String::new(),
                    http_protocol: "HTTP/1.1".to_string(),
                    tls_version: "TLSv1.2+".to_string(),
                    tls_cipher: String::new(),
                    tcp_ms: resp.tcp_ms,
                    tls_ms: resp.tls_ms,
                    latency_ms: resp.total_ms,
                    anonymity: "Elite".to_string(),
                    real_ip_leaked: false,
                    source: "AWS CheckIP".to_string(),
                    alive: true,
                    checked_at_ms: now_ms(),
                });
            }
        }
    }

    None
}

async fn check_standard_proxy(
    input: &ParsedProxyInput,
    scheme: &str,
    worker_urls: &[String],
    real_ip: &str,
    timeout: Duration,
) -> Option<ScannedProxyResult> {
    let auth_prefix = match (&input.username, &input.password) {
        (Some(u), Some(p)) => format!("{u}:{p}@"),
        (Some(u), None) => format!("{u}@"),
        _ => String::new(),
    };
    let proxy_url = format!("{scheme}://{auth_prefix}{}:{}", input.ip, input.port);
    let proxy = reqwest::Proxy::all(&proxy_url).ok()?;
    let client = reqwest::Client::builder()
        .proxy(proxy)
        .timeout(timeout)
        .danger_accept_invalid_certs(true)
        .user_agent(random_user_agent())
        .build()
        .ok()?;

    let started = Instant::now();

    // Try custom Worker first if provided
    for (idx, worker_url) in worker_urls.iter().enumerate() {
        if let Ok(resp) = client.get(worker_url).send().await {
            if resp.status().is_success() {
                let latency_ms = started.elapsed().as_millis() as u64;
                if let Ok(w) = resp.json::<EmiliaWorkerJson>().await {
                    let exit_ip = w.ip.unwrap_or_default();
                    if is_valid_public_ip(&exit_ip) {
                        let leaked = !real_ip.is_empty() && exit_ip == real_ip;
                        let country = w
                            .country
                            .as_deref()
                            .map(normalize_country_code)
                            .unwrap_or_else(|| input.country_hint.clone());
                        return Some(ScannedProxyResult {
                            id: format!("{scheme}://{}:{}", input.ip, input.port),
                            ip: input.ip.clone(),
                            port: input.port,
                            protocol: scheme.to_ascii_uppercase(),
                            proxy_url,
                            exit_ip,
                            ipv4: w.ipv4,
                            ipv6: w.ipv6,
                            has_dual_stack: w.has_dual_stack.unwrap_or(false),
                            country_name: w
                                .country_name
                                .unwrap_or_else(|| country_name_from_code(&country).to_string()),
                            country,
                            city: w.city.unwrap_or_default(),
                            region: w.region.unwrap_or_default(),
                            timezone: w.timezone.unwrap_or_default(),
                            continent: w.continent.unwrap_or_default(),
                            latitude: json_val_to_string(w.latitude),
                            longitude: json_val_to_string(w.longitude),
                            asn: json_val_to_string(w.asn),
                            org: w
                                .as_organization
                                .as_deref()
                                .map(clean_org)
                                .unwrap_or_else(|| input.org_hint.clone()),
                            colo: w.colo.unwrap_or_default(),
                            http_protocol: w.http_protocol.unwrap_or_default(),
                            tls_version: w.tls_version.unwrap_or_default(),
                            tls_cipher: w.tls_cipher.unwrap_or_default(),
                            tcp_ms: 0,
                            tls_ms: 0,
                            latency_ms,
                            anonymity: if leaked { "Transparent" } else { "Elite" }.to_string(),
                            real_ip_leaked: leaked,
                            source: format!("{} · Worker-{}", scheme.to_ascii_uppercase(), idx + 1),
                            alive: true,
                            checked_at_ms: now_ms(),
                        });
                    }
                }
            }
        }
    }

    // Fallback to Cloudflare Trace over HTTP/SOCKS5 proxy
    let resp = client.get(TRACE_URL).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let latency_ms = started.elapsed().as_millis() as u64;
    let body = resp.text().await.ok()?;
    let trace = parse_cf_trace(&body);
    let exit_ip = trace.get("ip").cloned().unwrap_or_default();
    if !is_valid_public_ip(&exit_ip) {
        return None;
    }
    let leaked = !real_ip.is_empty() && exit_ip == real_ip;
    let loc = trace
        .get("loc")
        .map(|c| normalize_country_code(c))
        .filter(|c| !c.is_empty())
        .unwrap_or_else(|| input.country_hint.clone());

    Some(ScannedProxyResult {
        id: format!("{scheme}://{}:{}", input.ip, input.port),
        ip: input.ip.clone(),
        port: input.port,
        protocol: scheme.to_ascii_uppercase(),
        proxy_url,
        exit_ip: exit_ip.clone(),
        ipv4: if exit_ip.contains('.') { Some(exit_ip) } else { None },
        ipv6: None,
        has_dual_stack: false,
        country_name: country_name_from_code(&loc).to_string(),
        country: loc,
        city: String::new(),
        region: String::new(),
        timezone: String::new(),
        continent: String::new(),
        latitude: None,
        longitude: None,
        asn: None,
        org: input.org_hint.clone(),
        colo: trace.get("colo").cloned().unwrap_or_default(),
        http_protocol: trace.get("http").cloned().unwrap_or_default(),
        tls_version: trace.get("tls").cloned().unwrap_or_default(),
        tls_cipher: String::new(),
        tcp_ms: 0,
        tls_ms: 0,
        latency_ms,
        anonymity: if leaked { "Transparent" } else { "Elite" }.to_string(),
        real_ip_leaked: leaked,
        source: format!("{} · CF Trace", scheme.to_ascii_uppercase()),
        alive: true,
        checked_at_ms: now_ms(),
    })
}

async fn check_one_proxy(
    input: ParsedProxyInput,
    mode: &str,
    worker_urls: &[String],
    real_ip: &str,
    timeout: Duration,
) -> Option<ScannedProxyResult> {
    if let Some(ref scheme) = input.scheme {
        return check_standard_proxy(&input, scheme, worker_urls, real_ip, timeout).await;
    }

    match mode {
        "http" => check_standard_proxy(&input, "http", worker_urls, real_ip, timeout).await,
        "socks5" => check_standard_proxy(&input, "socks5", worker_urls, real_ip, timeout).await,
        "auto" => {
            if let Some(res) = check_emilia_cf_proxy(&input, worker_urls, real_ip, timeout).await {
                return Some(res);
            }
            if let Some(res) = check_standard_proxy(&input, "http", worker_urls, real_ip, timeout).await {
                return Some(res);
            }
            check_standard_proxy(&input, "socks5", worker_urls, real_ip, timeout).await
        }
        _ => check_emilia_cf_proxy(&input, worker_urls, real_ip, timeout).await,
    }
}

pub async fn start_scan(
    app: AppHandle,
    req: ProxyScanRequest,
) -> Result<ProxyScanStartedInfo, String> {
    let exclude_map = parse_exclude_rules(&req.exclude_rules);
    let proxies = parse_proxy_input_lines(&req.raw_input, &exclude_map);
    if proxies.is_empty() {
        return Err(
            "Không tìm thấy proxy hợp lệ nào trong danh sách (hỗ trợ IP,Port,Country,Org | IP:Port | http:// | socks5://)."
                .to_string(),
        );
    }

    let worker_urls: Vec<String> = req
        .worker_urls
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| s.starts_with("http://") || s.starts_with("https://"))
        .collect();

    let real_ip = detect_real_public_ip(&worker_urls).await;
    let total = proxies.len();
    let scan_id = if req.scan_id.trim().is_empty() {
        format!("scan-{}", uuid::Uuid::new_v4().simple())
    } else {
        req.scan_id.clone()
    };

    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let mut active = ACTIVE_SCANS
            .lock()
            .map_err(|_| "Scanner registry lock poisoned".to_string())?;
        active.insert(scan_id.clone(), Arc::clone(&cancel_flag));
    }

    let concurrency = req.concurrency.clamp(5, 500);
    let timeout = Duration::from_millis(req.timeout_ms.clamp(800, 20_000));
    let mode = req.mode.clone();

    let task_scan_id = scan_id.clone();
    let task_real_ip = real_ip.clone();
    tokio::spawn(async move {
        let started = Instant::now();
        let sem = Arc::new(Semaphore::new(concurrency));
        let checked = Arc::new(AtomicUsize::new(0));
        let live = Arc::new(AtomicUsize::new(0));
        let pending_batch = Arc::new(Mutex::new(Vec::<ScannedProxyResult>::new()));

        // Progress & batch flusher every 220ms
        let flusher_cancel = Arc::new(AtomicBool::new(false));
        let f_cancel = Arc::clone(&flusher_cancel);
        let f_app = app.clone();
        let f_scan_id = task_scan_id.clone();
        let f_checked = Arc::clone(&checked);
        let f_live = Arc::clone(&live);
        let f_batch = Arc::clone(&pending_batch);
        let f_real_ip = task_real_ip.clone();
        let flusher = tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_millis(220));
            loop {
                interval.tick().await;
                let items: Vec<ScannedProxyResult> = {
                    if let Ok(mut guard) = f_batch.lock() {
                        std::mem::take(&mut *guard)
                    } else {
                        Vec::new()
                    }
                };
                if !items.is_empty() {
                    let _ = f_app.emit(
                        EVENT_SCAN_BATCH,
                        ProxyScanBatchPayload {
                            scan_id: f_scan_id.clone(),
                            items,
                        },
                    );
                }

                let c = f_checked.load(Ordering::Relaxed);
                let l = f_live.load(Ordering::Relaxed);
                let elapsed = started.elapsed().as_secs_f64().max(0.1);
                let speed = c as f64 / elapsed;
                let eta = if speed > 0.1 && total > c {
                    ((total - c) as f64 / speed).ceil() as u64
                } else {
                    0
                };
                let _ = f_app.emit(
                    EVENT_SCAN_PROGRESS,
                    ProxyScanProgressPayload {
                        scan_id: f_scan_id.clone(),
                        total,
                        checked: c,
                        live: l,
                        dead: c.saturating_sub(l),
                        speed_per_sec: (speed * 10.0).round() / 10.0,
                        eta_sec: eta,
                        real_ip: f_real_ip.clone(),
                    },
                );

                if f_cancel.load(Ordering::Relaxed) {
                    break;
                }
            }
        });

        let mut handles = Vec::with_capacity(proxies.len());
        let shared_workers = Arc::new(worker_urls);
        let shared_real_ip = Arc::new(task_real_ip.clone());
        let shared_mode = Arc::new(mode);

        for proxy in proxies {
            if cancel_flag.load(Ordering::Relaxed) {
                break;
            }
            let Ok(permit) = Arc::clone(&sem).acquire_owned().await else {
                break;
            };
            if cancel_flag.load(Ordering::Relaxed) {
                drop(permit);
                break;
            }

            let c_flag = Arc::clone(&cancel_flag);
            let workers = Arc::clone(&shared_workers);
            let rip = Arc::clone(&shared_real_ip);
            let m = Arc::clone(&shared_mode);
            let checked_c = Arc::clone(&checked);
            let live_c = Arc::clone(&live);
            let batch_c = Arc::clone(&pending_batch);

            handles.push(tokio::spawn(async move {
                let _permit = permit;
                if c_flag.load(Ordering::Relaxed) {
                    return;
                }
                let result = check_one_proxy(proxy, &m, &workers, &rip, timeout).await;
                checked_c.fetch_add(1, Ordering::Relaxed);
                if let Some(res) = result {
                    live_c.fetch_add(1, Ordering::Relaxed);
                    if let Ok(mut guard) = batch_c.lock() {
                        guard.push(res);
                    }
                }
            }));
        }

        for h in handles {
            let _ = h.await;
        }

        flusher_cancel.store(true, Ordering::Relaxed);
        let _ = flusher.await;

        // Flush any final remaining items
        let final_items: Vec<ScannedProxyResult> = {
            if let Ok(mut guard) = pending_batch.lock() {
                std::mem::take(&mut *guard)
            } else {
                Vec::new()
            }
        };
        if !final_items.is_empty() {
            let _ = app.emit(
                EVENT_SCAN_BATCH,
                ProxyScanBatchPayload {
                    scan_id: task_scan_id.clone(),
                    items: final_items,
                },
            );
        }

        let final_checked = checked.load(Ordering::Relaxed);
        let final_live = live.load(Ordering::Relaxed);
        let cancelled = cancel_flag.load(Ordering::Relaxed);
        let _ = app.emit(
            EVENT_SCAN_DONE,
            ProxyScanDonePayload {
                scan_id: task_scan_id.clone(),
                total,
                checked: final_checked,
                live: final_live,
                cancelled,
                elapsed_ms: started.elapsed().as_millis() as u64,
                real_ip: task_real_ip,
            },
        );

        if let Ok(mut active) = ACTIVE_SCANS.lock() {
            active.remove(&task_scan_id);
        }
    });

    Ok(ProxyScanStartedInfo {
        scan_id,
        total_queued: total,
        real_ip,
    })
}

pub fn stop_scan(scan_id: &str) -> bool {
    if let Ok(active) = ACTIVE_SCANS.lock() {
        if let Some(flag) = active.get(scan_id) {
            flag.store(true, Ordering::Relaxed);
            return true;
        }
    }
    false
}

/// Kiểm tra sâu 1 proxy đơn lẻ + tự làm giàu GeoIP (City, Region, ASN, ISP, Timezone, Coordinates)
/// qua ipwho.is nếu thông tin từ CF Trace chưa có đầy đủ.
pub async fn check_single_proxy_deep(
    raw_proxy: String,
    mode: String,
    worker_urls: Vec<String>,
    timeout_ms: u64,
) -> Result<ScannedProxyResult, String> {
    let parsed = parse_proxy_input_lines(&raw_proxy, &HashMap::new());
    let first = parsed
        .into_iter()
        .next()
        .ok_or_else(|| "Định dạng proxy không hợp lệ.".to_string())?;
    let timeout = Duration::from_millis(timeout_ms.clamp(1000, 15_000));
    let real_ip = detect_real_public_ip(&worker_urls).await;

    let mut res = check_one_proxy(first, &mode, &worker_urls, &real_ip, timeout)
        .await
        .ok_or_else(|| "Proxy không phản hồi hoặc không vượt qua kiểm tra kết nối.".to_string())?;

    // Enrich GeoIP details via ipwho.is if city/org/asn are empty
    if res.city.is_empty() || res.org.is_empty() || res.asn.is_none() {
        if let Ok(client) = reqwest::Client::builder()
            .timeout(Duration::from_secs(4))
            .build()
        {
            let geo_url = format!("https://ipwho.is/{}", res.exit_ip);
            if let Ok(resp) = client.get(&geo_url).send().await {
                if let Ok(v) = resp.json::<serde_json::Value>().await {
                    if v.get("success").and_then(|b| b.as_bool()) == Some(true) {
                        if res.country.is_empty() {
                            if let Some(cc) = v.get("country_code").and_then(|s| s.as_str()) {
                                res.country = normalize_country_code(cc);
                            }
                        }
                        if res.country_name.is_empty() {
                            if let Some(cn) = v.get("country").and_then(|s| s.as_str()) {
                                res.country_name = cn.to_string();
                            }
                        }
                        if res.city.is_empty() {
                            if let Some(c) = v.get("city").and_then(|s| s.as_str()) {
                                res.city = c.to_string();
                            }
                        }
                        if res.region.is_empty() {
                            if let Some(r) = v.get("region").and_then(|s| s.as_str()) {
                                res.region = r.to_string();
                            }
                        }
                        if res.continent.is_empty() {
                            if let Some(c) = v.get("continent").and_then(|s| s.as_str()) {
                                res.continent = c.to_string();
                            }
                        }
                        if res.timezone.is_empty() {
                            if let Some(tz) = v
                                .get("timezone")
                                .and_then(|t| t.get("id"))
                                .and_then(|s| s.as_str())
                            {
                                res.timezone = tz.to_string();
                            }
                        }
                        if res.latitude.is_none() {
                            res.latitude = json_val_to_string(v.get("latitude").cloned());
                        }
                        if res.longitude.is_none() {
                            res.longitude = json_val_to_string(v.get("longitude").cloned());
                        }
                        if let Some(conn) = v.get("connection") {
                            if res.asn.is_none() {
                                res.asn = json_val_to_string(conn.get("asn").cloned());
                            }
                            if res.org.is_empty() {
                                if let Some(org) = conn
                                    .get("org")
                                    .or_else(|| conn.get("isp"))
                                    .and_then(|s| s.as_str())
                                {
                                    res.org = clean_org(org);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    Ok(res)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FreeProxyHarvestResult {
    pub raw_list: String,
    pub total_fetched: usize,
    pub sources_succeeded: usize,
}

pub async fn harvest_free_proxies(
    mode: &str,
    max_count: usize,
) -> Result<FreeProxyHarvestResult, String> {
    use rand::seq::SliceRandom;

    let target_count = max_count.clamp(100, 2000);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent(random_user_agent())
        .build()
        .map_err(|e| format!("Lỗi khởi tạo HTTP client: {e}"))?;

    let mut feeds: Vec<(&'static str, &'static str, bool)> = Vec::new();
    let want_http = mode != "socks5";
    let want_socks5 = mode != "http";

    if want_http {
        feeds.push((
            "http",
            "https://api.proxyscrape.com/v2/?request=displayproxies&protocol=http&timeout=7000&country=all&ssl=all&anonymity=all",
            false,
        ));
        feeds.push((
            "http",
            "https://proxylist.geonode.com/api/proxy-list?limit=250&page=1&sort_by=lastChecked&sort_type=desc&protocols=http%2Chttps",
            true,
        ));
        feeds.push((
            "http",
            "https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/http.txt",
            false,
        ));
        feeds.push((
            "http",
            "https://raw.githubusercontent.com/monosans/proxy-list/main/proxies/http.txt",
            false,
        ));
    }
    if want_socks5 {
        feeds.push((
            "socks5",
            "https://api.proxyscrape.com/v2/?request=displayproxies&protocol=socks5&timeout=7000&country=all",
            false,
        ));
        feeds.push((
            "socks5",
            "https://proxylist.geonode.com/api/proxy-list?limit=200&page=1&sort_by=lastChecked&sort_type=desc&protocols=socks5",
            true,
        ));
        feeds.push((
            "socks5",
            "https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/socks5.txt",
            false,
        ));
        feeds.push((
            "socks5",
            "https://raw.githubusercontent.com/monosans/proxy-list/main/proxies/socks5.txt",
            false,
        ));
    }

    let mut handles = Vec::new();
    for (proto, url, is_geonode_json) in feeds {
        let c = client.clone();
        handles.push(tokio::spawn(async move {
            let Ok(resp) = c.get(url).send().await else {
                return (false, Vec::<String>::new());
            };
            if !resp.status().is_success() {
                return (false, Vec::new());
            }
            let Ok(body) = resp.text().await else {
                return (false, Vec::new());
            };
            let mut out = Vec::new();
            if is_geonode_json {
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(&body) {
                    if let Some(arr) = val.get("data").and_then(|v| v.as_array()) {
                        for item in arr {
                            let ip = item.get("ip").and_then(|v| v.as_str()).unwrap_or("");
                            let port = item
                                .get("port")
                                .and_then(|v| v.as_str().map(|s| s.to_string()).or_else(|| v.as_u64().map(|n| n.to_string())))
                                .unwrap_or_default();
                            if is_valid_public_ip(ip) && port.parse::<u16>().is_ok() {
                                out.push(format!("{proto}://{ip}:{port}"));
                            }
                        }
                    }
                }
            } else {
                for line in body.lines() {
                    let trimmed = line.trim();
                    let stripped = trimmed
                        .strip_prefix("http://")
                        .or_else(|| trimmed.strip_prefix("https://"))
                        .or_else(|| trimmed.strip_prefix("socks5://"))
                        .unwrap_or(trimmed);
                    if let Some((ip, port_str)) = stripped.split_once(':') {
                        let ip = ip.trim();
                        let port_clean = port_str
                            .split(|c: char| !c.is_ascii_digit())
                            .next()
                            .unwrap_or("");
                        if is_valid_public_ip(ip) && port_clean.parse::<u16>().is_ok() {
                            out.push(format!("{proto}://{ip}:{port_clean}"));
                        }
                    }
                }
            }
            (!out.is_empty(), out)
        }));
    }

    let mut seen = HashSet::new();
    let mut unique: Vec<String> = Vec::new();
    let mut sources_succeeded = 0usize;

    for h in handles {
        if let Ok((ok, list)) = h.await {
            if ok {
                sources_succeeded += 1;
            }
            for item in list {
                if seen.insert(item.clone()) {
                    unique.push(item);
                }
            }
        }
    }

    if unique.is_empty() {
        return Err(
            "Không tải được danh sách proxy miễn phí từ các nguồn công khai. Hãy kiểm tra kết nối mạng và thử lại."
                .to_string(),
        );
    }

    {
        let mut rng = rand::thread_rng();
        unique.shuffle(&mut rng);
    }
    if unique.len() > target_count {
        unique.truncate(target_count);
    }

    let total_fetched = unique.len();
    Ok(FreeProxyHarvestResult {
        raw_list: unique.join("\n"),
        total_fetched,
        sources_succeeded,
    })
}

pub async fn fetch_remote_proxy_list(url: &str) -> Result<String, String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return Err("URL danh sách proxy phải bắt đầu bằng http:// hoặc https://".to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent(random_user_agent())
        .build()
        .map_err(|e| format!("Lỗi khởi tạo HTTP client: {e}"))?;
    let resp = client
        .get(trimmed)
        .send()
        .await
        .map_err(|e| format!("Không thể tải danh sách từ URL: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Máy chủ trả về HTTP {}", resp.status().as_u16()));
    }
    resp.text()
        .await
        .map_err(|e| format!("Lỗi đọc nội dung danh sách: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_mixed_emilia_csv_and_proxy_urls_with_exclude_limits() {
        let input = r#"
# comment
1.1.1.1,443,SG,Cloudflare Inc
8.8.8.8,443,US,Google LLC
9.9.9.9,443,US,Quad9
127.0.0.1,8080,VN,LoopbackShouldSkip
192.168.1.1,8080,VN,PrivateShouldSkip
socks5://user:pass@45.77.12.34:1080
http://104.21.10.5:8080
1.1.1.1,443,SG,DuplicateShouldSkip
"#;
        let rules = parse_exclude_rules("CN,0\nUS,1");
        let parsed = parse_proxy_input_lines(input, &rules);
        assert_eq!(parsed.len(), 4);
        assert_eq!(parsed[0].ip, "1.1.1.1");
        assert_eq!(parsed[0].country_hint, "SG");
        assert_eq!(parsed[1].ip, "8.8.8.8");
        assert_eq!(parsed[2].scheme.as_deref(), Some("socks5"));
        assert_eq!(parsed[2].username.as_deref(), Some("user"));
        assert_eq!(parsed[3].scheme.as_deref(), Some("http"));
    }

    #[test]
    fn rejects_private_and_loopback_ips() {
        assert!(!is_valid_public_ip("127.0.0.1"));
        assert!(!is_valid_public_ip("10.0.0.1"));
        assert!(!is_valid_public_ip("192.168.0.5"));
        assert!(is_valid_public_ip("1.1.1.1"));
    }
}
