# AGENTS.md

## Stack

- pnpm/Turborepo workspace: `packages/api`, `packages/config`, `packages/shell`, `packages/ui`
- Frontend: `panel/` (Next.js App Router, React 19, Tailwind 4, TypeScript)
- Rust workspace in `panel/`: `crates/core` (bitmagnet GraphQL client), `crates/server` (Axum proxy and tests)
- Node 22.24.0, Rust 1.100.1 (see `package.json`, `panel/rust-toolchain.toml`)

## Commands

- `pnpm dev` — Next.js dev server on `:5173`
- `pnpm server` — Rust server on `:8080`
- `pnpm build` — build the panel
- `pnpm check` — workspace TypeScript/config checks
- `pnpm test` — package tests, panel tests, workspace check tests, cargo tests
- `pnpm check:workspace` — token and import checks

## Conventions

- Keep changes small and match the shell: top bar, status line, `:` commands, square corners.
- Use React 19 / Next App Router components in `panel/components`; shared UI comes from `@bitmagnet/ui` and the shell from `@bitmagnet/shell`.
- Keep shared typing, GraphQL queries, provider API types and search/discover URL state in `packages/api`.
- Upstream and provider configuration lives only on the Rust server: environment variables (`BITMAGNET_URL`, `PROWLARR_URL`/`PROWLARR_API_KEY`, `QBITTORRENT_URL`/`QBITTORRENT_USERNAME`/`QBITTORRENT_PASSWORD`, `SLSKD_URL`/`SLSKD_API_KEY`, `JELLYFIN_URL`/`JELLYFIN_API_KEY`/`JELLYFIN_USER_ID`/`JELLYFIN_USER_NAME`, `ANNAS_ARCHIVE_URL`/`ANNAS_ARCHIVE_API_KEY`/`ANNAS_ARCHIVE_COOKIE`, `LIBGEN_URL`/`LIBGEN_SEARCH_PATH`, `BOOKS_DIR`, `BOOK_SOURCE_PRIORITY`) and persisted overrides edited through the fixed `/api/settings` API (`BITMAGNET_UI_CONFIG`, default `data/settings.json`). Saved non-empty fields override env and apply live. Settings responses must never expose secrets, only `*Set` flags (`clearSecrets` removes stored secrets). From the client only the fixed `/api/*` proxy is reachable. The panel proxy origin comes only from `PANEL_API_ORIGIN`.
- Settings tests must cover secret masking, live provider application, reset/clear behavior, and invalid/unknown fields.
- Keep bitmagnet itself read-only; provider mutations (qBittorrent/Soulseek actions, book library download/delete, Jellyfin playback) are explicit UI actions and must stay proxied and tested.
- Add a test when changing the GraphQL proxy, static serving, or search URL state.
- No new dependencies unless the standard library or an existing dependency cannot do the job.
- Never commit secrets or `.env` files.
