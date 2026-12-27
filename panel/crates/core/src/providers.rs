use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

use reqwest::{Client, Method, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Clone)]
pub struct ServiceError {
    pub message: String,
    pub status: Option<u16>,
}

impl ServiceError {
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            status: None,
        }
    }
}

impl std::fmt::Display for ServiceError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

fn client(seconds: u64) -> Client {
    Client::builder()
        .timeout(Duration::from_secs(seconds))
        .build()
        .unwrap_or_else(|_| Client::new())
}

fn snippet(text: &str) -> String {
    let compact = text.trim().replace(['\r', '\n'], " ");
    if compact.chars().count() > 300 {
        format!("{}…", compact.chars().take(300).collect::<String>())
    } else {
        compact
    }
}

pub(crate) fn http_error(service: &str, status: StatusCode, body: &str) -> ServiceError {
    let detail = snippet(body);
    let message = if detail.is_empty() {
        format!("{service} returned HTTP {status}")
    } else {
        format!("{service} returned HTTP {status}: {detail}")
    };
    ServiceError {
        message,
        status: Some(status.as_u16()),
    }
}

pub(crate) fn unreachable(service: &str, base: &str, err: impl std::fmt::Display) -> ServiceError {
    ServiceError::new(format!("{service} unreachable at {base}: {err}"))
}

pub(crate) fn encode_segment(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

#[derive(Debug, Clone)]
pub struct Prowlarr {
    base: String,
    api_key: String,
    client: Client,
}

impl Prowlarr {
    pub fn new(base: &str, api_key: &str) -> Self {
        Self {
            base: base.trim_end_matches('/').to_string(),
            api_key: api_key.to_string(),
            client: client(30),
        }
    }

    pub fn base(&self) -> &str {
        &self.base
    }

    pub async fn search(
        &self,
        query: &str,
        categories: &[i32],
        limit: u32,
        offset: u32,
    ) -> Result<Value, ServiceError> {
        let mut params: Vec<(String, String)> = vec![
            ("query".to_string(), query.to_string()),
            ("type".to_string(), "search".to_string()),
            ("limit".to_string(), limit.to_string()),
            ("offset".to_string(), offset.to_string()),
        ];
        for category in categories {
            params.push(("categories".to_string(), category.to_string()));
        }
        let res = self
            .client
            .get(format!("{}/api/v1/search", self.base))
            .header("X-Api-Key", &self.api_key)
            .query(&params)
            .send()
            .await
            .map_err(|err| unreachable("prowlarr", &self.base, err))?;
        let status = res.status();
        let text = res
            .text()
            .await
            .map_err(|err| unreachable("prowlarr", &self.base, err))?;
        if !status.is_success() {
            return Err(http_error("prowlarr", status, &text));
        }
        serde_json::from_str(&text)
            .map_err(|err| ServiceError::new(format!("prowlarr returned invalid JSON: {err}")))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TorrentAction {
    Pause,
    Resume,
    Delete,
}

#[derive(Debug, Clone)]
pub struct Qbittorrent {
    base: String,
    username: String,
    password: String,
    client: Client,
    cookie: Arc<Mutex<Option<String>>>,
}

impl Qbittorrent {
    pub fn new(base: &str, username: &str, password: &str) -> Self {
        Self {
            base: base.trim_end_matches('/').to_string(),
            username: username.to_string(),
            password: password.to_string(),
            client: client(20),
            cookie: Arc::new(Mutex::new(None)),
        }
    }

    pub fn base(&self) -> &str {
        &self.base
    }

    fn auth_enabled(&self) -> bool {
        !self.username.is_empty() || !self.password.is_empty()
    }

    async fn login(&self) -> Result<String, ServiceError> {
        if let Some(cookie) = self.cookie.lock().ok().and_then(|value| value.clone()) {
            return Ok(cookie);
        }
        let res = self
            .client
            .post(format!("{}/api/v2/auth/login", self.base))
            .header(reqwest::header::REFERER, &self.base)
            .form(&[
                ("username", self.username.as_str()),
                ("password", self.password.as_str()),
            ])
            .send()
            .await
            .map_err(|err| unreachable("qbittorrent", &self.base, err))?;
        let status = res.status();
        let headers = res.headers().clone();
        let text = res
            .text()
            .await
            .map_err(|err| unreachable("qbittorrent", &self.base, err))?;
        if !status.is_success() || text.trim().eq_ignore_ascii_case("fails.") {
            return Err(http_error("qbittorrent", status, &text));
        }
        let cookie = headers
            .get_all(reqwest::header::SET_COOKIE)
            .iter()
            .filter_map(|value| value.to_str().ok())
            .filter_map(|value| value.split(';').next())
            .find(|value| value.starts_with("SID="))
            .map(str::to_string)
            .ok_or_else(|| ServiceError::new("qbittorrent login did not return a SID cookie"))?;
        if let Ok(mut slot) = self.cookie.lock() {
            *slot = Some(cookie.clone());
        }
        Ok(cookie)
    }

    async fn request(
        &self,
        method: Method,
        path: &str,
        form: Option<Vec<(String, String)>>,
    ) -> Result<String, ServiceError> {
        let auth = self.auth_enabled();
        for attempt in 0..2 {
            let cookie = if auth { Some(self.login().await?) } else { None };
            let mut req = self
                .client
                .request(method.clone(), format!("{}{}", self.base, path))
                .header(reqwest::header::REFERER, &self.base);
            if let Some(cookie) = &cookie {
                req = req.header(reqwest::header::COOKIE, cookie);
            }
            if let Some(form) = &form {
                req = req.form(form);
            }
            let res = req
                .send()
                .await
                .map_err(|err| unreachable("qbittorrent", &self.base, err))?;
            let status = res.status();
            if auth
                && attempt == 0
                && (status == StatusCode::UNAUTHORIZED || status == StatusCode::FORBIDDEN)
            {
                if let Ok(mut slot) = self.cookie.lock() {
                    *slot = None;
                }
                continue;
            }
            let text = res
                .text()
                .await
                .map_err(|err| unreachable("qbittorrent", &self.base, err))?;
            if !status.is_success() {
                return Err(http_error("qbittorrent", status, &text));
            }
            return Ok(text);
        }
        Err(ServiceError::new("qbittorrent authentication failed"))
    }

    async fn request_json(&self, path: &str) -> Result<Value, ServiceError> {
        let text = self.request(Method::GET, path, None).await?;
        serde_json::from_str(&text)
            .map_err(|err| ServiceError::new(format!("qbittorrent returned invalid JSON: {err}")))
    }

    pub async fn version(&self) -> Result<String, ServiceError> {
        let text = self.request(Method::GET, "/api/v2/app/version", None).await?;
        Ok(text.trim().to_string())
    }

    pub async fn transfer_info(&self) -> Result<Value, ServiceError> {
        self.request_json("/api/v2/transfer/info").await
    }

    pub async fn torrents(&self) -> Result<Value, ServiceError> {
        self.request_json("/api/v2/torrents/info").await
    }

    pub async fn add(
        &self,
        urls: &str,
        savepath: Option<&str>,
        category: Option<&str>,
    ) -> Result<(), ServiceError> {
        let mut form = vec![("urls".to_string(), urls.to_string())];
        if let Some(savepath) = savepath.map(str::trim).filter(|value| !value.is_empty()) {
            form.push(("savepath".to_string(), savepath.to_string()));
        }
        if let Some(category) = category.map(str::trim).filter(|value| !value.is_empty()) {
            form.push(("category".to_string(), category.to_string()));
        }
        let text = self
            .request(Method::POST, "/api/v2/torrents/add", Some(form))
            .await?;
        if text.trim().eq_ignore_ascii_case("fails.") {
            return Err(ServiceError::new("qbittorrent rejected the torrent"));
        }
        Ok(())
    }

    pub async fn action(
        &self,
        action: TorrentAction,
        hashes: &str,
        delete_files: bool,
    ) -> Result<(), ServiceError> {
        match action {
            TorrentAction::Pause => self
                .toggle("/api/v2/torrents/pause", "/api/v2/torrents/stop", hashes)
                .await,
            TorrentAction::Resume => self
                .toggle("/api/v2/torrents/resume", "/api/v2/torrents/start", hashes)
                .await,
            TorrentAction::Delete => {
                let form = vec![
                    ("hashes".to_string(), hashes.to_string()),
                    ("deleteFiles".to_string(), delete_files.to_string()),
                ];
                self.request(Method::POST, "/api/v2/torrents/delete", Some(form))
                    .await
                    .map(|_| ())
            }
        }
    }

    async fn toggle(&self, legacy: &str, modern: &str, hashes: &str) -> Result<(), ServiceError> {
        let form = Some(vec![("hashes".to_string(), hashes.to_string())]);
        match self.request(Method::POST, legacy, form.clone()).await {
            Ok(_) => Ok(()),
            Err(err) if matches!(err.status, Some(404) | Some(405)) => {
                self.request(Method::POST, modern, form).await.map(|_| ())
            }
            Err(err) => Err(err),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SlskdDownloadFile {
    pub filename: String,
    pub size: i64,
}

#[derive(Debug, Clone)]
pub struct Slskd {
    base: String,
    api_key: String,
    client: Client,
}

impl Slskd {
    pub fn new(base: &str, api_key: &str) -> Self {
        Self {
            base: base.trim_end_matches('/').to_string(),
            api_key: api_key.to_string(),
            client: client(30),
        }
    }

    pub fn base(&self) -> &str {
        &self.base
    }

    async fn request(
        &self,
        method: Method,
        path: &str,
        body: Option<&Value>,
    ) -> Result<Value, ServiceError> {
        let mut req = self
            .client
            .request(method, format!("{}{}", self.base, path))
            .header("X-API-Key", &self.api_key);
        if let Some(body) = body {
            req = req.json(body);
        }
        let res = req
            .send()
            .await
            .map_err(|err| unreachable("slskd", &self.base, err))?;
        let status = res.status();
        let text = res
            .text()
            .await
            .map_err(|err| unreachable("slskd", &self.base, err))?;
        if !status.is_success() {
            return Err(http_error("slskd", status, &text));
        }
        if text.trim().is_empty() {
            return Ok(Value::Null);
        }
        serde_json::from_str(&text)
            .map_err(|err| ServiceError::new(format!("slskd returned invalid JSON: {err}")))
    }

    pub async fn server_state(&self) -> Result<Value, ServiceError> {
        self.request(Method::GET, "/api/v0/server", None).await
    }

    pub async fn start_search(&self, query: &str) -> Result<Value, ServiceError> {
        let body = json!({
            "searchText": query,
            "searchTimeout": 10,
            "responseLimit": 100,
            "fileLimit": 1000,
            "filterResponses": true,
            "minimumResponseFileCount": 1
        });
        self.request(Method::POST, "/api/v0/searches", Some(&body))
            .await
    }

    pub async fn search(&self, id: &str) -> Result<Value, ServiceError> {
        let path = format!("/api/v0/searches/{}?includeResponses=true", encode_segment(id));
        self.request(Method::GET, &path, None).await
    }

    pub async fn download(
        &self,
        username: &str,
        files: &[SlskdDownloadFile],
    ) -> Result<(), ServiceError> {
        let path = format!("/api/v0/transfers/downloads/{}", encode_segment(username));
        let body = serde_json::to_value(files)
            .map_err(|err| ServiceError::new(format!("invalid download request: {err}")))?;
        self.request(Method::POST, &path, Some(&body))
            .await
            .map(|_| ())
    }

    pub async fn transfers(&self) -> Result<Value, ServiceError> {
        self.request(
            Method::GET,
            "/api/v0/transfers/downloads?includeRemoved=false",
            None,
        )
        .await
    }

    pub async fn cancel_download(&self, username: &str, id: &str) -> Result<(), ServiceError> {
        let path = format!(
            "/api/v0/transfers/downloads/{}/{}?remove=true",
            encode_segment(username),
            encode_segment(id)
        );
        self.request(Method::DELETE, &path, None).await.map(|_| ())
    }

    pub async fn clear_completed(&self) -> Result<(), ServiceError> {
        self.request(
            Method::DELETE,
            "/api/v0/transfers/downloads/all/completed",
            None,
        )
        .await
        .map(|_| ())
    }
}
