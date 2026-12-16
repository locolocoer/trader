use crate::config::updates_dir;
use base64::Engine as _;
use reqwest::blocking::Client;
use serde::Deserialize;
use sha2::{Digest, Sha512};
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;
use url::Url;

const DEFAULT_FEED: &str = "https://fryappstore.oss-cn-beijing.aliyuncs.com/nasdaq100/latest.yml";

#[derive(Debug, Clone, Deserialize)]
struct FeedFile {
    url: String,
    #[serde(default)]
    sha512: Option<String>,
    #[serde(default)]
    size: Option<u64>,
}

#[derive(Debug, Clone, Deserialize)]
struct FeedDocument {
    version: String,
    #[serde(default)]
    path: Option<String>,
    #[serde(default)]
    files: Vec<FeedFile>,
    #[serde(rename = "releaseDate", default)]
    release_date: Option<String>,
}

#[derive(Debug, Clone)]
pub struct UpdateInfo {
    pub version: String,
    pub url: String,
    pub sha512: Option<String>,
    pub size: Option<u64>,
    #[allow(dead_code)]
    pub release_date: Option<String>,
}

#[derive(Debug, Clone)]
pub enum UpdateEvent {
    Checking,
    UpToDate {
        version: Option<String>,
    },
    Available {
        version: String,
    },
    Downloading {
        version: String,
        downloaded: u64,
        total: u64,
    },
    Downloaded {
        version: String,
        path: PathBuf,
    },
    Error(String),
}

pub fn current_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

pub fn feed_url() -> String {
    std::env::var("TRADER_UPDATE_FEED")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_FEED.to_owned())
}

pub fn check_for_update(current: &str) -> Result<Option<UpdateInfo>, String> {
    let feed_url = feed_url();
    let client = Client::builder()
        .timeout(Duration::from_secs(30))
        .user_agent(format!("Nasdaq100Desktop/{current} (Rust native updater)"))
        .build()
        .map_err(|error| format!("无法创建更新检查客户端：{error}"))?;
    let text = client
        .get(&feed_url)
        .send()
        .map_err(|error| format!("无法读取更新源：{error}"))?
        .error_for_status()
        .map_err(|error| format!("更新源返回错误：{error}"))?
        .text()
        .map_err(|error| format!("无法读取更新源内容：{error}"))?;
    parse_feed(&text, current, &feed_url)
}

fn parse_feed(text: &str, current: &str, feed_url: &str) -> Result<Option<UpdateInfo>, String> {
    let document: FeedDocument =
        serde_yaml::from_str(text).map_err(|error| format!("更新源格式错误：{error}"))?;
    let latest = semver::Version::parse(document.version.trim_start_matches('v'))
        .map_err(|error| format!("更新版本号格式错误：{error}"))?;
    let installed =
        semver::Version::parse(current).map_err(|error| format!("当前版本号格式错误：{error}"))?;
    if latest <= installed {
        return Ok(None);
    }
    let feed = Url::parse(feed_url).map_err(|error| format!("更新源地址无效：{error}"))?;
    let relative = document
        .files
        .first()
        .map(|file| (file.url.clone(), file.sha512.clone(), file.size))
        .or_else(|| document.path.clone().map(|path| (path, None, None)))
        .ok_or_else(|| "更新源没有提供安装包地址".to_owned())?;
    let url = feed
        .join(&relative.0)
        .map_err(|error| format!("安装包地址无效：{error}"))?
        .to_string();
    Ok(Some(UpdateInfo {
        version: document.version.trim_start_matches('v').to_owned(),
        url,
        sha512: relative.1,
        size: relative.2,
        release_date: document.release_date,
    }))
}

pub fn download_update(
    info: &UpdateInfo,
    on_progress: &mut dyn FnMut(u64, u64),
) -> Result<PathBuf, String> {
    let directory = updates_dir();
    std::fs::create_dir_all(&directory).map_err(|error| format!("无法创建更新目录：{error}"))?;
    let file_name = Url::parse(&info.url)
        .ok()
        .and_then(|url| {
            url.path_segments()
                .and_then(|mut segments| segments.next_back().map(str::to_owned))
        })
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| format!("Nasdaq100-Desktop-Setup-{}.exe", info.version));
    let final_path = directory.join(file_name);
    let temp_path = final_path.with_extension("exe.download");
    let client = Client::builder()
        .timeout(Duration::from_secs(600))
        .user_agent(format!(
            "Nasdaq100Desktop/{} (Rust native updater)",
            current_version()
        ))
        .build()
        .map_err(|error| format!("无法创建下载客户端：{error}"))?;
    let mut response = client
        .get(&info.url)
        .send()
        .map_err(|error| format!("下载安装包失败：{error}"))?
        .error_for_status()
        .map_err(|error| format!("下载安装包失败：{error}"))?;
    let total = response.content_length().or(info.size).unwrap_or(0);
    let mut file =
        File::create(&temp_path).map_err(|error| format!("无法创建临时文件：{error}"))?;
    let mut buffer = [0_u8; 64 * 1024];
    let mut downloaded = 0_u64;
    loop {
        let read = response
            .read(&mut buffer)
            .map_err(|error| format!("下载中断：{error}"))?;
        if read == 0 {
            break;
        }
        file.write_all(&buffer[..read])
            .map_err(|error| format!("写入安装包失败：{error}"))?;
        downloaded += read as u64;
        on_progress(downloaded, total);
    }
    file.flush()
        .map_err(|error| format!("写入安装包失败：{error}"))?;
    drop(file);
    if let Some(expected) = &info.sha512 {
        let actual = sha512_base64(&temp_path)?;
        if actual != expected.trim() {
            let _ = std::fs::remove_file(&temp_path);
            return Err("更新安装包校验失败（SHA-512 不匹配）".to_owned());
        }
    }
    if final_path.exists() {
        let _ = std::fs::remove_file(&final_path);
    }
    std::fs::rename(&temp_path, &final_path).map_err(|error| format!("保存安装包失败：{error}"))?;
    Ok(final_path)
}

fn sha512_base64(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|error| format!("无法读取安装包：{error}"))?;
    let mut hasher = Sha512::new();
    let mut buffer = [0_u8; 64 * 1024];
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|error| format!("读取安装包失败：{error}"))?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(base64::engine::general_purpose::STANDARD.encode(hasher.finalize()))
}

pub fn install_update(path: &Path) -> Result<(), String> {
    if !path.exists() {
        return Err("更新安装包不存在".to_owned());
    }
    std::process::Command::new(path)
        .arg("/S")
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("启动更新安装包失败：{error}"))
}

pub fn check_and_download(current: &str, on_event: &mut dyn FnMut(UpdateEvent)) {
    on_event(UpdateEvent::Checking);
    match check_for_update(current) {
        Ok(None) => on_event(UpdateEvent::UpToDate {
            version: Some(current.to_owned()),
        }),
        Ok(Some(info)) => {
            on_event(UpdateEvent::Available {
                version: info.version.clone(),
            });
            match download_update(&info, &mut |downloaded, total| {
                on_event(UpdateEvent::Downloading {
                    version: info.version.clone(),
                    downloaded,
                    total,
                });
            }) {
                Ok(path) => on_event(UpdateEvent::Downloaded {
                    version: info.version,
                    path,
                }),
                Err(error) => on_event(UpdateEvent::Error(error)),
            }
        }
        Err(error) => on_event(UpdateEvent::Error(error)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn newer_feed_is_detected_and_joined() {
        let feed = "version: 2.14.0\npath: v2.14.0/Nasdaq100-Desktop-Setup-2.14.0.exe\nfiles:\n  - url: v2.14.0/Nasdaq100-Desktop-Setup-2.14.0.exe\n    sha512: abc\n    size: 123\nreleaseDate: '2026-12-18T00:00:00.000Z'\n";
        let info = parse_feed(feed, "2.13.0", "https://example.com/nasdaq100/latest.yml")
            .expect("parse feed")
            .expect("newer version");
        assert_eq!(info.version, "2.14.0");
        assert_eq!(
            info.url,
            "https://example.com/nasdaq100/v2.14.0/Nasdaq100-Desktop-Setup-2.14.0.exe"
        );
    }

    #[test]
    fn same_version_is_current() {
        let feed = "version: 2.13.0\nfiles:\n  - url: v2.13.0/x.exe\n";
        assert!(
            parse_feed(feed, "2.13.0", "https://example.com/nasdaq100/latest.yml")
                .expect("parse feed")
                .is_none()
        );
    }
}
