use bitmagnet_ui::{bind_addr, default_dist, serve};

#[tokio::main]
async fn main() {
    let addr = bind_addr();
    let dist = default_dist();
    eprintln!(
        "bitmagnet-ui listening on http://{addr} (dist: {})",
        dist.display()
    );
    if let Err(err) = serve(addr, dist).await {
        eprintln!("error: {err}");
        std::process::exit(1);
    }
}
