use amdpit_ui::{
    ButtonVariant, Modal, ModalAction, ModalHost, MultiSelect, PerfMode, Popover,
    ProgressCancelled, ProgressHost, Select, Theme, ThemeMode, ToastHost, ToastKind, confirm,
    overlay_motion,
};
use gpui::{
    Bounds, Context, Entity, FocusHandle, Pixels, TestAppContext, VisualTestContext, Window, div,
    point, prelude::*, px,
};
use std::{cell::Cell, rc::Rc, time::Duration};

#[derive(Clone)]
struct Root {
    outside: FocusHandle,
    popup: Entity<Popover>,
    single: Entity<Select<usize>>,
    multi: Entity<MultiSelect<usize>>,
    modal: Entity<ModalHost>,
    toasts: Entity<ToastHost>,
    progress: Entity<ProgressHost>,
}

impl Render for Root {
    fn render(&mut self, _: &mut Window, _: &mut Context<'_, Self>) -> impl IntoElement {
        div()
            .size_full()
            .child(div().id("outside").track_focus(&self.outside).size(px(40.)))
            .child(
                div()
                    .absolute()
                    .top(px(60.))
                    .left(px(24.))
                    .w(px(240.))
                    .debug_selector(|| "single".into())
                    .child(self.single.clone()),
            )
            .child(
                div()
                    .absolute()
                    .top(px(60.))
                    .left(px(300.))
                    .w(px(240.))
                    .debug_selector(|| "multi".into())
                    .child(self.multi.clone()),
            )
            .child(
                div()
                    .absolute()
                    .bottom(px(5.))
                    .left(px(20.))
                    .w(px(150.))
                    .debug_selector(|| "trigger".into())
                    .child(self.popup.clone()),
            )
            .child(self.modal.clone())
            .child(self.progress.clone())
            .child(self.toasts.clone())
    }
}
fn mount(cx: &mut TestAppContext) -> (Root, &mut VisualTestContext) {
    cx.update(|cx| Theme::init(cx, ThemeMode::Light));
    let (root, cx) = cx.add_window_view(|w, cx| Root {
        outside: cx.focus_handle().tab_stop(true),
        popup: cx.new(|cx| {
            Popover::new(
                "Mở",
                |_, _| div().w(px(180.)).h(px(80.)).child("Nội dung"),
                cx,
            )
        }),
        single: cx.new(|cx| {
            Select::new(
                "Chọn",
                (0..200).map(|i| (i, format!("Mục {i}"))),
                true,
                w,
                cx,
            )
        }),
        multi: cx.new(|cx| {
            MultiSelect::new("Thẻ", (0..4).map(|i| (i, format!("Thẻ {i}"))), false, w, cx)
        }),
        modal: cx.new(|_| ModalHost::default()),
        toasts: cx.new(|_| ToastHost::default()),
        progress: cx.new(|_| ProgressHost::default()),
    });
    let root = root.read_with(cx, |v, _| v.clone());
    cx.update(|w, cx| {
        w.activate_window();
        root.outside.focus(w, cx);
    });
    cx.run_until_parked();
    (root, cx)
}
fn rect(cx: &mut VisualTestContext, name: &'static str) -> Bounds<Pixels> {
    cx.debug_bounds(name)
        .unwrap_or_else(|| panic!("missing {name}"))
}
fn click(cx: &mut VisualTestContext, name: &'static str) {
    let point = rect(cx, name).center();
    cx.simulate_click(point, Default::default());
    cx.run_until_parked();
}
fn advance(cx: &mut VisualTestContext, ms: u64) {
    cx.executor().advance_clock(Duration::from_millis(ms));
    cx.run_until_parked();
}

#[gpui::test]
fn popover_flips_and_dismisses(cx: &mut TestAppContext) {
    let (root, cx) = mount(cx);
    click(cx, "trigger");
    assert!(root.popup.read_with(cx, |p, _| p.is_open()));
    assert!(rect(cx, "popup-panel").bottom() <= rect(cx, "trigger").top());
    click(cx, "popup-panel");
    assert!(root.popup.read_with(cx, |p, _| p.is_open()));
    cx.simulate_click(point(px(10.), px(10.)), Default::default());
    cx.run_until_parked();
    assert!(!root.popup.read_with(cx, |p, _| p.is_open()));
    click(cx, "trigger");
    cx.simulate_keystrokes("escape");
    assert!(!root.popup.read_with(cx, |p, _| p.is_open()));
}

#[gpui::test]
fn menu_leaves_trigger_visible_in_short_window(cx: &mut TestAppContext) {
    let (_, cx) = mount(cx);
    cx.simulate_resize(gpui::size(px(720.), px(380.)));
    cx.run_until_parked();
    click(cx, "single");
    let panel = rect(cx, "popup-panel");
    let trigger = rect(cx, "single");
    assert!(
        panel.top() >= trigger.bottom(),
        "{panel:?} overlaps {trigger:?}"
    );
    assert!(panel.bottom() <= px(380.));
}

#[gpui::test]
fn select_virtualizes_filters_and_accepts_click_or_enter(cx: &mut TestAppContext) {
    let (root, cx) = mount(cx);
    click(cx, "single");
    assert!(cx.debug_bounds("option-180").is_none());
    click(cx, "option-2");
    assert_eq!(root.single.read_with(cx, |s, _| s.values()), [2]);
    cx.simulate_keystrokes("enter down enter");
    assert_eq!(root.single.read_with(cx, |s, _| s.values()), [3]);
    click(cx, "single");
    cx.simulate_input("mục 18");
    cx.simulate_keystrokes("down enter");
    assert_eq!(root.single.read_with(cx, |s, _| s.values()), [180]);
    click(cx, "single");
    rect(cx, "option-180");
    cx.simulate_keystrokes("up escape");
    assert!(!root.single.read_with(cx, |s, _| s.is_open()));
    assert_eq!(root.single.read_with(cx, |s, _| s.values()), [180]);
}

#[gpui::test]
fn multi_select_toggles_and_removes_chips(cx: &mut TestAppContext) {
    let (root, cx) = mount(cx);
    click(cx, "multi");
    cx.simulate_keystrokes("enter up enter escape");
    assert_eq!(root.multi.read_with(cx, |s, _| s.values()), [0, 3]);
    click(cx, "chip-0");
    assert_eq!(root.multi.read_with(cx, |s, _| s.values()), [3]);
    assert!(!root.multi.read_with(cx, |s, _| s.is_open()));
}

fn dialog() -> Modal {
    confirm(
        "Xác nhận",
        "Tiếp tục?",
        [
            ModalAction::cancel(),
            ModalAction::new("Đồng ý", ButtonVariant::Primary, |_, _| {}),
        ],
    )
}

#[gpui::test]
fn modal_stack_traps_tab_and_restores_focus(cx: &mut TestAppContext) {
    let (root, cx) = mount(cx);
    let first = root.modal.update(cx, |host, cx| host.open(cx, dialog()));
    cx.run_until_parked();
    let second = root.modal.update(cx, |host, cx| host.open(cx, dialog()));
    cx.run_until_parked();
    assert_eq!(root.modal.read_with(cx, |host, _| host.top()), Some(second));
    rect(cx, "dialog");
    for key in [
        "tab",
        "tab",
        "tab",
        "tab",
        "shift-tab",
        "shift-tab",
        "shift-tab",
        "shift-tab",
    ] {
        cx.simulate_keystrokes(key);
        cx.update(|w, cx| assert!(root.modal.read(cx).contains_focus(w, cx)));
    }
    cx.simulate_keystrokes("escape");
    assert_eq!(root.modal.read_with(cx, |host, _| host.top()), Some(first));
    cx.update(|w, cx| assert!(root.modal.read(cx).contains_focus(w, cx)));
    cx.simulate_keystrokes("escape");
    assert_eq!(root.modal.read_with(cx, |host, _| host.top()), None);
    cx.update(|w, _| assert!(root.outside.is_focused(w)));
}

#[gpui::test]
fn enter_opens_nested_confirm_and_escape_returns_to_parent(cx: &mut TestAppContext) {
    let (root, cx) = mount(cx);
    let parent = root.modal.downgrade();
    let nested = ModalAction::new("Mở", ButtonVariant::Primary, move |_, cx| {
        let _ = parent.update(cx, |host, cx| host.open(cx, dialog()));
    })
    .keep_open();
    let id = root.modal.update(cx, |host, cx| {
        host.open(cx, confirm("Một", "Hai", [nested]))
    });
    cx.run_until_parked();
    cx.simulate_keystrokes("enter");
    assert!(
        root.modal
            .read_with(cx, |host, _| host.top().is_some_and(|top| top != id))
    );
    cx.simulate_keystrokes("escape");
    assert_eq!(root.modal.read_with(cx, |host, _| host.top()), Some(id));
    cx.simulate_keystrokes("tab enter");
    assert_eq!(root.modal.read_with(cx, |host, _| host.top()), None);
}

#[gpui::test]
fn toast_hover_preserves_remaining_time(cx: &mut TestAppContext) {
    let (root, cx) = mount(cx);
    root.toasts.update(cx, |host, cx| {
        host.push(ToastKind::Info, "Đã lưu", Duration::from_secs(2), cx)
    });
    advance(cx, 800);
    let center = rect(cx, "toast-1").center();
    cx.simulate_mouse_move(center, None, Default::default());
    advance(cx, 3000);
    rect(cx, "toast-1");
    cx.simulate_mouse_move(point(px(2.), px(2.)), None, Default::default());
    advance(cx, 1199);
    rect(cx, "toast-1");
    advance(cx, 1);
    assert!(cx.debug_bounds("toast-1").is_none());
}

#[gpui::test]
fn toast_evicts_oldest_and_expires(cx: &mut TestAppContext) {
    let (root, cx) = mount(cx);
    root.toasts.update(cx, |host, cx| {
        for i in 0..7 {
            host.push(
                ToastKind::Warning,
                i.to_string(),
                Duration::from_secs(1),
                cx,
            );
        }
        assert_eq!(host.visible_ids().collect::<Vec<_>>(), [3, 4, 5, 6, 7]);
    });
    advance(cx, 1000);
    assert_eq!(
        root.toasts
            .read_with(cx, |host, _| host.visible_ids().count()),
        0
    );
}

#[gpui::test]
fn modal_and_toast_release_entities(cx: &mut TestAppContext) {
    let (root, cx) = mount(cx);
    let snapshot = cx.update(|_, cx| cx.leak_detector_snapshot());
    let content = cx.new(|cx| Popover::new("Nội dung", |_, _| div(), cx));
    let weak = content.downgrade();
    root.modal.update(cx, |host, cx| {
        host.open(cx, Modal::new("Kiểm tra", move |_, _, _| content.clone()))
    });
    root.toasts.update(cx, |host, cx| {
        host.push(ToastKind::Success, "Xong", Duration::from_secs(30), cx)
    });
    cx.run_until_parked();
    rect(cx, "dialog");
    cx.simulate_keystrokes("escape");
    root.toasts.update(cx, |host, cx| host.dismiss(1, cx));
    cx.run_until_parked();
    cx.update(|w, _| w.refresh());
    cx.run_until_parked();
    assert!(weak.upgrade().is_none());
    cx.update(|_, cx| cx.assert_no_new_leaks(&snapshot));
}

#[gpui::test]
fn reduced_motion_and_optimized_disable_fade(cx: &mut TestAppContext) {
    let (root, cx) = mount(cx);
    cx.update(|_, cx| {
        let theme = cx.global_mut::<Theme>();
        assert!(!overlay_motion(theme));
        theme.perf_mode = PerfMode::Full;
        assert!(overlay_motion(theme));
        theme.reduced_motion = true;
        assert!(!overlay_motion(theme));
    });
    root.modal.update(cx, |host, cx| host.open(cx, dialog()));
    cx.run_until_parked();
    rect(cx, "dialog");
}

#[gpui::test]
fn progress_delays_clamps_and_cancels(cx: &mut TestAppContext) {
    let (root, cx) = mount(cx);
    let cancelled = Rc::new(Cell::new(false));
    let flag = cancelled.clone();
    let _sub = cx.cx.update(|cx| {
        cx.subscribe(&root.progress, move |_, event: &ProgressCancelled, _| {
            flag.set(event.0 == "job")
        })
    });
    root.progress
        .update(cx, |host, cx| host.show("job", "Tải", None, cx));
    advance(cx, 249);
    assert!(cx.debug_bounds("cancel-progress").is_none());
    advance(cx, 1);
    root.progress.update(cx, |host, cx| {
        assert_eq!(host.current(), Some(("job", None)));
        host.show("job", "Tải", Some(110.), cx);
        assert_eq!(host.current(), Some(("job", Some(100.))));
    });
    click(cx, "cancel-progress");
    assert!(cancelled.get());
    assert!(
        root.progress
            .read_with(cx, |host, _| host.current().is_none())
    );
}
