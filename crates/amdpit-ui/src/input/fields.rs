use std::time::Duration;

use gpui::{
    App, Context, Entity, EventEmitter, FocusHandle, Focusable, SharedString, Subscription, Task,
    Window, div, prelude::*, px,
};

use super::{TextInput, TextInputEvent};
use crate::{ButtonSize, Icon, IconButton, IconName, Theme};

#[derive(Debug)]
pub struct TextArea {
    input: Entity<TextInput>,
    _events: Subscription,
}

impl TextArea {
    pub fn new(
        placeholder: impl Into<SharedString>,
        window: &mut Window,
        cx: &mut Context<'_, Self>,
    ) -> Self {
        let input = cx.new(|cx| {
            let mut field = TextInput::new(window, cx).placeholder(placeholder);
            field.multiline = true;
            field
        });
        let events = cx.subscribe(&input, |_, _, event, cx| cx.emit(event.clone()));
        Self {
            input,
            _events: events,
        }
    }
}

impl Render for TextArea {
    fn render(&mut self, _: &mut Window, _: &mut Context<'_, Self>) -> impl IntoElement {
        self.input.clone()
    }
}

/// Unsigned integers by default. Bounds are inclusive. The decimal separator is a dot.
#[derive(Clone, Copy, Debug)]
pub struct NumberOptions {
    pub signed: bool,
    pub decimal: bool,
    pub min: Option<f64>,
    pub max: Option<f64>,
    pub step: f64,
}

impl Default for NumberOptions {
    fn default() -> Self {
        Self {
            signed: false,
            decimal: false,
            min: None,
            max: None,
            step: 1.,
        }
    }
}

impl NumberOptions {
    fn bounds(self) -> (f64, f64) {
        let lower = if self.signed { f64::MIN } else { 0. };
        let min = self.min.unwrap_or(lower).max(lower);
        let max = self.max.unwrap_or(f64::MAX).max(min);
        (min, max)
    }

    pub(super) fn parse(self, text: &str) -> Option<f64> {
        // Keep a trailing separator editable without publishing a partial decimal.
        if text.ends_with('.') {
            return None;
        }
        let value = text.parse::<f64>().ok()?;
        let (min, max) = self.bounds();
        (value.is_finite() && (min..=max).contains(&value)).then_some(value)
    }

    pub(super) fn accepts(self, text: &str) -> bool {
        let digits = if self.signed {
            text.strip_prefix('-').unwrap_or(text)
        } else {
            text
        };
        let mut dot = self.decimal;
        for ch in digits.chars() {
            if ch == '.' && dot {
                dot = false;
            } else if !ch.is_ascii_digit() {
                return false;
            }
        }
        if digits.is_empty() || digits == "." {
            return true;
        }
        let Ok(value) = text.parse::<f64>() else {
            return false;
        };
        let (min, max) = self.bounds();
        // Permit a partial prefix (e.g. 1 before 10 for a minimum of 10).
        // Only complete, in-range values are committed or emitted.
        value.is_finite() && value >= min.min(0.) && value <= max.max(0.)
    }

    fn step_from(self, current: f64, direction: f64) -> String {
        let (min, max) = self.bounds();
        let step = if self.step.is_finite() && self.step > 0. {
            self.step
        } else {
            1.
        };
        let step = if self.decimal {
            step
        } else {
            step.round().max(1.)
        };
        let precision = |v: f64| {
            v.to_string()
                .split_once('.')
                .map_or(0, |(_, rest)| rest.len())
        };
        let places = precision(current).max(precision(step));
        let next = (current + direction * step).clamp(min, max);
        if next == min || next == max {
            next.to_string()
        } else {
            format!("{next:.places$}")
        }
    }
}

#[derive(Debug)]
pub struct NumberInput {
    input: Entity<TextInput>,
    options: NumberOptions,
    _events: Subscription,
}

impl NumberInput {
    pub fn new(options: NumberOptions, window: &mut Window, cx: &mut Context<'_, Self>) -> Self {
        let input = cx.new(|cx| {
            let mut field = TextInput::new(window, cx).placeholder("0");
            field.number = Some(options);
            field
        });
        let events = cx.subscribe(&input, |_, _, event, cx| cx.emit(event.clone()));
        Self {
            input,
            options,
            _events: events,
        }
    }

    pub fn value(&self, cx: &App) -> Option<f64> {
        self.options.parse(self.input.read(cx).value())
    }

    fn step(&self, direction: f64, window: &mut Window, cx: &mut Context<'_, Self>) {
        let next = self
            .options
            .step_from(self.value(cx).unwrap_or(0.), direction);
        self.input
            .update(cx, |field, cx| field.set_value(&next, window, cx));
    }
}

impl Render for NumberInput {
    fn render(&mut self, _: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        div()
            .flex()
            .items_center()
            .gap(Theme::SPACE_SM)
            .child(
                IconButton::new("decrement", IconName::Minus)
                    .size(ButtonSize::Sm)
                    .on_click(cx.listener(|this, _, window, cx| this.step(-1., window, cx))),
            )
            .child(div().flex_1().min_w_0().child(self.input.clone()))
            .child(
                IconButton::new("increment", IconName::Plus)
                    .size(ButtonSize::Sm)
                    .on_click(cx.listener(|this, _, window, cx| this.step(1., window, cx))),
            )
    }
}

pub struct SearchBox {
    input: Entity<TextInput>,
    _events: Subscription,
    pending: Option<Task<()>>,
}

impl std::fmt::Debug for SearchBox {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("SearchBox")
            .field("pending", &self.pending.is_some())
            .finish_non_exhaustive()
    }
}

impl SearchBox {
    pub fn new(
        placeholder: impl Into<SharedString>,
        window: &mut Window,
        cx: &mut Context<'_, Self>,
    ) -> Self {
        let input = cx.new(|cx| TextInput::new(window, cx).placeholder(placeholder));
        let events = cx.subscribe(&input, |this, _, event, cx| match event {
            TextInputEvent::Changed(value) => {
                let query = value.clone();
                let timer = cx.background_executor().timer(Duration::from_millis(250));
                // Dropping the previous task cancels its pending notification.
                this.pending = Some(cx.spawn(async move |this, cx| {
                    timer.await;
                    let _ = this.update(cx, |this, cx| {
                        // An uncommitted IME preview can still be cancelled.
                        if this.input.read(cx).committed == query {
                            cx.emit(TextInputEvent::Changed(query));
                        }
                    });
                }));
            }
            TextInputEvent::Submitted | TextInputEvent::Blurred => cx.emit(event.clone()),
        });
        Self {
            input,
            _events: events,
            pending: None,
        }
    }
}

impl Render for SearchBox {
    fn render(&mut self, _: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        div()
            .flex()
            .items_center()
            .gap(Theme::SPACE_SM)
            .child(Icon::new(IconName::Search).size(px(18.)))
            .child(div().flex_1().min_w_0().child(self.input.clone()))
            .child(
                IconButton::new("clear", IconName::X)
                    .size(ButtonSize::Sm)
                    .on_click(cx.listener(|this, _, window, cx| {
                        this.input.update(cx, |field, cx| {
                            field.set_value("", window, cx);
                            field.focus.focus(window, cx);
                        });
                    })),
            )
    }
}

macro_rules! input_field {
    ($field:ty) => {
        impl $field {
            pub fn input(&self) -> &Entity<TextInput> {
                &self.input
            }
        }
        impl EventEmitter<TextInputEvent> for $field {}
        impl Focusable for $field {
            fn focus_handle(&self, cx: &App) -> FocusHandle {
                self.input.read(cx).focus_handle(cx)
            }
        }
    };
}

input_field!(TextArea);
input_field!(NumberInput);
input_field!(SearchBox);
