//! Khung ứng dụng chính (`DesktopShell`): titlebar tùy biến, thanh bên `SideNav`
//! 48 trang theo durable settings, trang placeholder "mở bằng AMD+" và các lớp phủ `amdpit-ui`.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::process::Command;
use std::sync::Arc;
use std::time::Duration;

use amdpit_ui::{
    Badge, BadgeKind, Button, ButtonSize, ButtonVariant, Card, Divider, Icon, IconButton,
    IconName, ModalHost, PerfOverlay, ProgressHost, Scrollbar, Theme, ThemeMode, ToastHost,
    ToastKind,
};
use gpui::{
    App, Context, Entity, EventEmitter, FontWeight, MouseButton, MouseDownEvent, ScrollHandle,
    SharedString, Subscription, Window, WindowControlArea, div, prelude::*, px,
};

use crate::i18n;
use crate::router::{NavSection, Page, ResolvedSideNav};
use crate::window_state;

const TITLEBAR_HEIGHT: Pixels = px(40.);
const SIDENAV_WIDTH: Pixels = px(244.);
const SIDENAV_COLLAPSED_WIDTH: Pixels = px(64.);

use gpui::Pixels;

/// Sự kiện phát ra từ `DesktopShell` khi người dùng đổi trang hoặc yêu cầu đóng cửa sổ.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ShellEvent {
    PageChanged(Page),
    CloseRequested,
}

type LegacyOpenHandler = Arc<dyn Fn(&mut Window, &mut App)>;

/// Thành phần lá (`RenderOnce`) cho các trang chưa chuyển sang GPUI ở Đợt 2.
#[derive(IntoElement)]
struct PagePlaceholder {
    page: Page,
    on_open_legacy: LegacyOpenHandler,
}

impl std::fmt::Debug for PagePlaceholder {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("PagePlaceholder")
            .field("page", &self.page)
            .finish_non_exhaustive()
    }
}

impl RenderOnce for PagePlaceholder {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let theme = cx.global::<Theme>();
        let open_legacy = self.on_open_legacy;
        let title = self.page.label();
        let route_id = self.page.id();
        div()
            .debug_selector(|| "desktop-page-content".into())
            .size_full()
            .flex()
            .items_center()
            .justify_center()
            .p(Theme::SPACE_XL)
            .child(
                div().w(px(520.)).max_w_full().child(
                    Card::new()
                        .child(
                            div()
                                .flex()
                                .items_center()
                                .gap(Theme::SPACE_MD)
                                .child(
                                    div()
                                        .size(px(44.))
                                        .rounded(Theme::RADIUS_MD)
                                        .bg(theme.primary.opacity(0.14))
                                        .flex()
                                        .items_center()
                                        .justify_center()
                                        .child(
                                            Icon::new(self.page.icon())
                                                .size(px(22.))
                                                .color(theme.primary),
                                        ),
                                )
                                .child(
                                    div()
                                        .flex_1()
                                        .min_w_0()
                                        .flex()
                                        .flex_col()
                                        .gap(px(2.))
                                        .child(
                                            div()
                                                .text_size(px(18.))
                                                .font_weight(FontWeight::BOLD)
                                                .text_color(theme.text_primary)
                                                .child(title),
                                        )
                                        .child(
                                            div()
                                                .font(theme.font_mono.clone())
                                                .text_size(Theme::TEXT_XS)
                                                .text_color(theme.text_muted)
                                                .child(format!("route: {route_id}")),
                                        ),
                                )
                                .child(Badge::new(BadgeKind::Neutral, "Đợt 2")),
                        )
                        .child(Divider)
                        .child(
                            div()
                                .debug_selector(|| "desktop-placeholder-message".into())
                                .text_size(Theme::TEXT_MD)
                                .text_color(theme.text_secondary)
                                .child("Trang này chưa có ở bản Native — mở bằng AMD+"),
                        )
                        .child(
                            div()
                                .pt(Theme::SPACE_SM)
                                .flex()
                                .items_center()
                                .gap(Theme::SPACE_SM)
                                .child(
                                    Button::new("open-legacy-amd", "Mở bằng AMD+")
                                        .variant(ButtonVariant::Primary)
                                        .icon(IconName::ExternalLink)
                                        .on_click(move |_, window, cx| open_legacy(window, cx)),
                                ),
                        ),
                ),
            )
    }
}

/// Tìm đường dẫn bản `AMD+` (Tauri cũ) cạnh thư mục cài đặt hiện tại.
pub fn locate_legacy_app_executable() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    let candidates = [
        "AMD+.exe",
        "AMD+Pit.exe",
        "amdpit-tools.exe",
        "AMD+",
        "amdpit-tools",
    ];
    for name in candidates {
        let candidate = dir.join(name);
        if candidate.is_file() && candidate != exe {
            return Some(candidate);
        }
    }
    None
}

/// Thử khởi chạy bản AMD+ cũ (chạy bất đồng bộ, không chặn UI).
pub fn try_launch_legacy_app() -> Result<PathBuf, String> {
    let path = locate_legacy_app_executable().ok_or_else(|| {
        "Không tìm thấy tệp thực thi AMD+ cũ cạnh bản Native. Hãy mở AMD+ trực tiếp từ thư mục cài đặt."
            .to_string()
    })?;
    Command::new(&path)
        .spawn()
        .map_err(|err| format!("Không thể mở {}: {err}", path.display()))?;
    Ok(path)
}

/// Khung giao diện chính của `AMD+ Native`.
#[derive(Debug)]
pub struct DesktopShell {
    nav: ResolvedSideNav,
    active_page: Page,
    collapsed: bool,
    remember_bounds: bool,
    nav_scroll: ScrollHandle,
    modal: Entity<ModalHost>,
    toasts: Entity<ToastHost>,
    progress: Entity<ProgressHost>,
    perf: Entity<PerfOverlay>,
    _bounds_obs: Option<Subscription>,
}

impl EventEmitter<ShellEvent> for DesktopShell {}

impl DesktopShell {
    pub fn new(
        prefs: &BTreeMap<String, String>,
        remember_bounds: bool,
        window: &mut Window,
        cx: &mut Context<'_, Self>,
    ) -> Self {
        let nav = ResolvedSideNav::from_preferences(prefs);
        let active_page = nav.initial_page;
        let collapsed = prefs
            .get("agtools.side_nav.classic_collapsed.v1")
            .is_some_and(|v| v == "1" || v.eq_ignore_ascii_case("true"));

        let bounds_obs = if !cx.is_test() {
            Some(cx.observe_window_bounds(window, |this, window, _| {
                window_state::capture_and_save_debounced(window, this.remember_bounds);
            }))
        } else {
            None
        };

        Self {
            nav,
            active_page,
            collapsed,
            remember_bounds,
            nav_scroll: ScrollHandle::new(),
            modal: cx.new(|_| ModalHost::default()),
            toasts: cx.new(|_| ToastHost::default()),
            progress: cx.new(|_| ProgressHost::default()),
            perf: cx.new(|_| PerfOverlay::from_env()),
            _bounds_obs: bounds_obs,
        }
    }

    pub fn active_page(&self) -> Page {
        self.active_page
    }

    pub fn visible_pages(&self) -> &[Page] {
        &self.nav.items
    }

    pub fn modal_host(&self) -> &Entity<ModalHost> {
        &self.modal
    }

    pub fn toast_host(&self) -> &Entity<ToastHost> {
        &self.toasts
    }

    pub fn navigate(&mut self, page: Page, cx: &mut Context<'_, Self>) {
        if self.active_page != page {
            self.active_page = page;
            cx.emit(ShellEvent::PageChanged(page));
            cx.notify();
        }
    }

    pub fn toggle_sidebar(&mut self, cx: &mut Context<'_, Self>) {
        self.collapsed = !self.collapsed;
        cx.notify();
    }

    pub fn push_toast(&self, kind: ToastKind, message: impl Into<SharedString>, cx: &mut App) {
        self.toasts.update(cx, |host, cx| {
            host.push(kind, message, Duration::from_secs(4), cx);
        });
    }

    fn request_close(&mut self, window: &mut Window, cx: &mut Context<'_, Self>) {
        if self.remember_bounds && !cx.is_test() {
            window_state::save_window_state_async(window_state::capture_from_window(window));
        }
        cx.emit(ShellEvent::CloseRequested);
    }

    fn render_titlebar(&self, window: &Window, cx: &Context<'_, Self>) -> impl IntoElement {
        let theme = cx.global::<Theme>();
        let is_maximized = window.is_maximized();
        let next_mode = match theme.mode {
            ThemeMode::Dark => ThemeMode::Light,
            ThemeMode::Light => ThemeMode::Dark,
        };
        let theme_icon = match theme.mode {
            ThemeMode::Dark => IconName::Palette,
            ThemeMode::Light => IconName::Moon,
        };

        div()
            .id("desktop-titlebar")
            .debug_selector(|| "desktop-titlebar".into())
            .w_full()
            .h(TITLEBAR_HEIGHT)
            .flex_shrink_0()
            .flex()
            .items_center()
            .justify_between()
            .px(Theme::SPACE_MD)
            .bg(theme.bg_secondary)
            .border_b_1()
            .border_color(theme.border)
            .child(
                div()
                    .id("desktop-titlebar-drag")
                    .flex_1()
                    .h_full()
                    .flex()
                    .items_center()
                    .gap(Theme::SPACE_SM)
                    .window_control_area(WindowControlArea::Drag)
                    .on_mouse_down(
                        MouseButton::Left,
                        |event: &MouseDownEvent, window, _| {
                            if event.click_count >= 2 {
                                window.zoom_window();
                            } else {
                                window.start_window_move();
                            }
                        },
                    )
                    .child(
                        Icon::new(IconName::Boxes)
                            .size(px(16.))
                            .color(theme.primary),
                    )
                    .child(
                        div()
                            .font_weight(FontWeight::BOLD)
                            .text_size(Theme::TEXT_SM)
                            .text_color(theme.text_primary)
                            .child("AMD+ Native"),
                    )
                    .child(
                        div()
                            .text_size(Theme::TEXT_XS)
                            .text_color(theme.text_muted)
                            .child(format!("· {}", self.active_page.label())),
                    ),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(4.))
                    .child(
                        IconButton::new("tb-theme", theme_icon)
                            .size(ButtonSize::Sm)
                            .on_click(move |_, _, cx| Theme::init(cx, next_mode)),
                    )
                    .child(
                        IconButton::new("tb-min", IconName::ChevronDown)
                            .size(ButtonSize::Sm)
                            .on_click(|_, window, _| window.minimize_window()),
                    )
                    .child(
                        IconButton::new(
                            "tb-max",
                            if is_maximized {
                                IconName::Minimize2
                            } else {
                                IconName::Maximize2
                            },
                        )
                        .size(ButtonSize::Sm)
                        .on_click(|_, window, _| window.zoom_window()),
                    )
                    .child(
                        IconButton::new("tb-close", IconName::X)
                            .size(ButtonSize::Sm)
                            .on_click(cx.listener(|this, _, window, cx| {
                                this.request_close(window, cx);
                            })),
                    ),
            )
    }

    fn render_sidenav(&self, cx: &Context<'_, Self>) -> impl IntoElement {
        let theme = cx.global::<Theme>();
        let width = if self.collapsed {
            SIDENAV_COLLAPSED_WIDTH
        } else {
            SIDENAV_WIDTH
        };
        let sections = [
            NavSection::Core,
            NavSection::AiPlatforms,
            NavSection::Utilities,
            NavSection::System,
        ];

        let mut list = div()
            .id("desktop-sidenav-scroll")
            .size_full()
            .overflow_y_scroll()
            .track_scroll(&self.nav_scroll)
            .flex()
            .flex_col()
            .p(Theme::SPACE_SM)
            .gap(px(4.));

        for section in sections {
            let group: Vec<Page> = self
                .nav
                .items
                .iter()
                .copied()
                .filter(|p| p.section() == section)
                .collect();
            if group.is_empty() {
                continue;
            }
            if !self.collapsed {
                list = list.child(
                    div()
                        .px(Theme::SPACE_SM)
                        .pt(Theme::SPACE_SM)
                        .pb(px(2.))
                        .text_size(px(11.))
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_color(theme.text_muted)
                        .child(section.title()),
                );
            }
            for page in group {
                let active = self.active_page == page;
                let primary = theme.primary;
                let bg_hover = theme.bg_hover;
                let text_primary = theme.text_primary;
                let text_secondary = theme.text_secondary;
                let selector_id = page.id();
                list = list.child(
                    div()
                        .id(("nav-item", page as usize))
                        .debug_selector(move || format!("nav-{selector_id}"))
                        .w_full()
                        .h(px(34.))
                        .px(Theme::SPACE_SM)
                        .rounded(Theme::RADIUS_SM)
                        .flex()
                        .items_center()
                        .gap(Theme::SPACE_SM)
                        .cursor_pointer()
                        .when(active, |d| {
                            d.bg(primary.opacity(0.14))
                                .text_color(primary)
                                .font_weight(FontWeight::SEMIBOLD)
                        })
                        .when(!active, |d| {
                            d.text_color(text_secondary)
                                .hover(move |s| s.bg(bg_hover).text_color(text_primary))
                        })
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.navigate(page, cx);
                        }))
                        .child(Icon::new(page.icon()).size(px(15.)).color(if active {
                            primary
                        } else {
                            text_secondary
                        }))
                        .when(!self.collapsed, |d| {
                            d.child(
                                div()
                                    .flex_1()
                                    .min_w_0()
                                    .truncate()
                                    .text_size(Theme::TEXT_SM)
                                    .child(page.label()),
                            )
                        }),
                );
            }
        }

        div()
            .debug_selector(|| "desktop-sidenav".into())
            .w(width)
            .h_full()
            .flex_shrink_0()
            .flex()
            .flex_col()
            .bg(theme.bg_secondary)
            .border_r_1()
            .border_color(theme.border)
            .child(
                div()
                    .relative()
                    .flex_1()
                    .min_h_0()
                    .w_full()
                    .child(list)
                    .child(Scrollbar::vertical(
                        "sidenav-scrollbar",
                        self.nav_scroll.clone(),
                    )),
            )
            .child(
                div()
                    .p(Theme::SPACE_SM)
                    .border_t_1()
                    .border_color(theme.border)
                    .flex()
                    .items_center()
                    .justify_between()
                    .child(
                        Button::new(
                            "sidenav-collapse",
                            if self.collapsed {
                                ""
                            } else {
                                "Thu gọn"
                            },
                        )
                        .size(ButtonSize::Sm)
                        .variant(ButtonVariant::Ghost)
                        .icon(if self.collapsed {
                            IconName::ChevronRight
                        } else {
                            IconName::ChevronLeft
                        })
                        .on_click(cx.listener(|this, _, _, cx| this.toggle_sidebar(cx))),
                    ),
            )
    }
}

impl Render for DesktopShell {
    fn render(&mut self, window: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        let theme = cx.global::<Theme>();
        let toasts_weak = self.toasts.downgrade();
        let on_open_legacy: LegacyOpenHandler = Arc::new(move |_, cx| {
            let (kind, msg): (ToastKind, SharedString) = match try_launch_legacy_app() {
                Ok(path) => (
                    ToastKind::Success,
                    format!("Đang mở {}", path.display()).into(),
                ),
                Err(err) => (ToastKind::Info, err.into()),
            };
            let _ = toasts_weak.update(cx, |host, cx| {
                host.push(kind, msg, Duration::from_secs(4), cx);
            });
        });

        div()
            .relative()
            .size_full()
            .flex()
            .flex_col()
            .bg(theme.bg_primary)
            .font(theme.font_sans.clone())
            .text_color(theme.text_primary)
            .child(self.render_titlebar(window, cx))
            .child(
                div()
                    .flex_1()
                    .min_h_0()
                    .w_full()
                    .flex()
                    .flex_row()
                    .child(self.render_sidenav(cx))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .h_full()
                            .overflow_hidden()
                            .child(PagePlaceholder {
                                page: self.active_page,
                                on_open_legacy,
                            }),
                    ),
            )
            .child(self.modal.clone())
            .child(self.progress.clone())
            .child(self.toasts.clone())
            .child(self.perf.clone())
    }
}

/// Hộp thoại cảnh báo gọn nhẹ khi `InstanceLock` bị app AMD+ Tauri giữ.
#[derive(Debug)]
pub struct ConflictDialog {
    pub message: SharedString,
}

impl Render for ConflictDialog {
    fn render(&mut self, _: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        let theme = cx.global::<Theme>();
        div()
            .size_full()
            .p(Theme::SPACE_LG)
            .bg(theme.bg_primary)
            .font(theme.font_sans.clone())
            .text_color(theme.text_primary)
            .flex()
            .flex_col()
            .justify_between()
            .gap(Theme::SPACE_MD)
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(Theme::SPACE_SM)
                    .child(
                        Icon::new(IconName::AlertTriangle)
                            .size(px(22.))
                            .color(theme.warning),
                    )
                    .child(
                        div()
                            .font_weight(FontWeight::BOLD)
                            .text_size(Theme::TEXT_MD)
                            .child(i18n::t("common.notice", &[])),
                    ),
            )
            .child(
                div()
                    .text_size(Theme::TEXT_SM)
                    .text_color(theme.text_secondary)
                    .child(self.message.clone()),
            )
            .child(
                div()
                    .flex()
                    .justify_end()
                    .child(
                        Button::new("conflict-close", i18n::t("common.close", &[]))
                            .variant(ButtonVariant::Primary)
                            .size(ButtonSize::Sm)
                            .on_click(|_, _, cx| cx.quit()),
                    ),
            )
    }
}
