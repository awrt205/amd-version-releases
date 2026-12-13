//! GPUI input entities. All edit offsets are UTF-8 bytes internally.
//! Native text services use UTF-16 and the masked view has a separate display map.

mod fields;
mod ime;
mod layout;

pub use fields::{NumberInput, NumberOptions, SearchBox, TextArea};

use std::{fmt, ops::Range};

use gpui::{
    App, ClipboardItem, Context, CursorStyle, EntityInputHandler, EventEmitter, FocusHandle,
    Focusable, KeyDownEvent, MouseButton, MouseDownEvent, MouseMoveEvent, Pixels, Point,
    ScrollEvent, SharedString, Subscription, Window, canvas, div, prelude::*, px,
};
use unicode_segmentation::UnicodeSegmentation;

use crate::Theme;
use layout::{LINE_HEIGHT, Layout};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TextInputEvent {
    Changed(SharedString),
    Submitted,
    Blurred,
}

pub struct TextInput {
    focus: FocusHandle,
    _blur: Subscription,
    text: SharedString,
    committed: SharedString,
    placeholder: SharedString,
    anchor: usize,
    cursor: usize,
    marked: Option<Range<usize>>,
    dragging: bool,
    masked: bool,
    disabled: bool,
    error: bool,
    max_len: Option<usize>,
    multiline: bool,
    number: Option<NumberOptions>,
    layout: Option<Layout>,
    scroll: Point<Pixels>,
    reveal_cursor: bool,
}

impl fmt::Debug for TextInput {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        // Avoid logging the contents of password fields.
        f.debug_struct("TextInput")
            .field("masked", &self.masked)
            .field("multiline", &self.multiline)
            .finish_non_exhaustive()
    }
}

impl EventEmitter<TextInputEvent> for TextInput {}

impl Focusable for TextInput {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl TextInput {
    pub fn new(window: &mut Window, cx: &mut Context<'_, Self>) -> Self {
        let focus = cx.focus_handle();
        let blur = cx.on_blur(&focus, window, |this, window, cx| {
            this.dragging = false;
            this.unmark_text(window, cx);
            if this.invalid_number() {
                let previous = this.committed.clone();
                this.set_value(&previous, window, cx);
            }
            cx.emit(TextInputEvent::Blurred);
        });
        Self {
            focus,
            _blur: blur,
            text: SharedString::default(),
            committed: SharedString::default(),
            placeholder: SharedString::default(),
            anchor: 0,
            cursor: 0,
            marked: None,
            dragging: false,
            masked: false,
            disabled: false,
            error: false,
            max_len: None,
            multiline: false,
            number: None,
            layout: None,
            scroll: Point::default(),
            reveal_cursor: true,
        }
    }

    pub fn placeholder(mut self, text: impl Into<SharedString>) -> Self {
        self.placeholder = text.into();
        self
    }

    pub fn masked(mut self, masked: bool) -> Self {
        self.masked = masked;
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    /// Limit committed text in extended grapheme clusters, not bytes or UTF-16 units.
    pub fn max_len(mut self, limit: usize) -> Self {
        self.max_len = Some(limit);
        self
    }

    pub fn set_error(&mut self, error: bool, cx: &mut Context<'_, Self>) {
        if self.error != error {
            self.error = error;
            cx.notify();
        }
    }

    pub fn value(&self) -> &str {
        &self.text
    }

    pub fn display_text(&self) -> SharedString {
        if self.masked {
            "•".repeat(self.text.graphemes(true).count()).into()
        } else {
            self.text.clone()
        }
    }

    pub fn set_value(&mut self, value: &str, window: &mut Window, cx: &mut Context<'_, Self>) {
        self.replace(0..self.text.len(), value, None, window, cx);
    }

    fn invalid_number(&self) -> bool {
        self.number
            .is_some_and(|options| options.parse(&self.text).is_none())
    }

    fn selection(&self) -> Range<usize> {
        self.anchor.min(self.cursor)..self.anchor.max(self.cursor)
    }

    fn previous(&self) -> usize {
        self.text[..self.cursor]
            .grapheme_indices(true)
            .next_back()
            .map_or(0, |(i, _)| i)
    }

    fn next(&self) -> usize {
        self.cursor
            + self.text[self.cursor..]
                .graphemes(true)
                .next()
                .map_or(0, str::len)
    }

    fn select(
        &mut self,
        anchor: usize,
        cursor: usize,
        window: &mut Window,
        cx: &mut Context<'_, Self>,
    ) {
        if (self.anchor, self.cursor) != (anchor, cursor) {
            self.anchor = anchor;
            self.cursor = cursor;
            self.reveal_cursor = true;
            window.notify_text_selection_changed(&self.focus);
            cx.notify();
        }
    }

    fn move_to(
        &mut self,
        index: usize,
        extend: bool,
        window: &mut Window,
        cx: &mut Context<'_, Self>,
    ) {
        self.select(if extend { self.anchor } else { index }, index, window, cx);
    }

    fn key_down(&mut self, event: &KeyDownEvent, window: &mut Window, cx: &mut Context<'_, Self>) {
        let key = event.keystroke.key.as_str();
        let modifiers = event.keystroke.modifiers;
        if self.disabled || modifiers.alt || modifiers.platform || event.prefer_character_input {
            return;
        }
        let selection = self.selection();
        let extend = modifiers.shift;
        match (modifiers.control, key) {
            (true, "a") => self.select(0, self.text.len(), window, cx),
            (true, "c" | "x") => {
                if !self.masked && !selection.is_empty() {
                    cx.write_to_clipboard(ClipboardItem::new_string(
                        self.text[selection.clone()].to_owned(),
                    ));
                    if key == "x" {
                        self.replace(selection, "", None, window, cx);
                    }
                }
            }
            (true, "v") => {
                if let Some(item) = cx.read_from_clipboard() {
                    self.paste(item, window, cx);
                }
            }
            (false, "left" | "right" | "home" | "end" | "up" | "down") => {
                let target = match key {
                    "left" if !extend && !selection.is_empty() => selection.start,
                    "right" if !extend && !selection.is_empty() => selection.end,
                    "left" => self.previous(),
                    "right" => self.next(),
                    "home" => self.text[..self.cursor].rfind('\n').map_or(0, |i| i + 1),
                    "end" => self.text[self.cursor..]
                        .find('\n')
                        .map_or(self.text.len(), |i| self.cursor + i),
                    "up" | "down" if self.multiline => {
                        let Some(layout) = &self.layout else { return };
                        let mut point = layout.position(self.cursor);
                        point.y += if key == "up" {
                            -LINE_HEIGHT
                        } else {
                            LINE_HEIGHT
                        };
                        layout.index(point)
                    }
                    _ => return,
                };
                self.move_to(target, extend, window, cx);
            }
            (false, "backspace" | "delete") => {
                let range = if !selection.is_empty() {
                    selection
                } else if key == "backspace" {
                    self.previous()..self.cursor
                } else {
                    self.cursor..self.next()
                };
                if !range.is_empty() {
                    self.replace(range, "", None, window, cx);
                }
            }
            (_, "enter") => {
                if self.marked.is_some() {
                    return;
                }
                if self.multiline && !modifiers.control {
                    self.replace(selection, "\n", None, window, cx);
                } else if !self.invalid_number() {
                    cx.emit(TextInputEvent::Submitted);
                }
            }
            _ => return,
        }
        cx.stop_propagation();
    }

    fn mouse_down(
        &mut self,
        event: &MouseDownEvent,
        window: &mut Window,
        cx: &mut Context<'_, Self>,
    ) {
        self.focus.focus(window, cx);
        window.request_virtual_keyboard();
        self.dragging = true;
        if let Some(layout) = &self.layout {
            self.move_to(
                layout.index(event.position),
                event.modifiers.shift,
                window,
                cx,
            );
        }
    }

    fn mouse_move(
        &mut self,
        event: &MouseMoveEvent,
        window: &mut Window,
        cx: &mut Context<'_, Self>,
    ) {
        if self.dragging
            && event.dragging()
            && let Some(layout) = &self.layout
        {
            self.move_to(layout.index(event.position), true, window, cx);
        }
    }

    fn wheel(&mut self, event: &ScrollEvent, _: &mut Window, cx: &mut Context<'_, Self>) {
        if let Some(layout) = &self.layout {
            let y = (self.scroll.y - event.delta.pixel_delta(LINE_HEIGHT).y)
                .clamp(px(0.), layout.max_y());
            if self.scroll.y != y {
                self.scroll.y = y;
                self.reveal_cursor = false;
                cx.stop_propagation();
                cx.notify();
            }
        }
    }
}

impl Render for TextInput {
    fn render(&mut self, window: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        let t = cx.global::<Theme>();
        let focused = !self.disabled && self.focus.is_focused(window);
        let invalid = self.error || (self.invalid_number() && !self.text.is_empty());
        let accent = if invalid { t.danger } else { t.primary };
        let entity = cx.entity();
        let weak = cx.weak_entity();
        let content = canvas(
            move |bounds, window, cx| {
                let _ = weak.update(cx, |input, cx| input.prepare(bounds, window, cx));
            },
            move |bounds, (), window, cx| {
                entity.update(cx, |input, cx| {
                    if !input.disabled {
                        window.handle_input(
                            &input.focus,
                            gpui::ElementInputHandler::new(bounds, entity.clone()),
                            cx,
                        );
                    }
                    if let Some(layout) = &input.layout {
                        layout.paint(input, focused, window, cx);
                    }
                });
            },
        )
        .w_full()
        .h(if self.multiline {
            LINE_HEIGHT * 5
        } else {
            LINE_HEIGHT
        });

        div()
            .w_full()
            .flex_shrink_0()
            .rounded(Theme::RADIUS_MD)
            .border_2()
            .border_color(if focused {
                accent.opacity(0.22)
            } else {
                gpui::transparent_black()
            })
            .child(
                div()
                    .id("text-input")
                    .w_full()
                    .rounded(Theme::RADIUS_MD)
                    .font(t.font_sans.clone())
                    .text_size(Theme::TEXT_MD)
                    .text_color(t.text_primary)
                    .px(Theme::SPACE_LG)
                    .py(Theme::SPACE_MD)
                    .bg(t.bg_tertiary)
                    .border_1()
                    .border_color(if focused || invalid { accent } else { t.border })
                    .when(self.disabled, |field| field.opacity(0.6))
                    .when(!self.disabled, |field| {
                        field
                            .track_focus(&self.focus)
                            .cursor(CursorStyle::IBeam)
                            .on_key_down(cx.listener(Self::key_down))
                            .on_mouse_down(MouseButton::Left, cx.listener(Self::mouse_down))
                            .on_mouse_move(cx.listener(Self::mouse_move))
                            .on_mouse_up(
                                MouseButton::Left,
                                cx.listener(|this, _, _, _| this.dragging = false),
                            )
                            .on_mouse_up_out(
                                MouseButton::Left,
                                cx.listener(|this, _, _, _| this.dragging = false),
                            )
                            .when(self.multiline, |field| {
                                field.on_scroll(cx.listener(Self::wheel))
                            })
                    })
                    .child(content),
            )
    }
}
