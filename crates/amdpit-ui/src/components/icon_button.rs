use gpui::{App, ClickEvent, ElementId, Window, prelude::*};

use super::{Button, ButtonSize};
use crate::IconName;

#[derive(Debug, IntoElement)]
pub struct IconButton(Button);

impl IconButton {
    pub fn new(id: impl Into<ElementId>, icon: IconName) -> Self {
        Self(Button::icon_only(id, icon))
    }

    pub fn size(self, size: ButtonSize) -> Self {
        Self(self.0.size(size))
    }

    pub fn disabled(self, disabled: bool) -> Self {
        Self(self.0.disabled(disabled))
    }

    pub fn on_click(self, handler: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Self {
        Self(self.0.on_click(handler))
    }
}

impl RenderOnce for IconButton {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        self.0
    }
}
