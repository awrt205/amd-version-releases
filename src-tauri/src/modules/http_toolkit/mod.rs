//! AMD+ HTTP ToolKit V2.0.0 — 100% Nhúng Nội Bộ trong AMD+.exe (Zero External Server).
//!
//! Kiến trúc 2 lớp kết hợp:
//! - Lớp 1: Antigravity Native Tap — Loopback Ingest Server (`127.0.0.1:47829`) nhận trực tiếp
//!   lưu lượng HTTP/HTTPS/Connect-RPC/SSE từ `amd-antigravity-runtime` qua `http-toolkit-bridge.json`.
//! - Lớp 2: Embedded Rust HTTP/HTTPS Proxy (`127.0.0.1:18080`) kèm Local Root CA (`rcgen` +
//!   `CurrentUser\Root` 1 chạm) và Smart Pinning Guard (tự động chuyển Passthrough nếu host bật TLS Pinning).

use axum::{
    extract::{DefaultBodyLimit, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
    Json, Router,
};
use chrono::{DateTime, Local, Utc};
use rcgen::{
    BasicConstraints, Certificate, CertificateParams, DnType, ExtendedKeyUsagePurpose, IsCa,
    KeyPair, KeyUsagePurpose, SanType, SerialNumber,
};
use rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer, ServerName};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::fs;
use std::io::Read as _;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU16, AtomicU64, Ordering};
use std::sync::{Arc, OnceLock, RwLock};
use std::time::{Duration, Instant};
use tauri::Emitter;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::oneshot;
use tokio_rustls::{TlsAcceptor, TlsConnector};

const DEFAULT_INGEST_PORT: u16 = 47829;
const DEFAULT_PROXY_PORT: u16 = 18080;
const MAX_RING_ENTRIES: usize = 2000;
const MAX_RING_TOTAL_BYTES: usize = 32 * 1024 * 1024; // 32 MiB cap
const MAX_BODY_CAPTURE_BYTES: usize = 256 * 1024;
const CA_COMMON_NAME: &str = "AMD+ Local HTTP ToolKit CA";
const CA_ORG_NAME: &str = "AMD+ Engine V2.0.0";
const BRIDGE_FILENAME: &str = "http-toolkit-bridge.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpCapturedEntry {
    pub id: String,
    pub source: String,
    pub started_at_ms: i64,
    #[serde(default)]
    pub ttfb_ms: u64,
    #[serde(default)]
    pub duration_ms: u64,
    pub method: String,
    pub protocol: String,
    pub url: String,
    #[serde(default)]
    pub host: String,
    #[serde(default)]
    pub path: String,
    #[serde(default)]
    pub rpc_method: String,
    #[serde(default)]
    pub status_code: u16,
    #[serde(default)]
    pub status_text: String,
    #[serde(default)]
    pub ok: bool,
    #[serde(default)]
    pub error_message: String,
    #[serde(default)]
    pub request_headers: BTreeMap<String, String>,
    #[serde(default)]
    pub response_headers: BTreeMap<String, String>,
    #[serde(default)]
    pub request_body_preview: String,
    #[serde(default)]
    pub response_body_preview: String,
    #[serde(default)]
    pub request_bytes: u64,
    #[serde(default)]
    pub response_bytes: u64,
    #[serde(default)]
    pub is_streaming: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpEntrySummary {
    pub id: String,
    pub source: String,
    pub started_at_ms: i64,
    pub ttfb_ms: u64,
    pub duration_ms: u64,
    pub method: String,
    pub protocol: String,
    pub url: String,
    pub host: String,
    pub path: String,
    pub rpc_method: String,
    pub status_code: u16,
    pub status_text: String,
    pub ok: bool,
    pub error_message: String,
    pub request_bytes: u64,
    pub response_bytes: u64,
    pub is_streaming: bool,
    pub content_type: String,
}

impl HttpEntrySummary {
    fn from_entry(e: &HttpCapturedEntry) -> Self {
        let content_type = e
            .response_headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case("content-type"))
            .map(|(_, v)| v.split(';').next().unwrap_or(v).trim().to_string())
            .unwrap_or_default();
        Self {
            id: e.id.clone(),
            source: e.source.clone(),
            started_at_ms: e.started_at_ms,
            ttfb_ms: e.ttfb_ms,
            duration_ms: e.duration_ms,
            method: e.method.clone(),
            protocol: e.protocol.clone(),
            url: e.url.clone(),
            host: e.host.clone(),
            path: e.path.clone(),
            rpc_method: e.rpc_method.clone(),
            status_code: e.status_code,
            status_text: e.status_text.clone(),
            ok: e.ok,
            error_message: e.error_message.clone(),
            request_bytes: e.request_bytes,
            response_bytes: e.response_bytes,
            is_streaming: e.is_streaming,
            content_type,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpToolkitStatus {
    pub tap_enabled: bool,
    pub ingest_url: String,
    pub ingest_running: bool,
    pub bridge_path: String,
    pub proxy_enabled: bool,
    pub proxy_running: bool,
    pub proxy_port: u16,
    pub proxy_address: String,
    pub deep_mitm: bool,
    pub ca_installed: bool,
    pub ca_cert_path: String,
    pub ca_subject: String,
    pub bypassed_hosts: Vec<String>,
    pub total_captured: usize,
    pub last_event_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpToolkitStats {
    pub total_requests: usize,
    pub ok_count: usize,
    pub warn_count: usize,
    pub error_count: usize,
    pub streaming_count: usize,
    pub success_rate: f64,
    pub avg_latency_ms: f64,
    pub p95_latency_ms: u64,
    pub avg_ttfb_ms: f64,
    pub total_req_bytes: u64,
    pub total_res_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpTimeBucket {
    pub label: String,
    pub ok_count: u64,
    pub warn_count: u64,
    pub error_count: u64,
    pub avg_latency_ms: f64,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpEndpointMetric {
    pub endpoint: String,
    pub host: String,
    pub protocol: String,
    pub count: u64,
    pub ok_count: u64,
    pub error_count: u64,
    pub avg_latency_ms: f64,
    pub p95_latency_ms: u64,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpToolkitQueryFilter {
    pub search: Option<String>,
    pub method: Option<String>,
    pub status_filter: Option<String>,
    pub source_filter: Option<String>,
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpToolkitQueryResponse {
    pub status: HttpToolkitStatus,
    pub stats: HttpToolkitStats,
    pub time_series: Vec<HttpTimeBucket>,
    pub top_endpoints: Vec<HttpEndpointMetric>,
    pub entries: Vec<HttpEntrySummary>,
    pub total_matched: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpEntryDetailResponse {
    pub entry: HttpCapturedEntry,
    pub curl_masked: String,
    pub curl_raw: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpCaActionResult {
    pub ok: bool,
    pub ca_installed: bool,
    pub ca_cert_path: String,
    pub message: String,
}

#[derive(Debug, Deserialize)]
struct IngestPayload {
    #[serde(default)]
    events: Vec<HttpCapturedEntry>,
}

#[derive(Debug, Serialize, Deserialize)]
struct CaMeta {
    serial_bytes: Vec<u8>,
    not_before_unix: i64,
    not_after_unix: i64,
    common_name: String,
    org_name: String,
}

struct CaBundle {
    cert_path: PathBuf,
    ca_cert: Certificate,
    ca_key: KeyPair,
    leaf_cache: RwLock<HashMap<String, Arc<rustls::ServerConfig>>>,
}

impl CaBundle {
    fn load_or_create() -> Result<Self, String> {
        let dir = http_toolkit_data_dir()?;
        fs::create_dir_all(&dir)
            .map_err(|e| format!("Không tạo được thư mục dữ liệu HTTP ToolKit: {e}"))?;
        let cert_path = dir.join("amd-root-ca.crt");
        let key_path = dir.join("amd-root-ca.key");
        let meta_path = dir.join("amd-root-ca.meta.json");

        if cert_path.exists() && key_path.exists() && meta_path.exists() {
            if let (Ok(key_pem), Ok(meta_str)) =
                (fs::read_to_string(&key_path), fs::read_to_string(&meta_path))
            {
                if let (Ok(ca_key), Ok(meta)) = (
                    KeyPair::from_pem(&key_pem),
                    serde_json::from_str::<CaMeta>(&meta_str),
                ) {
                    if let Ok(ca_cert) = build_ca_cert_from_meta(&meta, &ca_key) {
                        return Ok(Self {
                            cert_path,
                            ca_cert,
                            ca_key,
                            leaf_cache: RwLock::new(HashMap::new()),
                        });
                    }
                }
            }
        }

        // Tạo mới Root CA cục bộ bền vững
        let ca_key = KeyPair::generate()
            .map_err(|e| format!("Không thể sinh khóa riêng Root CA: {e}"))?;
        let mut serial = [0u8; 16];
        for b in &mut serial {
            *b = rand::random::<u8>();
        }
        serial[0] &= 0x7F; // Positive ASN.1 integer
        serial[0] |= 0x01;

        let now = Utc::now().timestamp();
        let meta = CaMeta {
            serial_bytes: serial.to_vec(),
            not_before_unix: now - 86_400,
            not_after_unix: now + 86_400 * 365 * 5,
            common_name: CA_COMMON_NAME.to_string(),
            org_name: CA_ORG_NAME.to_string(),
        };
        let ca_cert = build_ca_cert_from_meta(&meta, &ca_key)?;
        let cert_pem = ca_cert.pem();
        let key_pem = ca_key.serialize_pem();
        let meta_json = serde_json::to_string_pretty(&meta)
            .map_err(|e| format!("Không serialize được CA metadata: {e}"))?;

        fs::write(&cert_path, cert_pem.as_bytes())
            .map_err(|e| format!("Không ghi được tệp chứng chỉ CA: {e}"))?;
        fs::write(&key_path, key_pem.as_bytes())
            .map_err(|e| format!("Không ghi được tệp khóa riêng CA: {e}"))?;
        let _ = fs::write(&meta_path, meta_json.as_bytes());

        Ok(Self {
            cert_path,
            ca_cert,
            ca_key,
            leaf_cache: RwLock::new(HashMap::new()),
        })
    }

    fn server_config_for_host(&self, host: &str) -> Result<Arc<rustls::ServerConfig>, String> {
        let normalized = host.trim().to_ascii_lowercase();
        if let Ok(guard) = self.leaf_cache.read() {
            if let Some(cfg) = guard.get(&normalized) {
                return Ok(cfg.clone());
            }
        }

        let mut params = CertificateParams::default();
        params
            .distinguished_name
            .push(DnType::CommonName, normalized.clone());
        params
            .distinguished_name
            .push(DnType::OrganizationName, CA_ORG_NAME);
        params.is_ca = IsCa::NoCa;
        params.key_usages = vec![
            KeyUsagePurpose::DigitalSignature,
            KeyUsagePurpose::KeyEncipherment,
        ];
        params.extended_key_usages = vec![ExtendedKeyUsagePurpose::ServerAuth];

        if let Ok(ip) = normalized.parse::<std::net::IpAddr>() {
            params.subject_alt_names.push(SanType::IpAddress(ip));
        } else if let Ok(ia5) = normalized.clone().try_into() {
            params.subject_alt_names.push(SanType::DnsName(ia5));
        }

        let leaf_key = KeyPair::generate()
            .map_err(|e| format!("Không tạo được leaf key cho {normalized}: {e}"))?;
        let leaf_cert = params
            .signed_by(&leaf_key, &self.ca_cert, &self.ca_key)
            .map_err(|e| format!("Không ký được chứng chỉ cho {normalized}: {e}"))?;

        let cert_chain = vec![
            CertificateDer::from(leaf_cert.der().to_vec()),
            CertificateDer::from(self.ca_cert.der().to_vec()),
        ];
        let key_der = PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(leaf_key.serialize_der()));

        let mut cfg = rustls::ServerConfig::builder()
            .with_no_client_auth()
            .with_single_cert(cert_chain, key_der)
            .map_err(|e| format!("Lỗi cấu hình rustls ServerConfig cho {normalized}: {e}"))?;
        cfg.alpn_protocols = vec![b"http/1.1".to_vec()];
        let arc_cfg = Arc::new(cfg);

        if let Ok(mut guard) = self.leaf_cache.write() {
            if guard.len() > 256 {
                guard.clear();
            }
            guard.insert(normalized, arc_cfg.clone());
        }
        Ok(arc_cfg)
    }
}

fn build_ca_cert_from_meta(meta: &CaMeta, ca_key: &KeyPair) -> Result<Certificate, String> {
    let mut params = CertificateParams::default();
    params.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    params.key_usages = vec![
        KeyUsagePurpose::KeyCertSign,
        KeyUsagePurpose::CrlSign,
        KeyUsagePurpose::DigitalSignature,
    ];
    params
        .distinguished_name
        .push(DnType::CommonName, meta.common_name.clone());
    params
        .distinguished_name
        .push(DnType::OrganizationName, meta.org_name.clone());
    params.serial_number = Some(SerialNumber::from_slice(&meta.serial_bytes));
    if let Some(nb) = DateTime::from_timestamp(meta.not_before_unix, 0) {
        params.not_before = std::time::SystemTime::from(nb).into();
    }
    if let Some(na) = DateTime::from_timestamp(meta.not_after_unix, 0) {
        params.not_after = std::time::SystemTime::from(na).into();
    }
    params
        .self_signed(ca_key)
        .map_err(|e| format!("Không thể tự ký Root CA: {e}"))
}

fn http_toolkit_data_dir() -> Result<PathBuf, String> {
    let home = dirs::home_dir()
        .ok_or_else(|| "Không xác định được thư mục người dùng.".to_string())?;
    Ok(home.join(".amdpit").join("http_toolkit"))
}

fn bettergravity_bridge_path() -> PathBuf {
    if let Some(cfg) = dirs::config_dir() {
        return cfg.join("BetterGravity").join(BRIDGE_FILENAME);
    }
    if let Some(home) = dirs::home_dir() {
        return home.join("BetterGravity").join(BRIDGE_FILENAME);
    }
    PathBuf::from(BRIDGE_FILENAME)
}

fn random_hex_token() -> String {
    let mut bytes = [0u8; 24];
    for b in &mut bytes {
        *b = rand::random::<u8>();
    }
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub struct HttpToolkitManager {
    entries: RwLock<VecDeque<HttpCapturedEntry>>,
    ring_bytes: AtomicU64,
    tap_enabled: AtomicBool,
    ingest_running: AtomicBool,
    ingest_port: AtomicU16,
    ingest_token: String,
    proxy_enabled: AtomicBool,
    proxy_running: AtomicBool,
    proxy_port: AtomicU16,
    deep_mitm: AtomicBool,
    last_event_at_ms: AtomicI64,
    last_emit_ms: AtomicI64,
    seq_counter: AtomicU64,
    bypassed_hosts: RwLock<HashSet<String>>,
    proxy_shutdown: RwLock<Option<oneshot::Sender<()>>>,
    ca_bundle: OnceLock<Result<Arc<CaBundle>, String>>,
    tls_connector: OnceLock<TlsConnector>,
    ca_installed_cache: RwLock<Option<(Instant, bool)>>,
}

static MANAGER: OnceLock<Arc<HttpToolkitManager>> = OnceLock::new();

pub fn manager() -> Arc<HttpToolkitManager> {
    MANAGER
        .get_or_init(|| {
            Arc::new(HttpToolkitManager {
                entries: RwLock::new(VecDeque::with_capacity(MAX_RING_ENTRIES)),
                ring_bytes: AtomicU64::new(0),
                tap_enabled: AtomicBool::new(false),
                ingest_running: AtomicBool::new(false),
                ingest_port: AtomicU16::new(DEFAULT_INGEST_PORT),
                ingest_token: random_hex_token(),
                proxy_enabled: AtomicBool::new(false),
                proxy_running: AtomicBool::new(false),
                proxy_port: AtomicU16::new(DEFAULT_PROXY_PORT),
                deep_mitm: AtomicBool::new(false),
                last_event_at_ms: AtomicI64::new(0),
                last_emit_ms: AtomicI64::new(0),
                seq_counter: AtomicU64::new(1),
                bypassed_hosts: RwLock::new(HashSet::new()),
                proxy_shutdown: RwLock::new(None),
                ca_bundle: OnceLock::new(),
                tls_connector: OnceLock::new(),
                ca_installed_cache: RwLock::new(None),
            })
        })
        .clone()
}

impl HttpToolkitManager {
    fn get_ca_bundle(&self) -> Result<Arc<CaBundle>, String> {
        self.ca_bundle
            .get_or_init(|| CaBundle::load_or_create().map(Arc::new))
            .clone()
    }

    fn get_tls_connector(&self) -> TlsConnector {
        self.tls_connector
            .get_or_init(|| {
                let mut root_store = rustls::RootCertStore::empty();
                let cert_res = rustls_native_certs::load_native_certs();
                for cert in cert_res.certs {
                    let _ = root_store.add(cert);
                }
                let mut config = rustls::ClientConfig::builder()
                    .with_root_certificates(root_store)
                    .with_no_client_auth();
                config.alpn_protocols = vec![b"http/1.1".to_vec()];
                TlsConnector::from(Arc::new(config))
            })
            .clone()
    }

    pub fn ingest_url(&self) -> String {
        format!(
            "http://127.0.0.1:{}/ingest",
            self.ingest_port.load(Ordering::Relaxed)
        )
    }

    fn estimated_entry_bytes(entry: &HttpCapturedEntry) -> u64 {
        let headers_bytes: usize = entry
            .request_headers
            .iter()
            .chain(entry.response_headers.iter())
            .map(|(k, v)| k.len() + v.len() + 16)
            .sum();
        (entry.url.len()
            + entry.host.len()
            + entry.path.len()
            + entry.rpc_method.len()
            + entry.error_message.len()
            + entry.request_body_preview.len()
            + entry.response_body_preview.len()
            + headers_bytes
            + 256) as u64
    }

    pub fn push_entries(&self, incoming: Vec<HttpCapturedEntry>) {
        if incoming.is_empty() {
            return;
        }
        let now_ms = Utc::now().timestamp_millis();
        if let Ok(mut guard) = self.entries.write() {
            let mut total_bytes = self.ring_bytes.load(Ordering::Relaxed);
            for mut entry in incoming {
                if entry.id.trim().is_empty() {
                    let seq = self.seq_counter.fetch_add(1, Ordering::Relaxed);
                    entry.id = format!("ht-{now_ms}-{seq}");
                }
                if entry.started_at_ms <= 0 {
                    entry.started_at_ms = now_ms;
                }
                let entry_bytes = Self::estimated_entry_bytes(&entry);
                while guard.len() >= MAX_RING_ENTRIES
                    || (!guard.is_empty()
                        && total_bytes.saturating_add(entry_bytes) > MAX_RING_TOTAL_BYTES as u64)
                {
                    if let Some(evicted) = guard.pop_front() {
                        total_bytes =
                            total_bytes.saturating_sub(Self::estimated_entry_bytes(&evicted));
                    } else {
                        break;
                    }
                }
                total_bytes = total_bytes.saturating_add(entry_bytes);
                guard.push_back(entry);
            }
            self.ring_bytes.store(total_bytes, Ordering::Relaxed);
        }
        self.last_event_at_ms.store(now_ms, Ordering::Relaxed);

        // Debounce emit sự kiện về frontend (tối đa 4 lần/giây)
        let prev = self.last_emit_ms.load(Ordering::Relaxed);
        if now_ms - prev >= 250 {
            self.last_emit_ms.store(now_ms, Ordering::Relaxed);
            if let Some(app) = crate::get_app_handle() {
                let _ = app.emit(
                    "http-toolkit:update",
                    json!({
                        "lastEventAtMs": now_ms,
                        "totalCaptured": self.entries.read().map(|g| g.len()).unwrap_or(0),
                    }),
                );
            }
        }
    }

    pub fn write_bridge_file(&self, enabled: bool) -> Result<PathBuf, String> {
        let path = bettergravity_bridge_path();
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let payload = json!({
            "enabled": enabled,
            "ingestUrl": self.ingest_url(),
            "token": self.ingest_token,
            "updatedAtMs": Utc::now().timestamp_millis(),
        });
        let raw = serde_json::to_string_pretty(&payload)
            .map_err(|e| format!("Lỗi serialize bridge config: {e}"))?;
        let tmp = path.with_extension("json.tmp");
        if fs::write(&tmp, raw.as_bytes()).is_ok() {
            if fs::rename(&tmp, &path).is_ok() {
                return Ok(path);
            }
            let _ = fs::remove_file(&tmp);
        }
        fs::write(&path, raw.as_bytes())
            .map_err(|e| format!("Không ghi được tệp cầu nối Antigravity Native Tap: {e}"))?;
        Ok(path)
    }

    pub async fn ensure_ingest_server(self: &Arc<Self>) -> Result<(), String> {
        if self.ingest_running.load(Ordering::SeqCst) {
            return Ok(());
        }
        let mut bound_listener: Option<(TcpListener, u16)> = None;
        for port in DEFAULT_INGEST_PORT..=(DEFAULT_INGEST_PORT + 20) {
            let addr = SocketAddr::from(([127, 0, 0, 1], port));
            if let Ok(listener) = TcpListener::bind(addr).await {
                bound_listener = Some((listener, port));
                break;
            }
        }
        let (listener, port) = bound_listener.ok_or_else(|| {
            "Không thể mở cổng Loopback Ingest Server (47829-47849).".to_string()
        })?;
        self.ingest_port.store(port, Ordering::SeqCst);
        self.ingest_running.store(true, Ordering::SeqCst);

        let state = self.clone();
        let router = Router::new()
            .route("/health", get(|| async { StatusCode::OK }))
            .route("/ingest", post(handle_ingest_post))
            .layer(DefaultBodyLimit::max(8 * 1024 * 1024))
            .with_state(state.clone());

        tokio::spawn(async move {
            if let Err(err) = axum::serve(listener, router).await {
                crate::modules::logger::log_warn(&format!(
                    "[HttpToolkit] Ingest server stopped: {err}"
                ));
            }
            state.ingest_running.store(false, Ordering::SeqCst);
        });
        Ok(())
    }

    pub async fn set_capture(
        self: &Arc<Self>,
        tap_enabled: bool,
        proxy_enabled: bool,
        deep_mitm: bool,
        proxy_port: Option<u16>,
    ) -> Result<HttpToolkitStatus, String> {
        self.deep_mitm.store(deep_mitm, Ordering::SeqCst);
        if deep_mitm {
            // Đảm bảo Root CA đã sẵn sàng sinh chứng chỉ leaf
            let _ = self.get_ca_bundle()?;
        }

        if tap_enabled {
            self.ensure_ingest_server().await?;
        }
        self.tap_enabled.store(tap_enabled, Ordering::SeqCst);
        let _ = self.write_bridge_file(tap_enabled)?;

        let desired_port = proxy_port.unwrap_or_else(|| self.proxy_port.load(Ordering::SeqCst));
        let current_port = self.proxy_port.load(Ordering::SeqCst);
        let currently_running = self.proxy_running.load(Ordering::SeqCst);

        if proxy_enabled {
            if !currently_running || desired_port != current_port {
                self.stop_proxy();
                self.start_proxy(desired_port).await?;
            }
            self.proxy_enabled.store(true, Ordering::SeqCst);
        } else {
            self.stop_proxy();
            self.proxy_enabled.store(false, Ordering::SeqCst);
        }

        Ok(self.get_status(false))
    }

    fn stop_proxy(&self) {
        if let Ok(mut guard) = self.proxy_shutdown.write() {
            if let Some(tx) = guard.take() {
                let _ = tx.send(());
            }
        }
        self.proxy_running.store(false, Ordering::SeqCst);
    }

    async fn start_proxy(self: &Arc<Self>, port: u16) -> Result<(), String> {
        let addr = SocketAddr::from(([127, 0, 0, 1], port));
        let listener = TcpListener::bind(addr)
            .await
            .map_err(|e| format!("Không thể mở cổng Rust HTTP/HTTPS Proxy 127.0.0.1:{port}: {e}"))?;

        let (tx, mut rx) = oneshot::channel::<()>();
        if let Ok(mut guard) = self.proxy_shutdown.write() {
            *guard = Some(tx);
        }
        self.proxy_port.store(port, Ordering::SeqCst);
        self.proxy_running.store(true, Ordering::SeqCst);

        let mgr = self.clone();
        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = &mut rx => {
                        break;
                    }
                    accepted = listener.accept() => {
                        match accepted {
                            Ok((stream, _peer)) => {
                                let mgr_conn = mgr.clone();
                                tokio::spawn(async move {
                                    let _ = handle_proxy_connection(mgr_conn, stream).await;
                                });
                            }
                            Err(_) => {
                                tokio::time::sleep(Duration::from_millis(50)).await;
                            }
                        }
                    }
                }
            }
            mgr.proxy_running.store(false, Ordering::SeqCst);
        });
        Ok(())
    }

    pub fn is_host_bypassed(&self, host: &str) -> bool {
        let key = host.trim().to_ascii_lowercase();
        self.bypassed_hosts
            .read()
            .map(|g| g.contains(&key))
            .unwrap_or(false)
    }

    pub fn mark_host_bypassed(&self, host: &str) {
        let key = host.trim().to_ascii_lowercase();
        if key.is_empty() {
            return;
        }
        if let Ok(mut g) = self.bypassed_hosts.write() {
            g.insert(key);
        }
    }

    pub fn clear_entries(&self) {
        if let Ok(mut g) = self.entries.write() {
            g.clear();
        }
        self.ring_bytes.store(0, Ordering::Relaxed);
        self.last_event_at_ms.store(0, Ordering::Relaxed);
    }

    pub fn check_ca_installed(&self, force_refresh: bool) -> bool {
        if !force_refresh {
            if let Ok(guard) = self.ca_installed_cache.read() {
                if let Some((at, val)) = *guard {
                    if at.elapsed() < Duration::from_secs(15) {
                        return val;
                    }
                }
            }
        }
        let installed = check_system_ca_installed();
        if let Ok(mut guard) = self.ca_installed_cache.write() {
            *guard = Some((Instant::now(), installed));
        }
        installed
    }

    pub fn ca_cert_path(&self) -> String {
        if let Ok(bundle) = self.get_ca_bundle() {
            return bundle.cert_path.to_string_lossy().to_string();
        }
        http_toolkit_data_dir()
            .map(|d| d.join("amd-root-ca.crt").to_string_lossy().to_string())
            .unwrap_or_default()
    }

    pub fn install_ca_cert(&self) -> Result<HttpCaActionResult, String> {
        let bundle = self.get_ca_bundle()?;
        let cert_path = bundle.cert_path.clone();
        let message = install_system_ca_cert(&cert_path)?;
        let installed = self.check_ca_installed(true);
        Ok(HttpCaActionResult {
            ok: installed,
            ca_installed: installed,
            ca_cert_path: cert_path.to_string_lossy().to_string(),
            message,
        })
    }

    pub fn uninstall_ca_cert(&self) -> Result<HttpCaActionResult, String> {
        let cert_path = self.ca_cert_path();
        let message = uninstall_system_ca_cert()?;
        let installed = self.check_ca_installed(true);
        Ok(HttpCaActionResult {
            ok: !installed,
            ca_installed: installed,
            ca_cert_path: cert_path,
            message,
        })
    }

    pub fn get_status(&self, force_ca_check: bool) -> HttpToolkitStatus {
        let proxy_port = self.proxy_port.load(Ordering::Relaxed);
        let bypassed: Vec<String> = self
            .bypassed_hosts
            .read()
            .map(|g| {
                let mut v: Vec<String> = g.iter().cloned().collect();
                v.sort();
                v
            })
            .unwrap_or_default();
        let total_captured = self.entries.read().map(|g| g.len()).unwrap_or(0);
        HttpToolkitStatus {
            tap_enabled: self.tap_enabled.load(Ordering::Relaxed),
            ingest_url: self.ingest_url(),
            ingest_running: self.ingest_running.load(Ordering::Relaxed),
            bridge_path: bettergravity_bridge_path().to_string_lossy().to_string(),
            proxy_enabled: self.proxy_enabled.load(Ordering::Relaxed),
            proxy_running: self.proxy_running.load(Ordering::Relaxed),
            proxy_port,
            proxy_address: format!("http://127.0.0.1:{proxy_port}"),
            deep_mitm: self.deep_mitm.load(Ordering::Relaxed),
            ca_installed: self.check_ca_installed(force_ca_check),
            ca_cert_path: self.ca_cert_path(),
            ca_subject: CA_COMMON_NAME.to_string(),
            bypassed_hosts: bypassed,
            total_captured,
            last_event_at_ms: self.last_event_at_ms.load(Ordering::Relaxed),
        }
    }

    pub fn query(&self, filter: &HttpToolkitQueryFilter) -> HttpToolkitQueryResponse {
        let snapshot: Vec<HttpCapturedEntry> = self
            .entries
            .read()
            .map(|g| g.iter().cloned().collect())
            .unwrap_or_default();

        let search_q = filter
            .search
            .as_deref()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());
        let method_q = filter
            .method
            .as_deref()
            .map(|s| s.trim().to_ascii_uppercase())
            .filter(|s| !s.is_empty() && s != "ALL");
        let status_q = filter
            .status_filter
            .as_deref()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty() && s != "all");
        let source_q = filter
            .source_filter
            .as_deref()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty() && s != "all");

        let mut filtered: Vec<&HttpCapturedEntry> = snapshot
            .iter()
            .filter(|e| {
                if let Some(ref src) = source_q {
                    if src == "rust_proxy" {
                        if !e.source.starts_with("rust_proxy") {
                            return false;
                        }
                    } else if e.source.to_ascii_lowercase() != *src {
                        return false;
                    }
                }
                if let Some(ref m) = method_q {
                    if m == "RPC" {
                        if e.protocol != "Connect-RPC" && e.rpc_method.is_empty() {
                            return false;
                        }
                    } else if m == "SSE" {
                        if e.protocol != "SSE" && !e.is_streaming {
                            return false;
                        }
                    } else if e.method.to_ascii_uppercase() != *m {
                        return false;
                    }
                }
                if let Some(ref sf) = status_q {
                    match sf.as_str() {
                        "ok" => {
                            if !e.ok {
                                return false;
                            }
                        }
                        "error" => {
                            if e.ok {
                                return false;
                            }
                        }
                        "slow" => {
                            if e.duration_ms < 1000 {
                                return false;
                            }
                        }
                        "streaming" => {
                            if !e.is_streaming {
                                return false;
                            }
                        }
                        _ => {}
                    }
                }
                if let Some(ref q) = search_q {
                    let hit = e.url.to_ascii_lowercase().contains(q)
                        || e.host.to_ascii_lowercase().contains(q)
                        || e.path.to_ascii_lowercase().contains(q)
                        || e.rpc_method.to_ascii_lowercase().contains(q)
                        || e.error_message.to_ascii_lowercase().contains(q)
                        || e.status_code.to_string().contains(q)
                        || e.method.to_ascii_lowercase().contains(q);
                    if !hit {
                        return false;
                    }
                }
                true
            })
            .collect();

        let stats = compute_stats(&filtered);
        let time_series = compute_time_series(&filtered);
        let top_endpoints = compute_top_endpoints(&filtered);

        let total_matched = filtered.len();
        filtered.reverse(); // Mới nhất lên đầu
        let limit = filter.limit.unwrap_or(250).clamp(1, MAX_RING_ENTRIES);
        let summaries: Vec<HttpEntrySummary> = filtered
            .into_iter()
            .take(limit)
            .map(HttpEntrySummary::from_entry)
            .collect();

        HttpToolkitQueryResponse {
            status: self.get_status(false),
            stats,
            time_series,
            top_endpoints,
            entries: summaries,
            total_matched,
        }
    }

    pub fn get_entry_detail(&self, id: &str) -> Result<HttpEntryDetailResponse, String> {
        let guard = self
            .entries
            .read()
            .map_err(|_| "Lỗi khóa đọc dữ liệu HTTP ToolKit".to_string())?;
        let entry = guard
            .iter()
            .rev()
            .find(|e| e.id == id)
            .cloned()
            .ok_or_else(|| format!("Không tìm thấy bản ghi `{id}` (có thể đã bị dọn khỏi bộ đệm)."))?;
        let curl_masked = build_curl_command(&entry, true);
        let curl_raw = build_curl_command(&entry, false);
        Ok(HttpEntryDetailResponse {
            entry,
            curl_masked,
            curl_raw,
        })
    }

    pub fn export_har(&self, save_path: &str) -> Result<String, String> {
        let snapshot: Vec<HttpCapturedEntry> = self
            .entries
            .read()
            .map(|g| g.iter().cloned().collect())
            .unwrap_or_default();
        let har = build_har_json(&snapshot);
        let pretty = serde_json::to_string_pretty(&har)
            .map_err(|e| format!("Lỗi tạo JSON HAR 1.2: {e}"))?;
        let path = PathBuf::from(save_path);
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        fs::write(&path, pretty.as_bytes())
            .map_err(|e| format!("Không ghi được tệp HAR `{save_path}`: {e}"))?;
        Ok(path.to_string_lossy().to_string())
    }

    pub fn shutdown_for_app_exit(&self) {
        self.tap_enabled.store(false, Ordering::SeqCst);
        let _ = self.write_bridge_file(false);
        self.stop_proxy();
    }
}

pub fn shutdown_for_app_exit() {
    if let Some(mgr) = MANAGER.get() {
        mgr.shutdown_for_app_exit();
    }
}

async fn handle_ingest_post(
    State(mgr): State<Arc<HttpToolkitManager>>,
    headers: HeaderMap,
    Json(payload): Json<IngestPayload>,
) -> StatusCode {
    let token_ok = headers
        .get("x-amd-toolkit-token")
        .and_then(|v| v.to_str().ok())
        .map(|t| t == mgr.ingest_token)
        .unwrap_or(false);
    if !token_ok {
        return StatusCode::UNAUTHORIZED;
    }
    if !mgr.tap_enabled.load(Ordering::Relaxed) {
        return StatusCode::ACCEPTED;
    }
    mgr.push_entries(payload.events);
    StatusCode::OK
}

// ============================================================================
// Thống kê, Chuỗi thời gian & Top Endpoints cho Đồ thị
// ============================================================================

fn classify_outcome(e: &HttpCapturedEntry) -> (bool, bool, bool) {
    if !e.ok || e.status_code == 0 || e.status_code >= 500 {
        (false, false, true)
    } else if e.status_code >= 300 {
        (false, true, false)
    } else {
        (true, false, false)
    }
}

fn compute_stats(items: &[&HttpCapturedEntry]) -> HttpToolkitStats {
    if items.is_empty() {
        return HttpToolkitStats {
            total_requests: 0,
            ok_count: 0,
            warn_count: 0,
            error_count: 0,
            streaming_count: 0,
            success_rate: 100.0,
            avg_latency_ms: 0.0,
            p95_latency_ms: 0,
            avg_ttfb_ms: 0.0,
            total_req_bytes: 0,
            total_res_bytes: 0,
        };
    }

    let mut ok_count = 0usize;
    let mut warn_count = 0usize;
    let mut error_count = 0usize;
    let mut streaming_count = 0usize;
    let mut sum_latency = 0u128;
    let mut sum_ttfb = 0u128;
    let mut ttfb_n = 0u128;
    let mut total_req_bytes = 0u64;
    let mut total_res_bytes = 0u64;
    let mut latencies: Vec<u64> = Vec::with_capacity(items.len());

    for e in items {
        let (is_ok, is_warn, is_err) = classify_outcome(e);
        if is_ok {
            ok_count += 1;
        } else if is_warn {
            warn_count += 1;
        } else if is_err {
            error_count += 1;
        }
        if e.is_streaming {
            streaming_count += 1;
        }
        sum_latency += e.duration_ms as u128;
        latencies.push(e.duration_ms);
        if e.ttfb_ms > 0 {
            sum_ttfb += e.ttfb_ms as u128;
            ttfb_n += 1;
        }
        total_req_bytes = total_req_bytes.saturating_add(e.request_bytes);
        total_res_bytes = total_res_bytes.saturating_add(e.response_bytes);
    }

    latencies.sort_unstable();
    let p95_idx = ((latencies.len() as f64) * 0.95).ceil() as usize;
    let p95_latency_ms = latencies
        .get(p95_idx.saturating_sub(1).min(latencies.len() - 1))
        .copied()
        .unwrap_or(0);

    let total = items.len();
    let success_rate = ((ok_count + warn_count) as f64 / total as f64) * 100.0;
    let avg_latency_ms = sum_latency as f64 / total as f64;
    let avg_ttfb_ms = if ttfb_n > 0 {
        sum_ttfb as f64 / ttfb_n as f64
    } else {
        0.0
    };

    HttpToolkitStats {
        total_requests: total,
        ok_count,
        warn_count,
        error_count,
        streaming_count,
        success_rate: (success_rate * 10.0).round() / 10.0,
        avg_latency_ms: (avg_latency_ms * 10.0).round() / 10.0,
        p95_latency_ms,
        avg_ttfb_ms: (avg_ttfb_ms * 10.0).round() / 10.0,
        total_req_bytes,
        total_res_bytes,
    }
}

fn compute_time_series(items: &[&HttpCapturedEntry]) -> Vec<HttpTimeBucket> {
    if items.is_empty() {
        return Vec::new();
    }
    let min_ms = items.iter().map(|e| e.started_at_ms).min().unwrap_or(0);
    let max_ms = items.iter().map(|e| e.started_at_ms).max().unwrap_or(min_ms);
    let span_ms = (max_ms - min_ms).max(1);
    // Tự động chọn bước bucket hợp lý (10s / 30s / 1 phút / 5 phút) để tối đa ~16-20 cột rõ đẹp
    let step_ms: i64 = if span_ms <= 120_000 {
        10_000
    } else if span_ms <= 600_000 {
        30_000
    } else if span_ms <= 1_800_000 {
        60_000
    } else {
        300_000
    };

    let mut buckets: BTreeMap<i64, (u64, u64, u64, u128, u64)> = BTreeMap::new();
    for e in items {
        let b_key = (e.started_at_ms / step_ms) * step_ms;
        let slot = buckets.entry(b_key).or_insert((0, 0, 0, 0, 0));
        let (is_ok, is_warn, is_err) = classify_outcome(e);
        if is_ok {
            slot.0 += 1;
        } else if is_warn {
            slot.1 += 1;
        } else if is_err {
            slot.2 += 1;
        }
        slot.3 += e.duration_ms as u128;
        slot.4 = slot
            .4
            .saturating_add(e.request_bytes.saturating_add(e.response_bytes));
    }

    let mut result: Vec<HttpTimeBucket> = buckets
        .into_iter()
        .map(|(ts_ms, (ok, warn, err, sum_lat, bytes))| {
            let count = (ok + warn + err).max(1);
            let label = DateTime::from_timestamp_millis(ts_ms)
                .map(|dt| {
                    let local: DateTime<Local> = dt.into();
                    if step_ms < 60_000 {
                        local.format("%H:%M:%S").to_string()
                    } else {
                        local.format("%H:%M").to_string()
                    }
                })
                .unwrap_or_else(|| ts_ms.to_string());
            HttpTimeBucket {
                label,
                ok_count: ok,
                warn_count: warn,
                error_count: err,
                avg_latency_ms: ((sum_lat as f64 / count as f64) * 10.0).round() / 10.0,
                total_bytes: bytes,
            }
        })
        .collect();

    if result.len() > 20 {
        result = result.split_off(result.len() - 20);
    }
    result
}

fn compute_top_endpoints(items: &[&HttpCapturedEntry]) -> Vec<HttpEndpointMetric> {
    struct Acc {
        host: String,
        protocol: String,
        ok: u64,
        err: u64,
        latencies: Vec<u64>,
        bytes: u64,
    }
    let mut map: HashMap<String, Acc> = HashMap::new();
    for e in items {
        let key = if !e.rpc_method.is_empty() {
            format!("RPC/{}", e.rpc_method)
        } else {
            let clean_path = e.path.split('?').next().unwrap_or(&e.path);
            let short_path = if clean_path.len() > 38 {
                format!("{}…", &clean_path[..37])
            } else if clean_path.is_empty() {
                "/".to_string()
            } else {
                clean_path.to_string()
            };
            if e.host.is_empty() {
                short_path
            } else {
                format!("{}{}", e.host, short_path)
            }
        };
        let acc = map.entry(key).or_insert_with(|| Acc {
            host: e.host.clone(),
            protocol: e.protocol.clone(),
            ok: 0,
            err: 0,
            latencies: Vec::new(),
            bytes: 0,
        });
        if e.ok {
            acc.ok += 1;
        } else {
            acc.err += 1;
        }
        acc.latencies.push(e.duration_ms);
        acc.bytes = acc
            .bytes
            .saturating_add(e.request_bytes.saturating_add(e.response_bytes));
    }

    let mut list: Vec<HttpEndpointMetric> = map
        .into_iter()
        .map(|(endpoint, mut acc)| {
            let count = (acc.ok + acc.err).max(1);
            let sum_lat: u128 = acc.latencies.iter().map(|&v| v as u128).sum();
            acc.latencies.sort_unstable();
            let p95_idx = ((acc.latencies.len() as f64) * 0.95).ceil() as usize;
            let p95 = acc
                .latencies
                .get(p95_idx.saturating_sub(1).min(acc.latencies.len().saturating_sub(1)))
                .copied()
                .unwrap_or(0);
            HttpEndpointMetric {
                endpoint,
                host: acc.host,
                protocol: acc.protocol,
                count,
                ok_count: acc.ok,
                error_count: acc.err,
                avg_latency_ms: ((sum_lat as f64 / count as f64) * 10.0).round() / 10.0,
                p95_latency_ms: p95,
                total_bytes: acc.bytes,
            }
        })
        .collect();

    list.sort_by(|a, b| {
        b.count
            .cmp(&a.count)
            .then_with(|| b.avg_latency_ms.total_cmp(&a.avg_latency_ms))
    });
    list.truncate(8);
    list
}

// ============================================================================
// Copy as cURL & Xuất HAR 1.2
// ============================================================================

fn is_sensitive_header(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower == "authorization"
        || lower == "cookie"
        || lower == "set-cookie"
        || lower == "proxy-authorization"
        || lower.contains("token")
        || lower.contains("api-key")
        || lower.contains("secret")
}

fn mask_secret(val: &str) -> String {
    let trimmed = val.trim();
    if trimmed.len() <= 12 {
        return "••••••••".to_string();
    }
    let head: String = trimmed.chars().take(8).collect();
    let tail: String = trimmed.chars().rev().take(4).collect::<String>().chars().rev().collect();
    format!("{head}••••••{tail}")
}

fn shell_escape_single(s: &str) -> String {
    s.replace('\'', "'\\''")
}

pub fn build_curl_command(entry: &HttpCapturedEntry, mask_secrets: bool) -> String {
    let mut parts: Vec<String> = vec![format!(
        "curl -X {} '{}'",
        entry.method.to_uppercase(),
        shell_escape_single(&entry.url)
    )];
    for (k, v) in &entry.request_headers {
        let lower = k.to_ascii_lowercase();
        if lower == "content-length" || lower == "host" {
            continue;
        }
        let val = if mask_secrets && is_sensitive_header(k) {
            mask_secret(v)
        } else {
            v.clone()
        };
        parts.push(format!("  -H '{}: {}'", shell_escape_single(k), shell_escape_single(&val)));
    }
    if !entry.request_body_preview.is_empty()
        && !entry.request_body_preview.starts_with("[Binary / Protobuf")
    {
        let body = if entry.request_body_preview.len() > 8000 {
            &entry.request_body_preview[..8000]
        } else {
            &entry.request_body_preview
        };
        parts.push(format!("  --data-raw '{}'", shell_escape_single(body)));
    }
    parts.join(" \\\n")
}

pub fn build_har_json(entries: &[HttpCapturedEntry]) -> Value {
    let har_entries: Vec<Value> = entries
        .iter()
        .map(|e| {
            let started = DateTime::from_timestamp_millis(e.started_at_ms)
                .map(|dt| dt.to_rfc3339())
                .unwrap_or_else(|| Utc::now().to_rfc3339());
            let req_headers: Vec<Value> = e
                .request_headers
                .iter()
                .map(|(k, v)| {
                    let val = if is_sensitive_header(k) {
                        mask_secret(v)
                    } else {
                        v.clone()
                    };
                    json!({ "name": k, "value": val })
                })
                .collect();
            let res_headers: Vec<Value> = e
                .response_headers
                .iter()
                .map(|(k, v)| {
                    let val = if is_sensitive_header(k) {
                        mask_secret(v)
                    } else {
                        v.clone()
                    };
                    json!({ "name": k, "value": val })
                })
                .collect();
            let mime_type = e
                .response_headers
                .iter()
                .find(|(k, _)| k.eq_ignore_ascii_case("content-type"))
                .map(|(_, v)| v.clone())
                .unwrap_or_else(|| "application/octet-stream".to_string());
            let wait_ms = e.ttfb_ms.min(e.duration_ms);
            let receive_ms = e.duration_ms.saturating_sub(wait_ms);
            json!({
                "startedDateTime": started,
                "time": e.duration_ms,
                "request": {
                    "method": e.method,
                    "url": e.url,
                    "httpVersion": e.protocol,
                    "cookies": [],
                    "headers": req_headers,
                    "queryString": [],
                    "headersSize": -1,
                    "bodySize": e.request_bytes,
                    "postData": if e.request_body_preview.is_empty() {
                        Value::Null
                    } else {
                        json!({
                            "mimeType": e.request_headers.iter()
                                .find(|(k, _)| k.eq_ignore_ascii_case("content-type"))
                                .map(|(_, v)| v.clone())
                                .unwrap_or_else(|| "text/plain".to_string()),
                            "text": e.request_body_preview
                        })
                    }
                },
                "response": {
                    "status": e.status_code,
                    "statusText": e.status_text,
                    "httpVersion": e.protocol,
                    "cookies": [],
                    "headers": res_headers,
                    "content": {
                        "size": e.response_bytes,
                        "mimeType": mime_type,
                        "text": e.response_body_preview
                    },
                    "redirectURL": "",
                    "headersSize": -1,
                    "bodySize": e.response_bytes
                },
                "cache": {},
                "timings": {
                    "send": 0,
                    "wait": wait_ms,
                    "receive": receive_ms
                },
                "_amdSource": e.source,
                "_amdRpcMethod": e.rpc_method,
                "_amdError": e.error_message
            })
        })
        .collect();

    json!({
        "log": {
            "version": "1.2",
            "creator": {
                "name": "AMD+ HTTP ToolKit",
                "version": env!("CARGO_PKG_VERSION")
            },
            "entries": har_entries
        }
    })
}

// ============================================================================
// Quản lý Local Root CA 1 chạm trên hệ điều hành (Windows / macOS / Linux)
// ============================================================================

#[cfg(target_os = "windows")]
fn silent_cmd(program: &str) -> std::process::Command {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let mut cmd = std::process::Command::new(program);
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

#[cfg(not(target_os = "windows"))]
fn silent_cmd(program: &str) -> std::process::Command {
    std::process::Command::new(program)
}

fn check_system_ca_installed() -> bool {
    #[cfg(target_os = "windows")]
    {
        let out = silent_cmd("certutil")
            .args(["-user", "-store", "Root", CA_COMMON_NAME])
            .output();
        match out {
            Ok(o) => {
                let text = String::from_utf8_lossy(&o.stdout);
                o.status.success() && text.contains(CA_COMMON_NAME)
            }
            Err(_) => false,
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

fn install_system_ca_cert(cert_path: &Path) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        let out = silent_cmd("certutil")
            .args([
                "-user",
                "-addstore",
                "Root",
                &cert_path.to_string_lossy(),
            ])
            .output()
            .map_err(|e| format!("Không chạy được certutil: {e}"))?;
        if out.status.success() {
            Ok("Đã cài đặt AMD+ Local HTTP ToolKit CA vào kho tin cậy CurrentUser\\Root thành công.".to_string())
        } else {
            let stderr = String::from_utf8_lossy(&out.stderr);
            let stdout = String::from_utf8_lossy(&out.stdout);
            Err(format!(
                "Không thể cài đặt Root CA (có thể bạn đã bấm Hủy ở hộp thoại xác nhận Windows): {} {}",
                stdout.trim(),
                stderr.trim()
            ))
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(format!(
            "Tệp Root CA đã sẵn sàng tại `{}`. Hãy nhập thủ công vào Keychain / Trust Store của hệ điều hành.",
            cert_path.display()
        ))
    }
}

fn uninstall_system_ca_cert() -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        let out = silent_cmd("certutil")
            .args(["-user", "-delstore", "Root", CA_COMMON_NAME])
            .output()
            .map_err(|e| format!("Không chạy được certutil: {e}"))?;
        if out.status.success() {
            Ok("Đã gỡ bỏ AMD+ Local HTTP ToolKit CA khỏi CurrentUser\\Root.".to_string())
        } else {
            let stdout = String::from_utf8_lossy(&out.stdout);
            if stdout.contains("Cannot find") || stdout.contains("0x80092004") {
                Ok("Root CA hiện không có trong kho tin cậy Windows.".to_string())
            } else {
                Err(format!("Không thể gỡ Root CA: {}", stdout.trim()))
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok("Vui lòng gỡ chứng chỉ AMD+ Local HTTP ToolKit CA khỏi Trust Store hệ điều hành.".to_string())
    }
}

// ============================================================================
// Lớp 2: Embedded Rust HTTP/HTTPS Proxy + Deep MITM + Smart Pinning Guard
// ============================================================================

struct ParsedHttpHead {
    first_line: String,
    headers_raw: Vec<(String, String)>,
    headers_map: BTreeMap<String, String>,
    raw_bytes: Vec<u8>,
}

async fn read_http_head<R: AsyncRead + Unpin>(
    reader: &mut BufReader<R>,
) -> Result<Option<ParsedHttpHead>, String> {
    let mut first_line = String::new();
    let n = tokio::time::timeout(Duration::from_secs(30), reader.read_line(&mut first_line))
        .await
        .map_err(|_| "Timeout đọc dòng đầu HTTP".to_string())?
        .map_err(|e| format!("Lỗi đọc HTTP: {e}"))?;
    if n == 0 {
        return Ok(None);
    }

    let mut raw_bytes = first_line.as_bytes().to_vec();
    let mut headers_raw = Vec::new();
    let mut headers_map = BTreeMap::new();

    for _ in 0..128 {
        let mut line = String::new();
        let bytes_read = reader
            .read_line(&mut line)
            .await
            .map_err(|e| format!("Lỗi đọc header HTTP: {e}"))?;
        if bytes_read == 0 {
            break;
        }
        raw_bytes.extend_from_slice(line.as_bytes());
        let trimmed = line.trim_end_matches(&['\r', '\n'][..]);
        if trimmed.is_empty() {
            break;
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            let key = k.trim().to_string();
            let val = v.trim().to_string();
            headers_map.insert(key.to_ascii_lowercase(), val.clone());
            headers_raw.push((key, val));
        }
    }

    Ok(Some(ParsedHttpHead {
        first_line: first_line.trim_end_matches(&['\r', '\n'][..]).to_string(),
        headers_raw,
        headers_map,
        raw_bytes,
    }))
}

async fn read_and_forward_body<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
    reader: &mut BufReader<R>,
    writer: &mut W,
    headers: &BTreeMap<String, String>,
    is_response_without_length: bool,
) -> Result<(Vec<u8>, u64), String> {
    let is_chunked = headers
        .get("transfer-encoding")
        .map(|v| v.to_ascii_lowercase().contains("chunked"))
        .unwrap_or(false);

    let mut preview = Vec::new();
    let mut total_bytes: u64 = 0;

    if is_chunked {
        loop {
            let mut size_line = String::new();
            let n = reader
                .read_line(&mut size_line)
                .await
                .map_err(|e| format!("Lỗi đọc chunk size: {e}"))?;
            if n == 0 {
                break;
            }
            writer
                .write_all(size_line.as_bytes())
                .await
                .map_err(|e| format!("Lỗi ghi chunk size: {e}"))?;
            let hex_part = size_line
                .trim()
                .split(';')
                .next()
                .unwrap_or("0")
                .trim();
            let chunk_size = usize::from_str_radix(hex_part, 16).unwrap_or(0);
            if chunk_size == 0 {
                // Đọc trailer + CRLF cuối
                loop {
                    let mut trailer = String::new();
                    let tn = reader
                        .read_line(&mut trailer)
                        .await
                        .map_err(|e| format!("Lỗi đọc chunk trailer: {e}"))?;
                    if tn == 0 {
                        break;
                    }
                    writer
                        .write_all(trailer.as_bytes())
                        .await
                        .map_err(|e| format!("Lỗi ghi chunk trailer: {e}"))?;
                    if trailer == "\r\n" || trailer == "\n" {
                        break;
                    }
                }
                let _ = writer.flush().await;
                break;
            }

            let mut remaining = chunk_size;
            let mut buf = vec![0u8; remaining.min(16384)];
            while remaining > 0 {
                let to_read = remaining.min(buf.len());
                reader
                    .read_exact(&mut buf[..to_read])
                    .await
                    .map_err(|e| format!("Lỗi đọc thân chunk: {e}"))?;
                writer
                    .write_all(&buf[..to_read])
                    .await
                    .map_err(|e| format!("Lỗi ghi thân chunk: {e}"))?;
                total_bytes = total_bytes.saturating_add(to_read as u64);
                if preview.len() < MAX_BODY_CAPTURE_BYTES {
                    let take = (MAX_BODY_CAPTURE_BYTES - preview.len()).min(to_read);
                    preview.extend_from_slice(&buf[..take]);
                }
                remaining -= to_read;
            }
            // Đọc CRLF sau chunk
            let mut crlf = [0u8; 2];
            if reader.read_exact(&mut crlf).await.is_ok() {
                let _ = writer.write_all(&crlf).await;
            }
            let _ = writer.flush().await;
        }
        return Ok((preview, total_bytes));
    }

    if let Some(len_str) = headers.get("content-length") {
        if let Ok(content_len) = len_str.trim().parse::<u64>() {
            let mut remaining = content_len;
            let mut buf = vec![0u8; 16384];
            while remaining > 0 {
                let to_read = (remaining as usize).min(buf.len());
                let n = reader
                    .read(&mut buf[..to_read])
                    .await
                    .map_err(|e| format!("Lỗi đọc body theo Content-Length: {e}"))?;
                if n == 0 {
                    break;
                }
                writer
                    .write_all(&buf[..n])
                    .await
                    .map_err(|e| format!("Lỗi chuyển tiếp body: {e}"))?;
                total_bytes = total_bytes.saturating_add(n as u64);
                if preview.len() < MAX_BODY_CAPTURE_BYTES {
                    let take = (MAX_BODY_CAPTURE_BYTES - preview.len()).min(n);
                    preview.extend_from_slice(&buf[..take]);
                }
                remaining -= n as u64;
            }
            let _ = writer.flush().await;
            return Ok((preview, total_bytes));
        }
    }

    if is_response_without_length {
        let mut buf = vec![0u8; 16384];
        loop {
            let n = reader
                .read(&mut buf)
                .await
                .map_err(|e| format!("Lỗi đọc luồng response tới EOF: {e}"))?;
            if n == 0 {
                break;
            }
            writer
                .write_all(&buf[..n])
                .await
                .map_err(|e| format!("Lỗi chuyển tiếp response tới EOF: {e}"))?;
            total_bytes = total_bytes.saturating_add(n as u64);
            if preview.len() < MAX_BODY_CAPTURE_BYTES {
                let take = (MAX_BODY_CAPTURE_BYTES - preview.len()).min(n);
                preview.extend_from_slice(&buf[..take]);
            }
            let _ = writer.flush().await;
        }
    }

    Ok((preview, total_bytes))
}

fn decode_body_preview(raw: &[u8], content_encoding: Option<&str>) -> String {
    if raw.is_empty() {
        return String::new();
    }
    let decoded_storage: Vec<u8>;
    let slice: &[u8] = match content_encoding.map(|s| s.to_ascii_lowercase()) {
        Some(ref enc) if enc.contains("gzip") => {
            let mut decoder = flate2::read::GzDecoder::new(raw);
            let mut out = Vec::new();
            if decoder.read_to_end(&mut out).is_ok() && !out.is_empty() {
                decoded_storage = out;
                &decoded_storage
            } else {
                raw
            }
        }
        Some(ref enc) if enc.contains("deflate") => {
            let mut decoder = flate2::read::ZlibDecoder::new(raw);
            let mut out = Vec::new();
            if decoder.read_to_end(&mut out).is_ok() && !out.is_empty() {
                decoded_storage = out;
                &decoded_storage
            } else {
                raw
            }
        }
        _ => raw,
    };

    let text = String::from_utf8_lossy(slice);
    let sample_len = text.chars().take(512).count();
    let non_printable = text
        .chars()
        .take(512)
        .filter(|&c| {
            let code = c as u32;
            code < 9 || (code > 13 && code < 32)
        })
        .count();
    if sample_len > 0 && (non_printable as f64 / sample_len as f64) > 0.28 {
        let hex_head: String = slice
            .iter()
            .take(64)
            .map(|b| format!("{b:02x}"))
            .collect::<Vec<_>>()
            .join(" ");
        return format!(
            "[Binary / Protobuf {} B]\nHex head: {hex_head}",
            slice.len()
        );
    }
    text.into_owned()
}

fn parse_status_line(line: &str) -> (u16, String) {
    let mut parts = line.splitn(3, ' ');
    let _ver = parts.next();
    let code = parts
        .next()
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(0);
    let text = parts.next().unwrap_or("").trim().to_string();
    (code, text)
}

fn detect_rpc_and_protocol(
    scheme: &str,
    path: &str,
    content_type: &str,
) -> (String, String, bool) {
    let ct = content_type.to_ascii_lowercase();
    let is_sse = ct.contains("text/event-stream");
    let is_rpc = ct.contains("application/connect")
        || ct.contains("application/grpc")
        || path.contains("Service/")
        || path.contains("_pb.");
    let rpc_method = if is_rpc {
        path.split('?')
            .next()
            .unwrap_or(path)
            .split('/')
            .filter(|s| !s.is_empty())
            .last()
            .unwrap_or("")
            .to_string()
    } else {
        String::new()
    };
    let protocol = if is_sse {
        "SSE".to_string()
    } else if is_rpc {
        "Connect-RPC".to_string()
    } else if scheme == "https" {
        "HTTPS".to_string()
    } else {
        "HTTP".to_string()
    };
    let is_streaming = is_sse || ct.contains("connect+") || path.contains("Stream");
    (protocol, rpc_method, is_streaming)
}

async fn handle_proxy_connection(
    mgr: Arc<HttpToolkitManager>,
    client_stream: TcpStream,
) -> Result<(), String> {
    let mut client_reader = BufReader::new(client_stream);
    let Some(head) = read_http_head(&mut client_reader).await? else {
        return Ok(());
    };

    let mut req_parts = head.first_line.split_whitespace();
    let method = req_parts.next().unwrap_or("GET").to_string();
    let target = req_parts.next().unwrap_or("/").to_string();
    let http_ver = req_parts.next().unwrap_or("HTTP/1.1").to_string();

    if method.eq_ignore_ascii_case("CONNECT") {
        let (host, port) = split_host_port(&target, 443);
        let use_deep_mitm = mgr.deep_mitm.load(Ordering::Relaxed) && !mgr.is_host_bypassed(&host);

        if !use_deep_mitm {
            return handle_connect_passthrough(mgr, client_reader, host, port).await;
        }
        return handle_connect_mitm(mgr, client_reader, host, port).await;
    }

    // Yêu cầu HTTP rõ (http://host/path)
    let started_at_ms = Utc::now().timestamp_millis();
    let start_instant = Instant::now();
    let (host, port, path, full_url) = if target.starts_with("http://") {
        if let Ok(parsed) = url::Url::parse(&target) {
            let h = parsed.host_str().unwrap_or("").to_string();
            let p = parsed.port().unwrap_or(80);
            let mut path_q = parsed.path().to_string();
            if let Some(q) = parsed.query() {
                path_q.push('?');
                path_q.push_str(q);
            }
            (h, p, path_q, target.clone())
        } else {
            let h = head
                .headers_map
                .get("host")
                .cloned()
                .unwrap_or_else(|| "127.0.0.1".to_string());
            let (hh, pp) = split_host_port(&h, 80);
            (hh.clone(), pp, target.clone(), format!("http://{hh}{target}"))
        }
    } else {
        let h = head
            .headers_map
            .get("host")
            .cloned()
            .unwrap_or_else(|| "127.0.0.1".to_string());
        let (hh, pp) = split_host_port(&h, 80);
        (hh.clone(), pp, target.clone(), format!("http://{hh}{target}"))
    };

    let upstream = match TcpStream::connect((host.as_str(), port)).await {
        Ok(s) => s,
        Err(err) => {
            let mut client = client_reader.into_inner();
            let _ = client
                .write_all(b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                .await;
            mgr.push_entries(vec![HttpCapturedEntry {
                id: String::new(),
                source: "rust_proxy_http".to_string(),
                started_at_ms,
                ttfb_ms: 0,
                duration_ms: start_instant.elapsed().as_millis() as u64,
                method,
                protocol: "HTTP".to_string(),
                url: full_url,
                host,
                path,
                rpc_method: String::new(),
                status_code: 502,
                status_text: "Bad Gateway".to_string(),
                ok: false,
                error_message: format!("Không kết nối được upstream: {err}"),
                request_headers: head.headers_map,
                response_headers: BTreeMap::new(),
                request_body_preview: String::new(),
                response_body_preview: String::new(),
                request_bytes: 0,
                response_bytes: 0,
                is_streaming: false,
            }]);
            return Ok(());
        }
    };

    let (up_read, mut up_write) = tokio::io::split(upstream);
    // Viết lại dòng request dạng origin-form cho upstream
    let mut out_head = format!("{method} {path} {http_ver}\r\n");
    for (k, v) in &head.headers_raw {
        if k.eq_ignore_ascii_case("proxy-connection") {
            continue;
        }
        out_head.push_str(&format!("{k}: {v}\r\n"));
    }
    out_head.push_str("\r\n");
    up_write
        .write_all(out_head.as_bytes())
        .await
        .map_err(|e| format!("Lỗi gửi HTTP head tới upstream: {e}"))?;

    let (req_preview_raw, req_bytes) =
        read_and_forward_body(&mut client_reader, &mut up_write, &head.headers_map, false).await?;
    let mut client_write = client_reader.into_inner();

    let mut up_reader = BufReader::new(up_read);
    let Some(res_head) = read_http_head(&mut up_reader).await? else {
        return Ok(());
    };
    let ttfb_ms = start_instant.elapsed().as_millis() as u64;
    client_write
        .write_all(&res_head.raw_bytes)
        .await
        .map_err(|e| format!("Lỗi trả response head về client: {e}"))?;

    let (status_code, status_text) = parse_status_line(&res_head.first_line);
    let no_body = method.eq_ignore_ascii_case("HEAD") || status_code == 204 || status_code == 304;
    let (res_preview_raw, res_bytes) = if no_body {
        (Vec::new(), 0)
    } else {
        let eof_body = !res_head.headers_map.contains_key("content-length")
            && !res_head
                .headers_map
                .get("transfer-encoding")
                .map(|v| v.to_ascii_lowercase().contains("chunked"))
                .unwrap_or(false);
        read_and_forward_body(&mut up_reader, &mut client_write, &res_head.headers_map, eof_body)
            .await?
    };

    let ct = res_head
        .headers_map
        .get("content-type")
        .cloned()
        .unwrap_or_default();
    let (protocol, rpc_method, is_streaming) = detect_rpc_and_protocol("http", &path, &ct);

    mgr.push_entries(vec![HttpCapturedEntry {
        id: String::new(),
        source: "rust_proxy_http".to_string(),
        started_at_ms,
        ttfb_ms,
        duration_ms: start_instant.elapsed().as_millis() as u64,
        method,
        protocol,
        url: full_url,
        host,
        path,
        rpc_method,
        status_code,
        status_text,
        ok: (200..400).contains(&status_code),
        error_message: if status_code >= 400 {
            format!("HTTP {status_code}")
        } else {
            String::new()
        },
        request_headers: head.headers_map.clone(),
        response_headers: res_head.headers_map.clone(),
        request_body_preview: decode_body_preview(
            &req_preview_raw,
            head.headers_map.get("content-encoding").map(String::as_str),
        ),
        response_body_preview: decode_body_preview(
            &res_preview_raw,
            res_head
                .headers_map
                .get("content-encoding")
                .map(String::as_str),
        ),
        request_bytes: req_bytes,
        response_bytes: res_bytes,
        is_streaming,
    }]);

    Ok(())
}

async fn handle_connect_passthrough(
    mgr: Arc<HttpToolkitManager>,
    client_reader: BufReader<TcpStream>,
    host: String,
    port: u16,
) -> Result<(), String> {
    let started_at_ms = Utc::now().timestamp_millis();
    let start_instant = Instant::now();
    let mut client = client_reader.into_inner();
    let url = format!("https://{host}:{port}");

    let mut upstream = match TcpStream::connect((host.as_str(), port)).await {
        Ok(s) => s,
        Err(err) => {
            let _ = client
                .write_all(b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n")
                .await;
            mgr.push_entries(vec![HttpCapturedEntry {
                id: String::new(),
                source: "rust_proxy_tunnel".to_string(),
                started_at_ms,
                ttfb_ms: 0,
                duration_ms: start_instant.elapsed().as_millis() as u64,
                method: "CONNECT".to_string(),
                protocol: "TLS-Tunnel".to_string(),
                url,
                host,
                path: format!(":{port}"),
                rpc_method: String::new(),
                status_code: 502,
                status_text: "Bad Gateway".to_string(),
                ok: false,
                error_message: format!("Lỗi mở TLS tunnel: {err}"),
                request_headers: BTreeMap::new(),
                response_headers: BTreeMap::new(),
                request_body_preview: String::new(),
                response_body_preview: String::new(),
                request_bytes: 0,
                response_bytes: 0,
                is_streaming: false,
            }]);
            return Ok(());
        }
    };

    let ttfb_ms = start_instant.elapsed().as_millis() as u64;
    client
        .write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n")
        .await
        .map_err(|e| format!("Lỗi trả 200 CONNECT: {e}"))?;

    let copy_res = tokio::io::copy_bidirectional(&mut client, &mut upstream).await;
    let (up_bytes, down_bytes, err_msg) = match copy_res {
        Ok((a, b)) => (a, b, String::new()),
        Err(e) => (0, 0, e.to_string()),
    };

    mgr.push_entries(vec![HttpCapturedEntry {
        id: String::new(),
        source: "rust_proxy_tunnel".to_string(),
        started_at_ms,
        ttfb_ms,
        duration_ms: start_instant.elapsed().as_millis() as u64,
        method: "CONNECT".to_string(),
        protocol: "TLS-Tunnel".to_string(),
        url,
        host,
        path: format!(":{port} (Passthrough)"),
        rpc_method: String::new(),
        status_code: 200,
        status_text: "Tunnel Established".to_string(),
        ok: err_msg.is_empty() || up_bytes > 0 || down_bytes > 0,
        error_message: if up_bytes > 0 || down_bytes > 0 {
            String::new()
        } else {
            err_msg
        },
        request_headers: BTreeMap::new(),
        response_headers: BTreeMap::new(),
        request_body_preview:
            "[TLS Passthrough — lưu lượng mã hóa đầu-cuối, bật Deep HTTPS MITM + cài Root CA để giải mã payload]".to_string(),
        response_body_preview: String::new(),
        request_bytes: up_bytes,
        response_bytes: down_bytes,
        is_streaming: false,
    }]);
    Ok(())
}

async fn handle_connect_mitm(
    mgr: Arc<HttpToolkitManager>,
    client_reader: BufReader<TcpStream>,
    host: String,
    port: u16,
) -> Result<(), String> {
    let ca_bundle = match mgr.get_ca_bundle() {
        Ok(b) => b,
        Err(_) => return handle_connect_passthrough(mgr, client_reader, host, port).await,
    };
    let server_cfg = match ca_bundle.server_config_for_host(&host) {
        Ok(c) => c,
        Err(_) => return handle_connect_passthrough(mgr, client_reader, host, port).await,
    };

    let mut client = client_reader.into_inner();
    client
        .write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n")
        .await
        .map_err(|e| format!("Lỗi trả 200 CONNECT (MITM): {e}"))?;

    let acceptor = TlsAcceptor::from(server_cfg);
    let client_tls = match tokio::time::timeout(Duration::from_secs(12), acceptor.accept(client))
        .await
    {
        Ok(Ok(stream)) => stream,
        Ok(Err(err)) => {
            // Smart Pinning Guard: client từ chối chứng chỉ CA cục bộ -> tự động bypass host này
            mgr.mark_host_bypassed(&host);
            mgr.push_entries(vec![HttpCapturedEntry {
                id: String::new(),
                source: "rust_proxy_mitm".to_string(),
                started_at_ms: Utc::now().timestamp_millis(),
                ttfb_ms: 0,
                duration_ms: 0,
                method: "TLS".to_string(),
                protocol: "TLS-Pinning-Guard".to_string(),
                url: format!("https://{host}:{port}"),
                host: host.clone(),
                path: "/smart-pinning-bypass".to_string(),
                rpc_method: String::new(),
                status_code: 495,
                status_text: "Smart Pinning Auto-Bypass".to_string(),
                ok: true,
                error_message: format!(
                    "Smart Pinning Guard đã tự động đưa `{host}` vào danh sách Passthrough (không phá TLS pinning). Chi tiết TLS: {err}"
                ),
                request_headers: BTreeMap::new(),
                response_headers: BTreeMap::new(),
                request_body_preview: String::new(),
                response_body_preview: String::new(),
                request_bytes: 0,
                response_bytes: 0,
                is_streaming: false,
            }]);
            return Ok(());
        }
        Err(_) => return Ok(()),
    };

    // Kết nối TLS thật tới upstream
    let upstream_tcp = TcpStream::connect((host.as_str(), port))
        .await
        .map_err(|e| format!("Lỗi TCP tới upstream {host}:{port}: {e}"))?;
    let server_name = ServerName::try_from(host.clone())
        .map_err(|e| format!("Tên miền TLS không hợp lệ `{host}`: {e}"))?;
    let connector = mgr.get_tls_connector();
    let upstream_tls = connector
        .connect(server_name, upstream_tcp)
        .await
        .map_err(|e| format!("Lỗi TLS handshake tới upstream {host}: {e}"))?;

    let (client_read, mut client_write) = tokio::io::split(client_tls);
    let (up_read, mut up_write) = tokio::io::split(upstream_tls);
    let mut client_buf = BufReader::new(client_read);
    let mut up_buf = BufReader::new(up_read);

    // Xử lý tối đa 64 HTTP/1.1 keep-alive requests trên mỗi kết nối TLS
    for _ in 0..64 {
        let Some(req_head) = read_http_head(&mut client_buf).await? else {
            break;
        };
        let started_at_ms = Utc::now().timestamp_millis();
        let start_instant = Instant::now();

        let mut parts = req_head.first_line.split_whitespace();
        let method = parts.next().unwrap_or("GET").to_string();
        let path = parts.next().unwrap_or("/").to_string();
        let full_url = if port == 443 {
            format!("https://{host}{path}")
        } else {
            format!("https://{host}:{port}{path}")
        };

        up_write
            .write_all(&req_head.raw_bytes)
            .await
            .map_err(|e| format!("Lỗi gửi MITM request head: {e}"))?;
        let (req_preview_raw, req_bytes) =
            read_and_forward_body(&mut client_buf, &mut up_write, &req_head.headers_map, false)
                .await?;

        let Some(res_head) = read_http_head(&mut up_buf).await? else {
            break;
        };
        let ttfb_ms = start_instant.elapsed().as_millis() as u64;
        client_write
            .write_all(&res_head.raw_bytes)
            .await
            .map_err(|e| format!("Lỗi trả MITM response head: {e}"))?;

        let (status_code, status_text) = parse_status_line(&res_head.first_line);
        let no_body =
            method.eq_ignore_ascii_case("HEAD") || status_code == 204 || status_code == 304;
        let is_close = res_head
            .headers_map
            .get("connection")
            .map(|v| v.to_ascii_lowercase().contains("close"))
            .unwrap_or(false);
        let (res_preview_raw, res_bytes) = if no_body {
            (Vec::new(), 0)
        } else {
            let eof_body = !res_head.headers_map.contains_key("content-length")
                && !res_head
                    .headers_map
                    .get("transfer-encoding")
                    .map(|v| v.to_ascii_lowercase().contains("chunked"))
                    .unwrap_or(false);
            read_and_forward_body(&mut up_buf, &mut client_write, &res_head.headers_map, eof_body)
                .await?
        };

        let ct = res_head
            .headers_map
            .get("content-type")
            .cloned()
            .unwrap_or_default();
        let (protocol, rpc_method, is_streaming) = detect_rpc_and_protocol("https", &path, &ct);

        mgr.push_entries(vec![HttpCapturedEntry {
            id: String::new(),
            source: "rust_proxy_mitm".to_string(),
            started_at_ms,
            ttfb_ms,
            duration_ms: start_instant.elapsed().as_millis() as u64,
            method,
            protocol,
            url: full_url,
            host: host.clone(),
            path,
            rpc_method,
            status_code,
            status_text,
            ok: (200..400).contains(&status_code),
            error_message: if status_code >= 400 {
                format!("HTTP {status_code}")
            } else {
                String::new()
            },
            request_headers: req_head.headers_map.clone(),
            response_headers: res_head.headers_map.clone(),
            request_body_preview: decode_body_preview(
                &req_preview_raw,
                req_head
                    .headers_map
                    .get("content-encoding")
                    .map(String::as_str),
            ),
            response_body_preview: decode_body_preview(
                &res_preview_raw,
                res_head
                    .headers_map
                    .get("content-encoding")
                    .map(String::as_str),
            ),
            request_bytes: req_bytes,
            response_bytes: res_bytes,
            is_streaming,
        }]);

        if is_close {
            break;
        }
    }
    Ok(())
}

fn split_host_port(authority: &str, default_port: u16) -> (String, u16) {
    let trimmed = authority.trim();
    if let Some(rest) = trimmed.strip_prefix('[') {
        if let Some((ip, tail)) = rest.split_once(']') {
            let port = tail
                .strip_prefix(':')
                .and_then(|p| p.parse::<u16>().ok())
                .unwrap_or(default_port);
            return (ip.to_string(), port);
        }
    }
    if let Some((h, p)) = trimmed.rsplit_once(':') {
        if let Ok(port) = p.parse::<u16>() {
            return (h.to_string(), port);
        }
    }
    (trimmed.to_string(), default_port)
}
