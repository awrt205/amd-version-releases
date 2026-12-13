//! Loopback DevTools transport for Amdpit-launched desktop windows.

use futures_util::{SinkExt, StreamExt};
use reqwest::Client;
use serde::{de::DeserializeOwned, Deserialize};
use serde_json::{json, Value};
use std::time::Duration;
use tokio::net::TcpStream;
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{connect_async, MaybeTlsStream, WebSocketStream};

const CDP_CONNECT_TIMEOUT: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, Deserialize)]
pub(super) struct CdpTarget {
    #[serde(rename = "type")]
    pub(super) target_type: Option<String>,
    pub(super) url: Option<String>,
    pub(super) title: Option<String>,
    #[serde(rename = "webSocketDebuggerUrl")]
    websocket_url: Option<String>,
}

impl CdpTarget {
    pub(super) fn websocket_url(&self) -> Option<&str> {
        self.websocket_url.as_deref()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum CdpError {
    Send,
    Recv,
    Timeout,
    Closed,
}

/// Persistent CDP WebSocket session to avoid opening a fresh TCP/WS handshake on every evaluate.
pub(super) struct CdpSession {
    socket: WebSocketStream<MaybeTlsStream<TcpStream>>,
    next_id: u64,
}

impl CdpSession {
    pub(super) async fn connect(target: &CdpTarget, expected_port: u16) -> Option<Self> {
        let websocket_url = target.websocket_url.as_deref()?;
        if !is_safe_cdp_websocket_url(websocket_url, expected_port) {
            return None;
        }
        let Ok(Ok((socket, _))) = timeout(CDP_CONNECT_TIMEOUT, connect_async(websocket_url)).await
        else {
            return None;
        };
        Some(Self { socket, next_id: 10 })
    }

    pub(super) async fn evaluate<T: DeserializeOwned>(
        &mut self,
        script: &str,
        await_promise: bool,
    ) -> Result<Option<T>, CdpError> {
        let id = self.next_id;
        self.next_id = self.next_id.wrapping_add(1).max(10);

        let evaluate = json!({
            "id": id,
            "method": "Runtime.evaluate",
            "params": {
                "expression": script,
                "returnByValue": true,
                "awaitPromise": await_promise
            }
        });
        match timeout(
            CDP_CONNECT_TIMEOUT,
            self.socket.send(Message::Text(evaluate.to_string().into())),
        )
        .await
        {
            Ok(Ok(())) => {}
            Ok(Err(_)) => return Err(CdpError::Send),
            Err(_) => return Err(CdpError::Timeout),
        }

        let wait = if await_promise {
            Duration::from_secs(8)
        } else {
            CDP_CONNECT_TIMEOUT
        };
        let target_id = id as i64;
        match timeout(wait, async {
            while let Some(frame) = self.socket.next().await {
                match frame {
                    Ok(Message::Text(text)) => {
                        if let Ok(value) = serde_json::from_str::<Value>(&text) {
                            if value.get("id").and_then(Value::as_i64) == Some(target_id) {
                                let parsed = value
                                    .pointer("/result/result/value")
                                    .and_then(|v| serde_json::from_value(v.clone()).ok());
                                return Ok(parsed);
                            }
                        }
                    }
                    Ok(Message::Ping(payload)) => {
                        let _ = self.socket.send(Message::Pong(payload)).await;
                    }
                    Ok(Message::Close(_)) => return Err(CdpError::Closed),
                    Ok(_) => {}
                    Err(_) => return Err(CdpError::Recv),
                }
            }
            Err(CdpError::Closed)
        })
        .await
        {
            Ok(res) => res,
            Err(_) => Err(CdpError::Timeout),
        }
    }
}

pub(super) fn is_safe_cdp_websocket_url(raw: &str, expected_port: u16) -> bool {
    let Ok(parsed) = reqwest::Url::parse(raw) else {
        return false;
    };
    if parsed.scheme() != "ws" || parsed.port() != Some(expected_port) {
        return false;
    }
    match parsed.host() {
        Some(url::Host::Domain(host)) => host.eq_ignore_ascii_case("localhost"),
        Some(url::Host::Ipv4(ip)) => ip.is_loopback(),
        Some(url::Host::Ipv6(ip)) => ip.is_loopback(),
        None => false,
    }
}

pub(super) async fn query_targets(
    client: &Client,
    port: u16,
    matches: impl Fn(&CdpTarget) -> bool,
) -> Option<Vec<CdpTarget>> {
    let url = format!("http://127.0.0.1:{port}/json/list");
    let response = timeout(CDP_CONNECT_TIMEOUT, client.get(url).send())
        .await
        .ok()?
        .ok()?;
    let targets = timeout(CDP_CONNECT_TIMEOUT, response.json::<Vec<CdpTarget>>())
        .await
        .ok()?
        .ok()?;
    Some(
        targets
            .into_iter()
            .filter(|target| {
                matches(target)
                    && target
                        .websocket_url
                        .as_deref()
                        .is_some_and(|url| is_safe_cdp_websocket_url(url, port))
            })
            .collect(),
    )
}

pub(super) async fn evaluate_target<T: DeserializeOwned>(
    target: &CdpTarget,
    script: &str,
    await_promise: bool,
) -> Option<T> {
    let websocket_url = target.websocket_url.as_deref()?;
    let Ok(Ok((mut socket, _))) = timeout(CDP_CONNECT_TIMEOUT, connect_async(websocket_url)).await
    else {
        return None;
    };

    let evaluate = json!({
        "id": 3,
        "method": "Runtime.evaluate",
        "params": {
            "expression": script,
            "returnByValue": true,
            "awaitPromise": await_promise
        }
    });
    if !matches!(
        timeout(
            CDP_CONNECT_TIMEOUT,
            socket.send(Message::Text(evaluate.to_string().into())),
        )
        .await,
        Ok(Ok(()))
    ) {
        return None;
    }

    let wait = if await_promise {
        Duration::from_secs(8)
    } else {
        CDP_CONNECT_TIMEOUT
    };
    timeout(wait, async {
        while let Some(Ok(message)) = socket.next().await {
            if let Message::Text(text) = message {
                if let Ok(value) = serde_json::from_str::<Value>(&text) {
                    if value.get("id").and_then(Value::as_i64) == Some(3) {
                        return serde_json::from_value(
                            value.pointer("/result/result/value")?.clone(),
                        )
                        .ok();
                    }
                }
            }
        }
        None
    })
    .await
    .ok()
    .flatten()
}
