FROM node:22.24.0-bookworm AS web
WORKDIR /src
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile && pnpm --filter bitmagnet-panel build

FROM rust:1.100.1-bookworm AS build
WORKDIR /src
COPY panel/Cargo.toml panel/Cargo.lock panel/rust-toolchain.toml ./
COPY panel/crates ./crates
RUN cargo build --release -p bitmagnet-ui

FROM node:22.24.0-bookworm
WORKDIR /app
COPY --from=build /src/target/release/bitmagnet-ui /usr/local/bin/bitmagnet-ui
COPY --from=web /src/panel/.next/standalone ./next
COPY --from=web /src/panel/.next/static ./next/panel/.next/static
COPY --from=web /src/panel/public ./next/panel/public
COPY panel/docker-entrypoint.sh /usr/local/bin/panel-entrypoint
RUN chmod +x /usr/local/bin/panel-entrypoint
ENV BITMAGNET_URL=http://127.0.0.1:3333
ENV BITMAGNET_UI_CONFIG=/app/data/settings.json
ENV HOSTNAME=0.0.0.0
EXPOSE 8080
CMD ["panel-entrypoint"]
