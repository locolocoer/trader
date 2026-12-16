use crate::config::ThemeMode;
use egui::epaint::Shadow;
use egui::{
    Color32, Context, FontData, FontDefinitions, FontFamily, FontId, Stroke, TextStyle, Theme,
    ThemePreference, Visuals,
};
use std::sync::Arc;

#[derive(Debug, Clone, Copy)]
pub struct Palette {
    pub bg: Color32,
    pub panel: Color32,
    pub panel_soft: Color32,
    pub panel_hover: Color32,
    pub border: Color32,
    pub divider: Color32,
    pub text: Color32,
    pub text_secondary: Color32,
    pub text_muted: Color32,
    pub accent: Color32,
    pub accent_soft: Color32,
    pub accent_soft_strong: Color32,
    pub accent_border: Color32,
    pub positive: Color32,
    pub positive_soft: Color32,
    pub negative: Color32,
    pub negative_soft: Color32,
    pub warning: Color32,
    pub warning_soft: Color32,
    pub warning_border: Color32,
}

impl Palette {
    pub fn for_dark(dark: bool) -> Self {
        if dark {
            Self {
                bg: Color32::from_rgb(17, 18, 20),
                panel: Color32::from_rgb(28, 28, 30),
                panel_soft: Color32::from_rgb(35, 35, 38),
                panel_hover: Color32::from_rgb(46, 46, 51),
                border: Color32::from_rgb(54, 54, 60),
                divider: Color32::from_rgb(38, 38, 42),
                text: Color32::from_rgb(245, 245, 247),
                text_secondary: Color32::from_rgb(176, 176, 184),
                text_muted: Color32::from_rgb(126, 126, 134),
                accent: Color32::from_rgb(110, 168, 255),
                accent_soft: Color32::from_rgba_unmultiplied(110, 168, 255, 28),
                accent_soft_strong: Color32::from_rgba_unmultiplied(110, 168, 255, 48),
                accent_border: Color32::from_rgba_unmultiplied(110, 168, 255, 85),
                positive: Color32::from_rgb(48, 209, 88),
                positive_soft: Color32::from_rgba_unmultiplied(48, 209, 88, 28),
                negative: Color32::from_rgb(255, 107, 107),
                negative_soft: Color32::from_rgba_unmultiplied(255, 107, 107, 28),
                warning: Color32::from_rgb(255, 214, 10),
                warning_soft: Color32::from_rgba_unmultiplied(255, 214, 10, 26),
                warning_border: Color32::from_rgba_unmultiplied(255, 214, 10, 60),
            }
        } else {
            Self {
                bg: Color32::from_rgb(245, 245, 247),
                panel: Color32::from_rgb(255, 255, 255),
                panel_soft: Color32::from_rgb(248, 248, 250),
                panel_hover: Color32::from_rgb(242, 244, 248),
                border: Color32::from_rgb(229, 231, 235),
                divider: Color32::from_rgb(237, 239, 243),
                text: Color32::from_rgb(29, 29, 31),
                text_secondary: Color32::from_rgb(107, 111, 118),
                text_muted: Color32::from_rgb(142, 142, 147),
                accent: Color32::from_rgb(47, 111, 235),
                accent_soft: Color32::from_rgba_unmultiplied(47, 111, 235, 18),
                accent_soft_strong: Color32::from_rgba_unmultiplied(47, 111, 235, 34),
                accent_border: Color32::from_rgba_unmultiplied(47, 111, 235, 55),
                positive: Color32::from_rgb(31, 122, 52),
                positive_soft: Color32::from_rgba_unmultiplied(31, 122, 52, 18),
                negative: Color32::from_rgb(180, 35, 24),
                negative_soft: Color32::from_rgba_unmultiplied(180, 35, 24, 18),
                warning: Color32::from_rgb(154, 74, 7),
                warning_soft: Color32::from_rgba_unmultiplied(180, 83, 9, 18),
                warning_border: Color32::from_rgba_unmultiplied(180, 83, 9, 50),
            }
        }
    }

    pub fn tone(self, value: f64) -> Color32 {
        if value > 0.0 {
            self.positive
        } else if value < 0.0 {
            self.negative
        } else {
            self.text
        }
    }
}

pub fn install_fonts(ctx: &Context) {
    let mut fonts = FontDefinitions::default();
    let candidates = [
        r"C:\Windows\Fonts\msyh.ttc",
        r"C:\Windows\Fonts\msyh.ttf",
        r"C:\Windows\Fonts\Deng.ttf",
        r"C:\Windows\Fonts\simhei.ttf",
        r"C:\Windows\Fonts\NotoSansSC-VF.ttf",
    ];
    for path in candidates {
        let Ok(bytes) = std::fs::read(path) else {
            continue;
        };
        let data = FontData::from_blob(Arc::new(bytes), 0);
        fonts.font_data.insert("cjk".to_owned(), Arc::new(data));
        for family in [FontFamily::Proportional, FontFamily::Monospace] {
            fonts
                .families
                .entry(family)
                .or_default()
                .push("cjk".to_owned());
        }
        break;
    }
    ctx.set_fonts(fonts);
}

pub fn install_style(ctx: &Context) {
    ctx.all_styles_mut(|style| {
        let dark = style.visuals.dark_mode;
        let palette = Palette::for_dark(dark);
        let mut visuals = if dark {
            Visuals::dark()
        } else {
            Visuals::light()
        };
        visuals.panel_fill = palette.bg;
        visuals.window_fill = palette.panel;
        visuals.extreme_bg_color = palette.panel_soft;
        visuals.faint_bg_color = palette.panel_soft;
        visuals.hyperlink_color = palette.accent;
        visuals.window_stroke = Stroke::new(1.0, palette.border);
        visuals.selection.bg_fill = palette.accent_soft_strong;
        visuals.selection.stroke = Stroke::new(1.0, palette.accent);
        visuals.widgets.noninteractive.weak_bg_fill = palette.panel;
        visuals.widgets.noninteractive.bg_fill = palette.panel;
        visuals.widgets.noninteractive.bg_stroke = Stroke::new(1.0, palette.divider);
        visuals.widgets.noninteractive.fg_stroke = Stroke::new(1.0, palette.text_secondary);
        visuals.widgets.noninteractive.corner_radius = egui::CornerRadius::same(8);
        visuals.widgets.inactive.weak_bg_fill = palette.panel_soft;
        visuals.widgets.inactive.bg_fill = palette.panel_soft;
        visuals.widgets.inactive.bg_stroke = Stroke::new(1.0, palette.border);
        visuals.widgets.inactive.fg_stroke = Stroke::new(1.0, palette.text);
        visuals.widgets.inactive.corner_radius = egui::CornerRadius::same(8);
        visuals.widgets.hovered.weak_bg_fill = palette.panel_hover;
        visuals.widgets.hovered.bg_fill = palette.panel_hover;
        visuals.widgets.hovered.bg_stroke = Stroke::new(1.0, palette.accent_border);
        visuals.widgets.hovered.fg_stroke = Stroke::new(1.5, palette.text);
        visuals.widgets.hovered.corner_radius = egui::CornerRadius::same(8);
        visuals.widgets.active.weak_bg_fill = palette.accent_soft_strong;
        visuals.widgets.active.bg_fill = palette.accent_soft_strong;
        visuals.widgets.active.bg_stroke = Stroke::new(1.0, palette.accent);
        visuals.widgets.active.fg_stroke = Stroke::new(1.5, palette.text);
        visuals.widgets.active.corner_radius = egui::CornerRadius::same(8);
        visuals.widgets.open.weak_bg_fill = palette.accent_soft;
        visuals.widgets.open.bg_fill = palette.accent_soft;
        visuals.widgets.open.bg_stroke = Stroke::new(1.0, palette.accent_border);
        visuals.widgets.open.fg_stroke = Stroke::new(1.0, palette.text);
        visuals.widgets.open.corner_radius = egui::CornerRadius::same(8);
        visuals.window_shadow = Shadow {
            offset: [0, 8],
            blur: 24,
            spread: 0,
            color: Color32::from_black_alpha(if dark { 96 } else { 28 }),
        };
        style.visuals = visuals;
        style.spacing.item_spacing = egui::vec2(8.0, 7.0);
        style.spacing.button_padding = egui::vec2(10.0, 5.0);
        style.spacing.window_margin = egui::Margin::same(16);
        style.spacing.interact_size.y = 30.0;
        style.spacing.combo_width = 130.0;
        style.spacing.scroll.bar_width = 8.0;
        style
            .text_styles
            .insert(TextStyle::Heading, FontId::proportional(25.0));
        style
            .text_styles
            .insert(TextStyle::Body, FontId::proportional(14.0));
        style
            .text_styles
            .insert(TextStyle::Button, FontId::proportional(14.0));
        style
            .text_styles
            .insert(TextStyle::Small, FontId::proportional(11.5));
        style
            .text_styles
            .insert(TextStyle::Monospace, FontId::monospace(13.0));
    });
}

pub fn apply_theme(ctx: &Context, mode: ThemeMode) {
    ctx.set_theme(match mode {
        ThemeMode::Light => ThemePreference::Light,
        ThemeMode::Dark => ThemePreference::Dark,
        ThemeMode::System => ThemePreference::System,
    });
}

pub fn is_dark(ctx: &Context, mode: ThemeMode) -> bool {
    match mode {
        ThemeMode::Light => false,
        ThemeMode::Dark => true,
        ThemeMode::System => ctx.system_theme() == Some(Theme::Dark),
    }
}

pub fn palette(ctx: &Context, mode: ThemeMode) -> Palette {
    Palette::for_dark(is_dark(ctx, mode))
}
