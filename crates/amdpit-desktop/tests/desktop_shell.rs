use std::collections::{BTreeMap, HashSet};

use amdpit_desktop::gpui_host::{GpuiHost, HostUiCommand};
use amdpit_desktop::i18n;
use amdpit_desktop::router::{Page, ResolvedSideNav};
use amdpit_desktop::shell::DesktopShell;
use amdpit_desktop::window_state::resolve_initial_window_bounds;
use amdpit_host::{BackendEvent, EventTarget, Host, UiKind};
use amdpit_tools_lib::boot::MainWindowState;
use amdpit_ui::{Theme, ThemeMode};
use gpui::{Modifiers, TestAppContext, WindowBounds, px};

fn init_desktop_ui(cx: &mut TestAppContext) {
    cx.update(|cx| {
        Theme::init(cx, ThemeMode::Light);
        amdpit_ui::init(cx);
    });
}

#[gpui::test]
fn router_contains_all_48_unique_pages_and_switches_cleanly(cx: &mut TestAppContext) {
    assert_eq!(Page::ALL.len(), 48);
    let unique_ids: HashSet<&str> = Page::ALL.iter().map(|p| p.id()).collect();
    assert_eq!(unique_ids.len(), 48);
    for page in Page::ALL {
        assert_eq!(Page::from_id(page.id()), Some(page));
        assert!(!page.label().trim().is_empty(), "empty label for {page:?}");
    }

    init_desktop_ui(cx);
    let prefs = BTreeMap::new();
    let (shell, cx) = cx.add_window_view(|window, cx| {
        window.activate_window();
        DesktopShell::new(&prefs, false, window, cx)
    });
    cx.run_until_parked();

    // Chuyển lần lượt qua đủ toàn bộ 48 trang, xác nhận không panic và nội dung luôn dựng được.
    for page in Page::ALL {
        shell.update(cx, |view, cx| view.navigate(page, cx));
        cx.run_until_parked();
        assert_eq!(shell.read_with(cx, |v, _| v.active_page()), page);
        assert!(cx.debug_bounds("desktop-placeholder-message").is_some());
    }

    // Kiểm tra bấm trực tiếp trên thanh SideNav để chuyển trang.
    let settings_bounds = cx
        .debug_bounds("nav-settings")
        .expect("nav-settings must be visible");
    cx.simulate_click(settings_bounds.center(), Modifiers::none());
    cx.run_until_parked();
    assert_eq!(shell.read_with(cx, |v, _| v.active_page()), Page::Settings);
}

#[gpui::test]
fn sidenav_reads_order_hidden_and_active_page_from_durable_preferences() {
    let mut prefs = BTreeMap::new();
    prefs.insert(
        "agtools.platform_layout.v1".to_string(),
        r#"{"orderedPlatformIds":["cursor","codex","claude_manager"],"hiddenPlatformIds":["grok","muse"]}"#
            .to_string(),
    );
    prefs.insert("agtools.active_page".to_string(), "codex".to_string());

    let nav = ResolvedSideNav::from_preferences(&prefs);
    assert_eq!(nav.initial_page, Page::Codex);
    assert!(nav.hidden_pages.contains(&Page::Grok));
    assert!(nav.hidden_pages.contains(&Page::Muse));
    assert!(!nav.items.contains(&Page::Grok));
    assert!(!nav.items.contains(&Page::Muse));

    let pos_cursor = nav
        .items
        .iter()
        .position(|&p| p == Page::Cursor)
        .expect("cursor present");
    let pos_codex = nav
        .items
        .iter()
        .position(|&p| p == Page::Codex)
        .expect("codex present");
    let pos_claude = nav
        .items
        .iter()
        .position(|&p| p == Page::Claude)
        .expect("claude present");
    assert!(pos_cursor < pos_codex && pos_codex < pos_claude);
}

#[gpui::test]
fn i18n_loads_all_keys_and_interpolates_variables() {
    assert!(i18n::key_count() > 2000);
    assert!(i18n::contains_key("common.appName"));
    assert!(i18n::contains_key("nav.dashboard"));
    assert_eq!(i18n::t("common.activeFilters", &[("count", "7")]), "Bộ lọc · 7");
    assert_eq!(
        i18n::t("common.shared.quota.leftPercent", &[("value", "85")]),
        "Còn 85%"
    );
}

#[gpui::test]
fn window_state_restores_and_clamps_bounds(cx: &mut TestAppContext) {
    let saved = MainWindowState {
        width: 500.0,
        height: 400.0,
        x: Some(999_999.0),
        y: Some(999_999.0),
        maximized: true,
    };
    let resolved = cx.update(|cx| resolve_initial_window_bounds(Some(&saved), true, cx));
    match resolved {
        WindowBounds::Maximized(bounds) => {
            // Kích thước tối thiểu được kẹp về 900×600 giống main_window_state.rs.
            assert_eq!(bounds.size.width, px(900.));
            assert_eq!(bounds.size.height, px(600.));
        }
        other => panic!("expected Maximized bounds, got {other:?}"),
    }

    let default_bounds = cx.update(|cx| resolve_initial_window_bounds(Some(&saved), false, cx));
    match default_bounds {
        WindowBounds::Windowed(bounds) => {
            assert_eq!(bounds.size.width, px(1280.));
            assert_eq!(bounds.size.height, px(800.));
        }
        other => panic!("expected default 1280x800 Windowed bounds, got {other:?}"),
    }
}

#[gpui::test]
fn gpui_host_forwards_events_and_commands_via_async_channel() {
    let temp = tempfile::tempdir().expect("tempdir");
    let (host, channels) = GpuiHost::new(temp.path().to_path_buf());
    assert_eq!(host.ui_kind(), UiKind::Gpui);
    assert_eq!(host.data_dir(), temp.path());

    host.emit(BackendEvent {
        name: "accounts:changed".into(),
        payload: serde_json::json!({"ok": true}),
        target: EventTarget::All,
    });
    host.open_url("https://example.com").expect("open_url");
    host.write_clipboard_text("hello".into()).expect("clipboard");
    host.request_exit(0);

    let ev = channels.events.try_recv().expect("event received");
    assert_eq!(ev.name.as_str(), "accounts:changed");
    assert_eq!(
        channels.commands.try_recv().expect("cmd 1"),
        HostUiCommand::OpenUrl("https://example.com".into())
    );
    assert_eq!(
        channels.commands.try_recv().expect("cmd 2"),
        HostUiCommand::WriteClipboardText("hello".into())
    );
    assert_eq!(
        channels.commands.try_recv().expect("cmd 3"),
        HostUiCommand::RequestExit(0)
    );
}

#[gpui::test]
fn router_navigation_does_not_leak_shell_entities(cx: &mut TestAppContext) {
    init_desktop_ui(cx);
    let prefs = BTreeMap::new();
    let (shell, vcx) = cx.add_window_view(|window, cx| {
        window.activate_window();
        DesktopShell::new(&prefs, false, window, cx)
    });
    for page in Page::ALL {
        shell.update(vcx, |view, cx| view.navigate(page, cx));
        vcx.run_until_parked();
    }
    let (weak_shell, weak_modal, weak_toast) = shell.read_with(vcx, |view, _| {
        (
            shell.downgrade(),
            view.modal_host().downgrade(),
            view.toast_host().downgrade(),
        )
    });
    drop(shell);
    vcx.update(|window, _| window.remove_window());
    vcx.run_until_parked();
    assert!(weak_shell.upgrade().is_none(), "DesktopShell leaked after window close");
    assert!(weak_modal.upgrade().is_none(), "ModalHost leaked after window close");
    assert!(weak_toast.upgrade().is_none(), "ToastHost leaked after window close");
}
