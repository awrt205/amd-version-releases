use crate::Theme;
use gpui::{App, Window, div, prelude::*, px};

#[derive(Debug, IntoElement)]
pub struct Divider;

impl RenderOnce for Divider {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        div()
            .w_full()
            .flex_shrink_0()
            .h(px(1.))
            .bg(cx.global::<Theme>().border)
    }
}
