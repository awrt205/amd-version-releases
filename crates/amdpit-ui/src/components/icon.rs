use std::time::Duration;

use gpui::{App, Hsla, Pixels, TimedTransformation, Window, prelude::*, px, svg};

use crate::{IconName, PerfMode, Theme};

#[derive(Debug, IntoElement)]
pub struct Icon {
    name: IconName,
    size: Pixels,
    color: Option<Hsla>,
    spinning: bool,
}

impl Icon {
    pub fn new(name: IconName) -> Self {
        Self {
            name,
            size: px(16.),
            color: None,
            spinning: false,
        }
    }

    pub fn size(mut self, size: Pixels) -> Self {
        self.size = size;
        self
    }

    pub fn color(mut self, color: Hsla) -> Self {
        self.color = Some(color);
        self
    }

    pub(super) fn spinning(mut self, spinning: bool) -> Self {
        self.spinning = spinning;
        self
    }

    fn theme_color(&self, theme: &Theme) -> Hsla {
        if matches!(
            self.name,
            IconName::Check | IconName::CheckCheck | IconName::Save | IconName::CircleCheck
        ) {
            theme.icon_success
        } else if matches!(
            self.name,
            IconName::RefreshCw
                | IconName::RotateCw
                | IconName::RotateCcw
                | IconName::LoaderCircle
                | IconName::Loader2
        ) {
            theme.icon_action
        } else if matches!(
            self.name,
            IconName::Settings
                | IconName::Settings2
                | IconName::Copy
                | IconName::ClipboardCopy
                | IconName::Pencil
        ) {
            theme.icon_edit
        } else {
            theme.text_secondary
        }
    }
}

impl RenderOnce for Icon {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let theme = cx.global::<Theme>();
        let color = self.color.unwrap_or_else(|| self.theme_color(theme));
        svg()
            .path(self.name.path())
            .size(self.size)
            .flex_shrink_0()
            .text_color(color)
            .when(
                self.spinning && !theme.reduced_motion && theme.perf_mode == PerfMode::Full,
                |glyph| {
                    glyph.with_timed_transformation(TimedTransformation::rotation(
                        Duration::from_secs(1),
                        Default::default(),
                    ))
                },
            )
    }
}
