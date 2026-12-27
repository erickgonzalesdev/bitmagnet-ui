use std::{
    net::SocketAddr,
    path::{Component, Path, PathBuf},
};

use axum::{
    extract::{rejection::JsonRejection, DefaultBodyLimit, Path as AxumPath, Query, State},
    http::{header, HeaderValue, StatusCode, Uri},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use bitmagnet_ui_core::{
    AnnasArchive, Jellyfin, Libgen, Prowlarr, Qbittorrent, ServiceError, Slskd,
    SlskdDownloadFile, TorrentAction, Upstream, VERSION,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::net::TcpListener;

mod library;
mod media;

pub use library::{Library, LibraryBook, NewLibraryBook};

pub const DEFAULT_UPSTREAM: &str = "http://127.0.0.1:3333";
const MAX_GRAPHQL_BODY: usize = 256 * 1024;

#[derive(Clone, Default)]
pub struct Providers {
    pub prowlarr: Option<Prowlarr>,
    pub qbittorrent: Option<Qbittorrent>,
    pub soulseek: Option<Slskd>,
    pub jellyfin: Option<Jellyfin>,
    pub annas_archive: Option<AnnasArchive>,
    pub libgen: Option<Libgen>,
    pub library: Option<Library>,
    pub book_priority: Vec<String>,
}

pub fn parse_book_priority(value: Option<&str>) -> Vec<String> {
    let mut priority = Vec::new();
    if let Some(value) = value {
        for item in value.split(',') {
            let normalized = match item.trim().to_ascii_lowercase().replace(['-', '_'], "") {
                name if name == "annas" || name == "annasarchive" => "annas",
                name if name == "libgen" => "libgen",
                _ => continue,
            };
            if !priority.iter().any(|existing| existing == normalized) {
                priority.push(normalized.to_string());
            }
        }
    }
    if priority.is_empty() {
        priority.push("annas".to_string());
        priority.push("libgen".to_string());
    }
    priority
}

pub fn providers_from_env() -> Providers {
    let env = |name: &str| std::env::var(name).ok().filter(|value| !value.trim().is_empty());
    let prowlarr = match (env("PROWLARR_URL"), env("PROWLARR_API_KEY")) {
        (Some(base), Some(key)) => Some(Prowlarr::new(&base, &key)),
        _ => None,
    };
    let qbittorrent = env("QBITTORRENT_URL").map(|base| {
        Qbittorrent::new(
            &base,
            &std::env::var("QBITTORRENT_USERNAME").unwrap_or_default(),
            &std::env::var("QBITTORRENT_PASSWORD").unwrap_or_default(),
        )
    });
    let soulseek = env("SLSKD_URL").map(|base| {
        Slskd::new(
            &base,
            &std::env::var("SLSKD_API_KEY").unwrap_or_default(),
        )
    });
    let jellyfin = match (env("JELLYFIN_URL"), env("JELLYFIN_API_KEY")) {
        (Some(base), Some(key)) => Some(
            Jellyfin::new(&base, &key).with_user(
                env("JELLYFIN_USER_ID").as_deref(),
                env("JELLYFIN_USER_NAME").as_deref(),
            ),
        ),
        _ => None,
    };
    let annas_archive = env("ANNAS_ARCHIVE_URL").map(|base| {
        let key = env("ANNAS_ARCHIVE_API_KEY").or_else(|| env("ANNAS_SECRET_KEY"));
        let cookie = env("ANNAS_ARCHIVE_COOKIE");
        AnnasArchive::new(&base, key.as_deref(), cookie.as_deref())
    });
    let libgen = env("LIBGEN_URL").map(|base| {
        Libgen::new(&base, env("LIBGEN_SEARCH_PATH").as_deref())
    });
    let library = env("BOOKS_DIR").map(Library::new);
    let book_priority = parse_book_priority(env("BOOK_SOURCE_PRIORITY").as_deref());
    Providers {
        prowlarr,
        qbittorrent,
        soulseek,
        jellyfin,
        annas_archive,
        libgen,
        library,
        book_priority,
    }
}

#[derive(Clone)]
pub struct AppState {
    pub upstream: Upstream,
    pub dist: PathBuf,
    pub providers: Providers,
}

impl AppState {
    pub fn new(upstream: Upstream, dist: PathBuf) -> Self {
        Self {
            upstream,
            dist,
            providers: providers_from_env(),
        }
    }

    pub fn with_providers(upstream: Upstream, dist: PathBuf, providers: Providers) -> Self {
        Self {
            upstream,
            dist,
            providers,
        }
    }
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
        .route("/api/prowlarr/search", get(prowlarr_search))
        .route("/api/torrents", get(torrent_list))
        .route("/api/torrents/add", post(torrent_add))
        .route("/api/torrents/action", post(torrent_action))
        .route("/api/soulseek/status", get(soulseek_status))
        .route("/api/soulseek/search", post(soulseek_search))
        .route("/api/soulseek/search/:id", get(soulseek_search_status))
        .route("/api/soulseek/download", post(soulseek_download))
        .route("/api/soulseek/action", post(soulseek_action))
        .merge(media::routes())
        .fallback(spa)
        .layer(DefaultBodyLimit::max(MAX_GRAPHQL_BODY))
        .with_state(state)
}

pub async fn serve(addr: SocketAddr, dist: PathBuf) -> Result<(), String> {
    let listener = TcpListener::bind(addr)
        .await
        .map_err(|err| format!("bind {addr}: {err}"))?;
    let state = AppState::new(upstream_from_env(), dist);
    axum::serve(listener, router(state))
        .await
        .map_err(|err| err.to_string())
}

#[derive(Serialize)]
struct ProviderConfig {
    configured: bool,
    url: Option<String>,
}

#[derive(Serialize)]
struct ConfigProviders {
    prowlarr: ProviderConfig,
    qbittorrent: ProviderConfig,
    soulseek: ProviderConfig,
    jellyfin: ProviderConfig,
    library: ProviderConfig,
    #[serde(rename = "annasArchive")]
    annas_archive: ProviderConfig,
    libgen: ProviderConfig,
}

#[derive(Serialize)]
struct ConfigResponse {
    version: &'static str,
    upstream: String,
    providers: ConfigProviders,
}

async fn config(State(state): State<AppState>) -> Json<ConfigResponse> {
    let provider = |configured: bool, url: Option<&str>| ProviderConfig {
        configured,
        url: url.map(str::to_string),
    };
    Json(ConfigResponse {
        version: VERSION,
        upstream: state.upstream.base().to_string(),
        providers: ConfigProviders {
            prowlarr: provider(
                state.providers.prowlarr.is_some(),
                state.providers.prowlarr.as_ref().map(|item| item.base()),
            ),
            qbittorrent: provider(
                state.providers.qbittorrent.is_some(),
                state.providers.qbittorrent.as_ref().map(|item| item.base()),
            ),
            soulseek: provider(
                state.providers.soulseek.is_some(),
                state.providers.soulseek.as_ref().map(|item| item.base()),
            ),
            jellyfin: provider(
                state.providers.jellyfin.is_some(),
                state.providers.jellyfin.as_ref().map(|item| item.base()),
            ),
            library: provider(state.providers.library.is_some(), None),
            annas_archive: provider(
                state.providers.annas_archive.is_some(),
                state.providers.annas_archive.as_ref().map(|item| item.base()),
            ),
            libgen: provider(
                state.providers.libgen.is_some(),
                state.providers.libgen.as_ref().map(|item| item.base()),
            ),
        },
    })
}

async fn graphql(
    State(state): State<AppState>,
    body: Result<Json<Value>, JsonRejection>,
) -> Response {
    let body = match parse_json(body) {
        Ok(body) => body,
        Err(response) => return response,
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
            Json(json!({
                "error": format!("bitmagnet unreachable at {}: {err}", state.upstream.graphql_url())
            })),
        )
            .into_response(),
    }
}

pub(crate) fn parse_json<T>(body: Result<Json<T>, JsonRejection>) -> Result<T, Response> {
    match body {
        Ok(Json(value)) => Ok(value),
        Err(err) => Err((
            err.status(),
            Json(json!({ "error": err.body_text() })),
        )
            .into_response()),
    }
}

pub(crate) fn bad_request(message: impl Into<String>) -> Response {
    (
        StatusCode::BAD_REQUEST,
        Json(json!({ "error": message.into() })),
    )
        .into_response()
}

pub(crate) fn not_configured(service: &str, hint: &str) -> Response {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(json!({
            "error": format!("{service} is not configured ({hint})")
        })),
    )
        .into_response()
}

pub(crate) fn provider_failed(err: ServiceError) -> Response {
    (StatusCode::BAD_GATEWAY, Json(json!({ "error": err.message }))).into_response()
}

pub(crate) fn server_error(message: impl Into<String>) -> Response {
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(json!({ "error": message.into() })),
    )
        .into_response()
}

#[derive(Deserialize)]
struct ProwlarrQuery {
    q: Option<String>,
    categories: Option<String>,
    limit: Option<u32>,
    offset: Option<u32>,
}

async fn prowlarr_search(
    State(state): State<AppState>,
    Query(params): Query<ProwlarrQuery>,
) -> Response {
    let Some(client) = state.providers.prowlarr.as_ref() else {
        return not_configured("prowlarr", "set PROWLARR_URL and PROWLARR_API_KEY");
    };
    let query = params.q.unwrap_or_default().trim().to_string();
    if query.is_empty() {
        return bad_request("query is required");
    }
    let categories: Vec<i32> = params
        .categories
        .unwrap_or_default()
        .split(',')
        .filter_map(|value| value.trim().parse::<i32>().ok())
        .collect();
    let limit = params.limit.unwrap_or(50).clamp(1, 200);
    let offset = params.offset.unwrap_or(0);
    match client.search(&query, &categories, limit, offset).await {
        Ok(value) => Json(value).into_response(),
        Err(err) => provider_failed(err),
    }
}

async fn torrent_list(State(state): State<AppState>) -> Response {
    let Some(client) = state.providers.qbittorrent.as_ref() else {
        return not_configured(
            "qbittorrent",
            "set QBITTORRENT_URL (and optional QBITTORRENT_USERNAME/QBITTORRENT_PASSWORD)",
        );
    };
    match tokio::join!(
        client.version(),
        client.transfer_info(),
        client.torrents()
    ) {
        (Ok(version), Ok(transfer), Ok(torrents)) => Json(json!({
            "version": version,
            "transfer": transfer,
            "torrents": torrents,
        }))
        .into_response(),
        (version, transfer, torrents) => provider_failed(
            [version.err(), transfer.err(), torrents.err()]
                .into_iter()
                .flatten()
                .next()
                .unwrap_or_else(|| ServiceError::new("qbittorrent request failed")),
        ),
    }
}

#[derive(Deserialize)]
struct AddTorrentRequest {
    urls: String,
    savepath: Option<String>,
    category: Option<String>,
}

async fn torrent_add(
    State(state): State<AppState>,
    body: Result<Json<AddTorrentRequest>, JsonRejection>,
) -> Response {
    let Some(client) = state.providers.qbittorrent.as_ref() else {
        return not_configured("qbittorrent", "set QBITTORRENT_URL");
    };
    let request = match parse_json(body) {
        Ok(request) => request,
        Err(response) => return response,
    };
    if request.urls.trim().is_empty() {
        return bad_request("urls is required");
    }
    match client
        .add(
            request.urls.trim(),
            request.savepath.as_deref(),
            request.category.as_deref(),
        )
        .await
    {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(err) => provider_failed(err),
    }
}

#[derive(Deserialize)]
struct TorrentActionRequest {
    action: String,
    hashes: String,
    #[serde(rename = "deleteFiles")]
    delete_files: Option<bool>,
}

async fn torrent_action(
    State(state): State<AppState>,
    body: Result<Json<TorrentActionRequest>, JsonRejection>,
) -> Response {
    let Some(client) = state.providers.qbittorrent.as_ref() else {
        return not_configured("qbittorrent", "set QBITTORRENT_URL");
    };
    let request = match parse_json(body) {
        Ok(request) => request,
        Err(response) => return response,
    };
    let action = match request.action.as_str() {
        "pause" => TorrentAction::Pause,
        "resume" => TorrentAction::Resume,
        "delete" => TorrentAction::Delete,
        other => return bad_request(format!("unknown torrent action: {other}")),
    };
    let hashes = request.hashes.trim();
    if hashes.is_empty() {
        return bad_request("hashes is required");
    }
    match client
        .action(action, hashes, request.delete_files.unwrap_or(false))
        .await
    {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(err) => provider_failed(err),
    }
}

async fn soulseek_status(State(state): State<AppState>) -> Response {
    let Some(client) = state.providers.soulseek.as_ref() else {
        return not_configured("soulseek", "set SLSKD_URL and SLSKD_API_KEY");
    };
    match tokio::join!(client.server_state(), client.transfers()) {
        (Ok(server), Ok(transfers)) => Json(json!({
            "server": server,
            "transfers": transfers,
        }))
        .into_response(),
        (server, transfers) => provider_failed(
            [server.err(), transfers.err()]
                .into_iter()
                .flatten()
                .next()
                .unwrap_or_else(|| ServiceError::new("slskd request failed")),
        ),
    }
}

#[derive(Deserialize)]
struct SoulseekSearchRequest {
    query: String,
}

async fn soulseek_search(
    State(state): State<AppState>,
    body: Result<Json<SoulseekSearchRequest>, JsonRejection>,
) -> Response {
    let Some(client) = state.providers.soulseek.as_ref() else {
        return not_configured("soulseek", "set SLSKD_URL");
    };
    let request = match parse_json(body) {
        Ok(request) => request,
        Err(response) => return response,
    };
    let query = request.query.trim();
    if query.is_empty() {
        return bad_request("query is required");
    }
    match client.start_search(query).await {
        Ok(value) => Json(value).into_response(),
        Err(err) => provider_failed(err),
    }
}

async fn soulseek_search_status(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
) -> Response {
    let Some(client) = state.providers.soulseek.as_ref() else {
        return not_configured("soulseek", "set SLSKD_URL");
    };
    if id.trim().is_empty() {
        return bad_request("search id is required");
    }
    match client.search(&id).await {
        Ok(value) => Json(value).into_response(),
        Err(err) => provider_failed(err),
    }
}

#[derive(Deserialize)]
struct SoulseekDownloadRequest {
    username: String,
    files: Vec<SlskdDownloadFile>,
}

async fn soulseek_download(
    State(state): State<AppState>,
    body: Result<Json<SoulseekDownloadRequest>, JsonRejection>,
) -> Response {
    let Some(client) = state.providers.soulseek.as_ref() else {
        return not_configured("soulseek", "set SLSKD_URL");
    };
    let request = match parse_json(body) {
        Ok(request) => request,
        Err(response) => return response,
    };
    let username = request.username.trim();
    if username.is_empty() {
        return bad_request("username is required");
    }
    if request.files.is_empty() {
        return bad_request("at least one file is required");
    }
    match client.download(username, &request.files).await {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(err) => provider_failed(err),
    }
}

#[derive(Deserialize)]
struct SoulseekActionRequest {
    action: String,
    username: Option<String>,
    id: Option<String>,
}

async fn soulseek_action(
    State(state): State<AppState>,
    body: Result<Json<SoulseekActionRequest>, JsonRejection>,
) -> Response {
    let Some(client) = state.providers.soulseek.as_ref() else {
        return not_configured("soulseek", "set SLSKD_URL");
    };
    let request = match parse_json(body) {
        Ok(request) => request,
        Err(response) => return response,
    };
    let result = match request.action.as_str() {
        "cancel" => {
            let (Some(username), Some(id)) = (request.username.as_deref(), request.id.as_deref())
            else {
                return bad_request("username and id are required to cancel");
            };
            client.cancel_download(username.trim(), id.trim()).await
        }
        "clear_completed" => client.clear_completed().await,
        other => return bad_request(format!("unknown soulseek action: {other}")),
    };
    match result {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(err) => provider_failed(err),
    }
}

async fn spa(State(state): State<AppState>, uri: Uri) -> Response {
    let path = uri.path();
    if path.starts_with("/api/") {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "not found" })),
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
