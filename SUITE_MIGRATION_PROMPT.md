# Suite migration prompt

> Give this file to an agent working in `https://github.com/erickgonzalesdev/suite`.
> Source project: `https://github.com/erickgonzalesdev/bitmagnet-ui` (`main`, functional code state as of commit `a8eb892`; this prompt file is docs-only).
> Goal: port bitmagnet-ui's UI improvements and standards into Suite's shared packages and products, then move bitmagnet-ui into the Suite repository as a product without breaking either project.

---

You are working in the `suite` repository (`https://github.com/erickgonzalesdev/suite`). Your job has two coupled goals:

1. **Inherit and apply bitmagnet-ui's UI improvements and standards** across Suite's shared packages (`@suite/config`, `@suite/ui`, `@suite/shell`) and Suite products (`panel/`, `desktop/*`, `mobile/` where applicable).
2. **Move `bitmagnet-ui` into Suite** as a first-class product folder, using the updated Suite shared packages, while preserving all bitmagnet-ui functionality and all existing Suite functionality.

Work on a new branch (for example `feat/bitmagnet-ui-migration`) in small verified commits. Do not rewrite unrelated code, add dependencies unless truly unavoidable (and explain why), or combine unrelated suite/desktop/mobile changes beyond the requested shared UI standard adoption.

## Source and reference

- Bitmagnet source repo: `https://github.com/erickgonzalesdev/bitmagnet-ui`
- Source commit with the UI work: `a8eb892` (`Keep buttons content-sized while filling row height`)
- Clone/fetch it read-only for reference, for example:
  ```sh
  git clone https://github.com/erickgonzalesdev/bitmagnet-ui.git /tmp/bitmagnet-ui
  git -C /tmp/bitmagnet-ui checkout a8eb892
  ```
- Bitmagnet UI improvements were built across commits including:
  - `63ac808` Add qutebrowser-style themes, colors and fonts
  - `8bb3e75` Integrate sticky toolbars and focusable layout regions
  - `8ce02c0` Make controls fill rows without gaps
  - `7a3fb99` Stretch controls and boxes to fill their sections
  - `a8eb892` Keep buttons content-sized while filling row height
  - Plus earlier layout/search work in the same files.
- Bitmagnet's reusable frontend packages are:
  - `packages/config` → merge into `@suite/config`
  - `packages/ui` → merge into `@suite/ui` (preserve Suite's `native.tsx`, `tsconfig.native.json`, native tests and React Native support)
  - `packages/shell` → merge into `@suite/shell` (preserve Suite's existing API, keybindings and product usage while adopting bitmagnet's improvements)
- Bitmagnet's app-specific package is `packages/api` (`@bitmagnet/api`): typed GraphQL client, search/discover URL state, provider/media/book/Jellyfin API types and formatting. It is not a replacement for `@suite/api`.

## First: understand both repositories before editing

1. Read `AGENTS.md`, `README.md`, `openspec/config.yaml`, `pnpm-workspace.yaml`, root `package.json`, `turbo.json`, `scripts/check-workspace.mjs`, and `.github/workflows/ci.yml` in Suite.
2. Read the equivalent files in `/tmp/bitmagnet-ui` (`README.md`, `AGENTS.md`, `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `Dockerfile`, `railway.toml`, `.env.example`, `scripts/check-workspace.mjs`, `panel/package.json`, `panel/Cargo.toml`, `panel/crates/*/Cargo.toml`).
3. Inspect Suite's current shared UI/shell/config and their consumers:
   - `packages/config/*`
   - `packages/ui/src/{index.tsx,native.tsx,tokens.ts,primitives.css,shell.css,tokens.css}`
   - `packages/shell/src/{index.tsx,keys.ts,commands.ts,path.ts}`
   - `packages/ui/test/*`, `packages/shell/test/*`
   - `panel/app/globals.css`, `panel/components/*`, `panel/lib/*`
   - `desktop/shared/app.css`, `desktop/shared/AppHost.tsx`, and desktop app entry files
4. Inspect bitmagnet's reusable packages and the panel components that exercise the standards:
   - `packages/config/*`, `packages/ui/*`, `packages/shell/*`, `packages/api/*`
   - `panel/app/globals.css`
   - `panel/components/{PanelApp,Search,ProwlarrSearch,BooksView,JellyfinView,SoulseekView,TorrentsView,Torrent,StatusView,SettingsView,NotFound}.tsx`
   - `panel/test/*`, package tests.
5. Record baseline commands before changing anything:
   ```sh
   pnpm install --frozen-lockfile
   pnpm check
   pnpm test
   pnpm build
   ```
   Do not proceed blindly if baseline fails; note pre-existing failures separately.

## Part 1 — Apply bitmagnet's UI improvements and standards to Suite

### 1A. Port `@suite/config` changes

Merge bitmagnet's `packages/config` improvements into `packages/config` while preserving Suite's additional files and exports:

- `tailwind-preset.js` / `types/tailwind-preset.d.ts`: adopt bitmagnet's token updates so both repos share one token vocabulary.
- `tsconfig.base.json`, `tsconfig.react.json`, `tsconfig.next.json`: adopt improvements compatible with Suite's existing `tsconfig.expo.json`.
- `vitest.config.js` / `types/vitest.d.ts`, `check.mjs`, `check.test.mjs`: keep Suite's checks and add bitmagnet checks where applicable.
- Keep Suite's existing `vite.config.js` / `types/vite.d.ts` and package exports (`./vite`, `./tsconfig.expo.json`, etc.).
- Update `packages/config/package.json` only as needed; run `node packages/config/check.mjs` and tests.
- Ensure `scripts/check-workspace.mjs` still validates tokens, CSS imports, primitives and the reduced-motion rule, and extend it to cover new paths or theme requirements if you add them.

### 1B. Port `@suite/ui` improvements

Merge bitmagnet's reusable UI work into `packages/ui` without dropping Suite-specific functionality:

- **Tokens and theme engine**
  - Port `theme.ts` from bitmagnet into `packages/ui/src/theme.ts`, importing from `@suite/config/tailwind-preset` instead of `@bitmagnet/config`.
  - Export `./theme` from `packages/ui/package.json` and from the package index as appropriate.
  - Preserve all current Suite tokens/exports; add theme support: `THEME_NAMES` (`default`, `dark`, `gruvbox-dark`, `gruvbox-light`, `nord`, `catppuccin-mocha`, `tokyo-night`, `dracula`, `solarized-dark`, `solarized-light`), 24 `COLOR_OPTIONS`, `FONT_OPTIONS` (`default`, `monospace`, `size`), `AppearanceSettings`, `DEFAULT_APPEARANCE`, `normalizeAppearance`, `themeDefinition`, `applyAppearance`, labels and validation helpers.
  - Port bitmagnet's `packages/ui/test/theme.test.ts` and adapt imports to `@suite/ui/theme`.
- **Primitives CSS**
  - Merge bitmagnet's compact terminal-density improvements in `primitives.css`:
    - compact controls (minimum height `1.55rem`, font `.72rem`, transparent background, square corners, hover selection background, primary/quiet/destructive variants), adjacent controls collapsing borders (`margin-left: -1px`), row density (`min-height: 1.65rem`, font `.75rem`, `aria-pressed` active state), compact fields/messages/empty/busy, focus-visible outlines and reduced-motion support.
  - Keep Suite tokens and existing primitive class contracts used by Suite panel/desktop/mobile.
- **Shell CSS and layout standards**
  - Merge bitmagnet's `shell.css` layout standards: full-height `.shell` with `height: 100vh; overflow: hidden`, flush `.topbar`/`.topbar-inner` with no gaps, full-height brand/nav items with active inverted foreground, `.work` flush and scrollable (`width: 100%; padding: 0`), flush `.statusline`/`.cmdline`, compact completion styling.
  - Apply these standards consistently in Suite product stylesheets: `panel/app/globals.css` and `desktop/shared/app.css`. Remove duplicated `:root` / `.dark` token blocks (the workspace check enforces imports from `@suite/ui/*.css`).
- **Primitives components**
  - Adopt bitmagnet's accessibility/density improvements in `packages/ui/src/index.tsx`: `Row` uses `aria-pressed`; `List` does not force an unsupported `role`; `Field` supports `htmlFor`; `Selection` avoids stale `aria-selected`; compact controls preserve content-width buttons that stretch to fill row height.
  - Do not remove Suite's `native.tsx` or React Native exports/tests. Keep native primitives compatible with any shared token/component changes.
- **UI/UX standards to apply across Suite products** (not just copy files — audit Suite screens):
  - No page-head title/subtitle blocks (for example `Page title` + descriptive subtitle stacked above a toolbar). Content starts directly with usable controls/sections; keep only necessary compact action controls/toolbars.
  - Top bars and side panels/menus sit directly adjacent/near each other; nothing (for example a search bar or tab strip) is wedged between the top bar and side panel. Work-area toolbars/search bars belong inside the main content pane, aligned with the results/content, not between the shell chrome and the side panel.
  - Sticky main toolbars where appropriate; sticky sidebars flush under the top bar.
  - Buttons and controls are content-width (not oversized/full-width centered), stretch vertically to fill their row height, and adjacent controls/tabs are flush with square corners.
  - Maintain terminal density, compact type, square corners, keyboard focusability and accessible labels.
  - Apply to Suite panel and desktop shared CSS/components; keep mobile native styling consistent where shared tokens/components affect it.

### 1C. Port `@suite/shell` improvements

Merge bitmagnet's shell improvements into `packages/shell` while preserving Suite behavior:

- Adopt bitmagnet's `keys.ts` improvements:
  - Keep `defaultBindings`, `findBinding`, `typingTarget`, app key/command hooks as compatible exports.
  - Add region navigation: `REGION_ORDER = ["main", "side", "top"]`, `regionOf`, `navItems(region?)`, `availableRegions`, `nextRegion`, `focusNavItem`, improved `moveNav`, `jumpNav` with region support, improved `followNav` (ignoring inputs/selects), improved `hintTargets` (excluding disabled/hidden/cmdline controls).
- Adopt bitmagnet's Shell component improvements in `packages/shell/src/index.tsx`: topbar/side/main/status regions (`data-shell-region`), keyboard region cycling (`Tab`/`Shift-Tab`), `Escape`/blur, tags active flags, commands menu, hints, command completion, path/statusline behavior, pagination hooks where applicable.
- Preserve Suite-specific shell/commands behavior and all existing Suite shell/command tests; update tests for new behavior rather than deleting coverage.
- Port bitmagnet's shell tests (`packages/shell/test/*`) where they apply; keep Suite's path/commands helpers compatible with all products.
- Bitmagnet's keyboard behavior to preserve in the migrated app:
  - `:` command bar, `/` focus search, `?` help, `f` hints, `j`/`k` navigation, `gg`/`G` first/last, `Tab`/`Shift-Tab` cycle focus regions (main, side, top), `Enter` follow, `Escape` leave fields/search bar/close, history/back keys as implemented in `packages/shell` and `panel/components/PanelApp.tsx`.

### 1D. Theme and appearance settings in Suite

Bitmagnet persists qutebrowser-style appearance in its server settings and exposes `:set` commands. Extend Suite appropriately:

- Wire `@suite/ui/theme` into Suite panel/desktop theme handling without breaking existing light/dark/system behavior.
- Provide a persisted appearance mechanism that fits each Suite product's existing settings/storage architecture:
  - Panel: integrate appearance (`theme`, `colors`, `fonts`) with the existing settings persistence; keep secrets masked and server-side if adding fields to an existing settings endpoint.
  - Desktop: persist appearance in its existing local config/store (inspect before adding APIs).
  - Expose appearance controls in Suite Settings and/or the shell command bar (`:set theme <name>`, `:set colors.<token> <#hex>`, `:set fonts.<name> <value>`) consistent with each product's existing conventions.
- Add tests for theme normalization, invalid values, persistence and application (at minimum `@suite/ui/theme` tests plus any settings endpoints/components you change).
- Keep Suite license gates, dev bypasses and product boundaries intact.

## Part 2 — Move bitmagnet-ui into Suite

### 2A. Target layout

Add bitmagnet as a separate product inside Suite (products remain independent; do not merge backends or collapse Suite panel/desktop/mobile code into bitmagnet):

```text
bitmagnet/
  panel/                 # Next.js panel + Rust workspace (Cargo.toml, Cargo.lock, rust-toolchain.toml, crates/core, crates/server, tests, app, components, lib, next.config, ...)
  packages/api/          # app-specific API package (renamed to @suite/bitmagnet-api; see below)
  README.md              # bitmagnet product README (adapted from bitmagnet-ui README)
  .env.example
  ...                    # Docker/entrypoint/docs needed for the product
```

Reuse Suite's shared packages after Part 1 instead of keeping duplicate bitmagnet generic packages:

- Replace `@bitmagnet/config` usage with `@suite/config`.
- Replace `@bitmagnet/ui` usage with `@suite/ui` (and `@suite/ui/theme` where needed).
- Replace `@bitmagnet/shell` usage with `@suite/shell`.
- Move bitmagnet `packages/api` to `bitmagnet/packages/api`; rename its package to `@suite/bitmagnet-api` (or keep `@bitmagnet/api` only if Suite conventions/check tooling explicitly require it; if renamed, update every import/tsconfig/vitest reference/tests). Update its dependency from `@bitmagnet/config` to `@suite/config`.
- Delete the migrated duplicates of bitmagnet's `config`, `ui`, and `shell` packages once all imports and tests are updated; do not leave duplicate copies in `bitmagnet/`.
- If both `@suite/ui/theme` and legacy Suite theme code exist, remove/replace the legacy path so there is a single appearance implementation.

### 2B. Workspace, packages and tooling integration

- Update root `pnpm-workspace.yaml` to include `bitmagnet/panel` and `bitmagnet/packages/*` (match Suite style; remove bitmagnet's nested `pnpm-workspace.yaml` and `pnpm-lock.yaml`; unify dependency resolution in Suite's root lockfile with `pnpm install`, then commit the lockfile changes).
- Update root `package.json`:
  - Ensure `pnpm test` runs bitmagnet tests and services too.
  - Add/update `test:services` to include `cargo test --manifest-path bitmagnet/panel/Cargo.toml` (keep existing Suite cargo test commands).
  - Ensure `build`, `check`, `dev` pick up the new packages through Turborepo/workspace scripts.
  - Add root workspace devDependencies only if needed by shared tooling; avoid duplicate unused dependencies.
- Update Turborepo/CI `.github/workflows/ci.yml` to build/check/test the migrated product (and all Suite products) consistently.
- Keep bitmagnet's Rust workspace independent: `bitmagnet/panel/Cargo.toml` with `crates/core` (`bitmagnet-ui-core`) and `crates/server` (`bitmagnet-ui`), keeping the cargo tests (14 passing at source commit `a8eb892`). Do not fold bitmagnet crates into Suite's panel/desktop Cargo workspace unless the repository already has a single cross-product Cargo workspace and you update all scripts consistently.
- Adjust relative paths in bitmagnet's Next config, vitest configs, tsconfigs, imports, Dockerfile, `docker-entrypoint.sh`, `.env.example`, README and tests for the new `bitmagnet/panel` / `bitmagnet/packages/api` locations.
- Update Suite's `scripts/check-workspace.mjs` if it assumes fixed product paths (currently checks `panel/app/globals.css`, `desktop/shared/app.css`, packages paths); include `bitmagnet/panel/app/globals.css` and shared package path checks as appropriate. Ensure the workspace check enforces no duplicated `:root`/`.dark` tokens in all product CSS files.
- Update `AGENTS.md` and `README.md`:
  - Product list includes bitmagnet; commands/ports/envs explain how to run/test it.
  - Preserve truthfulness for Cloud OS panel, desktop, mobile and bitmagnet.
  - Note migration of bitmagnet into Suite and shared UI standards.
  - Do not hand-edit generated `openwiki/` files; if Suite's workflow/docs conventions require it, add/update an `openspec/` change and let OpenWiki regenerate separately. Keep `.github/scripts/update-readme.mjs` working (its required README links/sources may need updating if README structure changes).

### 2C. Preserve bitmagnet functionality exactly

Moving the product must not drop features or weaken security. Verify these remain:

- **Bitmagnet search** (`/api/graphql` proxy, 256 KiB limit, 20s timeout, GraphQL queries/types in `@suite/bitmagnet-api` / `packages/api`), facets, content-type tabs, sort/pagination URL state.
- **Prowlarr search** (`/api/prowlarr/search`), media category filters, send-to-qBittorrent.
- **qBittorrent manager** (`/api/torrents`, add, pause/resume/delete; credentials/cookie handled server-side).
- **Soulseek/slskd** (`/api/soulseek/*`: status, search + poll, download queue, cancel/clear-completed).
- **Jellyfin** (`/api/jellyfin/*`: status, normalized item search/summary, image proxy, Range-forwarding stream proxy for video/audio, playback progress).
- **Books/library/reader** (`/api/books/search`, `/api/books/download`, `/api/library*`, `/api/library/:id/file` with Range, download/delete; Anna's Archive + LibGen; EPUB/PDF/plain text/CBZ browser reader).
- **Status** page and health endpoints (`/up`, `/api/config`, providers status).
- **Settings** API/routes (`GET/PUT/DELETE /api/settings`): env defaults, persisted overrides (`BITMAGNET_UI_CONFIG`, default `data/settings.json`), live apply, secret masking (`*Set` flags only, `clearSecrets`), invalid/unknown field validation, appearance fields, reset/clear behavior. Keep `PANEL_API_ORIGIN` proxy-only boundary and fixed `/api/*` routes; never expose secrets to client; bitmagnet remains read-only.
- **Environment variables**: `BITMAGNET_URL`, `BITMAGNET_UI_HOST`, `BITMAGNET_UI_PORT`, `BITMAGNET_UI_DIST`, `PANEL_API_ORIGIN`, `BITMAGNET_API_PORT`, `PROWLARR_URL`, `PROWLARR_API_KEY`, `QBITTORRENT_URL`, `QBITTORRENT_USERNAME`, `QBITTORRENT_PASSWORD`, `SLSKD_URL`, `SLSKD_API_KEY`, `JELLYFIN_URL`, `JELLYFIN_API_KEY`, `JELLYFIN_USER_ID`, `JELLYFIN_USER_NAME`, `ANNAS_ARCHIVE_URL`, `ANNAS_ARCHIVE_API_KEY`, `ANNAS_ARCHIVE_COOKIE`, `LIBGEN_URL`, `LIBGEN_SEARCH_PATH`, `BOOKS_DIR`, `BOOK_SOURCE_PRIORITY`, `BITMAGNET_UI_CONFIG`.
- **Appearance/UI standards**: themes/colors/fonts settings and `:set` commands, region keyboard navigation, no page-header subtitle rows, contiguous shell chrome/side panel, sticky main toolbar, content-width/full-height buttons, compact square controls.
- **Tests**: preserve and adapt bitmagnet's existing tests (frontend packages, panel app/proxy, workspace check, Rust server tests) and add coverage for any changed behavior.

### 2D. Deployment/docs prep

- Keep Suite's existing `panel/Dockerfile`, `railway.toml`, license gates and deployment workflows working unchanged unless intentionally updating them.
- Keep bitmagnet deployable independently if needed: relocate/adjust its Dockerfile/entrypoint paths for `bitmagnet/panel`, or document the build context in `bitmagnet/README.md`; do not break Suite's existing Docker/Railway builds.
- Move/adapt bitmagnet's README into `bitmagnet/README.md`; reference it from Suite's root README, AGENTS and docs where appropriate. Preserve the Fair Core License file/licensing notes.
- Update `.env.example` path/docs and `openspec` change docs if needed for the product addition.

## Verification and acceptance

Before finishing, run from Suite repo root:

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm build
```

Also verify targeted commands:

```sh
pnpm --filter bitmagnet-panel test
pnpm --filter bitmagnet-panel check
cargo test --manifest-path bitmagnet/panel/Cargo.toml
node scripts/check-workspace.test.mjs
pnpm --filter @suite/ui test
pnpm --filter @suite/shell test
```

If Docker/Railway files are touched, build the affected images locally (or validate paths with `docker build` if available) and confirm Suite's existing panel build is unaffected.

Acceptance criteria:

- [ ] Suite shared packages contain the bitmagnet UI improvements (theme engine, tokens/theme exports, compact primitives/shell CSS, region keyboard shell) with tests passing.
- [ ] All Suite products (panel, desktop, mobile where relevant) adhere to the UI standards: no page-head title/subtitle rows, contiguous top bar/side panel with main-pane toolbars, sticky toolbars, content-width buttons filling row height, flush square compact controls, accessible primitives.
- [ ] Suite appearance supports themes/colors/fonts with persistence and validation in product-appropriate settings; invalid/unknown values rejected.
- [ ] `bitmagnet/` exists in Suite with its panel, Rust crates, app-specific API package, tests, README and env docs; duplicate generic packages removed; package imports point at `@suite/*` (app-specific API named consistently and imported everywhere).
- [ ] Suite workspace scripts, Turborepo, CI, workspace checks, AGENTS.md and README cover the migrated product; lockfile updated; no nested pnpm workspace/lockfile remains.
- [ ] All bitmagnet features and provider/settings/security contracts in section 2C are preserved and tested.
- [ ] Existing Suite panel/desktop/mobile features and tests are not regressed; license gates and deployment configs remain intact.
- [ ] `pnpm check`, `pnpm test`, `pnpm build` and bitmagnet cargo tests pass. Report any pre-existing or environment-only failures explicitly.
- [ ] Commit your work in logical commits on the branch and summarize changed files, test results, and any follow-up decisions/risks.

Do not stop halfway: if you encounter an ambiguity (for example a product-specific storage convention), inspect the repository, choose the smallest approach consistent with existing Suite patterns, document the decision in your final summary, and verify with tests.
