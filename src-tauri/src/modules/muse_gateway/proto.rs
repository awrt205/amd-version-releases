//! Minimal Protobuf wire helpers & HTTP-over-Protobuf framing for Meta Muse Gateway.
//! Ported from `muse4ai/desktop/src/shared/gateway/proto.ts` & `client.ts` (MIT License).

use std::collections::HashMap;

pub const MAX_FRAME_PAYLOAD: usize = 65_489;
pub const SERVICE_DAEMON: u64 = 0;

#[derive(Debug, Clone)]
pub enum FieldValue {
    Varint(u64),
    Bytes(Vec<u8>),
}

pub type Fields = HashMap<u32, Vec<FieldValue>>;

pub fn encode_varint(mut n: u64) -> Vec<u8> {
    let mut out = Vec::with_capacity(10);
    loop {
        let b = (n & 0x7f) as u8;
        n >>= 7;
        if n != 0 {
            out.push(b | 0x80);
        } else {
            out.push(b);
            return out;
        }
    }
}

pub fn field_varint(field: u32, value: u64) -> Vec<u8> {
    let mut out = encode_varint((field as u64) << 3);
    out.extend_from_slice(&encode_varint(value));
    out
}

pub fn field_bytes(field: u32, data: &[u8]) -> Vec<u8> {
    let mut out = encode_varint(((field as u64) << 3) | 2);
    out.extend_from_slice(&encode_varint(data.len() as u64));
    out.extend_from_slice(data);
    out
}

pub fn field_string(field: u32, s: &str) -> Vec<u8> {
    field_bytes(field, s.as_bytes())
}

fn read_varint(buf: &[u8], mut pos: usize) -> Result<(u64, usize), String> {
    let mut shift = 0u32;
    let mut val = 0u64;
    for _ in 0..10 {
        if pos >= buf.len() {
            return Err("truncated varint".to_string());
        }
        let b = buf[pos];
        pos += 1;
        val |= ((b & 0x7f) as u64) << shift;
        if (b & 0x80) == 0 {
            return Ok((val, pos));
        }
        shift += 7;
    }
    Err("varint too long".to_string())
}

pub fn decode_fields(buf: &[u8]) -> Result<Fields, String> {
    let mut out: Fields = HashMap::new();
    let mut pos = 0usize;
    while pos < buf.len() {
        let (key, next_pos) = read_varint(buf, pos)?;
        pos = next_pos;
        let field = (key >> 3) as u32;
        let wire_type = (key & 7) as u8;
        let value = match wire_type {
            0 => {
                let (v, np) = read_varint(buf, pos)?;
                pos = np;
                FieldValue::Varint(v)
            }
            2 => {
                let (len, np) = read_varint(buf, pos)?;
                pos = np;
                let len = len as usize;
                if pos.saturating_add(len) > buf.len() {
                    return Err("protobuf length overrun".to_string());
                }
                let slice = buf[pos..pos + len].to_vec();
                pos += len;
                FieldValue::Bytes(slice)
            }
            5 => {
                if pos + 4 > buf.len() {
                    return Err("fixed32 overrun".to_string());
                }
                let slice = buf[pos..pos + 4].to_vec();
                pos += 4;
                FieldValue::Bytes(slice)
            }
            1 => {
                if pos + 8 > buf.len() {
                    return Err("fixed64 overrun".to_string());
                }
                let slice = buf[pos..pos + 8].to_vec();
                pos += 8;
                FieldValue::Bytes(slice)
            }
            other => return Err(format!("unsupported protobuf wire type {other}")),
        };
        out.entry(field).or_default().push(value);
    }
    Ok(out)
}

pub fn get_num(f: &Fields, k: u32, default: u64) -> u64 {
    match f.get(&k).and_then(|v| v.first()) {
        Some(FieldValue::Varint(n)) => *n,
        _ => default,
    }
}

pub fn get_bytes<'a>(f: &'a Fields, k: u32) -> Option<&'a [u8]> {
    match f.get(&k).and_then(|v| v.first()) {
        Some(FieldValue::Bytes(b)) => Some(b.as_slice()),
        _ => None,
    }
}

pub fn get_str(f: &Fields, k: u32) -> String {
    get_bytes(f, k)
        .map(|b| String::from_utf8_lossy(b).into_owned())
        .unwrap_or_default()
}

/// Checks if server Handshake payload2 is a verification challenge (field 1 set, kind ∈ {1,2}, 32-byte token in field 3).
pub fn is_server_challenge(payload2: &[u8]) -> bool {
    let Ok(f) = decode_fields(payload2) else {
        return false;
    };
    let kind = get_num(&f, 2, 0);
    let tok = get_bytes(&f, 3);
    f.contains_key(&1) && (kind == 1 || kind == 2) && tok.is_some_and(|b| b.len() == 32)
}

/// Encodes one HTTP-over-Protobuf request envelope ready for chunking + Noise encryption.
pub fn encode_http_request_envelope(
    service: u64,
    stream_id: u64,
    method: &str,
    path: &str,
    headers: &[(&str, &str)],
    body: &[u8],
) -> Vec<u8> {
    let mut app = Vec::new();
    app.extend_from_slice(&field_string(1, method));
    app.extend_from_slice(&field_string(2, path));
    for (k, v) in headers {
        let mut h = field_string(1, k);
        h.extend_from_slice(&field_string(2, v));
        app.extend_from_slice(&field_bytes(3, &h));
    }
    if !body.is_empty() {
        app.extend_from_slice(&field_bytes(4, body));
    }
    app.extend_from_slice(&field_varint(5, 1)); // end_stream = true

    let mut frame = field_varint(1, stream_id);
    frame.extend_from_slice(&field_bytes(2, &app));

    let mut env = field_varint(1, service);
    env.extend_from_slice(&field_bytes(2, &frame));
    env
}

/// Splits an envelope into `MAX_FRAME_PAYLOAD`-sized transport chunk frames (`cid, idx, total, part`).
pub fn split_transport_chunks(cid: u64, plain: &[u8]) -> Vec<Vec<u8>> {
    let total = plain.len().div_ceil(MAX_FRAME_PAYLOAD).max(1);
    let mut frames = Vec::with_capacity(total);
    for idx in 0..total {
        let start = idx * MAX_FRAME_PAYLOAD;
        let end = ((idx + 1) * MAX_FRAME_PAYLOAD).min(plain.len());
        let part = if start < plain.len() {
            &plain[start..end]
        } else {
            &[]
        };
        let mut fr = field_varint(1, cid);
        fr.extend_from_slice(&field_varint(2, idx as u64));
        fr.extend_from_slice(&field_varint(3, total as u64));
        fr.extend_from_slice(&field_bytes(4, part));
        frames.push(fr);
    }
    frames
}
