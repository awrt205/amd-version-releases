use crate::Theme;
use gpui::{AnyElement, App, Context, ElementId, SharedString, Window, div, prelude::*, px};
use std::fmt;

#[derive(IntoElement)]
pub struct Tooltip {
    id: ElementId,
    text: SharedString,
    trigger: AnyElement,
}

impl fmt::Debug for Tooltip {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Tooltip")
            .field("id", &self.id)
            .field("text", &self.text)
            .finish_non_exhaustive()
    }
}

impl Tooltip {
    pub fn new(
        id: impl Into<ElementId>,
        text: impl Into<SharedString>,
        trigger: impl IntoElement,
    ) -> Self {
        Self {
            id: id.into(),
            text: text.into(),
            trigger: trigger.into_any_element(),
        }
    }
}

impl RenderOnce for Tooltip {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        div()
            .id(self.id)
            .child(self.trigger)
            .tooltip(move |_, cx| cx.new(|_| TooltipContent(self.text.clone())).into())
    }
}

struct TooltipContent(SharedString);

impl Render for TooltipContent {
    fn render(&mut self, _: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        let t = cx.global::<Theme>();
        div()
            .debug_selector(|| "amdpit-tooltip".into())
            .bg(t.bg_secondary)
            .border_1()
            .border_color(t.border)
            .rounded(Theme::RADIUS_SM)
            .px(Theme::SPACE_SM)
            .py(px(4.))
            .max_w(px(320.))
            .font(t.font_sans.clone())
            .text_size(Theme::TEXT_XS)
            .text_color(t.text_primary)
            .child(self.0.clone())
    }
}
