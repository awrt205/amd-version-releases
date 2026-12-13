use amdpit_ui::{
    Assets, Badge, BadgeKind, Button, ButtonSize, ButtonVariant, Card, Divider, Icon, IconButton,
    Theme, ThemeMode, Tooltip,
};
use gpui::{
    App, Bounds, Context, Div, FontWeight, Window, WindowBounds, WindowOptions, div, prelude::*,
    px, size,
};

#[derive(Default)]
struct Gallery {
    clicks: usize,
    last_action: Option<&'static str>,
}

fn row() -> Div {
    div().flex().flex_wrap().items_center().gap(Theme::SPACE_SM)
}

impl Gallery {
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
            ("save", "Lưu", ButtonVariant::Primary, Icon::Check),
            (
                "refresh",
                "Làm mới",
                ButtonVariant::Secondary,
                Icon::RefreshCw,
            ),
            ("copy", "Sao chép", ButtonVariant::Ghost, Icon::Copy),
            ("cancel", "Hủy", ButtonVariant::Danger, Icon::X),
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
            (Icon::Settings, "Cài đặt"),
            (Icon::Copy, "Sao chép"),
            (Icon::RefreshCw, "Làm mới"),
            (Icon::Check, "Xác nhận"),
            (Icon::X, "Đóng"),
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
            let bounds = Bounds::centered(None, size(px(720.), px(590.)), cx);
            cx.open_window(
                WindowOptions {
                    window_bounds: Some(WindowBounds::Windowed(bounds)),
                    ..Default::default()
                },
                |window, cx| {
                    window.set_window_title("AMD+ · Bộ giao diện");
                    cx.new(|_| Gallery::default())
                },
            )
            .detach_and_log_err(cx);
            cx.activate(true);
        });
}
