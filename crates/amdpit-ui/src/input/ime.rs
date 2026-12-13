use std::ops::Range;

use gpui::{Bounds, Context, EntityInputHandler, Pixels, Point, UTF16Selection, Window};
use unicode_segmentation::UnicodeSegmentation;

use super::{TextInput, TextInputEvent};

fn byte_offset(text: &str, utf16: usize) -> usize {
    let mut units = 0;
    for (offset, ch) in text.char_indices() {
        units += ch.len_utf16();
        if units > utf16 {
            return offset;
        }
    }
    text.len()
}

fn byte_range(text: &str, range: Range<usize>) -> Range<usize> {
    let start = byte_offset(text, range.start);
    start..byte_offset(text, range.end).max(start)
}

impl TextInput {
    fn utf16(&self, offset: usize) -> usize {
        self.text[..offset].encode_utf16().count()
    }

    fn native_range(&self, range: Range<usize>) -> Range<usize> {
        self.utf16(range.start)..self.utf16(range.end)
    }

    fn replacement_range(&self, native: Option<Range<usize>>) -> Range<usize> {
        native
            .map(|range| byte_range(&self.text, range))
            .or_else(|| self.marked.clone())
            .unwrap_or_else(|| self.selection())
    }

    fn commit(&mut self, cx: &mut Context<'_, Self>) {
        if self.committed != self.text && !self.invalid_number() {
            self.committed = self.text.clone();
            cx.emit(TextInputEvent::Changed(self.text.clone()));
        }
    }

    // A marked selection is relative to the inserted string, in UTF-16.
    // Ordinary edits and IME commits replace the entire marked range, even if
    // the composition cursor is currently inside it.
    pub(super) fn replace(
        &mut self,
        range: Range<usize>,
        value: &str,
        composition: Option<Range<usize>>,
        window: &mut Window,
        cx: &mut Context<'_, Self>,
    ) {
        if self.disabled {
            return;
        }
        let normalized;
        let value = if value.contains(['\n', '\r']) {
            normalized = if self.multiline {
                value.replace("\r\n", "\n").replace('\r', "\n")
            } else {
                value.replace("\r\n", " ").replace(['\r', '\n'], " ")
            };
            normalized.as_str()
        } else {
            value
        };

        let mut next = self.text[..range.start].to_owned();
        next.push_str(value);
        if let Some(limit) = self.max_len {
            // Count the joined prefix, so a new combining mark can finish the
            // last allowed grapheme without dropping the suffix of the field.
            let available = limit.saturating_sub(self.text[range.end..].graphemes(true).count());
            if let Some((end, _)) = next.grapheme_indices(true).nth(available) {
                next.truncate(end.max(range.start));
            }
        }
        let end = next.len();
        let inserted = &next[range.start..];
        let selection = composition
            .as_ref()
            .map(|relative| {
                let range_in_insert = byte_range(inserted, relative.clone());
                range.start + range_in_insert.start..range.start + range_in_insert.end
            })
            .unwrap_or(end..end);
        let marked = (composition.is_some() && end > range.start).then_some(range.start..end);
        next.push_str(&self.text[range.end..]);
        if let Some(options) = self.number
            && !options.accepts(&next)
        {
            return;
        }

        let content_changed = self.text != next;
        let selection_changed = (self.anchor, self.cursor) != (selection.start, selection.end);
        let marking_changed = self.marked != marked;
        if !content_changed && !selection_changed && !marking_changed {
            return;
        }
        if content_changed {
            self.text = next.into();
            self.layout = None;
        }
        self.anchor = selection.start;
        self.cursor = selection.end;
        self.marked = marked;
        self.reveal_cursor = true;
        if self.marked.is_none() {
            self.commit(cx);
        }
        window.notify_text_input_changed(&self.focus);
        cx.notify();
    }
}

impl EntityInputHandler for TextInput {
    fn text_for_range(
        &mut self,
        range: Range<usize>,
        adjusted: &mut Option<Range<usize>>,
        _: &mut Window,
        _: &mut Context<'_, Self>,
    ) -> Option<String> {
        let bytes = byte_range(&self.text, range);
        let native = self.native_range(bytes.clone());
        let text = if self.masked {
            "•".repeat(native.len())
        } else {
            self.text[bytes].to_owned()
        };
        *adjusted = Some(native);
        Some(text)
    }

    fn selected_text_range(
        &mut self,
        ignore_disabled: bool,
        _: &mut Window,
        _: &mut Context<'_, Self>,
    ) -> Option<UTF16Selection> {
        (!self.disabled || ignore_disabled).then(|| UTF16Selection {
            range: self.native_range(self.selection()),
            reversed: self.cursor < self.anchor,
        })
    }

    fn set_selected_text_range(
        &mut self,
        range: Range<usize>,
        window: &mut Window,
        cx: &mut Context<'_, Self>,
    ) {
        if !self.disabled {
            let bytes = byte_range(&self.text, range);
            self.select(bytes.start, bytes.end, window, cx);
        }
    }

    fn accepts_text_input(&self, _: &mut Window, _: &mut Context<'_, Self>) -> bool {
        !self.disabled
    }

    fn text_length_utf16(&mut self, _: &mut Window, _: &mut Context<'_, Self>) -> Option<usize> {
        Some(self.utf16(self.text.len()))
    }

    fn marked_text_range(&self, _: &mut Window, _: &mut Context<'_, Self>) -> Option<Range<usize>> {
        self.marked.clone().map(|range| self.native_range(range))
    }

    fn unmark_text(&mut self, window: &mut Window, cx: &mut Context<'_, Self>) {
        if self.marked.take().is_some() {
            self.commit(cx);
            window.notify_text_input_changed(&self.focus);
            cx.notify();
        }
    }

    fn replace_text_in_range(
        &mut self,
        range: Option<Range<usize>>,
        value: &str,
        window: &mut Window,
        cx: &mut Context<'_, Self>,
    ) {
        self.replace(self.replacement_range(range), value, None, window, cx);
    }

    fn replace_and_mark_text_in_range(
        &mut self,
        range: Option<Range<usize>>,
        value: &str,
        selected: Option<Range<usize>>,
        window: &mut Window,
        cx: &mut Context<'_, Self>,
    ) {
        let end = value.encode_utf16().count();
        self.replace(
            self.replacement_range(range),
            value,
            Some(selected.unwrap_or(end..end)),
            window,
            cx,
        );
    }

    fn bounds_for_range(
        &mut self,
        range: Range<usize>,
        _: Bounds<Pixels>,
        _: &mut Window,
        _: &mut Context<'_, Self>,
    ) -> Option<Bounds<Pixels>> {
        self.layout
            .as_ref()?
            .fragments(byte_range(&self.text, range))
            .into_iter()
            .next()
    }

    fn selection_bounds_for_range(
        &mut self,
        range: Range<usize>,
        _: Bounds<Pixels>,
        _: &mut Window,
        _: &mut Context<'_, Self>,
    ) -> Vec<Bounds<Pixels>> {
        self.layout
            .as_ref()
            .map(|layout| layout.fragments(byte_range(&self.text, range)))
            .unwrap_or_default()
    }

    fn character_index_for_point(
        &mut self,
        point: Point<Pixels>,
        _: &mut Window,
        _: &mut Context<'_, Self>,
    ) -> Option<usize> {
        Some(self.utf16(self.layout.as_ref()?.index(point)))
    }
}
