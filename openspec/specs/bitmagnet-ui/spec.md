# bitmagnet-ui Specification

## Purpose

Provide an alternative read-only web frontend for bitmagnet: a Next.js panel in a pnpm/Turborepo workspace backed by a small Rust proxy, with a keyboard-driven shell modeled on my other projects.

## Requirements

### Requirement: The server proxies a fixed bitmagnet upstream
The Rust server MUST serve `GET /up`, `GET /api/config`, and `POST /api/graphql`. The GraphQL proxy MUST forward to the upstream configured by `BITMAGNET_URL` only, MUST limit request bodies to 256 KiB, and MUST return `502` with a JSON error when the upstream is unreachable. Unknown `/api/` paths MUST return `404`. The Next.js panel MUST proxy `/up` and `/api/*` to `PANEL_API_ORIGIN` only.

#### Scenario: Proxy a query
- **WHEN** a client posts a GraphQL query to `/api/graphql`
- **THEN** the server forwards it to the configured upstream and returns its status and JSON body

#### Scenario: Upstream is down
- **WHEN** the upstream is unreachable
- **THEN** `/api/graphql` returns `502` with an error mentioning the upstream

### Requirement: Search is synced to the URL
The search page MUST keep query, content type, page, order, open facets, and selected facet filters in the URL query string. Search results MUST show total count, ordering controls, pagination, and per-result title, metadata, and magnet copy action.

#### Scenario: Search with filters
- **WHEN** a person searches and selects a content type and facet values
- **THEN** the URL reflects the state and reloading the URL restores the same search

### Requirement: Torrent and status pages
The torrent page MUST load the torrent by info hash and show its magnet URI, metadata, overview, and file list. The status page MUST show UI version, bitmagnet version, health checks, workers, and recent queue jobs.

#### Scenario: Open a torrent
- **WHEN** a person opens `/t/<infoHash>`
- **THEN** the page shows that torrent's details and files, or a clear not-found message

### Requirement: Keyboard shell
The shell MUST open the command bar with `:`, focus search with `/`, toggle help with `?`, and close overlays with `Escape`. Commands MUST include `:search [query]`, `:status`, `:torrent <infoHash>`, and `:help`. Unknown commands MUST be reported.

#### Scenario: Run a command
- **WHEN** the person types `:status` and presses Enter
- **THEN** the status page opens

#### Scenario: Unknown command
- **WHEN** the person enters an unknown command
- **THEN** the shell reports that the command is unknown
