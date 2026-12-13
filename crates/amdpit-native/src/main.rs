#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod protocol;
mod state;
mod view;

use std::io::BufRead;

use gpui::{
    App, Bounds, WindowBackgroundAppearance, WindowBounds, WindowKind, WindowOptions, prelude::*,
    px, size,
};
use gpui_platform::application;

use crate::protocol::{HostToNative, NativeToHost};
use crate::state::{FloatingCardModel, write_ipc_line};

const CARD_WIDTH: f32 = 260.0;
const CARD_HEIGHT: f32 = 310.0;

fn main() {
    application().run(|cx: &mut App| {
        let (tx, rx) = async_channel::unbounded::<HostToNative>();

        // Read newline-delimited JSON commands from host stdin on GPUI's background executor.
        // Exiting cleanly when the pipe closes guarantees zero orphan processes.
        cx.background_spawn(async move {
            let stdin = std::io::stdin();
            let locked = stdin.lock();
            for line in locked.lines() {
                let Ok(raw) = line else {
                    break;
                };
                let trimmed = raw.trim();
                if trimmed.is_empty() {
                    continue;
                }
                if let Ok(msg) = serde_json::from_str::<HostToNative>(trimmed) {
                    let is_shutdown = matches!(msg, HostToNative::Shutdown);
                    if tx.send_blocking(msg).is_err() || is_shutdown {
                        break;
                    }
                }
            }
            let _ = tx.send_blocking(HostToNative::Shutdown);
        })
        .detach();

        let bounds = Bounds::centered(None, size(px(CARD_WIDTH), px(CARD_HEIGHT)), cx);
        let options = WindowOptions {
            window_bounds: Some(WindowBounds::Windowed(bounds)),
            titlebar: None,
            kind: WindowKind::PopUp,
            window_background: WindowBackgroundAppearance::Transparent,
            is_movable: true,
            is_resizable: true,
            ..Default::default()
        };

        cx.open_window(options, |_window, cx| {
            let entity = cx.new(|cx| FloatingCardModel::new(rx, cx));
            write_ipc_line(&NativeToHost::Ready {
                pid: std::process::id(),
                version: env!("CARGO_PKG_VERSION").to_string(),
            });
            entity
        })
        .detach_and_log_err(cx);
    });
}
