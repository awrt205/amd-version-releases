use crate::Theme;
use gpui::{AnyElement, App, FontWeight, SharedString, Window, div, prelude::*};
use std::fmt;

#[derive(Default, IntoElement)]
pub struct Card {
    title: Option<SharedString>,
    children: Vec<AnyElement>,
}

impl fmt::Debug for Card {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Card")
            .field("title", &self.title)
            .finish_non_exhaustive()
    }
}

impl Card {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn title(mut self, title: impl Into<SharedString>) -> Self {
        self.title = Some(title.into());
        self
    }
}

impl ParentElement for Card {
    fn extend(&mut self, elements: impl IntoIterator<Item = AnyElement>) {
        self.children.extend(elements);
    }
}

impl RenderOnce for Card {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let t = cx.global::<Theme>();
        div()
            .flex()
            .flex_col()
            .flex_shrink_0()
            .gap(Theme::SPACE_MD)
            .p(Theme::SPACE_LG)
            .rounded(Theme::RADIUS_LG)
            .bg(t.bg_card)
            .border_1()
            .border_color(t.border)
            .font(t.font_sans.clone())
            .text_size(Theme::TEXT_MD)
            .text_color(t.text_primary)
            .when_some(self.title, |card, title| {
                card.child(div().font_weight(FontWeight::SEMIBOLD).child(title))
            })
            .children(self.children)
    }
}
