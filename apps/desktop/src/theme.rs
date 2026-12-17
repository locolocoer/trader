use crate::config::ThemeMode;
use egui::epaint::Shadow;
use egui::{
    Color32, Context, FontData, FontDefinitions, FontFamily, FontId, RichText, Stroke, TextStyle,
    Theme, ThemePreference, Visuals,
};
use std::sync::Arc;

#[derive(Debug, Clone, Copy)]
pub struct Palette {
    pub dark: bool,
    pub bg: Color32,
    pub sidebar_bg: Color32,
    pub panel: Color32,
    pub panel_soft: Color32,
    pub input: Color32,
    pub panel_hover: Color32,
    pub border: Color32,
    pub border_strong: Color32,
    pub divider: Color32,
    pub text: Color32,
    pub text_secondary: Color32,
    pub text_muted: Color32,
    pub accent: Color32,
    pub accent_strong: Color32,
    pub accent_soft: Color32,
    pub accent_soft_strong: Color32,
    pub accent_border: Color32,
    pub accent_border_strong: Color32,
    pub positive: Color32,
    pub positive_soft: Color32,
    pub negative: Color32,
    pub negative_soft: Color32,
    pub negative_border: Color32,
    pub warning: Color32,
    pub warning_soft: Color32,
    pub warning_border: Color32,
    pub backdrop: Color32,
    pub control_knob: Color32,
    pub shadow_card: Color32,
    pub shadow_panel: Color32,
    pub shadow_modal: Color32,
    pub chart_grid: Color32,
    pub chart_ref: Color32,
    pub chart_price: Color32,
    pub chart_ma20: Color32,
    pub chart_ma50: Color32,
    pub chart_prev: Color32,
}

impl Palette {
    pub fn for_dark(dark: bool) -> Self {
        if dark {
            Self {
                dark,
                bg: Color32::from_rgb(0x14, 0x14, 0x16),
                sidebar_bg: Color32::from_rgb(0x1b, 0x1b, 0x1f),
                panel: Color32::from_rgb(0x1b, 0x1b, 0x1f),
                panel_soft: Color32::from_rgb(0x20, 0x20, 0x25),
                input: Color32::from_rgb(0x26, 0x26, 0x2b),
                panel_hover: Color32::from_rgba_unmultiplied(255, 255, 255, 15),
                border: Color32::from_rgb(0x2b, 0x2b, 0x32),
                border_strong: Color32::from_rgb(0x3a, 0x3a, 0x43),
                divider: Color32::from_rgba_unmultiplied(255, 255, 255, 14),
                text: Color32::from_rgb(0xf3, 0xf3, 0xf6),
                text_secondary: Color32::from_rgb(0xa8, 0xa8, 0xb0),
                text_muted: Color32::from_rgb(0x8e, 0x8e, 0x93),
                accent: Color32::from_rgb(0x40, 0x9c, 0xff),
                accent_strong: Color32::from_rgb(0x00, 0x71, 0xe3),
                accent_soft: Color32::from_rgba_unmultiplied(64, 156, 255, 36),
                accent_soft_strong: Color32::from_rgba_unmultiplied(64, 156, 255, 56),
                accent_border: Color32::from_rgba_unmultiplied(64, 156, 255, 82),
                accent_border_strong: Color32::from_rgba_unmultiplied(64, 156, 255, 128),
                positive: Color32::from_rgb(0x30, 0xd1, 0x58),
                positive_soft: Color32::from_rgba_unmultiplied(48, 209, 88, 31),
                negative: Color32::from_rgb(0xff, 0x5a, 0x50),
                negative_soft: Color32::from_rgba_unmultiplied(255, 69, 58, 31),
                negative_border: Color32::from_rgba_unmultiplied(255, 69, 58, 77),
                warning: Color32::from_rgb(0xff, 0xd6, 0x0a),
                warning_soft: Color32::from_rgba_unmultiplied(255, 214, 10, 31),
                warning_border: Color32::from_rgba_unmultiplied(255, 214, 10, 66),
                backdrop: Color32::from_rgba_unmultiplied(0, 0, 0, 153),
                control_knob: Color32::WHITE,
                shadow_card: Color32::from_rgba_unmultiplied(0, 0, 0, 64),
                shadow_panel: Color32::from_rgba_unmultiplied(0, 0, 0, 71),
                shadow_modal: Color32::from_rgba_unmultiplied(0, 0, 0, 128),
                chart_grid: Color32::from_rgba_unmultiplied(255, 255, 255, 20),
                chart_ref: Color32::from_rgb(0x8e, 0x8e, 0x93),
                chart_price: Color32::from_rgb(0x40, 0x9c, 0xff),
                chart_ma20: Color32::from_rgb(0xff, 0xd6, 0x0a),
                chart_ma50: Color32::from_rgb(0x64, 0xa8, 0xff),
                chart_prev: Color32::from_rgb(0xff, 0xd6, 0x0a),
            }
        } else {
            Self {
                dark,
                bg: Color32::from_rgb(0xf5, 0xf5, 0xf7),
                sidebar_bg: Color32::from_rgb(0xfb, 0xfb, 0xfd),
                panel: Color32::from_rgb(0xff, 0xff, 0xff),
                panel_soft: Color32::from_rgb(0xf9, 0xf9, 0xfb),
                input: Color32::from_rgb(0xf2, 0xf2, 0xf7),
                panel_hover: Color32::from_rgba_unmultiplied(0, 0, 0, 12),
                border: Color32::from_rgb(0xe5, 0xe5, 0xea),
                border_strong: Color32::from_rgb(0xd1, 0xd1, 0xd6),
                divider: Color32::from_rgba_unmultiplied(0, 0, 0, 15),
                text: Color32::from_rgb(0x1d, 0x1d, 0x1f),
                text_secondary: Color32::from_rgb(0x4b, 0x4b, 0x50),
                text_muted: Color32::from_rgb(0x6e, 0x6e, 0x73),
                accent: Color32::from_rgb(0x00, 0x66, 0xcc),
                accent_strong: Color32::from_rgb(0x00, 0x71, 0xe3),
                accent_soft: Color32::from_rgba_unmultiplied(0, 102, 204, 26),
                accent_soft_strong: Color32::from_rgba_unmultiplied(0, 102, 204, 41),
                accent_border: Color32::from_rgba_unmultiplied(0, 102, 204, 66),
                accent_border_strong: Color32::from_rgba_unmultiplied(0, 102, 204, 107),
                positive: Color32::from_rgb(0x1f, 0x7a, 0x34),
                positive_soft: Color32::from_rgba_unmultiplied(31, 122, 52, 20),
                negative: Color32::from_rgb(0xd7, 0x00, 0x15),
                negative_soft: Color32::from_rgba_unmultiplied(215, 0, 21, 20),
                negative_border: Color32::from_rgba_unmultiplied(215, 0, 21, 61),
                warning: Color32::from_rgb(0x9a, 0x4a, 0x07),
                warning_soft: Color32::from_rgba_unmultiplied(180, 83, 9, 20),
                warning_border: Color32::from_rgba_unmultiplied(180, 83, 9, 61),
                backdrop: Color32::from_rgba_unmultiplied(0, 0, 0, 71),
                control_knob: Color32::WHITE,
                shadow_card: Color32::from_rgba_unmultiplied(0, 0, 0, 10),
                shadow_panel: Color32::from_rgba_unmultiplied(0, 0, 0, 18),
                shadow_modal: Color32::from_rgba_unmultiplied(0, 0, 0, 56),
                chart_grid: Color32::from_rgba_unmultiplied(0, 0, 0, 20),
                chart_ref: Color32::from_rgb(0x86, 0x86, 0x8b),
                chart_price: Color32::from_rgb(0x00, 0x71, 0xe3),
                chart_ma20: Color32::from_rgb(0xb4, 0x53, 0x09),
                chart_ma50: Color32::from_rgb(0x70, 0x48, 0xe8),
                chart_prev: Color32::from_rgb(0xb4, 0x53, 0x09),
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

    pub fn shadow_card(self) -> Shadow {
        Shadow {
            offset: [0, 1],
            blur: 2,
            spread: 0,
            color: self.shadow_card,
        }
    }

    pub fn shadow_panel(self) -> Shadow {
        if self.dark {
            Shadow {
                offset: [0, 18],
                blur: 46,
                spread: 0,
                color: self.shadow_panel,
            }
        } else {
            Shadow {
                offset: [0, 10],
                blur: 30,
                spread: 0,
                color: self.shadow_panel,
            }
        }
    }

    pub fn shadow_modal(self) -> Shadow {
        Shadow {
            offset: [0, 24],
            blur: 80,
            spread: 0,
            color: self.shadow_modal,
        }
    }
}

pub fn semibold_family() -> FontFamily {
    FontFamily::Name("semibold".into())
}

pub trait RichTextExt {
    fn semibold(self) -> Self;
}

impl RichTextExt for RichText {
    fn semibold(self) -> Self {
        self.family(semibold_family())
    }
}

fn read_font(candidates: &[&str]) -> Option<Arc<FontData>> {
    for path in candidates {
        if let Ok(bytes) = std::fs::read(path) {
            return Some(Arc::new(FontData::from_blob(Arc::new(bytes), 0)));
        }
    }
    None
}

pub fn install_fonts(ctx: &Context) {
    let mut fonts = FontDefinitions::default();
    let default_prop = fonts
        .families
        .get(&FontFamily::Proportional)
        .cloned()
        .unwrap_or_default();
    let default_mono = fonts
        .families
        .get(&FontFamily::Monospace)
        .cloned()
        .unwrap_or_default();

    let latin = read_font(&[
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\SegUIVar.ttf",
    ]);
    let latin_semibold = read_font(&[
        r"C:\Windows\Fonts\seguisb.ttf",
        r"C:\Windows\Fonts\segoeuib.ttf",
    ]);
    let cjk = read_font(&[
        r"C:\Windows\Fonts\msyh.ttc",
        r"C:\Windows\Fonts\msyh.ttf",
        r"C:\Windows\Fonts\Deng.ttf",
        r"C:\Windows\Fonts\simhei.ttf",
        r"C:\Windows\Fonts\NotoSansSC-VF.ttf",
    ]);
    let cjk_semibold = read_font(&[
        r"C:\Windows\Fonts\msyhbd.ttc",
        r"C:\Windows\Fonts\msyhbd.ttf",
        r"C:\Windows\Fonts\msyh.ttc",
    ]);

    let mut proportional = Vec::new();
    let mut semibold = Vec::new();
    let mut monospace = default_mono;

    if let Some(font) = latin {
        fonts.font_data.insert("latin".to_owned(), font);
        proportional.push("latin".to_owned());
        semibold.push("latin".to_owned());
    }
    if let Some(font) = latin_semibold {
        fonts.font_data.insert("latin-semibold".to_owned(), font);
        semibold.insert(0, "latin-semibold".to_owned());
    }
    if let Some(font) = cjk {
        fonts.font_data.insert("cjk".to_owned(), font);
        proportional.push("cjk".to_owned());
        monospace.push("cjk".to_owned());
    }
    if let Some(font) = cjk_semibold {
        fonts.font_data.insert("cjk-semibold".to_owned(), font);
        semibold.push("cjk-semibold".to_owned());
    }
    if fonts.font_data.contains_key("cjk") {
        semibold.push("cjk".to_owned());
    }

    if proportional.is_empty() {
        proportional = default_prop.clone();
    } else {
        proportional.extend(default_prop.clone());
    }
    if semibold.is_empty() {
        semibold = default_prop.clone();
    } else {
        semibold.extend(default_prop);
    }
    fonts
        .families
        .insert(FontFamily::Proportional, proportional);
    fonts.families.insert(FontFamily::Monospace, monospace);
    fonts.families.insert(semibold_family(), semibold);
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
        visuals.override_text_color = Some(palette.text);
        visuals.panel_fill = palette.bg;
        visuals.window_fill = palette.panel;
        visuals.extreme_bg_color = palette.input;
        visuals.faint_bg_color = palette.panel_soft;
        visuals.hyperlink_color = palette.accent;
        visuals.window_stroke = Stroke::new(1.0, palette.border);
        visuals.window_corner_radius = egui::CornerRadius::same(16);
        visuals.menu_corner_radius = egui::CornerRadius::same(12);
        visuals.window_shadow = palette.shadow_modal();
        visuals.popup_shadow = palette.shadow_card();
        visuals.selection.bg_fill = palette.accent_soft_strong;
        visuals.selection.stroke = Stroke::new(1.0, palette.accent);
        visuals.text_cursor.stroke = Stroke::new(2.0, palette.accent);

        visuals.widgets.noninteractive.weak_bg_fill = palette.panel;
        visuals.widgets.noninteractive.bg_fill = palette.panel;
        visuals.widgets.noninteractive.bg_stroke = Stroke::new(1.0, palette.divider);
        visuals.widgets.noninteractive.fg_stroke = Stroke::new(1.0, palette.text_secondary);
        visuals.widgets.noninteractive.corner_radius = egui::CornerRadius::same(8);

        visuals.widgets.inactive.weak_bg_fill = palette.input;
        visuals.widgets.inactive.bg_fill = palette.input;
        visuals.widgets.inactive.bg_stroke = Stroke::new(1.0, palette.border);
        visuals.widgets.inactive.fg_stroke = Stroke::new(1.0, palette.text);
        visuals.widgets.inactive.corner_radius = egui::CornerRadius::same(8);

        visuals.widgets.hovered.weak_bg_fill = palette.input;
        visuals.widgets.hovered.bg_fill = palette.input;
        visuals.widgets.hovered.bg_stroke = Stroke::new(1.0, palette.border_strong);
        visuals.widgets.hovered.fg_stroke = Stroke::new(1.0, palette.text);
        visuals.widgets.hovered.corner_radius = egui::CornerRadius::same(8);

        visuals.widgets.active.weak_bg_fill = palette.accent_soft_strong;
        visuals.widgets.active.bg_fill = palette.accent_soft_strong;
        visuals.widgets.active.bg_stroke = Stroke::new(1.0, palette.accent);
        visuals.widgets.active.fg_stroke = Stroke::new(1.0, palette.text);
        visuals.widgets.active.corner_radius = egui::CornerRadius::same(8);

        visuals.widgets.open.weak_bg_fill = palette.input;
        visuals.widgets.open.bg_fill = palette.input;
        visuals.widgets.open.bg_stroke = Stroke::new(1.0, palette.accent);
        visuals.widgets.open.fg_stroke = Stroke::new(1.0, palette.text);
        visuals.widgets.open.corner_radius = egui::CornerRadius::same(8);

        style.visuals = visuals;
        style.spacing.item_spacing = egui::vec2(8.0, 8.0);
        style.spacing.button_padding = egui::vec2(12.0, 7.0);
        style.spacing.window_margin = egui::Margin::same(16);
        style.spacing.interact_size = egui::vec2(32.0, 32.0);
        style.spacing.combo_width = 130.0;
        style.spacing.scroll.bar_width = 8.0;
        style
            .text_styles
            .insert(TextStyle::Heading, FontId::new(27.0, semibold_family()));
        style
            .text_styles
            .insert(TextStyle::Body, FontId::proportional(14.0));
        style
            .text_styles
            .insert(TextStyle::Button, FontId::proportional(13.5));
        style
            .text_styles
            .insert(TextStyle::Small, FontId::proportional(12.0));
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
