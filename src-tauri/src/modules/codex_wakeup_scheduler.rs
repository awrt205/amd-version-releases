use crate::models::codex::CodexQuota;
use crate::modules::codex_wakeup::QuotaResetPlan;
use crate::modules::{codex_account, codex_local_access, codex_wakeup, logger};
use chrono::{DateTime, Datelike, Local, TimeZone};
use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use amdpit_host::HostCtx;
use tauri::AppHandle;
use tokio::time::sleep;

static STARTED: OnceLock<Mutex<bool>> = OnceLock::new();
static RUNNING_TASKS: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
static ACTIVE_RUN_SCOPES: OnceLock<Mutex<HashMap<String, ActiveRunScope>>> = OnceLock::new();
static STARTUP_TRIGGERED: OnceLock<Mutex<bool>> = OnceLock::new();
const WAKEUP_QUOTA_REFRESH_TIMEOUT: Duration = Duration::from_secs(60);
const PRIMARY_RESET_RECHECK_DELAY: Duration = Duration::from_secs(30);

fn started_flag() -> &'static Mutex<bool> {
    STARTED.get_or_init(|| Mutex::new(false))
}

fn running_tasks() -> &'static Mutex<HashSet<String>> {
    RUNNING_TASKS.get_or_init(|| Mutex::new(HashSet::new()))
}

fn startup_triggered_flag() -> &'static Mutex<bool> {
    STARTUP_TRIGGERED.get_or_init(|| Mutex::new(false))
}

fn lock_or_recover<'a, T>(mutex: &'a Mutex<T>, label: &str) -> std::sync::MutexGuard<'a, T> {
    match mutex.lock() {
        Ok(guard) => guard,
        Err(err) => {
            logger::log_warn(&format!(
                "[CodexWakeup] Phát hiện khóa bị nhiễm độc (lock poisoned), tiếp tục dùng dữ liệu khôi phục: {}",
                label
            ));
            err.into_inner()
        }
    }
}

fn parse_time_to_minutes(value: &str) -> Option<i32> {
    let parts: Vec<&str> = value.trim().split(':').collect();
    if parts.len() != 2 {
        return None;
    }
    let hour: i32 = parts[0].parse().ok()?;
    let minute: i32 = parts[1].parse().ok()?;
    if !(0..=23).contains(&hour) || !(0..=59).contains(&minute) {
        return None;
    }
    Some(hour * 60 + minute)
}

fn build_local_datetime(date: chrono::NaiveDate, minutes: i32) -> Option<DateTime<Local>> {
    let hour = (minutes / 60) as u32;
    let minute = (minutes % 60) as u32;
    Local
        .with_ymd_and_hms(date.year(), date.month(), date.day(), hour, minute, 0)
        .earliest()
        .or_else(|| {
            Local
                .with_ymd_and_hms(date.year(), date.month(), date.day(), hour, minute, 0)
                .latest()
        })
}

struct QuotaResetTiming {
    plan: Option<QuotaResetPlan>,
    due: Option<i64>,
    next: Option<i64>,
}

fn quota_reset_timing(task: &codex_wakeup::CodexWakeupTask, now: i64) -> QuotaResetTiming {
    let mut timing = QuotaResetTiming {
        plan: None,
        due: None,
        next: None,
    };
    let pool;
    let account_ids = if task.use_api_service_pool {
        pool = match codex_local_access::configured_active_pool_member_ids() {
            Ok(ids) => ids,
            Err(error) => {
                logger::log_warn(&format!("[CodexWakeup] Không thể đọc lịch đặt lại nhóm tài khoản: {error}"));
                timing.plan = task.quota_reset_plan.clone();
                return timing;
            }
        };
        &pool
    } else {
        &task.account_ids
    };
    if account_ids.is_empty() {
        return timing;
    }
    let quota_reset_window = task
        .schedule
        .quota_reset_window
        .as_deref()
        .unwrap_or("either");
    let include_primary = quota_reset_window == "either" || quota_reset_window == "primary_window";
    let include_secondary =
        quota_reset_window == "either" || quota_reset_window == "secondary_window";

    let accounts = if task.use_api_service_pool {
        account_ids.iter().filter_map(|id| codex_account::load_account(id))
            .filter(codex_wakeup::is_pool_wakeup_account).collect::<Vec<_>>()
    } else {
        codex_account::load_indexed_accounts_by_ids(account_ids)
    };
    let delay = i64::from(task.schedule.quota_reset_delay_minutes.unwrap_or(0)) * 60;
    let after = task.last_run_at.unwrap_or(task.created_at);
    let observed = accounts.iter().flat_map(|account| {
        let quota = account.quota.as_ref();
        [
            (true, include_primary, quota.and_then(|value| value.hourly_reset_time)),
            (false, include_secondary, quota.and_then(|value| value.weekly_reset_time)),
        ]
        .into_iter()
        .filter_map(move |(primary, include, reset)| {
            let reset_at = reset.filter(|_| include)?;
            Some((account.id.as_str(), primary, reset_at))
        })
    });
    // Once a known reset has passed, a quota refresh can replace it with the
    // next window while this task is still waiting out its configured delay.
    let retained = task.quota_reset_plan.as_ref().filter(|plan| {
        delay > 0 && plan.reset_at <= now
            && (if plan.primary { include_primary } else { include_secondary })
            && accounts.iter().any(|account| account.id == plan.account_id)
    });
    let retained = retained.map(|plan| (plan.account_id.as_str(), plan.primary, plan.reset_at));
    for (account_id, primary, reset_at) in observed.chain(retained) {
        if reset_at <= 0 || reset_at <= after {
            continue;
        }
        let Some(due) = reset_at.checked_add(delay) else {
            continue;
        };
        if due <= now {
            timing.due = Some(timing.due.map_or(due, |current| current.max(due)));
        } else {
            timing.next = Some(timing.next.map_or(due, |current| current.min(due)));
        }
        if delay > 0 && timing.plan.as_ref().is_none_or(|plan| reset_at < plan.reset_at) {
            timing.plan = Some(QuotaResetPlan { account_id: account_id.into(), primary, reset_at });
        }
    }
    timing
}

pub(super) fn current_due_at(
    task: &codex_wakeup::CodexWakeupTask,
    now: DateTime<Local>,
) -> Option<i64> {
    match task.schedule.kind.as_str() {
        "daily" => {
            let minutes = parse_time_to_minutes(task.schedule.daily_time.as_deref()?)?;
            let candidate = build_local_datetime(now.date_naive(), minutes)?.timestamp();
            if candidate <= now.timestamp() && task.last_run_at.unwrap_or(0) < candidate {
                Some(candidate)
            } else {
                None
            }
        }
        "weekly" => {
            let minutes = parse_time_to_minutes(task.schedule.weekly_time.as_deref()?)?;
            let weekday = now.weekday().num_days_from_sunday() as i32;
            if !task.schedule.weekly_days.contains(&weekday) {
                return None;
            }
            let candidate = build_local_datetime(now.date_naive(), minutes)?.timestamp();
            if candidate <= now.timestamp() && task.last_run_at.unwrap_or(0) < candidate {
                Some(candidate)
            } else {
                None
            }
        }
        "interval" => {
            let interval_seconds =
                i64::from(task.schedule.interval_hours.unwrap_or(4).max(1)) * 3600;
            let due_at = task.last_run_at.unwrap_or(task.created_at) + interval_seconds;
            if due_at <= now.timestamp() {
                Some(due_at)
            } else {
                None
            }
        }
        "quota_reset" => quota_reset_timing(task, now.timestamp()).due,
        "startup" => None,
        _ => None,
    }
}

pub fn calculate_next_run_at(task: &codex_wakeup::CodexWakeupTask) -> Option<i64> {
    let now = Local::now();
    match task.schedule.kind.as_str() {
        "daily" => {
            let minutes = parse_time_to_minutes(task.schedule.daily_time.as_deref()?)?;
            for offset in 0..7 {
                let date = now.date_naive() + chrono::Duration::days(offset);
                let candidate = build_local_datetime(date, minutes)?.timestamp();
                if candidate > now.timestamp() {
                    return Some(candidate);
                }
            }
            None
        }
        "weekly" => {
            let minutes = parse_time_to_minutes(task.schedule.weekly_time.as_deref()?)?;
            for offset in 0..14 {
                let date = now.date_naive() + chrono::Duration::days(offset);
                let weekday = date.weekday().num_days_from_sunday() as i32;
                if !task.schedule.weekly_days.contains(&weekday) {
                    continue;
                }
                let candidate = build_local_datetime(date, minutes)?.timestamp();
                if candidate > now.timestamp() {
                    return Some(candidate);
                }
            }
            None
        }
        "interval" => {
            let interval_seconds =
                i64::from(task.schedule.interval_hours.unwrap_or(4).max(1)) * 3600;
            Some(task.last_run_at.unwrap_or(task.created_at) + interval_seconds)
        }
        "quota_reset" => quota_reset_timing(task, now.timestamp()).next,
        "startup" => None,
        _ => None,
    }
}

fn mark_running(task_id: &str) -> bool {
    let mut guard = lock_or_recover(running_tasks(), "codex wakeup running tasks lock");
    guard.insert(task_id.to_string())
}

fn unmark_running(task_id: &str) {
    let mut guard = lock_or_recover(running_tasks(), "codex wakeup running tasks lock");
    guard.remove(task_id);
}

struct ActiveRunScope {
    scope: String,
    automatic: bool,
}

fn active_run_scopes() -> &'static Mutex<HashMap<String, ActiveRunScope>> {
    ACTIVE_RUN_SCOPES.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn cancel_disabled_tasks(state: &codex_wakeup::CodexWakeupState) {
    let scopes = lock_or_recover(active_run_scopes(), "codex wakeup scopes lock");
    for (task_id, active) in scopes.iter() {
        let task = state.tasks.iter().find(|task| task.id == *task_id);
        let should_cancel = task.is_none()
            || (active.automatic && (!state.enabled || task.is_some_and(|task| !task.enabled)));
        if should_cancel {
            if let Err(error) = codex_wakeup::cancel_wakeup_scope(&active.scope) {
                logger::log_warn(&format!("[CodexWakeup] Hủy tác vụ thất bại: {}", error));
            }
        }
    }
}

struct TaskRunGuard {
    task_id: String,
    scope: String,
    _lease: std::fs::File,
}

impl Drop for TaskRunGuard {
    fn drop(&mut self) {
        lock_or_recover(active_run_scopes(), "codex wakeup scopes lock").remove(&self.task_id);
        let _ = codex_wakeup::release_wakeup_scope(&self.scope);
        unmark_running(&self.task_id);
    }
}

fn host_from_app(app: &AppHandle) -> HostCtx {
    crate::host::ctx()
        .cloned()
        .unwrap_or_else(|| HostCtx::from_host(crate::host::TauriHost::new(app.clone())))
}

pub async fn run_task_now(
    app: Option<&AppHandle>,
    task_id: &str,
    trigger_type: &str,
    run_id: Option<String>,
) -> Result<codex_wakeup::CodexWakeupBatchResult, String> {
    let host = app.map(host_from_app);
    run_task(
        host.as_ref(),
        app.or_else(|| crate::get_app_handle()),
        task_id,
        trigger_type,
        run_id,
        None,
    )
    .await?
    .ok_or_else(|| "Tác vụ đánh thức đã bị vô hiệu hóa, đã xóa hoặc đang thực thi".to_string())
}

fn primary_reset_pending(quota: &CodexQuota, now: i64) -> bool {
    quota.hourly_reset_time.is_none_or(|reset_at| reset_at <= now)
}

async fn refresh_after_wakeup(
    host: Option<&HostCtx>,
    ids: &[String],
) -> Vec<(String, CodexQuota)> {
    let refreshed = match tokio::time::timeout(
        WAKEUP_QUOTA_REFRESH_TIMEOUT,
        crate::modules::codex_quota::refresh_quotas_for_account_ids_in_background(ids, true),
    )
    .await
    {
        Ok(Ok(results)) => results
            .into_iter()
            .filter_map(|(id, result)| result.ok().map(|quota| (id, quota)))
            .collect::<Vec<_>>(),
        Ok(Err(error)) => {
            logger::log_warn(&format!("[CodexWakeup] Cập nhật thời gian đặt lại thất bại: {error}"));
            Vec::new()
        }
        Err(_) => {
            logger::log_warn("[CodexWakeup] Cập nhật thời gian đặt lại quá thời gian");
            Vec::new()
        }
    };
    if let Some(host) = host.filter(|_| !refreshed.is_empty()) {
        let _ = host.emit_json("codex://wakeup-quota-refreshed", &());
    }
    refreshed
}

async fn run_task(
    host: Option<&HostCtx>,
    tauri_app: Option<&AppHandle>,
    task_id: &str,
    trigger_type: &str,
    run_id: Option<String>,
    due_at: Option<i64>,
) -> Result<Option<codex_wakeup::CodexWakeupBatchResult>, String> {
    let lease_task = task_id.to_string();
    let Some(lease) = codex_wakeup::run_state_task(move || {
        codex_wakeup::try_task_run_lease(&lease_task)
    }).await? else {
        return Ok(None);
    };
    if !mark_running(task_id) {
        return Ok(None);
    }
    let scope = format!("codex-wakeup-task:{}:{}", task_id, uuid::Uuid::new_v4());
    let _guard = TaskRunGuard {
        task_id: task_id.to_string(),
        scope: scope.clone(),
        _lease: lease,
    };
    let cancel_flag =
        codex_wakeup::resolve_cancel_flag(Some(&scope))?.ok_or("CODEX_WAKEUP_CANCEL_SCOPE")?;
    let require_enabled = trigger_type != "manual_task";
    lock_or_recover(active_run_scopes(), "codex wakeup scopes lock").insert(
        task_id.to_string(),
        ActiveRunScope {
            scope: scope.clone(),
            automatic: require_enabled,
        },
    );

    // Register cancellation first, then re-read enabled state while claiming.
    // A disable racing either side of the claim therefore cannot be lost.
    let claim_task = task_id.to_string();
    let Some(task) = codex_wakeup::run_state_task(move || {
        codex_wakeup::claim_task_run(&claim_task, due_at, require_enabled)
    }).await? else {
        return Ok(None);
    };
    let context = codex_wakeup::TaskRunContext {
        trigger_type: trigger_type.to_string(),
        task_id: Some(task.id.clone()),
        task_name: Some(task.name.clone()),
    };
    let result = async {
        let mut batch_task = task.clone();
        if task.use_api_service_pool {
            batch_task.account_ids = codex_wakeup::run_state_task(codex_wakeup::resolve_pool_wakeup_account_ids).await?;
            if batch_task.account_ids.is_empty() {
                return Err("CODEX_WAKEUP_POOL_EMPTY".to_string());
            }
        }
        crate::modules::codex_wakeup_confirmation::dispatch(
            tauri_app, &batch_task, require_enabled, cancel_flag, async {
                let mut ids = batch_task.account_ids.clone();
                if task.use_api_service_pool && require_enabled && task.execution_mode.as_deref() == Some("confirm") {
                    let active = codex_wakeup::run_state_task(codex_wakeup::resolve_pool_wakeup_account_ids).await?;
                    let active = active.into_iter().collect::<HashSet<_>>();
                    ids.retain(|id| active.contains(id));
                    if ids.is_empty() {
                        return Err("CODEX_WAKEUP_POOL_EMPTY".to_string());
                    }
                }
                let expected = task.clone();
                codex_wakeup::run_state_task(move || {
                    codex_wakeup::authorize_task_dispatch(&expected, require_enabled)
                }).await?;
                codex_wakeup::run_batch(
                    tauri_app, ids, task.prompt.clone(),
                    codex_wakeup::CodexWakeupExecutionConfig {
                        model: task.model.clone(),
                        model_display_name: task.model_display_name.clone(),
                        model_reasoning_effort: task.model_reasoning_effort.clone(),
                    }, context, run_id, Some(&scope),
                ).await
            },
        ).await
    }.await;

    let completed = task.clone();
    let (result, update_result) = codex_wakeup::run_state_task(move || {
        let update = match &result {
            Ok(batch) => codex_wakeup::update_task_after_run(&completed, &batch.records),
            Err(error) => codex_wakeup::mark_task_run_failed(&completed, error),
        };
        Ok((result, update))
    }).await?;
    if let Err(error) = update_result {
        logger::log_warn(&format!("[CodexWakeup] Cập nhật kết quả thực thi tác vụ thất bại: {}", error));
    } else if let Some(host) = host {
        let _ = host.emit_json("codex://wakeup-task-finished", &());
    }
    // Manual runs already report failure in their execution results dialog.
    if let Some(host) = host.filter(|_| require_enabled) {
        crate::modules::wakeup_failure_alerts::report_codex_with_host(host, &task.name, &result);
    }
    // Refresh reset windows through the existing deduplicating background
    // queue, after committing the run result. No scheduler lock spans I/O.
    let quota_reset = task.schedule.kind == "quota_reset";
    if let Some(batch) = result.as_ref().ok().filter(|_| quota_reset || task.use_api_service_pool) {
        let successful: Vec<_> = batch.records.iter().filter(|record| record.success)
            .map(|record| record.account_id.clone()).collect();
        let ids = if task.use_api_service_pool {
            successful.clone()
        } else {
            task.account_ids.clone()
        };
        if ids.is_empty() {
            return result.map(Some);
        }
        let recheck_primary = quota_reset
            && task.schedule.quota_reset_window.as_deref() != Some("secondary_window");
        let successful: HashSet<_> = successful.into_iter().collect();
        let host = host.cloned();
        tauri::async_runtime::spawn(async move {
            let refreshed = refresh_after_wakeup(host.as_ref(), &ids).await;
            if !recheck_primary {
                return;
            }
            let now = Local::now().timestamp();
            let pending: Vec<_> = refreshed.into_iter()
                .filter(|(id, quota)| successful.contains(id) && primary_reset_pending(quota, now))
                .map(|(id, _)| id)
                .collect();
            if pending.is_empty() {
                return;
            }
            sleep(PRIMARY_RESET_RECHECK_DELAY).await;
            // A periodic or manual refresh may have filled the same window
            // while we waited. Re-read the authoritative snapshot first.
            let pending = codex_wakeup::run_state_task(move || {
                let now = Local::now().timestamp();
                Ok(pending.into_iter().filter(|id| {
                    codex_account::load_account(id).and_then(|account| account.quota)
                        .is_some_and(|quota| primary_reset_pending(&quota, now))
                }).collect::<Vec<_>>())
            }).await;
            match pending {
                Ok(ids) if !ids.is_empty() => { refresh_after_wakeup(host.as_ref(), &ids).await; }
                Ok(_) => {}
                Err(error) => logger::log_warn(&format!("[CodexWakeup] Kiểm tra lại thời gian đặt lại hạn mức chính thất bại: {error}")),
            }
        });
    }
    result.map(Some)
}

pub async fn run_enabled_tasks_now(
    app: Option<&AppHandle>,
    trigger_type: &str,
) -> Result<u32, String> {
    let host = app.map(host_from_app);
    run_enabled_tasks_now_inner(
        host.as_ref(),
        app.or_else(|| crate::get_app_handle()),
        trigger_type,
    )
    .await
}

pub async fn run_enabled_tasks_now_with_host(
    host: Option<&HostCtx>,
    trigger_type: &str,
) -> Result<u32, String> {
    run_enabled_tasks_now_inner(host, crate::get_app_handle(), trigger_type).await
}

async fn run_enabled_tasks_now_inner(
    host: Option<&HostCtx>,
    tauri_app: Option<&AppHandle>,
    trigger_type: &str,
) -> Result<u32, String> {
    let state = codex_wakeup::run_state_task(codex_wakeup::load_state_for_scheduler).await?;
    if !state.enabled {
        return Ok(0);
    }

    let normalized_trigger = {
        let trimmed = trigger_type.trim();
        if trimmed.is_empty() {
            "startup"
        } else {
            trimmed
        }
    };

    if normalized_trigger == "startup" {
        let host_ctx = host.cloned();
        let app_handle = tauri_app.cloned();
        let startup_tasks: Vec<(String, i32)> = state
            .tasks
            .into_iter()
            .filter(|task| task.enabled && task.schedule.kind == "startup")
            .map(|task| {
                (
                    task.id,
                    task.schedule.startup_delay_minutes.unwrap_or(0).max(0),
                )
            })
            .collect();

        for (task_id, delay_minutes) in &startup_tasks {
            let task_id = task_id.clone();
            let host_ctx = host_ctx.clone();
            let app_handle = app_handle.clone();
            let delay_seconds = (*delay_minutes as u64) * 60;
            tauri::async_runtime::spawn(async move {
                if delay_seconds > 0 {
                    sleep(Duration::from_secs(delay_seconds)).await;
                }

                let current_state = match codex_wakeup::run_state_task(codex_wakeup::load_state_for_scheduler).await {
                    Ok(state) => state,
                    Err(err) => {
                        logger::log_warn(&format!(
                            "[CodexWakeup] Đọc trạng thái tác vụ sau khởi động thất bại: task_id={}, error={}",
                            task_id, err
                        ));
                        return;
                    }
                };
                let should_run = current_state.enabled
                    && current_state.tasks.iter().any(|task| {
                        task.id == task_id && task.enabled && task.schedule.kind == "startup"
                    });
                if !should_run {
                    return;
                }

                if let Err(err) = run_task(
                    host_ctx.as_ref(),
                    app_handle.as_ref().or_else(|| crate::get_app_handle()),
                    &task_id,
                    "startup",
                    None,
                    None,
                )
                .await
                {
                    logger::log_warn(&format!(
                        "[CodexWakeup] Thực thi tác vụ sau khởi động thất bại: task_id={}, error={}",
                        task_id, err
                    ));
                }
            });
        }
        return Ok(startup_tasks.len() as u32);
    }

    let mut started_count: u32 = 0;
    for task in state.tasks {
        if !task.enabled || task.schedule.kind == "startup" {
            continue;
        }

        match run_task(host, tauri_app, &task.id, normalized_trigger, None, None).await {
            Ok(Some(_)) => {
                started_count += 1;
            }
            Ok(None) => {
                logger::log_warn(&format!(
                    "[CodexWakeup] Thực thi tác vụ thất bại: task_id={}, error=Tác vụ đánh thức đã bị vô hiệu hóa, đã xóa hoặc đang thực thi",
                    task.id
                ));
            }
            Err(err) => {
                logger::log_warn(&format!(
                    "[CodexWakeup] Thực thi tác vụ thất bại: task_id={}, error={}",
                    task.id, err
                ));
            }
        }
    }

    Ok(started_count)
}

#[allow(dead_code)]
pub fn trigger_startup_tasks_if_needed(app: AppHandle) {
    trigger_startup_tasks_if_needed_with_host(host_from_app(&app));
}

pub fn trigger_startup_tasks_if_needed_with_host(host: HostCtx) {
    let state = match codex_wakeup::load_state_for_scheduler() {
        Ok(state) => state,
        Err(err) => {
            logger::log_warn(&format!("[CodexWakeup] Đọc trạng thái tác vụ khởi động thất bại: {}", err));
            return;
        }
    };
    let has_startup_tasks = state
        .tasks
        .iter()
        .any(|task| task.enabled && task.schedule.kind == "startup");
    if !state.enabled || !has_startup_tasks {
        return;
    }

    let should_trigger = {
        let mut startup_triggered = lock_or_recover(
            startup_triggered_flag(),
            "codex wakeup startup trigger lock",
        );
        if *startup_triggered {
            false
        } else {
            *startup_triggered = true;
            true
        }
    };
    if !should_trigger {
        return;
    }

    tauri::async_runtime::spawn(async move {
        match run_enabled_tasks_now_with_host(Some(&host), "startup").await {
            Ok(started) => {
                if started > 0 {
                    logger::log_info(&format!(
                        "[CodexWakeup] Ứng dụng khởi động đã kích hoạt tác vụ tự chạy: started={}",
                        started
                    ));
                }
            }
            Err(err) => {
                logger::log_warn(&format!("[CodexWakeup] Kích hoạt tác vụ tự chạy khi ứng dụng khởi động thất bại: {}", err));
            }
        }
    });
}

async fn run_scheduler_once(host: &HostCtx) {
    let (state, due_tasks) = match codex_wakeup::run_state_task(|| {
        let state = codex_wakeup::load_state_for_scheduler()?;
        let now = Local::now();
        let due_tasks = if state.enabled && crate::modules::tray_layout::is_platform_enabled("codex") {
            let mut plans = Vec::new();
            let due = state.tasks.iter().filter(|task| task.enabled).filter_map(|task| {
                if task.schedule.kind != "quota_reset" {
                    return current_due_at(task, now).map(|due| (task.id.clone(), due, false));
                }
                let timing = quota_reset_timing(task, now.timestamp());
                if task.quota_reset_plan != timing.plan {
                    plans.push((task, timing.plan));
                }
                timing.due.map(|due| (task.id.clone(), due, true))
            }).collect::<Vec<_>>();
            if !plans.is_empty() {
                if let Err(error) = codex_wakeup::save_quota_reset_plans(plans) {
                    logger::log_warn(&format!("[CodexWakeup] Lưu lịch đặt lại hạn mức thất bại: {error}"));
                }
            }
            due
        } else {
            Vec::new()
        };
        Ok((state, due_tasks))
    }).await {
        Ok(snapshot) => snapshot,
        Err(err) => {
            logger::log_warn(&format!("[CodexWakeup] Đọc trạng thái tác vụ thất bại: {}", err));
            return;
        }
    };

    cancel_disabled_tasks(&state);
    for (task_id, due_at, quota_reset) in due_tasks {
        if lock_or_recover(running_tasks(), "codex wakeup running tasks lock").contains(&task_id) {
            continue;
        }

        let trigger_type = if quota_reset {
            "quota_reset"
        } else {
            "scheduled"
        }
        .to_string();
        let host = host.clone();
        tauri::async_runtime::spawn(async move {
            let result = run_task(
                Some(&host),
                crate::get_app_handle(),
                &task_id,
                &trigger_type,
                None,
                Some(due_at),
            )
            .await;
            if let Err(err) = result {
                logger::log_warn(&format!(
                    "[CodexWakeup] Lên lịch thực thi tác vụ thất bại: task_id={}, error={}",
                    task_id, err
                ));
            }
        });
    }
}

#[allow(dead_code)]
pub fn ensure_started(app: AppHandle) {
    ensure_started_with_host(host_from_app(&app));
}

pub fn ensure_started_with_host(host: HostCtx) {
    let mut started = lock_or_recover(started_flag(), "codex wakeup scheduler started lock");
    if *started {
        return;
    }
    *started = true;

    tauri::async_runtime::spawn(async move {
        loop {
            run_scheduler_once(&host).await;
            sleep(Duration::from_secs(30)).await;
        }
    });
}
