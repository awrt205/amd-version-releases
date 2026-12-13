//! Virtualized data table backed by GPUI `uniform_list` and `UniformListScrollHandle`.
//! Supports configurable columns, sorting, Ctrl/Shift multi-selection, and full keyboard nav.

use std::{
    cmp::Ordering,
    collections::HashSet,
    fmt,
    rc::Rc,
};

use gpui::{
    App, Context, EventEmitter, FocusHandle, Focusable, FontWeight, MouseButton, MouseDownEvent,
    Pixels, ScrollStrategy, SharedString, UniformListScrollHandle, Window, div, prelude::*, px,
    uniform_list,
};

use crate::{
    EmptyState, Icon, IconName, Scrollbar, Theme,
    keymap::{
        TableActivate, TableEnd, TableExtendDown, TableExtendEnd, TableExtendHome,
        TableExtendPageDown, TableExtendPageUp, TableExtendUp, TableHome, TableMoveDown,
        TableMoveUp, TablePageDown, TablePageUp, TableSelectAll, VIRTUAL_TABLE_CONTEXT,
    },
};

const HEADER_HEIGHT: Pixels = px(38.);
const DEFAULT_ROW_HEIGHT: Pixels = px(36.);

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum TableColumnWidth {
    Fixed(Pixels),
    Flex(f32),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TableAlign {
    Left,
    Center,
    Right,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SortDirection {
    Ascending,
    Descending,
}

impl SortDirection {
    pub fn toggle(self) -> Self {
        match self {
            Self::Ascending => Self::Descending,
            Self::Descending => Self::Ascending,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TableSort {
    pub column_id: SharedString,
    pub direction: SortDirection,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TableEvent {
    SelectionChanged(Vec<usize>),
    SortChanged(Option<TableSort>),
    RowActivated(usize),
}

type CellTextFn<R> = Rc<dyn Fn(&R) -> SharedString>;
type RowCmpFn<R> = Rc<dyn Fn(&R, &R) -> Ordering>;

/// Column specification for [`VirtualTable`].
pub struct TableColumn<R> {
    pub id: SharedString,
    pub title: SharedString,
    pub width: TableColumnWidth,
    pub align: TableAlign,
    pub sortable: bool,
    cell: CellTextFn<R>,
    comparator: Option<RowCmpFn<R>>,
}

impl<R> fmt::Debug for TableColumn<R> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("TableColumn")
            .field("id", &self.id)
            .field("title", &self.title)
            .field("width", &self.width)
            .field("align", &self.align)
            .field("sortable", &self.sortable)
            .finish_non_exhaustive()
    }
}

impl<R> TableColumn<R> {
    pub fn new(
        id: impl Into<SharedString>,
        title: impl Into<SharedString>,
        cell: impl Fn(&R) -> SharedString + 'static,
    ) -> Self {
        Self {
            id: id.into(),
            title: title.into(),
            width: TableColumnWidth::Flex(1.0),
            align: TableAlign::Left,
            sortable: false,
            cell: Rc::new(cell),
            comparator: None,
        }
    }

    pub fn width(mut self, width: TableColumnWidth) -> Self {
        self.width = width;
        self
    }

    pub fn align(mut self, align: TableAlign) -> Self {
        self.align = align;
        self
    }

    pub fn sortable(mut self, sortable: bool) -> Self {
        self.sortable = sortable;
        self
    }

    /// Custom sort comparator (avoids allocating cell strings when sorting 100k+ rows).
    pub fn comparator(mut self, cmp: impl Fn(&R, &R) -> Ordering + 'static) -> Self {
        self.sortable = true;
        self.comparator = Some(Rc::new(cmp));
        self
    }
}

/// High-capacity virtualized table (`uniform_list` + `UniformListScrollHandle`).
pub struct VirtualTable<R: 'static> {
    columns: Vec<TableColumn<R>>,
    rows: Vec<R>,
    order: Vec<usize>,
    sort: Option<TableSort>,
    selected: HashSet<usize>,
    cursor: Option<usize>,
    anchor: Option<usize>,
    row_height: Pixels,
    scroll_handle: UniformListScrollHandle,
    focus: FocusHandle,
    empty_title: SharedString,
}

impl<R: 'static> fmt::Debug for VirtualTable<R> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("VirtualTable")
            .field("columns", &self.columns.len())
            .field("rows", &self.rows.len())
            .field("sort", &self.sort)
            .field("selected_count", &self.selected.len())
            .field("cursor", &self.cursor)
            .finish_non_exhaustive()
    }
}

impl<R: 'static> EventEmitter<TableEvent> for VirtualTable<R> {}

impl<R: 'static> Focusable for VirtualTable<R> {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl<R: 'static> VirtualTable<R> {
    pub fn new(
        columns: Vec<TableColumn<R>>,
        rows: Vec<R>,
        cx: &mut Context<'_, Self>,
    ) -> Self {
        let order = (0..rows.len()).collect();
        Self {
            columns,
            rows,
            order,
            sort: None,
            selected: HashSet::new(),
            cursor: None,
            anchor: None,
            row_height: DEFAULT_ROW_HEIGHT,
            scroll_handle: UniformListScrollHandle::new(),
            focus: cx.focus_handle().tab_stop(true),
            empty_title: "Không có dữ liệu".into(),
        }
    }

    pub fn row_height(mut self, height: Pixels) -> Self {
        self.row_height = height.max(px(24.));
        self
    }

    pub fn empty_title(mut self, title: impl Into<SharedString>) -> Self {
        self.empty_title = title.into();
        self
    }

    pub fn scroll_handle(&self) -> &UniformListScrollHandle {
        &self.scroll_handle
    }

    pub fn row_count(&self) -> usize {
        self.rows.len()
    }

    pub fn rows(&self) -> &[R] {
        &self.rows
    }

    pub fn order(&self) -> &[usize] {
        &self.order
    }

    pub fn sort(&self) -> Option<&TableSort> {
        self.sort.as_ref()
    }

    pub fn cursor(&self) -> Option<usize> {
        self.cursor
    }

    /// Original row indices currently selected (in current visual order).
    pub fn selected_indices(&self) -> Vec<usize> {
        self.order
            .iter()
            .copied()
            .filter(|idx| self.selected.contains(idx))
            .collect()
    }

    pub fn is_row_selected(&self, original_index: usize) -> bool {
        self.selected.contains(&original_index)
    }

    /// Replace rows while preserving scroll position and active sort order.
    pub fn set_rows(&mut self, rows: Vec<R>, cx: &mut Context<'_, Self>) {
        self.rows = rows;
        self.selected.retain(|&idx| idx < self.rows.len());
        self.rebuild_order();
        if let Some(cursor) = self.cursor {
            if self.order.is_empty() {
                self.cursor = None;
                self.anchor = None;
            } else {
                self.cursor = Some(cursor.min(self.order.len() - 1));
            }
        }
        cx.notify();
    }

    pub fn toggle_sort(&mut self, column_id: &str, cx: &mut Context<'_, Self>) {
        let Some(col) = self
            .columns
            .iter()
            .find(|c| c.id.as_ref() == column_id && c.sortable)
        else {
            return;
        };
        let next_dir = match &self.sort {
            Some(current) if current.column_id.as_ref() == column_id => current.direction.toggle(),
            _ => SortDirection::Ascending,
        };
        self.sort = Some(TableSort {
            column_id: col.id.clone(),
            direction: next_dir,
        });
        self.rebuild_order();
        cx.emit(TableEvent::SortChanged(self.sort.clone()));
        cx.notify();
    }

    pub fn set_sort(&mut self, sort: Option<TableSort>, cx: &mut Context<'_, Self>) {
        if self.sort == sort {
            return;
        }
        self.sort = sort;
        self.rebuild_order();
        cx.emit(TableEvent::SortChanged(self.sort.clone()));
        cx.notify();
    }

    fn rebuild_order(&mut self) {
        self.order.clear();
        self.order.extend(0..self.rows.len());
        let Some(sort) = &self.sort else {
            return;
        };
        let Some(col) = self.columns.iter().find(|c| c.id == sort.column_id) else {
            return;
        };
        let rows = &self.rows;
        let dir = sort.direction;
        if let Some(cmp) = &col.comparator {
            self.order.sort_by(|&a, &b| {
                let ord = cmp(&rows[a], &rows[b]);
                match dir {
                    SortDirection::Ascending => ord,
                    SortDirection::Descending => ord.reverse(),
                }
            });
        } else {
            let cell = &col.cell;
            self.order.sort_by(|&a, &b| {
                let ord = cell(&rows[a]).cmp(&cell(&rows[b]));
                match dir {
                    SortDirection::Ascending => ord,
                    SortDirection::Descending => ord.reverse(),
                }
            });
        }
    }

    fn page_step(&self) -> usize {
        let viewport_h = f32::from(self.scroll_handle.0.borrow().base_handle.bounds().size.height);
        let row_h = f32::from(self.row_height).max(1.0);
        if viewport_h > row_h {
            ((viewport_h / row_h).floor() as usize).max(1)
        } else {
            10
        }
    }

    fn select_range(&mut self, start_visual: usize, end_visual: usize) {
        if self.order.is_empty() {
            return;
        }
        let max = self.order.len() - 1;
        let lo = start_visual.min(end_visual).min(max);
        let hi = start_visual.max(end_visual).min(max);
        self.selected.clear();
        for &orig in &self.order[lo..=hi] {
            self.selected.insert(orig);
        }
    }

    fn move_cursor(&mut self, target_visual: usize, extend: bool, cx: &mut Context<'_, Self>) {
        if self.order.is_empty() {
            return;
        }
        let target = target_visual.min(self.order.len() - 1);
        if extend {
            let anchor = self.anchor.or(self.cursor).unwrap_or(0);
            self.anchor = Some(anchor);
            self.cursor = Some(target);
            self.select_range(anchor, target);
        } else {
            self.cursor = Some(target);
            self.anchor = Some(target);
            self.selected.clear();
            self.selected.insert(self.order[target]);
        }
        self.scroll_handle
            .scroll_to_item(target, ScrollStrategy::Nearest);
        cx.emit(TableEvent::SelectionChanged(self.selected_indices()));
        cx.notify();
    }

    fn select_all(&mut self, cx: &mut Context<'_, Self>) {
        if self.order.is_empty() {
            return;
        }
        self.selected.clear();
        self.selected.extend(self.order.iter().copied());
        if self.cursor.is_none() {
            self.cursor = Some(0);
            self.anchor = Some(0);
        }
        cx.emit(TableEvent::SelectionChanged(self.selected_indices()));
        cx.notify();
    }

    fn activate_cursor(&mut self, cx: &mut Context<'_, Self>) {
        if let Some(visual) = self.cursor
            && let Some(&orig) = self.order.get(visual)
        {
            cx.emit(TableEvent::RowActivated(orig));
        }
    }

    fn handle_row_click(
        &mut self,
        visual_row: usize,
        event: &MouseDownEvent,
        window: &mut Window,
        cx: &mut Context<'_, Self>,
    ) {
        self.focus.focus(window, cx);
        let Some(&orig_idx) = self.order.get(visual_row) else {
            return;
        };
        let multi_toggle = event.modifiers.secondary(cx) || event.modifiers.control;
        if event.modifiers.shift {
            let anchor = self.anchor.or(self.cursor).unwrap_or(visual_row);
            self.anchor = Some(anchor);
            self.cursor = Some(visual_row);
            self.select_range(anchor, visual_row);
        } else if multi_toggle {
            if !self.selected.remove(&orig_idx) {
                self.selected.insert(orig_idx);
            }
            self.cursor = Some(visual_row);
            self.anchor = Some(visual_row);
        } else {
            self.selected.clear();
            self.selected.insert(orig_idx);
            self.cursor = Some(visual_row);
            self.anchor = Some(visual_row);
        }
        self.scroll_handle
            .scroll_to_item(visual_row, ScrollStrategy::Nearest);
        cx.emit(TableEvent::SelectionChanged(self.selected_indices()));
        if event.click_count >= 2 && !event.modifiers.shift && !multi_toggle {
            cx.emit(TableEvent::RowActivated(orig_idx));
        }
        cx.notify();
    }

    fn step_cursor(&mut self, delta: isize, extend: bool, cx: &mut Context<'_, Self>) {
        if self.order.is_empty() {
            return;
        }
        let max = (self.order.len() - 1) as isize;
        let current = match self.cursor {
            Some(c) => c as isize,
            None => {
                if delta >= 0 {
                    -1
                } else {
                    self.order.len() as isize
                }
            }
        };
        let target = (current + delta).clamp(0, max) as usize;
        self.move_cursor(target, extend, cx);
    }
}

fn apply_col_layout(cell: gpui::Div, width: TableColumnWidth, align: TableAlign) -> gpui::Div {
    let sized = match width {
        TableColumnWidth::Fixed(w) => cell.w(w).flex_shrink_0(),
        TableColumnWidth::Flex(grow) => cell
            .flex_basis(px(0.))
            .flex_grow(grow.max(0.1))
            .min_w(px(40. * grow.max(0.5))),
    };
    match align {
        TableAlign::Left => sized.justify_start(),
        TableAlign::Center => sized.justify_center(),
        TableAlign::Right => sized.justify_end(),
    }
}

impl<R: 'static> Render for VirtualTable<R> {
    fn render(&mut self, window: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        let theme = cx.global::<Theme>();
        let bg_secondary = theme.bg_secondary;
        let bg_tertiary = theme.bg_tertiary;
        let bg_hover = theme.bg_hover;
        let border = theme.border;
        let primary = theme.primary;
        let text_primary = theme.text_primary;
        let text_secondary = theme.text_secondary;
        let text_muted = theme.text_muted;
        let font_sans = theme.font_sans.clone();
        let focused = self.focus.is_focused(window);
        let row_height = self.row_height;
        let row_count = self.order.len();

        let header_cells = self.columns.iter().enumerate().map(|(col_ix, col)| {
            let col_id = col.id.clone();
            let selector_id = col.id.clone();
            let sort_icon = self
                .sort
                .as_ref()
                .filter(|s| s.column_id == col.id)
                .map(|s| match s.direction {
                    SortDirection::Ascending => IconName::ArrowUp,
                    SortDirection::Descending => IconName::ArrowDown,
                });
            let sortable = col.sortable;
            let base = apply_col_layout(
                div()
                    .flex()
                    .items_center()
                    .gap(px(4.))
                    .px(Theme::SPACE_MD)
                    .h_full()
                    .overflow_hidden(),
                col.width,
                col.align,
            );
            base.id(("table-col", col_ix))
                .debug_selector(move || format!("table-col-{selector_id}"))
                .when(sortable, |cell| {
                    cell.cursor_pointer()
                        .hover(move |s| s.bg(bg_hover))
                        .on_mouse_down(
                            MouseButton::Left,
                            cx.listener(move |this, _, window, cx| {
                                this.focus.focus(window, cx);
                                this.toggle_sort(&col_id, cx);
                            }),
                        )
                })
                .child(
                    div()
                        .truncate()
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_size(Theme::TEXT_XS)
                        .text_color(if sort_icon.is_some() {
                            primary
                        } else {
                            text_secondary
                        })
                        .child(col.title.clone()),
                )
                .when_some(sort_icon, |cell, icon| {
                    cell.child(Icon::new(icon).size(px(12.)).color(primary))
                })
                .when(sortable && sort_icon.is_none(), |cell| {
                    cell.child(
                        Icon::new(IconName::ArrowUpDown)
                            .size(px(11.))
                            .color(text_muted),
                    )
                })
        });

        let header = div()
            .w_full()
            .h(HEADER_HEIGHT)
            .flex_shrink_0()
            .flex()
            .flex_row()
            .items_center()
            .bg(bg_tertiary.opacity(0.75))
            .border_b_1()
            .border_color(border)
            .children(header_cells);

        let body = if row_count == 0 {
            div()
                .flex_1()
                .min_h(px(140.))
                .p(Theme::SPACE_MD)
                .child(EmptyState::new(self.empty_title.clone()))
                .into_any_element()
        } else {
            let owner = cx.weak_entity();
            let list = uniform_list("amdpit-virtual-table-rows", row_count, move |range, _, cx| {
                let Some(view) = owner.upgrade() else {
                    return Vec::new();
                };
                let this = view.read(cx);
                let mut out = Vec::with_capacity(range.len());
                for visual_row in range {
                    let Some(&orig_idx) = this.order.get(visual_row) else {
                        continue;
                    };
                    let row = &this.rows[orig_idx];
                    let is_selected = this.selected.contains(&orig_idx);
                    let is_cursor = this.cursor == Some(visual_row);
                    let stripe = visual_row % 2 == 1;
                    let row_bg = if is_selected {
                        primary.opacity(0.16)
                    } else if stripe {
                        bg_tertiary.opacity(0.28)
                    } else {
                        bg_secondary
                    };
                    let owner_click = owner.clone();
                    let cells = this.columns.iter().map(|col| {
                        let text = (col.cell)(row);
                        apply_col_layout(
                            div()
                                .flex()
                                .items_center()
                                .px(Theme::SPACE_MD)
                                .h_full()
                                .overflow_hidden(),
                            col.width,
                            col.align,
                        )
                        .child(
                            div()
                                .truncate()
                                .text_size(Theme::TEXT_SM)
                                .text_color(if is_selected { primary } else { text_primary })
                                .child(text),
                        )
                    });
                    out.push(
                        div()
                            .id(("table-row", visual_row))
                            .debug_selector(move || format!("table-row-{visual_row}"))
                            .w_full()
                            .h(row_height)
                            .flex()
                            .flex_row()
                            .items_center()
                            .bg(row_bg)
                            .border_b_1()
                            .border_color(if is_cursor {
                                primary.opacity(0.75)
                            } else {
                                border.opacity(0.45)
                            })
                            .hover(move |s| s.bg(primary.opacity(0.1)))
                            .cursor_pointer()
                            .on_mouse_down(MouseButton::Left, move |event, window, cx| {
                                let _ = owner_click.update(cx, |table, cx| {
                                    table.handle_row_click(visual_row, event, window, cx);
                                });
                            })
                            .children(cells),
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
                    "table-scrollbar-y",
                    self.scroll_handle.clone(),
                ))
                .into_any_element()
        };

        div()
            .id("amdpit-virtual-table")
            .debug_selector(|| "amdpit-virtual-table".into())
            .track_focus(&self.focus)
            .key_context(VIRTUAL_TABLE_CONTEXT)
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
            .on_action(cx.listener(|this, _: &TableMoveUp, _, cx| {
                this.step_cursor(-1, false, cx);
            }))
            .on_action(cx.listener(|this, _: &TableMoveDown, _, cx| {
                this.step_cursor(1, false, cx);
            }))
            .on_action(cx.listener(|this, _: &TableExtendUp, _, cx| {
                this.step_cursor(-1, true, cx);
            }))
            .on_action(cx.listener(|this, _: &TableExtendDown, _, cx| {
                this.step_cursor(1, true, cx);
            }))
            .on_action(cx.listener(|this, _: &TableHome, _, cx| {
                this.move_cursor(0, false, cx);
            }))
            .on_action(cx.listener(|this, _: &TableEnd, _, cx| {
                if !this.order.is_empty() {
                    this.move_cursor(this.order.len() - 1, false, cx);
                }
            }))
            .on_action(cx.listener(|this, _: &TableExtendHome, _, cx| {
                this.move_cursor(0, true, cx);
            }))
            .on_action(cx.listener(|this, _: &TableExtendEnd, _, cx| {
                if !this.order.is_empty() {
                    this.move_cursor(this.order.len() - 1, true, cx);
                }
            }))
            .on_action(cx.listener(|this, _: &TablePageUp, _, cx| {
                let step = this.page_step() as isize;
                this.step_cursor(-step, false, cx);
            }))
            .on_action(cx.listener(|this, _: &TablePageDown, _, cx| {
                let step = this.page_step() as isize;
                this.step_cursor(step, false, cx);
            }))
            .on_action(cx.listener(|this, _: &TableExtendPageUp, _, cx| {
                let step = this.page_step() as isize;
                this.step_cursor(-step, true, cx);
            }))
            .on_action(cx.listener(|this, _: &TableExtendPageDown, _, cx| {
                let step = this.page_step() as isize;
                this.step_cursor(step, true, cx);
            }))
            .on_action(cx.listener(|this, _: &TableSelectAll, _, cx| {
                this.select_all(cx);
            }))
            .on_action(cx.listener(|this, _: &TableActivate, _, cx| {
                this.activate_cursor(cx);
            }))
            .child(header)
            .child(body)
    }
}
