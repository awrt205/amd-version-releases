//! Draggable & clickable scrollbar overlay synced with GPUI `ScrollHandle`
//! or `UniformListScrollHandle`.

use gpui::{
    App, Bounds, Context, DragMoveEvent, ElementId, Empty, MouseButton, MouseDownEvent, Pixels,
    Point, ScrollHandle, UniformListScrollHandle, Window, div, prelude::*, px,
};

use crate::Theme;

const TRACK_THICKNESS: Pixels = px(10.);
const THUMB_THICKNESS: Pixels = px(6.);
const MIN_THUMB_LEN: f32 = 28.;
const TRACK_PADDING: f32 = 2.;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScrollbarAxis {
    Vertical,
    Horizontal,
}

#[derive(Debug, Clone)]
enum ScrollbarTarget {
    Standard(ScrollHandle),
    Uniform(UniformListScrollHandle),
}

impl ScrollbarTarget {
    fn base_handle(&self) -> ScrollHandle {
        match self {
            Self::Standard(handle) => handle.clone(),
            Self::Uniform(handle) => handle.0.borrow().base_handle.clone(),
        }
    }
}

#[derive(Debug, Clone)]
struct ScrollbarThumbDrag {
    axis: ScrollbarAxis,
    grab_offset: f32,
}

/// Computed thumb geometry along the active scrollbar axis.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ScrollbarMetrics {
    pub thumb_offset: f32,
    pub thumb_len: f32,
    pub travel: f32,
    pub max_scroll: f32,
}

impl ScrollbarMetrics {
    pub fn compute(viewport: f32, max_scroll: f32, scrolled: f32, track_len: f32) -> Option<Self> {
        if max_scroll <= 0.5 || track_len <= 1.0 || viewport <= 0.0 {
            return None;
        }
        let content = viewport + max_scroll;
        let thumb_len = ((viewport / content) * track_len)
            .clamp(MIN_THUMB_LEN.min(track_len), track_len);
        let travel = (track_len - thumb_len).max(0.0);
        let ratio = (scrolled / max_scroll).clamp(0.0, 1.0);
        Some(Self {
            thumb_offset: ratio * travel,
            thumb_len,
            travel,
            max_scroll,
        })
    }

    pub fn scroll_for_thumb_start(&self, thumb_start: f32) -> f32 {
        if self.travel <= 0.0 {
            return 0.0;
        }
        let ratio = (thumb_start / self.travel).clamp(0.0, 1.0);
        ratio * self.max_scroll
    }
}

fn axis_values(axis: ScrollbarAxis, handle: &ScrollHandle) -> (f32, f32, f32) {
    let bounds = handle.bounds();
    let max_offset = handle.max_offset();
    let offset = handle.offset();
    match axis {
        ScrollbarAxis::Vertical => (
            f32::from(bounds.size.height).max(0.0),
            f32::from(max_offset.y).max(0.0),
            (-f32::from(offset.y)).max(0.0),
        ),
        ScrollbarAxis::Horizontal => (
            f32::from(bounds.size.width).max(0.0),
            f32::from(max_offset.x).max(0.0),
            (-f32::from(offset.x)).max(0.0),
        ),
    }
}

fn set_axis_scroll(axis: ScrollbarAxis, handle: &ScrollHandle, scrolled: f32) {
    let mut offset: Point<Pixels> = handle.offset();
    match axis {
        ScrollbarAxis::Vertical => offset.y = px(-scrolled.max(0.0)),
        ScrollbarAxis::Horizontal => offset.x = px(-scrolled.max(0.0)),
    }
    handle.set_offset(offset);
}

fn local_axis_coord(axis: ScrollbarAxis, point: Point<Pixels>, bounds: Bounds<Pixels>) -> f32 {
    match axis {
        ScrollbarAxis::Vertical => f32::from(point.y - bounds.origin.y) - TRACK_PADDING,
        ScrollbarAxis::Horizontal => f32::from(point.x - bounds.origin.x) - TRACK_PADDING,
    }
}

fn track_len_from_bounds(axis: ScrollbarAxis, bounds: Bounds<Pixels>) -> f32 {
    let raw = match axis {
        ScrollbarAxis::Vertical => f32::from(bounds.size.height),
        ScrollbarAxis::Horizontal => f32::from(bounds.size.width),
    };
    (raw - TRACK_PADDING * 2.0).max(0.0)
}

/// Interactive scrollbar overlay. Mount inside a `relative()` wrapper around the scrollable element.
#[derive(Debug, IntoElement)]
pub struct Scrollbar {
    id: ElementId,
    axis: ScrollbarAxis,
    target: ScrollbarTarget,
}

impl Scrollbar {
    pub fn vertical(id: impl Into<ElementId>, handle: ScrollHandle) -> Self {
        Self {
            id: id.into(),
            axis: ScrollbarAxis::Vertical,
            target: ScrollbarTarget::Standard(handle),
        }
    }

    pub fn horizontal(id: impl Into<ElementId>, handle: ScrollHandle) -> Self {
        Self {
            id: id.into(),
            axis: ScrollbarAxis::Horizontal,
            target: ScrollbarTarget::Standard(handle),
        }
    }

    pub fn vertical_uniform(id: impl Into<ElementId>, handle: UniformListScrollHandle) -> Self {
        Self {
            id: id.into(),
            axis: ScrollbarAxis::Vertical,
            target: ScrollbarTarget::Uniform(handle),
        }
    }
}

impl RenderOnce for Scrollbar {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let handle = self.target.base_handle();
        let axis = self.axis;
        let (viewport, max_scroll, scrolled) = axis_values(axis, &handle);
        let track_len = (viewport - TRACK_PADDING * 2.0).max(0.0);
        let Some(metrics) = ScrollbarMetrics::compute(viewport, max_scroll, scrolled, track_len)
        else {
            return Empty.into_any_element();
        };

        let theme = cx.global::<Theme>();
        let track_bg = theme.bg_tertiary.opacity(0.45);
        let thumb_bg = theme.text_muted.opacity(0.65);
        let thumb_hover = theme.primary.opacity(0.85);

        let track_handle = handle.clone();
        let drag_handle = handle.clone();
        let thumb_id = (self.id.clone(), "thumb");

        let mut thumb = div()
            .id(thumb_id)
            .absolute()
            .rounded(Theme::RADIUS_FULL)
            .bg(thumb_bg)
            .hover(move |s| s.bg(thumb_hover))
            .cursor_pointer()
            .on_mouse_down(MouseButton::Left, |_, _, cx| {
                cx.stop_propagation();
            })
            .on_drag(
                ScrollbarThumbDrag {
                    axis,
                    grab_offset: metrics.thumb_len * 0.5,
                },
                |_, _, _, cx| cx.new(|_| DragGhost),
            );

        thumb = match axis {
            ScrollbarAxis::Vertical => thumb
                .left(px(TRACK_PADDING))
                .top(px(TRACK_PADDING + metrics.thumb_offset))
                .w(THUMB_THICKNESS)
                .h(px(metrics.thumb_len)),
            ScrollbarAxis::Horizontal => thumb
                .top(px(TRACK_PADDING))
                .left(px(TRACK_PADDING + metrics.thumb_offset))
                .h(THUMB_THICKNESS)
                .w(px(metrics.thumb_len)),
        };

        let mut track = div()
            .id(self.id)
            .debug_selector(move || match axis {
                ScrollbarAxis::Vertical => "amdpit-scrollbar-y".into(),
                ScrollbarAxis::Horizontal => "amdpit-scrollbar-x".into(),
            })
            .absolute()
            .bg(track_bg)
            .rounded(Theme::RADIUS_FULL)
            .cursor_pointer()
            .on_mouse_down(
                MouseButton::Left,
                move |event: &MouseDownEvent, window, cx| {
                    cx.stop_propagation();
                    let bounds = track_handle.bounds();
                    let (vp, max_s, cur) = axis_values(axis, &track_handle);
                    let len = (vp - TRACK_PADDING * 2.0).max(0.0);
                    if let Some(m) = ScrollbarMetrics::compute(vp, max_s, cur, len) {
                        let local = local_axis_coord(axis, event.position, bounds);
                        let target_scroll = m.scroll_for_thumb_start(local - m.thumb_len * 0.5);
                        set_axis_scroll(axis, &track_handle, target_scroll);
                        window.refresh();
                    }
                },
            )
            .on_drag_move(
                move |event: &DragMoveEvent<ScrollbarThumbDrag>, window, cx| {
                    let drag = event.drag(cx);
                    if drag.axis != axis {
                        return;
                    }
                    let (vp, max_s, cur) = axis_values(axis, &drag_handle);
                    let len = track_len_from_bounds(axis, event.bounds);
                    if let Some(m) = ScrollbarMetrics::compute(vp, max_s, cur, len) {
                        let local = local_axis_coord(axis, event.event.position, event.bounds);
                        let target_scroll = m.scroll_for_thumb_start(local - drag.grab_offset);
                        set_axis_scroll(axis, &drag_handle, target_scroll);
                        window.refresh();
                    }
                },
            )
            .child(thumb);

        track = match axis {
            ScrollbarAxis::Vertical => track.top_0().bottom_0().right_0().w(TRACK_THICKNESS),
            ScrollbarAxis::Horizontal => track.left_0().right_0().bottom_0().h(TRACK_THICKNESS),
        };

        track.into_any_element()
    }
}

struct DragGhost;

impl Render for DragGhost {
    fn render(&mut self, _: &mut Window, _: &mut Context<'_, Self>) -> impl IntoElement {
        Empty
    }
}
