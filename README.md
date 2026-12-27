# bitmagnet-ui

An alternative web frontend for [bitmagnet](https://github.com/bitmagnet-io/bitmagnet): a full media client covering bitmagnet search, Prowlarr indexer search, qBittorrent management, Soulseek (slskd) search/downloads, Jellyfin media browsing/playback, and book search (Anna’s Archive/LibGen) with a local library and in-browser reader across video, audio, books and games. Organized like my other projects: a pnpm/Turborepo workspace with shared UI, shell and API packages, a Next.js dashboard panel, and a small Rust server that proxies the upstream services.

It keeps the terminal-style shell conventions: one path per page, a top bar, a bottom status line, `:` commands, and square, type-first styling.

## Features

- Bitmagnet search with its query syntax (`"phrase"`, `|`, `!`, `*`, `.after`, groups)
- Content type tabs with counts and contextual facets: source, tag, file type, language, genre, resolution, video source, year
- Sort and pagination, synced to the URL so searches are shareable, in a sticky main toolbar with result counts
- Prowlarr indexer search with media filters (video, audio, books, games, other) and send-to-qBittorrent
- Torrent detail page with magnet link, overview, metadata and file list
- qBittorrent manager: transfer stats, add magnets/URLs, filter, pause/resume/delete
- Soulseek search and downloads through slskd: server status, search results, file downloads, transfer progress, cancel/clear completed
- Jellyfin search across movies, episodes, music videos and audio, with posters, metadata and in-browser video/audio playback streamed through the server
- Book search across Anna’s Archive and LibGen with source priority and format/language filters; save results to a local library
- Local book library with download, delete and an in-browser reader: EPUB chapters/images, PDF, plain text and CBZ comics
- Status page with health checks, workers, version, provider configuration and recent queue jobs
- Settings page to edit bitmagnet and provider URLs, credentials, library options and appearance in-app; secrets stay server-side, changes apply live, and overrides persist to a server JSON file
- qutebrowser-style appearance: full themes/colorschemes plus per-token color and font overrides, configured in Settings or with `:set theme <name>`, `:set colorscheme <name>`, `:set colors.<token> <#hex>`, `:set fonts.ui <stack>` and `:set fonts.size <size>`
- Keyboard shell: `:` command bar (`search`, `prowlarr`, `books`, `jellyfin`, `torrents`, `soulseek`, `status`, `torrent`, `set`, `help`), `/` focus search, `?` help, `f` hints, `j`/`k` navigation, `Tab`/`Shift-Tab` switch focus areas (main, side panel, top bar), `Escape` leave fields/search bar and close
- Bitmagnet itself stays read-only; mutations are explicit qBittorrent/Soulseek actions, library downloads/deletes, and Jellyfin playback progress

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

Configure providers either with the environment variables below or from the in-app Settings page (`:settings`); saved settings override matching environment values and apply without restarting. Secrets are write-only: the API returns only `*Set` flags, never stored values.

Appearance is configured in Settings or from the command bar, for example `:set colorscheme gruvbox-dark`, `:set colors.background #101010`, `:set fonts.monospace "Fira Code"` or `:set fonts.size 15px`. Available themes are `default`, `dark`, `gruvbox-dark`, `gruvbox-light`, `nord`, `catppuccin-mocha`, `tokyo-night`, `dracula`, `solarized-dark` and `solarized-light`; the `default` theme keeps the current light paper palette. Appearance overrides are stored in the settings JSON file alongside provider settings.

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
| `JELLYFIN_URL` | — | Jellyfin base URL (enables Jellyfin search/playback) |
| `JELLYFIN_API_KEY` | — | Jellyfin API key (required with `JELLYFIN_URL`) |
| `JELLYFIN_USER_ID` | — | Optional Jellyfin user id for scoped searches |
| `JELLYFIN_USER_NAME` | — | Optional Jellyfin username to resolve the user id |
| `ANNAS_ARCHIVE_URL` | — | Anna’s Archive base URL (enables Anna’s Archive book search) |
| `ANNAS_ARCHIVE_API_KEY` | — | Optional Anna’s Archive API key (alias `ANNAS_SECRET_KEY`) |
| `ANNAS_ARCHIVE_COOKIE` | — | Optional Cookie header for Anna’s Archive search |
| `LIBGEN_URL` | — | LibGen mirror base URL (enables LibGen book search/downloads) |
| `LIBGEN_SEARCH_PATH` | `/index.php` | Path used for LibGen search requests |
| `BOOKS_DIR` | — | Directory where downloaded books are stored (enables book library) |
| `BOOK_SOURCE_PRIORITY` | `annas,libgen` | Comma-separated book source search order |
| `BITMAGNET_UI_CONFIG` | `data/settings.json` | Path for persisted in-app settings overrides (set to relocate; keep server-side and on a mounted volume in Docker) |

## Docker

```sh
docker build -t bitmagnet-ui .
docker run --rm -p 8080:8080 -v bitmagnet-ui-settings:/app/data \
  -e BITMAGNET_URL=http://host.docker.internal:3333 bitmagnet-ui
```

The container starts the Rust API on an internal port and the Next.js panel on `8080`, which proxies `/api/*` and `/up` to it. Mount `/app/data` (or set `BITMAGNET_UI_CONFIG`) to persist settings saved in the in-app Settings page. The container runs as root by default, so if you point `BOOKS_DIR` at a host bind mount, make sure it is writable by the container.

## API

- `GET /up` — health check, returns `ok`
- `GET /api/config` — UI version and configured upstream
- `GET /api/settings` — current settings with secrets masked (`*Set` booleans)
- `PUT /api/settings` — validate, save and apply a partial settings update live; omit secrets to keep them, send `clearSecrets` to remove stored secrets; `appearance` accepts `{ theme, colors, fonts }` overrides
- `DELETE /api/settings` — remove persisted overrides and revert to environment defaults
- `POST /api/graphql` — forwards the JSON body to the configured bitmagnet `/graphql` endpoint (256 KiB body limit, 20 s timeout)
- `GET /api/prowlarr/search?q=&categories=&limit=&offset=` — Prowlarr release search
- `GET /api/torrents` — qBittorrent version, transfer info and torrent list
- `POST /api/torrents/add` — add magnet/URL (`{ urls, savepath?, category? }`)
- `POST /api/torrents/action` — `pause`, `resume` or `delete` (`{ action, hashes, deleteFiles? }`)
- `GET /api/soulseek/status` — slskd server state and downloads
- `POST /api/soulseek/search` / `GET /api/soulseek/search/:id` — start and poll a search
- `POST /api/soulseek/download` — queue files (`{ username, files: [{ filename, size }] }`)
- `POST /api/soulseek/action` — `cancel` a transfer or `clear_completed`
- `GET /api/jellyfin/status` — Jellyfin public server info
- `GET /api/jellyfin/items?q=&limit=&offset=` — Jellyfin item search (normalized summary fields)
- `GET /api/jellyfin/items/:id` — Jellyfin item summary
- `GET /api/jellyfin/images/:id?max_width=` — Jellyfin primary image proxy
- `GET /api/jellyfin/stream/:kind/:id` — Jellyfin `video`/`audio` stream proxy with `Range` forwarding
- `GET /api/books/search?q=&format=&language=&limit=` — Anna’s Archive/LibGen book search with configured source priority
- `POST /api/books/download` — resolve and save a book to `BOOKS_DIR` (`{ source, md5, title?, author?, format?, year?, language? }`)
- `GET /api/library` / `DELETE /api/library/:id` — list or remove downloaded books
- `GET /api/library/:id/file` — inline book file with `Range` support; `/download` sends an attachment
- other `/api/` paths — `404`

All upstream URLs and credentials are configured server-side through environment variables or the in-app Settings API, which persists overrides to `BITMAGNET_UI_CONFIG` (`data/settings.json` by default); saved non-empty fields override matching environment values. Clients can only reach fixed `/api/*` routes, cannot choose arbitrary upstream URLs, and never receive stored secrets; unconfigured providers return `503`.

## Layout

```text
packages/api       typed GraphQL client, search URL state, formatting
packages/config    shared TypeScript, Tailwind, Vitest config
packages/shell     keyboard shell, commands, URL helpers
packages/ui        tokens, primitives and shell CSS
panel              Next.js panel, app routes, components, tests, Rust workspace
panel/crates/core  bitmagnet GraphQL client, provider clients (Prowlarr, qBittorrent, slskd, Jellyfin, Anna’s Archive, LibGen), version
panel/crates/server Axum proxy, provider routes, media/library/book endpoints, settings store and routes, config, tests
scripts            workspace checks
```

## Moving into Suite

This project is prepared to move into [erickgonzalesdev/suite](https://github.com/erickgonzalesdev/suite) as the `bitmagnet/` product, reusing `@suite/config`, `@suite/ui`, and `@suite/shell` after their UI improvements are inherited by Suite.

Use [`SUITE_MIGRATION_PROMPT.md`](SUITE_MIGRATION_PROMPT.md) as the migration prompt in the Suite repository. It covers:

- porting the shared UI, shell, theme, and configuration improvements into Suite's shared packages and products;
- moving this project's panel, Rust crates, and app-specific API package into Suite;
- preserving all bitmagnet providers, settings, security boundaries, tests, and deployment paths during the move.

## License

[Fair Core License, Version 1.0, ALv2](LICENSE).
