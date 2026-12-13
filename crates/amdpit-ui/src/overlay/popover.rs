use super::appear;
use crate::Theme;
use gpui::{
    Anchor, AnyElement, App, Bounds, Context, Div, FocusHandle, Focusable, KeyDownEvent,
    MouseDownEvent, Pixels, SharedString, Window, anchored, deferred, div, point, prelude::*, px,
};
use std::{cell::Cell, rc::Rc};

const GAP: Pixels = px(5.);
const MARGIN: Pixels = px(8.);
const FRAME: Pixels = px(18.); // 8px padding and a 1px border on each side.

#[derive(Debug, Default)]
pub(super) struct Popup {
    pub open: bool,
    bounds: Rc<Cell<Bounds<Pixels>>>,
}

impl Popup {
    pub fn frame<V: 'static>(
        &self,
        trigger: impl IntoElement,
        content: Option<Div>,
        dismiss: impl Fn(&MouseDownEvent, &mut Window, &mut App) + 'static,
        cx: &Context<'_, V>,
    ) -> Div {
        let bounds = self.bounds.clone();
        let active = self.open;
        let owner = cx.weak_entity();
        let mut frame = div()
            .child(trigger)
            .on_children_prepainted(move |children, window, cx| {
                if let Some(&rect) = children.first()
                    && bounds.replace(rect) != rect
                    && active
                {
                    let owner = owner.clone();
                    window.defer(cx, move |_, cx| {
                        let _ = owner.update(cx, |_, cx| cx.notify());
                    });
                }
            });
        if let Some(content) = content {
            let target = self.bounds.get();
            let theme = cx.global::<Theme>();
            let panel = div()
                .occlude()
                .debug_selector(|| "popup-panel".into())
                .on_mouse_down_out(move |event, window, cx| {
                    if !target.contains(&event.position) {
                        dismiss(event, window, cx);
                    }
                })
                .p(Theme::SPACE_SM)
                .rounded(px(16.))
                .bg(theme.bg_secondary)
                .shadow_lg()
                .border_1()
                .border_color(theme.border)
                .text_color(theme.text_primary)
                .text_size(Theme::TEXT_SM)
                .font(theme.font_sans.clone())
                .child(content);
            // Attached placement flips around the *whole* trigger, including its gap.
            let popup = anchored()
                .attach(target, Anchor::BottomLeft)
                .offset(point(px(0.), GAP))
                .snap_to_window_with_margin(MARGIN)
                .child(appear("popup-in", panel, theme));
            frame = frame.child(deferred(popup).with_priority(1));
        }
        frame
    }

    pub fn menu(&self, window: &Window) -> Div {
        let trigger = self.bounds.get();
        let viewport = window.viewport_size();
        let room = trigger.top().max(viewport.height - trigger.bottom());
        div()
            .w((trigger.size.width - FRAME).max(px(160.)))
            .max_w((viewport.width - FRAME - MARGIN * 2).max(px(0.)))
            .max_h((room - FRAME - MARGIN - GAP).max(px(96.)))
    }
}

type Content = dyn Fn(&mut Window, &mut App) -> AnyElement;
pub struct Popover {
    popup: Popup,
    focus: FocusHandle,
    label: SharedString,
    content: Box<Content>,
}

impl std::fmt::Debug for Popover {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Popover")
            .field("label", &self.label)
            .field("open", &self.popup.open)
            .finish_non_exhaustive()
    }
}

impl Popover {
    pub fn new<E: IntoElement>(
        label: impl Into<SharedString>,
        content: impl Fn(&mut Window, &mut App) -> E + 'static,
        cx: &mut Context<'_, Self>,
    ) -> Self {
        Self {
            label: label.into(),
            popup: Popup::default(),
            focus: cx.focus_handle().tab_stop(true),
            content: Box::new(move |w, c| content(w, c).into_any_element()),
        }
    }

    pub fn is_open(&self) -> bool {
        self.popup.open
    }

    pub fn open(&mut self, window: &mut Window, cx: &mut Context<'_, Self>) {
        if !self.popup.open {
            self.popup.open = true;
            self.focus.focus(window, cx);
            cx.notify();
        }
    }

    pub fn close(&mut self, cx: &mut Context<'_, Self>) {
        if self.popup.open {
            self.popup.open = false;
            cx.notify();
        }
    }

    fn toggle(&mut self, window: &mut Window, cx: &mut Context<'_, Self>) {
        if self.popup.open {
            self.close(cx);
        } else {
            self.open(window, cx);
        }
        self.focus.focus(window, cx);
    }
}

impl Focusable for Popover {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl Render for Popover {
    fn render(&mut self, window: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        let content = self
            .popup
            .open
            .then(|| div().child((self.content)(window, cx)));
        let t = cx.global::<Theme>();
        let trigger = div()
            .id("popover-trigger")
            .cursor_pointer()
            .rounded(Theme::RADIUS_MD)
            .border_1()
            .border_color(if self.popup.open || self.focus.is_focused(window) {
                t.primary
            } else {
                t.border
            })
            .bg(t.bg_secondary)
            .px(Theme::SPACE_LG)
            .py(Theme::SPACE_SM)
            .text_color(t.text_primary)
            .child(self.label.clone())
            .on_click(cx.listener(|this, _, w, c| this.toggle(w, c)));
        self.popup
            .frame(
                trigger,
                content,
                cx.listener(|this, _, _, cx| this.close(cx)),
                cx,
            )
            .track_focus(&self.focus)
            .on_key_down(cx.listener(|this, e: &KeyDownEvent, w, c| {
                match e.keystroke.key.as_str() {
                    "escape" if this.popup.open => this.toggle(w, c),
                    "enter" | "space" if this.focus.is_focused(w) => this.toggle(w, c),
                    _ => return,
                }
                c.stop_propagation();
            }))
    }
}
