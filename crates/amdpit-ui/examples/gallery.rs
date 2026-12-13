use amdpit_ui::{
    Assets, Badge, BadgeKind, Button, ButtonSize, ButtonVariant, Card, Checkbox, Divider, Icon,
    IconButton, IconName, NumberInput, NumberOptions, RadioGroup, SearchBox, Switch, Tabs,
    TextArea, TextInput, TextInputEvent, Theme, ThemeMode, Tooltip,
};
use gpui::{
    App, Bounds, Context, Div, Entity, FontWeight, SharedString, Subscription, Window,
    WindowBounds, WindowOptions, div, prelude::*, px, size,
};

struct Gallery {
    fields: Entity<Fields>,
    tab: usize,
    frequency: usize,
    email: bool,
    in_app: bool,
    clicks: usize,
    last_action: Option<&'static str>,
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

        div()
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
            )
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
