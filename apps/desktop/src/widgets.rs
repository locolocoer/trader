use crate::theme::Palette;
use eframe::egui::{
    self, Align, Align2, Color32, CursorIcon, FontId, Frame, Layout, Margin, Response, RichText,
    Sense, Stroke, Ui, Vec2,
};

pub fn card_frame(palette: Palette) -> Frame {
    Frame::NONE
        .fill(palette.panel)
        .stroke(Stroke::new(1.0, palette.border))
        .corner_radius(egui::CornerRadius::same(12))
        .inner_margin(Margin::same(16))
}

pub fn soft_frame(palette: Palette) -> Frame {
    Frame::NONE
        .fill(palette.panel_soft)
        .stroke(Stroke::new(1.0, palette.border))
        .corner_radius(egui::CornerRadius::same(10))
        .inner_margin(Margin::same(12))
}

pub fn pill(ui: &mut Ui, text: impl Into<String>, bg: Color32, fg: Color32) {
    Frame::NONE
        .fill(bg)
        .corner_radius(egui::CornerRadius::same(12))
        .inner_margin(Margin::symmetric(8, 3))
        .show(ui, |ui| {
            ui.add(egui::Label::new(
                RichText::new(text.into()).size(11.0).color(fg),
            ));
        });
}

pub fn primary_button(ui: &mut Ui, palette: Palette, text: impl Into<String>) -> Response {
    ui.add(
        egui::Button::new(RichText::new(text).color(Color32::WHITE).size(13.5))
            .fill(palette.accent)
            .stroke(Stroke::NONE)
            .corner_radius(egui::CornerRadius::same(8)),
    )
}

pub fn secondary_button(ui: &mut Ui, palette: Palette, text: impl Into<String>) -> Response {
    ui.add(
        egui::Button::new(RichText::new(text).size(13.0).color(palette.text))
            .fill(palette.panel)
            .stroke(Stroke::new(1.0, palette.border))
            .corner_radius(egui::CornerRadius::same(8)),
    )
}

pub fn danger_button(ui: &mut Ui, palette: Palette, text: impl Into<String>) -> Response {
    ui.add(
        egui::Button::new(RichText::new(text).size(13.0).color(palette.negative))
            .fill(palette.panel)
            .stroke(Stroke::new(1.0, palette.border))
            .corner_radius(egui::CornerRadius::same(8)),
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
    ui.horizontal(|ui| {
        ui.vertical(|ui| {
            ui.label(
                RichText::new(eyebrow)
                    .size(11.0)
                    .strong()
                    .color(palette.accent),
            );
            ui.add_space(1.0);
            ui.add(egui::Label::new(
                RichText::new(title).size(25.0).strong().color(palette.text),
            ));
            ui.add_space(1.0);
            ui.add(egui::Label::new(
                RichText::new(subtitle)
                    .size(12.0)
                    .color(palette.text_secondary),
            ));
        });
        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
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
    card_frame(palette).show(ui, |ui| {
        ui.set_min_width(120.0);
        ui.label(
            RichText::new(label)
                .size(11.5)
                .color(palette.text_secondary),
        );
        ui.add(egui::Label::new(
            RichText::new(value)
                .size(22.0)
                .strong()
                .color(value_color.unwrap_or(palette.text)),
        ));
        ui.add(
            egui::Label::new(RichText::new(subtitle).size(11.0).color(palette.text_muted)).wrap(),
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
    soft_frame(palette).show(ui, |ui| {
        ui.set_min_width(105.0);
        ui.label(RichText::new(label).size(11.0).color(palette.text_muted));
        ui.add(egui::Label::new(
            RichText::new(value)
                .size(17.0)
                .strong()
                .color(value_color.unwrap_or(palette.text)),
        ));
        ui.add(
            egui::Label::new(RichText::new(subtitle).size(10.5).color(palette.text_muted)).wrap(),
        );
    });
}

pub fn banner(ui: &mut Ui, palette: Palette, message: &str, error: bool) {
    let (fill, stroke, color) = if error {
        (palette.negative_soft, palette.negative, palette.negative)
    } else {
        (palette.accent_soft, palette.accent_border, palette.accent)
    };
    Frame::NONE
        .fill(fill)
        .stroke(Stroke::new(1.0, stroke))
        .corner_radius(egui::CornerRadius::same(9))
        .inner_margin(Margin::symmetric(12, 8))
        .show(ui, |ui| {
            ui.add(egui::Label::new(RichText::new(message).size(12.0).color(color)).wrap());
        });
}

pub fn empty_panel(ui: &mut Ui, palette: Palette, title: &str, message: &str) {
    card_frame(palette).show(ui, |ui| {
        ui.set_min_height(230.0);
        ui.vertical_centered(|ui| {
            ui.add_space(46.0);
            ui.add(egui::Label::new(
                RichText::new(title).size(18.0).strong().color(palette.text),
            ));
            ui.add_space(6.0);
            ui.add(
                egui::Label::new(
                    RichText::new(message)
                        .size(12.0)
                        .color(palette.text_secondary),
                )
                .wrap(),
            );
        });
    });
}

pub fn field_label(ui: &mut Ui, palette: Palette, label: &str) {
    ui.label(
        RichText::new(label)
            .size(12.0)
            .color(palette.text_secondary),
    );
}

pub fn field_hint(ui: &mut Ui, palette: Palette, text: &str) {
    ui.add(egui::Label::new(RichText::new(text).size(11.0).color(palette.text_muted)).wrap());
}

pub fn field_error(ui: &mut Ui, palette: Palette, text: &str) {
    ui.add(egui::Label::new(RichText::new(text).size(11.5).color(palette.negative)).wrap());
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
    let (rect, response) = ui.allocate_exact_size(Vec2::new(width, 54.0), Sense::click());
    let response = response.on_hover_cursor(CursorIcon::PointingHand);
    let painter = ui.painter_at(rect);
    if active {
        painter.rect_filled(rect, egui::CornerRadius::same(8), palette.accent_soft);
        painter.rect_stroke(
            rect,
            egui::CornerRadius::same(8),
            Stroke::new(1.0, palette.accent_border),
            egui::StrokeKind::Inside,
        );
    } else if response.hovered() {
        painter.rect_filled(rect, egui::CornerRadius::same(8), palette.panel_hover);
    }
    let left_clip =
        egui::Rect::from_min_max(rect.min, egui::pos2(rect.right() - 128.0, rect.bottom()));
    let left_painter = ui.painter().with_clip_rect(left_clip);
    left_painter.text(
        egui::pos2(rect.left() + 10.0, rect.top() + 9.0),
        Align2::LEFT_TOP,
        title,
        FontId::proportional(13.0),
        palette.text,
    );
    left_painter.text(
        egui::pos2(rect.left() + 10.0, rect.top() + 28.0),
        Align2::LEFT_TOP,
        subtitle,
        FontId::proportional(11.0),
        palette.text_muted,
    );
    painter.text(
        egui::pos2(rect.right() - 10.0, rect.top() + 7.0),
        Align2::RIGHT_TOP,
        value,
        FontId::proportional(12.5),
        palette.text,
    );
    painter.text(
        egui::pos2(rect.right() - 10.0, rect.top() + 23.0),
        Align2::RIGHT_TOP,
        change,
        FontId::proportional(11.0),
        change_color,
    );
    painter.text(
        egui::pos2(rect.right() - 10.0, rect.top() + 38.0),
        Align2::RIGHT_TOP,
        today,
        FontId::proportional(10.5),
        today_color,
    );
    response
}

pub fn nav_item(
    ui: &mut Ui,
    palette: Palette,
    label: &str,
    symbol: &str,
    active: bool,
) -> Response {
    let text = format!("{symbol}   {label}");
    ui.add_sized(
        Vec2::new(ui.available_width(), 34.0),
        egui::Button::new(RichText::new(text).size(13.0).color(if active {
            palette.accent
        } else {
            palette.text_secondary
        }))
        .fill(if active {
            palette.accent_soft
        } else {
            Color32::TRANSPARENT
        })
        .stroke(Stroke::NONE)
        .corner_radius(egui::CornerRadius::same(8)),
    )
}
