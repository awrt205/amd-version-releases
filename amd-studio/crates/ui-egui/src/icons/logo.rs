//! AMD+ Studio's logo: the AMD+ icon (`packaging/icons/amdstudio.png`, the
//! same 256 px picture as the window's icon), drawn as a texture. It keeps
//! its own colors whatever the theme says.
//!
//! AMDPIT-PATCH: replaces the original program's vector logo.

use crate::egui::{self, Color32, Painter, Rect, TextureHandle, TextureOptions, pos2, vec2};

/// Under this many pixels across, nothing is drawn.
const LEAST_PIXELS: f32 = 4.0;

/// The logo's picture, read once.
const PNG: &[u8] = include_bytes!("../../../../packaging/icons/amdstudio.png");

/// The logo's texture for this context, loaded the first time it is drawn
/// (kept in the context's memory, so each context has its own).
fn texture(ctx: &egui::Context) -> Option<TextureHandle> {
    let id = egui::Id::new("amd-studio-logo-texture");
    if let Some(t) = ctx.data(|d| d.get_temp::<TextureHandle>(id)) {
        return Some(t);
    }
    let png = amds_png::decode(PNG).ok()?;
    let image = egui::ColorImage::from_rgba_unmultiplied(
        [png.width as usize, png.height as usize],
        &png.to_rgba8(),
    );
    let t = ctx.load_texture("amd-studio-logo", image, TextureOptions::LINEAR);
    ctx.data_mut(|d| d.insert_temp(id, t.clone()));
    Some(t)
}

/// Draws the logo inside `rect` (the square that fits it, centered), in its
/// own colors and on no background.
pub fn paint(painter: &Painter, rect: Rect) {
    let s = rect.width().min(rect.height());
    let ppp = painter.ctx().pixels_per_point();
    if !(s * ppp).is_finite() || s * ppp < LEAST_PIXELS {
        return;
    }
    let Some(t) = texture(painter.ctx()) else {
        return;
    };
    let square = Rect::from_center_size(rect.center(), vec2(s, s));
    painter.image(
        t.id(),
        square,
        Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)),
        Color32::WHITE,
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The picture is a readable PNG, square.
    #[test]
    fn the_logo_picture_reads() {
        let png = amds_png::decode(PNG).expect("the logo's PNG");
        assert_eq!(png.width, png.height);
        assert!(png.width >= 64);
    }

    /// Something is drawn where there is room, nothing where there is none.
    #[test]
    fn the_logo_paints_only_where_there_is_room() {
        use crate::egui::{Context, RawInput};
        let ctx = Context::default();
        for size in [2.0, 26.0, 200.0] {
            let rect = Rect::from_min_size(pos2(10.0, 10.0), vec2(size, size));
            let mut out = ctx.run_ui(RawInput::default(), |ui| paint(ui.painter(), rect));
            out.textures_delta.clear();
            assert_eq!(out.shapes.is_empty(), size < LEAST_PIXELS, "{size} px");
        }
    }
}
