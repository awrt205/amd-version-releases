use crate::Theme;
use gpui::{App, FontWeight, SharedString, Window, div, prelude::*, px};

#[derive(Clone, Copy, Debug)]
pub enum BadgeKind {
    Pro,
    Free,
    Success,
    Warning,
    Danger,
    Neutral,
}

#[derive(Debug, IntoElement)]
pub struct Badge {
    kind: BadgeKind,
    label: SharedString,
}

impl Badge {
    pub fn new(kind: BadgeKind, label: impl Into<SharedString>) -> Self {
        Self {
            kind,
            label: label.into(),
        }
    }
}

impl RenderOnce for Badge {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let t = cx.global::<Theme>();
        let (bg, fg, border) = match self.kind {
            BadgeKind::Pro => (Theme::primary_gradient(), t.pro_color, t.pro_border),
            BadgeKind::Free => (t.free_bg.into(), t.text_secondary, t.free_border),
            BadgeKind::Success => (
                t.success.opacity(0.15).into(),
                t.text_positive,
                t.success.opacity(0.35),
            ),
            BadgeKind::Warning => (
                t.warning.opacity(0.18).into(),
                t.text_caution,
                t.warning.opacity(0.35),
            ),
            BadgeKind::Danger => (
                t.danger.opacity(0.16).into(),
                t.text_negative,
                t.danger.opacity(0.35),
            ),
            BadgeKind::Neutral => (t.bg_tertiary.into(), t.text_secondary, t.border),
        };
        div()
            .px(px(6.))
            .py(px(2.))
            .rounded(px(3.))
            .border_1()
            .border_color(border)
            .bg(bg)
            .text_color(fg)
            .font(t.font_sans.clone())
            .font_weight(FontWeight::SEMIBOLD)
            .text_size(px(10.))
            .whitespace_nowrap()
            .child(self.label)
    }
}
