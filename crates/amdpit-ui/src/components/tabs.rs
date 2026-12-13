use std::rc::Rc;

use gpui::{
    App, ElementId, FontWeight, KeyBinding, Role, SharedString, Window, actions, div, prelude::*,
    px, rgb,
};

use super::selection::Selection;
use crate::Theme;

actions!(amdpit_tabs, [PreviousTab, NextTab]);

const CONTEXT: &str = "AmdpitTabs";

/// Call `Tabs::init(cx)` once at app startup. The selected index belongs to the view.
#[derive(Debug, IntoElement)]
pub struct Tabs(Selection);

impl Tabs {
    pub fn init(cx: &mut App) {
        cx.bind_keys([
            KeyBinding::new("left", PreviousTab, Some(CONTEXT)),
            KeyBinding::new("right", NextTab, Some(CONTEXT)),
        ]);
    }

    pub fn new(
        id: impl Into<ElementId>,
        labels: impl IntoIterator<Item = impl Into<SharedString>>,
        selected: usize,
    ) -> Self {
        Self(Selection::new(id, labels, selected))
    }

    pub fn on_select(mut self, handler: impl Fn(&usize, &mut Window, &mut App) + 'static) -> Self {
        self.0.handler = Some(Rc::new(handler));
        self
    }
}

impl RenderOnce for Tabs {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let t = cx.global::<Theme>();
        let tabs = self.0;
        let mut bar = div()
            .id(tabs.id.clone())
            .role(Role::TabList)
            .focusable()
            .key_context(CONTEXT)
            .flex()
            .items_center()
            .gap(Theme::SPACE_SM)
            .p(Theme::SPACE_SM)
            .rounded(Theme::RADIUS_XL)
            .bg(t.bg_card)
            .border_1()
            .border_color(t.border)
            .focus_visible(|style| style.border_color(t.primary))
            .font(t.font_sans.clone())
            .text_size(Theme::TEXT_SM)
            .font_weight(FontWeight::SEMIBOLD);

        // Compute neighbours from the current frame. Never index an empty or shortened list.
        let len = tabs.labels.len();
        if len > 1
            && let Some(handler) = &tabs.handler
        {
            let previous = if tabs.selected == 0 || tabs.selected >= len {
                len - 1
            } else {
                tabs.selected - 1
            };
            let next = if tabs.selected >= len - 1 {
                0
            } else {
                tabs.selected + 1
            };
            let backward = handler.clone();
            let forward = handler.clone();
            bar = bar
                .on_action(move |_: &PreviousTab, window, cx| backward(&previous, window, cx))
                .on_action(move |_: &NextTab, window, cx| forward(&next, window, cx));
        }
        bar.children(tabs.labels.iter().enumerate().map(|(index, label)| {
            let active = tabs.selected == index;
            tabs.item(index, label.clone())
                .role(Role::Tab)
                .aria_selected(active)
                .h(px(42.))
                .px(Theme::SPACE_LG)
                .rounded(px(16.))
                .whitespace_nowrap()
                .text_color(t.text_secondary)
                .when(active, |tab| {
                    tab.aria_active_descendant()
                        .bg(rgb(0x1d4ed8).opacity(0.08))
                        .text_color(t.primary)
                })
                .when(!active, |tab| {
                    tab.hover(|style| style.bg(t.bg_hover).text_color(t.text_primary))
                })
                .child(label.clone())
        }))
    }
}
