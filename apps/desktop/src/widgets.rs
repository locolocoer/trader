use crate::theme::{semibold_family, Palette, RichTextExt};
use eframe::egui::{
    self, Align, Align2, Color32, CornerRadius, CursorIcon, FontId, Frame, Layout, Margin, Pos2,
    Response, RichText, Sense, Shape, Stroke, Ui, Vec2,
};

pub fn card_frame(palette: Palette) -> Frame {
    Frame::NONE
        .fill(palette.panel)
        .stroke(Stroke::new(1.0, palette.border))
        .corner_radius(CornerRadius::same(16))
        .inner_margin(Margin::symmetric(20, 18))
        .shadow(palette.shadow_panel())
}

pub fn metric_frame(palette: Palette) -> Frame {
    Frame::NONE
        .fill(palette.panel)
        .stroke(Stroke::new(1.0, palette.border))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(Margin::symmetric(16, 14))
        .shadow(palette.shadow_card())
}

pub fn soft_frame(palette: Palette) -> Frame {
    Frame::NONE
        .fill(palette.panel_soft)
        .stroke(Stroke::new(1.0, palette.border))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(Margin::symmetric(14, 12))
}

pub fn login_frame(palette: Palette) -> Frame {
    Frame::NONE
        .fill(palette.panel)
        .stroke(Stroke::new(1.0, palette.border_strong))
        .corner_radius(CornerRadius::same(22))
        .inner_margin(Margin::symmetric(30, 30))
        .shadow(palette.shadow_modal())
}

pub fn modal_frame(palette: Palette) -> Frame {
    Frame::NONE
        .fill(palette.panel)
        .stroke(Stroke::new(1.0, palette.border_strong))
        .corner_radius(CornerRadius::same(16))
        .inner_margin(Margin::same(22))
        .shadow(palette.shadow_modal())
}

pub fn pill(ui: &mut Ui, text: impl Into<String>, bg: Color32, fg: Color32) {
    Frame::NONE
        .fill(bg)
        .corner_radius(CornerRadius::same(255))
        .inner_margin(Margin::symmetric(8, 3))
        .show(ui, |ui| {
            ui.add(egui::Label::new(
                RichText::new(text.into()).size(11.5).color(fg),
            ));
        });
}

pub fn primary_button(ui: &mut Ui, palette: Palette, text: impl Into<String>) -> Response {
    ui.add(
        egui::Button::new(
            RichText::new(text)
                .color(Color32::WHITE)
                .size(13.0)
                .semibold(),
        )
        .fill(palette.accent_strong)
        .stroke(Stroke::NONE)
        .corner_radius(CornerRadius::same(9))
        .min_size(Vec2::new(0.0, 38.0)),
    )
}

pub fn secondary_button(ui: &mut Ui, palette: Palette, text: impl Into<String>) -> Response {
    ui.add(
        egui::Button::new(RichText::new(text).size(13.0).color(palette.text))
            .fill(palette.panel)
            .stroke(Stroke::new(1.0, palette.border_strong))
            .corner_radius(CornerRadius::same(9))
            .min_size(Vec2::new(0.0, 38.0)),
    )
}

pub fn danger_button(ui: &mut Ui, palette: Palette, text: impl Into<String>) -> Response {
    ui.add(
        egui::Button::new(RichText::new(text).size(13.0).color(palette.negative))
            .fill(palette.panel)
            .stroke(Stroke::new(1.0, palette.negative_border))
            .corner_radius(CornerRadius::same(9))
            .min_size(Vec2::new(0.0, 38.0)),
    )
}

pub fn small_button(ui: &mut Ui, palette: Palette, text: impl Into<String>) -> Response {
    ui.add(
        egui::Button::new(RichText::new(text).size(12.0).color(palette.text))
            .fill(palette.panel)
            .stroke(Stroke::new(1.0, palette.border_strong))
            .corner_radius(CornerRadius::same(8))
            .min_size(Vec2::new(0.0, 32.0)),
    )
}

pub fn small_danger_button(ui: &mut Ui, palette: Palette, text: impl Into<String>) -> Response {
    ui.add(
        egui::Button::new(RichText::new(text).size(12.0).color(palette.negative))
            .fill(palette.panel)
            .stroke(Stroke::new(1.0, palette.negative_border))
            .corner_radius(CornerRadius::same(8))
            .min_size(Vec2::new(0.0, 32.0)),
    )
}

pub fn text_input(ui: &mut Ui, value: &mut String, hint: &str, desired_width: f32) -> Response {
    ui.add(
        egui::TextEdit::singleline(value)
            .hint_text(hint.to_owned())
            .desired_width(desired_width)
            .min_size(Vec2::new(0.0, 40.0))
            .margin(Margin::symmetric(12, 9)),
    )
}

pub fn page_header(
    ui: &mut Ui,
    palette: Palette,
    eyebrow: &str,
    title: &str,
    subtitle: &str,
    actions: impl FnOnce(&mut Ui),
) {
    ui.horizontal_top(|ui| {
        ui.vertical(|ui| {
            ui.add(egui::Label::new(
                RichText::new(eyebrow)
                    .size(11.0)
                    .semibold()
                    .color(palette.accent)
                    .extra_letter_spacing(1.7),
            ));
            ui.add_space(2.0);
            ui.add(egui::Label::new(
                RichText::new(title)
                    .size(27.0)
                    .semibold()
                    .color(palette.text)
                    .extra_letter_spacing(-0.4),
            ));
            ui.add_space(2.0);
            ui.add(
                egui::Label::new(
                    RichText::new(subtitle)
                        .size(13.5)
                        .color(palette.text_secondary)
                        .line_height(Some(22.0)),
                )
                .wrap(),
            );
        });
        ui.with_layout(Layout::right_to_left(Align::Min), |ui| {
            actions(ui);
        });
    });
    ui.add_space(10.0);
}

pub fn metric_card(
    ui: &mut Ui,
    palette: Palette,
    label: &str,
    value: &str,
    subtitle: &str,
    value_color: Option<Color32>,
) {
    metric_frame(palette).show(ui, |ui| {
        ui.set_min_width(120.0);
        ui.spacing_mut().item_spacing.y = 4.0;
        ui.label(
            RichText::new(label)
                .size(12.0)
                .color(palette.text_secondary),
        );
        ui.add(egui::Label::new(
            RichText::new(value)
                .size(21.0)
                .semibold()
                .color(value_color.unwrap_or(palette.text))
                .extra_letter_spacing(-0.3),
        ));
        ui.add(
            egui::Label::new(
                RichText::new(subtitle)
                    .size(11.5)
                    .color(palette.text_muted)
                    .line_height(Some(17.0)),
            )
            .wrap(),
        );
    });
}

pub fn stat_card(
    ui: &mut Ui,
    palette: Palette,
    label: &str,
    value: &str,
    subtitle: &str,
    value_color: Option<Color32>,
) {
    Frame::NONE
        .fill(palette.panel_soft)
        .stroke(Stroke::new(1.0, palette.border))
        .corner_radius(CornerRadius::same(11))
        .inner_margin(Margin::symmetric(14, 12))
        .show(ui, |ui| {
            ui.set_min_width(105.0);
            ui.spacing_mut().item_spacing.y = 3.0;
            ui.label(RichText::new(label).size(12.0).color(palette.text_muted));
            ui.add(egui::Label::new(
                RichText::new(value)
                    .size(18.0)
                    .semibold()
                    .color(value_color.unwrap_or(palette.text)),
            ));
            ui.add(
                egui::Label::new(
                    RichText::new(subtitle)
                        .size(11.5)
                        .color(palette.text_muted)
                        .line_height(Some(16.5)),
                )
                .wrap(),
            );
        });
}

pub fn market_metric(
    ui: &mut Ui,
    palette: Palette,
    label: &str,
    value: &str,
    subtitle: &str,
    value_color: Option<Color32>,
) {
    Frame::NONE
        .fill(palette.panel_soft)
        .stroke(Stroke::new(1.0, palette.border))
        .corner_radius(CornerRadius::same(8))
        .inner_margin(Margin::symmetric(11, 9))
        .show(ui, |ui| {
            ui.set_min_width(120.0);
            ui.spacing_mut().item_spacing.y = 2.0;
            ui.label(RichText::new(label).size(11.0).color(palette.text_muted));
            ui.label(
                RichText::new(value)
                    .size(14.0)
                    .semibold()
                    .color(value_color.unwrap_or(palette.text)),
            );
            ui.add(
                egui::Label::new(RichText::new(subtitle).size(11.5).color(palette.text_muted))
                    .wrap(),
            );
        });
}

pub fn banner(ui: &mut Ui, palette: Palette, message: &str, error: bool) {
    let (fill, stroke, color) = if error {
        (
            palette.negative_soft,
            palette.negative_border,
            palette.negative,
        )
    } else {
        (palette.accent_soft, palette.accent_border, palette.accent)
    };
    Frame::NONE
        .fill(fill)
        .stroke(Stroke::new(1.0, stroke))
        .corner_radius(CornerRadius::same(11))
        .inner_margin(Margin::symmetric(14, 11))
        .show(ui, |ui| {
            ui.add(
                egui::Label::new(RichText::new(message).size(13.0).color(if error {
                    color
                } else {
                    palette.text_secondary
                }))
                .wrap(),
            );
        });
}

pub fn empty_panel(ui: &mut Ui, palette: Palette, title: &str, message: &str) {
    card_frame(palette).show(ui, |ui| {
        ui.set_min_height(230.0);
        ui.vertical_centered(|ui| {
            ui.add_space(46.0);
            ui.add(egui::Label::new(
                RichText::new(title)
                    .size(19.0)
                    .semibold()
                    .color(palette.text),
            ));
            ui.add_space(6.0);
            ui.add(
                egui::Label::new(
                    RichText::new(message)
                        .size(13.0)
                        .color(palette.text_secondary)
                        .line_height(Some(21.0)),
                )
                .wrap(),
            );
        });
    });
}

pub fn field_label(ui: &mut Ui, palette: Palette, label: &str) {
    ui.label(
        RichText::new(label)
            .size(12.5)
            .color(palette.text_secondary),
    );
}

pub fn field_hint(ui: &mut Ui, palette: Palette, text: &str) {
    ui.add(
        egui::Label::new(
            RichText::new(text)
                .size(12.0)
                .color(palette.text_muted)
                .line_height(Some(19.0)),
        )
        .wrap(),
    );
}

pub fn field_error(ui: &mut Ui, palette: Palette, text: &str) {
    ui.add(
        egui::Label::new(
            RichText::new(text)
                .size(12.0)
                .color(palette.negative)
                .line_height(Some(18.0)),
        )
        .wrap(),
    );
}

pub fn toggle(ui: &mut Ui, palette: Palette, on: &mut bool, label: &str) -> bool {
    let label_font = FontId::proportional(12.5);
    let label_width = ui
        .painter()
        .layout_no_wrap(label.to_owned(), label_font.clone(), palette.text_secondary)
        .size()
        .x;
    let width = 40.0 + 8.0 + label_width;
    let (rect, response) = ui.allocate_exact_size(Vec2::new(width, 28.0), Sense::click());
    let response = response.on_hover_cursor(CursorIcon::PointingHand);
    let painter = ui.painter().clone();
    let track = egui::Rect::from_min_size(
        Pos2::new(rect.left(), rect.center().y - 12.0),
        Vec2::new(40.0, 24.0),
    );
    let track_fill = if *on {
        palette.accent_strong
    } else {
        palette.input
    };
    let track_stroke = if *on {
        palette.accent_strong
    } else {
        palette.border_strong
    };
    painter.rect_filled(track, CornerRadius::same(255), track_fill);
    painter.rect_stroke(
        track,
        CornerRadius::same(255),
        Stroke::new(1.0, track_stroke),
        egui::StrokeKind::Inside,
    );
    let knob_x = if *on {
        track.right() - 21.0
    } else {
        track.left() + 3.0
    };
    let knob =
        egui::Rect::from_center_size(Pos2::new(knob_x + 9.0, track.center().y), Vec2::splat(18.0));
    painter.circle_filled(
        knob.center() + Vec2::new(0.0, 1.0),
        9.0,
        Color32::from_rgba_unmultiplied(0, 0, 0, 32),
    );
    painter.circle_filled(knob.center(), 9.0, palette.control_knob);
    painter.text(
        Pos2::new(rect.left() + 48.0, rect.center().y),
        Align2::LEFT_CENTER,
        label,
        label_font,
        if *on {
            palette.text
        } else {
            palette.text_secondary
        },
    );
    if response.clicked() {
        *on = !*on;
        true
    } else {
        false
    }
}

pub fn segmented<T: Clone + PartialEq>(
    ui: &mut Ui,
    palette: Palette,
    id: &str,
    options: &[(T, &str)],
    selected: &mut T,
    full_width: bool,
) -> bool {
    if options.is_empty() {
        return false;
    }
    let font = FontId::proportional(12.5);
    let mut natural_widths = Vec::with_capacity(options.len());
    for (_, label) in options {
        natural_widths.push(
            ui.painter()
                .layout_no_wrap((*label).to_owned(), font.clone(), palette.text_secondary)
                .size()
                .x
                + 22.0,
        );
    }
    let gap = 2.0;
    let pad = 3.0;
    let natural_total =
        natural_widths.iter().sum::<f32>() + gap * (options.len() as f32 - 1.0) + pad * 2.0;
    let total_width = if full_width {
        ui.available_width()
    } else {
        natural_total
    };
    let (rect, _) = ui.allocate_exact_size(Vec2::new(total_width, 38.0), Sense::hover());
    let painter = ui.painter().clone();
    painter.rect_filled(rect, CornerRadius::same(9), palette.input);
    painter.rect_stroke(
        rect,
        CornerRadius::same(9),
        Stroke::new(1.0, palette.border),
        egui::StrokeKind::Inside,
    );
    let inner = rect.shrink(pad);
    let segment_width = if full_width {
        (inner.width() - gap * (options.len() as f32 - 1.0)) / options.len() as f32
    } else {
        0.0
    };
    let mut x = inner.left();
    let mut changed = false;
    for (index, (value, label)) in options.iter().enumerate() {
        let width = if full_width {
            segment_width
        } else {
            natural_widths[index]
        };
        let segment =
            egui::Rect::from_min_size(Pos2::new(x, inner.top()), Vec2::new(width, inner.height()));
        let response = ui.interact(segment, ui.scope_id().with((id, index)), Sense::click());
        let active = *selected == *value;
        if active {
            painter.rect_filled(segment, CornerRadius::same(7), palette.panel);
            painter.rect_stroke(
                segment,
                CornerRadius::same(7),
                Stroke::new(1.0, palette.border),
                egui::StrokeKind::Inside,
            );
        }
        if response.hovered() {
            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
        }
        painter.text(
            segment.center(),
            Align2::CENTER_CENTER,
            *label,
            font.clone(),
            if active {
                palette.accent
            } else if response.hovered() {
                palette.text
            } else {
                palette.text_secondary
            },
        );
        if response.clicked() {
            *selected = value.clone();
            changed = true;
        }
        x += width + gap;
    }
    changed
}

pub fn tab_button(
    ui: &mut Ui,
    palette: Palette,
    label: &str,
    count: usize,
    active: bool,
) -> Response {
    let label_font = FontId::proportional(13.5);
    let count_font = FontId::proportional(11.0);
    let label_galley =
        ui.painter()
            .layout_no_wrap(label.to_owned(), label_font.clone(), palette.text_secondary);
    let count_galley = ui.painter().layout_no_wrap(
        count.to_string(),
        count_font.clone(),
        palette.text_secondary,
    );
    let label_width = label_galley.size().x;
    let count_width = count_galley.size().x + 12.0;
    let width = label_width + 6.0 + count_width;
    let (rect, response) = ui.allocate_exact_size(Vec2::new(width, 38.0), Sense::click());
    let response = response.on_hover_cursor(CursorIcon::PointingHand);
    let painter = ui.painter().clone();
    let color = if active {
        palette.accent
    } else if response.hovered() {
        palette.text
    } else {
        palette.text_secondary
    };
    painter.text(
        Pos2::new(rect.left(), rect.center().y - 1.0),
        Align2::LEFT_CENTER,
        label,
        label_font,
        color,
    );
    let chip = egui::Rect::from_min_size(
        Pos2::new(rect.left() + label_width + 6.0, rect.center().y - 9.0),
        Vec2::new(count_width, 18.0),
    );
    painter.rect_filled(
        chip,
        CornerRadius::same(255),
        if active {
            palette.accent_soft
        } else {
            palette.panel_soft
        },
    );
    painter.text(
        chip.center(),
        Align2::CENTER_CENTER,
        count.to_string(),
        count_font,
        color,
    );
    if active {
        painter.line_segment(
            [
                Pos2::new(rect.left(), rect.bottom() + 1.0),
                Pos2::new(rect.right(), rect.bottom() + 1.0),
            ],
            Stroke::new(2.0, palette.accent),
        );
    }
    response
}

pub fn ghost_icon_button(
    ui: &mut Ui,
    palette: Palette,
    symbol: &str,
    size: f32,
    font_size: f32,
) -> Response {
    let (rect, response) = ui.allocate_exact_size(Vec2::splat(size), Sense::click());
    let response = response.on_hover_cursor(CursorIcon::PointingHand);
    if response.hovered() {
        ui.painter()
            .rect_filled(rect, CornerRadius::same(8), palette.panel_hover);
    }
    ui.painter().text(
        rect.center(),
        Align2::CENTER_CENTER,
        symbol,
        FontId::proportional(font_size),
        if response.hovered() {
            palette.accent
        } else {
            palette.text_secondary
        },
    );
    response
}

pub fn search_icon(ui: &mut Ui, palette: Palette, size: f32) {
    let (rect, _) = ui.allocate_exact_size(Vec2::splat(size), Sense::hover());
    let painter = ui.painter();
    let center = Pos2::new(rect.left() + size * 0.42, rect.top() + size * 0.42);
    let radius = size * 0.28;
    let stroke = Stroke::new(1.4, palette.text_muted);
    painter.circle_stroke(center, radius, stroke);
    painter.line_segment(
        [
            Pos2::new(rect.left() + size * 0.64, rect.top() + size * 0.64),
            Pos2::new(rect.left() + size * 0.92, rect.top() + size * 0.92),
        ],
        stroke,
    );
}

#[allow(clippy::too_many_arguments)]
pub fn tree_fund_row(
    ui: &mut Ui,
    palette: Palette,
    active: bool,
    title: &str,
    subtitle: &str,
    value: &str,
    change: &str,
    change_color: Color32,
    today: &str,
    today_color: Color32,
) -> Response {
    let width = ui.available_width();
    let (rect, response) = ui.allocate_exact_size(Vec2::new(width, 66.0), Sense::click());
    let response = response.on_hover_cursor(CursorIcon::PointingHand);
    let painter = ui.painter_at(rect);
    if active {
        painter.rect_filled(rect, CornerRadius::same(9), palette.accent_soft);
        painter.rect_stroke(
            rect,
            CornerRadius::same(9),
            Stroke::new(1.0, palette.accent_border_strong),
            egui::StrokeKind::Inside,
        );
    } else if response.hovered() {
        painter.rect_filled(rect, CornerRadius::same(9), palette.panel_hover);
    }
    let left_clip =
        egui::Rect::from_min_max(rect.min, egui::pos2(rect.right() - 144.0, rect.bottom()));
    let left_painter = ui.painter().with_clip_rect(left_clip);
    left_painter.text(
        egui::pos2(rect.left() + 10.0, rect.top() + 9.0),
        Align2::LEFT_TOP,
        title,
        FontId::new(13.5, semibold_family()),
        palette.text,
    );
    left_painter.text(
        egui::pos2(rect.left() + 10.0, rect.top() + 30.0),
        Align2::LEFT_TOP,
        subtitle,
        FontId::proportional(11.5),
        palette.text_muted,
    );
    painter.text(
        egui::pos2(rect.right() - 10.0, rect.top() + 7.0),
        Align2::RIGHT_TOP,
        value,
        FontId::new(13.0, semibold_family()),
        palette.text,
    );
    painter.text(
        egui::pos2(rect.right() - 10.0, rect.top() + 26.0),
        Align2::RIGHT_TOP,
        change,
        FontId::proportional(11.5),
        change_color,
    );
    painter.text(
        egui::pos2(rect.right() - 10.0, rect.top() + 43.0),
        Align2::RIGHT_TOP,
        today,
        FontId::proportional(11.5),
        today_color,
    );
    response
}

pub fn brand_mark(ui: &mut Ui, palette: Palette, size: f32, radius: f32) -> Response {
    let (rect, response) = ui.allocate_exact_size(Vec2::splat(size), Sense::hover());
    let painter = ui.painter();
    painter.rect_filled(rect, CornerRadius::same(radius as u8), palette.accent_soft);
    painter.rect_stroke(
        rect,
        CornerRadius::same(radius as u8),
        Stroke::new(1.0, palette.accent_border),
        egui::StrokeKind::Inside,
    );
    let stroke = (size * 0.038).clamp(1.3, 2.4);
    paint_brand_icon(painter, rect.shrink(size * 0.17), palette.accent, stroke);
    response
}

#[derive(Debug, Clone, Copy)]
pub enum NavIcon {
    Allocation,
    Performance,
    Market,
    Settings,
}

pub fn nav_item(
    ui: &mut Ui,
    palette: Palette,
    label: &str,
    icon: NavIcon,
    active: bool,
) -> Response {
    let (rect, response) =
        ui.allocate_exact_size(Vec2::new(ui.available_width(), 42.0), Sense::click());
    let response = response.on_hover_cursor(CursorIcon::PointingHand);
    let painter = ui.painter_at(rect);
    if active {
        painter.rect_filled(rect, CornerRadius::same(9), palette.accent_soft);
        painter.rect_stroke(
            rect,
            CornerRadius::same(9),
            Stroke::new(1.0, palette.accent_border),
            egui::StrokeKind::Inside,
        );
    } else if response.hovered() {
        painter.rect_filled(rect, CornerRadius::same(9), palette.panel_hover);
    }
    let icon_rect = egui::Rect::from_min_size(
        egui::pos2(rect.left() + 12.0, rect.center().y - 10.0),
        Vec2::splat(20.0),
    );
    let color = if active {
        palette.accent
    } else if response.hovered() {
        palette.text
    } else {
        palette.text_secondary
    };
    paint_nav_icon(&painter, icon_rect, icon, color);
    painter.text(
        egui::pos2(rect.left() + 42.0, rect.center().y),
        Align2::LEFT_CENTER,
        label,
        FontId::proportional(14.0),
        if active {
            palette.accent
        } else if response.hovered() {
            palette.text
        } else {
            palette.text_secondary
        },
    );
    response
}

pub fn tree_category_header(
    ui: &mut Ui,
    palette: Palette,
    label: &str,
    color: Color32,
    open: bool,
) -> (bool, bool) {
    let (rect, _) = ui.allocate_exact_size(Vec2::new(ui.available_width(), 40.0), Sense::hover());
    let plus_rect = egui::Rect::from_center_size(
        egui::pos2(rect.right() - 17.0, rect.center().y),
        Vec2::splat(34.0),
    );
    let left_rect =
        egui::Rect::from_min_max(rect.min, egui::pos2(rect.right() - 34.0, rect.bottom()));
    let left_response = ui.interact(
        left_rect,
        ui.scope_id().with(("tree-category", label)),
        Sense::click(),
    );
    let plus_response = ui.interact(
        plus_rect,
        ui.scope_id().with(("tree-add", label)),
        Sense::click(),
    );
    if left_response.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
        ui.painter().rect_filled(
            egui::Rect::from_min_max(
                egui::pos2(left_rect.left(), left_rect.top() + 3.0),
                egui::pos2(left_rect.right(), left_rect.bottom() - 3.0),
            ),
            CornerRadius::same(9),
            palette.panel_hover,
        );
    }
    if plus_response.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
        ui.painter()
            .rect_filled(plus_rect, CornerRadius::same(9), palette.accent_soft);
    }
    let painter = ui.painter().clone();
    let center_y = rect.center().y;
    let chevron_center = Pos2::new(rect.left() + 12.0, center_y);
    let chevron_stroke = Stroke::new(1.6, palette.text_muted);
    if open {
        painter.line_segment(
            [
                chevron_center + Vec2::new(-4.5, -2.2),
                chevron_center + Vec2::new(0.0, 2.4),
            ],
            chevron_stroke,
        );
        painter.line_segment(
            [
                chevron_center + Vec2::new(0.0, 2.4),
                chevron_center + Vec2::new(4.5, -2.2),
            ],
            chevron_stroke,
        );
    } else {
        painter.line_segment(
            [
                chevron_center + Vec2::new(-2.2, -4.5),
                chevron_center + Vec2::new(2.4, 0.0),
            ],
            chevron_stroke,
        );
        painter.line_segment(
            [
                chevron_center + Vec2::new(2.4, 0.0),
                chevron_center + Vec2::new(-2.2, 4.5),
            ],
            chevron_stroke,
        );
    }
    painter.circle_filled(Pos2::new(rect.left() + 30.0, center_y), 4.0, color);
    painter.text(
        Pos2::new(rect.left() + 42.0, center_y),
        Align2::LEFT_CENTER,
        label,
        FontId::new(14.0, semibold_family()),
        palette.text,
    );
    let plus_color = if plus_response.hovered() {
        palette.accent
    } else {
        palette.text_secondary
    };
    let plus_stroke = Stroke::new(1.7, plus_color);
    painter.line_segment(
        [
            plus_rect.center() + Vec2::new(-6.0, 0.0),
            plus_rect.center() + Vec2::new(6.0, 0.0),
        ],
        plus_stroke,
    );
    painter.line_segment(
        [
            plus_rect.center() + Vec2::new(0.0, -6.0),
            plus_rect.center() + Vec2::new(0.0, 6.0),
        ],
        plus_stroke,
    );
    (left_response.clicked(), plus_response.clicked())
}

fn paint_brand_icon(painter: &egui::Painter, rect: egui::Rect, color: Color32, stroke_width: f32) {
    let p = |x: f32, y: f32| {
        Pos2::new(
            rect.left() + rect.width() * x,
            rect.top() + rect.height() * y,
        )
    };
    let stroke = Stroke::new(stroke_width, color);
    let points = vec![
        p(0.04, 0.72),
        p(0.28, 0.50),
        p(0.50, 0.62),
        p(0.72, 0.28),
        p(0.96, 0.42),
    ];
    painter.add(Shape::line(points.clone(), stroke));
    painter.line_segment(
        [p(0.04, 0.95), p(0.96, 0.95)],
        Stroke::new(stroke_width * 0.9, color),
    );
    for point in [points[1], points[2], points[3]] {
        painter.circle_filled(point, stroke_width * 0.9, color);
    }
}

fn paint_nav_icon(painter: &egui::Painter, rect: egui::Rect, icon: NavIcon, color: Color32) {
    let stroke = Stroke::new(1.7, color);
    match icon {
        NavIcon::Allocation => {
            let center = rect.center();
            let radius = rect.width() * 0.38;
            let mut points = Vec::new();
            for i in 0..=28 {
                let angle = -std::f32::consts::FRAC_PI_2
                    + (i as f32 / 28.0) * (std::f32::consts::TAU * 0.78);
                points.push(center + Vec2::new(angle.cos(), angle.sin()) * radius);
            }
            painter.add(Shape::line(points, stroke));
            painter.line_segment([center, center + Vec2::new(0.0, -radius)], stroke);
            let angle = -std::f32::consts::FRAC_PI_2 + std::f32::consts::TAU * 0.78;
            painter.line_segment(
                [
                    center,
                    center + Vec2::new(angle.cos(), angle.sin()) * radius,
                ],
                stroke,
            );
        }
        NavIcon::Performance => {
            let bottom = rect.bottom() - rect.height() * 0.18;
            for (x, top) in [(0.25, 0.55), (0.50, 0.32), (0.75, 0.45)] {
                let px = rect.left() + rect.width() * x;
                let py = rect.top() + rect.height() * top;
                painter.line_segment([Pos2::new(px, bottom), Pos2::new(px, py)], stroke);
            }
        }
        NavIcon::Market => {
            let p = |x: f32, y: f32| {
                Pos2::new(
                    rect.left() + rect.width() * x,
                    rect.top() + rect.height() * y,
                )
            };
            let points = vec![p(0.08, 0.74), p(0.38, 0.48), p(0.58, 0.60), p(0.88, 0.28)];
            painter.add(Shape::line(points, stroke));
            painter.line_segment([p(0.88, 0.28), p(0.76, 0.28)], stroke);
            painter.line_segment([p(0.88, 0.28), p(0.88, 0.40)], stroke);
        }
        NavIcon::Settings => {
            let center = rect.center();
            let radius = rect.width() * 0.22;
            painter.circle_stroke(center, radius, stroke);
            for i in 0..8 {
                let angle = i as f32 * std::f32::consts::TAU / 8.0;
                let direction = Vec2::new(angle.cos(), angle.sin());
                painter.line_segment(
                    [
                        center + direction * (radius + 2.0),
                        center + direction * (radius + 5.0),
                    ],
                    stroke,
                );
            }
        }
    }
}
