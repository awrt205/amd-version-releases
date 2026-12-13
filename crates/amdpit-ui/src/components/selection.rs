use std::{fmt, rc::Rc};

use gpui::{App, Div, ElementId, Role, SharedString, Stateful, Window, div, prelude::*, px};

use crate::Theme;

type Handler = dyn Fn(&usize, &mut Window, &mut App);

pub(super) struct Selection {
    pub id: ElementId,
    pub labels: Vec<SharedString>,
    pub selected: usize,
    pub handler: Option<Rc<Handler>>,
}

impl fmt::Debug for Selection {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Selection")
            .field("id", &self.id)
            .field("labels", &self.labels)
            .field("selected", &self.selected)
            .finish_non_exhaustive()
    }
}

impl Selection {
    pub fn new(
        id: impl Into<ElementId>,
        labels: impl IntoIterator<Item = impl Into<SharedString>>,
        selected: usize,
    ) -> Self {
        Self {
            id: id.into(),
            labels: labels.into_iter().map(Into::into).collect(),
            selected,
            handler: None,
        }
    }

    pub fn item(&self, index: usize, label: SharedString) -> Stateful<Div> {
        let item = div()
            .id(index)
            .debug_selector(|| format!("{}-{index}", self.id))
            .aria_label(label)
            .flex()
            .items_center();
        if index != self.selected
            && let Some(handler) = &self.handler
        {
            let handler = handler.clone();
            item.cursor_pointer()
                .on_click(move |_, window, cx| handler(&index, window, cx))
        } else {
            item
        }
    }
}

#[derive(Debug, IntoElement)]
pub struct RadioGroup(Selection);

impl RadioGroup {
    pub fn new(
        id: impl Into<ElementId>,
        labels: impl IntoIterator<Item = impl Into<SharedString>>,
        selected: usize,
    ) -> Self {
        Self(Selection::new(id, labels, selected))
    }

    pub fn on_change(mut self, handler: impl Fn(&usize, &mut Window, &mut App) + 'static) -> Self {
        self.0.handler = Some(Rc::new(handler));
        self
    }
}

impl RenderOnce for RadioGroup {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let t = cx.global::<Theme>();
        let group = self.0;
        div()
            .id(group.id.clone())
            .role(Role::RadioGroup)
            .flex()
            .flex_col()
            .font(t.font_sans.clone())
            .text_size(Theme::TEXT_SM)
            .text_color(t.text_primary)
            .children(group.labels.iter().enumerate().map(|(index, label)| {
                let checked = group.selected == index;
                let mark = div()
                    .size(px(14.))
                    .flex_shrink_0()
                    .rounded_full()
                    .border_1()
                    .border_color(if checked { t.primary } else { t.text_muted })
                    .flex()
                    .items_center()
                    .justify_center()
                    .when(checked, |mark| {
                        mark.child(div().size(px(8.)).rounded_full().bg(t.primary))
                    });
                group
                    .item(index, label.clone())
                    .role(Role::RadioButton)
                    .aria_toggled(checked.into())
                    .rounded(Theme::RADIUS_SM)
                    .px(Theme::SPACE_SM)
                    .py(px(6.))
                    .gap(Theme::SPACE_SM)
                    .hover(|style| style.bg(t.bg_hover))
                    .child(mark)
                    .child(label.clone())
            }))
    }
}
