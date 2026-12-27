use std::collections::HashMap;

use axum::{
    body::Body,
    extract::{Form, Path as AxumPath, RawQuery},
    http::{header, HeaderMap, Method, Request, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use bitmagnet_ui::{router, AppState, Providers};
use bitmagnet_ui_core::{Prowlarr, Qbittorrent, Slskd, Upstream};
use serde_json::{json, Value};
use tempfile::TempDir;
use tower::ServiceExt;

fn dist() -> TempDir {
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("assets")).unwrap();
    std::fs::write(dir.path().join("index.html"), "<html>ui</html>").unwrap();
    std::fs::write(dir.path().join("assets/app.js"), "console.log(1)").unwrap();
    dir
}

fn app(dist: &std::path::Path, upstream: &str) -> Router {
    router(AppState::with_providers(
        Upstream::new(upstream),
        dist.to_path_buf(),
        Providers::default(),
    ))
}

fn app_with(dist: &std::path::Path, upstream: &str, providers: Providers) -> Router {
    router(AppState::with_providers(
        Upstream::new(upstream),
        dist.to_path_buf(),
        providers,
    ))
}

async fn body_text(res: Response) -> String {
    let bytes = axum::body::to_bytes(res.into_body(), usize::MAX)
        .await
        .unwrap();
    String::from_utf8(bytes.to_vec()).unwrap()
}

async fn spawn(app: Router) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    format!("http://{addr}")
}

async fn spawn_mock_upstream() -> String {
    spawn(Router::new().route(
        "/graphql",
        post(|Json(body): Json<Value>| async move {
            Json(json!({ "data": { "echo": body["query"] } }))
        }),
    ))
    .await
}

#[tokio::test]
async fn health_and_config() {
    let dir = dist();
    let app = app(dir.path(), "http://127.0.0.1:3333");
    let res = app
        .clone()
        .oneshot(Request::get("/up").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(body_text(res).await, "ok");

    let res = app
        .oneshot(Request::get("/api/config").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let config: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(config["version"], env!("CARGO_PKG_VERSION"));
    assert_eq!(config["upstream"], "http://127.0.0.1:3333");
    assert_eq!(config["providers"]["prowlarr"]["configured"], false);
    assert_eq!(config["providers"]["qbittorrent"]["configured"], false);
    assert_eq!(config["providers"]["soulseek"]["configured"], false);
}

#[tokio::test]
async fn serves_assets_spa_and_api_404() {
    let dir = dist();
    let app = app(dir.path(), "http://127.0.0.1:3333");

    let res = app
        .clone()
        .oneshot(Request::get("/assets/app.js").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(
        res.headers().get(header::CONTENT_TYPE).unwrap(),
        "text/javascript; charset=utf-8"
    );
    assert_eq!(body_text(res).await, "console.log(1)");

    let res = app
        .clone()
        .oneshot(Request::get("/search/deep/link").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(body_text(res).await, "<html>ui</html>");

    let res = app
        .clone()
        .oneshot(Request::get("/../Cargo.toml").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(body_text(res).await, "<html>ui</html>");

    let res = app
        .oneshot(Request::get("/api/nope").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn proxies_graphql_to_upstream() {
    let upstream = spawn_mock_upstream().await;
    let dir = dist();
    let app = app(dir.path(), &upstream);
    let res = app
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/graphql")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"query":"{ version }"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(
        res.headers().get(header::CONTENT_TYPE).unwrap(),
        "application/json"
    );
    let payload: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(payload["data"]["echo"], "{ version }");
}

#[tokio::test]
async fn unreachable_upstream_returns_502() {
    let port = {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.local_addr().unwrap().port()
    };
    let dir = dist();
    let app = app(dir.path(), &format!("http://127.0.0.1:{port}"));
    let res = app
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/graphql")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"query":"{ version }"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::BAD_GATEWAY);
    let payload: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert!(payload["error"].as_str().unwrap().contains("unreachable"));
}

#[tokio::test]
async fn rejects_oversized_graphql_body() {
    let dir = dist();
    let app = app(dir.path(), "http://127.0.0.1:3333");
    let big = format!(r#"{{"query":"{}"}}"#, "x".repeat(300 * 1024));
    let res = app
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/graphql")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(big))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::PAYLOAD_TOO_LARGE);
}

#[tokio::test]
async fn unconfigured_providers_return_503() {
    let dir = dist();
    let app = app(dir.path(), "http://127.0.0.1:3333");
    for uri in ["/api/prowlarr/search?q=x", "/api/torrents", "/api/soulseek/status"] {
        let res = app
            .clone()
            .oneshot(Request::get(uri).body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::SERVICE_UNAVAILABLE, "{uri}");
    }
}

#[tokio::test]
async fn proxies_prowlarr_search() {
    let mock = spawn(Router::new().route(
        "/api/v1/search",
        get(|headers: HeaderMap, RawQuery(query): RawQuery| async move {
            if headers.get("x-api-key").and_then(|value| value.to_str().ok()) != Some("secret") {
                return (StatusCode::UNAUTHORIZED, Json(json!({ "message": "bad key" })));
            }
            let query = query.unwrap_or_default();
            (
                StatusCode::OK,
                Json(json!([{
                    "title": "The Matrix 1999",
                    "indexer": "Demo",
                    "protocol": "torrent",
                    "size": 1024,
                    "seeders": 5,
                    "categories": [{ "id": 2000, "name": "Movies" }],
                    "magnetUrl": "magnet:?xt=urn:btih:abc",
                    "echo": query,
                }])),
            )
        }),
    ))
    .await;
    let dir = dist();
    let app = app_with(
        dir.path(),
        "http://127.0.0.1:3333",
        Providers {
            prowlarr: Some(Prowlarr::new(&mock, "secret")),
            ..Providers::default()
        },
    );
    let res = app
        .oneshot(
            Request::get("/api/prowlarr/search?q=matrix&categories=2000,5000&limit=5")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let payload: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(payload[0]["title"], "The Matrix 1999");
    let echo = payload[0]["echo"].as_str().unwrap();
    assert!(echo.contains("query=matrix"));
    assert!(echo.contains("categories=2000"));
    assert!(echo.contains("categories=5000"));
    assert!(echo.contains("limit=5"));
}

#[tokio::test]
async fn proxies_qbittorrent_management() {
    let mock = spawn(
        Router::new()
            .route(
                "/api/v2/auth/login",
                post(|headers: HeaderMap, Form(form): Form<HashMap<String, String>>| async move {
                    assert_eq!(form.get("username").map(String::as_str), Some("admin"));
                    assert_eq!(form.get("password").map(String::as_str), Some("pw"));
                    let mut response = "Ok.".into_response();
                    response.headers_mut().insert(
                        header::SET_COOKIE,
                        "SID=cookie-value; HttpOnly; Path=/".parse().unwrap(),
                    );
                    let _ = headers;
                    response
                }),
            )
            .route(
                "/api/v2/app/version",
                get(|headers: HeaderMap| async move {
                    if headers.get(header::COOKIE).and_then(|value| value.to_str().ok())
                        != Some("SID=cookie-value")
                    {
                        return (StatusCode::FORBIDDEN, "bad cookie").into_response();
                    }
                    "v5.0.0".into_response()
                }),
            )
            .route(
                "/api/v2/transfer/info",
                get(|| async { Json(json!({ "dl_info_speed": 2048, "connection_status": "connected" })) }),
            )
            .route(
                "/api/v2/torrents/info",
                get(|| async {
                    Json(json!([{
                        "hash": "abc123",
                        "name": "Example Torrent",
                        "size": 2048,
                        "progress": 0.5,
                        "state": "downloading",
                        "dlspeed": 100,
                    }]))
                }),
            )
            .route(
                "/api/v2/torrents/add",
                post(|Form(form): Form<HashMap<String, String>>| async move {
                    assert_eq!(form.get("urls").map(String::as_str), Some("magnet:?xt=urn:btih:abc"));
                    "Ok."
                }),
            )
            .route(
                "/api/v2/torrents/stop",
                post(|Form(form): Form<HashMap<String, String>>| async move {
                    assert_eq!(form.get("hashes").map(String::as_str), Some("abc123"));
                    "Ok."
                }),
            )
            .route(
                "/api/v2/torrents/delete",
                post(|Form(form): Form<HashMap<String, String>>| async move {
                    assert_eq!(form.get("deleteFiles").map(String::as_str), Some("true"));
                    "Ok."
                }),
            ),
    )
    .await;
    let dir = dist();
    let app = app_with(
        dir.path(),
        "http://127.0.0.1:3333",
        Providers {
            qbittorrent: Some(Qbittorrent::new(&mock, "admin", "pw")),
            ..Providers::default()
        },
    );

    let res = app
        .clone()
        .oneshot(Request::get("/api/torrents").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let payload: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(payload["version"], "v5.0.0");
    assert_eq!(payload["transfer"]["dl_info_speed"], 2048);
    assert_eq!(payload["torrents"][0]["hash"], "abc123");

    let res = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/torrents/add")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"urls":"magnet:?xt=urn:btih:abc"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);

    let res = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/torrents/action")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"action":"pause","hashes":"abc123"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);

    let res = app
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/torrents/action")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"action":"delete","hashes":"abc123","deleteFiles":true}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
}

#[tokio::test]
async fn proxies_soulseek() {
    let mock = spawn(
        Router::new()
            .route(
                "/api/v0/server",
                get(|headers: HeaderMap| async move {
                    assert_eq!(
                        headers.get("x-api-key").and_then(|value| value.to_str().ok()),
                        Some("slsk-key")
                    );
                    Json(json!({ "state": "Connected", "username": "me", "isConnected": true }))
                }),
            )
            .route(
                "/api/v0/transfers/downloads",
                get(|| async {
                    Json(json!([{
                        "username": "peer",
                        "directories": [{ "directory": "Music", "fileCount": 1, "files": [{
                            "id": "t1", "filename": "Music/a.mp3", "size": 100, "state": "Completed, Succeeded"
                        }] }]
                    }]))
                }),
            )
            .route(
                "/api/v0/searches",
                post(|Json(body): Json<Value>| async move {
                    assert_eq!(body["searchText"], "album");
                    Json(json!({ "id": "search-1", "searchText": "album", "isComplete": false }))
                }),
            )
            .route(
                "/api/v0/searches/search-1",
                get(|| async {
                    Json(json!({
                        "id": "search-1",
                        "isComplete": true,
                        "responses": [{ "username": "peer", "files": [{ "filename": "album.flac", "size": 123 }] }]
                    }))
                }),
            )
            .route(
                "/api/v0/transfers/downloads/:username",
                post(|AxumPath(username): AxumPath<String>, Json(body): Json<Value>| async move {
                    assert_eq!(username, "peer");
                    assert_eq!(body[0]["filename"], "album.flac");
                    assert_eq!(body[0]["size"], 123);
                    StatusCode::CREATED
                }),
            )
            .route(
                "/api/v0/transfers/downloads/:username/:id",
                axum::routing::delete(
                    |AxumPath((username, id)): AxumPath<(String, String)>| async move {
                        assert_eq!(username, "peer");
                        assert_eq!(id, "t1");
                        StatusCode::NO_CONTENT
                    },
                ),
            )
            .route(
                "/api/v0/transfers/downloads/all/completed",
                axum::routing::delete(|| async { StatusCode::NO_CONTENT }),
            ),
    )
    .await;
    let dir = dist();
    let app = app_with(
        dir.path(),
        "http://127.0.0.1:3333",
        Providers {
            soulseek: Some(Slskd::new(&mock, "slsk-key")),
            ..Providers::default()
        },
    );

    let res = app
        .clone()
        .oneshot(
            Request::get("/api/soulseek/status")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let payload: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(payload["server"]["username"], "me");
    assert_eq!(payload["transfers"][0]["username"], "peer");

    let res = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/soulseek/search")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"query":"album"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let payload: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(payload["id"], "search-1");

    let res = app
        .clone()
        .oneshot(
            Request::get("/api/soulseek/search/search-1")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let payload: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(payload["responses"][0]["username"], "peer");

    let res = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/soulseek/download")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"username":"peer","files":[{"filename":"album.flac","size":123}]}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);

    let res = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/soulseek/action")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"action":"cancel","username":"peer","id":"t1"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);

    let res = app
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/soulseek/action")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"action":"clear_completed"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
}

#[tokio::test]
async fn jellyfin_routes_proxy_and_validate() {
    let mock = spawn(
        Router::new()
            .route(
                "/System/Info/Public",
                get(|| async { Json(json!({ "ServerName": "Home", "Version": "10.10.0" })) }),
            )
            .route(
                "/Items",
                get(|| async {
                    Json(json!({
                        "Items": [{ "Id": "movie-1", "Name": "The Matrix", "Type": "Movie", "ProductionYear": 1999 }],
                        "TotalRecordCount": 1
                    }))
                }),
            )
            .route(
                "/Items/movie-1/Images/Primary",
                get(|| async {
                    (
                        [(header::CONTENT_TYPE, "image/jpeg")],
                        vec![0xffu8, 0xd8, 0xff],
                    )
                }),
            )
            .route(
                "/Videos/movie-1/stream",
                get(|headers: HeaderMap| async move {
                    if let Some(range) = headers.get(header::RANGE) {
                        assert_eq!(range, "bytes=0-3");
                        (
                            StatusCode::PARTIAL_CONTENT,
                            [
                                (header::CONTENT_TYPE, "video/mp4"),
                                (header::CONTENT_RANGE, "bytes 0-3/8"),
                                (header::ACCEPT_RANGES, "bytes"),
                            ],
                            "ABCD",
                        )
                            .into_response()
                    } else {
                        (
                            [(header::CONTENT_TYPE, "video/mp4")],
                            "ABCDEFGH",
                        )
                            .into_response()
                    }
                }),
            )
            .route(
                "/Audio/song-1/stream",
                get(|| async { ([(header::CONTENT_TYPE, "audio/mpeg")], "AUDIO").into_response() }),
            ),
    )
    .await;
    let dir = dist();
    let providers = Providers {
        jellyfin: Some(
            bitmagnet_ui_core::Jellyfin::new(&mock, "test-key").with_user(Some("user-1"), None),
        ),
        ..Providers::default()
    };
    let app = app_with(dir.path(), "http://127.0.0.1:3333", providers);

    let res = app
        .clone()
        .oneshot(Request::get("/api/jellyfin/status").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let info: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(info["ServerName"], "Home");

    let res = app
        .clone()
        .oneshot(
            Request::get("/api/jellyfin/items?q=matrix")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let items: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(items[0]["name"], "The Matrix");
    assert_eq!(items[0]["id"], "movie-1");
    assert_eq!(items[0]["productionYear"], 1999);

    let res = app
        .clone()
        .oneshot(
            Request::get("/api/jellyfin/images/movie-1")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(res.headers().get(header::CONTENT_TYPE).unwrap(), "image/jpeg");
    assert_eq!(
        axum::body::to_bytes(res.into_body(), usize::MAX)
            .await
            .unwrap()
            .to_vec(),
        vec![0xffu8, 0xd8, 0xff]
    );

    let res = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/jellyfin/stream/video/movie-1")
                .header(header::RANGE, "bytes=0-3")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(res.headers().get(header::CONTENT_RANGE).unwrap(), "bytes 0-3/8");
    assert_eq!(body_text(res).await, "ABCD");

    let res = app
        .clone()
        .oneshot(
            Request::get("/api/jellyfin/stream/audio/song-1")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(body_text(res).await, "AUDIO");

    let res = app
        .clone()
        .oneshot(
            Request::get("/api/jellyfin/stream/nope/movie-1")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);

    let res = app
        .oneshot(
            Request::get("/api/jellyfin/items?q=")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn books_search_uses_priority_and_falls_back_to_libgen() {
    let mock = spawn(
        Router::new()
            .route(
                "/libgen/index.php",
                get(|| async {
                    axum::response::Html(
                        r#"<table><tr>
                        <td><a href="/book/index.php?md5=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa">Lib Book</a></td>
                        <td>Ann Author</td><td>Pub House</td><td>2019</td><td>English</td><td>2 MB</td><td>PDF</td>
                        </tr></table>"#,
                    )
                }),
            )
            .route(
                "/search",
                get(|| async {
                    axum::response::Html(
                        r#"<div><a href="/md5/0123456789abcdef0123456789abcdef">The Book</a>
                        <a href="/search?q=Jim">Jim Author</a>
                        <span>2020 English EPUB 1.2 MB</span></div>"#,
                    )
                }),
            ),
    )
    .await;
    let dir = dist();
    let providers = Providers {
        annas_archive: Some(bitmagnet_ui_core::AnnasArchive::new(&mock, Some("key"), None)),
        libgen: Some(bitmagnet_ui_core::Libgen::new(
            &format!("{mock}/libgen"),
            None,
        )),
        book_priority: vec!["annas".to_string(), "libgen".to_string()],
        ..Providers::default()
    };
    let app = app_with(dir.path(), "http://127.0.0.1:3333", providers);
    let res = app
        .clone()
        .oneshot(
            Request::get("/api/books/search?q=the+book")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let payload: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(payload["items"][0]["source"], "annas");
    assert_eq!(payload["items"][0]["title"], "The Book");
    assert_eq!(payload["items"][0]["md5"], "0123456789abcdef0123456789abcdef");
    assert_eq!(payload["items"][0]["format"], "epub");

    let libgen_only = Providers {
        libgen: Some(bitmagnet_ui_core::Libgen::new(
            &format!("{mock}/libgen"),
            None,
        )),
        book_priority: vec!["libgen".to_string()],
        ..Providers::default()
    };
    let app = app_with(dir.path(), "http://127.0.0.1:3333", libgen_only);
    let res = app
        .oneshot(
            Request::get("/api/books/search?q=lib+book")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let payload: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(payload["items"][0]["source"], "libgen");
    assert_eq!(payload["items"][0]["title"], "Lib Book");
    assert_eq!(payload["items"][0]["author"], "Ann Author");
}

#[tokio::test]
async fn book_download_and_library_streaming() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let mock_base = base.clone();
    let mock = Router::new()
        .route(
            "/dyn/api/fast_download.json",
            get(
                |axum::extract::State(base): axum::extract::State<String>| async move {
                    Json(json!({ "download_url": format!("{base}/file.epub") }))
                },
            ),
        )
        .route(
            "/file.epub",
            get(|| async {
                ([(header::CONTENT_TYPE, "application/epub+zip")], b"BOOKDATA".to_vec())
            }),
        )
        .with_state(mock_base);
    tokio::spawn(async move { axum::serve(listener, mock).await.unwrap() });

    let books = tempfile::tempdir().unwrap();
    let dir = dist();
    let providers = Providers {
        annas_archive: Some(bitmagnet_ui_core::AnnasArchive::new(
            &base,
            Some("test-key"),
            None,
        )),
        library: Some(bitmagnet_ui::Library::new(books.path())),
        book_priority: vec!["annas".to_string()],
        ..Providers::default()
    };
    let app = app_with(dir.path(), "http://127.0.0.1:3333", providers);

    let res = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/books/download")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    r#"{"source":"annas","md5":"0123456789abcdef0123456789abcdef","title":"The Book","author":"Jim","format":"epub"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let payload: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(payload["duplicate"], false);
    assert_eq!(payload["book"]["title"], "The Book");
    assert_eq!(payload["book"]["format"], "epub");
    assert_eq!(payload["book"]["size"], 8);
    let id = payload["book"]["id"].as_str().unwrap().to_string();

    let res = app
        .clone()
        .oneshot(Request::get("/api/library").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let books_list: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(books_list.as_array().unwrap().len(), 1);
    assert_eq!(books_list[0]["id"], id.as_str());

    let res = app
        .clone()
        .oneshot(
            Request::get(format!("/api/library/{id}/file"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(res.headers().get(header::CONTENT_TYPE).unwrap(), "application/epub+zip");
    assert_eq!(body_text(res).await, "BOOKDATA");

    let res = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!("/api/library/{id}/file"))
                .header(header::RANGE, "bytes=2-5")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(res.headers().get(header::CONTENT_RANGE).unwrap(), "bytes 2-5/8");
    assert_eq!(body_text(res).await, "OKDA");

    let res = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!("/api/library/{id}/file"))
                .header(header::RANGE, "bytes=99-100")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::RANGE_NOT_SATISFIABLE);

    let res = app
        .clone()
        .oneshot(
            Request::get(format!("/api/library/{id}/download"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert!(res
        .headers()
        .get(header::CONTENT_DISPOSITION)
        .unwrap()
        .to_str()
        .unwrap()
        .starts_with("attachment;"));

    let res = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/books/download")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    r#"{"source":"annas","md5":"0123456789abcdef0123456789abcdef","title":"Again","format":"epub"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let payload: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(payload["duplicate"], true);
    assert_eq!(payload["book"]["id"], id.as_str());

    let res = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::DELETE)
                .uri(format!("/api/library/{id}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let res = app
        .oneshot(Request::get("/api/library").body(Body::empty()).unwrap())
        .await
        .unwrap();
    let books_list: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(books_list.as_array().unwrap().len(), 0);
}

#[tokio::test]
async fn unconfigured_media_providers_return_503() {
    let dir = dist();
    let app = app(dir.path(), "http://127.0.0.1:3333");
    for uri in [
        "/api/jellyfin/status",
        "/api/jellyfin/items?q=x",
        "/api/books/search?q=x",
        "/api/library",
        "/api/library/abc/file",
    ] {
        let res = app
            .clone()
            .oneshot(Request::get(uri).body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::SERVICE_UNAVAILABLE, "{uri}");
        let payload: Value = serde_json::from_str(&body_text(res).await).unwrap();
        assert!(payload["error"].as_str().is_some(), "{uri}");
    }
    let res = app
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/books/download")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    r#"{"source":"annas","md5":"0123456789abcdef0123456789abcdef"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn settings_persist_and_apply_live() {
    let mock = spawn(Router::new().route(
        "/api/v1/search",
        get(|| async {
            Json(json!([{
                "title": "Saved Release",
                "indexer": "Demo",
                "protocol": "torrent",
                "size": 42,
                "seeders": 1,
                "magnetUrl": "magnet:?xt=urn:btih:saved"
            }]))
        }),
    ))
    .await;
    let dir = dist();
    let settings_path = dir.path().join("data/settings.json");
    let app = router(AppState::load_with_path(dir.path().to_path_buf(), settings_path.clone()).unwrap());

    let res = app
        .clone()
        .oneshot(Request::get("/api/settings").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let initial: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(initial["storedOverrides"], false);
    assert_eq!(initial["prowlarrApiKeySet"], false);
    assert_eq!(initial["appearance"]["theme"], "default");

    let patch = json!({
        "bitmagnetUrl": "http://127.0.0.1:3333",
        "prowlarrUrl": mock,
        "prowlarrApiKey": "secret",
        "booksDir": "/tmp/bitmagnet-books-settings-test",
        "bookSourcePriority": "libgen,annas",
        "appearance": {
            "theme": "nord",
            "colors": { "background": "#101010" },
            "fonts": { "monospace": "Fira Code", "size": "15px" }
        }
    });
    let res = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PUT)
                .uri("/api/settings")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(patch.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let body = body_text(res).await;
    assert!(!body.contains("\"prowlarrApiKey\""));
    let saved: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(saved["storedOverrides"], true);
    assert_eq!(saved["prowlarrApiKeySet"], true);
    assert_eq!(saved["bookSourcePriority"], "libgen,annas");
    assert_eq!(saved["booksDir"], "/tmp/bitmagnet-books-settings-test");
    assert_eq!(saved["appearance"]["theme"], "nord");
    assert_eq!(saved["appearance"]["colors"]["background"], "#101010");
    assert_eq!(saved["appearance"]["fonts"]["monospace"], "Fira Code");
    assert!(settings_path.exists());
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&settings_path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
    }

    let res = app
        .clone()
        .oneshot(
            Request::get("/api/prowlarr/search?q=saved")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let payload: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(payload[0]["title"], "Saved Release");

    let restarted = router(AppState::load_with_path(dir.path().to_path_buf(), settings_path.clone()).unwrap());
    let res = restarted
        .clone()
        .oneshot(Request::get("/api/settings").body(Body::empty()).unwrap())
        .await
        .unwrap();
    let reloaded: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(reloaded["prowlarrApiKeySet"], true);
    assert_eq!(reloaded["storedOverrides"], true);
    assert_eq!(reloaded["appearance"]["theme"], "nord");
    assert_eq!(reloaded["appearance"]["fonts"]["size"], "15px");

    for invalid in [
        json!({ "appearance": { "theme": "unknown-theme" } }),
        json!({ "appearance": { "colors": { "bogus": "#ffffff" } } }),
        json!({ "appearance": { "colors": { "background": "bad;color" } } }),
        json!({ "appearance": { "fonts": { "size": "huge" } } }),
        json!({ "appearance": { "fonts": { "bogus": "serif" } } }),
    ] {
        let res = restarted
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::PUT)
                    .uri("/api/settings")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(invalid.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::BAD_REQUEST);
    }
    let res = restarted
        .clone()
        .oneshot(Request::get("/api/settings").body(Body::empty()).unwrap())
        .await
        .unwrap();
    let still: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(still["appearance"]["theme"], "nord");

    let res = restarted
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PUT)
                .uri("/api/settings")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    json!({ "clearSecrets": ["prowlarrApiKey"] }).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let cleared: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(cleared["prowlarrApiKeySet"], false);
    let res = restarted
        .clone()
        .oneshot(
            Request::get("/api/prowlarr/search?q=saved")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::SERVICE_UNAVAILABLE);

    let res = restarted
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PUT)
                .uri("/api/settings")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(json!({ "clearSecrets": ["password"] }).to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);

    let res = restarted
        .oneshot(
            Request::builder()
                .method(Method::DELETE)
                .uri("/api/settings")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let reset: Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(reset["storedOverrides"], false);
    assert_eq!(reset["appearance"]["theme"], "default");
    assert!(!settings_path.exists());
}
