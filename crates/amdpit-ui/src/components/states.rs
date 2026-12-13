//! Loading skeleton, empty state, and error state leaf components (`RenderOnce`).

use std::fmt;

use gpui::{
    AnyElement, App, ClickEvent, ElementId, FontWeight, Length, Pixels, SharedString, Window, div,
    prelude::*, px, relative,
};

use crate::{Button, ButtonSize, ButtonVariant, Icon, IconName, Theme};

/// Placeholder block rendered while data is loading.
///
/// Uses static themed surfaces with zero background timers so idle CPU stays at 0%
/// and `PerfMode::Optimized` / `reduced_motion` are respected automatically.
#[derive(Debug, IntoElement)]
pub struct Skeleton {
    width: Length,
    height: Pixels,
    radius: Pixels,
    lines: usize,
    gap: Pixels,
}

impl Skeleton {
    /// Fixed-size rectangular skeleton block.
    pub fn rect(width: impl Into<Length>, height: Pixels) -> Self {
        Self {
            width: width.into(),
            height,
            radius: Theme::RADIUS_SM,
            lines: 1,
            gap: Theme::SPACE_SM,
        }
    }

    /// Full-width single-line text placeholder.
    pub fn text() -> Self {
        Self::rect(relative(1.), px(14.)).radius(px(6.))
    }

    /// Multi-line text paragraph placeholder (last line shortened to 70%).
    pub fn lines(count: usize) -> Self {
        Self {
            lines: count.max(1),
            ..Self::text()
        }
    }

    /// Circular avatar / icon placeholder.
    pub fn circle(diameter: Pixels) -> Self {
        Self::rect(diameter, diameter).radius(Theme::RADIUS_FULL)
    }

    pub fn width(mut self, width: impl Into<Length>) -> Self {
        self.width = width.into();
        self
    }

    pub fn height(mut self, height: Pixels) -> Self {
        self.height = height;
        self
    }

    pub fn radius(mut self, radius: Pixels) -> Self {
        self.radius = radius;
        self
    }

    pub fn gap(mut self, gap: Pixels) -> Self {
        self.gap = gap;
        self
    }
}

impl RenderOnce for Skeleton {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let theme = cx.global::<Theme>();
        let fill = theme.bg_tertiary;
        let border = theme.border;
        if self.lines <= 1 {
            return div()
                .w(self.width)
                .h(self.height)
                .rounded(self.radius)
                .bg(fill)
                .border_1()
                .border_color(border.opacity(0.4))
                .into_any_element();
        }
        let count = self.lines;
        div()
            .w(self.width)
            .flex()
            .flex_col()
            .gap(self.gap)
            .children((0..count).map(move |ix| {
                let width: Length = if ix + 1 == count && count > 1 {
                    relative(0.7).into()
                } else {
                    relative(1.).into()
                };
                div()
                    .w(width)
                    .h(self.height)
                    .rounded(self.radius)
                    .bg(fill)
                    .border_1()
                    .border_color(border.opacity(0.4))
            }))
            .into_any_element()
    }
}

/// Centered placeholder when a list, table, or search returns no items.
#[derive(IntoElement)]
pub struct EmptyState {
    icon: IconName,
    title: SharedString,
    description: Option<SharedString>,
    action: Option<AnyElement>,
}

impl fmt::Debug for EmptyState {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("EmptyState")
            .field("icon", &self.icon)
            .field("title", &self.title)
            .field("description", &self.description)
            .finish_non_exhaustive()
    }
}

impl EmptyState {
    pub fn new(title: impl Into<SharedString>) -> Self {
        Self {
            icon: IconName::Inbox,
            title: title.into(),
            description: None,
            action: None,
        }
    }

    pub fn icon(mut self, icon: IconName) -> Self {
        self.icon = icon;
        self
    }

    pub fn description(mut self, description: impl Into<SharedString>) -> Self {
        self.description = Some(description.into());
        self
    }

    pub fn action(mut self, action: impl IntoElement) -> Self {
        self.action = Some(action.into_any_element());
        self
    }
}

impl RenderOnce for EmptyState {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let theme = cx.global::<Theme>();
        div()
            .w_full()
            .flex()
            .flex_col()
            .items_center()
            .justify_center()
            .gap(Theme::SPACE_SM)
            .p(Theme::SPACE_XL)
            .rounded(Theme::RADIUS_LG)
            .bg(theme.bg_card)
            .border_1()
            .border_color(theme.border)
            .font(theme.font_sans.clone())
            .child(
                div()
                    .size(px(44.))
                    .rounded(Theme::RADIUS_FULL)
                    .bg(theme.bg_tertiary)
                    .flex()
                    .items_center()
                    .justify_center()
                    .child(Icon::new(self.icon).size(px(22.)).color(theme.text_muted)),
            )
            .child(
                div()
                    .text_size(Theme::TEXT_MD)
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(theme.text_primary)
                    .child(self.title),
            )
            .when_some(self.description, |box_div, desc| {
                box_div.child(
                    div()
                        .max_w(px(420.))
                        .text_size(Theme::TEXT_SM)
                        .text_color(theme.text_secondary)
                        .child(desc),
                )
            })
            .when_some(self.action, |box_div, action| {
                box_div.child(div().pt(px(4.)).child(action))
            })
    }
}

/// Centered error banner with optional detail text and retry action.
#[derive(IntoElement)]
pub struct ErrorState {
    icon: IconName,
    title: SharedString,
    message: Option<SharedString>,
    action: Option<AnyElement>,
}

impl fmt::Debug for ErrorState {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ErrorState")
            .field("icon", &self.icon)
            .field("title", &self.title)
            .field("message", &self.message)
            .finish_non_exhaustive()
    }
}

impl ErrorState {
    pub fn new(title: impl Into<SharedString>) -> Self {
        Self {
            icon: IconName::AlertTriangle,
            title: title.into(),
            message: None,
            action: None,
        }
    }

    pub fn icon(mut self, icon: IconName) -> Self {
        self.icon = icon;
        self
    }

    pub fn message(mut self, message: impl Into<SharedString>) -> Self {
        self.message = Some(message.into());
        self
    }

    pub fn action(mut self, action: impl IntoElement) -> Self {
        self.action = Some(action.into_any_element());
        self
    }

    /// Convenience helper attaching a themed retry button.
    pub fn on_retry(
        mut self,
        id: impl Into<ElementId>,
        label: impl Into<SharedString>,
        handler: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    ) -> Self {
        self.action = Some(
            Button::new(id, label)
                .variant(ButtonVariant::Secondary)
                .size(ButtonSize::Sm)
                .icon(IconName::RefreshCw)
                .on_click(handler)
                .into_any_element(),
        );
        self
    }
}

impl RenderOnce for ErrorState {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let theme = cx.global::<Theme>();
        div()
            .w_full()
            .flex()
            .flex_col()
            .items_center()
            .justify_center()
            .gap(Theme::SPACE_SM)
            .p(Theme::SPACE_XL)
            .rounded(Theme::RADIUS_LG)
            .bg(theme.danger.opacity(0.06))
            .border_1()
            .border_color(theme.danger.opacity(0.35))
            .font(theme.font_sans.clone())
            .child(
                div()
                    .size(px(44.))
                    .rounded(Theme::RADIUS_FULL)
                    .bg(theme.danger.opacity(0.14))
                    .flex()
                    .items_center()
                    .justify_center()
                    .child(Icon::new(self.icon).size(px(22.)).color(theme.danger)),
            )
            .child(
                div()
                    .text_size(Theme::TEXT_MD)
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(theme.text_negative)
                    .child(self.title),
            )
            .when_some(self.message, |box_div, msg| {
                box_div.child(
                    div()
                        .max_w(px(460.))
                        .text_size(Theme::TEXT_SM)
                        .text_color(theme.text_secondary)
                        .child(msg),
                )
            })
            .when_some(self.action, |box_div, action| {
                box_div.child(div().pt(px(4.)).child(action))
            })
    }
}
