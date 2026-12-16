use serde::{Deserialize, Serialize};
use std::path::PathBuf;

pub const APP_DIR_NAME: &str = "Nasdaq100Desktop";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    #[default]
    Light,
    Dark,
    System,
}

impl ThemeMode {
    pub fn label(self) -> &'static str {
        match self {
            Self::Light => "浅色",
            Self::Dark => "深色",
            Self::System => "跟随系统",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Config {
    pub cookie: Option<String>,
    pub theme: ThemeMode,
    pub page: String,
    pub selected_fund: String,
    pub market_asset: String,
    pub market_range: String,
    pub market_mode: String,
    pub show_ma: bool,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            cookie: None,
            theme: ThemeMode::Light,
            page: "allocation".to_owned(),
            selected_fund: String::new(),
            market_asset: "nasdaq".to_owned(),
            market_range: "1y".to_owned(),
            market_mode: "daily".to_owned(),
            show_ma: true,
        }
    }
}

impl Config {
    pub fn config_dir() -> PathBuf {
        dirs::config_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join(APP_DIR_NAME)
    }

    pub fn file_path() -> PathBuf {
        if let Ok(path) = std::env::var("ND_CONFIG_PATH") {
            if !path.trim().is_empty() {
                return PathBuf::from(path);
            }
        }
        Self::config_dir().join("config.json")
    }

    pub fn load() -> Self {
        let Ok(text) = std::fs::read_to_string(Self::file_path()) else {
            return Self::default();
        };
        serde_json::from_str(&text).unwrap_or_default()
    }

    pub fn save(&self) -> Result<(), String> {
        let path = Self::file_path();
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|error| format!("无法创建配置目录：{error}"))?;
        }
        let text = serde_json::to_string_pretty(self)
            .map_err(|error| format!("无法序列化配置：{error}"))?;
        std::fs::write(&path, text)
            .map_err(|error| format!("无法保存配置 {}：{error}", path.display()))
    }
}

pub fn cache_dir() -> PathBuf {
    dirs::cache_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(APP_DIR_NAME)
}

pub fn updates_dir() -> PathBuf {
    cache_dir().join("updates")
}
