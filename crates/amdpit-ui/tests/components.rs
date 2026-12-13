use std::{sync::Arc, time::Duration};

use amdpit_ui::{
    Assets, Badge, BadgeKind, Button, ButtonSize, ButtonVariant, Card, Divider, Icon, IconButton,
    PerfMode, Theme, ThemeMode, Tooltip,
};
use gpui::{
    AssetSource, Bounds, Context, Hsla, Pixels, SvgRenderer, TestAppContext, VisualTestContext,
    Window, div, prelude::*, px, rgb,
};

#[derive(Default)]
struct Showcase {
    clicks: usize,
    rendered_color: Option<Hsla>,
    renders: usize,
}

fn sample(name: &'static str, child: impl IntoElement) -> impl IntoElement {
    div().debug_selector(|| name.into()).child(child)
}

impl Render for Showcase {
    fn render(&mut self, _: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        self.renders += 1;
        let color = cx.global::<Theme>().bg_primary;
        self.rendered_color = Some(color);
        let count = || cx.listener(|this, _, _, _| this.clicks += 1);
        div()
            .flex()
            .flex_col()
            .items_start()
            .size_full()
            .bg(color)
            .child(sample(
                "button",
                Button::new("save", "Save")
                    .icon(Icon::Check)
                    .on_click(count()),
            ))
            .child(sample(
                "disabled",
                Button::new("off", "Disabled")
                    .disabled(true)
                    .on_click(count()),
            ))
            .child(sample(
                "loading",
                Button::new("busy", "Busy").loading(true).on_click(count()),
            ))
            .child(sample(
                "tooltip",
                Tooltip::new(
                    "hint",
                    "Settings",
                    sample(
                        "icon",
                        IconButton::new("settings", Icon::Settings)
                            .size(ButtonSize::Sm)
                            .on_click(count()),
                    ),
                ),
            ))
            .child(sample("badge", Badge::new(BadgeKind::Pro, "Pro")))
            .child(sample(
                "card",
                Card::new()
                    .title("Plan")
                    .child(Badge::new(BadgeKind::Free, "Free"))
                    .child(Button::new("cancel", "Cancel").variant(ButtonVariant::Danger)),
            ))
            .child(
                div()
                    .w(px(120.))
                    .debug_selector(|| "divider".into())
                    .child(Divider),
            )
    }
}

fn setup(cx: &mut TestAppContext) -> (gpui::Entity<Showcase>, &mut VisualTestContext) {
    cx.update(|cx| Theme::init(cx, ThemeMode::Light));
    cx.add_window_view(|_, _| Showcase::default())
}

fn bounds(cx: &mut VisualTestContext, name: &'static str) -> Bounds<Pixels> {
    let Some(bounds) = cx.debug_bounds(name) else {
        panic!("missing {name}")
    };
    assert!(
        bounds.size.width > px(0.) && bounds.size.height > px(0.),
        "{name}: {bounds:?}"
    );
    bounds
}

#[gpui::test]
fn all_components_have_layout(cx: &mut TestAppContext) {
    let (_, cx) = setup(cx);
    for name in ["button", "icon", "badge", "card", "tooltip", "divider"] {
        bounds(cx, name);
    }
    assert_eq!(bounds(cx, "divider").size.height, px(1.));
    assert_eq!(bounds(cx, "icon").size.width, px(30.));
}

#[gpui::test]
fn click_once_and_ignore_disabled_and_loading(cx: &mut TestAppContext) {
    let (view, cx) = setup(cx);
    for (name, expected) in [("button", 1), ("disabled", 1), ("loading", 1), ("icon", 2)] {
        let center = bounds(cx, name).center();
        cx.simulate_click(center, Default::default());
        cx.run_until_parked();
        assert_eq!(
            view.read_with(cx, |view, _| view.clicks),
            expected,
            "{name}"
        );
    }
}

#[gpui::test]
fn hover_shows_native_tooltip(cx: &mut TestAppContext) {
    let (_, cx) = setup(cx);
    let center = bounds(cx, "icon").center();
    assert!(cx.debug_bounds("amdpit-tooltip").is_none());
    cx.simulate_mouse_move(center, None, Default::default());
    cx.run_until_parked();
    cx.executor().advance_clock(Duration::from_millis(500));
    cx.run_until_parked();
    bounds(cx, "amdpit-tooltip");
}

#[gpui::test]
fn global_palette_change_redraws_view(cx: &mut TestAppContext) {
    cx.update(|cx| {
        let mut theme = Theme::light();
        theme.perf_mode = PerfMode::Full;
        theme.reduced_motion = true;
        cx.set_global(theme);
    });
    let (view, cx) = cx.add_window_view(|_, _| Showcase::default());
    let before = view.read_with(cx, |view, _| {
        assert_eq!(view.rendered_color, Some(rgb(0xf6f5f2).into()));
        view.renders
    });
    cx.cx.update(|cx| Theme::init(cx, ThemeMode::Dark));
    cx.run_until_parked();
    view.read_with(cx, |view, cx| {
        assert!(view.renders > before);
        assert_eq!(view.rendered_color, Some(rgb(0x0f172a).into()));
        assert_eq!(cx.global::<Theme>().perf_mode, PerfMode::Full);
        assert!(cx.global::<Theme>().reduced_motion);
    });
}

#[gpui::test]
fn assets_are_five_renderable_icons() {
    let renderer = SvgRenderer::new(Arc::new(Assets));
    assert!(matches!(Assets.list("icons/"), Ok(paths) if paths.len() == 5));
    assert!(matches!(Assets.load("icons/missing.svg"), Ok(None)));
    for icon in [
        Icon::X,
        Icon::Check,
        Icon::RefreshCw,
        Icon::Settings,
        Icon::Copy,
    ] {
        let Ok(Some(data)) = Assets.load(icon.path()) else {
            panic!("missing {icon:?}")
        };
        assert!(renderer.render_single_frame(&data, 1.).is_ok(), "{icon:?}");
    }
}
