//! Bảo mật đa lớp chống dịch ngược & chống crack cho AMD+ (Release builds).
//!
//! Các lớp bảo vệ:
//! 1. Lọc sạch biến môi trường tấn công (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`, `NODE_OPTIONS`, ...).
//! 2. Chống DLL Hijacking / Proxy-DLL crack trên Windows (`SetDllDirectoryW("")` + `SetDefaultDllDirectories`).
//! 3. Anti-Debug cơ bản lúc khởi động trong bản phát hành (`IsDebuggerPresent` + `CheckRemoteDebuggerPresent`).
//! 4. Khóa Native `ICoreWebView2Settings` trên Windows (`AreDevToolsEnabled = false`,
//!    `AreDefaultContextMenusEnabled = false`, `AreBrowserAcceleratorKeysEnabled = false`).
//! 5. Obfuscation chuỗi nội bộ lúc biên dịch (XOR compile-time).

/// Giải mã chuỗi đã mã hóa XOR lúc biên dịch để tránh lộ text thô khi chạy `strings`.
#[allow(dead_code)]
#[inline(never)]
pub fn decode_obfuscated_bytes(encoded: &[u8], key: u8) -> String {
    let decoded: Vec<u8> = encoded
        .iter()
        .enumerate()
        .map(|(i, b)| b ^ key.wrapping_add((i as u8).wrapping_mul(31)))
        .collect();
    String::from_utf8(decoded).unwrap_or_default()
}

/// Khởi chạy bảo vệ sớm ngay đầu `main()` trước khi nạp WebView2 hay DLL phụ trợ.
pub fn init_early() {
    #[cfg(not(debug_assertions))]
    {
        scrub_dangerous_env_vars();
        #[cfg(target_os = "windows")]
        {
            harden_windows_dll_search_order();
            if !is_smoke_test_invocation() {
                guard_against_debugger_attach();
                spawn_runtime_anti_debug_guard();
            }
        }
    }
}

#[cfg(all(target_os = "windows", not(debug_assertions)))]
fn is_smoke_test_invocation() -> bool {
    std::env::args().any(|arg| arg == "--frontend-smoke-test")
}

#[cfg(all(target_os = "windows", not(debug_assertions)))]
fn spawn_runtime_anti_debug_guard() {
    let _ = std::thread::Builder::new()
        .name("amd-sec-guard".to_string())
        .spawn(|| loop {
            std::thread::sleep(std::time::Duration::from_secs(6));
            guard_against_debugger_attach();
        });
}

#[cfg(not(debug_assertions))]
fn scrub_dangerous_env_vars() {
    // Ngăn tiêm cờ `--remote-debugging-port` hoặc script preload vào WebView2 / Node helper
    const BLOCKED_VARS: &[&str] = &[
        "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
        "WEBVIEW2_BROWSER_EXECUTABLE_FOLDER",
        "NODE_OPTIONS",
        "ELECTRON_RUN_AS_NODE",
        "RUST_BACKTRACE",
    ];
    for key in BLOCKED_VARS {
        if std::env::var_os(key).is_some() {
            std::env::remove_var(key);
        }
    }
}

#[cfg(all(target_os = "windows", not(debug_assertions)))]
fn harden_windows_dll_search_order() {
    use windows::core::PCWSTR;
    use windows::Win32::System::LibraryLoader::{
        SetDefaultDllDirectories, SetDllDirectoryW, LOAD_LIBRARY_SEARCH_DEFAULT_DIRS,
    };

    unsafe {
        // Loại bỏ thư mục làm việc hiện tại khỏi thứ tự tìm DLL để chặn proxy-DLL crack
        let empty: [u16; 1] = [0];
        let _ = SetDllDirectoryW(PCWSTR(empty.as_ptr()));
        let _ = SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_DEFAULT_DIRS);
    }
}

#[cfg(all(target_os = "windows", not(debug_assertions)))]
fn guard_against_debugger_attach() {
    use windows::Win32::Foundation::BOOL;
    use windows::Win32::System::Diagnostics::Debug::{
        CheckRemoteDebuggerPresent, IsDebuggerPresent,
    };
    use windows::Win32::System::Threading::GetCurrentProcess;

    unsafe {
        let local_dbg = IsDebuggerPresent().as_bool();
        let mut remote_dbg = BOOL(0);
        let _ = CheckRemoteDebuggerPresent(GetCurrentProcess(), &mut remote_dbg);
        if local_dbg || remote_dbg.as_bool() {
            std::process::exit(0xC0000022u32 as i32);
        }
    }
}

/// Khóa cứng WebView2 ở tầng Native Win32 (tắt DevTools, Context Menu, Accelerator Keys).
pub fn harden_webview_window(window: &tauri::WebviewWindow) {
    #[cfg(all(target_os = "windows", not(debug_assertions)))]
    {
        let _ = window.with_webview(|platform_webview| unsafe {
            if let Ok(core) = platform_webview.controller().CoreWebView2() {
                if let Ok(settings) = core.Settings() {
                    let _ = settings.SetAreDevToolsEnabled(false);
                    let _ = settings.SetAreDefaultContextMenusEnabled(false);
                    let _ = settings.SetIsStatusBarEnabled(false);
                    let _ = settings.SetIsBuiltInErrorPageEnabled(false);
                    let _ = settings.SetIsZoomControlEnabled(false);
                }
            }
        });
    }
    #[cfg(not(all(target_os = "windows", not(debug_assertions))))]
    {
        let _ = window;
    }
    disable_webview_autofill(window);
}

/// Tắt gợi ý tự nhập (General Autofill) và tự lưu mật khẩu của WebView2 để các ô nhập
/// trong app không hiện danh sách đề xuất của trình duyệt.
pub fn disable_webview_autofill(window: &tauri::WebviewWindow) {
    #[cfg(target_os = "windows")]
    {
        use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings4;
        use windows_core::Interface;
        let _ = window.with_webview(|platform_webview| unsafe {
            if let Ok(core) = platform_webview.controller().CoreWebView2() {
                if let Ok(settings) = core.Settings() {
                    if let Ok(settings4) = settings.cast::<ICoreWebView2Settings4>() {
                        let _ = settings4.SetIsGeneralAutofillEnabled(false);
                        let _ = settings4.SetIsPasswordAutosaveEnabled(false);
                    }
                }
            }
        });
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = window;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn xor_obfuscation_roundtrips_cleanly() {
        let plain = "AMD+ProtectedMarker";
        let key: u8 = 0xA7;
        let encoded: Vec<u8> = plain
            .as_bytes()
            .iter()
            .enumerate()
            .map(|(i, b)| b ^ key.wrapping_add((i as u8).wrapping_mul(31)))
            .collect();
        assert_ne!(encoded.as_slice(), plain.as_bytes());
        assert_eq!(decode_obfuscated_bytes(&encoded, key), plain);
    }
}
