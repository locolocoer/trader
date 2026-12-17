use crate::app::{App, UpdatePhase, REPORT_BUGS_URL};
use crate::config::ThemeMode;
use crate::theme::{Palette, RichTextExt};
use crate::update;
use crate::widgets;
use eframe::egui::{self, Align, Layout, RichText, Ui};

pub fn render(app: &mut App, ui: &mut Ui, palette: Palette) {
    let context = ui.ctx().clone();
    widgets::page_header(
        ui,
        palette,
        "SETTINGS",
        "设置",
        "账户、外观与数据来源。",
        |_ui| {},
    );

    widgets::card_frame(palette).show(ui, |ui| {
        ui.set_width(ui.available_width());
        ui.label(
            RichText::new("外观")
                .size(15.0)
                .semibold()
                .color(palette.text),
        );
        widgets::field_hint(
            ui,
            palette,
            "默认使用浅色外观；可以切换深色，或跟随系统显示设置。",
        );
        ui.add_space(8.0);
        let mut selected_theme = app.theme_mode;
        if widgets::segmented(
            ui,
            palette,
            "settings_theme",
            &[
                (ThemeMode::Light, "浅色"),
                (ThemeMode::Dark, "深色"),
                (ThemeMode::System, "跟随系统"),
            ],
            &mut selected_theme,
            false,
        ) && selected_theme != app.theme_mode
        {
            app.set_theme_mode(&context, selected_theme);
        }
    });
    ui.add_space(16.0);

    ui.columns(2, |columns| {
        widgets::card_frame(palette).show(&mut columns[0], |ui| {
            ui.set_width(ui.available_width());
            ui.label(
                RichText::new("账户")
                    .size(15.0)
                    .semibold()
                    .color(palette.text),
            );
            widgets::field_hint(ui, palette, "Web 与桌面端使用同一份云端数据");
            ui.add_space(6.0);
            settings_row(
                ui,
                palette,
                "当前用户",
                &app.user()
                    .map(|user| user.display_name())
                    .unwrap_or_else(|| "—".to_owned()),
                false,
            );
            settings_row(
                ui,
                palette,
                "账户编号",
                &app.user()
                    .map(|user| user.union_id.clone())
                    .unwrap_or_else(|| "—".to_owned()),
                false,
            );
            settings_row(ui, palette, "版本", update::current_version(), true);
            ui.add_space(10.0);
            ui.horizontal(|ui| {
                if widgets::danger_button(ui, palette, "退出登录").clicked() {
                    app.logout_confirm = true;
                }
            });
        });
        widgets::card_frame(palette).show(&mut columns[1], |ui| {
            ui.set_width(ui.available_width());
            ui.label(
                RichText::new("数据与执行说明")
                    .size(15.0)
                    .semibold()
                    .color(palette.text),
            );
            widgets::field_hint(ui, palette, "当前系统只做记账和计划提醒");
            ui.add_space(6.0);
            settings_row(
                ui,
                palette,
                "基金识别与净值",
                "天天基金（东方财富）公开数据",
                false,
            );
            settings_row(ui, palette, "行情走势", "公开行情与指数历史数据", false);
            settings_row(ui, palette, "定投执行", "到期按公布净值生成买入记录", false);
            settings_row(
                ui,
                palette,
                "实际扣款",
                "仍需在基金平台自行设置或手动申购",
                false,
            );
            settings_row(ui, palette, "旧版数据", "独立备份归档，不导入本软件", true);
        });
    });
    ui.add_space(16.0);

    update_panel(app, ui, palette, &context);
}

fn settings_row(ui: &mut Ui, palette: Palette, label: &str, value: &str, last: bool) {
    ui.horizontal(|ui| {
        ui.set_min_height(38.0);
        ui.label(
            RichText::new(label)
                .size(12.5)
                .color(palette.text_secondary),
        );
        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
            ui.add(
                egui::Label::new(
                    RichText::new(value)
                        .size(13.5)
                        .semibold()
                        .color(palette.text),
                )
                .wrap(),
            );
        });
    });
    if !last {
        ui.separator();
    }
}

fn update_panel(app: &mut App, ui: &mut Ui, palette: Palette, context: &egui::Context) {
    widgets::card_frame(palette).show(ui, |ui| {
        ui.set_width(ui.available_width());
        ui.label(
            RichText::new("桌面端更新")
                .size(15.0)
                .semibold()
                .color(palette.text),
        );
        widgets::field_hint(
            ui,
            palette,
            &format!(
                "当前版本 {} · 更新源为阿里云 OSS，失败时不会静默安装。",
                update::current_version()
            ),
        );
        ui.add_space(6.0);
        ui.horizontal(|ui| {
            ui.label(
                RichText::new("更新状态")
                    .size(12.5)
                    .color(palette.text_secondary),
            );
            let color = match app.update {
                UpdatePhase::Error(_) => palette.negative,
                UpdatePhase::Downloaded { .. } => palette.positive,
                _ => palette.text_secondary,
            };
            ui.add(
                egui::Label::new(
                    RichText::new(update_status_text(&app.update))
                        .size(13.0)
                        .color(color),
                )
                .wrap(),
            );
        });
        if let UpdatePhase::Downloading {
            downloaded, total, ..
        } = &app.update
        {
            let fraction = if *total > 0 {
                (*downloaded as f32 / *total as f32).clamp(0.0, 1.0)
            } else {
                0.0
            };
            ui.add(
                egui::ProgressBar::new(fraction)
                    .text(format!(
                        "{} / {}",
                        format_bytes(*downloaded),
                        format_bytes(*total)
                    ))
                    .desired_width(f32::INFINITY),
            );
        }
        ui.add_space(8.0);
        ui.horizontal(|ui| {
            let check = widgets::secondary_button(
                ui,
                palette,
                if app.update_in_flight {
                    "检查中…"
                } else {
                    "检查更新"
                },
            );
            if check.clicked() && !app.update_in_flight {
                app.start_update_check(context);
            }
            if let UpdatePhase::Downloaded { .. } = app.update {
                if widgets::primary_button(ui, palette, "立即安装并重启").clicked() {
                    app.install_downloaded_update(context);
                }
            }
            if widgets::secondary_button(ui, palette, "打开 GitHub 项目").clicked() {
                let _ = webbrowser::open(REPORT_BUGS_URL);
            }
        });
        widgets::field_hint(
            ui,
            palette,
            "发现新版本后会从 OSS 下载安装包并校验 SHA-512；安装前可以自行决定是否重启。",
        );
    });
}

fn update_status_text(phase: &UpdatePhase) -> String {
    match phase {
        UpdatePhase::Idle => "尚未检查更新".to_owned(),
        UpdatePhase::Checking => "正在检查更新…".to_owned(),
        UpdatePhase::UpToDate(version) => format!("当前已是最新版本 v{version}"),
        UpdatePhase::Available(version) => format!("发现新版本 v{version}，准备下载"),
        UpdatePhase::Downloading {
            version,
            downloaded,
            total,
        } => format!(
            "正在下载 v{version} · {} / {}",
            format_bytes(*downloaded),
            format_bytes(*total)
        ),
        UpdatePhase::Downloaded { version, .. } => {
            format!("新版本 v{version} 已下载，等待安装")
        }
        UpdatePhase::Error(error) => format!("检查或下载更新失败：{error}"),
    }
}

fn format_bytes(bytes: u64) -> String {
    if bytes >= 1024 * 1024 {
        format!("{:.1} MB", bytes as f64 / 1024.0 / 1024.0)
    } else if bytes >= 1024 {
        format!("{:.1} KB", bytes as f64 / 1024.0)
    } else {
        format!("{bytes} B")
    }
}
