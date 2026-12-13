use amdpit_ui::{
    Assets, Badge, BadgeKind, Button, ButtonSize, ButtonVariant, Card, Checkbox, Divider, Icon,
    IconButton, IconName, ModalAction, ModalHost, MultiSelect, NumberInput, NumberOptions, Popover,
    ProgressCancelled, ProgressHost, RadioGroup, SearchBox, Select, Switch, Tabs, TextArea,
    TextInput, TextInputEvent, Theme, ThemeMode, ToastHost, ToastKind, Tooltip, confirm,
};
use gpui::{
    App, Bounds, Context, Div, Entity, FontWeight, SharedString, Subscription, Task, Window,
    WindowBounds, WindowOptions, div, prelude::*, px, size,
};
use std::time::Duration;

struct Gallery {
    overlays: Entity<OverlayDemo>,
    fields: Entity<Fields>,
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
                        Button::new("theme", switch)
                            .size(ButtonSize::Sm)
                            .variant(ButtonVariant::Secondary)
                            .on_click(move |_, _, cx| Theme::init(cx, next)),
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
            .size_full()
            .child(content)
            .child(demo.modal.clone())
            .child(demo.progress.clone())
            .child(demo.toasts.clone())
    }
}

fn main() {
    gpui_platform::application()
        .with_assets(Assets)
        .run(|cx: &mut App| {
            Theme::init(cx, ThemeMode::Dark);
            Tabs::init(cx);
            let bounds = Bounds::centered(None, size(px(720.), px(680.)), cx);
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
