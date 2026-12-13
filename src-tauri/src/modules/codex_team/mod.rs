pub mod api;
pub mod audit;
pub mod client;
pub mod email_check;
pub mod policy;
pub mod schema;
pub mod token;

use std::collections::{HashMap, HashSet};
use std::sync::{LazyLock, RwLock};
use std::time::{Duration, Instant};

const PAGE_CACHE_TTL: Duration = Duration::from_secs(60);

struct CachedPage {
    inserted_at: Instant,
    payload: String,
}

/// RAM-only page cache keyed by `(account_id, cache_key)`.
/// TTL 60s, cleared when the panel closes; never persisted to disk.
static PAGE_CACHE: LazyLock<RwLock<HashMap<String, HashMap<String, CachedPage>>>> =
    LazyLock::new(|| RwLock::new(HashMap::new()));

/// Session-level circuit breaker: if a schema/invariant violation occurs for an account,
/// all mutations for that account are locked for the remainder of the session while reads remain allowed.
static SCHEMA_LOCKED_ACCOUNTS: LazyLock<RwLock<HashSet<String>>> =
    LazyLock::new(|| RwLock::new(HashSet::new()));

pub fn lock_mutations_for_schema(account_id: &str, reason: &str) {
    crate::modules::logger::log_warn(&format!(
        "[CodexTeam] Khóa mutation phiên do sai schema/bất biến: account_hash={}, reason={}",
        audit::hash_identifier(account_id),
        reason
    ));
    if let Ok(mut set) = SCHEMA_LOCKED_ACCOUNTS.write() {
        set.insert(account_id.to_string());
    }
}

pub fn is_mutations_locked_by_schema(account_id: &str) -> bool {
    SCHEMA_LOCKED_ACCOUNTS
        .read()
        .map(|set| set.contains(account_id))
        .unwrap_or(false)
}

pub fn cache_get(account_id: &str, key: &str) -> Option<String> {
    let guard = PAGE_CACHE.read().ok()?;
    let entry = guard.get(account_id)?.get(key)?;
    if entry.inserted_at.elapsed() <= PAGE_CACHE_TTL {
        Some(entry.payload.clone())
    } else {
        None
    }
}

pub fn cache_put(account_id: &str, key: String, payload: String) {
    if let Ok(mut guard) = PAGE_CACHE.write() {
        let bucket = guard.entry(account_id.to_string()).or_default();
        bucket.retain(|_, v| v.inserted_at.elapsed() <= PAGE_CACHE_TTL);
        if bucket.len() >= 48 {
            bucket.clear();
        }
        bucket.insert(
            key,
            CachedPage {
                inserted_at: Instant::now(),
                payload,
            },
        );
    }
}

pub fn clear_account_cache(account_id: &str) {
    if let Ok(mut guard) = PAGE_CACHE.write() {
        guard.remove(account_id);
    }
}
