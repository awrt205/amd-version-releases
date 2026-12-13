//! Khay hệ thống tối thiểu cho `AMD+ Native` dùng crate `tray-icon` (`0.21`).
//!
//! Luật cứng (AGENT.md §5.13): mọi callback từ OS (`MenuEvent`, `TrayIconEvent`) chỉ gửi
//! thông điệp [`TrayCommand`] vào `async_channel`, tuyệt đối không mượn hay cập nhật `App`/cửa sổ
//! đồng bộ trong callback OS.

use async_channel::{Receiver, Sender};
use tray_icon::menu::{Menu, MenuEvent, MenuId, MenuItem};
use tray_icon::{Icon as TrayRgbaIcon, MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};

pub const MENU_ID_OPEN: &str = "amdpit-native-open";
pub const MENU_ID_QUIT: &str = "amdpit-native-quit";

/// Lệnh từ khay hệ thống (hoặc single-instance) gửi về foreground executor GPUI.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrayCommand {
    Open,
    Quit,
}

/// Tạo biểu tượng 32×32 RGBA sắc nét cho khay hệ thống (không cần thêm crate giải mã ảnh).
pub fn build_tray_rgba_icon() -> Result<TrayRgbaIcon, String> {
    const SIZE: usize = 32;
    let mut rgba = vec![0u8; SIZE * SIZE * 4];
    for y in 0..SIZE {
        for x in 0..SIZE {
            let idx = (y * SIZE + x) * 4;
            let dx = x as f32 - 15.5;
            let dy = y as f32 - 15.5;
            let dist = (dx * dx + dy * dy).sqrt();
            if dist <= 14.5 {
                // Gradient xanh lam (#1d4ed8) -> xanh ngọc (#0ea5a5) khớp Theme::primary_gradient()
                let t = ((x + y) as f32 / (2.0 * (SIZE - 1) as f32)).clamp(0.0, 1.0);
                let mut r = (29.0 + (14.0 - 29.0) * t) as u8;
                let mut g = (78.0 + (165.0 - 78.0) * t) as u8;
                let mut b = (216.0 + (165.0 - 216.0) * t) as u8;
                // Dấu cộng "+" màu trắng chính giữa biểu trưng AMD+
                let in_plus = ((14..=17).contains(&x) && (8..=23).contains(&y))
                    || ((14..=17).contains(&y) && (8..=23).contains(&x));
                if in_plus {
                    r = 255;
                    g = 255;
                    b = 255;
                }
                rgba[idx] = r;
                rgba[idx + 1] = g;
                rgba[idx + 2] = b;
                rgba[idx + 3] = 255;
            }
        }
    }
    TrayRgbaIcon::from_rgba(rgba, SIZE as u32, SIZE as u32)
        .map_err(|err| format!("Tạo biểu tượng khay hệ thống thất bại: {err}"))
}

/// Bộ giữ vòng đời biểu tượng khay (sống trên main thread suốt phiên chạy GPUI).
pub struct TrayHandle {
    _tray: TrayIcon,
    _menu: Menu,
}

impl std::fmt::Debug for TrayHandle {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("TrayHandle").finish_non_exhaustive()
    }
}

/// Tạo cặp kênh lệnh khay hệ thống (dùng chung cho cả tray OS và tín hiệu single-instance).
pub fn create_command_channel() -> (Sender<TrayCommand>, Receiver<TrayCommand>) {
    async_channel::bounded(64)
}

/// Ánh xạ `MenuId` từ callback OS sang [`TrayCommand`].
pub fn command_for_menu_id(id: &MenuId) -> Option<TrayCommand> {
    match id.0.as_str() {
        MENU_ID_OPEN => Some(TrayCommand::Open),
        MENU_ID_QUIT => Some(TrayCommand::Quit),
        _ => None,
    }
}

/// Khởi tạo khay hệ thống tối thiểu (`Mở`, `Thoát`) trên main thread.
/// Mọi sự kiện OS chỉ đẩy vào `tx` — không bao giờ gọi ngược vào `App`.
pub fn install_tray(tx: Sender<TrayCommand>) -> Result<TrayHandle, String> {
    let icon = build_tray_rgba_icon()?;
    let menu = Menu::new();
    let item_open = MenuItem::with_id(MENU_ID_OPEN, "Mở", true, None);
    let item_quit = MenuItem::with_id(MENU_ID_QUIT, "Thoát", true, None);
    menu.append(&item_open)
        .map_err(|err| format!("Thêm mục Mở vào menu khay thất bại: {err}"))?;
    menu.append(&item_quit)
        .map_err(|err| format!("Thêm mục Thoát vào menu khay thất bại: {err}"))?;

    let menu_tx = tx.clone();
    MenuEvent::set_event_handler(Some(move |event: MenuEvent| {
        if let Some(cmd) = command_for_menu_id(&event.id) {
            let _ = menu_tx.try_send(cmd);
        }
    }));

    let icon_tx = tx;
    TrayIconEvent::set_event_handler(Some(move |event: TrayIconEvent| match event {
        TrayIconEvent::DoubleClick {
            button: MouseButton::Left,
            ..
        }
        | TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
        } => {
            let _ = icon_tx.try_send(TrayCommand::Open);
        }
        _ => {}
    }));

    let tray = TrayIconBuilder::new()
        .with_tooltip("AMD+ Native")
        .with_icon(icon)
        .with_menu(Box::new(menu.clone()))
        .build()
        .map_err(|err| format!("Khởi tạo TrayIcon thất bại: {err}"))?;

    Ok(TrayHandle {
        _tray: tray,
        _menu: menu,
    })
}
