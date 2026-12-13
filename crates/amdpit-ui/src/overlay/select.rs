use super::popover::Popup;
use crate::{Icon, IconName, TextInput, TextInputEvent, Theme};
use gpui::{
    App, Context, Div, Entity, EventEmitter, FocusHandle, Focusable, KeyDownEvent, ScrollStrategy,
    SharedString, Subscription, UniformListScrollHandle, Window, div, prelude::*, px, uniform_list,
};
use std::rc::Rc;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SelectionChanged<T>(pub Vec<T>);

pub type MultiSelect<T> = Select<T, true>;

#[derive(Debug)]
pub struct Select<T, const MULTIPLE: bool = false> {
    popup: Popup,
    focus: FocusHandle,
    placeholder: SharedString,
    items: Vec<(T, SharedString)>,
    visible: Rc<Vec<usize>>,
    selected: Vec<usize>,
    cursor: usize,
    scroll: UniformListScrollHandle,
    search: Option<Entity<TextInput>>,
    _events: Option<Subscription>,
}

impl<T: 'static, const M: bool> EventEmitter<SelectionChanged<T>> for Select<T, M> {}
impl<T: 'static, const M: bool> Focusable for Select<T, M> {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl<T: Clone + 'static, const M: bool> Select<T, M> {
    pub fn new(
        placeholder: impl Into<SharedString>,
        items: impl IntoIterator<Item = (T, impl Into<SharedString>)>,
        searchable: bool,
        window: &mut Window,
        cx: &mut Context<'_, Self>,
    ) -> Self {
        let items: Vec<_> = items.into_iter().map(|(v, s)| (v, s.into())).collect();
        let search = (searchable && items.len() > 10)
            .then(|| cx.new(|cx| TextInput::new(window, cx).placeholder("Tìm kiếm…")));
        let events = search.as_ref().map(|input| {
            cx.subscribe_in(input, window, |this, _, event, w, cx| {
                if !this.popup.open {
                    return;
                }
                match event {
                    TextInputEvent::Changed(text) => {
                        let query = text.trim().to_lowercase();
                        this.visible = Rc::new(
                            this.items
                                .iter()
                                .enumerate()
                                .filter(|(_, (_, label))| {
                                    query.is_empty() || label.to_lowercase().contains(&query)
                                })
                                .map(|(i, _)| i)
                                .collect(),
                        );
                        this.highlight(0, cx);
                    }
                    TextInputEvent::Submitted => this.accept(w, cx),
                    TextInputEvent::Blurred => {}
                }
            })
        });
        Self {
            focus: cx.focus_handle().tab_stop(true),
            popup: Popup::default(),
            placeholder: placeholder.into(),
            visible: Rc::new((0..items.len()).collect()),
            items,
            selected: Vec::new(),
            cursor: 0,
            search,
            _events: events,
            scroll: UniformListScrollHandle::default(),
        }
    }

    pub fn is_open(&self) -> bool {
        self.popup.open
    }
    pub fn values(&self) -> Vec<T> {
        self.selected
            .iter()
            .map(|&i| self.items[i].0.clone())
            .collect()
    }

    fn highlight(&mut self, index: usize, cx: &mut Context<'_, Self>) {
        self.cursor = index;
        if !self.visible.is_empty() {
            self.scroll.scroll_to_item(index, ScrollStrategy::Nearest);
        }
        cx.notify();
    }

    fn open(&mut self, w: &mut Window, cx: &mut Context<'_, Self>) {
        self.popup.open = true;
        if let Some(input) = &self.search {
            input.read(cx).focus_handle(cx).focus(w, cx);
        } else {
            self.focus.focus(w, cx);
        }
        self.highlight(self.selected.first().copied().unwrap_or(0), cx);
    }

    fn close(&mut self, w: &mut Window, cx: &mut Context<'_, Self>) {
        self.popup.open = false;
        if let Some(input) = &self.search {
            input.update(cx, |input, cx| input.set_value("", w, cx));
            self.visible = Rc::new((0..self.items.len()).collect());
        }
        self.focus.focus(w, cx);
        cx.notify();
    }

    fn accept(&mut self, w: &mut Window, cx: &mut Context<'_, Self>) {
        if let Some(&i) = self.visible.get(self.cursor) {
            self.choose(i, w, cx);
        }
    }

    fn choose(&mut self, i: usize, w: &mut Window, cx: &mut Context<'_, Self>) {
        if M {
            if let Some(index) = self.selected.iter().position(|&s| s == i) {
                self.selected.remove(index);
            } else {
                self.selected.push(i);
            }
            cx.notify();
        } else {
            self.close(w, cx);
            if self.selected == [i] {
                return;
            }
            self.selected = vec![i];
        }
        cx.emit(SelectionChanged(self.values()));
    }

    fn key(&mut self, event: &KeyDownEvent, w: &mut Window, cx: &mut Context<'_, Self>) {
        let key = event.keystroke.key.as_str();
        let n = self.visible.len();
        match key {
            "up" | "down" | "enter" if !self.popup.open => self.open(w, cx),
            "escape" | "tab" if self.popup.open => self.close(w, cx),
            "up" if n > 0 => self.highlight((self.cursor + n - 1) % n, cx),
            "down" if n > 0 => self.highlight((self.cursor + 1) % n, cx),
            "enter" if self.search.is_none() => self.accept(w, cx),
            _ => return,
        }
        cx.stop_propagation();
    }

    fn menu(&self, w: &Window, cx: &Context<'_, Self>) -> Div {
        let n = self.visible.len();
        let owner = cx.weak_entity();
        let visible = self.visible.clone();
        let primary = cx.global::<Theme>().primary;
        let rows = uniform_list("options", n, move |range, _, cx| {
            let Some(view) = owner.upgrade() else {
                return Vec::new();
            };
            let this = view.read(cx);
            range
                .map(|row| {
                    let i = visible[row];
                    let selected = this.selected.contains(&i);
                    let owner = owner.clone();
                    div()
                        .id(("item", i))
                        .debug_selector(move || format!("option-{i}"))
                        .h(px(42.))
                        .w_full()
                        .flex()
                        .items_center()
                        .px(Theme::SPACE_MD)
                        .rounded(Theme::RADIUS_MD)
                        .cursor_pointer()
                        .when(row == this.cursor, |d| d.bg(primary.opacity(0.13)))
                        .when(selected, |d| d.text_color(primary))
                        .hover(move |s| s.bg(primary.opacity(0.1)))
                        .child(
                            div()
                                .flex_1()
                                .min_w_0()
                                .truncate()
                                .child(this.items[i].1.clone()),
                        )
                        .when(selected, |d| {
                            d.child(Icon::new(IconName::Check).color(primary))
                        })
                        .on_click(move |_, w, cx| {
                            let _ = owner.update(cx, |this, cx| {
                                this.cursor = row;
                                this.choose(i, w, cx);
                            });
                        })
                })
                .collect()
        })
        .track_scroll(&self.scroll)
        .w_full()
        .min_h_0()
        .h(px(42.) * n.min(6));
        self.popup
            .menu(w)
            .flex()
            .flex_col()
            .gap(px(4.))
            .children(self.search.clone())
            .when(n == 0, |d| {
                d.child(div().p(Theme::SPACE_SM).child("Không có kết quả"))
            })
            .when(n > 0, |d| d.child(rows))
    }
}

impl<T: Clone + 'static, const M: bool> Render for Select<T, M> {
    fn render(&mut self, w: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        let t = cx.global::<Theme>();
        let primary = t.primary;
        let mut label = div().flex_1().min_w_0().flex().gap(px(4.)).flex_wrap();
        if self.selected.is_empty() {
            label = label
                .text_color(t.text_secondary)
                .child(self.placeholder.clone());
        } else if M {
            for &i in self.selected.iter().take(4) {
                label = label.child(
                    div()
                        .id(("chip", i))
                        .debug_selector(move || format!("chip-{i}"))
                        .rounded(Theme::RADIUS_FULL)
                        .bg(primary.opacity(0.12))
                        .flex()
                        .items_center()
                        .px(Theme::SPACE_SM)
                        .py(px(3.))
                        .gap(px(4.))
                        .max_w_full()
                        .child(div().min_w_0().truncate().child(self.items[i].1.clone()))
                        .child(Icon::new(IconName::X).size(px(12.)))
                        .on_click(cx.listener(move |this, _, w, cx| {
                            cx.stop_propagation();
                            this.choose(i, w, cx);
                        })),
                );
            }
            if self.selected.len() > 4 {
                label = label.child(format!("+{}", self.selected.len() - 4));
            }
        } else {
            label = label.child(
                div()
                    .truncate()
                    .child(self.items[self.selected[0]].1.clone()),
            );
        }
        let trigger = div()
            .id("select-trigger")
            .w_full()
            .min_h(px(46.))
            .py(px(5.))
            .px(Theme::SPACE_MD)
            .rounded(px(14.))
            .border_1()
            .bg(t.bg_secondary)
            .text_color(t.text_primary)
            .text_size(Theme::TEXT_MD)
            .border_color(if self.popup.open || self.focus.is_focused(w) {
                primary
            } else {
                t.border
            })
            .flex()
            .items_center()
            .gap(Theme::SPACE_SM)
            .cursor_pointer()
            .child(label)
            .child(
                div()
                    .rounded(Theme::RADIUS_FULL)
                    .p(px(4.))
                    .bg(primary.opacity(0.1))
                    .child(
                        Icon::new(if self.popup.open {
                            IconName::ChevronUp
                        } else {
                            IconName::ChevronDown
                        })
                        .color(primary),
                    ),
            )
            .on_click(cx.listener(|this, _, w, cx| {
                if this.popup.open {
                    this.close(w, cx)
                } else {
                    this.open(w, cx)
                }
            }));
        let content = self.popup.open.then(|| self.menu(w, cx));
        self.popup
            .frame(
                trigger,
                content,
                cx.listener(|this, _, w, cx| this.close(w, cx)),
                cx,
            )
            .w_full()
            .track_focus(&self.focus)
            .on_key_down(cx.listener(Self::key))
    }
}
