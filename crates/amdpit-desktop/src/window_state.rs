//! Lưu và khôi phục vị trí/kích thước cửa sổ chính bằng đúng định dạng `main_window_state.json`
//! của `src-tauri/src/modules/main_window_state.rs`.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use amdpit_tools_lib::boot::{
    self, MainWindowState,
};
use gpui::{App, Bounds, Pixels, Window, WindowBounds, point, px, size};

pub const DEFAULT_WIDTH: f64 = 1280.0;
pub const DEFAULT_HEIGHT: f64 = 800.0;
const MIN_WIDTH: f64 = 900.0;
const MIN_HEIGHT: f64 = 600.0;
const MIN_VISIBLE_WIDTH: f64 = 64.0;
const MIN_VISIBLE_HEIGHT: f64 = 48.0;
const SAVE_DEBOUNCE: Duration = Duration::from_millis(250);

static LAST_SAVE_AT: Mutex<Option<Instant>> = Mutex::new(None);

fn clamp_size(width: f64, height: f64) -> (f64, f64) {
    let w = if width.is_finite() && width > 0.0 {
        width.max(MIN_WIDTH)
    } else {
        DEFAULT_WIDTH
    };
    let h = if height.is_finite() && height > 0.0 {
        height.max(MIN_HEIGHT)
    } else {
        DEFAULT_HEIGHT
    };
    (w, h)
}

fn has_visible_overlap(win: Bounds<Pixels>, display: Bounds<Pixels>) -> bool {
    let win_right = f64::from(f32::from(win.origin.x)) + f64::from(f32::from(win.size.width));
    let win_bottom = f64::from(f32::from(win.origin.y)) + f64::from(f32::from(win.size.height));
    let disp_left = f64::from(f32::from(display.origin.x));
    let disp_top = f64::from(f32::from(display.origin.y));
    let disp_right = disp_left + f64::from(f32::from(display.size.width));
    let disp_bottom = disp_top + f64::from(f32::from(display.size.height));

    let overlap_w = win_right.min(disp_right) - f64::from(f32::from(win.origin.x)).max(disp_left);
    let overlap_h = win_bottom.min(disp_bottom) - f64::from(f32::from(win.origin.y)).max(disp_top);
    overlap_w >= MIN_VISIBLE_WIDTH && overlap_h >= MIN_VISIBLE_HEIGHT
}

/// Chuyển `MainWindowState` đã lưu thành `WindowBounds` cho GPUI, kiểm tra giao nhau với màn hình hiện có.
pub fn resolve_initial_window_bounds(
    saved: Option<&MainWindowState>,
    remember: bool,
    cx: &App,
) -> WindowBounds {
    let default_bounds = Bounds::centered(
        None,
        size(px(DEFAULT_WIDTH as f32), px(DEFAULT_HEIGHT as f32)),
        cx,
    );
    if !remember {
        return WindowBounds::Windowed(default_bounds);
    }
    let Some(state) = saved else {
        return WindowBounds::Windowed(default_bounds);
    };
    let (w, h) = clamp_size(state.width, state.height);
    let win_size = size(px(w as f32), px(h as f32));
    let bounds = if let (Some(x), Some(y)) = (state.x, state.y)
        && x.is_finite()
        && y.is_finite()
    {
        let candidate = Bounds::new(point(px(x as f32), px(y as f32)), win_size);
        let visible = cx
            .displays()
            .into_iter()
            .any(|display| has_visible_overlap(candidate, display.bounds()));
        if visible {
            candidate
        } else {
            Bounds::centered(None, win_size, cx)
        }
    } else {
        Bounds::centered(None, win_size, cx)
    };

    if state.maximized {
        WindowBounds::Maximized(bounds)
    } else {
        WindowBounds::Windowed(bounds)
    }
}

/// Thu thập `MainWindowState` từ cửa sổ GPUI hiện tại (giữ nguyên chuẩn trường camelCase).
pub fn capture_from_window(window: &Window) -> MainWindowState {
    if window.is_maximized() {
        let mut prev = boot::load_main_window_state().unwrap_or_default();
        prev.maximized = true;
        return prev;
    }
    let b = window.window_bounds().get_bounds();
    let (width, height) = clamp_size(
        f64::from(f32::from(b.size.width)),
        f64::from(f32::from(b.size.height)),
    );
    MainWindowState {
        width,
        height,
        x: Some(f64::from(f32::from(b.origin.x))),
        y: Some(f64::from(f32::from(b.origin.y))),
        maximized: false,
    }
}

/// Lưu trạng thái cửa sổ chính ngay lập tức (chạy I/O trên `spawn_blocking` để không chặn UI).
pub fn save_window_state_async(state: MainWindowState) {
    drop(amdpit_host::RuntimeBridge::global().spawn_blocking(move || {
        if let Err(err) = boot::save_main_window_state(&state) {
            boot::log_warn(&format!("[GpuiWindow] Lưu trạng thái cửa sổ chính thất bại: {err}"));
        }
    }));
}

/// Lưu trạng thái cửa sổ chính có debounce 250 ms cho sự kiện resize/di chuyển liên tục.
pub fn capture_and_save_debounced(window: &Window, remember: bool) {
    if !remember {
        return;
    }
    let should_save = match LAST_SAVE_AT.lock() {
        Ok(mut last) => {
            let now = Instant::now();
            if last.is_some_and(|prev| now.duration_since(prev) < SAVE_DEBOUNCE) {
                false
            } else {
                *last = Some(now);
                true
            }
        }
        Err(_) => true,
    };
    if should_save {
        save_window_state_async(capture_from_window(window));
    }
}
