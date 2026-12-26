FROM node:22.24.0-bookworm AS web
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.ts svelte.config.js tsconfig.json components.json ./
COPY public ./public
COPY src ./src
RUN npm run build

FROM rust:1.100.1-bookworm AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock rust-toolchain.toml ./
COPY crates ./crates
RUN cargo build --release -p bitmagnet-ui

FROM debian:bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /src/target/release/bitmagnet-ui /usr/local/bin/bitmagnet-ui
COPY --from=web /src/dist ./dist
ENV BITMAGNET_UI_DIST=/app/dist
ENV BITMAGNET_URL=http://127.0.0.1:3333
EXPOSE 8080
CMD ["bitmagnet-ui"]
