//! Frame-time diagnostics overlay activated by `AMDPIT_PERF_OVERLAY=1` (or `TogglePerfOverlay`).
//! Measures frame render/paint time passively (zero idle wakeup loop) and records a warning
//! whenever a frame exceeds the 16.67 ms (60 FPS) budget.

use std::{
    cell::Cell,
    collections::VecDeque,
    rc::Rc,
    time::{Duration, Instant},
};

use gpui::{
    Context, Empty, EventEmitter, FontWeight, SharedString, Window, canvas, deferred, div,
    prelude::*, px,
};

use crate::{Icon, IconName, Theme, keymap::TogglePerfOverlay};

/// Target 60 FPS frame budget in milliseconds (AGENT.md section 5).
pub const FRAME_BUDGET_MS: f64 = 16.67;
/// Environment variable enabling the performance overlay at startup.
pub const PERF_OVERLAY_ENV: &str = "AMDPIT_PERF_OVERLAY";

const MAX_SAMPLES: usize = 60;
const MAX_WARNINGS: usize = 50;

pub fn parse_env_flag(value: Option<&str>) -> bool {
    value.is_some_and(|raw| {
        let trimmed = raw.trim();
        trimmed == "1"
            || trimmed.eq_ignore_ascii_case("true")
            || trimmed.eq_ignore_ascii_case("yes")
    })
}

pub fn perf_overlay_env_enabled() -> bool {
    parse_env_flag(std::env::var(PERF_OVERLAY_ENV).ok().as_deref())
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PerfWarning {
    pub frame_ms: f64,
    pub budget_ms: f64,
    pub slow_frames: u64,
}

#[derive(Debug)]
pub struct PerfOverlay {
    enabled: bool,
    samples: VecDeque<f64>,
    last_frame_ms: f64,
    max_frame_ms: f64,
    slow_frames: u64,
    total_frames: u64,
    warnings: VecDeque<SharedString>,
    pending_paint_ms: Rc<Cell<Option<f64>>>,
}

impl EventEmitter<PerfWarning> for PerfOverlay {}

impl Default for PerfOverlay {
    fn default() -> Self {
        Self::new(perf_overlay_env_enabled())
    }
}

impl PerfOverlay {
    pub fn from_env() -> Self {
        Self::default()
    }

    pub fn new(enabled: bool) -> Self {
        Self {
            enabled,
            samples: VecDeque::with_capacity(MAX_SAMPLES),
            last_frame_ms: 0.0,
            max_frame_ms: 0.0,
            slow_frames: 0,
            total_frames: 0,
            warnings: VecDeque::with_capacity(MAX_WARNINGS),
            pending_paint_ms: Rc::new(Cell::new(None)),
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled
    }

    pub fn set_enabled(&mut self, enabled: bool, cx: &mut Context<'_, Self>) {
        if self.enabled != enabled {
            self.enabled = enabled;
            cx.notify();
        }
    }

    pub fn toggle(&mut self, cx: &mut Context<'_, Self>) {
        self.set_enabled(!self.enabled, cx);
    }

    pub fn last_frame_ms(&self) -> f64 {
        self.last_frame_ms
    }

    pub fn max_frame_ms(&self) -> f64 {
        self.max_frame_ms
    }

    pub fn avg_frame_ms(&self) -> f64 {
        if self.samples.is_empty() {
            return 0.0;
        }
        self.samples.iter().sum::<f64>() / self.samples.len() as f64
    }

    pub fn slow_frames(&self) -> u64 {
        self.slow_frames
    }

    pub fn total_frames(&self) -> u64 {
        self.total_frames
    }

    pub fn warnings(&self) -> &VecDeque<SharedString> {
        &self.warnings
    }

    /// Record a measured frame duration. Emits [`PerfWarning`] and logs when > 16.67 ms.
    pub fn record_frame(&mut self, duration: Duration, cx: &mut Context<'_, Self>) {
        let ms = duration.as_secs_f64() * 1000.0;
        self.record_ms(ms, cx);
        if self.enabled {
            cx.notify();
        }
    }

    fn record_ms(&mut self, ms: f64, cx: &mut Context<'_, Self>) {
        if !ms.is_finite() || ms < 0.0 {
            return;
        }
        self.total_frames += 1;
        self.last_frame_ms = ms;
        self.max_frame_ms = self.max_frame_ms.max(ms);
        if self.samples.len() == MAX_SAMPLES {
            self.samples.pop_front();
        }
        self.samples.push_back(ms);

        if ms > FRAME_BUDGET_MS {
            self.slow_frames += 1;
            let message: SharedString = format!(
                "[PerfOverlay] Khung hình chậm: {ms:.2} ms > {FRAME_BUDGET_MS:.2} ms (tổng cảnh báo: {})",
                self.slow_frames
            )
            .into();
            if self.warnings.len() == MAX_WARNINGS {
                self.warnings.pop_front();
            }
            self.warnings.push_back(message.clone());
            if !cx.is_test() {
                eprintln!("{message}");
            }
            cx.emit(PerfWarning {
                frame_ms: ms,
                budget_ms: FRAME_BUDGET_MS,
                slow_frames: self.slow_frames,
            });
        }
    }
}

impl Render for PerfOverlay {
    fn render(&mut self, _: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        // Consume any passive frame measurement captured on the previous paint without forcing redraws.
        if let Some(ms) = self.pending_paint_ms.take() {
            self.record_ms(ms, cx);
        }

        let toggle_wrapper = div()
            .on_action(cx.listener(|this, _: &TogglePerfOverlay, _, cx| {
                this.toggle(cx);
            }));

        if !self.enabled {
            return toggle_wrapper.child(Empty).into_any_element();
        }

        let theme = cx.global::<Theme>();
        let is_slow = self.last_frame_ms > FRAME_BUDGET_MS;
        let accent = if is_slow {
            theme.danger
        } else if self.slow_frames > 0 {
            theme.warning
        } else {
            theme.success
        };
        let avg = self.avg_frame_ms();
        let fps = if avg > 0.001 {
            (1000.0 / avg).min(240.0)
        } else {
            0.0
        };
        let sink = self.pending_paint_ms.clone();

        // Passive frame work probe: records prepaint -> paint duration without scheduling new frames.
        let probe = canvas(
            move |_, _, _| Instant::now(),
            move |_, started, _, _| {
                let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;
                sink.set(Some(elapsed_ms));
            },
        )
        .size(px(1.));

        toggle_wrapper
            .child(deferred(
                div()
                    .debug_selector(|| "amdpit-perf-overlay".into())
                    .absolute()
                    .bottom(Theme::SPACE_MD)
                    .right(Theme::SPACE_MD)
                    .px(Theme::SPACE_MD)
                    .py(px(6.))
                    .rounded(Theme::RADIUS_MD)
                    .bg(theme.bg_secondary.opacity(0.94))
                    .border_1()
                    .border_color(accent.opacity(0.75))
                    .shadow_md()
                    .flex()
                    .items_center()
                    .gap(Theme::SPACE_SM)
                    .font(theme.font_mono.clone())
                    .text_size(px(11.))
                    .text_color(theme.text_primary)
                    .child(probe)
                    .child(Icon::new(IconName::Activity).size(px(13.)).color(accent))
                    .child(
                        div()
                            .font_weight(FontWeight::SEMIBOLD)
                            .text_color(accent)
                            .child(format!("{:.2} ms", self.last_frame_ms)),
                    )
                    .child(
                        div()
                            .text_color(theme.text_secondary)
                            .child(format!("avg {avg:.2} ms · max {:.2} ms · {fps:.0} fps", self.max_frame_ms)),
                    )
                    .when(self.slow_frames > 0, |pill| {
                        pill.child(
                            div()
                                .px(px(6.))
                                .py(px(1.))
                                .rounded(Theme::RADIUS_FULL)
                                .bg(theme.danger.opacity(0.16))
                                .text_color(theme.text_negative)
                                .child(format!(">16.67ms: {}", self.slow_frames)),
                        )
                    }),
            ))
            .into_any_element()
    }
}
