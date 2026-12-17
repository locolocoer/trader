use crate::api::ApiClient;
use crate::config::Config;
use crate::models::SessionUser;
use crate::update::{self, UpdateInfo};
use serde_json::{json, Value};
use std::path::Path;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, State};

#[derive(Clone)]
pub struct BackendState {
    api: ApiClient,
    config_lock: Arc<Mutex<()>>,
}

impl BackendState {
    pub fn new() -> Self {
        let config = Config::load();
        let api = ApiClient::from_env();
        api.set_session_cookie(config.cookie);
        Self {
            api,
            config_lock: Arc::new(Mutex::new(())),
        }
    }

    fn save_cookie(&self, cookie: Option<String>) -> Result<(), String> {
        let _guard = self
            .config_lock
            .lock()
            .map_err(|_| "无法锁定配置".to_owned())?;
        let mut config = Config::load();
        config.cookie = cookie;
        config.save()
    }
}

#[tauri::command]
pub async fn api_session(state: State<'_, BackendState>) -> Result<Option<SessionUser>, String> {
    let state = state.inner().clone();
    let before = state.api.session_cookie();
    let api = state.api.clone();
    let user = tauri::async_runtime::spawn_blocking(move || api.session())
        .await
        .map_err(|error| format!("读取登录状态失败：{error}"))?
        .map_err(|error| error.message)?;
    let after = state.api.session_cookie();
    if before != after {
        state.save_cookie(after)?;
    }
    Ok(user)
}

#[tauri::command]
pub async fn api_login(
    state: State<'_, BackendState>,
    password: String,
) -> Result<SessionUser, String> {
    let state = state.inner().clone();
    let api = state.api.clone();
    let user = tauri::async_runtime::spawn_blocking(move || api.login(&password))
        .await
        .map_err(|error| format!("登录请求异常：{error}"))?
        .map_err(|error| error.message)?;
    state.save_cookie(state.api.session_cookie())?;
    Ok(user)
}

#[tauri::command]
pub async fn api_logout(state: State<'_, BackendState>) -> Result<(), String> {
    let state = state.inner().clone();
    let api = state.api.clone();
    tauri::async_runtime::spawn_blocking(move || api.logout())
        .await
        .map_err(|error| format!("退出登录异常：{error}"))?
        .map_err(|error| error.message)?;
    state.save_cookie(None)
}

#[tauri::command]
pub async fn api_query(
    state: State<'_, BackendState>,
    path: String,
    input: Option<Value>,
) -> Result<Value, String> {
    let api = state.api.clone();
    tauri::async_runtime::spawn_blocking(move || api.query::<Value>(&path, input))
        .await
        .map_err(|error| format!("请求异常：{error}"))?
        .map_err(|error| error.message)
}

#[tauri::command]
pub async fn api_mutate(
    state: State<'_, BackendState>,
    path: String,
    input: Option<Value>,
) -> Result<Value, String> {
    let api = state.api.clone();
    let input = input.unwrap_or(Value::Null);
    tauri::async_runtime::spawn_blocking(move || api.mutate(&path, input))
        .await
        .map_err(|error| format!("请求异常：{error}"))?
        .map_err(|error| error.message)
}

#[tauri::command]
pub fn open_external(url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("只支持打开 HTTP 或 HTTPS 链接".to_owned());
    }
    webbrowser::open(&url)
        .map(|_| ())
        .map_err(|error| format!("无法打开链接：{error}"))
}

#[tauri::command]
pub async fn update_check() -> Result<Option<Value>, String> {
    tauri::async_runtime::spawn_blocking(|| update::check_for_update(update::current_version()))
        .await
        .map_err(|error| format!("检查更新异常：{error}"))?
        .map(|info| {
            info.map(|info| {
                json!({
                    "version": info.version,
                    "url": info.url,
                    "sha512": info.sha512,
                    "size": info.size,
                })
            })
        })
}

#[tauri::command]
pub async fn update_download(
    version: String,
    url: String,
    sha512: Option<String>,
    size: Option<u64>,
) -> Result<String, String> {
    let info = UpdateInfo {
        version,
        url,
        sha512,
        size,
        release_date: None,
    };
    tauri::async_runtime::spawn_blocking(move || {
        update::download_update(&info, &mut |_downloaded, _total| {})
    })
    .await
    .map_err(|error| format!("下载更新异常：{error}"))?
    .map(|path| path.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn update_install(path: String, app: AppHandle) -> Result<(), String> {
    update::install_update(Path::new(&path))?;
    app.exit(0);
    Ok(())
}
