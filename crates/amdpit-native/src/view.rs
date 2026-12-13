use gpui::{
    App, Context, IntoElement, RenderOnce, SharedString, Window, div, prelude::*, px, rgba,
    uniform_list,
};

use crate::protocol::{
    FloatingCardAccountItem, FloatingCardAction, QuotaMetric, ThemeMode,
};
use crate::state::FloatingCardModel;

struct Palette {
    surface: u32,
    card: u32,
    card_active: u32,
    border: u32,
    text: u32,
    muted: u32,
    accent: u32,
    good: u32,
    warn: u32,
    danger: u32,
}

fn palette_for(theme: ThemeMode, opacity: f64) -> Palette {
    let alpha = ((opacity.clamp(0.4, 1.0) * 255.0).round() as u32) & 0xff;
    let card_alpha = (((opacity.clamp(0.4, 1.0) * 0.92) * 255.0).round() as u32) & 0xff;
    match theme {
        ThemeMode::Dark => Palette {
            surface: (0x0f172a << 8) | alpha,
            card: (0x1e293b << 8) | card_alpha,
            card_active: (0x1d3557 << 8) | card_alpha,
            border: 0x334155cc,
            text: 0xf8fafcff,
            muted: 0x94a3b8ff,
            accent: 0x38bdf8ff,
            good: 0x22c55eff,
            warn: 0xf59e0bff,
            danger: 0xef4444ff,
        },
        ThemeMode::Light => Palette {
            surface: (0xf8fafc << 8) | alpha,
            card: (0xffffff << 8) | card_alpha,
            card_active: (0xe0f2fe << 8) | card_alpha,
            border: 0xcbd5e1cc,
            text: 0x0f172aff,
            muted: 0x64748bff,
            accent: 0x0284c7ff,
            good: 0x16a34aff,
            warn: 0xd97706ff,
            danger: 0xdc2626ff,
        },
    }
}

#[derive(IntoElement)]
struct QuotaBarPill {
    metric: QuotaMetric,
    text_color: u32,
    muted_color: u32,
    bar_color: u32,
}

impl RenderOnce for QuotaBarPill {
    fn render(self, _window: &mut Window, _cx: &mut App) -> impl IntoElement {
        let pct = self.metric.percent.clamp(0.0, 100.0);
        let label = SharedString::from(self.metric.label);
        let pct_text = SharedString::from(format!("{:.0}%", pct));
        div()
            .flex()
            .flex_col()
            .gap(px(2.0))
            .w_full()
            .child(
                div()
                    .flex()
                    .justify_between()
                    .items_center()
                    .text_xs()
                    .child(div().text_color(rgba(self.muted_color)).child(label))
                    .child(div().text_color(rgba(self.text_color)).child(pct_text)),
            )
            .child(
                div()
                    .h(px(4.0))
                    .w_full()
                    .rounded_full()
                    .bg(rgba(0x64748b44))
                    .overflow_hidden()
                    .child(
                        div()
                            .h_full()
                            .w(gpui::relative(pct / 100.0))
                            .rounded_full()
                            .bg(rgba(self.bar_color)),
                    ),
            )
    }
}

fn bar_color_for(pct: f32, pal: &Palette) -> u32 {
    if pct >= 50.0 {
        pal.good
    } else if pct >= 20.0 {
        pal.warn
    } else {
        pal.danger
    }
}

impl gpui::Render for FloatingCardModel {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let pal = palette_for(self.snapshot.theme, self.snapshot.background_opacity);
        let platform_label = self
            .snapshot
            .platforms
            .iter()
            .find(|p| p.id == self.snapshot.selected_platform)
            .map(|p| p.label.clone())
            .unwrap_or_else(|| self.snapshot.selected_platform.0.clone());

        let header = div()
            .flex()
            .items_center()
            .justify_between()
            .gap_1()
            .px_2()
            .py_1()
            .border_b_1()
            .border_color(rgba(pal.border))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap_1()
                    .child(
                        div()
                            .id("fc-prev-platform")
                            .px_1()
                            .rounded_sm()
                            .cursor_pointer()
                            .text_xs()
                            .text_color(rgba(pal.muted))
                            .child("<")
                            .on_click(cx.listener(|this, _, _, cx| this.cycle_platform(-1, cx))),
                    )
                    .child(
                        div()
                            .text_sm()
                            .text_color(rgba(pal.text))
                            .child(SharedString::from(platform_label)),
                    )
                    .child(
                        div()
                            .id("fc-next-platform")
                            .px_1()
                            .rounded_sm()
                            .cursor_pointer()
                            .text_xs()
                            .text_color(rgba(pal.muted))
                            .child(">")
                            .on_click(cx.listener(|this, _, _, cx| this.cycle_platform(1, cx))),
                    ),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap_1()
                    .child(
                        div()
                            .id("fc-refresh")
                            .px_1()
                            .rounded_sm()
                            .cursor_pointer()
                            .text_xs()
                            .text_color(rgba(pal.accent))
                            .child(if self.busy_platform { "..." } else { "↻" })
                            .on_click(cx.listener(|this, _, _, cx| {
                                let platform = this.snapshot.selected_platform.clone();
                                this.send_action(
                                    FloatingCardAction::RefreshPlatform { platform },
                                    cx,
                                );
                            })),
                    )
                    .child(
                        div()
                            .id("fc-opacity")
                            .px_1()
                            .rounded_sm()
                            .cursor_pointer()
                            .text_xs()
                            .text_color(rgba(pal.muted))
                            .child("◐")
                            .on_click(cx.listener(|this, _, _, cx| {
                                let next_opacity = this.next_opacity();
                                this.send_action(
                                    FloatingCardAction::CycleOpacity { next_opacity },
                                    cx,
                                );
                            })),
                    )
                    .child(
                        div()
                            .id("fc-minimal")
                            .px_1()
                            .rounded_sm()
                            .cursor_pointer()
                            .text_xs()
                            .text_color(rgba(pal.muted))
                            .child(if self.snapshot.minimal { "+" } else { "−" })
                            .on_click(cx.listener(|this, _, _, cx| {
                                let minimal = !this.snapshot.minimal;
                                this.send_action(FloatingCardAction::ToggleMinimal { minimal }, cx);
                            })),
                    )
                    .child(
                        div()
                            .id("fc-pin")
                            .px_1()
                            .rounded_sm()
                            .cursor_pointer()
                            .text_xs()
                            .text_color(rgba(if self.snapshot.always_on_top {
                                pal.accent
                            } else {
                                pal.muted
                            }))
                            .child("📌")
                            .on_click(cx.listener(|this, _, _, cx| {
                                let enabled = !this.snapshot.always_on_top;
                                this.send_action(
                                    FloatingCardAction::ToggleAlwaysOnTop { enabled },
                                    cx,
                                );
                            })),
                    )
                    .child(
                        div()
                            .id("fc-open-main")
                            .px_1()
                            .rounded_sm()
                            .cursor_pointer()
                            .text_xs()
                            .text_color(rgba(pal.muted))
                            .child("↗")
                            .on_click(cx.listener(|this, _, _, cx| {
                                let platform = this.snapshot.selected_platform.clone();
                                this.send_action(
                                    FloatingCardAction::OpenMainWindow { platform },
                                    cx,
                                );
                            })),
                    )
                    .child(
                        div()
                            .id("fc-close")
                            .px_1()
                            .rounded_sm()
                            .cursor_pointer()
                            .text_xs()
                            .text_color(rgba(pal.danger))
                            .child("×")
                            .on_click(cx.listener(|this, _, window, cx| {
                                if this.snapshot.confirm_on_close && !this.confirm_close_open {
                                    this.confirm_close_open = true;
                                    cx.notify();
                                } else {
                                    this.send_action(FloatingCardAction::RequestClose, cx);
                                    window.remove_window();
                                }
                            })),
                    ),
            );

        let account_count = self.snapshot.accounts.len();
        let list_view = if account_count == 0 {
            div()
                .flex_1()
                .flex()
                .items_center()
                .justify_center()
                .p_3()
                .text_xs()
                .text_color(rgba(pal.muted))
                .child("Chưa có tài khoản trên nền tảng này.")
                .into_any_element()
        } else {
            uniform_list(
                "floating-card-accounts",
                account_count,
                cx.processor(move |this, range: std::ops::Range<usize>, _window, cx| {
                    let pal = palette_for(this.snapshot.theme, this.snapshot.background_opacity);
                    let mut rows = Vec::with_capacity(range.len());
                    for idx in range {
                        if let Some(account) = this.snapshot.accounts.get(idx) {
                            rows.push(render_account_row(this, account, idx, &pal, cx));
                        }
                    }
                    rows
                }),
            )
            .flex_1()
            .h_full()
            .into_any_element()
        };

        div()
            .flex()
            .flex_col()
            .size_full()
            .rounded_xl()
            .border_1()
            .border_color(rgba(pal.border))
            .bg(rgba(pal.surface))
            .text_color(rgba(pal.text))
            .overflow_hidden()
            .child(header)
            .when_some(self.snapshot.instance_context.clone(), |el, ctx| {
                el.child(
                    div()
                        .px_2()
                        .py_1()
                        .text_xs()
                        .text_color(rgba(pal.accent))
                        .child(SharedString::from(format!("Phiên bản: {}", ctx.instance_name))),
                )
            })
            .when_some(
                self.snapshot
                    .client_init_status
                    .clone()
                    .filter(|s| s.active),
                |el, init| {
                    el.child(
                        div()
                            .px_2()
                            .py_1()
                            .text_xs()
                            .text_color(rgba(pal.warn))
                            .child(SharedString::from(init.label)),
                    )
                },
            )
            .when_some(self.last_error.clone(), |el, err| {
                el.child(
                    div()
                        .px_2()
                        .py_1()
                        .text_xs()
                        .text_color(rgba(pal.danger))
                        .child(SharedString::from(err)),
                )
            })
            .child(list_view)
            .when(self.confirm_close_open, |el| {
                el.child(
                    div()
                        .flex()
                        .items_center()
                        .justify_between()
                        .gap_2()
                        .px_2()
                        .py_1()
                        .border_t_1()
                        .border_color(rgba(pal.border))
                        .child(
                            div()
                                .text_xs()
                                .text_color(rgba(pal.text))
                                .child("Ẩn thẻ nổi?"),
                        )
                        .child(
                            div()
                                .flex()
                                .gap_1()
                                .child(
                                    div()
                                        .id("fc-close-cancel")
                                        .px_2()
                                        .py_0p5()
                                        .rounded_sm()
                                        .cursor_pointer()
                                        .text_xs()
                                        .text_color(rgba(pal.muted))
                                        .child("Hủy")
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.confirm_close_open = false;
                                            cx.notify();
                                        })),
                                )
                                .child(
                                    div()
                                        .id("fc-close-confirm")
                                        .px_2()
                                        .py_0p5()
                                        .rounded_sm()
                                        .cursor_pointer()
                                        .text_xs()
                                        .bg(rgba(pal.danger))
                                        .text_color(rgba(0xffffffff))
                                        .child("Ẩn")
                                        .on_click(cx.listener(|this, _, window, cx| {
                                            this.confirm_close_open = false;
                                            this.send_action(FloatingCardAction::RequestClose, cx);
                                            window.remove_window();
                                        })),
                                ),
                        ),
                )
            })
    }
}

fn render_account_row(
    model: &FloatingCardModel,
    account: &FloatingCardAccountItem,
    idx: usize,
    pal: &Palette,
    cx: &mut Context<FloatingCardModel>,
) -> impl IntoElement + use<> {
    let label = if model.snapshot.privacy_mode {
        account.masked_name.clone()
    } else {
        account.display_name.clone()
    };
    let is_busy = model.busy_account_id.as_ref() == Some(&account.id);
    let account_id_switch = account.id.clone();
    let account_id_refresh = account.id.clone();
    let card_bg = if account.is_current {
        pal.card_active
    } else {
        pal.card
    };

    let quotas: Vec<QuotaBarPill> = account
        .quotas
        .iter()
        .take(if model.snapshot.minimal { 1 } else { 3 })
        .cloned()
        .map(|metric| QuotaBarPill {
            bar_color: bar_color_for(metric.percent, pal),
            metric,
            text_color: pal.text,
            muted_color: pal.muted,
        })
        .collect();

    div()
        .id(("fc-acc", idx))
        .mx_2()
        .my_1()
        .p_2()
        .rounded_lg()
        .border_1()
        .border_color(rgba(if account.is_current {
            pal.accent
        } else {
            pal.border
        }))
        .bg(rgba(card_bg))
        .flex()
        .flex_col()
        .gap_1()
        .child(
            div()
                .flex()
                .items_center()
                .justify_between()
                .gap_1()
                .child(
                    div()
                        .text_xs()
                        .text_color(rgba(pal.text))
                        .truncate()
                        .child(SharedString::from(label)),
                )
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap_1()
                        .when(!account.is_current, |row| {
                            row.child(
                                div()
                                    .id(("fc-switch", idx))
                                    .px_1()
                                    .rounded_sm()
                                    .cursor_pointer()
                                    .text_xs()
                                    .bg(rgba(pal.accent))
                                    .text_color(rgba(0x0f172aff))
                                    .child(if is_busy { "..." } else { "Dùng" })
                                    .on_click(cx.listener(move |this, _, _, cx| {
                                        let platform = this.snapshot.selected_platform.clone();
                                        this.send_action(
                                            FloatingCardAction::SwitchAccount {
                                                platform,
                                                account_id: account_id_switch.clone(),
                                            },
                                            cx,
                                        );
                                    })),
                            )
                        })
                        .child(
                            div()
                                .id(("fc-ref-acc", idx))
                                .px_1()
                                .rounded_sm()
                                .cursor_pointer()
                                .text_xs()
                                .text_color(rgba(pal.muted))
                                .child("↻")
                                .on_click(cx.listener(move |this, _, _, cx| {
                                    let platform = this.snapshot.selected_platform.clone();
                                    this.send_action(
                                        FloatingCardAction::RefreshAccount {
                                            platform,
                                            account_id: account_id_refresh.clone(),
                                        },
                                        cx,
                                    );
                                })),
                        ),
                ),
        )
        .children(quotas)
}
