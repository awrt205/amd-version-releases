use std::{cell::RefCell, rc::Rc, time::Duration};

use TextInputEvent::{Blurred, Changed, Submitted};
use amdpit_ui::{
    NumberInput, NumberOptions, SearchBox, TextArea, TextInput, TextInputEvent, Theme, ThemeMode,
};
use gpui::{
    Bounds, ClipboardItem, Context, Entity, EntityInputHandler, EventEmitter, Focusable,
    MouseButton, ScrollDelta, ScrollEvent, Subscription, TestAppContext, VisualTestContext, Window,
    div, point, prelude::*, px,
};

struct Host<T> {
    field: Entity<T>,
}

impl<T: Render + 'static> Render for Host<T> {
    fn render(&mut self, _: &mut Window, _: &mut Context<'_, Self>) -> impl IntoElement {
        div().size_full().child(
            div()
                .w(px(320.))
                .debug_selector(|| "field".into())
                .child(self.field.clone()),
        )
    }
}

struct Events {
    values: Rc<RefCell<Vec<TextInputEvent>>>,
    _subscription: Subscription,
}

impl Events {
    fn take(&self) -> Vec<TextInputEvent> {
        self.values.take()
    }
}

fn mount<T: Render + Focusable + EventEmitter<TextInputEvent> + 'static>(
    cx: &mut TestAppContext,
    build: impl FnOnce(&mut Window, &mut Context<'_, T>) -> T,
) -> (Entity<T>, Events, &mut VisualTestContext) {
    cx.update(|cx| Theme::init(cx, ThemeMode::Light));
    let (host, cx) = cx.add_window_view(|window, cx| {
        let field = cx.new(|cx| build(window, cx));
        field.read(cx).focus_handle(cx).focus(window, cx);
        Host { field }
    });
    cx.update(|window, _| window.activate_window());
    cx.run_until_parked();
    let field = host.read_with(cx, |host, _| host.field.clone());
    let values = Rc::new(RefCell::new(Vec::new()));
    let events = values.clone();
    let subscription = cx.cx.update(|cx| {
        cx.subscribe(&field, move |_, event: &TextInputEvent, _| {
            events.borrow_mut().push(event.clone())
        })
    });
    (
        field,
        Events {
            values,
            _subscription: subscription,
        },
        cx,
    )
}

fn value(field: &Entity<TextInput>, cx: &VisualTestContext) -> String {
    field.read_with(cx, |field, _| field.value().to_owned())
}

#[gpui::test]
fn vietnamese_clipboard_selection_submit_and_blur(cx: &mut TestAppContext) {
    let (field, events, cx) = mount(cx, TextInput::new);
    cx.simulate_input("Tiếng Việt có dấu");
    assert_eq!(value(&field, cx), "Tiếng Việt có dấu");
    cx.simulate_keystrokes("ctrl-a ctrl-c backspace");
    assert_eq!(value(&field, cx), "");
    cx.simulate_keystrokes("ctrl-v");
    assert_eq!(value(&field, cx), "Tiếng Việt có dấu");
    cx.simulate_keystrokes("home shift-right shift-right ctrl-x");
    assert_eq!(value(&field, cx), "ếng Việt có dấu");
    cx.simulate_keystrokes("end ctrl-v");
    assert_eq!(value(&field, cx), "ếng Việt có dấuTi");
    events.take();
    cx.simulate_keystrokes("enter");
    cx.update(|window, cx| window.blur(cx));
    cx.run_until_parked();
    assert_eq!(events.take(), [Submitted, Blurred]);
}

#[gpui::test]
fn vietnamese_ime_replaces_marked_range_on_commit(cx: &mut TestAppContext) {
    let (field, events, cx) = mount(cx, TextInput::new);
    cx.simulate_input("Tieng");
    events.take();
    field.update_in(cx, |field, window, cx| {
        field.replace_and_mark_text_in_range(Some(0..5), "Tiếng", Some(3..3), window, cx);
        assert_eq!(field.marked_text_range(window, cx), Some(0..5));
        assert_eq!(
            field
                .selected_text_range(false, window, cx)
                .map(|s| s.range),
            Some(3..3)
        );
        assert_eq!(field.display_text().as_str(), "Tiếng");
    });
    cx.run_until_parked();
    assert!(events.take().is_empty());
    field.update_in(cx, |field, window, cx| {
        field.replace_text_in_range(None, "Tiếng", window, cx);
        assert_eq!(field.marked_text_range(window, cx), None);
        assert_eq!(field.value(), "Tiếng");
    });
    assert_eq!(events.take(), [Changed("Tiếng".into())]);
}

#[gpui::test]
fn composition_uses_relative_utf16_after_emoji(cx: &mut TestAppContext) {
    let (field, _, cx) = mount(cx, TextInput::new);
    field.update_in(cx, |field, window, cx| {
        field.set_value("🙂viet!", window, cx);
        field.replace_and_mark_text_in_range(Some(2..6), "Viê", None, window, cx);
        field.replace_and_mark_text_in_range(None, "Việt", Some(4..4), window, cx);
        assert_eq!(field.marked_text_range(window, cx), Some(2..6));
        assert_eq!(
            field
                .selected_text_range(false, window, cx)
                .map(|s| s.range),
            Some(6..6)
        );
        field.replace_text_in_range(None, "Việt", window, cx);
        assert_eq!(field.value(), "🙂Việt!");
    });
}

#[gpui::test]
fn grapheme_limit_backspace_and_delete(cx: &mut TestAppContext) {
    let (field, _, cx) = mount(cx, |window, cx| TextInput::new(window, cx).max_len(2));
    cx.simulate_input("Ae\u{0323}\u{0302}x");
    assert_eq!(value(&field, cx), "Ae\u{0323}\u{0302}");
    cx.simulate_keystrokes("backspace");
    assert_eq!(value(&field, cx), "A");
    cx.simulate_input("👩‍💻");
    cx.simulate_keystrokes("home right delete");
    assert_eq!(value(&field, cx), "A");
}

#[gpui::test]
fn password_masks_graphemes_and_blocks_copy_and_cut(cx: &mut TestAppContext) {
    let (field, _, cx) = mount(cx, |window, cx| TextInput::new(window, cx).masked(true));
    cx.write_to_clipboard(ClipboardItem::new_string("unchanged".into()));
    cx.simulate_input("mậte\u{0323}\u{0302}🙂");
    field.read_with(cx, |field, _| {
        assert_eq!(field.display_text().as_str(), "•••••")
    });
    cx.simulate_keystrokes("ctrl-a ctrl-c ctrl-x");
    assert_eq!(
        cx.read_from_clipboard()
            .and_then(|item| item.text())
            .as_deref(),
        Some("unchanged")
    );
    assert_eq!(value(&field, cx), "mậte\u{0323}\u{0302}🙂");
}

#[gpui::test]
fn disabled_field_rejects_native_edits(cx: &mut TestAppContext) {
    let (field, events, cx) = mount(cx, |window, cx| TextInput::new(window, cx).disabled(true));
    field.update_in(cx, |field, window, cx| {
        field.replace_text_in_range(None, "a", window, cx);
        field.replace_and_mark_text_in_range(None, "b", None, window, cx);
    });
    assert!(value(&field, cx).is_empty());
    assert!(events.take().is_empty());
}

#[gpui::test]
fn number_rejects_letters_and_out_of_bounds(cx: &mut TestAppContext) {
    let (number, events, cx) = mount(cx, |window, cx| {
        NumberInput::new(
            NumberOptions {
                signed: true,
                decimal: true,
                min: Some(-3.),
                max: Some(4.),
                step: 0.5,
            },
            window,
            cx,
        )
    });
    cx.simulate_input("a-");
    assert!(events.take().is_empty());
    cx.simulate_input("2");
    assert_eq!(events.take(), [Changed("-2".into())]);
    cx.simulate_input(".");
    assert!(events.take().is_empty());
    cx.simulate_input("5");
    assert_eq!(number.read_with(cx, |n, cx| n.value(cx)), Some(-2.5));
    assert_eq!(events.take(), [Changed("-2.5".into())]);
    let input = number.read_with(cx, |n, _| n.input().clone());
    for invalid in ["4.1", "-3.1", "1abc", "2.3.4", "NaN"] {
        input.update_in(cx, |field, window, cx| field.set_value(invalid, window, cx));
    }
    assert!(events.take().is_empty());
    assert_eq!(value(&input, cx), "-2.5");
    let bounds = cx.debug_bounds("field").expect("number control");
    let minus = point(bounds.left() + px(15.), bounds.center().y);
    cx.simulate_click(minus, Default::default());
    cx.simulate_click(minus, Default::default());
    assert_eq!(number.read_with(cx, |n, cx| n.value(cx)), Some(-3.));
    assert_eq!(events.take().len(), 1);
    cx.simulate_click(
        point(bounds.right() - px(15.), bounds.center().y),
        Default::default(),
    );
    assert_eq!(number.read_with(cx, |n, cx| n.value(cx)), Some(-2.5));
}

#[gpui::test]
fn integer_prefix_is_editable_and_reverts_on_blur(cx: &mut TestAppContext) {
    let (number, events, cx) = mount(cx, |window, cx| {
        NumberInput::new(
            NumberOptions {
                min: Some(10.),
                max: Some(20.),
                ..NumberOptions::default()
            },
            window,
            cx,
        )
    });
    let input = number.read_with(cx, |n, _| n.input().clone());
    cx.simulate_input("-1.");
    assert_eq!(value(&input, cx), "1");
    assert!(events.take().is_empty());
    cx.simulate_input("5");
    assert_eq!(events.take(), [Changed("15".into())]);
    cx.simulate_keystrokes("backspace enter");
    assert!(events.take().is_empty());
    cx.update(|window, cx| window.blur(cx));
    cx.run_until_parked();
    assert_eq!(value(&input, cx), "15");
    assert_eq!(events.take(), [Blurred]);
}

#[gpui::test]
fn search_keeps_committed_query_when_ime_preview_is_cancelled(cx: &mut TestAppContext) {
    let (search, events, cx) = mount(cx, |window, cx| SearchBox::new("Search", window, cx));
    let input = search.read_with(cx, |search, _| search.input().clone());
    cx.simulate_input("Việt");
    input.update_in(cx, |f, w, c| {
        f.replace_and_mark_text_in_range(None, " na", None, w, c);
    });
    cx.executor().advance_clock(Duration::from_millis(250));
    cx.run_until_parked();
    assert_eq!(events.take(), [Changed("Việt".into())]);
    input.update_in(cx, |f, w, c| f.replace_text_in_range(None, "", w, c));
    assert_eq!(value(&input, cx), "Việt");
    cx.executor().advance_clock(Duration::from_millis(250));
    cx.run_until_parked();
    assert!(events.take().is_empty());
}

#[gpui::test]
fn search_only_emits_latest_after_quiet_interval(cx: &mut TestAppContext) {
    let (_, events, cx) = mount(cx, |window, cx| SearchBox::new("Search", window, cx));
    for ch in ["a", "b", "c"] {
        cx.simulate_input(ch);
        cx.executor().advance_clock(Duration::from_millis(60));
        cx.run_until_parked();
    }
    cx.executor().advance_clock(Duration::from_millis(189));
    cx.run_until_parked();
    assert!(events.take().is_empty());
    cx.executor().advance_clock(Duration::from_millis(1));
    cx.run_until_parked();
    assert_eq!(events.take(), [Changed("abc".into())]);
    let bounds = cx.debug_bounds("field").expect("search control");
    cx.simulate_click(
        point(bounds.right() - px(15.), bounds.center().y),
        Default::default(),
    );
    cx.executor().advance_clock(Duration::from_millis(250));
    cx.run_until_parked();
    assert_eq!(events.take(), [Changed("".into())]);
}

#[gpui::test]
fn area_wraps_scrolls_and_submits(cx: &mut TestAppContext) {
    let (area, events, cx) = mount(cx, |window, cx| TextArea::new("Notes", window, cx));
    let input = area.read_with(cx, |area, _| area.input().clone());
    cx.simulate_input("Một");
    cx.simulate_keystrokes("enter");
    cx.simulate_input("Hai");
    assert_eq!(value(&input, cx), "Một\nHai");
    events.take();
    cx.simulate_keystrokes("ctrl-enter");
    assert_eq!(events.take(), [Submitted]);
    input.update_in(cx, |f, w, c| f.set_value(&"Tiếng Việt ".repeat(60), w, c));
    cx.run_until_parked();
    let rows = |cx: &mut VisualTestContext| {
        input.update_in(cx, |f, w, c| {
            f.selection_bounds_for_range(0..1000, Bounds::default(), w, c)
        })
    };
    let before = rows(cx);
    assert!(before.len() > 5);
    let bounds = cx.debug_bounds("field").expect("area");
    assert!(before[0].top() < bounds.top());
    cx.simulate_event(ScrollEvent {
        position: bounds.center(),
        delta: ScrollDelta::Lines(point(0., 2.)),
        modifiers: Default::default(),
        touch_phase: Default::default(),
        source: Default::default(),
    });
    cx.run_until_parked();
    assert!(rows(cx)[0].top() > before[0].top());
}

#[gpui::test]
fn mouse_drag_selects_text(cx: &mut TestAppContext) {
    let (field, _, cx) = mount(cx, TextInput::new);
    cx.simulate_input("Tiếng");
    let bounds = cx.debug_bounds("field").expect("input");
    cx.simulate_mouse_down(
        point(bounds.left() + px(3.), bounds.center().y),
        MouseButton::Left,
        Default::default(),
    );
    cx.simulate_mouse_move(bounds.center(), MouseButton::Left, Default::default());
    cx.simulate_mouse_up(bounds.center(), MouseButton::Left, Default::default());
    cx.simulate_keystrokes("delete");
    assert_eq!(value(&field, cx), "");
}
