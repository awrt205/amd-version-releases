use amdpit_ui::{
    Assets, Badge, BadgeKind, Button, ButtonSize, ButtonVariant, Card, Chart, ChartKind,
    ChartPoint, ChartSeries, Checkbox, Divider, EmptyState, ErrorState, Icon, IconButton, IconName,
    ModalAction, ModalHost, MultiSelect, NumberInput, NumberOptions, PerfOverlay, Popover,
    ProgressCancelled, ProgressHost, RadioGroup, Scrollbar, SearchBox, Select, Skeleton,
    SortableEvent, SortableList, Splitter, SplitterAxis, SplitterState, Switch, TableAlign,
    TableColumn, TableColumnWidth, TableEvent, Tabs, TextArea, TextInput, TextInputEvent, Theme,
    ThemeMode, ToastHost, ToastKind, Tooltip, VirtualTable, confirm,
};
use gpui::{
    App, Bounds, Context, Div, Entity, FontWeight, ScrollHandle, SharedString, Subscription, Task,
    Window, WindowBounds, WindowOptions, div, prelude::*, px, rgb, size,
};
use std::time::Duration;

#[derive(Clone)]
struct SampleAccountRow {
    id: usize,
    name: SharedString,
    plan: SharedString,
    quota_pct: u32,
}

struct DataShowcase {
    table: Entity<VirtualTable<SampleAccountRow>>,
    sortable: Entity<SortableList<SharedString>>,
    splitter: Entity<SplitterState>,
    chart: Entity<Chart>,
    chart_kind_tab: usize,
    large_chart: bool,
    status: SharedString,
    _subs: Vec<Subscription>,
}

impl DataShowcase {
    fn sample_chart_series(large: bool) -> Vec<ChartSeries> {
        let count = if large { 12_000 } else { 24 };
        let points_a: Vec<ChartPoint> = (0..count)
            .map(|i| {
                let x = i as f64;
                let y = 55.0 + (x * 0.17).sin() * 28.0 + (x * 0.03).cos() * 12.0;
                ChartPoint::with_label(x, y.max(2.0), format!("#{i}"))
            })
            .collect();
        let points_b: Vec<ChartPoint> = (0..count)
            .map(|i| {
                let x = i as f64;
                let y = 40.0 + (x * 0.11).cos() * 22.0;
                ChartPoint::with_label(x, y.max(1.0), format!("#{i}"))
            })
            .collect();
        vec![
            ChartSeries::new("Hạn mức chính", rgb(0x3b82f6).into(), points_a),
            ChartSeries::new("Hạn mức phụ", rgb(0x14b8a6).into(), points_b),
        ]
    }

    fn new(cx: &mut Context<'_, Self>) -> Self {
        let rows: Vec<SampleAccountRow> = (1..=10_000)
            .map(|id| SampleAccountRow {
                id,
                name: format!("account-{id:05}@amd.local").into(),
                plan: if id % 3 == 0 {
                    "Pro".into()
                } else {
                    "Free".into()
                },
                quota_pct: ((id * 17) % 101) as u32,
            })
            .collect();
        let columns = vec![
            TableColumn::new("id", "ID", |row: &SampleAccountRow| {
                format!("#{}", row.id).into()
            })
            .width(TableColumnWidth::Fixed(px(76.)))
            .comparator(|a, b| a.id.cmp(&b.id)),
            TableColumn::new("name", "Tài khoản", |row: &SampleAccountRow| {
                row.name.clone()
            })
            .width(TableColumnWidth::Flex(2.0))
            .sortable(true),
            TableColumn::new("plan", "Gói", |row: &SampleAccountRow| row.plan.clone())
                .width(TableColumnWidth::Fixed(px(78.)))
                .align(TableAlign::Center)
                .sortable(true),
            TableColumn::new("quota", "Hạn mức", |row: &SampleAccountRow| {
                format!("{}%", row.quota_pct).into()
            })
            .width(TableColumnWidth::Fixed(px(96.)))
            .align(TableAlign::Right)
            .comparator(|a, b| a.quota_pct.cmp(&b.quota_pct)),
        ];
        let table = cx.new(|cx| VirtualTable::new(columns, rows, cx));
        let sortable = cx.new(|cx| {
            SortableList::new(
                vec![
                    "1. Tài khoản ưu tiên".into(),
                    "2. Dự phòng Codex".into(),
                    "3. Nhóm Claude".into(),
                    "4. Nhóm Antigravity".into(),
                    "5. Lưu trữ cục bộ".into(),
                ],
                |item: &SharedString| item.clone(),
                cx,
            )
        });
        let splitter = cx.new(|cx| SplitterState::new(SplitterAxis::Horizontal, 0.45, cx));
        let chart = cx.new(|_| {
            Chart::new(ChartKind::Area, Self::sample_chart_series(false))
                .title("Biểu đồ sử dụng (hỗ trợ ≥ 10.000 điểm)")
        });
        let table_sub = cx.subscribe(&table, |this, _, event: &TableEvent, cx| {
            this.status = match event {
                TableEvent::SelectionChanged(ids) => {
                    format!("VirtualTable: đã chọn {} dòng", ids.len()).into()
                }
                TableEvent::SortChanged(sort) => format!("VirtualTable: sắp xếp {sort:?}").into(),
                TableEvent::RowActivated(id) => {
                    format!("VirtualTable: mở dòng gốc #{id}").into()
                }
            };
            cx.notify();
        });
        let sort_sub = cx.subscribe(&sortable, |this, _, event: &SortableEvent, cx| {
            if let SortableEvent::Reordered { from, to } = event {
                this.status = format!("SortableList: chuyển mục {from} → {to}").into();
                cx.notify();
            }
        });
        Self {
            table,
            sortable,
            splitter,
            chart,
            chart_kind_tab: 2,
            large_chart: false,
            status: "VirtualTable 10.000 dòng · kéo-thả SortableList · kéo thanh Splitter".into(),
            _subs: vec![table_sub, sort_sub],
        }
    }
}

impl Render for DataShowcase {
    fn render(&mut self, _: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        let theme = cx.global::<Theme>();
        let large_label = if self.large_chart {
            "Đang vẽ 12.000 điểm (về 24 điểm)"
        } else {
            "Thử tải 12.000 điểm"
        };
        let first_pane = div()
            .size_full()
            .p(Theme::SPACE_MD)
            .bg(theme.bg_secondary)
            .flex()
            .flex_col()
            .gap(Theme::SPACE_SM)
            .child(
                div()
                    .font_weight(FontWeight::SEMIBOLD)
                    .child("Khung trái (Splitter)"),
            )
            .child(Skeleton::lines(3));
        let second_pane = div()
            .size_full()
            .p(Theme::SPACE_MD)
            .bg(theme.bg_tertiary.opacity(0.45))
            .flex()
            .flex_col()
            .gap(Theme::SPACE_SM)
            .child(
                div()
                    .font_weight(FontWeight::SEMIBOLD)
                    .child("Khung phải (kéo thanh chia ở giữa)"),
            )
            .child(
                div()
                    .text_size(Theme::TEXT_SM)
                    .text_color(theme.text_secondary)
                    .child("Nhấp đúp vào thanh chia để đặt lại tỷ lệ 45%."),
            );

        Card::new()
            .title("Dữ liệu lớn, kéo-thả, biểu đồ và trạng thái")
            .child(
                div()
                    .text_size(Theme::TEXT_XS)
                    .text_color(theme.info)
                    .child(self.status.clone()),
            )
            .child(div().w_full().h(px(250.)).child(self.table.clone()))
            .child(
                div()
                    .w_full()
                    .h(px(150.))
                    .rounded(Theme::RADIUS_MD)
                    .overflow_hidden()
                    .border_1()
                    .border_color(theme.border)
                    .child(Splitter::new(
                        "demo-splitter",
                        self.splitter.clone(),
                        first_pane,
                        second_pane,
                    )),
            )
            .child(div().w_full().h(px(215.)).child(self.sortable.clone()))
            .child(
                row()
                    .justify_between()
                    .child(
                        Tabs::new("chart-kind", ["Đường", "Cột", "Vùng"], self.chart_kind_tab)
                            .on_select(cx.listener(|this, &ix, _, cx| {
                                this.chart_kind_tab = ix;
                                let kind = match ix {
                                    0 => ChartKind::Line,
                                    1 => ChartKind::Bar,
                                    _ => ChartKind::Area,
                                };
                                this.chart.update(cx, |c, cx| c.set_kind(kind, cx));
                                cx.notify();
                            })),
                    )
                    .child(
                        Button::new("chart-large", large_label)
                            .size(ButtonSize::Sm)
                            .variant(ButtonVariant::Secondary)
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.large_chart = !this.large_chart;
                                let series = Self::sample_chart_series(this.large_chart);
                                this.chart.update(cx, |c, cx| c.set_series(series, cx));
                                cx.notify();
                            })),
                    ),
            )
            .child(self.chart.clone())
            .child(
                row()
                    .child(
                        div()
                            .flex_1()
                            .min_w(px(240.))
                            .child(
                                EmptyState::new("Chưa có phiên nào")
                                    .description("Bắt đầu bằng cách thêm tài khoản hoặc nhập dữ liệu."),
                            ),
                    )
                    .child(
                        div()
                            .flex_1()
                            .min_w(px(240.))
                            .child(
                                ErrorState::new("Không thể đồng bộ")
                                    .message("Máy chủ phản hồi quá thời gian chờ.")
                                    .on_retry("retry-demo", "Thử lại", cx.listener(|this, _, _, cx| {
                                        this.status = "Đã bấm Thử lại trên ErrorState".into();
                                        cx.notify();
                                    })),
                            ),
                    ),
            )
    }
}

struct Gallery {
    overlays: Entity<OverlayDemo>,
    fields: Entity<Fields>,
    data: Entity<DataShowcase>,
    perf: Entity<PerfOverlay>,
    scroll_handle: ScrollHandle,
    tab: usize,
    frequency: usize,
    email: bool,
    in_app: bool,
    clicks: usize,
    last_action: Option<&'static str>,
}

struct OverlayDemo {
    popup: Entity<Popover>,
    single: Entity<Select<usize>>,
    multi: Entity<MultiSelect<usize>>,
    modal: Entity<ModalHost>,
    progress: Entity<ProgressHost>,
    toasts: Entity<ToastHost>,
    work: Option<Task<()>>,
    _cancel: Subscription,
}

impl OverlayDemo {
    fn new(window: &mut Window, cx: &mut Context<'_, Self>) -> Self {
        let progress = cx.new(|_| ProgressHost::default());
        let cancel = cx.subscribe(&progress, |this, _, _: &ProgressCancelled, cx| {
            this.work = None;
            this.toast(ToastKind::Warning, "Đã hủy tác vụ mẫu", cx);
        });
        Self {
            popup: cx.new(|cx| {
                Popover::new(
                    "Trợ giúp",
                    |_, _| {
                        div()
                            .w(px(230.))
                            .p(Theme::SPACE_SM)
                            .child("Dùng ↑ ↓ để chọn, Enter để xác nhận và Esc để đóng.")
                    },
                    cx,
                )
            }),
            single: cx.new(|cx| {
                Select::new(
                    "Chọn dự án",
                    (1..=150).map(|i| (i, format!("Dự án {i:03}"))),
                    true,
                    window,
                    cx,
                )
            }),
            multi: cx.new(|cx| {
                MultiSelect::new(
                    "Chọn nhãn",
                    ["Công việc", "Cá nhân", "Ưu tiên", "Đã duyệt"]
                        .into_iter()
                        .enumerate(),
                    false,
                    window,
                    cx,
                )
            }),
            modal: cx.new(|_| ModalHost::default()),
            toasts: cx.new(|_| ToastHost::default()),
            progress,
            work: None,
            _cancel: cancel,
        }
    }

    fn toast(&self, kind: ToastKind, message: &'static str, cx: &mut App) {
        self.toasts.update(cx, |host, cx| {
            host.push(kind, message, Duration::from_secs(4), cx)
        });
    }

    fn start(&mut self, cx: &mut Context<'_, Self>) {
        self.progress.update(cx, |host, cx| {
            host.show("demo", "Chuẩn bị dữ liệu mẫu", None, cx)
        });
        self.work = Some(cx.spawn(async move |this, cx| {
            for step in 1..=5 {
                cx.background_executor().timer(Duration::from_secs(1)).await;
                if this
                    .update(cx, |this, cx| {
                        if step == 5 {
                            this.progress.update(cx, |host, cx| host.hide("demo", cx));
                            this.toast(ToastKind::Success, "Đã hoàn tất tác vụ mẫu", cx);
                        } else {
                            this.progress.update(cx, |host, cx| {
                                host.show("demo", "Xử lý dữ liệu mẫu", Some(step as f32 * 20.), cx)
                            });
                        }
                    })
                    .is_err()
                {
                    break;
                }
            }
        }));
    }

    fn show_modal(&self, cx: &mut App) {
        let parent = self.modal.downgrade();
        let toasts = self.toasts.downgrade();
        let nested = ModalAction::new("Mở xác nhận", ButtonVariant::Primary, move |_, cx| {
            let toasts = toasts.clone();
            let save = ModalAction::new("Lưu", ButtonVariant::Primary, move |_, cx| {
                let _ = toasts.update(cx, |host, cx| {
                    host.push(
                        ToastKind::Success,
                        "Đã xác nhận lưu mẫu",
                        Duration::from_secs(3),
                        cx,
                    )
                });
            });
            let _ = parent.update(cx, |host, cx| {
                host.open(
                    cx,
                    confirm(
                        "Xác nhận",
                        "Lưu thay đổi mẫu?",
                        [ModalAction::cancel(), save],
                    ),
                )
            });
        })
        .keep_open();
        let dialog = confirm(
            "Thiết lập dự án",
            "Mở thêm một hộp thoại, rồi nhấn Esc để quay lại đây.",
            [nested],
        );
        self.modal.update(cx, |host, cx| host.open(cx, dialog));
    }
}

impl Render for OverlayDemo {
    fn render(&mut self, _: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        Card::new()
            .title("Lựa chọn và lớp phủ")
            .child(
                row()
                    .child(div().flex_1().min_w_0().child(self.single.clone()))
                    .child(div().flex_1().min_w_0().child(self.multi.clone())),
            )
            .child(
                row()
                    .child(self.popup.clone())
                    .child(
                        Button::new("dialog", "Hộp thoại")
                            .on_click(cx.listener(|this, _, _, cx| this.show_modal(cx))),
                    )
                    .child(
                        Button::new("progress", "Tiến trình")
                            .variant(ButtonVariant::Secondary)
                            .on_click(cx.listener(|this, _, _, cx| this.start(cx))),
                    ),
            )
            .child(
                row().children(
                    [
                        ("Thành công", ToastKind::Success, "Đã lưu thay đổi mẫu"),
                        (
                            "Thông tin",
                            ToastKind::Info,
                            "Di chuột vào đây để giữ thông báo",
                        ),
                        ("Cảnh báo", ToastKind::Warning, "Vui lòng kiểm tra lựa chọn"),
                        ("Lỗi", ToastKind::Error, "Không thể tải dự án mẫu"),
                    ]
                    .into_iter()
                    .enumerate()
                    .map(|(i, (label, kind, msg))| {
                        Button::new(("toast", i), label)
                            .size(ButtonSize::Sm)
                            .variant(ButtonVariant::Secondary)
                            .on_click(cx.listener(move |this, _, _, cx| this.toast(kind, msg, cx)))
                    }),
                ),
            )
    }
}

struct Fields {
    name: Entity<TextInput>,
    password: Entity<TextInput>,
    notes: Entity<TextArea>,
    number: Entity<NumberInput>,
    search: Entity<SearchBox>,
    query: SharedString,
    _search_events: Subscription,
}

impl Fields {
    fn new(window: &mut Window, cx: &mut Context<'_, Self>) -> Self {
        let search = cx.new(|cx| SearchBox::new("Tìm kiếm…", window, cx));
        let subscription = cx.subscribe(&search, |this, _, event, cx| {
            if let TextInputEvent::Changed(query) = event
                && this.query != *query
            {
                this.query = query.clone();
                cx.notify();
            }
        });
        Self {
            name: cx.new(|cx| {
                TextInput::new(window, cx)
                    .placeholder("Họ và tên")
                    .max_len(80)
            }),
            password: cx.new(|cx| {
                TextInput::new(window, cx)
                    .placeholder("Mật khẩu")
                    .masked(true)
            }),
            notes: cx.new(|cx| TextArea::new("Ghi chú nhiều dòng…", window, cx)),
            number: cx.new(|cx| {
                NumberInput::new(
                    NumberOptions {
                        signed: true,
                        decimal: true,
                        min: Some(-10.),
                        max: Some(10.),
                        step: 0.5,
                    },
                    window,
                    cx,
                )
            }),
            search,
            query: SharedString::default(),
            _search_events: subscription,
        }
    }
}

impl Render for Fields {
    fn render(&mut self, _: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        let theme = cx.global::<Theme>();
        let query = if self.query.is_empty() {
            "Chưa có từ khóa"
        } else {
            &self.query
        };
        Card::new()
            .title("Nhập liệu")
            .child(
                row()
                    .child(div().flex_1().min_w_0().child(self.name.clone()))
                    .child(div().flex_1().min_w_0().child(self.password.clone())),
            )
            .child(self.notes.clone())
            .child(
                div()
                    .text_size(Theme::TEXT_XS)
                    .text_color(theme.text_secondary)
                    .child("Enter để xuống dòng · Ctrl+Enter để gửi"),
            )
            .child(
                row()
                    .child("Giá trị từ −10 đến 10")
                    .child(div().flex_1().child(self.number.clone())),
            )
            .child(Divider)
            .child(self.search.clone())
            .child(
                div()
                    .truncate()
                    .text_color(theme.info)
                    .child(format!("Sau 250 ms · {query}")),
            )
    }
}

fn row() -> Div {
    div().flex().flex_wrap().items_center().gap(Theme::SPACE_SM)
}

impl Gallery {
    fn controls(&self, cx: &Context<'_, Self>) -> Card {
        let all = self.email && self.in_app;
        Card::new()
            .title("Thông báo")
            .child(
                row()
                    .child(
                        Checkbox::new("all", all)
                            .label("Tất cả kênh")
                            .indeterminate(self.email != self.in_app)
                            .on_toggle(cx.listener(|this, &value, _, cx| {
                                this.email = value;
                                this.in_app = value;
                                cx.notify();
                            })),
                    )
                    .child(
                        Checkbox::new("locked", true)
                            .label("Bắt buộc")
                            .disabled(true),
                    ),
            )
            .child(
                row()
                    .child(
                        Switch::new("email", self.email)
                            .label("Email")
                            .on_toggle(cx.listener(|this, &value, _, cx| {
                                this.email = value;
                                cx.notify();
                            })),
                    )
                    .child(
                        Switch::new("app", self.in_app)
                            .label("Trong ứng dụng")
                            .on_toggle(cx.listener(|this, &value, _, cx| {
                                this.in_app = value;
                                cx.notify();
                            })),
                    )
                    .child(Switch::new("sms", false).label("SMS").disabled(true)),
            )
            .child(Divider)
            .child(
                RadioGroup::new(
                    "frequency",
                    ["Ngay lập tức", "Tổng hợp mỗi ngày"],
                    self.frequency,
                )
                .on_change(cx.listener(|this, &index, _, cx| {
                    this.frequency = index;
                    cx.notify();
                })),
            )
    }

    fn icon_tabs(&self, cx: &Context<'_, Self>) -> Card {
        let sets = [
            [
                IconName::Monitor,
                IconName::Moon,
                IconName::Palette,
                IconName::Paintbrush,
            ],
            [
                IconName::FolderOpen,
                IconName::FileText,
                IconName::FileCode2,
                IconName::FileJson,
            ],
            [
                IconName::CircleCheck,
                IconName::Info,
                IconName::AlertTriangle,
                IconName::CircleX,
            ],
        ];
        Card::new()
            .title("Biểu tượng Lucide")
            .child(row().child(
                Tabs::new("sets", ["Giao diện", "Tệp", "Trạng thái"], self.tab).on_select(
                    cx.listener(|this, &index, _, cx| {
                        this.tab = index;
                        cx.notify();
                    }),
                ),
            ))
            .child(
                row().gap(Theme::SPACE_LG).children(
                    sets.get(self.tab)
                        .into_iter()
                        .flatten()
                        .map(|&name| Icon::new(name).size(px(24.))),
                ),
            )
            .child(
                div()
                    .text_size(Theme::TEXT_XS)
                    .text_color(cx.global::<Theme>().text_secondary)
                    .child("Bấm một tab, sau đó dùng phím ← hoặc → để chuyển nhóm."),
            )
    }

    fn record(&mut self, label: &'static str, cx: &mut Context<'_, Self>) {
        self.clicks += 1;
        self.last_action = Some(label);
        cx.notify();
    }
}

impl Render for Gallery {
    fn render(&mut self, _: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        let theme = cx.global::<Theme>();
        let (switch, next) = match theme.mode {
            ThemeMode::Dark => ("Chuyển sang sáng", ThemeMode::Light),
            ThemeMode::Light => ("Chuyển sang tối", ThemeMode::Dark),
        };
        let buttons = [
            ("save", "Lưu", ButtonVariant::Primary, IconName::Check),
            (
                "refresh",
                "Làm mới",
                ButtonVariant::Secondary,
                IconName::RefreshCw,
            ),
            ("copy", "Sao chép", ButtonVariant::Ghost, IconName::Copy),
            ("cancel", "Hủy", ButtonVariant::Danger, IconName::X),
        ];
        let badges = [
            (BadgeKind::Pro, "Pro"),
            (BadgeKind::Free, "Free"),
            (BadgeKind::Success, "Thành công"),
            (BadgeKind::Warning, "Cảnh báo"),
            (BadgeKind::Danger, "Lỗi"),
            (BadgeKind::Neutral, "Chưa kết nối"),
        ];
        let icons = [
            (IconName::Settings, "Cài đặt"),
            (IconName::Copy, "Sao chép"),
            (IconName::RefreshCw, "Làm mới"),
            (IconName::Check, "Xác nhận"),
            (IconName::X, "Đóng"),
        ];
        let status = match self.last_action {
            Some(label) => format!("Lần bấm thứ {} · {label}", self.clicks),
            None => "Bấm thử một nút để xem phản hồi tại đây.".to_string(),
        };

        let content = div()
            .id("gallery")
            .size_full()
            .overflow_y_scroll()
            .track_scroll(&self.scroll_handle)
            .flex()
            .flex_col()
            .p(Theme::SPACE_XL)
            .gap(Theme::SPACE_LG)
            .bg(theme.bg_primary)
            .font(theme.font_sans.clone())
            .text_color(theme.text_primary)
            .child(
                row()
                    .justify_between()
                    .child(
                        div()
                            .text_size(px(22.))
                            .font_weight(FontWeight::BOLD)
                            .child("AMD+  /  Bộ giao diện"),
                    )
                    .child(
                        row()
                            .child(
                                Button::new(
                                    "perf-toggle",
                                    if self.perf.read(cx).is_enabled() {
                                        "Ẩn FPS"
                                    } else {
                                        "Hiện FPS"
                                    },
                                )
                                .size(ButtonSize::Sm)
                                .variant(ButtonVariant::Ghost)
                                .icon(IconName::Activity)
                                .on_click(cx.listener(|this, _, _, cx| {
                                    this.perf.update(cx, |perf, cx| perf.toggle(cx));
                                    cx.notify();
                                })),
                            )
                            .child(
                                Button::new("theme", switch)
                                    .size(ButtonSize::Sm)
                                    .variant(ButtonVariant::Secondary)
                                    .on_click(move |_, _, cx| Theme::init(cx, next)),
                            ),
                    ),
            )
            .child(
                Card::new()
                    .title("Nút thao tác")
                    .child(row().children(buttons.map(|(id, label, variant, icon)| {
                        Button::new(id, label)
                            .variant(variant)
                            .icon(icon)
                            .on_click(cx.listener(move |this, _, _, cx| this.record(label, cx)))
                    })))
                    .child(Divider)
                    .child(
                        row()
                            .child(
                                Button::new("small", "Nút nhỏ")
                                    .size(ButtonSize::Sm)
                                    .on_click(
                                        cx.listener(|this, _, _, cx| this.record("Nút nhỏ", cx)),
                                    ),
                            )
                            .child(
                                Button::new("disabled", "Đã khóa")
                                    .variant(ButtonVariant::Secondary)
                                    .size(ButtonSize::Sm)
                                    .disabled(true),
                            )
                            .child(
                                Button::new("busy", "Đang tải…")
                                    .size(ButtonSize::Sm)
                                    .loading(true),
                            ),
                    ),
            )
            .child(self.data.clone())
            .child(self.overlays.clone())
            .child(self.fields.clone())
            .child(self.icon_tabs(cx))
            .child(self.controls(cx))
            .child(
                Card::new()
                    .title("Gói và trạng thái")
                    .child(row().children(badges.map(|(kind, label)| Badge::new(kind, label)))),
            )
            .child(
                Card::new()
                    .title("Di chuột lên biểu tượng để xem chú thích")
                    .child(row().children(icons.into_iter().enumerate().map(
                        |(i, (icon, label))| {
                            Tooltip::new(
                                ("tip", i),
                                label,
                                IconButton::new(("icon", i), icon).on_click(
                                    cx.listener(move |this, _, _, cx| this.record(label, cx)),
                                ),
                            )
                        },
                    ))),
            )
            .child(
                div()
                    .font(theme.font_mono.clone())
                    .text_size(Theme::TEXT_SM)
                    .text_color(theme.info)
                    .child(status),
            );
        let demo = self.overlays.read(cx);
        div()
            .relative()
            .size_full()
            .child(content)
            .child(Scrollbar::vertical(
                "gallery-scrollbar",
                self.scroll_handle.clone(),
            ))
            .child(demo.modal.clone())
            .child(demo.progress.clone())
            .child(demo.toasts.clone())
            .child(self.perf.clone())
    }
}

fn main() {
    gpui_platform::application()
        .with_assets(Assets)
        .run(|cx: &mut App| {
            Theme::init(cx, ThemeMode::Dark);
            amdpit_ui::init(cx);
            let bounds = Bounds::centered(None, size(px(900.), px(760.)), cx);
            cx.open_window(
                WindowOptions {
                    window_bounds: Some(WindowBounds::Windowed(bounds)),
                    ..Default::default()
                },
                |window, cx| {
                    window.set_window_title("AMD+ · Bộ giao diện");
                    cx.new(|cx| Gallery {
                        overlays: cx.new(|cx| OverlayDemo::new(window, cx)),
                        fields: cx.new(|cx| Fields::new(window, cx)),
                        data: cx.new(DataShowcase::new),
                        perf: cx.new(|_| PerfOverlay::from_env()),
                        scroll_handle: ScrollHandle::new(),
                        tab: 0,
                        frequency: 0,
                        email: false,
                        in_app: true,
                        clicks: 0,
                        last_action: None,
                    })
                },
            )
            .detach_and_log_err(cx);
            cx.activate(true);
        });
}
