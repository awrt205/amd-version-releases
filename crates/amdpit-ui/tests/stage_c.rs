use std::{
    cell::Cell,
    rc::Rc,
    time::Duration,
};

use amdpit_ui::{
    Chart, ChartKind, ChartPoint, ChartSeries, EmptyState, ErrorState, FRAME_BUDGET_MS,
    PerfOverlay, PerfWarning, Scrollbar, ScrollbarMetrics, Skeleton, SortDirection, SortableEvent,
    SortableList, Splitter, SplitterAxis, SplitterState, TableAlign, TableColumn, TableColumnWidth,
    TableEvent, Theme, ThemeMode, VirtualTable, downsample_minmax, perf_overlay::parse_env_flag,
};
use gpui::{
    Bounds, Context, Entity, Modifiers, MouseButton, Pixels, ScrollHandle, SharedString,
    TestAppContext, VisualTestContext, Window, div, point, prelude::*, px, rgb,
};

#[derive(Clone)]
struct BenchRow {
    id: usize,
    label: SharedString,
    score: u32,
}

fn rect(cx: &mut VisualTestContext, name: &'static str) -> Bounds<Pixels> {
    cx.debug_bounds(name)
        .unwrap_or_else(|| panic!("missing debug selector: {name}"))
}

fn click_selector(cx: &mut VisualTestContext, name: &'static str, modifiers: Modifiers) {
    let pt = rect(cx, name).center();
    cx.simulate_click(pt, modifiers);
    cx.run_until_parked();
}

fn init_ui(cx: &mut TestAppContext) {
    cx.update(|cx| {
        Theme::init(cx, ThemeMode::Light);
        amdpit_ui::init(cx);
    });
}

// ============================================================================
// 1. VirtualTable: 100,000 rows, sorting, Ctrl/Shift multi-select, keyboard, scroll retention
// ============================================================================

struct TableHost {
    table: Entity<VirtualTable<BenchRow>>,
    activated: Vec<usize>,
    _sub: gpui::Subscription,
}

impl Render for TableHost {
    fn render(&mut self, _: &mut Window, _: &mut Context<'_, Self>) -> impl IntoElement {
        div().w(px(640.)).h(px(320.)).child(self.table.clone())
    }
}

#[gpui::test]
fn virtual_table_handles_100k_rows_sort_multiselect_keyboard_and_scroll(cx: &mut TestAppContext) {
    init_ui(cx);
    const ROW_COUNT: usize = 100_000;
    let rows: Vec<BenchRow> = (0..ROW_COUNT)
        .map(|id| BenchRow {
            id,
            label: format!("Row {id:06}").into(),
            score: ((id * 31) % 1000) as u32,
        })
        .collect();

    let (host, cx) = cx.add_window_view(|w, cx| {
        let columns = vec![
            TableColumn::new("id", "ID", |r: &BenchRow| format!("{}", r.id).into())
                .width(TableColumnWidth::Fixed(px(90.)))
                .comparator(|a, b| a.id.cmp(&b.id)),
            TableColumn::new("label", "Name", |r: &BenchRow| r.label.clone())
                .width(TableColumnWidth::Flex(1.0))
                .sortable(true),
            TableColumn::new("score", "Score", |r: &BenchRow| format!("{}", r.score).into())
                .width(TableColumnWidth::Fixed(px(80.)))
                .align(TableAlign::Right)
                .comparator(|a, b| a.score.cmp(&b.score)),
        ];
        let table = cx.new(|cx| VirtualTable::new(columns, rows, cx));
        let sub = cx.subscribe(&table, |this: &mut TableHost, _, event: &TableEvent, _| {
            if let TableEvent::RowActivated(orig) = event {
                this.activated.push(*orig);
            }
        });
        w.activate_window();
        TableHost {
            table,
            activated: Vec::new(),
            _sub: sub,
        }
    });
    cx.run_until_parked();

    let table = host.read_with(cx, |h, _| h.table.clone());
    assert_eq!(table.read_with(cx, |t, _| t.row_count()), ROW_COUNT);

    // Virtualization check: top rows rendered, row 99,990 NOT rendered yet.
    rect(cx, "table-row-0");
    assert!(cx.debug_bounds("table-row-99990").is_none());

    // Plain click selects row 0, Shift+Click row 3 selects range 0..=3.
    click_selector(cx, "table-row-0", Modifiers::none());
    assert_eq!(table.read_with(cx, |t, _| t.selected_indices()), vec![0]);

    click_selector(
        cx,
        "table-row-3",
        Modifiers {
            shift: true,
            ..Modifiers::none()
        },
    );
    assert_eq!(
        table.read_with(cx, |t, _| t.selected_indices()),
        vec![0, 1, 2, 3]
    );

    // Ctrl+Click toggles row 1 off and row 5 on.
    let ctrl = Modifiers {
        control: true,
        ..Modifiers::none()
    };
    click_selector(cx, "table-row-1", ctrl);
    click_selector(cx, "table-row-5", ctrl);
    assert_eq!(
        table.read_with(cx, |t, _| t.selected_indices()),
        vec![0, 2, 3, 5]
    );

    // Keyboard navigation: Down, Up, PageDown, PageUp, End, Home, Enter.
    cx.simulate_keystrokes("down");
    cx.run_until_parked();
    assert_eq!(table.read_with(cx, |t, _| t.cursor()), Some(6));

    cx.simulate_keystrokes("up");
    cx.run_until_parked();
    assert_eq!(table.read_with(cx, |t, _| t.cursor()), Some(5));

    cx.simulate_keystrokes("pagedown");
    cx.run_until_parked();
    let after_pgdn = table.read_with(cx, |t, _| t.cursor().unwrap_or(0));
    assert!(after_pgdn > 5, "expected PageDown to advance past 5, got {after_pgdn}");

    cx.simulate_keystrokes("pageup");
    cx.run_until_parked();
    assert!(table.read_with(cx, |t, _| t.cursor().unwrap_or(999)) < after_pgdn);

    // Jump to last row (99,999) via End -> row 99,999 becomes visible and scroll offset moves.
    cx.simulate_keystrokes("end");
    cx.run_until_parked();
    assert_eq!(table.read_with(cx, |t, _| t.cursor()), Some(ROW_COUNT - 1));
    rect(cx, "table-row-99999");

    // Preserve scroll position across non-scrolling re-render.
    let scroll_before = table.read_with(cx, |t, _| {
        t.scroll_handle().0.borrow().base_handle.offset()
    });
    assert!(
        f32::from(scroll_before.y) < -1000.0,
        "expected deep scroll offset, got {scroll_before:?}"
    );

    // Activate via Enter emits RowActivated for original row 99,999.
    cx.simulate_keystrokes("enter");
    cx.run_until_parked();
    assert_eq!(host.read_with(cx, |h, _| h.activated.clone()), vec![ROW_COUNT - 1]);

    // Jump back to Home and test column sorting (ID ascending then descending).
    cx.simulate_keystrokes("home");
    cx.run_until_parked();
    assert_eq!(table.read_with(cx, |t, _| t.cursor()), Some(0));

    // Click ID header once -> Ascending (first row id == 0), click twice -> Descending (first row id == 99,999).
    click_selector(cx, "table-col-id", Modifiers::none());
    assert_eq!(
        table.read_with(cx, |t, _| t.sort().map(|s| s.direction)),
        Some(SortDirection::Ascending)
    );
    assert_eq!(table.read_with(cx, |t, _| t.order()[0]), 0);

    click_selector(cx, "table-col-id", Modifiers::none());
    assert_eq!(
        table.read_with(cx, |t, _| t.sort().map(|s| s.direction)),
        Some(SortDirection::Descending)
    );
    assert_eq!(table.read_with(cx, |t, _| t.order()[0]), ROW_COUNT - 1);
}

// ============================================================================
// 2. Scrollbar + Splitter
// ============================================================================

struct ScrollDemo {
    handle: ScrollHandle,
}

impl Render for ScrollDemo {
    fn render(&mut self, _: &mut Window, _: &mut Context<'_, Self>) -> impl IntoElement {
        div()
            .relative()
            .w(px(300.))
            .h(px(160.))
            .child(
                div()
                    .id("scroll-body")
                    .size_full()
                    .overflow_y_scroll()
                    .track_scroll(&self.handle)
                    .children((0..40).map(|i| div().h(px(28.)).child(format!("Line {i}")))),
            )
            .child(Scrollbar::vertical("demo-sb-y", self.handle.clone()))
    }
}

#[gpui::test]
fn scrollbar_metrics_and_track_click_update_offset(cx: &mut TestAppContext) {
    // Pure math checks
    assert!(ScrollbarMetrics::compute(200., 0., 0., 196.).is_none());
    let m = ScrollbarMetrics::compute(200., 800., 400., 200.).expect("valid metrics");
    assert!((m.thumb_len - 40.0).abs() < 0.01);
    assert!((m.thumb_offset - 80.0).abs() < 0.01);
    assert!((m.scroll_for_thumb_start(m.travel) - 800.0).abs() < 0.01);

    init_ui(cx);
    let (view, cx) = cx.add_window_view(|_, _| ScrollDemo {
        handle: ScrollHandle::new(),
    });
    cx.run_until_parked();

    // First frame computes scroll bounds -> refresh once so Scrollbar picks up max_offset.
    cx.update(|w, _| w.refresh());
    cx.run_until_parked();

    let track = rect(cx, "amdpit-scrollbar-y");
    let bottom_click = point(track.center().x, track.bottom() - px(6.));
    cx.simulate_click(bottom_click, Modifiers::none());
    cx.run_until_parked();

    let offset_y = view.read_with(cx, |v, _| f32::from(v.handle.offset().y));
    assert!(
        offset_y < -100.0,
        "expected scrollbar track click to scroll down, got y={offset_y}"
    );
}

struct SplitterHost {
    state: Entity<SplitterState>,
}

impl Render for SplitterHost {
    fn render(&mut self, _: &mut Window, _: &mut Context<'_, Self>) -> impl IntoElement {
        div().w(px(500.)).h(px(200.)).child(Splitter::new(
            "test-splitter",
            self.state.clone(),
            div().size_full().child("Left"),
            div().size_full().child("Right"),
        ))
    }
}

#[gpui::test]
fn splitter_resizes_via_drag_keyboard_and_double_click_reset(cx: &mut TestAppContext) {
    init_ui(cx);
    let (host, cx) = cx.add_window_view(|w, cx| {
        let state = cx.new(|cx| SplitterState::new(SplitterAxis::Horizontal, 0.5, cx));
        w.activate_window();
        SplitterHost { state }
    });
    cx.run_until_parked();

    let state = host.read_with(cx, |h, _| h.state.clone());
    assert!((state.read_with(cx, |s, _| s.ratio()) - 0.5).abs() < 1e-4);

    // Drag handle past drag threshold, then to 70% of 500px width (= x: 350px)
    let handle_center = rect(cx, "amdpit-splitter-handle").center();
    cx.simulate_mouse_down(handle_center, MouseButton::Left, Modifiers::none());
    cx.simulate_mouse_move(
        point(handle_center.x + px(12.), handle_center.y),
        MouseButton::Left,
        Modifiers::none(),
    );
    cx.simulate_mouse_move(
        point(px(350.), handle_center.y),
        MouseButton::Left,
        Modifiers::none(),
    );
    cx.simulate_mouse_up(point(px(350.), handle_center.y), MouseButton::Left, Modifiers::none());
    cx.run_until_parked();

    let after_drag = state.read_with(cx, |s, _| s.ratio());
    assert!(
        after_drag > 0.65 && after_drag < 0.75,
        "expected ratio near 0.70 after drag, got {after_drag}"
    );

    // Keyboard resize left (decrements by 0.05)
    cx.simulate_keystrokes("left");
    cx.run_until_parked();
    let after_key = state.read_with(cx, |s, _| s.ratio());
    assert!(after_key < after_drag);

    // Double-click resets to default 0.50
    let reset_pt = rect(cx, "amdpit-splitter-handle").center();
    cx.simulate_event(gpui::MouseDownEvent {
        button: MouseButton::Left,
        position: reset_pt,
        modifiers: Modifiers::none(),
        click_count: 2,
        first_mouse: false,
    });
    cx.run_until_parked();
    assert!((state.read_with(cx, |s, _| s.ratio()) - 0.5).abs() < 1e-4);
}

// ============================================================================
// 3. SortableList: Drag-and-drop & keyboard Alt+Up/Alt+Down reordering
// ============================================================================

struct SortableHost {
    list: Entity<SortableList<&'static str>>,
    events: Vec<(usize, usize)>,
    _sub: gpui::Subscription,
}

impl Render for SortableHost {
    fn render(&mut self, _: &mut Window, _: &mut Context<'_, Self>) -> impl IntoElement {
        div().w(px(320.)).h(px(240.)).child(self.list.clone())
    }
}

#[gpui::test]
fn sortable_list_reorders_by_drag_drop_and_keyboard(cx: &mut TestAppContext) {
    init_ui(cx);
    let (host, cx) = cx.add_window_view(|w, cx| {
        let list = cx.new(|cx| {
            SortableList::new(vec!["Alpha", "Beta", "Gamma", "Delta"], |&s| s.into(), cx)
        });
        let sub = cx.subscribe(&list, |this: &mut SortableHost, _, ev: &SortableEvent, _| {
            if let SortableEvent::Reordered { from, to } = ev {
                this.events.push((*from, *to));
            }
        });
        w.activate_window();
        SortableHost {
            list,
            events: Vec::new(),
            _sub: sub,
        }
    });
    cx.run_until_parked();

    let list = host.read_with(cx, |h, _| h.list.clone());

    // Drag item 0 ("Alpha") onto item 2 ("Gamma")
    let from_pt = rect(cx, "sortable-item-0").center();
    let to_pt = rect(cx, "sortable-item-2").center();
    cx.simulate_mouse_down(from_pt, MouseButton::Left, Modifiers::none());
    cx.simulate_mouse_move(to_pt, MouseButton::Left, Modifiers::none());
    cx.simulate_mouse_up(to_pt, MouseButton::Left, Modifiers::none());
    cx.run_until_parked();

    assert_eq!(
        list.read_with(cx, |l, _| l.items().to_vec()),
        vec!["Beta", "Gamma", "Alpha", "Delta"]
    );
    assert_eq!(host.read_with(cx, |h, _| h.events.clone()), vec![(0, 2)]);

    // Keyboard reorder: Alt+Up moves selected item (index 2: "Alpha") to index 1
    cx.simulate_keystrokes("alt-up");
    cx.run_until_parked();
    assert_eq!(
        list.read_with(cx, |l, _| l.items().to_vec()),
        vec!["Beta", "Alpha", "Gamma", "Delta"]
    );
}

// ============================================================================
// 4. Chart: Line / Bar / Area, 12,000 points downsampling, hover tooltip
// ============================================================================

struct ChartHost {
    chart: Entity<Chart>,
}

impl Render for ChartHost {
    fn render(&mut self, _: &mut Window, _: &mut Context<'_, Self>) -> impl IntoElement {
        div().w(px(640.)).h(px(280.)).child(self.chart.clone())
    }
}

#[gpui::test]
fn chart_downsamples_12k_points_renders_all_kinds_and_shows_hover_tooltip(cx: &mut TestAppContext) {
    // Pure downsampling check: 12,000 points preserves extreme spike & bounds vertex count
    let mut raw: Vec<ChartPoint> = (0..12_000)
        .map(|i| ChartPoint::new(i as f64, (i % 100) as f64))
        .collect();
    raw[6_543].y = 9999.0;
    let sampled = downsample_minmax(&raw, 300);
    assert!(sampled.len() <= 602, "sampled len={}", sampled.len());
    assert!(
        sampled.iter().any(|p| (p.y - 9999.0).abs() < 1e-6),
        "downsampling must preserve peak spike"
    );

    init_ui(cx);
    let series = vec![ChartSeries::new("CPU", rgb(0x3b82f6).into(), raw)];
    let (host, cx) = cx.add_window_view(|w, cx| {
        let chart = cx.new(|_| Chart::new(ChartKind::Line, series).title("Metrics"));
        w.activate_window();
        ChartHost { chart }
    });
    cx.run_until_parked();

    let chart = host.read_with(cx, |h, _| h.chart.clone());
    assert!(chart.read_with(cx, |c, _| c.sampled_point_count()) <= 642);

    // Hover plot center shows tooltip
    let plot = rect(cx, "amdpit-chart-plot");
    assert!(cx.debug_bounds("amdpit-chart-tooltip").is_none());
    cx.simulate_mouse_move(plot.center(), None, Modifiers::none());
    cx.run_until_parked();
    assert!(chart.read_with(cx, |c, _| c.hovered_index()).is_some());
    rect(cx, "amdpit-chart-tooltip");

    // Switch through Area and Bar kinds cleanly
    for kind in [ChartKind::Area, ChartKind::Bar, ChartKind::Line] {
        chart.update(cx, |c, cx| c.set_kind(kind, cx));
        cx.run_until_parked();
        rect(cx, "amdpit-chart");
    }
}

// ============================================================================
// 5. Skeleton, EmptyState, ErrorState
// ============================================================================

struct StatesHost {
    retries: Rc<Cell<usize>>,
}

impl Render for StatesHost {
    fn render(&mut self, _: &mut Window, _: &mut Context<'_, Self>) -> impl IntoElement {
        let retries = self.retries.clone();
        div()
            .w(px(520.))
            .flex()
            .flex_col()
            .gap(Theme::SPACE_MD)
            .child(
                div()
                    .debug_selector(|| "state-skeleton".into())
                    .child(Skeleton::lines(3)),
            )
            .child(
                div()
                    .flex()
                    .items_start()
                    .child(
                        div()
                            .debug_selector(|| "state-circle".into())
                            .child(Skeleton::circle(px(36.))),
                    ),
            )
            .child(
                div().debug_selector(|| "state-empty".into()).child(
                    EmptyState::new("Không có mục nào")
                        .description("Thêm bản ghi mới để bắt đầu."),
                ),
            )
            .child(
                div().debug_selector(|| "state-error".into()).child(
                    ErrorState::new("Tải thất bại")
                        .message("Mất kết nối")
                        .on_retry("retry-btn", "Thử lại", move |_, _, _| {
                            retries.set(retries.get() + 1);
                        }),
                ),
            )
    }
}

#[gpui::test]
fn skeleton_empty_and_error_states_layout_and_retry(cx: &mut TestAppContext) {
    init_ui(cx);
    let retries = Rc::new(Cell::new(0));
    let retries_clone = retries.clone();
    let (_, cx) = cx.add_window_view(|w, _| {
        w.activate_window();
        StatesHost {
            retries: retries_clone,
        }
    });
    cx.run_until_parked();

    for name in ["state-skeleton", "state-circle", "state-empty", "state-error"] {
        let b = rect(cx, name);
        assert!(b.size.width > px(0.) && b.size.height > px(0.), "{name}: {b:?}");
    }
    assert_eq!(rect(cx, "state-circle").size.width, px(36.));
    assert_eq!(rect(cx, "state-circle").size.height, px(36.));

    // Click inside ErrorState bottom region where retry button sits
    let err_bounds = rect(cx, "state-error");
    cx.simulate_click(
        point(err_bounds.center().x, err_bounds.bottom() - px(36.)),
        Modifiers::none(),
    );
    cx.run_until_parked();
    assert_eq!(retries.get(), 1);
}

// ============================================================================
// 6. PerfOverlay (> 16.67ms warning, env flag parsing, TogglePerfOverlay) & Leak Check
// ============================================================================

struct PerfHost {
    perf: Entity<PerfOverlay>,
    warnings: Vec<PerfWarning>,
    _sub: gpui::Subscription,
}

impl Render for PerfHost {
    fn render(&mut self, _: &mut Window, _: &mut Context<'_, Self>) -> impl IntoElement {
        div().size_full().child(self.perf.clone())
    }
}

#[gpui::test]
fn perf_overlay_detects_slow_frames_and_toggles_cleanly(cx: &mut TestAppContext) {
    assert!(parse_env_flag(Some("1")));
    assert!(parse_env_flag(Some("true")));
    assert!(parse_env_flag(Some("YES")));
    assert!(!parse_env_flag(Some("0")));
    assert!(!parse_env_flag(None));

    init_ui(cx);
    let (host, cx) = cx.add_window_view(|w, cx| {
        let perf = cx.new(|_| PerfOverlay::new(true));
        let sub = cx.subscribe(&perf, |this: &mut PerfHost, _, w: &PerfWarning, _| {
            this.warnings.push(*w);
        });
        w.activate_window();
        PerfHost {
            perf,
            warnings: Vec::new(),
            _sub: sub,
        }
    });
    cx.run_until_parked();

    rect(cx, "amdpit-perf-overlay");
    let perf = host.read_with(cx, |h, _| h.perf.clone());

    // Fast frame (8.0 ms <= 16.67 ms): zero warnings
    perf.update(cx, |p, cx| {
        p.record_frame(Duration::from_micros(8_000), cx);
    });
    cx.run_until_parked();
    assert_eq!(perf.read_with(cx, |p, _| p.slow_frames()), 0);
    assert!(host.read_with(cx, |h, _| h.warnings.is_empty()));

    // Slow frame (22.5 ms > 16.67 ms): emits PerfWarning & increments counter
    perf.update(cx, |p, cx| {
        p.record_frame(Duration::from_micros(22_500), cx);
    });
    cx.run_until_parked();
    assert_eq!(perf.read_with(cx, |p, _| p.slow_frames()), 1);
    assert_eq!(perf.read_with(cx, |p, _| p.warnings().len()), 1);
    let warnings = host.read_with(cx, |h, _| h.warnings.clone());
    assert_eq!(warnings.len(), 1);
    assert!(warnings[0].frame_ms > FRAME_BUDGET_MS);

    // Disable hides overlay cleanly
    perf.update(cx, |p, cx| p.set_enabled(false, cx));
    cx.run_until_parked();
    assert!(cx.debug_bounds("amdpit-perf-overlay").is_none());
}

#[gpui::test]
fn stage_c_entities_release_without_leaks(cx: &mut TestAppContext) {
    init_ui(cx);
    let weak_table = {
        let (table, weak_t, weak_s, weak_c, weak_p, weak_sp) = cx.update(|cx| {
            let t = cx.new(|cx| {
                VirtualTable::new(
                    vec![TableColumn::new("k", "K", |x: &usize| format!("{x}").into())],
                    vec![1usize, 2, 3],
                    cx,
                )
            });
            let s = cx.new(|cx| SortableList::new(vec!["a", "b"], |&x| x.into(), cx));
            let c = cx.new(|_| Chart::new(ChartKind::Line, vec![]));
            let p = cx.new(|_| PerfOverlay::new(false));
            let sp = cx.new(|cx| SplitterState::new(SplitterAxis::Horizontal, 0.5, cx));
            (
                (t.clone(), s.clone(), c.clone(), p.clone(), sp.clone()),
                t.downgrade(),
                s.downgrade(),
                c.downgrade(),
                p.downgrade(),
                sp.downgrade(),
            )
        });
        drop(table);
        (weak_t, weak_s, weak_c, weak_p, weak_sp)
    };
    cx.run_until_parked();
    assert!(weak_table.0.upgrade().is_none(), "VirtualTable leaked");
    assert!(weak_table.1.upgrade().is_none(), "SortableList leaked");
    assert!(weak_table.2.upgrade().is_none(), "Chart leaked");
    assert!(weak_table.3.upgrade().is_none(), "PerfOverlay leaked");
    assert!(weak_table.4.upgrade().is_none(), "SplitterState leaked");
}
