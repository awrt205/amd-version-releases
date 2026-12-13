use std::{sync::Arc, time::Duration};

use amdpit_ui::{
    Assets, Badge, BadgeKind, Button, ButtonSize, ButtonVariant, Card, Checkbox, Divider,
    IconButton, IconName, PerfMode, RadioGroup, Switch, Tabs, Theme, ThemeMode, Tooltip,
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
                    .icon(IconName::Check)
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
                        IconButton::new("settings", IconName::Settings)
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
fn all_lucide_icons_load_and_render() {
    let renderer = SvgRenderer::new(Arc::new(Assets));
    let Ok(paths) = Assets.list("icons/") else {
        panic!("cannot list icon assets")
    };
    assert_eq!(paths.len(), 217);
    assert_eq!(paths.len(), IconName::ALL.len());
    assert!(matches!(Assets.load("icons/missing.svg"), Ok(None)));
    for icon in IconName::ALL {
        let Ok(Some(data)) = Assets.load(icon.path()) else {
            panic!("missing {icon:?}")
        };
        // An invalid coordinate (e.g. x-1) can silently collapse a line to a point.
        let svg = String::from_utf8_lossy(&data);
        for line in svg.lines().filter(|line| line.contains("<line ")) {
            for attr in ["x1=", "x2=", "y1=", "y2="] {
                assert!(line.contains(attr), "{icon:?} missing {attr} in {line}");
            }
        }
        assert!(renderer.render_single_frame(&data, 1.).is_ok(), "{icon:?}");
    }
}

#[derive(Default)]
struct Controls {
    checks: Vec<bool>,
    switches: Vec<bool>,
    choices: Vec<usize>,
    tabs: Vec<usize>,
}

impl Render for Controls {
    fn render(&mut self, _: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        let checked = self.checks.last().copied().unwrap_or(false);
        let enabled = self.switches.last().copied().unwrap_or(false);
        let check = || {
            cx.listener(|this, &value, _, cx| {
                this.checks.push(value);
                cx.notify();
            })
        };
        let switch = || {
            cx.listener(|this, &value, _, cx| {
                this.switches.push(value);
                cx.notify();
            })
        };
        let labels = ["A", "B", "C"];
        div()
            .size_full()
            .flex()
            .flex_col()
            .items_start()
            .child(sample(
                "check",
                Checkbox::new("check", checked)
                    .label("Check")
                    .on_toggle(check()),
            ))
            .child(sample(
                "mixed",
                Checkbox::new("mixed", false)
                    .indeterminate(true)
                    .on_toggle(check()),
            ))
            .child(sample(
                "check-off",
                Checkbox::new("check-off", false)
                    .disabled(true)
                    .on_toggle(check()),
            ))
            .child(sample(
                "switch",
                Switch::new("switch", enabled)
                    .label("Switch")
                    .on_toggle(switch()),
            ))
            .child(sample(
                "switch-off",
                Switch::new("switch-off", true)
                    .disabled(true)
                    .on_toggle(switch()),
            ))
            .child(
                RadioGroup::new("radio", labels, self.choices.last().copied().unwrap_or(0))
                    .on_change(cx.listener(|this, &index, _, cx| {
                        this.choices.push(index);
                        cx.notify();
                    })),
            )
            .child(
                Tabs::new("tabs", labels, self.tabs.last().copied().unwrap_or(0)).on_select(
                    cx.listener(|this, &index, _, cx| {
                        this.tabs.push(index);
                        cx.notify();
                    }),
                ),
            )
            .child(
                div()
                    .id("other")
                    .focusable()
                    .debug_selector(|| "other".into())
                    .child("Other focus target"),
            )
    }
}

fn controls(cx: &mut TestAppContext) -> (gpui::Entity<Controls>, &mut VisualTestContext) {
    cx.update(|cx| {
        Theme::init(cx, ThemeMode::Dark);
        Tabs::init(cx);
    });
    cx.add_window_view(|_, _| Controls::default())
}

fn click(cx: &mut VisualTestContext, selector: &'static str) {
    let center = bounds(cx, selector).center();
    cx.simulate_click(center, Default::default());
    cx.run_until_parked();
}

#[gpui::test]
fn checkbox_toggles_once_and_ignores_disabled(cx: &mut TestAppContext) {
    let (view, cx) = controls(cx);
    click(cx, "check");
    view.read_with(cx, |view, _| assert_eq!(view.checks, [true]));
    click(cx, "check-off");
    view.read_with(cx, |view, _| assert_eq!(view.checks, [true]));
    click(cx, "check");
    click(cx, "mixed");
    view.read_with(cx, |view, _| assert_eq!(view.checks, [true, false, true]));
}

#[gpui::test]
fn switch_toggles_once_and_ignores_disabled(cx: &mut TestAppContext) {
    let (view, cx) = controls(cx);
    click(cx, "switch");
    view.read_with(cx, |view, _| assert_eq!(view.switches, [true]));
    click(cx, "switch-off");
    view.read_with(cx, |view, _| assert_eq!(view.switches, [true]));
    click(cx, "switch");
    view.read_with(cx, |view, _| assert_eq!(view.switches, [true, false]));
}

#[gpui::test]
fn radio_reports_only_selection_changes(cx: &mut TestAppContext) {
    let (view, cx) = controls(cx);
    click(cx, "radio-2");
    click(cx, "radio-2");
    click(cx, "radio-0");
    view.read_with(cx, |view, _| assert_eq!(view.choices, [2, 0]));
}

#[gpui::test]
fn tabs_respond_to_click_and_focused_arrows(cx: &mut TestAppContext) {
    let (view, cx) = controls(cx);
    cx.simulate_keystrokes("right");
    view.read_with(cx, |view, _| assert!(view.tabs.is_empty()));
    click(cx, "tabs-1");
    view.read_with(cx, |view, _| assert_eq!(view.tabs, [1]));
    for key in ["right", "right", "left"] {
        cx.simulate_keystrokes(key);
        cx.run_until_parked();
    }
    view.read_with(cx, |view, _| assert_eq!(view.tabs, [1, 2, 0, 2]));
    click(cx, "other");
    cx.simulate_keystrokes("left");
    view.read_with(cx, |view, _| assert_eq!(view.tabs, [1, 2, 0, 2]));
}
