use super::appear;
use crate::{Button, ButtonSize, ButtonVariant, IconButton, IconName, Theme};
use gpui::{
    AnyElement, App, Context, FocusHandle, FontWeight, KeyDownEvent, SharedString, Window, black,
    deferred, div, prelude::*, px,
};
use std::{fmt, rc::Rc};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ModalId(u64);

type Handler = dyn Fn(&mut Window, &mut App);
pub struct ModalAction {
    label: SharedString,
    variant: ButtonVariant,
    keep_open: bool,
    handler: Rc<Handler>,
}

impl fmt::Debug for ModalAction {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ModalAction")
            .field("label", &self.label)
            .finish_non_exhaustive()
    }
}

impl ModalAction {
    pub fn new(
        label: impl Into<SharedString>,
        variant: ButtonVariant,
        handler: impl Fn(&mut Window, &mut App) + 'static,
    ) -> Self {
        Self {
            label: label.into(),
            variant,
            keep_open: false,
            handler: Rc::new(handler),
        }
    }
    pub fn cancel() -> Self {
        Self::new("Hủy", ButtonVariant::Secondary, |_, _| {})
    }

    /// Keep the parent on the stack when the action opens a child dialog.
    pub fn keep_open(mut self) -> Self {
        self.keep_open = true;
        self
    }
}

type Builder = dyn Fn(ModalId, &mut Window, &mut App) -> AnyElement;
pub struct Modal {
    title: SharedString,
    body: Box<Builder>,
    actions: Vec<ModalAction>,
}

impl fmt::Debug for Modal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Modal")
            .field("title", &self.title)
            .field("actions", &self.actions)
            .finish_non_exhaustive()
    }
}

impl Modal {
    pub fn new<E: IntoElement>(
        title: impl Into<SharedString>,
        builder: impl Fn(ModalId, &mut Window, &mut App) -> E + 'static,
    ) -> Self {
        Self {
            title: title.into(),
            body: Box::new(move |id, w, c| builder(id, w, c).into_any_element()),
            actions: Vec::new(),
        }
    }
    pub fn actions(mut self, actions: impl IntoIterator<Item = ModalAction>) -> Self {
        self.actions = actions.into_iter().collect();
        self
    }
}

pub fn confirm(
    title: impl Into<SharedString>,
    body: impl Into<SharedString>,
    actions: impl IntoIterator<Item = ModalAction>,
) -> Modal {
    let message = body.into();
    let mut dialog =
        Modal::new(title, move |_, _, _| div().child(message.clone())).actions(actions);
    if dialog.actions.is_empty() {
        dialog.actions.push(ModalAction::new(
            "Đồng ý",
            ButtonVariant::Primary,
            |_, _| {},
        ));
    }
    dialog
}

#[derive(Debug)]
struct Layer {
    id: ModalId,
    modal: Modal,
    scope: FocusHandle,
    close: FocusHandle,
    buttons: Vec<FocusHandle>,
    previous: Option<FocusHandle>,
    shown: bool,
}

/// One entity per window. Open with `host.update(cx, |host,cx| host.open(cx, dialog))`.
#[derive(Debug, Default)]
pub struct ModalHost {
    stack: Vec<Layer>,
    next: u64,
    restore: Option<FocusHandle>,
}

impl ModalHost {
    pub fn open(&mut self, cx: &mut Context<'_, Self>, builder: Modal) -> ModalId {
        self.next += 1;
        let id = ModalId(self.next);
        self.stack.push(Layer {
            id,
            buttons: builder
                .actions
                .iter()
                .map(|_| cx.focus_handle().tab_stop(true))
                .collect(),
            modal: builder,
            scope: cx.focus_handle(),
            close: cx.focus_handle().tab_stop(true),
            previous: None,
            shown: false,
        });
        cx.notify();
        id
    }

    pub fn top(&self) -> Option<ModalId> {
        self.stack.last().map(|layer| layer.id)
    }

    pub fn contains_focus(&self, w: &Window, cx: &App) -> bool {
        self.stack
            .last()
            .is_some_and(|layer| layer.scope.contains_focused(w, cx))
    }

    pub fn close(&mut self, id: ModalId, cx: &mut Context<'_, Self>) {
        let Some(index) = self.stack.iter().position(|layer| layer.id == id) else {
            return;
        };
        let layer = self.stack.remove(index);
        if layer.shown {
            if let Some(next) = self.stack.get_mut(index) {
                next.previous = layer.previous;
            } else {
                self.restore = layer.previous;
            }
        }
        cx.notify();
    }

    fn activate(&mut self, id: ModalId, index: usize, w: &mut Window, cx: &mut Context<'_, Self>) {
        let Some(layer) = self.stack.last().filter(|l| l.id == id) else {
            return;
        };
        let Some(action) = layer.modal.actions.get(index) else {
            return;
        };
        let callback = action.handler.clone();
        if !action.keep_open {
            self.close(id, cx);
        }
        // Allow the callback to open another dialog on the same host.
        w.defer(cx, move |w, cx| callback(w, cx));
    }

    fn key(&mut self, event: &KeyDownEvent, w: &mut Window, cx: &mut Context<'_, Self>) {
        let Some(layer) = self.stack.last() else {
            return;
        };
        let id = layer.id;
        match event.keystroke.key.as_str() {
            "escape" => self.close(id, cx),
            "tab" => {
                let reverse = event.keystroke.modifiers.shift;
                if reverse {
                    w.focus_prev(cx);
                } else {
                    w.focus_next(cx);
                }
                if !layer.scope.contains_focused(w, cx) {
                    let wrap = if reverse {
                        layer.buttons.last().unwrap_or(&layer.close)
                    } else {
                        &layer.close
                    };
                    wrap.focus(w, cx);
                }
            }
            "enter" | "space" if layer.close.is_focused(w) => self.close(id, cx),
            "enter" | "space" => {
                let Some(i) = layer.buttons.iter().position(|b| b.is_focused(w)) else {
                    return;
                };
                self.activate(id, i, w, cx);
            }
            _ => return,
        }
        cx.stop_propagation();
    }
}

impl Render for ModalHost {
    fn render(&mut self, w: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        if let Some(previous) = self.restore.take() {
            previous.focus(w, cx);
        }
        let Some(layer) = self.stack.last_mut() else {
            return div().absolute().into_any_element();
        };
        if !layer.shown {
            layer.shown = true;
            layer.previous = w.focused(cx);
            layer.buttons.last().unwrap_or(&layer.close).focus(w, cx);
        }
        let id = layer.id;
        let body = (layer.modal.body)(id, w, cx);
        let t = cx.global::<Theme>();
        let accent = t.primary;
        let border = move |focused| {
            if focused {
                accent
            } else {
                gpui::transparent_black()
            }
        };
        let close = div()
            .track_focus(&layer.close)
            .rounded(Theme::RADIUS_MD)
            .border_1()
            .border_color(border(layer.close.is_focused(w)))
            .child(
                IconButton::new("dismiss", IconName::X)
                    .size(ButtonSize::Sm)
                    .on_click(cx.listener(move |this, _, _, cx| this.close(id, cx))),
            );
        let actions = layer
            .modal
            .actions
            .iter()
            .zip(&layer.buttons)
            .enumerate()
            .map(|(i, (action, focus))| {
                div()
                    .track_focus(focus)
                    .rounded(Theme::RADIUS_MD)
                    .border_1()
                    .border_color(border(focus.is_focused(w)))
                    .child(
                        Button::new(("action", i), action.label.clone())
                            .variant(action.variant)
                            .on_click(
                                cx.listener(move |this, _, w, cx| this.activate(id, i, w, cx)),
                            ),
                    )
            });
        let panel = div()
            .id(("dialog", id.0))
            .debug_selector(|| "dialog".into())
            .occlude()
            .track_focus(&layer.scope)
            .tab_group()
            .on_key_down(cx.listener(Self::key))
            .flex()
            .flex_col()
            .gap(Theme::SPACE_LG)
            .p(Theme::SPACE_XL)
            .w(px(460.))
            .max_w_full()
            .max_h_full()
            .overflow_y_scroll()
            .rounded(Theme::RADIUS_LG)
            .shadow_lg()
            .bg(t.bg_secondary)
            .text_color(t.text_primary)
            .font(t.font_sans.clone())
            .text_size(Theme::TEXT_MD)
            .child(
                div()
                    .flex()
                    .justify_between()
                    .items_center()
                    .child(
                        div()
                            .font_weight(FontWeight::SEMIBOLD)
                            .text_size(px(17.))
                            .child(layer.modal.title.clone()),
                    )
                    .child(close),
            )
            .child(div().text_color(t.text_secondary).child(body))
            .when(!layer.buttons.is_empty(), |panel| {
                panel.child(
                    div()
                        .flex()
                        .flex_wrap()
                        .justify_end()
                        .gap(Theme::SPACE_SM)
                        .children(actions),
                )
            });
        let scrim = div()
            .absolute()
            .inset_0()
            .occlude()
            .bg(black().opacity(0.46))
            .flex()
            .items_center()
            .justify_center()
            .p(Theme::SPACE_LG)
            .child(panel);
        deferred(appear(("modal-in", id.0), scrim, t))
            .with_priority(2)
            .into_any_element()
    }
}
