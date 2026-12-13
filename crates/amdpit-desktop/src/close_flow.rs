//! Xử lý hành vi đóng cửa sổ theo `CloseWindowBehavior` (`ask` / `minimize` / `quit`)
//! trong `config.json`, sử dụng `ModalHost` của `amdpit-ui` cho chế độ `ask`.

use std::sync::Arc;

use amdpit_tools_lib::boot::CloseWindowBehavior;
use amdpit_ui::{ButtonVariant, Modal, ModalAction, ModalHost, confirm};
use gpui::{App, Entity, Window};

/// Quyết định cuối cùng sau khi đánh giá `CloseWindowBehavior` và trạng thái khay hệ thống.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CloseDecision {
    /// Mở hộp thoại hỏi qua `ModalHost`.
    PromptUser,
    /// Ẩn/đóng cửa sổ chính xuống khay hệ thống (giữ tiến trình + dịch vụ nền sống).
    HideToTray,
    /// Thu nhỏ xuống thanh tác vụ (khi `show_tray_icon == false`).
    MinimizeToTaskbar,
    /// Thoát hoàn toàn ứng dụng.
    QuitApp,
}

/// Ánh xạ thuần túy từ `CloseWindowBehavior` + `show_tray_icon` sang [`CloseDecision`].
pub const fn decide_close_action(
    behavior: &CloseWindowBehavior,
    show_tray_icon: bool,
) -> CloseDecision {
    match behavior {
        CloseWindowBehavior::Ask => CloseDecision::PromptUser,
        CloseWindowBehavior::Minimize => {
            if show_tray_icon {
                CloseDecision::HideToTray
            } else {
                CloseDecision::MinimizeToTaskbar
            }
        }
        CloseWindowBehavior::Quit => CloseDecision::QuitApp,
    }
}

/// Dựng hộp thoại xác nhận đóng cửa sổ dùng `amdpit_ui::confirm` (hiển thị qua `ModalHost`).
pub fn build_close_confirm_modal(
    on_minimize: impl Fn(&mut Window, &mut App) + 'static,
    on_quit: impl Fn(&mut Window, &mut App) + 'static,
    on_remember_minimize: impl Fn(&mut Window, &mut App) + 'static,
) -> Modal {
    let on_minimize = Arc::new(on_minimize);
    let on_remember = Arc::new(on_remember_minimize);
    let on_min_copy = on_minimize.clone();
    confirm(
        "Đóng cửa sổ AMD+ Native",
        "Bạn muốn thu nhỏ ứng dụng xuống khay hệ thống (giữ dịch vụ nền chạy) hay thoát hẳn?",
        [
            ModalAction::cancel(),
            ModalAction::new("Luôn ẩn xuống khay", ButtonVariant::Secondary, move |w, cx| {
                on_remember(w, cx);
                on_min_copy(w, cx);
            }),
            ModalAction::new("Ẩn xuống khay", ButtonVariant::Primary, move |w, cx| {
                on_minimize(w, cx);
            }),
            ModalAction::new("Thoát hẳn", ButtonVariant::Danger, on_quit),
        ],
    )
}

/// Mở hộp thoại hỏi đóng cửa sổ trên `ModalHost` (tránh mở trùng nếu đang có modal).
pub fn open_close_prompt(
    modal_host: &Entity<ModalHost>,
    cx: &mut App,
    on_minimize: impl Fn(&mut Window, &mut App) + 'static,
    on_quit: impl Fn(&mut Window, &mut App) + 'static,
    on_remember_minimize: impl Fn(&mut Window, &mut App) + 'static,
) -> bool {
    if modal_host.read(cx).top().is_some() {
        return false;
    }
    let dialog = build_close_confirm_modal(on_minimize, on_quit, on_remember_minimize);
    modal_host.update(cx, |host, cx| {
        host.open(cx, dialog);
    });
    true
}
