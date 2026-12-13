//! Điểm vào tiến trình `AMD+ Native` (`crates/amdpit-desktop`).
//!
//! Trình tự khởi chạy:
//! 1. Single-instance riêng của GPUI (`GpuiSingleInstance`, named mutex khác app Tauri):
//!    nếu đã có bản GPUI chạy trên cùng `data_dir` → gửi tín hiệu đưa cửa sổ lên trước rồi thoát.
//! 2. `InstanceLock::acquire(data_dir, UiKind::Gpui)` — nếu app Tauri đang giữ khóa,
//!    hiện hộp thoại thông báo "AMD+ đang chạy, hãy đóng nó trước" rồi thoát sạch.
//! 3. Khởi tạo `GpuiHost` → `boot::init_host` → `boot::start_background_services(host, BootOptions::for_gpui())`.
//! 4. Chạy GPUI: cài khay hệ thống `tray-icon` (callback OS → `async_channel` → foreground),
//!    mở cửa sổ chính 1280×800 khôi phục từ `main_window_state.json`, áp dụng `close_behavior`
//!    (`ask` dùng `ModalHost` / `minimize` ẩn xuống khay / `quit` thoát).

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use amdpit_desktop::close_flow::{self, CloseDecision};
use amdpit_desktop::gpui_host::{GpuiHost, HostUiCommand};
use amdpit_desktop::shell::{ConflictDialog, DesktopShell, ShellEvent};
use amdpit_desktop::single_instance::{GpuiSingleInstance, SingleInstanceOutcome};
use amdpit_desktop::tray::{self, TrayCommand, TrayHandle};
use amdpit_desktop::window_state;
use amdpit_host::{InstanceLock, InstanceLockError, RuntimeBridge, UiKind};
use amdpit_tools_lib::boot::{self, BootOptions, CloseWindowBehavior};
use amdpit_ui::{Assets, Theme, ThemeMode};
use gpui::{
    AnyWindowHandle, App, Bounds, ClipboardItem, Entity, Global, SharedString, TitlebarOptions,
    Window, WindowBounds, WindowKind, WindowOptions, prelude::*, px, size,
};

const TAURI_CONFLICT_MESSAGE: &str = "AMD+ đang chạy, hãy đóng nó trước";

struct DesktopAppState {
    _tray: Option<TrayHandle>,
    main_window: Option<AnyWindowHandle>,
    quitting: Arc<AtomicBool>,
}

impl Global for DesktopAppState {}

fn with_app_state<R>(cx: &mut App, f: impl FnOnce(&mut DesktopAppState) -> R) -> Option<R> {
    cx.has_global::<DesktopAppState>()
        .then(|| f(cx.global_mut::<DesktopAppState>()))
}

fn show_conflict_and_exit(message: String) -> ! {
    eprintln!("[AMD+ Native] {message}");
    gpui_platform::application()
        .with_assets(Assets)
        .run(move |cx: &mut App| {
            Theme::init(cx, ThemeMode::Dark);
            amdpit_ui::init(cx);
            let bounds = Bounds::centered(None, size(px(440.), px(176.)), cx);
            let msg: SharedString = message.clone().into();
            cx.open_window(
                WindowOptions {
                    window_bounds: Some(WindowBounds::Windowed(bounds)),
                    kind: WindowKind::Dialog,
                    titlebar: Some(TitlebarOptions {
                        title: Some("AMD+ Native".into()),
                        appears_transparent: false,
                        traffic_light_position: None,
                    }),
                    ..Default::default()
                },
                move |window, cx| {
                    window.set_window_title("AMD+ Native");
                    cx.new(|_| ConflictDialog { message: msg })
                },
            )
            .detach_and_log_err(cx);
            cx.activate(true);
        });
    std::process::exit(1);
}

fn resolve_theme_mode(raw: &str) -> ThemeMode {
    if raw.eq_ignore_ascii_case("light") {
        ThemeMode::Light
    } else {
        ThemeMode::Dark
    }
}

fn hide_window_to_tray(window: &mut Window, remember: bool, cx: &mut App) {
    if remember {
        window_state::save_window_state_async(window_state::capture_from_window(window));
    }
    with_app_state(cx, |state| {
        state.main_window = None;
    });
    window.remove_window();
}

fn quit_from_window(window: &mut Window, remember: bool, cx: &mut App) {
    if remember {
        window_state::save_window_state_async(window_state::capture_from_window(window));
    }
    with_app_state(cx, |state| {
        state.quitting.store(true, Ordering::SeqCst);
        state.main_window = None;
    });
    window.remove_window();
    cx.quit();
}

fn handle_close_request(shell: &Entity<DesktopShell>, window: &mut Window, cx: &mut App) {
    let prefs = boot::user_window_preferences();
    let remember = prefs.remember_main_window_state;
    match close_flow::decide_close_action(&prefs.close_behavior, prefs.show_tray_icon) {
        CloseDecision::HideToTray => hide_window_to_tray(window, remember, cx),
        CloseDecision::MinimizeToTaskbar => window.minimize_window(),
        CloseDecision::QuitApp => quit_from_window(window, remember, cx),
        CloseDecision::PromptUser => {
            let modal_host = shell.read(cx).modal_host().clone();
            let show_tray = prefs.show_tray_icon;
            close_flow::open_close_prompt(
                &modal_host,
                cx,
                move |window, cx| {
                    if show_tray {
                        hide_window_to_tray(window, remember, cx);
                    } else {
                        window.minimize_window();
                    }
                },
                move |window, cx| quit_from_window(window, remember, cx),
                move |_, _| {
                    drop(RuntimeBridge::global().spawn_blocking(|| {
                        if let Err(err) = boot::set_close_behavior(CloseWindowBehavior::Minimize) {
                            boot::log_warn(&format!(
                                "[GpuiWindow] Lưu tùy chọn ẩn xuống khay thất bại: {err}"
                            ));
                        }
                    }));
                },
            );
        }
    }
}

fn open_or_focus_main_window(cx: &mut App) {
    if let Some(existing) = cx
        .try_global::<DesktopAppState>()
        .and_then(|s| s.main_window)
    {
        if existing
            .update(cx, |_, window, cx| {
                window.activate_window();
                cx.activate(true);
            })
            .is_ok()
        {
            return;
        }
        with_app_state(cx, |state| {
            state.main_window = None;
        });
    }

    let user_prefs = boot::user_window_preferences();
    let saved_window_state = boot::load_main_window_state();
    let durable_ui_prefs = boot::load_ui_preferences();
    let remember_bounds = user_prefs.remember_main_window_state;
    let initial_bounds = window_state::resolve_initial_window_bounds(
        saved_window_state.as_ref(),
        remember_bounds,
        cx,
    );

    let opened = cx.open_window(
        WindowOptions {
            window_bounds: Some(initial_bounds),
            titlebar: Some(TitlebarOptions {
                title: Some("AMD+ Native".into()),
                appears_transparent: true,
                traffic_light_position: None,
            }),
            ..Default::default()
        },
        move |window, cx| {
            window.set_window_title("AMD+ Native");
            let shell = cx.new(|cx| DesktopShell::new(&durable_ui_prefs, remember_bounds, window, cx));
            let win_handle = window.window_handle();
            with_app_state(cx, |state| {
                state.main_window = Some(win_handle);
            });

            let shell_for_event = shell.clone();
            cx.subscribe(&shell, move |_, event: &ShellEvent, cx| {
                if matches!(event, ShellEvent::CloseRequested) {
                    let shell_inner = shell_for_event.clone();
                    let _ = win_handle.update(cx, |_, window, cx| {
                        handle_close_request(&shell_inner, window, cx);
                    });
                }
            })
            .detach();

            let shell_for_os_close = shell.clone();
            window.on_window_should_close(cx, move |window, cx| {
                if cx
                    .try_global::<DesktopAppState>()
                    .is_some_and(|s| s.quitting.load(Ordering::Acquire))
                {
                    return true;
                }
                handle_close_request(&shell_for_os_close, window, cx);
                false
            });
            shell
        },
    );
    opened.detach_and_log_err(cx);
    cx.activate(true);
}

fn main() {
    let data_dir = boot::resolve_data_dir();
    let (tray_tx, tray_rx) = tray::create_command_channel();

    // 1. Single-instance riêng của GPUI (named mutex khác app Tauri).
    let _single_instance = match GpuiSingleInstance::acquire_or_notify(&data_dir, tray_tx.clone()) {
        Ok(SingleInstanceOutcome::Primary(guard)) => Some(guard),
        Ok(SingleInstanceOutcome::SecondaryNotified { signaled }) => {
            boot::log_info(&format!(
                "[GpuiSingleInstance] Đã có bản AMD+ Native đang chạy (signaled={signaled}), chuyển sang phiên bản hiện có"
            ));
            return;
        }
        Err(err) => {
            boot::log_warn(&format!(
                "[GpuiSingleInstance] Khởi tạo single-instance thất bại ({err}), tiếp tục kiểm tra InstanceLock"
            ));
            None
        }
    };

    // 2. Khóa 2 chiều Tauri <-> GPUI trên cùng thư mục dữ liệu.
    let _instance_lock = match InstanceLock::acquire(&data_dir, UiKind::Gpui) {
        Ok(lock) => lock,
        Err(InstanceLockError::AlreadyHeld { info }) => {
            let detail = match info {
                Some(holder) if holder.ui == UiKind::Tauri => TAURI_CONFLICT_MESSAGE.to_string(),
                Some(holder) => format!(
                    "{TAURI_CONFLICT_MESSAGE} (tiến trình {}, pid={})",
                    holder.ui, holder.pid
                ),
                None => TAURI_CONFLICT_MESSAGE.to_string(),
            };
            show_conflict_and_exit(detail);
        }
        Err(InstanceLockError::Io(err)) => {
            boot::log_warn(&format!(
                "[GpuiStartup] Không thể tạo tệp khóa dữ liệu ({err}), dừng khởi chạy"
            ));
            return;
        }
    };

    // 3. Khởi động bộ dịch vụ nền dùng chung qua `boot::start_background_services`.
    let (gpui_host, channels) = GpuiHost::new(data_dir);
    let host_ctx = boot::init_host(gpui_host.into_ctx());
    boot::start_background_services(host_ctx, BootOptions::for_gpui());
    boot::log_info(
        "[GpuiStartup] Đã khởi động bộ dịch vụ nền dùng chung qua boot::start_background_services",
    );

    let initial_prefs = boot::user_window_preferences();

    gpui_platform::application()
        .with_assets(Assets)
        .run(move |cx: &mut App| {
            Theme::init(cx, resolve_theme_mode(&initial_prefs.theme));
            amdpit_ui::init(cx);

            let tray_handle = if initial_prefs.show_tray_icon {
                match tray::install_tray(tray_tx.clone()) {
                    Ok(handle) => Some(handle),
                    Err(err) => {
                        boot::log_warn(&format!("[GpuiTray] {err}"));
                        None
                    }
                }
            } else {
                None
            };

            cx.set_global(DesktopAppState {
                _tray: tray_handle,
                main_window: None,
                quitting: Arc::new(AtomicBool::new(false)),
            });

            // Vòng nhận lệnh khay hệ thống & single-instance trên foreground executor.
            let tray_rx = tray_rx.clone();
            cx.spawn(async move |cx| {
                while let Ok(cmd) = tray_rx.recv().await {
                    cx.update(|cx| match cmd {
                        TrayCommand::Open => open_or_focus_main_window(cx),
                        TrayCommand::Quit => {
                            let handle = with_app_state(cx, |state| {
                                state.quitting.store(true, Ordering::SeqCst);
                                state.main_window.take()
                            })
                            .flatten();
                            if let Some(handle) = handle {
                                let _ = handle.update(cx, |_, window, _| {
                                    window.remove_window();
                                });
                            }
                            cx.quit();
                        }
                    });
                }
            })
            .detach();

            // Rút kênh lệnh UI từ backend về foreground executor.
            let cmd_rx = channels.commands.clone();
            cx.spawn(async move |cx| {
                while let Ok(command) = cmd_rx.recv().await {
                    cx.update(|cx| match command {
                        HostUiCommand::OpenUrl(url) => cx.open_url(&url),
                        HostUiCommand::WriteClipboardText(text) => {
                            cx.write_to_clipboard(ClipboardItem::new_string(text));
                        }
                        HostUiCommand::RequestExit(_) | HostUiCommand::RequestRestart => {
                            with_app_state(cx, |state| {
                                state.quitting.store(true, Ordering::SeqCst);
                            });
                            cx.quit();
                        }
                    });
                }
            })
            .detach();

            // Rút kênh BackendEvent trên foreground executor.
            let event_rx = channels.events.clone();
            cx.spawn(async move |_cx| {
                while let Ok(_event) = event_rx.recv().await {}
            })
            .detach();

            open_or_focus_main_window(cx);
        });
}
