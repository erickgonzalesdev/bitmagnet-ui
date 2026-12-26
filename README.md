# bitmagnet-ui

An alternative web frontend for [bitmagnet](https://github.com/bitmagnet-io/bitmagnet): a full media client covering bitmagnet search, Prowlarr indexer search, qBittorrent management and Soulseek (slskd) search/downloads across video, audio, books and games. Organized like my other projects: a pnpm/Turborepo workspace with shared UI, shell and API packages, a Next.js dashboard panel, and a small Rust server that proxies the upstream services.

It keeps the terminal-style shell conventions: one path per page, a top bar, a bottom status line, `:` commands, and square, type-first styling.

## Features

- Bitmagnet search with its query syntax (`"phrase"`, `|`, `!`, `*`, `.after`, groups)
- Content type tabs with counts and contextual facets: source, tag, file type, language, genre, resolution, video source, year
- Sort and pagination, synced to the URL so searches are shareable
- Prowlarr indexer search with media filters (video, audio, books, games, other) and send-to-qBittorrent
- Torrent detail page with magnet link, overview, metadata and file list
- qBittorrent manager: transfer stats, add magnets/URLs, filter, pause/resume/delete
- Soulseek search and downloads through slskd: server status, search results, file downloads, transfer progress, cancel/clear completed
- Status page with health checks, workers, version, provider configuration and recent queue jobs
- Keyboard shell: `:` command bar (`search`, `prowlarr`, `torrents`, `soulseek`, `status`, `torrent`, `help`), `/` focus search, `?` help, `f` hints, `j`/`k` navigation, `Escape` close
- Mutations are limited to explicit qBittorrent/Soulseek actions; bitmagnet itself stays read-only

## Quick start

Requires bitmagnet running with its HTTP API reachable (default `http://127.0.0.1:3333`).

```sh
pnpm install
pnpm build
pnpm server
```

Then run the panel:

```sh
pnpm --filter bitmagnet-panel start
```

Open <http://127.0.0.1:5173>. In development use `pnpm server` and `pnpm dev` (Next.js on `:5173`, proxying `/api` to the Rust server on `:8080`).

Run all checks:

```sh
pnpm test
pnpm check
```

## Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `BITMAGNET_URL` | `http://127.0.0.1:3333` | Base URL of the bitmagnet HTTP API (Rust server) |
| `BITMAGNET_UI_HOST` | `127.0.0.1` (`0.0.0.0` in Docker) | Rust bind address |
| `BITMAGNET_UI_PORT` | `8080` (Docker API uses `8081`) | Rust bind port |
| `PORT` | — | Public Next.js port; in Docker overrides `8080` |
| `BITMAGNET_UI_DIST` | `dist` or `../dist` | Optional legacy static frontend directory for the Rust fallback |
| `PANEL_API_ORIGIN` | `http://127.0.0.1:8080` (`:8081` in Docker) | Where the Next panel proxies `/api/*` and `/up` |
| `BITMAGNET_API_PORT` | `8081` | Docker-only internal Rust API port |
| `PROWLARR_URL` | — | Prowlarr base URL (enables Prowlarr search) |
| `PROWLARR_API_KEY` | — | Prowlarr API key (required with `PROWLARR_URL`) |
| `QBITTORRENT_URL` | — | qBittorrent Web UI base URL (enables Torrents page) |
| `QBITTORRENT_USERNAME` | — | qBittorrent Web UI username, if auth is enabled |
| `QBITTORRENT_PASSWORD` | — | qBittorrent Web UI password, if auth is enabled |
| `SLSKD_URL` | — | slskd base URL (enables Soulseek page) |
| `SLSKD_API_KEY` | — | slskd API key, if slskd authentication is enabled |

## Docker

```sh
docker build -t bitmagnet-ui .
docker run --rm -p 8080:8080 -e BITMAGNET_URL=http://host.docker.internal:3333 bitmagnet-ui
```

The container starts the Rust API on an internal port and the Next.js panel on `8080`, which proxies `/api/*` and `/up` to it.

## API

- `GET /up` — health check, returns `ok`
- `GET /api/config` — UI version and configured upstream
- `POST /api/graphql` — forwards the JSON body to the configured bitmagnet `/graphql` endpoint (256 KiB body limit, 20 s timeout)
- `GET /api/prowlarr/search?q=&categories=&limit=&offset=` — Prowlarr release search
- `GET /api/torrents` — qBittorrent version, transfer info and torrent list
- `POST /api/torrents/add` — add magnet/URL (`{ urls, savepath?, category? }`)
- `POST /api/torrents/action` — `pause`, `resume` or `delete` (`{ action, hashes, deleteFiles? }`)
- `GET /api/soulseek/status` — slskd server state and downloads
- `POST /api/soulseek/search` / `GET /api/soulseek/search/:id` — start and poll a search
- `POST /api/soulseek/download` — queue files (`{ username, files: [{ filename, size }] }`)
- `POST /api/soulseek/action` — `cancel` a transfer or `clear_completed`
- other `/api/` paths — `404`

All upstream URLs and credentials come only from server environment variables; clients cannot choose them, and unconfigured providers return `503`.

## Layout

```
packages/api       typed GraphQL client, search URL state, formatting
packages/config    shared TypeScript, Tailwind, Vitest config
packages/shell     keyboard shell, commands, URL helpers
packages/ui        tokens, primitives and shell CSS
panel              Next.js panel, app routes, components, tests, Rust workspace
panel/crates/core  bitmagnet GraphQL client, provider clients (Prowlarr, qBittorrent, slskd), version
panel/crates/server Axum proxy, provider routes, config, tests
scripts            workspace checks
```

## License

[Fair Core License, Version 1.0, ALv2](LICENSE).
