//! Drag-and-drop reorderable list built on GPUI native `on_drag` / `on_drop`
//! (replaces `@dnd-kit`), backed by `uniform_list` + keyboard `Alt+↑/↓` reordering.

use std::{
    fmt,
    rc::Rc,
    sync::atomic::{AtomicUsize, Ordering},
};

use gpui::{
    App, Context, CursorStyle, EventEmitter, FocusHandle, Focusable, Half, MouseButton, Pixels,
    Point, ScrollStrategy, SharedString, UniformListScrollHandle, Window, div, prelude::*, px,
    uniform_list,
};

use crate::{
    EmptyState, Icon, IconName, Scrollbar, Theme,
    keymap::{
        ListEnd, ListHome, ListMoveDown, ListMoveUp, ListReorderDown, ListReorderUp,
        SORTABLE_LIST_CONTEXT,
    },
};

static NEXT_LIST_ID: AtomicUsize = AtomicUsize::new(1);
const DEFAULT_ITEM_HEIGHT: Pixels = px(42.);

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SortableEvent {
    Reordered { from: usize, to: usize },
    Selected(usize),
}

#[derive(Debug, Clone)]
struct SortableDrag {
    list_id: usize,
    from_index: usize,
    label: SharedString,
    position: Point<Pixels>,
}

impl SortableDrag {
    fn at(&self, position: Point<Pixels>) -> Self {
        Self {
            list_id: self.list_id,
            from_index: self.from_index,
            label: self.label.clone(),
            position,
        }
    }
}

impl Render for SortableDrag {
    fn render(&mut self, _: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        let theme = cx.global::<Theme>();
        let width = px(220.);
        let height = px(38.);
        div()
            .pl(self.position.x - width.half())
            .pt(self.position.y - height.half())
            .child(
                div()
                    .w(width)
                    .h(height)
                    .px(Theme::SPACE_MD)
                    .rounded(Theme::RADIUS_MD)
                    .bg(theme.bg_secondary.opacity(0.95))
                    .border_1()
                    .border_color(theme.primary)
                    .shadow_md()
                    .flex()
                    .items_center()
                    .gap(Theme::SPACE_SM)
                    .font(theme.font_sans.clone())
                    .text_size(Theme::TEXT_SM)
                    .text_color(theme.text_primary)
                    .child(Icon::new(IconName::GripVertical).size(px(14.)).color(theme.primary))
                    .child(div().flex_1().min_w_0().truncate().child(self.label.clone())),
            )
    }
}

type LabelFn<T> = Rc<dyn Fn(&T) -> SharedString>;

/// Virtualized, drag-and-drop + keyboard reorderable list.
pub struct SortableList<T: 'static> {
    list_id: usize,
    items: Vec<T>,
    label: LabelFn<T>,
    selected: Option<usize>,
    row_height: Pixels,
    scroll_handle: UniformListScrollHandle,
    focus: FocusHandle,
    empty_title: SharedString,
}

impl<T: 'static> fmt::Debug for SortableList<T> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SortableList")
            .field("list_id", &self.list_id)
            .field("len", &self.items.len())
            .field("selected", &self.selected)
            .finish_non_exhaustive()
    }
}

impl<T: 'static> EventEmitter<SortableEvent> for SortableList<T> {}

impl<T: 'static> Focusable for SortableList<T> {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl<T: 'static> SortableList<T> {
    pub fn new(
        items: Vec<T>,
        label: impl Fn(&T) -> SharedString + 'static,
        cx: &mut Context<'_, Self>,
    ) -> Self {
        Self {
            list_id: NEXT_LIST_ID.fetch_add(1, Ordering::Relaxed),
            items,
            label: Rc::new(label),
            selected: None,
            row_height: DEFAULT_ITEM_HEIGHT,
            scroll_handle: UniformListScrollHandle::new(),
            focus: cx.focus_handle().tab_stop(true),
            empty_title: "Danh sách trống".into(),
        }
    }

    pub fn row_height(mut self, height: Pixels) -> Self {
        self.row_height = height.max(px(28.));
        self
    }

    pub fn items(&self) -> &[T] {
        &self.items
    }

    pub fn selected(&self) -> Option<usize> {
        self.selected
    }

    pub fn set_items(&mut self, items: Vec<T>, cx: &mut Context<'_, Self>) {
        self.items = items;
        if let Some(sel) = self.selected {
            if self.items.is_empty() {
                self.selected = None;
            } else {
                self.selected = Some(sel.min(self.items.len() - 1));
            }
        }
        cx.notify();
    }

    pub fn move_item(&mut self, from: usize, to: usize, cx: &mut Context<'_, Self>) -> bool {
        let len = self.items.len();
        if from >= len || to >= len || from == to {
            return false;
        }
        let item = self.items.remove(from);
        self.items.insert(to, item);
        self.selected = Some(to);
        self.scroll_handle
            .scroll_to_item(to, ScrollStrategy::Nearest);
        cx.emit(SortableEvent::Reordered { from, to });
        cx.notify();
        true
    }

    fn select(&mut self, index: usize, cx: &mut Context<'_, Self>) {
        if index >= self.items.len() {
            return;
        }
        if self.selected != Some(index) {
            self.selected = Some(index);
            self.scroll_handle
                .scroll_to_item(index, ScrollStrategy::Nearest);
            cx.emit(SortableEvent::Selected(index));
            cx.notify();
        }
    }

    fn move_selection(&mut self, delta: isize, cx: &mut Context<'_, Self>) {
        if self.items.is_empty() {
            return;
        }
        let max = (self.items.len() - 1) as isize;
        let cur = self
            .selected
            .map(|i| i as isize)
            .unwrap_or(if delta >= 0 { -1 } else { self.items.len() as isize });
        let next = (cur + delta).clamp(0, max) as usize;
        self.select(next, cx);
    }

    fn reorder_selected(&mut self, delta: isize, cx: &mut Context<'_, Self>) {
        let Some(from) = self.selected else {
            return;
        };
        let len = self.items.len();
        if len < 2 {
            return;
        }
        let to = (from as isize + delta).clamp(0, (len - 1) as isize) as usize;
        self.move_item(from, to, cx);
    }
}

impl<T: 'static> Render for SortableList<T> {
    fn render(&mut self, window: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        let theme = cx.global::<Theme>();
        let bg_secondary = theme.bg_secondary;
        let bg_hover = theme.bg_hover;
        let border = theme.border;
        let primary = theme.primary;
        let text_primary = theme.text_primary;
        let text_muted = theme.text_muted;
        let font_sans = theme.font_sans.clone();
        let focused = self.focus.is_focused(window);
        let row_height = self.row_height;
        let list_id = self.list_id;
        let len = self.items.len();

        let body = if len == 0 {
            div()
                .flex_1()
                .p(Theme::SPACE_MD)
                .child(EmptyState::new(self.empty_title.clone()))
                .into_any_element()
        } else {
            let owner = cx.weak_entity();
            let list = uniform_list("amdpit-sortable-rows", len, move |range, _, cx| {
                let Some(view) = owner.upgrade() else {
                    return Vec::new();
                };
                let this = view.read(cx);
                let mut out = Vec::with_capacity(range.len());
                for index in range {
                    let Some(item) = this.items.get(index) else {
                        continue;
                    };
                    let label = (this.label)(item);
                    let selected = this.selected == Some(index);
                    let drag_payload = SortableDrag {
                        list_id,
                        from_index: index,
                        label: label.clone(),
                        position: Point::default(),
                    };
                    let owner_click = owner.clone();
                    let owner_drop = owner.clone();
                    out.push(
                        div()
                            .id(("sortable-item", index))
                            .debug_selector(move || format!("sortable-item-{index}"))
                            .w_full()
                            .h(row_height)
                            .px(Theme::SPACE_MD)
                            .flex()
                            .flex_row()
                            .items_center()
                            .gap(Theme::SPACE_SM)
                            .bg(if selected {
                                primary.opacity(0.14)
                            } else {
                                bg_secondary
                            })
                            .border_b_1()
                            .border_color(border.opacity(0.5))
                            .cursor(CursorStyle::OpenHand)
                            .hover(move |s| s.bg(bg_hover))
                            .drag_over::<SortableDrag>(move |style, drag, _, _| {
                                if drag.list_id == list_id && drag.from_index != index {
                                    style
                                        .bg(primary.opacity(0.18))
                                        .border_t_2()
                                        .border_color(primary)
                                } else {
                                    style
                                }
                            })
                            .on_mouse_down(MouseButton::Left, move |_, window, cx| {
                                let _ = owner_click.update(cx, |this, cx| {
                                    this.focus.focus(window, cx);
                                    this.select(index, cx);
                                });
                            })
                            .on_drag(drag_payload, |drag: &SortableDrag, pos, _, cx| {
                                cx.new(|_| drag.at(pos))
                            })
                            .on_drop(move |drag: &SortableDrag, _, cx| {
                                if drag.list_id != list_id {
                                    return;
                                }
                                let from = drag.from_index;
                                let _ = owner_drop.update(cx, |this, cx| {
                                    this.move_item(from, index, cx);
                                });
                            })
                            .child(
                                Icon::new(IconName::GripVertical)
                                    .size(px(14.))
                                    .color(if selected { primary } else { text_muted }),
                            )
                            .child(
                                div()
                                    .flex_1()
                                    .min_w_0()
                                    .truncate()
                                    .text_size(Theme::TEXT_SM)
                                    .text_color(if selected { primary } else { text_primary })
                                    .child(label),
                            ),
                    );
                }
                out
            })
            .track_scroll(&self.scroll_handle)
            .size_full();

            div()
                .relative()
                .flex_1()
                .min_h_0()
                .w_full()
                .child(list)
                .child(Scrollbar::vertical_uniform(
                    "sortable-scrollbar-y",
                    self.scroll_handle.clone(),
                ))
                .into_any_element()
        };

        div()
            .id(("amdpit-sortable-list", list_id))
            .debug_selector(|| "amdpit-sortable-list".into())
            .track_focus(&self.focus)
            .key_context(SORTABLE_LIST_CONTEXT)
            .size_full()
            .min_h_0()
            .flex()
            .flex_col()
            .rounded(Theme::RADIUS_MD)
            .overflow_hidden()
            .bg(bg_secondary)
            .border_1()
            .border_color(if focused { primary } else { border })
            .font(font_sans)
            .on_action(cx.listener(|this, _: &ListMoveUp, _, cx| {
                this.move_selection(-1, cx);
            }))
            .on_action(cx.listener(|this, _: &ListMoveDown, _, cx| {
                this.move_selection(1, cx);
            }))
            .on_action(cx.listener(|this, _: &ListReorderUp, _, cx| {
                this.reorder_selected(-1, cx);
            }))
            .on_action(cx.listener(|this, _: &ListReorderDown, _, cx| {
                this.reorder_selected(1, cx);
            }))
            .on_action(cx.listener(|this, _: &ListHome, _, cx| {
                this.select(0, cx);
            }))
            .on_action(cx.listener(|this, _: &ListEnd, _, cx| {
                if !this.items.is_empty() {
                    this.select(this.items.len() - 1, cx);
                }
            }))
            .child(body)
    }
}
