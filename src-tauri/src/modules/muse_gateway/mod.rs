//! Pure-Rust Meta Muse Gateway Module (Noise_XX_25519_AESGCM_SHA256 + Protobuf + HTTP/WS Client).

pub mod client;
pub mod noise;
pub mod proto;

#[cfg(test)]
mod tests {
    use super::noise::{responder_handshake_for_test, NoiseInitiator};
    use super::proto::{
        decode_fields, encode_http_request_envelope, field_bytes, field_varint, get_bytes, get_num,
        get_str, is_server_challenge, split_transport_chunks, MAX_FRAME_PAYLOAD, SERVICE_DAEMON,
    };

    #[test]
    fn noise_xx_roundtrip_and_challenge_detection() {
        let p1 = field_bytes(1, &[0x42u8; 32]);
        let (initiator, msg1) = NoiseInitiator::start(&p1).unwrap();
        let (got_p1, msg2, finish_resp) = responder_handshake_for_test(&msg1, b"ok").unwrap();
        assert_eq!(got_p1, p1);

        let (got_p2, msg3, mut init_tx) = initiator.finish(&msg2).unwrap();
        assert_eq!(got_p2, b"ok");
        assert!(!is_server_challenge(&got_p2));

        let mut resp_tx = finish_resp(&msg3).unwrap();

        let ct = init_tx.send.encrypt(&[], b"hello muse tunnel").unwrap();
        let pt = resp_tx.recv.decrypt(&[], &ct).unwrap();
        assert_eq!(pt, b"hello muse tunnel");

        let ct2 = resp_tx.send.encrypt(&[], b"reply from daemon").unwrap();
        let pt2 = init_tx.recv.decrypt(&[], &ct2).unwrap();
        assert_eq!(pt2, b"reply from daemon");

        // Challenge payload2: field 1 set, field 2 = 1, field 3 = 32 bytes
        let mut ch = field_varint(1, 1);
        ch.extend_from_slice(&field_varint(2, 1));
        ch.extend_from_slice(&field_bytes(3, &[7u8; 32]));
        assert!(is_server_challenge(&ch));
    }

    #[test]
    fn proto_framing_and_chunking_roundtrip() {
        let big_body = vec![b'A'; MAX_FRAME_PAYLOAD + 1024];
        let env = encode_http_request_envelope(
            SERVICE_DAEMON,
            7,
            "POST",
            "/chat/stream",
            &[("x-app-id", "hatch-web")],
            &big_body,
        );
        let chunks = split_transport_chunks(999, &env);
        assert_eq!(chunks.len(), 2);

        let mut reassembled = Vec::new();
        for (expected_idx, ch) in chunks.iter().enumerate() {
            let f = decode_fields(ch).unwrap();
            assert_eq!(get_num(&f, 1, 0), 999);
            assert_eq!(get_num(&f, 2, 99), expected_idx as u64);
            assert_eq!(get_num(&f, 3, 0), 2);
            reassembled.extend_from_slice(get_bytes(&f, 4).unwrap());
        }
        assert_eq!(reassembled, env);

        let decoded_env = decode_fields(&reassembled).unwrap();
        assert_eq!(get_num(&decoded_env, 1, 99), SERVICE_DAEMON);
        let frame = decode_fields(get_bytes(&decoded_env, 2).unwrap()).unwrap();
        assert_eq!(get_num(&frame, 1, 0), 7);
        let app = decode_fields(get_bytes(&frame, 2).unwrap()).unwrap();
        assert_eq!(get_str(&app, 1), "POST");
        assert_eq!(get_str(&app, 2), "/chat/stream");
        assert_eq!(get_bytes(&app, 4).unwrap().len(), big_body.len());
    }
}
