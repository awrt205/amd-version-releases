use std::borrow::Cow;

use gpui::{AssetSource, SharedString};

use crate::IconName;

/// Register with `application().with_assets(Assets)`. No filesystem access during render.
#[derive(Debug)]
pub struct Assets;

impl AssetSource for Assets {
    fn load(&self, path: &str) -> gpui::Result<Option<Cow<'static, [u8]>>> {
        Ok(IconName::ALL
            .binary_search_by(|icon| icon.path().cmp(path))
            .ok()
            .map(|index| Cow::Borrowed(IconName::ALL[index].bytes())))
    }

    fn list(&self, path: &str) -> gpui::Result<Vec<SharedString>> {
        Ok(IconName::ALL
            .iter()
            .map(IconName::path)
            .filter(|name| name.starts_with(path))
            .map(Into::into)
            .collect())
    }
}
