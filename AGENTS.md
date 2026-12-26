# AGENTS.md

## Stack

- Rust workspace: `crates/core` (bitmagnet GraphQL client), `crates/server` (Axum app and tests)
- Frontend: Svelte 5 runes, Vite, Tailwind 4, TypeScript; components in `src/lib/components/ui`
- Node 22.24.0, Rust 1.100.1 (see `package.json`, `rust-toolchain.toml`)

## Commands

- `npm run dev` — Vite dev server
- `npm run server` — Rust server on `:8080`
- `npm run build` — build frontend to `dist/`
- `npm run check` — svelte-check
- `npm run test:params` — Node test for search URL parsing
- `npm test` — cargo test, svelte-check, param tests

## Conventions

- Keep changes small and match the existing shell: top bar, status line, `:` commands, square corners.
- Do not name a Svelte variable `state`; `$state` would resolve as store subscription syntax.
- Use Svelte 5 runes and event attributes (`onclick`, `onsubmit`); avoid deprecated `class:` directives and `{@const}`.
- The upstream bitmagnet URL comes only from `BITMAGNET_URL`; never accept an upstream URL from a client.
- Keep the UI read-only unless a mutation is explicitly requested and tested.
- Add a test when changing the GraphQL proxy, static serving, or search URL state.
- No new dependencies unless the standard library or an existing dependency cannot do the job.
- Never commit secrets or `.env` files.
