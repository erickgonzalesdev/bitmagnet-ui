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
