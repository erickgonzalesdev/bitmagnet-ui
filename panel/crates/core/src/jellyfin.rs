use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

use reqwest::{Client, Method};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::providers::{encode_segment, http_error, unreachable, ServiceError};
const USER_AGENT: &str = concat!("bitmagnet-ui/", env!("CARGO_PKG_VERSION"));

#[derive(Debug, Clone, Deserialize, Serialize, Default)]
#[serde(rename_all = "PascalCase")]
pub struct JellyfinItem {
    #[serde(rename = "Id", default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(rename = "Type", default)]
    pub item_type: String,
    #[serde(default)]
    pub overview: Option<String>,
    #[serde(default)]
    pub production_year: Option<i32>,
    #[serde(default)]
    pub run_time_ticks: Option<i64>,
    #[serde(rename = "Genres", default)]
    pub genres: Vec<String>,
    #[serde(rename = "Artists", default)]
    pub artists: Vec<String>,
    #[serde(default)]
    pub series_name: Option<String>,
    #[serde(rename = "ParentIndexNumber", default)]
    pub season_number: Option<i32>,
    #[serde(rename = "IndexNumber", default)]
    pub index_number: Option<i32>,
    #[serde(default)]
    pub album: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct ItemsResponse {
    #[serde(default)]
    items: Vec<JellyfinItem>,
}

#[derive(Debug, Clone)]
pub struct JellyfinImage {
    pub content_type: String,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JellyfinStreamKind {
    Video,
    Audio,
}

impl JellyfinStreamKind {
    pub fn from_query(value: Option<&str>) -> Self {
        match value.map(str::trim) {
            Some("audio") => Self::Audio,
            _ => Self::Video,
        }
    }
}

#[derive(Debug, Clone)]
pub struct Jellyfin {
    base: String,
    api_key: String,
    user_id: Option<String>,
    user_name: Option<String>,
    resolved_user_id: Arc<Mutex<Option<String>>>,
    client: Client,
    stream_client: Client,
}

impl Jellyfin {
    pub fn new(base: &str, api_key: &str) -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(30))
            .user_agent(USER_AGENT)
            .build()
            .unwrap_or_else(|_| Client::new());
        let stream_client = Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .user_agent(USER_AGENT)
            .redirect(reqwest::redirect::Policy::limited(5))
            .build()
            .unwrap_or_else(|_| Client::new());
        Self {
            base: base.trim_end_matches('/').to_string(),
            api_key: api_key.to_string(),
            user_id: None,
            user_name: None,
            resolved_user_id: Arc::new(Mutex::new(None)),
            client,
            stream_client,
        }
    }

    pub fn with_user(mut self, user_id: Option<&str>, user_name: Option<&str>) -> Self {
        self.user_id = user_id
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);
        self.user_name = user_name
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);
        self
    }

    pub fn base(&self) -> &str {
        &self.base
    }

    async fn resolve_user_id(&self) -> Result<Option<String>, ServiceError> {
        if let Some(user_id) = &self.user_id {
            return Ok(Some(user_id.clone()));
        }
        let Some(user_name) = &self.user_name else {
            return Ok(None);
        };
        if let Some(cached) = self
            .resolved_user_id
            .lock()
            .ok()
            .and_then(|slot| slot.clone())
        {
            return Ok(Some(cached));
        }
        let res = self
            .client
            .get(format!("{}/Users", self.base))
            .header("X-Emby-Token", &self.api_key)
            .send()
            .await
            .map_err(|err| unreachable("jellyfin", &self.base, err))?;
        let status = res.status();
        let text = res
            .text()
            .await
            .map_err(|err| unreachable("jellyfin", &self.base, err))?;
        if !status.is_success() {
            return Err(http_error("jellyfin", status, &text));
        }
        let users: Vec<Value> = serde_json::from_str(&text)
            .map_err(|err| ServiceError::new(format!("jellyfin returned invalid JSON: {err}")))?;
        let found = users.iter().find_map(|user| {
            let name = user.get("Name").and_then(Value::as_str)?;
            if name.eq_ignore_ascii_case(user_name) {
                user.get("Id")
                    .and_then(Value::as_str)
                    .map(str::to_string)
            } else {
                None
            }
        });
        let Some(id) = found else {
            return Err(ServiceError::new(format!(
                "jellyfin user '{user_name}' was not found"
            )));
        };
        if let Ok(mut slot) = self.resolved_user_id.lock() {
            *slot = Some(id.clone());
        }
        Ok(Some(id))
    }

    async fn send_json(
        &self,
        method: Method,
        path: &str,
        query: &[(String, String)],
    ) -> Result<Value, ServiceError> {
        let mut req = self
            .client
            .request(method, format!("{}{}", self.base, path))
            .header("X-Emby-Token", &self.api_key);
        if !query.is_empty() {
            req = req.query(query);
        }
        let res = req
            .send()
            .await
            .map_err(|err| unreachable("jellyfin", &self.base, err))?;
        let status = res.status();
        let text = res
            .text()
            .await
            .map_err(|err| unreachable("jellyfin", &self.base, err))?;
        if !status.is_success() {
            return Err(http_error("jellyfin", status, &text));
        }
        serde_json::from_str(&text)
            .map_err(|err| ServiceError::new(format!("jellyfin returned invalid JSON: {err}")))
    }

    pub async fn public_info(&self) -> Result<Value, ServiceError> {
        self.send_json(Method::GET, "/System/Info/Public", &[])
            .await
    }

    pub async fn search(
        &self,
        query: &str,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<JellyfinItem>, ServiceError> {
        let query = query.trim();
        let mut params = vec![
            ("recursive".to_string(), "true".to_string()),
            (
                "includeItemTypes".to_string(),
                "Movie,Episode,MusicVideo,Audio".to_string(),
            ),
            (
                "fields".to_string(),
                "Overview,Genres,ProductionYear,RunTimeTicks,Artists,Album".to_string(),
            ),
            ("enableImages".to_string(), "true".to_string()),
            ("imageTypeLimit".to_string(), "1".to_string()),
            (
                "enableImageTypes".to_string(),
                "Primary".to_string(),
            ),
            ("limit".to_string(), limit.clamp(1, 100).to_string()),
            ("startIndex".to_string(), offset.to_string()),
            ("sortBy".to_string(), "SortName".to_string()),
        ];
        if !query.is_empty() {
            params.push(("searchTerm".to_string(), query.to_string()));
        }
        if let Some(user_id) = self.resolve_user_id().await? {
            params.push(("userId".to_string(), user_id));
        }
        let value = self.send_json(Method::GET, "/Items", &params).await?;
        let parsed: ItemsResponse = serde_json::from_value(value)
            .map_err(|err| ServiceError::new(format!("jellyfin returned unexpected items: {err}")))?;
        Ok(parsed.items)
    }

    pub async fn item(&self, id: &str) -> Result<JellyfinItem, ServiceError> {
        let params = [(
            "fields".to_string(),
            "Overview,Genres,ProductionYear,RunTimeTicks,Artists,Album".to_string(),
        )];
        let value = self
            .send_json(
                Method::GET,
                &format!("/Items/{}", encode_segment(id)),
                &params,
            )
            .await?;
        serde_json::from_value(value)
            .map_err(|err| ServiceError::new(format!("jellyfin returned unexpected item: {err}")))
    }

    pub async fn image(
        &self,
        id: &str,
        max_width: Option<u32>,
    ) -> Result<JellyfinImage, ServiceError> {
        let mut params = vec![("quality".to_string(), "90".to_string())];
        if let Some(width) = max_width {
            params.push(("maxWidth".to_string(), width.clamp(32, 1600).to_string()));
        }
        let res = self
            .client
            .get(format!(
                "{}/Items/{}/Images/Primary",
                self.base,
                encode_segment(id)
            ))
            .header("X-Emby-Token", &self.api_key)
            .query(&params)
            .send()
            .await
            .map_err(|err| unreachable("jellyfin", &self.base, err))?;
        let status = res.status();
        let content_type = res
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .unwrap_or("application/octet-stream")
            .to_string();
        if !status.is_success() {
            let text = res
                .text()
                .await
                .map_err(|err| unreachable("jellyfin", &self.base, err))?;
            return Err(http_error("jellyfin", status, &text));
        }
        let bytes = res
            .bytes()
            .await
            .map_err(|err| unreachable("jellyfin", &self.base, err))?
            .to_vec();
        Ok(JellyfinImage {
            content_type,
            bytes,
        })
    }

    pub async fn stream(
        &self,
        id: &str,
        kind: JellyfinStreamKind,
        range: Option<&str>,
    ) -> Result<reqwest::Response, ServiceError> {
        let media = match kind {
            JellyfinStreamKind::Video => "Videos",
            JellyfinStreamKind::Audio => "Audio",
        };
        let mut request = self
            .stream_client
            .get(format!(
                "{}/{}/{}/stream",
                self.base,
                media,
                encode_segment(id)
            ))
            .header("X-Emby-Token", &self.api_key)
            .query(&[("static", "true")]);
        if let Some(range) = range {
            request = request.header(reqwest::header::RANGE, range);
        }
        let res = request
            .send()
            .await
            .map_err(|err| unreachable("jellyfin", &self.base, err))?;
        let status = res.status();
        if status.is_success() {
            Ok(res)
        } else {
            let text = res
                .text()
                .await
                .map_err(|err| unreachable("jellyfin", &self.base, err))?;
            Err(http_error("jellyfin", status, &text))
        }
    }
}

