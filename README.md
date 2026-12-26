# bitmagnet-ui

An alternative web frontend for [bitmagnet](https://github.com/bitmagnet-io/bitmagnet), organized like my other projects: a pnpm/Turborepo workspace with shared UI, shell and API packages, a Next.js dashboard panel, and a small Rust server that proxies bitmagnet's GraphQL API.

It keeps the terminal-style shell conventions: one path per page, a top bar, a bottom status line, `:` commands, and square, type-first styling.

## Features

- Search torrents with bitmagnet's query syntax (`"phrase"`, `|`, `!`, `*`, `.after`, groups)
- Content type tabs with counts
- Contextual facets: source, tag, file type, language, genre, resolution, video source, year
- Sort and pagination, synced to the URL so searches are shareable
- Torrent detail page with magnet link, overview, metadata and file list
- Status page with health checks, workers, version and recent queue jobs
- Keyboard shell: `:` command bar, `/` focus search, `?` help, `f` hints, `j`/`k` navigation, `Escape` close
- Read-only: no delete, tag or reprocess mutations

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
- other `/api/` paths — `404`

The upstream URL comes only from `BITMAGNET_URL`; clients cannot choose it.

## Layout

```
packages/api       typed GraphQL client, search URL state, formatting
packages/config    shared TypeScript, Tailwind, Vitest config
packages/shell     keyboard shell, commands, URL helpers
packages/ui        tokens, primitives and shell CSS
panel              Next.js panel, app routes, components, tests, Rust workspace
panel/crates/core  bitmagnet GraphQL client and version
panel/crates/server Axum proxy, config, tests
scripts            workspace checks
```

## License

[Fair Core License, Version 1.0, ALv2](LICENSE).
