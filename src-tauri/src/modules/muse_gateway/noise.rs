//! Pure-Rust `Noise_XX_25519_AESGCM_SHA256` handshake and transport cipher for Meta Muse Gateway.
//! Byte-for-byte interoperable with `wss://hatch.metaaivm.com/v1/noise` and `muse4ai` (MIT License).

use aes_gcm::{
    aead::{Aead, KeyInit, Payload},
    Aes256Gcm, Nonce,
};
use hmac::{Hmac, Mac};
use rand::rngs::OsRng;
use sha2::{Digest, Sha256};
use x25519_dalek::{PublicKey, StaticSecret};

pub const PROTOCOL_NAME: &str = "Noise_XX_25519_AESGCM_SHA256";
type HmacSha256 = Hmac<Sha256>;

fn sha256(data: &[u8]) -> [u8; 32] {
    let mut h = Sha256::new();
    h.update(data);
    h.finalize().into()
}

fn hmac_sha256(key: &[u8], data: &[u8]) -> [u8; 32] {
    let mut mac = <HmacSha256 as Mac>::new_from_slice(key).expect("HMAC accepts any key size");
    mac.update(data);
    mac.finalize().into_bytes().into()
}

/// Noise HKDF-SHA256 (returns `(output1, output2)`).
pub fn noise_hkdf2(chaining_key: &[u8; 32], ikm: &[u8]) -> ([u8; 32], [u8; 32]) {
    let temp = hmac_sha256(chaining_key, ikm);
    let out1 = hmac_sha256(&temp, &[1u8]);
    let mut buf = [0u8; 33];
    buf[..32].copy_from_slice(&out1);
    buf[32] = 2u8;
    let out2 = hmac_sha256(&temp, &buf);
    (out1, out2)
}

#[derive(Clone)]
pub struct CipherState {
    key: Option<[u8; 32]>,
    nonce: u64,
}

impl CipherState {
    pub fn empty() -> Self {
        Self { key: None, nonce: 0 }
    }

    pub fn init(&mut self, key: [u8; 32]) {
        self.key = Some(key);
        self.nonce = 0;
    }

    fn iv_bytes(&self) -> [u8; 12] {
        let mut iv = [0u8; 12];
        iv[4..12].copy_from_slice(&self.nonce.to_be_bytes());
        iv
    }

    pub fn encrypt(&mut self, ad: &[u8], plaintext: &[u8]) -> Result<Vec<u8>, String> {
        let Some(k) = self.key else {
            return Ok(plaintext.to_vec());
        };
        let cipher = Aes256Gcm::new_from_slice(&k).map_err(|e| format!("aes key error: {e}"))?;
        let iv = self.iv_bytes();
        let out = cipher
            .encrypt(Nonce::from_slice(&iv), Payload { msg: plaintext, aad: ad })
            .map_err(|e| format!("noise encrypt error: {e}"))?;
        self.nonce = self.nonce.checked_add(1).ok_or("noise nonce overflow")?;
        Ok(out)
    }

    pub fn decrypt(&mut self, ad: &[u8], ciphertext: &[u8]) -> Result<Vec<u8>, String> {
        let Some(k) = self.key else {
            return Ok(ciphertext.to_vec());
        };
        let cipher = Aes256Gcm::new_from_slice(&k).map_err(|e| format!("aes key error: {e}"))?;
        let iv = self.iv_bytes();
        let out = cipher
            .decrypt(Nonce::from_slice(&iv), Payload { msg: ciphertext, aad: ad })
            .map_err(|e| format!("noise decrypt error: {e}"))?;
        self.nonce = self.nonce.checked_add(1).ok_or("noise nonce overflow")?;
        Ok(out)
    }
}

pub struct SymmetricState {
    h: [u8; 32],
    ck: [u8; 32],
    cs: CipherState,
}

impl SymmetricState {
    pub fn new() -> Self {
        let mut name = [0u8; 32];
        let b = PROTOCOL_NAME.as_bytes();
        name[..b.len()].copy_from_slice(b);
        Self {
            h: name,
            ck: name,
            cs: CipherState::empty(),
        }
    }

    pub fn mix_hash(&mut self, data: &[u8]) {
        let mut h = Sha256::new();
        h.update(self.h);
        h.update(data);
        self.h = h.finalize().into();
    }

    pub fn mix_key(&mut self, ikm: &[u8]) {
        let (ck, k) = noise_hkdf2(&self.ck, ikm);
        self.ck = ck;
        self.cs.init(k);
    }

    pub fn encrypt_and_hash(&mut self, pt: &[u8]) -> Result<Vec<u8>, String> {
        let ct = self.cs.encrypt(&self.h, pt)?;
        self.mix_hash(&ct);
        Ok(ct)
    }

    pub fn decrypt_and_hash(&mut self, ct: &[u8]) -> Result<Vec<u8>, String> {
        let pt = self.cs.decrypt(&self.h, ct)?;
        self.mix_hash(ct);
        Ok(pt)
    }

    pub fn split(&self) -> (CipherState, CipherState) {
        let (k1, k2) = noise_hkdf2(&self.ck, &[]);
        let mut a = CipherState::empty();
        let mut b = CipherState::empty();
        a.init(k1);
        b.init(k2);
        (a, b)
    }
}

pub struct NoiseTransport {
    pub send: CipherState,
    pub recv: CipherState,
}

pub struct NoiseInitiator {
    ss: SymmetricState,
    s: StaticSecret,
    e: StaticSecret,
}

impl NoiseInitiator {
    /// Generates ephemeral + static X25519 keypairs and produces Handshake Message 1.
    pub fn start(payload1: &[u8]) -> Result<(Self, Vec<u8>), String> {
        let mut ss = SymmetricState::new();
        ss.mix_hash(&[]); // empty prologue
        let s = StaticSecret::random_from_rng(OsRng);
        let e = StaticSecret::random_from_rng(OsRng);
        let e_pub = PublicKey::from(&e).to_bytes();
        ss.mix_hash(&e_pub);
        let enc_p1 = ss.encrypt_and_hash(payload1)?;
        let mut msg1 = Vec::with_capacity(32 + enc_p1.len());
        msg1.extend_from_slice(&e_pub);
        msg1.extend_from_slice(&enc_p1);
        Ok((Self { ss, s, e }, msg1))
    }

    /// Processes Handshake Message 2, returns `(payload2, msg3, transport)`.
    pub fn finish(mut self, msg2: &[u8]) -> Result<(Vec<u8>, Vec<u8>, NoiseTransport), String> {
        if msg2.len() < 80 {
            return Err("handshake message 2 too short (<80 bytes)".to_string());
        }
        let mut re_bytes = [0u8; 32];
        re_bytes.copy_from_slice(&msg2[0..32]);
        let re = PublicKey::from(re_bytes);
        self.ss.mix_hash(&re_bytes);
        let ee = self.e.diffie_hellman(&re);
        self.ss.mix_key(ee.as_bytes());

        let rs_vec = self.ss.decrypt_and_hash(&msg2[32..80])?;
        if rs_vec.len() != 32 {
            return Err("invalid remote static key length".to_string());
        }
        let mut rs_bytes = [0u8; 32];
        rs_bytes.copy_from_slice(&rs_vec);
        let rs = PublicKey::from(rs_bytes);
        let es = self.e.diffie_hellman(&rs);
        self.ss.mix_key(es.as_bytes());

        let payload2 = self.ss.decrypt_and_hash(&msg2[80..])?;

        let s_pub = PublicKey::from(&self.s).to_bytes();
        let enc_s = self.ss.encrypt_and_hash(&s_pub)?;
        let se = self.s.diffie_hellman(&re);
        self.ss.mix_key(se.as_bytes());
        let enc_empty = self.ss.encrypt_and_hash(&[])?;

        let mut msg3 = Vec::with_capacity(enc_s.len() + enc_empty.len());
        msg3.extend_from_slice(&enc_s);
        msg3.extend_from_slice(&enc_empty);
        let (send, recv) = self.ss.split();
        Ok((payload2, msg3, NoiseTransport { send, recv }))
    }
}

#[cfg(test)]
pub fn responder_handshake_for_test(
    msg1: &[u8],
    payload2: &[u8],
) -> Result<(Vec<u8>, Vec<u8>, impl FnOnce(&[u8]) -> Result<NoiseTransport, String>), String> {
    let mut ss = SymmetricState::new();
    ss.mix_hash(&[]);
    let s = StaticSecret::random_from_rng(OsRng);
    let e = StaticSecret::random_from_rng(OsRng);
    let mut re_bytes = [0u8; 32];
    re_bytes.copy_from_slice(&msg1[0..32]);
    let re = PublicKey::from(re_bytes);
    ss.mix_hash(&re_bytes);
    let p1 = ss.decrypt_and_hash(&msg1[32..])?;

    let e_pub = PublicKey::from(&e).to_bytes();
    ss.mix_hash(&e_pub);
    ss.mix_key(e.diffie_hellman(&re).as_bytes());
    let enc_s = ss.encrypt_and_hash(&PublicKey::from(&s).to_bytes())?;
    ss.mix_key(s.diffie_hellman(&re).as_bytes());
    let enc_p2 = ss.encrypt_and_hash(payload2)?;

    let mut msg2 = Vec::new();
    msg2.extend_from_slice(&e_pub);
    msg2.extend_from_slice(&enc_s);
    msg2.extend_from_slice(&enc_p2);

    let finish = move |msg3: &[u8]| -> Result<NoiseTransport, String> {
        let rs_vec = ss.decrypt_and_hash(&msg3[0..48])?;
        let mut rs_b = [0u8; 32];
        rs_b.copy_from_slice(&rs_vec);
        ss.mix_key(e.diffie_hellman(&PublicKey::from(rs_b)).as_bytes());
        let _ = ss.decrypt_and_hash(&msg3[48..])?;
        let (c1, c2) = ss.split();
        Ok(NoiseTransport { send: c2, recv: c1 })
    };
    Ok((p1, msg2, finish))
}
