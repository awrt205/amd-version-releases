use std::fmt;

use gpui::{
    App, Div, ElementId, Role, SharedString, Stateful, Toggled, Window, div, prelude::*, px, white,
};

use crate::{Icon, IconName, Theme};

type ToggleHandler = dyn Fn(&bool, &mut Window, &mut App);

struct Toggle {
    id: ElementId,
    checked: bool,
    disabled: bool,
    label: Option<SharedString>,
    on_toggle: Option<Box<ToggleHandler>>,
}

impl fmt::Debug for Toggle {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Toggle")
            .field("id", &self.id)
            .field("checked", &self.checked)
            .field("disabled", &self.disabled)
            .finish_non_exhaustive()
    }
}

impl Toggle {
    fn new(id: impl Into<ElementId>, checked: bool) -> Self {
        Self {
            id: id.into(),
            checked,
            disabled: false,
            label: None,
            on_toggle: None,
        }
    }

    // The mark and its label share one hit target and one callback.
    fn row(self, role: Role, mixed: bool, mark: impl IntoElement, theme: &Theme) -> Stateful<Div> {
        let next = mixed || !self.checked;
        let row = div()
            .id(self.id)
            .role(role)
            .aria_toggled(if mixed {
                Toggled::Mixed
            } else {
                self.checked.into()
            })
            .aria_disabled(self.disabled)
            .flex()
            .items_center()
            .gap(Theme::SPACE_SM)
            .font(theme.font_sans.clone())
            .text_size(Theme::TEXT_SM)
            .text_color(theme.text_primary)
            .child(mark)
            .when_some(self.label, |row, label| {
                row.aria_label(label.clone()).child(label)
            });
        if self.disabled {
            row.opacity(0.6)
        } else {
            row.when_some(self.on_toggle, |row, handler| {
                row.cursor_pointer()
                    .on_click(move |_, window, cx| handler(&next, window, cx))
            })
        }
    }
}

/// A controlled checkbox. Clicking a mixed selection requests "select all".
#[derive(Debug, IntoElement)]
pub struct Checkbox {
    toggle: Toggle,
    indeterminate: bool,
}

impl Checkbox {
    pub fn new(id: impl Into<ElementId>, checked: bool) -> Self {
        Self {
            toggle: Toggle::new(id, checked),
            indeterminate: false,
        }
    }

    pub fn indeterminate(mut self, mixed: bool) -> Self {
        self.indeterminate = mixed;
        self
    }

    pub fn label(mut self, label: impl Into<SharedString>) -> Self {
        self.toggle.label = Some(label.into());
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.toggle.disabled = disabled;
        self
    }

    pub fn on_toggle(mut self, handler: impl Fn(&bool, &mut Window, &mut App) + 'static) -> Self {
        self.toggle.on_toggle = Some(Box::new(handler));
        self
    }
}

impl RenderOnce for Checkbox {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let t = cx.global::<Theme>();
        let active = self.toggle.checked || self.indeterminate;
        let mark = div()
            .size(px(18.))
            .flex_shrink_0()
            .flex()
            .items_center()
            .justify_center()
            .rounded(px(6.))
            .border_2()
            .border_color(if active { t.primary } else { t.border })
            .bg(if active { t.primary } else { t.bg_primary })
            .when(active, |mark| {
                let icon = if self.indeterminate {
                    IconName::Minus
                } else {
                    IconName::Check
                };
                mark.child(Icon::new(icon).size(px(14.)).color(white()))
            });
        self.toggle.row(Role::CheckBox, self.indeterminate, mark, t)
    }
}

#[derive(Debug, IntoElement)]
pub struct Switch(Toggle);

impl Switch {
    pub fn new(id: impl Into<ElementId>, checked: bool) -> Self {
        Self(Toggle::new(id, checked))
    }

    pub fn label(mut self, label: impl Into<SharedString>) -> Self {
        self.0.label = Some(label.into());
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.0.disabled = disabled;
        self
    }

    pub fn on_toggle(mut self, handler: impl Fn(&bool, &mut Window, &mut App) + 'static) -> Self {
        self.0.on_toggle = Some(Box::new(handler));
        self
    }
}

impl RenderOnce for Switch {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let t = cx.global::<Theme>();
        let track = div()
            .flex()
            .items_center()
            .flex_shrink_0()
            .w(px(44.))
            .h(px(24.))
            .px(px(3.))
            .rounded_full()
            .bg(if self.0.checked { t.primary } else { t.border })
            .when(self.0.checked, |track| track.justify_end())
            .child(div().size(px(18.)).rounded_full().bg(white()));
        self.0.row(Role::Switch, false, track, t)
    }
}
