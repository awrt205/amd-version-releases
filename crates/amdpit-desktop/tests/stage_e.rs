use std::collections::BTreeMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use amdpit_desktop::close_flow::{CloseDecision, decide_close_action, open_close_prompt};
use amdpit_desktop::shell::DesktopShell;
use amdpit_desktop::single_instance::{
    GpuiSingleInstance, SingleInstanceOutcome, mutex_name_for_data_dir,
};
use amdpit_desktop::tray::{
    MENU_ID_OPEN, MENU_ID_QUIT, TrayCommand, build_tray_rgba_icon, command_for_menu_id,
    create_command_channel,
};
use amdpit_host::RuntimeBridge;
use amdpit_tools_lib::boot::CloseWindowBehavior;
use amdpit_ui::{Theme, ThemeMode};
use gpui::TestAppContext;
use tray_icon::menu::MenuId;

#[gpui::test]
fn close_behavior_maps_all_variants_consistently() {
    assert_eq!(
        decide_close_action(&CloseWindowBehavior::Ask, true),
        CloseDecision::PromptUser
    );
    assert_eq!(
        decide_close_action(&CloseWindowBehavior::Ask, false),
        CloseDecision::PromptUser
    );
    assert_eq!(
        decide_close_action(&CloseWindowBehavior::Minimize, true),
        CloseDecision::HideToTray
    );
    assert_eq!(
        decide_close_action(&CloseWindowBehavior::Minimize, false),
        CloseDecision::MinimizeToTaskbar
    );
    assert_eq!(
        decide_close_action(&CloseWindowBehavior::Quit, true),
        CloseDecision::QuitApp
    );
    assert_eq!(
        decide_close_action(&CloseWindowBehavior::Quit, false),
        CloseDecision::QuitApp
    );
}

#[gpui::test]
fn close_ask_modal_uses_modal_host_prevents_duplicates_and_handles_escape(cx: &mut TestAppContext) {
    cx.update(|cx| {
        Theme::init(cx, ThemeMode::Light);
        amdpit_ui::init(cx);
    });
    let prefs = BTreeMap::new();
    let (shell, vcx) = cx.add_window_view(|window, cx| {
        window.activate_window();
        DesktopShell::new(&prefs, false, window, cx)
    });
    vcx.run_until_parked();

    let modal_host = shell.read_with(vcx, |s, _| s.modal_host().clone());
    let minimized = Arc::new(AtomicUsize::new(0));
    let quit = Arc::new(AtomicUsize::new(0));

    let min_cb = minimized.clone();
    let quit_cb = quit.clone();
    let opened = vcx.update(|_, cx| {
        open_close_prompt(
            &modal_host,
            cx,
            move |_, _| {
                min_cb.fetch_add(1, Ordering::SeqCst);
            },
            move |_, _| {
                quit_cb.fetch_add(1, Ordering::SeqCst);
            },
            |_, _| {},
        )
    });
    assert!(opened);
    vcx.run_until_parked();
    assert!(modal_host.read_with(vcx, |h, _| h.top().is_some()));

    // Gọi lần 2 khi modal đang mở không tạo modal trùng lặp.
    let duplicate = vcx.update(|_, cx| {
        open_close_prompt(&modal_host, cx, |_, _| {}, |_, _| {}, |_, _| {})
    });
    assert!(!duplicate);

    // Nhấn Escape đóng hộp thoại mà không kích hoạt minimize hay quit.
    vcx.simulate_keystrokes("escape");
    vcx.run_until_parked();
    assert!(modal_host.read_with(vcx, |h, _| h.top().is_none()));
    assert_eq!(minimized.load(Ordering::SeqCst), 0);
    assert_eq!(quit.load(Ordering::SeqCst), 0);
}

#[gpui::test]
fn tray_icon_and_menu_command_routing_work_without_app_borrow() {
    assert!(build_tray_rgba_icon().is_ok());
    assert_eq!(
        command_for_menu_id(&MenuId::new(MENU_ID_OPEN)),
        Some(TrayCommand::Open)
    );
    assert_eq!(
        command_for_menu_id(&MenuId::new(MENU_ID_QUIT)),
        Some(TrayCommand::Quit)
    );
    assert_eq!(command_for_menu_id(&MenuId::new("unknown")), None);

    let (tx, rx) = create_command_channel();
    tx.try_send(TrayCommand::Open).expect("send open");
    tx.try_send(TrayCommand::Quit).expect("send quit");
    assert_eq!(rx.try_recv().expect("recv open"), TrayCommand::Open);
    assert_eq!(rx.try_recv().expect("recv quit"), TrayCommand::Quit);
}

#[gpui::test]
fn gpui_single_instance_notifies_primary_and_releases_on_drop() {
    let dir = tempfile::tempdir().expect("tempdir");
    let mutex_a = mutex_name_for_data_dir(dir.path());
    assert!(mutex_a.starts_with("Local\\AmdpitNativeGpuiSingleInstance_"));

    let (tx1, rx1) = create_command_channel();
    let primary = match GpuiSingleInstance::acquire_or_notify(dir.path(), tx1)
        .expect("first acquire")
    {
        SingleInstanceOutcome::Primary(guard) => guard,
        other => panic!("expected Primary, got {other:?}"),
    };

    // Phiên bản thứ 2 trên cùng thư mục dữ liệu phải thấy mutex đang bị giữ và gửi TrayCommand::Open.
    let (tx2, _rx2) = create_command_channel();
    let outcome2 =
        GpuiSingleInstance::acquire_or_notify(dir.path(), tx2).expect("second acquire");
    match outcome2 {
        SingleInstanceOutcome::SecondaryNotified { signaled } => {
            assert!(signaled, "expected secondary to signal primary over loopback");
        }
        other => panic!("expected SecondaryNotified, got {other:?}"),
    }

    // Nhận tín hiệu TrayCommand::Open trên RuntimeBridge (không dùng std::thread::sleep).
    let received = RuntimeBridge::global().handle().block_on(async {
        tokio::time::timeout(Duration::from_secs(2), rx1.recv())
            .await
            .expect("timed out waiting for TrayCommand::Open")
            .expect("channel closed")
    });
    assert_eq!(received, TrayCommand::Open);

    // Thả guard -> giải phóng mutex và dọn tệp địa chỉ; lấy lại lần nữa phải thành Primary.
    drop(primary);
    assert!(!dir.path().join("gpui-activate.addr").exists());

    let (tx3, _rx3) = create_command_channel();
    let primary_again = GpuiSingleInstance::acquire_or_notify(dir.path(), tx3)
        .expect("reacquire after drop");
    assert!(matches!(primary_again, SingleInstanceOutcome::Primary(_)));
}
