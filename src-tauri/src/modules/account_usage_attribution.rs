use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::fs;
use std::hash::{Hash, Hasher};
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use super::{account, atomic_write, logger};

const SAMPLE_INTERVAL: Duration = Duration::from_secs(30);
const MAX_GAP_MS: i64 = 45_000;
const RETENTION_MS: i64 = 8 * 24 * 60 * 60 * 1000;
static TRACKER: Mutex<Option<Tracker>> = Mutex::new(None);

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(super) struct Span {
    pub(super) account_id: String,
    pub(super) from: i64,
    to: i64,
}

pub(super) type Spans = HashMap<String, Vec<Span>>;

#[derive(Default)]
struct Tracker {
    spans: Spans,
    previous: HashMap<String, u32>,
    last_written_hash: Option<u64>,
}

fn hash_json_str(data: &str) -> u64 {
    let mut hasher = DefaultHasher::new();
    data.hash(&mut hasher);
    hasher.finish()
}

impl Tracker {
    fn observe(&mut self, now: i64, observations: Vec<(String, String, u32)>) {
        let mut live = HashMap::new();
        for (source, account_id, pid) in observations {
            live.entry(source)
                .and_modify(|observation: &mut Option<(String, u32)>| {
                    if observation.as_ref().is_some_and(|(owner, observed_pid)| {
                        owner != &account_id || *observed_pid != pid
                    }) {
                        *observation = None;
                    }
                })
                .or_insert(Some((account_id, pid)));
        }
        let mut next = HashMap::new();
        for (source, observation) in live {
            let Some((account_id, pid)) = observation else {
                continue;
            };
            let spans = self.spans.entry(source.clone()).or_default();
            if let Some(last) = spans.last_mut() {
                if last.to > now {
                    continue;
                }
                if self.previous.get(&source) == Some(&pid)
                    && account_id == last.account_id
                    && now - last.to <= MAX_GAP_MS
                {
                    last.to = now;
                    next.insert(source, pid);
                    continue;
                }
            }
            next.insert(source, pid);
            spans.push(Span {
                account_id,
                from: now,
                to: now,
            });
        }
        self.previous = next;
        self.spans.retain(|_, spans| {
            spans.retain(|span| span.to >= now - RETENTION_MS);
            !spans.is_empty()
        });
    }
}

pub(super) fn owner_at(spans: &[Span], from: i64, to: i64) -> Option<&str> {
    let index = spans.partition_point(|span| span.to <= from);
    let span = spans.get(index)?;
    (span.from <= from && to < span.to).then_some(&span.account_id)
}

pub(super) fn source_key(platform: &str, path: &Path) -> Option<String> {
    let path = path
        .canonicalize()
        .ok()?
        .into_os_string()
        .into_string()
        .ok()?;
    Some(format!("{platform}:{path}"))
}

pub(super) fn snapshot(platform: &str) -> Result<Spans, String> {
    let guard = TRACKER.lock().map_err(|error| error.to_string())?;
    let prefix = format!("{platform}:");
    Ok(guard
        .as_ref()
        .map(|tracker| {
            tracker
                .spans
                .iter()
                .filter(|(source, spans)| {
                    source.starts_with(&prefix) && spans.iter().any(|span| span.from < span.to)
                })
                .map(|(source, spans)| (source.clone(), spans.clone()))
                .collect()
        })
        .unwrap_or_default())
}

fn sample() -> Result<bool, String> {
    let _prio = super::thread_priority::LowPriorityGuard::enter();
    let _perf_span = super::perf_metrics::PerfSpan::start("usage.attribution");
    let observations = super::antigravity_token_usage::observe_desktop_usage();
    let had_active = !observations.is_empty();
    let now = chrono::Utc::now().timestamp_millis();
    let path = account::get_data_dir()?.join("account_usage_attribution.json");
    let mut guard = TRACKER.lock().map_err(|error| error.to_string())?;
    if guard.is_none() {
        let (spans, initial_hash) = match fs::read_to_string(&path) {
            Ok(content) => {
                let parsed = serde_json::from_str::<Spans>(&content)
                    .map_err(|error| error.to_string())?;
                let normalized_hash = serde_json::to_string(&parsed)
                    .ok()
                    .map(|s| hash_json_str(&s));
                (parsed, normalized_hash)
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => (Spans::new(), None),
            Err(error) => return Err(error.to_string()),
        };
        *guard = Some(Tracker {
            spans,
            previous: HashMap::new(),
            last_written_hash: initial_hash,
        });
    }
    let tracker = guard.as_mut().expect("attribution tracker is initialized");
    tracker.observe(now, observations);
    if tracker.spans.is_empty() && !path.exists() {
        return Ok(had_active);
    }
    let data = serde_json::to_string(&tracker.spans).map_err(|error| error.to_string())?;
    let next_hash = hash_json_str(&data);
    if tracker.last_written_hash == Some(next_hash) {
        return Ok(had_active);
    }
    atomic_write::write_secret_string_atomic(&path, &data)?;
    tracker.last_written_hash = Some(next_hash);
    Ok(had_active)
}

pub(crate) async fn run() {
    let mut last_had_active = false;
    let mut first_tick = true;
    loop {
        if !first_tick {
            // Only stretch interval to 90s under Resource Saver when no Antigravity process
            // was observed on the previous tick; keeping 30s while active preserves MAX_GAP_MS (45s).
            let sleep_dur = if last_had_active {
                SAMPLE_INTERVAL
            } else {
                super::process_memory::background_interval(
                    SAMPLE_INTERVAL,
                    Duration::from_secs(90),
                )
            };
            tokio::time::sleep(sleep_dur).await;
        }
        first_tick = false;
        if super::app_lifecycle::is_shutdown_started() {
            break;
        }
        if !super::process_memory::background_work_allowed() {
            super::perf_metrics::record_skip("usage.attribution");
            continue;
        }
        match tokio::task::spawn_blocking(sample).await {
            Ok(Ok(active)) => {
                last_had_active = active;
            }
            Ok(Err(error)) => {
                logger::log_warn(&format!("[Account usage] Identity sample failed: {error}"))
            }
            Err(error) => logger::log_warn(&format!(
                "[Account usage] Identity sampling task failed: {error}"
            )),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn switches_and_observation_gaps_do_not_cross_charge_accounts() {
        let mut tracker = Tracker::default();
        let observe = |tracker: &mut Tracker, time, main: &str| {
            tracker.observe(
                time,
                vec![
                    ("main".into(), main.into(), 1),
                    ("other".into(), "b".into(), 2),
                ],
            );
        };
        observe(&mut tracker, 1, "a");
        observe(&mut tracker, 30_001, "a");
        observe(&mut tracker, 60_001, "b");
        observe(&mut tracker, 90_001, "b");
        observe(&mut tracker, 150_001, "b");
        let main = &tracker.spans["main"];
        assert_eq!(owner_at(main, 1, 30_000), Some("a"));
        assert_eq!(owner_at(main, 30_000, 30_001), None);
        assert_eq!(owner_at(main, 40_000, 40_000), None);
        assert_eq!(owner_at(main, 60_001, 90_000), Some("b"));
        assert_eq!(owner_at(main, 120_001, 120_001), None);
        assert_eq!(owner_at(&tracker.spans["other"], 40_000, 40_000), Some("b"));
        tracker.observe(170_001, vec![("main".into(), "b".into(), 3)]);
        assert_eq!(owner_at(&tracker.spans["main"], 160_001, 160_001), None);
    }

    #[test]
    fn conflicting_observations_close_the_previous_span() {
        let mut tracker = Tracker::default();
        let first = ("shared".into(), "a".into(), 1);
        tracker.observe(1, vec![first.clone()]);
        tracker.observe(
            30_001,
            vec![first.clone(), ("shared".into(), "b".into(), 2)],
        );
        tracker.observe(60_001, vec![first.clone()]);
        tracker.observe(90_001, vec![first]);
        let spans = &tracker.spans["shared"];
        assert_eq!(owner_at(spans, 20_000, 20_000), None);
        assert_eq!(owner_at(spans, 80_000, 80_000), Some("a"));
    }
}
