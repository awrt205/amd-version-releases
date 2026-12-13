use super::appear;
use crate::{Button, ButtonSize, ButtonVariant, Icon, IconButton, IconName, Theme};
use gpui::{
    Context, EventEmitter, FontWeight, SharedString, Task, Window, deferred, div, prelude::*, px,
    relative,
};
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ToastKind {
    Success,
    Error,
    Info,
    Warning,
}

#[derive(Debug)]
struct Toast {
    id: u64,
    kind: ToastKind,
    message: SharedString,
    remaining: Duration,
    started: Instant,
    task: Option<Task<()>>,
}

impl Toast {
    fn resume(&mut self, cx: &mut Context<'_, ToastHost>) {
        let id = self.id;
        self.started = cx.background_executor().now();
        let timer = cx.background_executor().timer(self.remaining);
        self.task = Some(cx.spawn(async move |host, cx| {
            timer.await;
            let _ = host.update(cx, |host, cx| host.dismiss(id, cx));
        }));
    }

    fn hover(&mut self, hovered: bool, cx: &mut Context<'_, ToastHost>) {
        if hovered && self.task.take().is_some() {
            let elapsed = cx
                .background_executor()
                .now()
                .saturating_duration_since(self.started);
            self.remaining = self.remaining.saturating_sub(elapsed);
        } else if !hovered && self.task.is_none() {
            self.resume(cx);
        }
    }
}

#[derive(Debug, Default)]
pub struct ToastHost {
    items: Vec<Toast>,
    next: u64,
}

impl ToastHost {
    pub fn push(
        &mut self,
        kind: ToastKind,
        message: impl Into<SharedString>,
        duration: Duration,
        cx: &mut Context<'_, Self>,
    ) -> u64 {
        self.next += 1;
        let mut toast = Toast {
            id: self.next,
            kind,
            message: message.into(),
            remaining: duration,
            started: cx.background_executor().now(),
            task: None,
        };
        if self.items.len() == 5 {
            self.items.remove(0);
        }
        toast.resume(cx);
        self.items.push(toast);
        cx.notify();
        self.next
    }

    pub fn dismiss(&mut self, id: u64, cx: &mut Context<'_, Self>) {
        if let Some(index) = self.items.iter().position(|item| item.id == id) {
            self.items.remove(index);
            cx.notify();
        }
    }

    pub fn visible_ids(&self) -> impl Iterator<Item = u64> + '_ {
        self.items.iter().map(|item| item.id)
    }
}

impl Render for ToastHost {
    fn render(&mut self, _: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        let t = cx.global::<Theme>();
        let items = self.items.iter().map(|toast| {
            let id = toast.id;
            let (title, icon, color) = match toast.kind {
                ToastKind::Success => ("Thành công", IconName::CircleCheck, t.success),
                ToastKind::Error => ("Có lỗi xảy ra", IconName::CircleX, t.danger),
                ToastKind::Warning => ("Cảnh báo", IconName::AlertTriangle, t.warning),
                ToastKind::Info => ("Thông báo", IconName::Info, t.primary),
            };
            let card = div()
                .id(("toast", id))
                .debug_selector(move || format!("toast-{id}"))
                .occlude()
                .flex()
                .items_center()
                .gap(Theme::SPACE_MD)
                .w_full()
                .bg(t.bg_secondary)
                .shadow_md()
                .p(Theme::SPACE_MD)
                .rounded(Theme::RADIUS_MD)
                .border_l_2()
                .border_color(color)
                .text_size(Theme::TEXT_SM)
                .child(Icon::new(icon).size(px(19.)).color(color))
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .flex()
                        .flex_col()
                        .gap(px(3.))
                        .child(
                            div()
                                .font_weight(FontWeight::SEMIBOLD)
                                .text_color(t.text_primary)
                                .child(title),
                        )
                        .child(
                            div()
                                .truncate()
                                .text_color(t.text_secondary)
                                .child(toast.message.clone()),
                        ),
                )
                .child(
                    IconButton::new(("dismiss", id), IconName::X)
                        .size(ButtonSize::Sm)
                        .on_click(cx.listener(move |host, _, _, cx| host.dismiss(id, cx))),
                )
                .on_hover(cx.listener(move |host, hovered: &bool, _, cx| {
                    if let Some(toast) = host.items.iter_mut().find(|toast| toast.id == id) {
                        toast.hover(*hovered, cx);
                    }
                }));
            appear(("toast-in", id), div().w_full().child(card), t)
        });
        deferred(
            div()
                .absolute()
                .top(px(46.))
                .right(px(20.))
                .w(px(380.))
                .max_w_full()
                .font(t.font_sans.clone())
                .flex()
                .flex_col()
                .gap(px(10.))
                .children(items),
        )
        .with_priority(4)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProgressCancelled(pub SharedString);

#[derive(Debug)]
struct Job {
    key: SharedString,
    title: SharedString,
    percent: Option<f32>,
    ready: bool,
    _delay: Task<()>,
}

/// Subscribe to ProgressCancelled to stop the corresponding work in its owner.
#[derive(Debug, Default)]
pub struct ProgressHost {
    jobs: Vec<Job>,
}

impl EventEmitter<ProgressCancelled> for ProgressHost {}

impl ProgressHost {
    pub fn show(
        &mut self,
        key: impl Into<SharedString>,
        title: impl Into<SharedString>,
        percent: Option<f32>,
        cx: &mut Context<'_, Self>,
    ) {
        let key = key.into();
        let title = title.into();
        let percent = percent.filter(|p| p.is_finite()).map(|p| p.clamp(0., 100.));
        if let Some(job) = self.jobs.iter_mut().find(|job| job.key == key) {
            if job.title != title || job.percent != percent {
                job.title = title;
                job.percent = percent;
                if job.ready {
                    cx.notify();
                }
            }
            return;
        }
        let timer = cx.background_executor().timer(Duration::from_millis(250));
        let target = key.clone();
        let delay = cx.spawn(async move |host, cx| {
            timer.await;
            let _ = host.update(cx, |host, cx| {
                if let Some(job) = host.jobs.iter_mut().find(|job| job.key == target) {
                    job.ready = true;
                    cx.notify();
                }
            });
        });
        self.jobs.push(Job {
            key,
            title,
            percent,
            ready: false,
            _delay: delay,
        });
    }

    pub fn hide(&mut self, key: &str, cx: &mut Context<'_, Self>) {
        if let Some(i) = self.jobs.iter().position(|j| j.key.as_str() == key)
            && self.jobs.remove(i).ready
        {
            cx.notify();
        }
    }

    pub fn current(&self) -> Option<(&str, Option<f32>)> {
        self.jobs
            .iter()
            .rev()
            .find(|j| j.ready)
            .map(|j| (j.key.as_str(), j.percent))
    }
}

impl Render for ProgressHost {
    fn render(&mut self, _: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        let Some(job) = self.jobs.iter().rev().find(|j| j.ready) else {
            return div().absolute().into_any_element();
        };
        let key = job.key.clone();
        let t = cx.global::<Theme>();
        let value = job
            .percent
            .map_or_else(|| "Đang xử lý…".to_owned(), |p| format!("{p:.0}%"));
        let bar = div()
            .w_full()
            .h(px(6.))
            .bg(t.bg_tertiary)
            .rounded(Theme::RADIUS_FULL)
            .flex()
            .when(job.percent.is_none(), |d| d.justify_center())
            .child(
                div()
                    .rounded(Theme::RADIUS_FULL)
                    .bg(t.primary)
                    .h_full()
                    .w(relative(job.percent.unwrap_or(38.) / 100.)),
            );
        let cancel = Button::new("cancel-progress", "Hủy")
            .size(ButtonSize::Sm)
            .variant(ButtonVariant::Secondary)
            .on_click(cx.listener(move |this, _, _, cx| {
                this.hide(&key, cx);
                cx.emit(ProgressCancelled(key.clone()));
            }));
        let card = div()
            .occlude()
            .flex()
            .items_center()
            .gap(Theme::SPACE_LG)
            .w(px(440.))
            .max_w_full()
            .p(Theme::SPACE_LG)
            .rounded(Theme::RADIUS_LG)
            .font(t.font_sans.clone())
            .text_size(Theme::TEXT_SM)
            .shadow_lg()
            .bg(t.bg_secondary)
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .flex()
                    .flex_col()
                    .gap(Theme::SPACE_SM)
                    .child(
                        div()
                            .flex()
                            .justify_between()
                            .gap(Theme::SPACE_SM)
                            .child(
                                div()
                                    .truncate()
                                    .text_color(t.text_primary)
                                    .child(job.title.clone()),
                            )
                            .child(div().flex_shrink_0().text_color(t.info).child(value)),
                    )
                    .child(bar),
            )
            .child(
                div()
                    .debug_selector(|| "cancel-progress".into())
                    .child(cancel),
            );
        let layer = div()
            .absolute()
            .inset_0()
            .p(Theme::SPACE_XL)
            .flex()
            .items_center()
            .justify_center()
            .child(card);
        deferred(appear("progress-in", layer, t))
            .with_priority(3)
            .into_any_element()
    }
}
