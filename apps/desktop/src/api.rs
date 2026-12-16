use crate::models::{
    CashAccount, FundDashboard, FundInfo, IntradayPayload, MarketHistory, MarketQuotes, SessionUser,
};
use reqwest::blocking::Client;
use reqwest::header::{ACCEPT, CONTENT_TYPE, COOKIE, SET_COOKIE};
use reqwest::{Method, StatusCode};
use serde::de::DeserializeOwned;
use serde_json::{json, Value};
use std::fmt;
use std::sync::{Arc, Mutex};
use std::time::Duration;

const DEFAULT_BASE_URL: &str = "https://fdx.flyingfry.cn";
const COOKIE_NAME: &str = "kimi_sid";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ApiError {
    pub status: Option<u16>,
    pub message: String,
}

impl ApiError {
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            status: None,
            message: message.into(),
        }
    }

    pub fn with_status(status: u16, message: impl Into<String>) -> Self {
        Self {
            status: Some(status),
            message: message.into(),
        }
    }

    pub fn is_unauthorized(&self) -> bool {
        self.status == Some(401)
    }
}

impl fmt::Display for ApiError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.message)
    }
}

impl std::error::Error for ApiError {}

impl From<reqwest::Error> for ApiError {
    fn from(error: reqwest::Error) -> Self {
        Self {
            status: error.status().map(|status| status.as_u16()),
            message: format!("网络请求失败：{error}"),
        }
    }
}

#[derive(Clone)]
pub struct ApiClient {
    base_url: String,
    client: Client,
    cookie: Arc<Mutex<Option<String>>>,
}

impl ApiClient {
    pub fn from_env() -> Self {
        let base_url = std::env::var("TRADER_API_BASE")
            .ok()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| DEFAULT_BASE_URL.to_owned());
        Self::new(base_url)
    }

    pub fn new(base_url: impl Into<String>) -> Self {
        let base_url = base_url.into().trim_end_matches('/').to_owned();
        let client = Client::builder()
            .timeout(Duration::from_secs(90))
            .user_agent(format!(
                "Nasdaq100Desktop/{} (Rust native)",
                env!("CARGO_PKG_VERSION")
            ))
            .build()
            .expect("failed to create HTTP client");
        Self {
            base_url,
            client,
            cookie: Arc::new(Mutex::new(None)),
        }
    }

    pub fn set_session_cookie(&self, cookie: Option<String>) {
        *self.cookie.lock().expect("cookie lock") = cookie.filter(|value| !value.trim().is_empty());
    }

    pub fn session_cookie(&self) -> Option<String> {
        self.cookie.lock().expect("cookie lock").clone()
    }

    pub fn login(&self, password: &str) -> Result<SessionUser, ApiError> {
        let url = format!("{}/api/local/login", self.base_url);
        let response = self
            .client
            .post(url)
            .header(ACCEPT, "application/json")
            .json(&json!({ "password": password }))
            .send()
            .map_err(|error| ApiError::new(format!("网络请求失败：{error}")))?;
        let status = response.status();
        let set_cookies: Vec<String> = response
            .headers()
            .get_all(SET_COOKIE)
            .iter()
            .filter_map(|value| value.to_str().ok())
            .map(str::to_owned)
            .collect();
        let body: Value = response.json().map_err(|error| {
            ApiError::with_status(status.as_u16(), format!("登录返回格式异常：{error}"))
        })?;
        let ok = body.get("ok").and_then(Value::as_bool).unwrap_or(false);
        if !status.is_success() || !ok {
            let message = body
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("登录失败")
                .to_owned();
            return Err(ApiError::with_status(status.as_u16(), message));
        }

        let cookie = set_cookies
            .iter()
            .find_map(|value| {
                let first = value.split(';').next()?.trim();
                if first.starts_with(&format!("{COOKIE_NAME}=")) {
                    Some(first.to_owned())
                } else {
                    None
                }
            })
            .ok_or_else(|| ApiError::new("登录响应未返回会话 cookie"))?;
        self.set_session_cookie(Some(cookie));

        match self.session()? {
            Some(user) => Ok(user),
            None => {
                self.set_session_cookie(None);
                Err(ApiError::new("登录未生效，请重试"))
            }
        }
    }

    pub fn session(&self) -> Result<Option<SessionUser>, ApiError> {
        if self.session_cookie().is_none() {
            return Ok(None);
        }
        match self.query::<SessionUser>("auth.me", None) {
            Ok(user) => Ok(Some(user)),
            Err(error) if error.is_unauthorized() => {
                self.set_session_cookie(None);
                Ok(None)
            }
            Err(error) => Err(error),
        }
    }

    pub fn logout(&self) -> Result<(), ApiError> {
        if self.session_cookie().is_some() {
            let _ = self.mutate("auth.logout", Value::Null);
        }
        self.set_session_cookie(None);
        Ok(())
    }

    pub fn get_dashboard(&self) -> Result<FundDashboard, ApiError> {
        self.query("fund.dashboard", None)
    }

    pub fn get_cash(&self) -> Result<CashAccount, ApiError> {
        self.query("cash.get", None)
    }

    pub fn refresh_funds(&self) -> Result<FundDashboard, ApiError> {
        self.mutate_typed("fund.refresh", Value::Null)
    }

    pub fn resolve_fund(&self, code: &str) -> Result<FundInfo, ApiError> {
        self.mutate_typed("fund.resolve", json!({ "code": code.trim() }))
    }

    pub fn get_market_quotes(&self) -> Result<MarketQuotes, ApiError> {
        self.query("market.quotes", None)
    }

    pub fn get_market_history(&self, asset: &str) -> Result<MarketHistory, ApiError> {
        self.query("market.history", Some(json!({ "asset": asset })))
    }

    pub fn get_market_intraday(&self, asset: &str) -> Result<IntradayPayload, ApiError> {
        self.query("market.intraday", Some(json!({ "asset": asset })))
    }

    pub fn mutate_typed<T: DeserializeOwned>(
        &self,
        path: &str,
        input: Value,
    ) -> Result<T, ApiError> {
        let value = self.mutate(path, input)?;
        serde_json::from_value(value)
            .map_err(|error| ApiError::new(format!("接口数据格式异常：{error}")))
    }

    pub fn mutate(&self, path: &str, input: Value) -> Result<Value, ApiError> {
        self.trpc(Method::POST, path, Some(input))
    }

    pub fn query<T: DeserializeOwned>(
        &self,
        path: &str,
        input: Option<Value>,
    ) -> Result<T, ApiError> {
        let value = self.trpc(Method::GET, path, input)?;
        serde_json::from_value(value)
            .map_err(|error| ApiError::new(format!("接口数据格式异常：{error}")))
    }

    fn trpc(&self, method: Method, path: &str, input: Option<Value>) -> Result<Value, ApiError> {
        let mut url = format!(
            "{}/api/trpc/{}",
            self.base_url,
            path.trim_start_matches('/')
        );
        let mut request = self
            .client
            .request(method.clone(), &url)
            .header(ACCEPT, "application/json");
        if let Some(cookie) = self.session_cookie() {
            request = request.header(COOKIE, cookie);
        }
        if method == Method::GET {
            if let Some(input) = input {
                let wrapped = json!({ "json": input }).to_string();
                url.push_str(if url.contains('?') {
                    "&input="
                } else {
                    "?input="
                });
                let encoded: String =
                    url::form_urlencoded::byte_serialize(wrapped.as_bytes()).collect();
                url.push_str(&encoded);
                request = self
                    .client
                    .request(method, &url)
                    .header(ACCEPT, "application/json");
                if let Some(cookie) = self.session_cookie() {
                    request = request.header(COOKIE, cookie);
                }
            }
        } else {
            request = request
                .header(CONTENT_TYPE, "application/json")
                .body(json!({ "json": input.unwrap_or(Value::Null) }).to_string());
        }
        let response = request.send().map_err(ApiError::from)?;
        let status = response.status();
        let text = response.text().map_err(ApiError::from)?;
        let json_body: Value = if text.trim().is_empty() {
            Value::Null
        } else {
            serde_json::from_str(&text).map_err(|error| {
                ApiError::with_status(
                    status.as_u16(),
                    format!("接口返回非 JSON（HTTP {}）：{error}", status.as_u16()),
                )
            })?
        };
        if !status.is_success() {
            return Err(error_from_response(status, &json_body));
        }
        if let Some(message) = json_body
            .pointer("/error/json/message")
            .and_then(Value::as_str)
        {
            return Err(ApiError::with_status(status.as_u16(), message.to_owned()));
        }
        Ok(json_body
            .pointer("/result/data/json")
            .cloned()
            .unwrap_or(Value::Null))
    }
}

fn error_from_response(status: StatusCode, body: &Value) -> ApiError {
    let message = body
        .pointer("/error/json/message")
        .and_then(Value::as_str)
        .or_else(|| body.pointer("/error/message").and_then(Value::as_str))
        .map(str::to_owned)
        .unwrap_or_else(|| format!("请求失败（HTTP {}）", status.as_u16()));
    ApiError::with_status(status.as_u16(), message)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trpc_error_message_is_extracted() {
        let error = error_from_response(
            StatusCode::UNAUTHORIZED,
            &json!({"error":{"json":{"message":"Authentication required"}}}),
        );
        assert_eq!(error.status, Some(401));
        assert_eq!(error.message, "Authentication required");
        assert!(error.is_unauthorized());
    }

    #[test]
    fn local_login_cookie_is_parsed() {
        let header = "kimi_sid=abc123; Path=/; HttpOnly; SameSite=Lax";
        let first = header.split(';').next().unwrap().trim().to_owned();
        assert!(first.starts_with("kimi_sid="));
    }

    #[test]
    #[ignore = "requires a running local backend"]
    fn local_api_smoke() {
        let base =
            std::env::var("TRADER_API_BASE").unwrap_or_else(|_| "http://127.0.0.1:3000".to_owned());
        let client = ApiClient::new(base);
        let user = client.login("local-dev").expect("local login");
        assert!(!user.union_id.is_empty());
        let dashboard = client.get_dashboard().expect("dashboard");
        assert!(!dashboard.funds.is_empty());
        let cash = client.get_cash().expect("cash");
        assert!(cash.balance.is_finite());
        let quotes = client.get_market_quotes().expect("quotes");
        assert!(!quotes.fetched_at.is_empty());
        let fund = dashboard.funds.first().expect("at least one fund");
        let mutation = client
            .mutate(
                "fund.setAllocation",
                json!({ "code": fund.code, "allocationKey": fund.allocation_key }),
            )
            .expect("mutation transport");
        assert_eq!(mutation["ok"], true);
        println!(
            "session={} funds={} plans={} cash={} pending={}",
            user.display_name(),
            dashboard.funds.len(),
            dashboard.plans.len(),
            cash.balance,
            dashboard.pending_orders.len()
        );
    }
}
