use std::{
    io::SeekFrom,
    path::{Path as FsPath, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{delete, get, post},
    Json, Router,
};
use bitmagnet_ui_core::{
    AnnasArchive, BookResult, JellyfinItem, JellyfinStreamKind, Libgen, ServiceError,
};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};
use tokio_util::io::ReaderStream;
use url::Url;

use crate::{
    bad_request, not_configured, parse_json, provider_failed, server_error, AppState, Providers,
};
use crate::library::{LibraryBook, NewLibraryBook};

const MAX_BOOK_BYTES: u64 = 512 * 1024 * 1024;

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/jellyfin/status", get(jellyfin_status))
        .route("/api/jellyfin/items", get(jellyfin_items))
        .route("/api/jellyfin/items/:id", get(jellyfin_item))
        .route("/api/jellyfin/images/:id", get(jellyfin_image))
        .route("/api/jellyfin/stream/:kind/:id", get(jellyfin_stream))
        .route("/api/books/search", get(books_search))
        .route("/api/books/download", post(books_download))
        .route("/api/library", get(library_list))
        .route("/api/library/:id", delete(library_remove))
        .route("/api/library/:id/file", get(library_file))
        .route("/api/library/:id/download", get(library_download))
}

fn valid_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_'))
}

fn valid_md5(value: &str) -> bool {
    value.len() == 32 && value.chars().all(|ch| ch.is_ascii_hexdigit())
}

fn error_response(status: StatusCode, message: impl Into<String>) -> Response {
    (status, Json(json!({ "error": message.into() }))).into_response()
}

fn canonical_book_source(value: &str) -> Option<&'static str> {
    match value.trim().to_ascii_lowercase().replace(['-', '_'], "").as_str() {
        "annas" | "annasarchive" => Some("annas"),
        "libgen" => Some("libgen"),
        _ => None,
    }
}

fn normalize_format(value: Option<&str>, url: Option<&str>) -> String {
    let allowed = ["epub", "pdf", "mobi", "azw3", "fb2", "djvu", "txt", "cbz", "cbr"];
    if let Some(raw) = value {
        let lowered = raw.trim().to_ascii_lowercase();
        if allowed.contains(&lowered.as_str()) {
            return lowered;
        }
    }
    if let Some(url) = url {
        if let Ok(parsed) = Url::parse(url) {
            if let Some(ext) = parsed.path().rsplit('.').next() {
                let ext = ext.to_ascii_lowercase();
                if allowed.contains(&ext.as_str()) {
                    return ext;
                }
            }
        }
    }
    "bin".to_string()
}

fn clean_text(value: Option<&str>, max_len: usize) -> Option<String> {
    let trimmed = value?.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(trimmed.chars().take(max_len).collect())
}

// --- Jellyfin ---

#[derive(Deserialize)]
struct JellyfinItemsQuery {
    q: Option<String>,
    limit: Option<u32>,
    offset: Option<u32>,
}

async fn jellyfin_status(State(state): State<AppState>) -> Response {
    let providers = state.providers();
    let Some(jellyfin) = providers.jellyfin.as_ref() else {
        return not_configured("jellyfin", "configure it in Settings");
    };
    match jellyfin.public_info().await {
        Ok(info) => Json(info).into_response(),
        Err(err) => provider_failed(err),
    }
}

async fn jellyfin_items(
    State(state): State<AppState>,
    Query(query): Query<JellyfinItemsQuery>,
) -> Response {
    let providers = state.providers();
    let Some(jellyfin) = providers.jellyfin.as_ref() else {
        return not_configured("jellyfin", "configure it in Settings");
    };
    let search = query.q.unwrap_or_default();
    let search = search.trim();
    if search.is_empty() {
        return bad_request("q is required");
    }
    if search.chars().count() > 200 {
        return bad_request("q is too long");
    }
    let limit = query.limit.unwrap_or(40).clamp(1, 100);
    let offset = query.offset.unwrap_or(0).min(10_000);
    match jellyfin.search(search, limit, offset).await {
        Ok(items) => Json(
            items
                .into_iter()
                .map(jellyfin_item_json)
                .collect::<Vec<_>>(),
        )
        .into_response(),
        Err(err) => provider_failed(err),
    }
}

fn jellyfin_item_json(item: JellyfinItem) -> serde_json::Value {
    json!({
        "id": item.id,
        "name": item.name,
        "type": item.item_type,
        "overview": item.overview,
        "productionYear": item.production_year,
        "runTimeTicks": item.run_time_ticks,
        "genres": item.genres,
        "artists": item.artists,
        "seriesName": item.series_name,
        "seasonNumber": item.season_number,
        "indexNumber": item.index_number,
        "album": item.album,
    })
}

async fn jellyfin_item(State(state): State<AppState>, Path(id): Path<String>) -> Response {
    if !valid_id(&id) {
        return bad_request("invalid item id");
    }
    let providers = state.providers();
    let Some(jellyfin) = providers.jellyfin.as_ref() else {
        return not_configured("jellyfin", "configure it in Settings");
    };
    match jellyfin.item(&id).await {
        Ok(item) => Json(jellyfin_item_json(item)).into_response(),
        Err(err) => provider_failed(err),
    }
}

#[derive(Deserialize)]
struct ImageQuery {
    max_width: Option<u32>,
}

async fn jellyfin_image(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(query): Query<ImageQuery>,
) -> Response {
    if !valid_id(&id) {
        return bad_request("invalid item id");
    }
    let providers = state.providers();
    let Some(jellyfin) = providers.jellyfin.as_ref() else {
        return not_configured("jellyfin", "configure it in Settings");
    };
    let width = query.max_width.unwrap_or(360).clamp(80, 1200);
    match jellyfin.image(&id, Some(width)).await {
        Ok(image) => {
            let mut response = Response::new(Body::from(image.bytes));
            if let Ok(value) = HeaderValue::from_str(&image.content_type) {
                response.headers_mut().insert(header::CONTENT_TYPE, value);
            }
            response.headers_mut().insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static("private, max-age=3600"),
            );
            response
        }
        Err(err) => provider_failed(err),
    }
}

async fn jellyfin_stream(
    State(state): State<AppState>,
    Path((kind, id)): Path<(String, String)>,
    headers: HeaderMap,
) -> Response {
    if !valid_id(&id) {
        return bad_request("invalid item id");
    }
    let stream_kind = match kind.as_str() {
        "video" => JellyfinStreamKind::Video,
        "audio" => JellyfinStreamKind::Audio,
        _ => return bad_request("stream kind must be video or audio"),
    };
    let providers = state.providers();
    let Some(jellyfin) = providers.jellyfin.as_ref() else {
        return not_configured("jellyfin", "configure it in Settings");
    };
    let range = headers
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok())
        .map(str::trim)
        .filter(|value| value.starts_with("bytes=") && value.len() <= 100)
        .map(ToString::to_string);
    match jellyfin.stream(&id, stream_kind, range.as_deref()).await {
        Ok(upstream) => {
            let status = StatusCode::from_u16(upstream.status().as_u16())
                .unwrap_or(StatusCode::BAD_GATEWAY);
            let upstream_headers = upstream.headers().clone();
            let body = Body::from_stream(upstream.bytes_stream().map(|item| {
                item.map_err(|err| std::io::Error::new(std::io::ErrorKind::Other, err))
            }));
            let mut response = Response::new(body);
            *response.status_mut() = status;
            for name in [
                header::CONTENT_TYPE,
                header::CONTENT_LENGTH,
                header::CONTENT_RANGE,
                header::ACCEPT_RANGES,
                header::CACHE_CONTROL,
            ] {
                if let Some(value) = upstream_headers.get(&name) {
                    response.headers_mut().insert(name, value.clone());
                }
            }
            response
        }
        Err(err) => provider_failed(err),
    }
}

// --- Books ---

#[derive(Deserialize)]
struct BooksSearchQuery {
    q: Option<String>,
    format: Option<String>,
    language: Option<String>,
    limit: Option<u32>,
}

#[derive(Serialize)]
struct ProviderError {
    provider: String,
    message: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BooksSearchResponse {
    items: Vec<BookResult>,
    errors: Vec<ProviderError>,
}

async fn annas_search(
    provider: &AnnasArchive,
    query: &str,
    format: Option<&str>,
    language: Option<&str>,
    limit: u32,
) -> Result<Vec<BookResult>, ServiceError> {
    provider.search(query, format, language, limit).await
}

async fn libgen_search(
    provider: &Libgen,
    query: &str,
    format: Option<&str>,
    language: Option<&str>,
    limit: u32,
) -> Result<Vec<BookResult>, ServiceError> {
    let _ = (format, language);
    provider.search(query, format, language, limit).await
}

async fn books_search(
    State(state): State<AppState>,
    Query(query): Query<BooksSearchQuery>,
) -> Response {
    let text = query.q.unwrap_or_default();
    let text = text.trim();
    if text.is_empty() {
        return bad_request("q is required");
    }
    if text.chars().count() > 200 {
        return bad_request("q is too long");
    }
    let limit = query.limit.unwrap_or(25).clamp(1, 50);
    let format = clean_text(query.format.as_deref(), 12);
    let language = clean_text(query.language.as_deref(), 12);
    let providers = state.providers();
    let providers = &providers;
    let mut items: Vec<BookResult> = Vec::new();
    let mut errors: Vec<ProviderError> = Vec::new();
    let mut attempted = 0usize;
    let mut succeeded = 0usize;
    for name in &providers.book_priority {
        match name.as_str() {
            "annas" => {
                if let Some(provider) = providers.annas_archive.as_ref() {
                    attempted += 1;
                    match annas_search(provider, text, format.as_deref(), language.as_deref(), limit)
                        .await
                    {
                        Ok(results) => {
                            succeeded += 1;
                            for result in results {
                                if !items
                                    .iter()
                                    .any(|existing| existing.md5 == result.md5 && !result.md5.is_empty())
                                {
                                    items.push(result);
                                }
                            }
                        }
                        Err(err) => errors.push(ProviderError {
                            provider: "annas".to_string(),
                            message: err.message,
                        }),
                    }
                }
            }
            "libgen" => {
                if let Some(provider) = providers.libgen.as_ref() {
                    attempted += 1;
                    match libgen_search(provider, text, format.as_deref(), language.as_deref(), limit)
                        .await
                    {
                        Ok(results) => {
                            succeeded += 1;
                            for result in results {
                                if !items
                                    .iter()
                                    .any(|existing| existing.md5 == result.md5 && !result.md5.is_empty())
                                {
                                    items.push(result);
                                }
                            }
                        }
                        Err(err) => errors.push(ProviderError {
                            provider: "libgen".to_string(),
                            message: err.message,
                        }),
                    }
                }
            }
            _ => {}
        }
        if items.len() >= limit as usize {
            break;
        }
    }
    if attempted == 0 {
        return not_configured(
            "books",
            "Set ANNAS_ARCHIVE_URL or LIBGEN_URL to search books",
        );
    }
    if succeeded == 0 && !errors.is_empty() {
        let message = errors
            .iter()
            .map(|err| format!("{}: {}", err.provider, err.message))
            .collect::<Vec<_>>()
            .join("; ");
        return error_response(StatusCode::BAD_GATEWAY, message);
    }
    items.truncate(limit as usize);
    Json(BooksSearchResponse { items, errors }).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BookDownloadRequest {
    source: String,
    md5: String,
    title: Option<String>,
    author: Option<String>,
    format: Option<String>,
    year: Option<String>,
    language: Option<String>,
}

fn temp_download_path(dir: &FsPath) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    dir.join(format!(".incoming-{nanos:x}.tmp"))
}

async fn fetch_to_file(url: &str, path: &FsPath) -> Result<u64, String> {
    let parsed = Url::parse(url).map_err(|_| "download URL is invalid".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("download URL must use http or https".to_string());
    }
    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|err| format!("build download client: {err}"))?;
    let response = client
        .get(parsed)
        .send()
        .await
        .map_err(|err| format!("download request failed: {err}"))?;
    if !response.status().is_success() {
        return Err(format!("download returned HTTP {}", response.status()));
    }
    if let Some(length) = response.content_length() {
        if length > MAX_BOOK_BYTES {
            return Err("book is larger than the 512 MiB download limit".to_string());
        }
    }
    let mut file = tokio::fs::File::create(path)
        .await
        .map_err(|err| format!("create download file: {err}"))?;
    let mut stream = response.bytes_stream();
    let mut total = 0u64;
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|err| format!("read download stream: {err}"))?;
        total = total.saturating_add(chunk.len() as u64);
        if total > MAX_BOOK_BYTES {
            return Err("book is larger than the 512 MiB download limit".to_string());
        }
        file.write_all(&chunk)
            .await
            .map_err(|err| format!("write download file: {err}"))?;
    }
    file.flush()
        .await
        .map_err(|err| format!("flush download file: {err}"))?;
    if total == 0 {
        return Err("download returned an empty file".to_string());
    }
    Ok(total)
}

async fn resolve_book_link(
    providers: &Providers,
    source: &str,
    md5: &str,
) -> Result<String, Response> {
    match source {
        "annas" => {
            let Some(provider) = providers.annas_archive.as_ref() else {
                return Err(not_configured(
                    "annasArchive",
                    "configure it in Settings to download from Anna's Archive",
                ));
            };
            match provider.resolve_download(md5).await {
                Ok(url) => Ok(url),
                Err(err) => Err(provider_failed(err)),
            }
        }
        "libgen" => {
            let Some(provider) = providers.libgen.as_ref() else {
                return Err(not_configured(
                    "libgen",
                    "configure it in Settings to download from LibGen",
                ));
            };
            match provider.resolve_download(md5).await {
                Ok(url) => Ok(url),
                Err(err) => Err(provider_failed(err)),
            }
        }
        _ => Err(bad_request("source must be annas or libgen")),
    }
}

async fn books_download(
    State(state): State<AppState>,
    body: Result<Json<BookDownloadRequest>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let request = match parse_json(body) {
        Ok(value) => value,
        Err(response) => return response,
    };
    let md5 = request.md5.trim().to_ascii_lowercase();
    if !valid_md5(&md5) {
        return bad_request("md5 must be a 32 character hex string");
    }
    let Some(source) = canonical_book_source(&request.source) else {
        return bad_request("source must be annas or libgen");
    };
    let providers = state.providers();
    let Some(library) = providers.library.as_ref() else {
        return not_configured("library", "configure BOOKS_DIR in Settings to enable book downloads");
    };
    if let Ok(Some(existing)) = library.find_by_source(source, &md5).await {
        return Json(json!({ "book": existing, "duplicate": true })).into_response();
    }
    let url = match resolve_book_link(&providers, source, &md5).await {
        Ok(url) => url,
        Err(response) => return response,
    };
    let format = normalize_format(request.format.as_deref(), Some(&url));
    if let Err(err) = library.ensure_dir() {
        return server_error(err);
    }
    let temp = temp_download_path(library.dir());
    let size = match fetch_to_file(&url, &temp).await {
        Ok(size) => size,
        Err(err) => {
            let _ = tokio::fs::remove_file(&temp).await;
            return error_response(StatusCode::BAD_GATEWAY, err);
        }
    };
    let input = NewLibraryBook {
        title: clean_text(request.title.as_deref(), 300)
            .unwrap_or_else(|| format!("Book {md5}")),
        author: clean_text(request.author.as_deref(), 200),
        format: format.clone(),
        source: source.to_string(),
        md5: md5.clone(),
        language: clean_text(request.language.as_deref(), 32),
        year: clean_text(request.year.as_deref(), 12),
    };
    match library.add_download(input, &temp, &format, size).await {
        Ok((book, duplicate)) => {
            Json(json!({ "book": book, "duplicate": duplicate })).into_response()
        }
        Err(err) => {
            let _ = tokio::fs::remove_file(&temp).await;
            server_error(err)
        }
    }
}

// --- Library ---

fn library_not_configured() -> Response {
    not_configured("library", "configure BOOKS_DIR in Settings to enable the book library")
}

async fn library_list(State(state): State<AppState>) -> Response {
    let providers = state.providers();
    let Some(library) = providers.library.as_ref() else {
        return library_not_configured();
    };
    match library.list().await {
        Ok(mut books) => {
            books.sort_by(|a, b| b.added_at.cmp(&a.added_at));
            Json(books).into_response()
        }
        Err(err) => server_error(err),
    }
}

async fn library_remove(State(state): State<AppState>, Path(id): Path<String>) -> Response {
    if !valid_id(&id) {
        return bad_request("invalid book id");
    }
    let providers = state.providers();
    let Some(library) = providers.library.as_ref() else {
        return library_not_configured();
    };
    match library.remove(&id).await {
        Ok(true) => Json(json!({ "ok": true })).into_response(),
        Ok(false) => error_response(StatusCode::NOT_FOUND, "book not found"),
        Err(err) => server_error(err),
    }
}

fn book_content_type(format: &str) -> &'static str {
    match format {
        "epub" => "application/epub+zip",
        "pdf" => "application/pdf",
        "txt" => "text/plain; charset=utf-8",
        "cbz" => "application/vnd.comicbook+zip",
        _ => "application/octet-stream",
    }
}

async fn book_file_response(
    state: &AppState,
    id: &str,
    headers: &HeaderMap,
    attachment: bool,
) -> Response {
    if !valid_id(id) {
        return bad_request("invalid book id");
    }
    let providers = state.providers();
    let Some(library) = providers.library.as_ref() else {
        return library_not_configured();
    };
    let book = match library.get(id).await {
        Ok(Some(book)) => book,
        Ok(None) => return error_response(StatusCode::NOT_FOUND, "book not found"),
        Err(err) => return server_error(err),
    };
    let Some(path) = library.file_path_for(&book) else {
        return server_error("library index contains an invalid filename");
    };
    serve_file(&path, &book, headers, attachment).await
}

async fn serve_file(
    path: &FsPath,
    book: &LibraryBook,
    headers: &HeaderMap,
    attachment: bool,
) -> Response {
    let mut file = match tokio::fs::File::open(path).await {
        Ok(file) => file,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return error_response(StatusCode::NOT_FOUND, "book file is missing")
        }
        Err(err) => return server_error(format!("open book file: {err}")),
    };
    let total = match file.metadata().await {
        Ok(metadata) => metadata.len(),
        Err(err) => return server_error(format!("stat book file: {err}")),
    };
    let range_header = headers
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok())
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let (start, end, partial) = match range_header {
        Some(value) => match parse_range(value, total) {
            Some((start, end)) => (start, end, true),
            None => {
                let mut response =
                    error_response(StatusCode::RANGE_NOT_SATISFIABLE, "invalid range");
                if let Ok(value) = HeaderValue::from_str(&format!("bytes */{total}")) {
                    response.headers_mut().insert(header::CONTENT_RANGE, value);
                }
                return response;
            }
        },
        None => {
            if total == 0 {
                (0, 0, false)
            } else {
                (0, total - 1, false)
            }
        }
    };
    let length = if total == 0 { 0 } else { end - start + 1 };
    if start > 0 {
        if let Err(err) = file.seek(SeekFrom::Start(start)).await {
            return server_error(format!("seek book file: {err}"));
        }
    }
    let body = if length == 0 {
        Body::empty()
    } else {
        Body::from_stream(ReaderStream::new(file.take(length)))
    };
    let mut response = Response::new(body);
    *response.status_mut() = if partial {
        StatusCode::PARTIAL_CONTENT
    } else {
        StatusCode::OK
    };
    let out = response.headers_mut();
    out.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static(book_content_type(&book.format)),
    );
    out.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    if let Ok(value) = HeaderValue::from_str(&length.to_string()) {
        out.insert(header::CONTENT_LENGTH, value);
    }
    if partial {
        if let Ok(value) = HeaderValue::from_str(&format!("bytes {start}-{end}/{total}")) {
            out.insert(header::CONTENT_RANGE, value);
        }
    }
    out.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, max-age=0, must-revalidate"),
    );
    let disposition = if attachment {
        format!("attachment; filename=\"book-{}.{}\"", book.id, book.format)
    } else {
        format!("inline; filename=\"book-{}.{}\"", book.id, book.format)
    };
    if let Ok(value) = HeaderValue::from_str(&disposition) {
        out.insert(header::CONTENT_DISPOSITION, value);
    }
    response
}

fn parse_range(value: &str, total: u64) -> Option<(u64, u64)> {
    let spec = value.strip_prefix("bytes=")?;
    if spec.contains(',') || total == 0 {
        return None;
    }
    let (start_part, end_part) = spec.split_once('-')?;
    if start_part.is_empty() {
        let suffix: u64 = end_part.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total.saturating_sub(suffix);
        Some((start, total - 1))
    } else {
        let start: u64 = start_part.parse().ok()?;
        if start >= total {
            return None;
        }
        let end = if end_part.is_empty() {
            total - 1
        } else {
            end_part.parse::<u64>().ok()?.min(total - 1)
        };
        if end < start {
            return None;
        }
        Some((start, end))
    }
}

async fn library_file(
    State(state): State<AppState>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    book_file_response(&state, &id, &headers, false).await
}

async fn library_download(
    State(state): State<AppState>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    book_file_response(&state, &id, &headers, true).await
}
