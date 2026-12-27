use std::time::Duration;

use serde::Serialize;

mod books;
mod jellyfin;
mod providers;
pub use books::{find_file_link, AnnasArchive, BookResult, Libgen};
pub use jellyfin::{Jellyfin, JellyfinImage, JellyfinItem, JellyfinStreamKind};
pub use providers::{
    Prowlarr, Qbittorrent, ServiceError, Slskd, SlskdDownloadFile, TorrentAction,
};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// Thin GraphQL client for a single configured bitmagnet instance.
#[derive(Debug, Clone)]
pub struct Upstream {
    base: String,
    graphql_url: String,
    client: reqwest::Client,
}

#[derive(Debug, Serialize)]
pub struct UpstreamResponse {
    pub status: u16,
    pub body: String,
}

impl Upstream {
    pub fn new(base: &str) -> Self {
        let base = base.trim_end_matches('/').to_string();
        let graphql_url = format!("{base}/graphql");
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(20))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            base,
            graphql_url,
            client,
        }
    }

    pub fn base(&self) -> &str {
        &self.base
    }

    pub fn graphql_url(&self) -> &str {
        &self.graphql_url
    }

    pub async fn forward(&self, body: &serde_json::Value) -> Result<UpstreamResponse, String> {
        let res = self
            .client
            .post(&self.graphql_url)
            .json(body)
            .send()
            .await
            .map_err(|err| err.to_string())?;
        let status = res.status().as_u16();
        let body = res.text().await.map_err(|err| err.to_string())?;
        Ok(UpstreamResponse { status, body })
    }
}
