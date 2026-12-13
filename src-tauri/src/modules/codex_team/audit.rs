use crate::modules::logger;
use chrono::Utc;
use sha2::{Digest, Sha256};

/// Hash any user identifier or email before writing to local audit logs so PII is never persisted.
pub fn hash_identifier(value: &str) -> String {
    let normalized = value.trim().to_ascii_lowercase();
    let digest = format!("{:x}", Sha256::digest(normalized.as_bytes()));
    digest.chars().take(12).collect()
}

pub fn log_mutation(
    account_id: &str,
    action: &str,
    target_identifier: &str,
    outcome: &str,
    http_status: Option<u16>,
) {
    let account_hash = hash_identifier(account_id);
    let target_hash = hash_identifier(target_identifier);
    let ts = Utc::now().to_rfc3339();
    logger::log_info(&format!(
        "[CodexTeam][Audit] ts={} account={} action={} target_sha256={} outcome={} status={}",
        ts,
        account_hash,
        action,
        target_hash,
        outcome,
        http_status
            .map(|code| code.to_string())
            .unwrap_or_else(|| "-".to_string())
    ));
}
