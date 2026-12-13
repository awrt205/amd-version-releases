//! Resizable two-pane splitter supporting horizontal/vertical drag and keyboard resize.

use std::{cell::Cell, fmt, rc::Rc};

use gpui::{
    AnyElement, App, Bounds, Context, CursorStyle, DragMoveEvent, ElementId, Empty, Entity,
    EventEmitter, FocusHandle, Focusable, MouseButton, MouseDownEvent, MouseMoveEvent, Pixels,
    Point, Window, canvas, div, prelude::*, px, relative,
};

use crate::{
    Theme,
    keymap::{SPLITTER_CONTEXT, SplitterDecrement, SplitterIncrement},
};

const HANDLE_THICKNESS: Pixels = px(8.);
const KEYBOARD_STEP: f32 = 0.05;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SplitterAxis {
    /// Left and right panes separated by a vertical handle.
    Horizontal,
    /// Top and bottom panes separated by a horizontal handle.
    Vertical,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SplitterResized(pub f32);

#[derive(Debug)]
pub struct SplitterState {
    axis: SplitterAxis,
    ratio: f32,
    default_ratio: f32,
    min_ratio: f32,
    max_ratio: f32,
    dragging: bool,
    container_bounds: Rc<Cell<Bounds<Pixels>>>,
    focus: FocusHandle,
}

impl EventEmitter<SplitterResized> for SplitterState {}

impl Focusable for SplitterState {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl SplitterState {
    pub fn new(axis: SplitterAxis, initial_ratio: f32, cx: &mut Context<'_, Self>) -> Self {
        let min_ratio = 0.15;
        let max_ratio = 0.85;
        let ratio = initial_ratio.clamp(min_ratio, max_ratio);
        Self {
            axis,
            ratio,
            default_ratio: ratio,
            min_ratio,
            max_ratio,
            dragging: false,
            container_bounds: Rc::new(Cell::new(Bounds::default())),
            focus: cx.focus_handle().tab_stop(true),
        }
    }

    pub fn bounds(mut self, min_ratio: f32, max_ratio: f32) -> Self {
        let lo = min_ratio.clamp(0.05, 0.95);
        let hi = max_ratio.clamp(lo, 0.95);
        self.min_ratio = lo;
        self.max_ratio = hi;
        self.ratio = self.ratio.clamp(lo, hi);
        self.default_ratio = self.default_ratio.clamp(lo, hi);
        self
    }

    pub fn axis(&self) -> SplitterAxis {
        self.axis
    }

    pub fn ratio(&self) -> f32 {
        self.ratio
    }

    pub fn set_ratio(&mut self, next: f32, cx: &mut Context<'_, Self>) {
        let clamped = next.clamp(self.min_ratio, self.max_ratio);
        if (self.ratio - clamped).abs() > 1e-4 {
            self.ratio = clamped;
            cx.emit(SplitterResized(clamped));
            cx.notify();
        }
    }

    pub fn reset(&mut self, cx: &mut Context<'_, Self>) {
        self.set_ratio(self.default_ratio, cx);
    }

    pub fn step(&mut self, delta: f32, cx: &mut Context<'_, Self>) {
        self.set_ratio(self.ratio + delta, cx);
    }

    fn ratio_for_position(&self, position: Point<Pixels>, bounds: Bounds<Pixels>) -> Option<f32> {
        match self.axis {
            SplitterAxis::Horizontal => {
                let total = f32::from(bounds.size.width);
                if total <= 1.0 {
                    return None;
                }
                Some(f32::from(position.x - bounds.origin.x) / total)
            }
            SplitterAxis::Vertical => {
                let total = f32::from(bounds.size.height);
                if total <= 1.0 {
                    return None;
                }
                Some(f32::from(position.y - bounds.origin.y) / total)
            }
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct SplitterDrag {
    entity_id: gpui::EntityId,
}

struct EmptyDragPreview;

impl Render for EmptyDragPreview {
    fn render(&mut self, _: &mut Window, _: &mut Context<'_, Self>) -> impl IntoElement {
        Empty
    }
}

/// Two-pane resizable layout element backed by an `Entity<SplitterState>`.
#[derive(IntoElement)]
pub struct Splitter {
    id: ElementId,
    state: Entity<SplitterState>,
    first: AnyElement,
    second: AnyElement,
}

impl fmt::Debug for Splitter {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Splitter")
            .field("id", &self.id)
            .finish_non_exhaustive()
    }
}

impl Splitter {
    pub fn new(
        id: impl Into<ElementId>,
        state: Entity<SplitterState>,
        first: impl IntoElement,
        second: impl IntoElement,
    ) -> Self {
        Self {
            id: id.into(),
            state,
            first: first.into_any_element(),
            second: second.into_any_element(),
        }
    }
}

impl RenderOnce for Splitter {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let theme = cx.global::<Theme>();
        let entity_id = self.state.entity_id();
        let (axis, ratio, focus, bounds_cell) = {
            let s = self.state.read(cx);
            (s.axis, s.ratio, s.focus.clone(), s.container_bounds.clone())
        };
        let focused = focus.is_focused(window);
        let primary = theme.primary;
        let border = theme.border;

        let weak_drag = self.state.downgrade();
        let weak_move = self.state.downgrade();
        let weak_up = self.state.downgrade();
        let weak_up_out = self.state.downgrade();
        let weak_down = self.state.downgrade();
        let weak_dec = self.state.downgrade();
        let weak_inc = self.state.downgrade();
        let handle_focus = focus.clone();

        let (cursor, handle_line) = match axis {
            SplitterAxis::Horizontal => (
                CursorStyle::ResizeLeftRight,
                div().w(px(2.)).h(px(28.)).rounded(Theme::RADIUS_FULL),
            ),
            SplitterAxis::Vertical => (
                CursorStyle::ResizeUpDown,
                div().h(px(2.)).w(px(28.)).rounded(Theme::RADIUS_FULL),
            ),
        };

        let mut handle = div()
            .id((self.id.clone(), "handle"))
            .debug_selector(|| "amdpit-splitter-handle".into())
            .track_focus(&focus)
            .key_context(SPLITTER_CONTEXT)
            .flex()
            .items_center()
            .justify_center()
            .flex_shrink_0()
            .cursor(cursor)
            .bg(if focused {
                primary.opacity(0.18)
            } else {
                theme.bg_tertiary.opacity(0.6)
            })
            .hover(move |s| s.bg(primary.opacity(0.2)))
            .on_mouse_down(
                MouseButton::Left,
                move |event: &MouseDownEvent, window, cx| {
                    handle_focus.focus(window, cx);
                    let _ = weak_down.update(cx, |state, cx| {
                        if event.click_count >= 2 {
                            state.dragging = false;
                            state.reset(cx);
                            window.refresh();
                        } else {
                            state.dragging = true;
                        }
                    });
                },
            )
            .on_drag(SplitterDrag { entity_id }, |_, _, _, cx| {
                cx.new(|_| EmptyDragPreview)
            })
            .on_action(move |_: &SplitterDecrement, window, cx| {
                let _ = weak_dec.update(cx, |state, cx| state.step(-KEYBOARD_STEP, cx));
                window.refresh();
            })
            .on_action(move |_: &SplitterIncrement, window, cx| {
                let _ = weak_inc.update(cx, |state, cx| state.step(KEYBOARD_STEP, cx));
                window.refresh();
            })
            .child(handle_line.bg(if focused { primary } else { border }));

        handle = match axis {
            SplitterAxis::Horizontal => handle.w(HANDLE_THICKNESS).h_full(),
            SplitterAxis::Vertical => handle.h(HANDLE_THICKNESS).w_full(),
        };

        let bounds_probe = canvas(
            move |rect, _, _| {
                bounds_cell.set(rect);
            },
            |_, _, _, _| {},
        )
        .absolute()
        .inset_0();

        let (first_pane, second_pane, container) = match axis {
            SplitterAxis::Horizontal => (
                div()
                    .debug_selector(|| "amdpit-splitter-first".into())
                    .w(relative(ratio))
                    .h_full()
                    .min_w_0()
                    .overflow_hidden()
                    .child(self.first),
                div()
                    .debug_selector(|| "amdpit-splitter-second".into())
                    .flex_1()
                    .h_full()
                    .min_w_0()
                    .overflow_hidden()
                    .child(self.second),
                div().flex().flex_row(),
            ),
            SplitterAxis::Vertical => (
                div()
                    .debug_selector(|| "amdpit-splitter-first".into())
                    .h(relative(ratio))
                    .w_full()
                    .min_h_0()
                    .overflow_hidden()
                    .child(self.first),
                div()
                    .debug_selector(|| "amdpit-splitter-second".into())
                    .flex_1()
                    .w_full()
                    .min_h_0()
                    .overflow_hidden()
                    .child(self.second),
                div().flex().flex_col(),
            ),
        };

        container
            .id(self.id)
            .relative()
            .size_full()
            .min_w_0()
            .min_h_0()
            .on_mouse_move(move |event: &MouseMoveEvent, window, cx| {
                if event.pressed_button != Some(MouseButton::Left) {
                    return;
                }
                let _ = weak_move.update(cx, |state, cx| {
                    if !state.dragging {
                        return;
                    }
                    let rect = state.container_bounds.get();
                    if let Some(next_ratio) = state.ratio_for_position(event.position, rect) {
                        state.set_ratio(next_ratio, cx);
                        window.refresh();
                    }
                });
            })
            .on_mouse_up(MouseButton::Left, move |_, _, cx| {
                let _ = weak_up.update(cx, |state, _| {
                    state.dragging = false;
                });
            })
            .on_mouse_up_out(MouseButton::Left, move |_, _, cx| {
                let _ = weak_up_out.update(cx, |state, _| {
                    state.dragging = false;
                });
            })
            .on_drag_move(move |event: &DragMoveEvent<SplitterDrag>, window, cx| {
                if event.drag(cx).entity_id != entity_id {
                    return;
                }
                let _ = weak_drag.update(cx, |state, cx| {
                    if let Some(next_ratio) =
                        state.ratio_for_position(event.event.position, event.bounds)
                    {
                        state.set_ratio(next_ratio, cx);
                        window.refresh();
                    }
                });
            })
            .child(bounds_probe)
            .child(first_pane)
            .child(handle)
            .child(second_pane)
    }
}
