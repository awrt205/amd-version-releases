//! Default CSS tokens, before the optional theme-color packs. Dimensions are CSS px.
//!
//! | Source in src/styles | Theme field or constant |
//! | --- | --- |
//! | base.css --bg-primary/secondary/tertiary/card/hover | bg_primary/secondary/tertiary/card/hover |
//! | --text-primary/secondary/muted, --border | text_primary/secondary/muted, border |
//! | --primary, --primary-hover, --accent | primary, primary_hover, accent |
//! | --success/warning/danger, --text-info | success/warning/danger, info |
//! | --text-positive/caution/negative | text_positive/caution/negative |
//! | --radius-sm/md/lg/xl/full | RADIUS_SM/MD/LG/XL/FULL |
//! | --font-sans, --font-mono | font_sans, font_mono (ordered fallback families) |
//! | layout.css --side-nav-shell-padding-x, --side-nav-classic-main-gap | SPACE_MD, SPACE_XL |
//! | layout.css nav item/sub-item text at scale 1 | TEXT_MD, TEXT_SM |
//! | components.css .btn gap, padding-x / layout.css 12px labels | SPACE_SM, SPACE_LG / TEXT_XS |
//! | icon-colors.css --icon-c-success/action/edit | icon_success/action/edit |
//! | plan-badge-tokens.css --plan-pro-bg/color/border | primary_gradient(), pro_color, pro_border |
//! | --plan-free-bg/color/border | free_bg, text_secondary, free_border |
//!
//! There is no --info token. The information foreground comes from --text-info.
//! --gradient-primary and --plan-pro-bg have the same fixed stops in both modes.

use gpui::{
    App, Background, Font, FontFallbacks, Global, Hsla, Pixels, font, linear_color_stop,
    linear_gradient, px, rgb, white,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ThemeMode {
    Dark,
    Light,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PerfMode {
    Optimized,
    Full,
}

#[derive(Debug)]
pub struct Theme {
    pub mode: ThemeMode,
    pub perf_mode: PerfMode,
    pub reduced_motion: bool,
    pub bg_primary: Hsla,
    pub bg_secondary: Hsla,
    pub bg_tertiary: Hsla,
    pub bg_card: Hsla,
    pub bg_hover: Hsla,
    pub text_primary: Hsla,
    pub text_secondary: Hsla,
    pub text_muted: Hsla,
    pub border: Hsla,
    pub primary: Hsla,
    pub primary_hover: Hsla,
    pub accent: Hsla,
    pub success: Hsla,
    pub warning: Hsla,
    pub danger: Hsla,
    pub info: Hsla,
    pub text_positive: Hsla,
    pub text_caution: Hsla,
    pub text_negative: Hsla,
    pub icon_success: Hsla,
    pub icon_action: Hsla,
    pub icon_edit: Hsla,
    pub free_bg: Hsla,
    pub free_border: Hsla,
    pub pro_color: Hsla,
    pub pro_border: Hsla,
    pub font_sans: Font,
    pub font_mono: Font,
}

impl Global for Theme {}

fn stack(first: &'static str, rest: &[&str]) -> Font {
    Font {
        fallbacks: Some(FontFallbacks::from_fonts(
            rest.iter().map(|name| name.to_string()).collect(),
        )),
        ..font(first)
    }
}

impl Theme {
    pub const RADIUS_SM: Pixels = px(8.);
    pub const RADIUS_MD: Pixels = px(12.);
    pub const RADIUS_LG: Pixels = px(18.);
    pub const RADIUS_XL: Pixels = px(24.);
    pub const RADIUS_FULL: Pixels = px(9999.);
    pub const SPACE_SM: Pixels = px(8.);
    pub const SPACE_MD: Pixels = px(12.);
    pub const SPACE_LG: Pixels = px(16.);
    pub const SPACE_XL: Pixels = px(24.);
    pub const TEXT_XS: Pixels = px(12.);
    pub const TEXT_SM: Pixels = px(13.);
    pub const TEXT_MD: Pixels = px(14.);

    pub fn light() -> Self {
        Self {
            mode: ThemeMode::Light,
            perf_mode: PerfMode::Optimized,
            reduced_motion: false,
            bg_primary: rgb(0xf6f5f2).into(),
            bg_secondary: white(),
            bg_tertiary: rgb(0xeef2f7).into(),
            bg_card: white().opacity(0.75),
            bg_hover: rgb(0x0f172a).opacity(0.06).into(),
            text_primary: rgb(0x0f172a).into(),
            text_secondary: rgb(0x475569).into(),
            text_muted: rgb(0x94a3b8).into(),
            border: rgb(0x0f172a).opacity(0.12).into(),
            primary: rgb(0x1d4ed8).into(),
            primary_hover: rgb(0x1e40af).into(),
            accent: rgb(0x0ea5a5).into(),
            success: rgb(0x22c55e).into(),
            warning: rgb(0xf59e0b).into(),
            danger: rgb(0xef4444).into(),
            info: rgb(0x1e40af).into(),
            text_positive: rgb(0x166534).into(),
            text_caution: rgb(0x92400e).into(),
            text_negative: rgb(0x991b1b).into(),
            icon_success: rgb(0x10b981).into(),
            icon_action: rgb(0x3b82f6).into(),
            icon_edit: rgb(0x6366f1).into(),
            free_bg: rgb(0x94a3b8).opacity(0.2).into(),
            free_border: rgb(0x94a3b8).opacity(0.35).into(),
            pro_color: white(),
            pro_border: white().opacity(0.25),
            font_sans: stack("Inter", &["Segoe UI", "sans-serif"]),
            font_mono: stack(
                "JetBrains Mono",
                &[
                    "Cascadia Code",
                    "Cascadia Mono",
                    "SFMono-Regular",
                    "Consolas",
                    "DejaVu Sans Mono",
                    "monospace",
                ],
            ),
        }
    }

    pub fn dark() -> Self {
        Self {
            mode: ThemeMode::Dark,
            bg_primary: rgb(0x0f172a).into(),
            bg_secondary: rgb(0x1e293b).into(),
            bg_tertiary: rgb(0x334155).into(),
            bg_card: rgb(0x1e293b).opacity(0.85).into(),
            bg_hover: white().opacity(0.08),
            text_primary: rgb(0xf1f5f9).into(),
            text_secondary: rgb(0x94a3b8).into(),
            text_muted: rgb(0x64748b).into(),
            border: white().opacity(0.12),
            primary: rgb(0x3b82f6).into(),
            primary_hover: rgb(0x2563eb).into(),
            accent: rgb(0x14b8a6).into(),
            info: rgb(0xbfdbfe).into(),
            text_positive: rgb(0x86efac).into(),
            text_caution: rgb(0xfcd34d).into(),
            text_negative: rgb(0xfca5a5).into(),
            icon_success: rgb(0x34d399).into(),
            icon_action: rgb(0x60a5fa).into(),
            icon_edit: rgb(0x818cf8).into(),
            ..Self::light()
        }
    }

    pub fn primary_gradient() -> Background {
        linear_gradient(
            135.,
            linear_color_stop(rgb(0x1d4ed8), 0.),
            linear_color_stop(rgb(0x0ea5a5), 1.),
        )
    }

    /// Call before opening the first window and again when switching palettes.
    pub fn init(cx: &mut App, mode: ThemeMode) {
        let current = cx.try_global::<Self>();
        if current.is_some_and(|theme| theme.mode == mode) {
            return;
        }
        let mut next = match mode {
            ThemeMode::Light => Self::light(),
            ThemeMode::Dark => Self::dark(),
        };
        if let Some(current) = current {
            next.reduced_motion = current.reduced_motion;
            next.perf_mode = current.perf_mode;
        }
        cx.set_global(next);
        cx.refresh_windows();
    }
}
