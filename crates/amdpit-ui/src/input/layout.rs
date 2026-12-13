use std::ops::Range;

use gpui::{
    App, Bounds, ContentMask, Context, Pixels, Point, TextAlign, TextRun, Window, WrappedLine,
    fill, point, px, size,
};
use unicode_segmentation::UnicodeSegmentation;

use super::{TextInput, Theme};

pub(super) const LINE_HEIGHT: Pixels = px(20.);
const BULLET: usize = '•'.len_utf8();

// Each paragraph is shaped once. A row is one visual fragment between wrap boundaries.
struct Row {
    paragraph: usize,
    base: usize,
    range: Range<usize>,
    x: Pixels,
}

pub(super) struct Layout {
    bounds: Bounds<Pixels>,
    origin: Point<Pixels>,
    lines: Vec<WrappedLine>,
    rows: Vec<Row>,
    boundaries: Vec<usize>,
    masked: bool,
}

impl TextInput {
    pub(super) fn prepare(&mut self, bounds: Bounds<Pixels>, window: &mut Window, cx: &App) {
        let t = cx.global::<Theme>();
        let empty = self.text.is_empty();
        let display = if empty {
            self.placeholder.clone()
        } else {
            self.display_text()
        };
        let run = TextRun {
            len: display.len(),
            font: t.font_sans.clone(),
            color: if empty {
                t.text_secondary
            } else {
                t.text_primary
            },
            background_color: None,
            underline: None,
            strikethrough: None,
        };
        let wrap = self.multiline.then_some(bounds.size.width.max(px(1.)));
        let Ok(lines) =
            window
                .text_system()
                .shape_text(display, Theme::TEXT_MD, &[run], wrap, None)
        else {
            self.layout = None;
            return;
        };
        let mut rows = Vec::new();
        let mut base = 0;
        for (paragraph, line) in lines.iter().enumerate() {
            let mut start = 0;
            let mut x = px(0.);
            for boundary in line.wrap_boundaries() {
                let glyph = &line.runs()[boundary.run_ix].glyphs[boundary.glyph_ix];
                rows.push(Row {
                    paragraph,
                    base,
                    range: base + start..base + glyph.index,
                    x,
                });
                start = glyph.index;
                x = glyph.position.x;
            }
            rows.push(Row {
                paragraph,
                base,
                range: base + start..base + line.len(),
                x,
            });
            base += line.len() + 1;
        }
        let boundaries = self
            .text
            .grapheme_indices(true)
            .map(|(i, _)| i)
            .chain([self.text.len()])
            .collect();
        let mut layout = Layout {
            bounds,
            origin: bounds.origin,
            lines: lines.into_vec(),
            rows,
            boundaries,
            masked: self.masked,
        };
        let caret = layout.position(self.cursor) - bounds.origin;
        if self.reveal_cursor {
            self.scroll.y = self
                .scroll
                .y
                .min(caret.y)
                .max(caret.y + LINE_HEIGHT - bounds.size.height);
            self.scroll.x = self
                .scroll
                .x
                .min(caret.x)
                .max(caret.x + px(1.) - bounds.size.width);
            self.reveal_cursor = false;
        }
        let max_x = layout
            .lines
            .first()
            .map_or(px(0.), |l| l.width() + px(1.) - bounds.size.width);
        self.scroll.x = if self.multiline {
            px(0.)
        } else {
            self.scroll.x.clamp(px(0.), max_x.max(px(0.)))
        };
        self.scroll.y = self.scroll.y.clamp(px(0.), layout.max_y());
        layout.origin = bounds.origin - self.scroll;
        self.layout = Some(layout);
    }
}

impl Layout {
    pub(super) fn max_y(&self) -> Pixels {
        (LINE_HEIGHT * self.rows.len() - self.bounds.size.height).max(px(0.))
    }

    fn display_offset(&self, offset: usize) -> usize {
        if self.masked {
            self.boundaries.partition_point(|&b| b < offset) * BULLET
        } else {
            offset
        }
    }

    fn x(&self, row: &Row, offset: usize) -> Pixels {
        self.origin.x
            + self.lines[row.paragraph]
                .unwrapped_layout
                .x_for_index(offset - row.base)
            - row.x
    }

    pub(super) fn position(&self, offset: usize) -> Point<Pixels> {
        let offset = self.display_offset(offset);
        let index = self
            .rows
            .partition_point(|row| row.range.start <= offset)
            .saturating_sub(1);
        let Some(row) = self.rows.get(index) else {
            return self.origin;
        };
        point(self.x(row, offset), self.origin.y + LINE_HEIGHT * index)
    }

    pub(super) fn index(&self, position: Point<Pixels>) -> usize {
        if position.y < self.origin.y {
            return 0;
        }
        let index = ((position.y - self.origin.y) / LINE_HEIGHT) as usize;
        let Some(row) = self.rows.get(index) else {
            return self.boundaries.last().copied().unwrap_or(0);
        };
        let x = (position.x - self.origin.x).max(px(0.)) + row.x;
        let offset = (row.base
            + self.lines[row.paragraph]
                .unwrapped_layout
                .closest_index_for_x(x))
        .clamp(row.range.start, row.range.end);
        let grapheme = if self.masked {
            offset / BULLET
        } else {
            self.boundaries
                .partition_point(|&b| b <= offset)
                .saturating_sub(1)
        };
        self.boundaries.get(grapheme).copied().unwrap_or(0)
    }

    pub(super) fn fragments(&self, range: Range<usize>) -> Vec<Bounds<Pixels>> {
        if range.is_empty() {
            return vec![Bounds::new(
                self.position(range.start),
                size(px(1.), LINE_HEIGHT),
            )];
        }
        let start = self.display_offset(range.start);
        let end = self.display_offset(range.end);
        self.rows
            .iter()
            .enumerate()
            .filter_map(|(i, row)| {
                if end <= row.range.start || start > row.range.end {
                    return None;
                }
                let left = self.x(row, start.max(row.range.start));
                let right = self.x(row, end.min(row.range.end));
                Some(Bounds::new(
                    point(left, self.origin.y + LINE_HEIGHT * i),
                    size((right - left).max(px(1.)), LINE_HEIGHT),
                ))
            })
            .collect()
    }

    pub(super) fn paint(
        &self,
        input: &TextInput,
        focused: bool,
        window: &mut Window,
        cx: &mut Context<'_, TextInput>,
    ) {
        let accent = cx.global::<Theme>().primary;
        window.with_content_mask(
            Some(ContentMask {
                bounds: self.bounds,
            }),
            |window| {
                let selection = input.selection();
                if focused && !selection.is_empty() {
                    for rect in self.fragments(selection.clone()) {
                        window.paint_quad(fill(rect, accent.opacity(0.25)));
                    }
                }
                let mut origin = self.origin;
                for line in &self.lines {
                    let height = line.size(LINE_HEIGHT).height;
                    if origin.y > self.bounds.bottom() {
                        break;
                    }
                    if origin.y + height >= self.bounds.top()
                        && let Err(error) =
                            line.paint(origin, LINE_HEIGHT, TextAlign::Left, None, window, cx)
                    {
                        eprintln!("GPUI input paint failed: {error}");
                    }
                    origin.y += height;
                }
                if let Some(marked) = &input.marked {
                    for rect in self.fragments(marked.clone()) {
                        let underline = Bounds::new(
                            point(rect.left(), rect.bottom() - px(1.)),
                            size(rect.size.width, px(1.)),
                        );
                        window.paint_quad(fill(underline, accent));
                    }
                }
                if focused && selection.is_empty() {
                    window.paint_quad(fill(
                        Bounds::new(self.position(input.cursor), size(px(1.), LINE_HEIGHT)),
                        accent,
                    ));
                }
            },
        );
    }
}
