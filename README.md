# bitmagnet-ui

An alternative web frontend for [bitmagnet](https://github.com/bitmagnet-io/bitmagnet): a small Rust server that proxies bitmagnet's GraphQL API and serves a keyboard-driven Svelte UI.

It follows the shell conventions of my other projects: one path per page, a top bar, a bottom status line, `:` commands, and square, type-first styling.

## Features

- Search torrents with bitmagnet's query syntax (`"phrase"`, `|`, `!`, `*`, `.after`, groups)
- Content type tabs with counts
- Contextual facets: source, tag, file type, language, genre, resolution, video source, year
- Sort and pagination, synced to the URL so searches are shareable
- Torrent detail page with magnet link, overview, metadata and file list
- Status page with health checks, workers, version and recent queue jobs
- Keyboard shell: `:` command bar, `/` focus search, `?` help, `Escape` close
- Read-only: no delete, tag or reprocess mutations

## Quick start

Requires bitmagnet running with its HTTP API reachable (default `http://127.0.0.1:3333`).

```sh
npm ci
npm run build
cargo run --release -p bitmagnet-ui
```

Open <http://127.0.0.1:8080>.

The server only listens on loopback by default. Set `BITMAGNET_UI_HOST=0.0.0.0` to expose it on the network.

## Development

```sh
npm run server   # Rust server on :8080 (serves ./dist, proxies /api)
npm run dev      # Vite dev server on :5173, proxies /api to :8080
```

Run all checks:

```sh
npm test
```

## Docker

```sh
docker build -t bitmagnet-ui .
docker run --rm -p 8080:8080 -e BITMAGNET_URL=http://host.docker.internal:3333 bitmagnet-ui
```

In a container the server binds `0.0.0.0` and uses port `8080` (or `PORT` when the platform sets it).

## Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `BITMAGNET_URL` | `http://127.0.0.1:3333` | Base URL of the bitmagnet HTTP API |
| `BITMAGNET_UI_HOST` | `127.0.0.1` (`0.0.0.0` in Docker) | Bind address |
| `BITMAGNET_UI_PORT` | `8080` | Bind port |
| `PORT` | — | Platform port; overrides port and binds `0.0.0.0` |
| `BITMAGNET_UI_DIST` | `dist` or `../dist` | Built frontend directory |

## API

- `GET /up` — health check, returns `ok`
- `GET /api/config` — UI version and configured upstream
- `POST /api/graphql` — forwards the JSON body to the configured bitmagnet `/graphql` endpoint (256 KiB body limit, 20 s timeout)
- everything else — static files from `dist/`, with SPA fallback to `index.html`

The upstream URL comes only from `BITMAGNET_URL`; clients cannot choose it.

## Layout

```
crates/core     bitmagnet GraphQL client and version
crates/server   Axum app: proxy, config, static serving, tests
src/            Svelte 5 + Vite + Tailwind app (shell, search, torrent, status)
openspec/       project spec
```

## License

[Fair Core License, Version 1.0, ALv2](LICENSE).
