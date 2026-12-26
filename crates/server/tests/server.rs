use axum::{
    body::Body,
    http::{header, Method, Request, StatusCode},
    routing::post,
    Json, Router,
};
use bitmagnet_ui::{router, AppState};
use bitmagnet_ui_core::Upstream;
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
    router(AppState {
        upstream: Upstream::new(upstream),
        dist: dist.to_path_buf(),
    })
}

async fn body_text(res: axum::response::Response) -> String {
    let bytes = axum::body::to_bytes(res.into_body(), usize::MAX)
        .await
        .unwrap();
    String::from_utf8(bytes.to_vec()).unwrap()
}

async fn spawn_mock_upstream() -> String {
    let mock = Router::new().route(
        "/graphql",
        post(|Json(body): Json<serde_json::Value>| async move {
            Json(serde_json::json!({ "data": { "echo": body["query"] } }))
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, mock).await.unwrap() });
    format!("http://{addr}")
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
    let config: serde_json::Value = serde_json::from_str(&body_text(res).await).unwrap();
    assert_eq!(config["version"], env!("CARGO_PKG_VERSION"));
    assert_eq!(config["upstream"], "http://127.0.0.1:3333");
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
    let payload: serde_json::Value = serde_json::from_str(&body_text(res).await).unwrap();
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
    let payload: serde_json::Value = serde_json::from_str(&body_text(res).await).unwrap();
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
