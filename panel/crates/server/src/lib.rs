use std::{
    net::SocketAddr,
    path::{Component, Path, PathBuf},
};

use axum::{
    extract::{rejection::JsonRejection, DefaultBodyLimit, State},
    http::{header, HeaderValue, StatusCode, Uri},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use bitmagnet_ui_core::{Upstream, VERSION};
use serde::Serialize;
use tokio::net::TcpListener;

pub const DEFAULT_UPSTREAM: &str = "http://127.0.0.1:3333";
const MAX_GRAPHQL_BODY: usize = 256 * 1024;

#[derive(Clone)]
pub struct AppState {
    pub upstream: Upstream,
    pub dist: PathBuf,
}

pub fn upstream_from_env() -> Upstream {
    let url = std::env::var("BITMAGNET_URL").unwrap_or_else(|_| DEFAULT_UPSTREAM.to_string());
    Upstream::new(&url)
}

pub fn default_dist() -> PathBuf {
    if let Ok(dist) = std::env::var("BITMAGNET_UI_DIST") {
        return PathBuf::from(dist);
    }
    if Path::new("dist").exists() {
        return PathBuf::from("dist");
    }
    PathBuf::from("../dist")
}

pub fn bind_addr() -> SocketAddr {
    if let Ok(port) = std::env::var("PORT") {
        return SocketAddr::from(([0, 0, 0, 0], port.parse().unwrap_or(8080)));
    }
    let port = std::env::var("BITMAGNET_UI_PORT")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(8080);
    let host = std::env::var("BITMAGNET_UI_HOST").unwrap_or_else(|_| {
        if Path::new("/.dockerenv").exists() {
            "0.0.0.0".to_string()
        } else {
            "127.0.0.1".to_string()
        }
    });
    let ip = host.parse().unwrap_or_else(|_| [127, 0, 0, 1].into());
    SocketAddr::new(ip, port)
}

pub fn router(state: AppState) -> Router {
    Router::new()
        .route("/up", get(|| async { "ok" }))
        .route("/api/config", get(config))
        .route("/api/graphql", post(graphql))
        .fallback(spa)
        .layer(DefaultBodyLimit::max(MAX_GRAPHQL_BODY))
        .with_state(state)
}

pub async fn serve(addr: SocketAddr, dist: PathBuf) -> Result<(), String> {
    let listener = TcpListener::bind(addr)
        .await
        .map_err(|err| format!("bind {addr}: {err}"))?;
    let state = AppState {
        upstream: upstream_from_env(),
        dist,
    };
    axum::serve(listener, router(state))
        .await
        .map_err(|err| err.to_string())
}

#[derive(Serialize)]
struct ConfigResponse {
    version: &'static str,
    upstream: String,
}

async fn config(State(state): State<AppState>) -> Json<ConfigResponse> {
    Json(ConfigResponse {
        version: VERSION,
        upstream: state.upstream.base().to_string(),
    })
}

async fn graphql(
    State(state): State<AppState>,
    body: Result<Json<serde_json::Value>, JsonRejection>,
) -> Response {
    let Json(body) = match body {
        Ok(body) => body,
        Err(err) => {
            return (
                err.status(),
                Json(serde_json::json!({ "error": err.body_text() })),
            )
                .into_response()
        }
    };
    match state.upstream.forward(&body).await {
        Ok(res) => {
            let status = StatusCode::from_u16(res.status).unwrap_or(StatusCode::BAD_GATEWAY);
            (
                status,
                [(header::CONTENT_TYPE, "application/json")],
                res.body,
            )
                .into_response()
        }
        Err(err) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({
                "error": format!("bitmagnet unreachable at {}: {err}", state.upstream.graphql_url())
            })),
        )
            .into_response(),
    }
}

async fn spa(State(state): State<AppState>, uri: Uri) -> Response {
    let path = uri.path();
    if path.starts_with("/api/") {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "not found" })),
        )
            .into_response();
    }
    let asset = path.trim_start_matches('/');
    if safe_asset(asset) {
        if let Ok(bytes) = tokio::fs::read(state.dist.join(asset)).await {
            return file_response(Path::new(asset), bytes);
        }
    }
    match tokio::fs::read(state.dist.join("index.html")).await {
        Ok(bytes) => file_response(Path::new("index.html"), bytes),
        Err(_) => (
            StatusCode::NOT_FOUND,
            "dist not built: run npm run build or set BITMAGNET_UI_DIST",
        )
            .into_response(),
    }
}

fn safe_asset(asset: &str) -> bool {
    !asset.is_empty()
        && Path::new(asset)
            .components()
            .all(|part| matches!(part, Component::Normal(_)))
}

fn content_type(path: &Path) -> &'static str {
    match path.extension().and_then(|ext| ext.to_str()).unwrap_or("") {
        "css" => "text/css; charset=utf-8",
        "html" => "text/html; charset=utf-8",
        "ico" => "image/x-icon",
        "js" => "text/javascript; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "png" => "image/png",
        "svg" => "image/svg+xml",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    }
}

fn file_response(path: &Path, bytes: Vec<u8>) -> Response {
    (
        [(
            header::CONTENT_TYPE,
            HeaderValue::from_static(content_type(path)),
        )],
        bytes,
    )
        .into_response()
}
