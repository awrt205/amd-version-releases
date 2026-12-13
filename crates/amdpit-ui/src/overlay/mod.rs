//! Mount hosts as siblings of the scrolling content at the root of each window.
mod modal;
mod popover;
mod select;
mod status;

pub use modal::{Modal, ModalAction, ModalHost, ModalId, confirm};
pub use popover::Popover;
pub use select::{MultiSelect, Select, SelectionChanged};
pub use status::{ProgressCancelled, ProgressHost, ToastHost, ToastKind};

use crate::{PerfMode, Theme};
use gpui::{Animation, AnimationExt, AnyElement, Div, ElementId, prelude::*};
use std::time::Duration;

/// Keep every layer readable even before GPUI delivers its first animation frame.
pub fn overlay_motion(theme: &Theme) -> bool {
    !theme.reduced_motion && theme.perf_mode == PerfMode::Full
}

fn appear(id: impl Into<ElementId>, layer: Div, theme: &Theme) -> AnyElement {
    if overlay_motion(theme) {
        layer
            .with_animation(
                id,
                Animation::new(Duration::from_millis(140)),
                |layer, delta| layer.opacity(0.8 + 0.2 * delta),
            )
            .into_any_element()
    } else {
        layer.into_any_element()
    }
}
