use gpui::{AssetSource, SharedString};
use std::borrow::Cow;

#[derive(Clone, Copy, Debug)]
pub enum Icon {
    X,
    Check,
    RefreshCw,
    Settings,
    Copy,
}

impl Icon {
    const ALL: [Self; 5] = [
        Self::X,
        Self::Check,
        Self::RefreshCw,
        Self::Settings,
        Self::Copy,
    ];

    pub fn path(self) -> &'static str {
        match self {
            Self::X => "icons/x.svg",
            Self::Check => "icons/check.svg",
            Self::RefreshCw => "icons/refresh-cw.svg",
            Self::Settings => "icons/settings.svg",
            Self::Copy => "icons/copy.svg",
        }
    }

    fn bytes(self) -> &'static [u8] {
        match self {
            Self::X => include_bytes!("../assets/icons/x.svg"),
            Self::Check => include_bytes!("../assets/icons/check.svg"),
            Self::RefreshCw => include_bytes!("../assets/icons/refresh-cw.svg"),
            Self::Settings => include_bytes!("../assets/icons/settings.svg"),
            Self::Copy => include_bytes!("../assets/icons/copy.svg"),
        }
    }
}

/// Register with `application().with_assets(Assets)`. No filesystem access during render.
#[derive(Debug)]
pub struct Assets;

impl AssetSource for Assets {
    fn load(&self, path: &str) -> gpui::Result<Option<Cow<'static, [u8]>>> {
        Ok(Icon::ALL
            .into_iter()
            .find(|icon| icon.path() == path)
            .map(|icon| Cow::Borrowed(icon.bytes())))
    }

    fn list(&self, path: &str) -> gpui::Result<Vec<SharedString>> {
        Ok(Icon::ALL
            .into_iter()
            .map(Icon::path)
            .filter(|name| name.starts_with(path))
            .map(Into::into)
            .collect())
    }
}
