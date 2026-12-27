use std::{
    net::SocketAddr,
    path::{Component, Path, PathBuf},
    sync::{Arc, RwLock},
};

use axum::{
    extract::{rejection::JsonRejection, DefaultBodyLimit, Path as AxumPath, Query, State},
    http::{header, HeaderValue, StatusCode, Uri},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use bitmagnet_ui_core::{
    AnnasArchive, Jellyfin, Libgen, Prowlarr, Qbittorrent, ServiceError, Slskd, SlskdDownloadFile,
    TorrentAction, Upstream, VERSION,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::net::TcpListener;

mod library;
mod media;
mod settings;

pub use library::{Library, LibraryBook, NewLibraryBook};
pub use settings::{
    delete_stored, load_stored, save_stored, Settings, SettingsPatch, SettingsStore, SettingsView,
    StoredSettings,
};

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
    Settings::from_env().providers()
}

#[derive(Clone)]
pub struct Runtime {
    pub upstream: Upstream,
    pub providers: Providers,
    pub settings: Settings,
}

#[derive(Clone)]
pub struct AppState {
    pub dist: PathBuf,
    runtime: Arc<RwLock<Runtime>>,
    settings_store: Option<SettingsStore>,
}

impl AppState {
    fn from_parts(dist: PathBuf, runtime: Runtime, settings_store: Option<SettingsStore>) -> Self {
        Self {
            dist,
            runtime: Arc::new(RwLock::new(runtime)),
            settings_store,
        }
    }

    pub fn new(upstream: Upstream, dist: PathBuf) -> Self {
        let mut settings = Settings::from_env();
        settings.bitmagnet_url = upstream.base().to_string();
        let providers = settings.providers();
        let runtime = Runtime {
            upstream,
            providers,
            settings,
        };
        Self::from_parts(dist, runtime, None)
    }

    pub fn with_providers(upstream: Upstream, dist: PathBuf, providers: Providers) -> Self {
        let mut settings = Settings::from_env();
        settings.bitmagnet_url = upstream.base().to_string();
        let runtime = Runtime {
            upstream,
            providers,
            settings,
        };
        Self::from_parts(dist, runtime, None)
    }

    pub fn load(dist: PathBuf) -> Result<Self, String> {
        Self::load_with_path(dist, settings::default_settings_path())
    }

    pub fn load_with_path(dist: PathBuf, path: PathBuf) -> Result<Self, String> {
        let stored = load_stored(&path)?;
        let settings = Settings::from_env_and_stored(stored.as_ref());
        let runtime = Runtime {
            upstream: settings.upstream(),
            providers: settings.providers(),
            settings,
        };
        Ok(Self::from_parts(
            dist,
            runtime,
            Some(SettingsStore::new(path)),
        ))
    }

    pub fn runtime(&self) -> Runtime {
        self.runtime
            .read()
            .unwrap_or_else(|err| err.into_inner())
            .clone()
    }

    pub fn upstream(&self) -> Upstream {
        self.runtime().upstream
    }

    pub fn providers(&self) -> Providers {
        self.runtime().providers
    }

    fn replace_runtime(&self, runtime: Runtime) {
        *self
            .runtime
            .write()
            .unwrap_or_else(|err| err.into_inner()) = runtime;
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
        .route(
            "/api/settings",
            get(settings_get).put(settings_update).delete(settings_reset),
        )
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
    let state = AppState::load(dist)?;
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
    let runtime = state.runtime();
    let providers = &runtime.providers;
    let provider = |configured: bool, url: Option<&str>| ProviderConfig {
        configured,
        url: url.map(str::to_string),
    };
    Json(ConfigResponse {
        version: VERSION,
        upstream: runtime.upstream.base().to_string(),
        providers: ConfigProviders {
            prowlarr: provider(
                providers.prowlarr.is_some(),
                providers.prowlarr.as_ref().map(|item| item.base()),
            ),
            qbittorrent: provider(
                providers.qbittorrent.is_some(),
                providers.qbittorrent.as_ref().map(|item| item.base()),
            ),
            soulseek: provider(
                providers.soulseek.is_some(),
                providers.soulseek.as_ref().map(|item| item.base()),
            ),
            jellyfin: provider(
                providers.jellyfin.is_some(),
                providers.jellyfin.as_ref().map(|item| item.base()),
            ),
            library: provider(providers.library.is_some(), None),
            annas_archive: provider(
                providers.annas_archive.is_some(),
                providers.annas_archive.as_ref().map(|item| item.base()),
            ),
            libgen: provider(
                providers.libgen.is_some(),
                providers.libgen.as_ref().map(|item| item.base()),
            ),
        },
    })
}

async fn settings_get(State(state): State<AppState>) -> Json<SettingsView> {
    let runtime = state.runtime();
    let stored = state
        .settings_store
        .as_ref()
        .map(SettingsStore::exists)
        .unwrap_or(false);
    Json(runtime.settings.view(stored))
}

async fn settings_update(
    State(state): State<AppState>,
    body: Result<Json<SettingsPatch>, JsonRejection>,
) -> Response {
    let patch = match parse_json(body) {
        Ok(patch) => patch,
        Err(response) => return response,
    };
    let Some(store) = state.settings_store.clone() else {
        return server_error("settings storage is unavailable");
    };
    let _guard = store.lock_owned().await;
    let mut stored = match load_stored(store.path()) {
        Ok(value) => value.unwrap_or_default(),
        Err(err) => return server_error(err),
    };
    if let Err(err) = stored.apply_patch(patch) {
        return bad_request(err);
    }
    if let Err(err) = save_stored(store.path(), &stored) {
        return server_error(err);
    }
    let settings = Settings::from_env_and_stored(Some(&stored));
    let view = settings.view(true);
    state.replace_runtime(Runtime {
        upstream: settings.upstream(),
        providers: settings.providers(),
        settings,
    });
    Json(view).into_response()
}

async fn settings_reset(State(state): State<AppState>) -> Response {
    let Some(store) = state.settings_store.clone() else {
        return server_error("settings storage is unavailable");
    };
    let _guard = store.lock_owned().await;
    if let Err(err) = delete_stored(store.path()) {
        return server_error(err);
    }
    let settings = Settings::from_env_and_stored(None);
    let view = settings.view(false);
    state.replace_runtime(Runtime {
        upstream: settings.upstream(),
        providers: settings.providers(),
        settings,
    });
    Json(view).into_response()
}

async fn graphql(
    State(state): State<AppState>,
    body: Result<Json<Value>, JsonRejection>,
) -> Response {
    let body = match parse_json(body) {
        Ok(body) => body,
        Err(response) => return response,
    };
    let upstream = state.upstream();
    match upstream.forward(&body).await {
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
                "error": format!("bitmagnet unreachable at {}: {err}", upstream.graphql_url())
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
    let providers = state.providers();
    let Some(client) = providers.prowlarr.as_ref() else {
        return not_configured("prowlarr", "configure it in Settings");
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
    let providers = state.providers();
    let Some(client) = providers.qbittorrent.as_ref() else {
        return not_configured("qbittorrent", "configure it in Settings");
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
    let providers = state.providers();
    let Some(client) = providers.qbittorrent.as_ref() else {
        return not_configured("qbittorrent", "configure it in Settings");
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
    let providers = state.providers();
    let Some(client) = providers.qbittorrent.as_ref() else {
        return not_configured("qbittorrent", "configure it in Settings");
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
    let providers = state.providers();
    let Some(client) = providers.soulseek.as_ref() else {
        return not_configured("soulseek", "configure it in Settings");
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
    let providers = state.providers();
    let Some(client) = providers.soulseek.as_ref() else {
        return not_configured("soulseek", "configure it in Settings");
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
    let providers = state.providers();
    let Some(client) = providers.soulseek.as_ref() else {
        return not_configured("soulseek", "configure it in Settings");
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
    let providers = state.providers();
    let Some(client) = providers.soulseek.as_ref() else {
        return not_configured("soulseek", "configure it in Settings");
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
    let providers = state.providers();
    let Some(client) = providers.soulseek.as_ref() else {
        return not_configured("soulseek", "configure it in Settings");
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
