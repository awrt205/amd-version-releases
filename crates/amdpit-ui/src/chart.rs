//! Line, Bar, and Area charts rendered via GPUI `canvas` + `PathBuilder`,
//! with min/max bucket downsampling for smooth rendering of 10,000+ points and hover tooltips.

use std::{
    cell::Cell,
    rc::Rc,
};

use gpui::{
    Bounds, Context, FontWeight, Hsla, MouseMoveEvent, PathBuilder, Pixels, SharedString, Window,
    bounds, canvas, div, fill, point, prelude::*, px, size,
};

use crate::{EmptyState, Theme};

const DEFAULT_MAX_BUCKETS: usize = 320;
const Y_AXIS_TICKS: usize = 4;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChartKind {
    Line,
    Bar,
    Area,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ChartPoint {
    pub x: f64,
    pub y: f64,
    pub label: Option<SharedString>,
}

impl ChartPoint {
    pub fn new(x: f64, y: f64) -> Self {
        Self { x, y, label: None }
    }

    pub fn with_label(x: f64, y: f64, label: impl Into<SharedString>) -> Self {
        Self {
            x,
            y,
            label: Some(label.into()),
        }
    }
}

#[derive(Debug, Clone)]
pub struct ChartSeries {
    pub name: SharedString,
    pub color: Hsla,
    pub points: Vec<ChartPoint>,
}

impl ChartSeries {
    pub fn new(
        name: impl Into<SharedString>,
        color: Hsla,
        points: Vec<ChartPoint>,
    ) -> Self {
        Self {
            name: name.into(),
            color,
            points,
        }
    }
}

/// Min/max per-bucket downsampling that preserves visual spikes and endpoint values
/// while capping rendered vertices for datasets of 10,000–1,000,000+ points.
pub fn downsample_minmax(points: &[ChartPoint], max_buckets: usize) -> Vec<ChartPoint> {
    let buckets = max_buckets.max(2);
    if points.len() <= buckets * 2 {
        return points.to_vec();
    }
    let mut out = Vec::with_capacity(buckets * 2 + 2);
    out.push(points[0].clone());
    let inner = &points[1..points.len() - 1];
    let step = inner.len() as f64 / buckets as f64;
    for b in 0..buckets {
        let start = (b as f64 * step).floor() as usize;
        let end = (((b + 1) as f64 * step).floor() as usize)
            .max(start + 1)
            .min(inner.len());
        if start >= inner.len() {
            break;
        }
        let slice = &inner[start..end];
        let mut min_ix = 0usize;
        let mut max_ix = 0usize;
        for (i, p) in slice.iter().enumerate() {
            if p.y < slice[min_ix].y {
                min_ix = i;
            }
            if p.y > slice[max_ix].y {
                max_ix = i;
            }
        }
        if min_ix == max_ix {
            out.push(slice[min_ix].clone());
        } else if min_ix < max_ix {
            out.push(slice[min_ix].clone());
            out.push(slice[max_ix].clone());
        } else {
            out.push(slice[max_ix].clone());
            out.push(slice[min_ix].clone());
        }
    }
    if let Some(last) = points.last() {
        out.push(last.clone());
    }
    out
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct CacheKey {
    version: u64,
    buckets: usize,
}

#[derive(Debug, Clone)]
struct SampledSeries {
    name: SharedString,
    color: Hsla,
    points: Vec<ChartPoint>,
}

#[derive(Debug, Clone, Copy)]
struct DataBounds {
    x_min: f64,
    x_max: f64,
    y_min: f64,
    y_max: f64,
}

impl DataBounds {
    fn from_series(series: &[SampledSeries], kind: ChartKind) -> Option<Self> {
        let mut x_min = f64::INFINITY;
        let mut x_max = f64::NEG_INFINITY;
        let mut y_min = f64::INFINITY;
        let mut y_max = f64::NEG_INFINITY;
        for s in series {
            for p in &s.points {
                if !p.x.is_finite() || !p.y.is_finite() {
                    continue;
                }
                x_min = x_min.min(p.x);
                x_max = x_max.max(p.x);
                y_min = y_min.min(p.y);
                y_max = y_max.max(p.y);
            }
        }
        if !x_min.is_finite() || !y_min.is_finite() {
            return None;
        }
        if matches!(kind, ChartKind::Bar | ChartKind::Area) {
            y_min = y_min.min(0.0);
        }
        if (x_max - x_min).abs() < f64::EPSILON {
            x_max = x_min + 1.0;
        }
        if (y_max - y_min).abs() < f64::EPSILON {
            y_max = y_min + 1.0;
        }
        Some(Self {
            x_min,
            x_max,
            y_min,
            y_max,
        })
    }

    fn map_x(&self, x: f64, rect: Bounds<Pixels>) -> Pixels {
        let t = ((x - self.x_min) / (self.x_max - self.x_min)).clamp(0.0, 1.0) as f32;
        rect.origin.x + px(f32::from(rect.size.width) * t)
    }

    fn map_y(&self, y: f64, rect: Bounds<Pixels>) -> Pixels {
        let t = ((y - self.y_min) / (self.y_max - self.y_min)).clamp(0.0, 1.0) as f32;
        rect.bottom() - px(f32::from(rect.size.height) * t)
    }
}

fn format_number(value: f64) -> String {
    let abs = value.abs();
    if abs >= 1_000_000.0 {
        format!("{:.1}M", value / 1_000_000.0)
    } else if abs >= 1_000.0 {
        format!("{:.1}k", value / 1_000.0)
    } else if (value.fract()).abs() < 0.01 {
        format!("{value:.0}")
    } else {
        format!("{value:.1}")
    }
}

/// Interactive Line / Bar / Area chart entity.
#[derive(Debug)]
pub struct Chart {
    kind: ChartKind,
    title: Option<SharedString>,
    series: Vec<ChartSeries>,
    version: u64,
    max_buckets: usize,
    cache_key: Option<CacheKey>,
    cached: Vec<SampledSeries>,
    hovered_ratio: Option<f32>,
    hovered_index: Option<usize>,
    plot_bounds: Rc<Cell<Bounds<Pixels>>>,
}

impl Chart {
    pub fn new(kind: ChartKind, series: Vec<ChartSeries>) -> Self {
        let mut chart = Self {
            kind,
            title: None,
            series,
            version: 1,
            max_buckets: DEFAULT_MAX_BUCKETS,
            cache_key: None,
            cached: Vec::new(),
            hovered_ratio: None,
            hovered_index: None,
            plot_bounds: Rc::new(Cell::new(Bounds::default())),
        };
        chart.ensure_cache();
        chart
    }

    pub fn title(mut self, title: impl Into<SharedString>) -> Self {
        self.title = Some(title.into());
        self
    }

    pub fn max_buckets(mut self, buckets: usize) -> Self {
        self.max_buckets = buckets.max(16);
        self.cache_key = None;
        self.ensure_cache();
        self
    }

    pub fn kind(&self) -> ChartKind {
        self.kind
    }

    pub fn set_kind(&mut self, kind: ChartKind, cx: &mut Context<'_, Self>) {
        if self.kind != kind {
            self.kind = kind;
            cx.notify();
        }
    }

    pub fn set_series(&mut self, series: Vec<ChartSeries>, cx: &mut Context<'_, Self>) {
        self.series = series;
        self.version = self.version.wrapping_add(1);
        self.cache_key = None;
        self.hovered_index = None;
        self.hovered_ratio = None;
        self.ensure_cache();
        cx.notify();
    }

    pub fn hovered_index(&self) -> Option<usize> {
        self.hovered_index
    }

    /// Total number of rendered vertices across all downsampled series.
    pub fn sampled_point_count(&self) -> usize {
        self.cached.iter().map(|s| s.points.len()).sum()
    }

    fn ensure_cache(&mut self) {
        let key = CacheKey {
            version: self.version,
            buckets: self.max_buckets,
        };
        if self.cache_key == Some(key) {
            return;
        }
        self.cached = self
            .series
            .iter()
            .map(|s| SampledSeries {
                name: s.name.clone(),
                color: s.color,
                points: downsample_minmax(&s.points, self.max_buckets),
            })
            .collect();
        self.cache_key = Some(key);
    }

    fn update_hover(&mut self, event: &MouseMoveEvent, cx: &mut Context<'_, Self>) {
        let rect = self.plot_bounds.get();
        let width = f32::from(rect.size.width);
        if width <= 1.0 {
            return;
        }
        let local_x = f32::from(event.position.x - rect.origin.x);
        if local_x < 0.0 || local_x > width {
            if self.hovered_index.is_some() {
                self.hovered_index = None;
                self.hovered_ratio = None;
                cx.notify();
            }
            return;
        }
        let ratio = (local_x / width).clamp(0.0, 1.0);
        let max_len = self
            .cached
            .iter()
            .map(|s| s.points.len())
            .max()
            .unwrap_or(0);
        let next_idx = if max_len == 0 {
            None
        } else {
            Some(((ratio * (max_len - 1) as f32).round() as usize).min(max_len - 1))
        };
        if self.hovered_index != next_idx {
            self.hovered_index = next_idx;
            self.hovered_ratio = Some(ratio);
            cx.notify();
        }
    }

    fn clear_hover(&mut self, cx: &mut Context<'_, Self>) {
        if self.hovered_index.is_some() {
            self.hovered_index = None;
            self.hovered_ratio = None;
            cx.notify();
        }
    }
}

impl Render for Chart {
    fn render(&mut self, _: &mut Window, cx: &mut Context<'_, Self>) -> impl IntoElement {
        self.ensure_cache();
        let theme = cx.global::<Theme>();
        let bg_card = theme.bg_card;
        let bg_secondary = theme.bg_secondary;
        let border = theme.border;
        let text_primary = theme.text_primary;
        let text_secondary = theme.text_secondary;
        let text_muted = theme.text_muted;
        let primary = theme.primary;
        let font_sans = theme.font_sans.clone();
        let font_mono = theme.font_mono.clone();

        let Some(data_bounds) = DataBounds::from_series(&self.cached, self.kind) else {
            return div()
                .w_full()
                .child(EmptyState::new("Không có dữ liệu biểu đồ"))
                .into_any_element();
        };

        let y_labels: Vec<String> = (0..=Y_AXIS_TICKS)
            .rev()
            .map(|i| {
                let t = i as f64 / Y_AXIS_TICKS as f64;
                format_number(data_bounds.y_min + (data_bounds.y_max - data_bounds.y_min) * t)
            })
            .collect();

        let x_labels: Vec<String> = self
            .cached
            .first()
            .map(|s| {
                let n = s.points.len();
                if n == 0 {
                    Vec::new()
                } else {
                    let indices = [0, n / 2, n - 1];
                    indices
                        .into_iter()
                        .map(|ix| {
                            let p = &s.points[ix];
                            p.label
                                .as_ref()
                                .map(ToString::to_string)
                                .unwrap_or_else(|| format_number(p.x))
                        })
                        .collect()
                }
            })
            .unwrap_or_default();

        let legend = div().flex().flex_wrap().items_center().gap(Theme::SPACE_MD).children(
            self.cached.iter().map(|s| {
                div()
                    .flex()
                    .items_center()
                    .gap(px(6.))
                    .child(div().size(px(8.)).rounded(Theme::RADIUS_FULL).bg(s.color))
                    .child(
                        div()
                            .text_size(Theme::TEXT_XS)
                            .text_color(text_secondary)
                            .child(s.name.clone()),
                    )
            }),
        );

        let sampled = self.cached.clone();
        let kind = self.kind;
        let hovered_idx = self.hovered_index;
        let plot_bounds_cell = self.plot_bounds.clone();
        let grid_color = border.opacity(0.45);
        let crosshair_color = text_muted.opacity(0.7);

        let plot_canvas = canvas(
            move |rect, _, _| {
                plot_bounds_cell.set(rect);
                rect
            },
            move |rect, _, window, _| {
                if f32::from(rect.size.width) <= 2.0 || f32::from(rect.size.height) <= 2.0 {
                    return;
                }
                // Horizontal gridlines
                for i in 0..=Y_AXIS_TICKS {
                    let t = i as f32 / Y_AXIS_TICKS as f32;
                    let y = rect.origin.y + px(f32::from(rect.size.height) * t);
                    window.paint_quad(fill(
                        bounds(point(rect.origin.x, y), size(rect.size.width, px(1.))),
                        grid_color,
                    ));
                }

                match kind {
                    ChartKind::Bar => {
                        let series_count = sampled.len().max(1);
                        for (s_ix, s) in sampled.iter().enumerate() {
                            let n = s.points.len().max(1);
                            let slot_w = f32::from(rect.size.width) / n as f32;
                            let group_w = (slot_w * 0.76).max(2.0);
                            let bar_w = (group_w / series_count as f32).max(1.5);
                            let base_y = data_bounds.map_y(0.0_f64.clamp(data_bounds.y_min, data_bounds.y_max), rect);
                            for (p_ix, p) in s.points.iter().enumerate() {
                                let x_start = rect.origin.x
                                    + px(p_ix as f32 * slot_w + (slot_w - group_w) * 0.5 + s_ix as f32 * bar_w);
                                let y_val = data_bounds.map_y(p.y, rect);
                                let top = y_val.min(base_y);
                                let height = (y_val - base_y).abs().max(px(1.));
                                window.paint_quad(fill(
                                    bounds(point(x_start, top), size(px(bar_w.max(1.0)), height)),
                                    s.color,
                                ));
                            }
                        }
                    }
                    ChartKind::Line | ChartKind::Area => {
                        let base_y = data_bounds.map_y(data_bounds.y_min, rect);
                        for s in &sampled {
                            if s.points.len() < 2 {
                                continue;
                            }
                            if kind == ChartKind::Area {
                                let mut area = PathBuilder::fill();
                                let first_x = data_bounds.map_x(s.points[0].x, rect);
                                let first_y = data_bounds.map_y(s.points[0].y, rect);
                                area.move_to(point(first_x, base_y));
                                area.line_to(point(first_x, first_y));
                                for p in &s.points[1..] {
                                    area.line_to(point(
                                        data_bounds.map_x(p.x, rect),
                                        data_bounds.map_y(p.y, rect),
                                    ));
                                }
                                if let Some(last) = s.points.last() {
                                    let last_x = data_bounds.map_x(last.x, rect);
                                    area.line_to(point(last_x, base_y));
                                }
                                area.close();
                                if let Ok(path) = area.build() {
                                    window.paint_path(path, s.color.opacity(0.22));
                                }
                            }

                            let mut line = PathBuilder::stroke(px(2.));
                            let first = &s.points[0];
                            line.move_to(point(
                                data_bounds.map_x(first.x, rect),
                                data_bounds.map_y(first.y, rect),
                            ));
                            for p in &s.points[1..] {
                                line.line_to(point(
                                    data_bounds.map_x(p.x, rect),
                                    data_bounds.map_y(p.y, rect),
                                ));
                            }
                            if let Ok(path) = line.build() {
                                window.paint_path(path, s.color);
                            }
                        }
                    }
                }

                // Hover crosshair + highlight dots
                if let Some(ix) = hovered_idx
                    && let Some(first_series) = sampled.first()
                    && let Some(p) = first_series.points.get(ix)
                {
                    let cx_x = match kind {
                        ChartKind::Bar => {
                            let n = first_series.points.len().max(1);
                            let slot_w = f32::from(rect.size.width) / n as f32;
                            rect.origin.x + px((ix as f32 + 0.5) * slot_w)
                        }
                        ChartKind::Line | ChartKind::Area => data_bounds.map_x(p.x, rect),
                    };
                    window.paint_quad(fill(
                        bounds(point(cx_x, rect.origin.y), size(px(1.), rect.size.height)),
                        crosshair_color,
                    ));
                    for s in &sampled {
                        if let Some(sp) = s.points.get(ix) {
                            let py = data_bounds.map_y(sp.y, rect);
                            window.paint_quad(fill(
                                bounds(point(cx_x - px(3.), py - px(3.)), size(px(6.), px(6.))),
                                s.color,
                            ));
                        }
                    }
                }
            },
        )
        .size_full();

        let tooltip = self.hovered_index.and_then(|ix| {
            let header = self.cached.first()?.points.get(ix).map(|p| {
                p.label
                    .as_ref()
                    .map(ToString::to_string)
                    .unwrap_or_else(|| format!("x = {}", format_number(p.x)))
            })?;
            let align_right = self.hovered_ratio.unwrap_or(0.0) > 0.65;
            let entries: Vec<_> = self
                .cached
                .iter()
                .filter_map(|s| {
                    let pt = s.points.get(ix)?;
                    Some((s.name.clone(), s.color, format_number(pt.y)))
                })
                .collect();
            Some(
                div()
                    .debug_selector(|| "amdpit-chart-tooltip".into())
                    .absolute()
                    .top(px(8.))
                    .when(align_right, |d| d.left(px(8.)))
                    .when(!align_right, |d| d.right(px(8.)))
                    .px(Theme::SPACE_SM)
                    .py(px(6.))
                    .rounded(Theme::RADIUS_SM)
                    .bg(bg_secondary.opacity(0.95))
                    .border_1()
                    .border_color(primary.opacity(0.45))
                    .shadow_md()
                    .flex()
                    .flex_col()
                    .gap(px(2.))
                    .child(
                        div()
                            .font(font_mono.clone())
                            .text_size(Theme::TEXT_XS)
                            .font_weight(FontWeight::SEMIBOLD)
                            .text_color(text_primary)
                            .child(header),
                    )
                    .children(entries.into_iter().map(|(name, color, val)| {
                        div()
                            .flex()
                            .items_center()
                            .justify_between()
                            .gap(Theme::SPACE_MD)
                            .text_size(Theme::TEXT_XS)
                            .child(
                                div()
                                    .flex()
                                    .items_center()
                                    .gap(px(4.))
                                    .child(div().size(px(6.)).rounded(Theme::RADIUS_FULL).bg(color))
                                    .child(div().text_color(text_secondary).child(name)),
                            )
                            .child(
                                div()
                                    .font(font_mono.clone())
                                    .text_color(text_primary)
                                    .child(val),
                            )
                    })),
            )
        });

        div()
            .id("amdpit-chart")
            .debug_selector(|| "amdpit-chart".into())
            .w_full()
            .flex()
            .flex_col()
            .gap(Theme::SPACE_SM)
            .p(Theme::SPACE_MD)
            .rounded(Theme::RADIUS_LG)
            .bg(bg_card)
            .border_1()
            .border_color(border)
            .font(font_sans)
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .gap(Theme::SPACE_SM)
                    .when_some(self.title.clone(), |bar, title| {
                        bar.child(
                            div()
                                .text_size(Theme::TEXT_SM)
                                .font_weight(FontWeight::SEMIBOLD)
                                .text_color(text_primary)
                                .child(title),
                        )
                    })
                    .child(legend),
            )
            .child(
                div()
                    .w_full()
                    .h(px(190.))
                    .flex()
                    .flex_row()
                    .gap(Theme::SPACE_SM)
                    .child(
                        div()
                            .w(px(46.))
                            .h_full()
                            .flex()
                            .flex_col()
                            .justify_between()
                            .items_end()
                            .font(font_mono.clone())
                            .text_size(px(11.))
                            .text_color(text_muted)
                            .children(y_labels),
                    )
                    .child(
                        div()
                            .id("amdpit-chart-plot")
                            .debug_selector(|| "amdpit-chart-plot".into())
                            .relative()
                            .flex_1()
                            .h_full()
                            .on_mouse_move(cx.listener(|this, event: &MouseMoveEvent, _, cx| {
                                this.update_hover(event, cx);
                            }))
                            .on_hover(cx.listener(|this, hovered: &bool, _, cx| {
                                if !*hovered {
                                    this.clear_hover(cx);
                                }
                            }))
                            .child(plot_canvas)
                            .children(tooltip),
                    ),
            )
            .when(!x_labels.is_empty(), |chart_div| {
                chart_div.child(
                    div()
                        .pl(px(54.))
                        .flex()
                        .justify_between()
                        .font(font_mono)
                        .text_size(px(11.))
                        .text_color(text_muted)
                        .children(x_labels),
                )
            })
            .into_any_element()
    }
}
