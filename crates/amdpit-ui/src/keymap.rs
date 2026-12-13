//! Default keymap and actions shared across `amdpit-ui` interactive components.
//! Call [`init`] once during application startup.

use gpui::{App, KeyBinding, actions};

use crate::Tabs;

pub const VIRTUAL_TABLE_CONTEXT: &str = "AmdpitVirtualTable";
pub const SORTABLE_LIST_CONTEXT: &str = "AmdpitSortableList";
pub const SPLITTER_CONTEXT: &str = "AmdpitSplitter";

actions!(
    amdpit_ui,
    [
        TableMoveUp,
        TableMoveDown,
        TableExtendUp,
        TableExtendDown,
        TableHome,
        TableEnd,
        TableExtendHome,
        TableExtendEnd,
        TablePageUp,
        TablePageDown,
        TableExtendPageUp,
        TableExtendPageDown,
        TableSelectAll,
        TableActivate,
        ListMoveUp,
        ListMoveDown,
        ListReorderUp,
        ListReorderDown,
        ListHome,
        ListEnd,
        SplitterDecrement,
        SplitterIncrement,
        TogglePerfOverlay,
    ]
);

/// Register all default key bindings for `amdpit-ui` components (including `Tabs`).
pub fn init(cx: &mut App) {
    Tabs::init(cx);
    cx.bind_keys([
        // VirtualTable
        KeyBinding::new("up", TableMoveUp, Some(VIRTUAL_TABLE_CONTEXT)),
        KeyBinding::new("down", TableMoveDown, Some(VIRTUAL_TABLE_CONTEXT)),
        KeyBinding::new("shift-up", TableExtendUp, Some(VIRTUAL_TABLE_CONTEXT)),
        KeyBinding::new("shift-down", TableExtendDown, Some(VIRTUAL_TABLE_CONTEXT)),
        KeyBinding::new("home", TableHome, Some(VIRTUAL_TABLE_CONTEXT)),
        KeyBinding::new("end", TableEnd, Some(VIRTUAL_TABLE_CONTEXT)),
        KeyBinding::new("shift-home", TableExtendHome, Some(VIRTUAL_TABLE_CONTEXT)),
        KeyBinding::new("shift-end", TableExtendEnd, Some(VIRTUAL_TABLE_CONTEXT)),
        KeyBinding::new("pageup", TablePageUp, Some(VIRTUAL_TABLE_CONTEXT)),
        KeyBinding::new("pagedown", TablePageDown, Some(VIRTUAL_TABLE_CONTEXT)),
        KeyBinding::new(
            "shift-pageup",
            TableExtendPageUp,
            Some(VIRTUAL_TABLE_CONTEXT),
        ),
        KeyBinding::new(
            "shift-pagedown",
            TableExtendPageDown,
            Some(VIRTUAL_TABLE_CONTEXT),
        ),
        KeyBinding::new("cmd-a", TableSelectAll, Some(VIRTUAL_TABLE_CONTEXT)),
        KeyBinding::new("ctrl-a", TableSelectAll, Some(VIRTUAL_TABLE_CONTEXT)),
        KeyBinding::new("enter", TableActivate, Some(VIRTUAL_TABLE_CONTEXT)),
        // SortableList
        KeyBinding::new("up", ListMoveUp, Some(SORTABLE_LIST_CONTEXT)),
        KeyBinding::new("down", ListMoveDown, Some(SORTABLE_LIST_CONTEXT)),
        KeyBinding::new("alt-up", ListReorderUp, Some(SORTABLE_LIST_CONTEXT)),
        KeyBinding::new("alt-down", ListReorderDown, Some(SORTABLE_LIST_CONTEXT)),
        KeyBinding::new("home", ListHome, Some(SORTABLE_LIST_CONTEXT)),
        KeyBinding::new("end", ListEnd, Some(SORTABLE_LIST_CONTEXT)),
        // Splitter
        KeyBinding::new("left", SplitterDecrement, Some(SPLITTER_CONTEXT)),
        KeyBinding::new("up", SplitterDecrement, Some(SPLITTER_CONTEXT)),
        KeyBinding::new("right", SplitterIncrement, Some(SPLITTER_CONTEXT)),
        KeyBinding::new("down", SplitterIncrement, Some(SPLITTER_CONTEXT)),
        // Performance overlay
        KeyBinding::new("ctrl-alt-p", TogglePerfOverlay, None),
    ]);
}
