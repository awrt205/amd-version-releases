use std::{fmt, time::Duration};

use gpui::{
    App, ClickEvent, ElementId, FontWeight, SharedString, TimedTransformation, Window, div,
    prelude::*, px, svg, transparent_black, white,
};

use crate::{Icon, PerfMode, Theme};

#[derive(Debug, Clone, Copy)]
pub enum ButtonVariant {
    Primary,
    Secondary,
    Ghost,
    Danger,
}

#[derive(Debug, Clone, Copy)]
pub enum ButtonSize {
    Sm,
    Md,
}

type ClickHandler = dyn Fn(&ClickEvent, &mut Window, &mut App);

#[derive(IntoElement)]
pub struct Button {
    id: ElementId,
    label: Option<SharedString>,
    variant: ButtonVariant,
    size: ButtonSize,
    icon: Option<Icon>,
    disabled: bool,
    loading: bool,
    on_click: Option<Box<ClickHandler>>,
}

impl fmt::Debug for Button {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Button")
            .field("id", &self.id)
            .field("label", &self.label)
            .finish_non_exhaustive()
    }
}

impl Button {
    pub fn new(id: impl Into<ElementId>, label: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            label: Some(label.into()),
            variant: ButtonVariant::Primary,
            size: ButtonSize::Md,
            icon: None,
            disabled: false,
            loading: false,
            on_click: None,
        }
    }

    pub(super) fn icon_only(id: impl Into<ElementId>, icon: Icon) -> Self {
        Self {
            label: None,
            ..Self::new(id, "").variant(ButtonVariant::Ghost).icon(icon)
        }
    }

    pub fn variant(mut self, variant: ButtonVariant) -> Self {
        self.variant = variant;
        self
    }

    pub fn size(mut self, size: ButtonSize) -> Self {
        self.size = size;
        self
    }

    pub fn icon(mut self, icon: Icon) -> Self {
        self.icon = Some(icon);
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    pub fn loading(mut self, loading: bool) -> Self {
        self.loading = loading;
        self
    }

    pub fn on_click(
        mut self,
        handler: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    ) -> Self {
        self.on_click = Some(Box::new(handler));
        self
    }
}

impl RenderOnce for Button {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let theme = cx.global::<Theme>();
        let (text_size, x, y, side) = match self.size {
            ButtonSize::Sm => (Theme::TEXT_SM, Theme::SPACE_MD, px(6.), px(30.)),
            ButtonSize::Md => (Theme::TEXT_MD, Theme::SPACE_LG, px(10.), px(36.)),
        };
        let (bg, fg, border, hover) = match self.variant {
            ButtonVariant::Primary => (
                Theme::primary_gradient(),
                white(),
                white().opacity(0.35),
                theme.primary_hover,
            ),
            ButtonVariant::Secondary => (
                theme.bg_secondary.into(),
                theme.text_secondary,
                theme.border,
                theme.bg_tertiary,
            ),
            ButtonVariant::Ghost => (
                transparent_black().into(),
                theme.text_secondary,
                theme.border,
                theme.bg_tertiary,
            ),
            ButtonVariant::Danger => (
                theme.danger.into(),
                white(),
                theme.danger.opacity(0.4),
                theme.danger,
            ),
        };
        let mut button = div()
            .id(self.id)
            .flex()
            .items_center()
            .justify_center()
            .gap(Theme::SPACE_SM)
            .rounded(Theme::RADIUS_MD)
            .font(theme.font_sans.clone())
            .font_weight(FontWeight::MEDIUM)
            .text_size(text_size)
            .text_color(fg)
            .whitespace_nowrap()
            .bg(bg)
            .border_1()
            .border_color(border);
        button = if self.label.is_some() {
            button.px(x).py(y)
        } else {
            button.size(side)
        };
        if self.disabled || self.loading {
            button = button.opacity(0.6);
        } else if let Some(handler) = self.on_click {
            button = button
                .cursor_pointer()
                .hover(move |s| s.bg(hover))
                .on_click(handler);
        }
        let icon = if self.loading {
            Some(Icon::RefreshCw)
        } else {
            self.icon
        };
        if let Some(icon) = icon {
            let color = match self.variant {
                ButtonVariant::Primary | ButtonVariant::Danger => fg,
                ButtonVariant::Secondary | ButtonVariant::Ghost => match icon {
                    Icon::Check => theme.icon_success,
                    Icon::RefreshCw => theme.icon_action,
                    Icon::Settings | Icon::Copy => theme.icon_edit,
                    Icon::X => fg,
                },
            };
            let mut glyph = svg().path(icon.path()).size(px(14.)).text_color(color);
            if self.loading && !theme.reduced_motion && theme.perf_mode == PerfMode::Full {
                glyph = glyph.with_timed_transformation(TimedTransformation::rotation(
                    Duration::from_secs(1),
                    Default::default(),
                ));
            }
            button = button.child(glyph);
        }
        button.children(self.label)
    }
}
