# Stage 1: Build the React SPA (includes local Monaco editor workers)
FROM node:22-bookworm-slim AS frontend-builder
WORKDIR /src

RUN corepack enable && corepack prepare pnpm@10 --activate

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/types/package.json ./packages/types/
COPY packages/importer/package.json ./packages/importer/
COPY apps/desktop/package.json ./apps/desktop/
COPY apps/vscode-extension/package.json ./apps/vscode-extension/

RUN pnpm install --frozen-lockfile

COPY packages/types ./packages/types
COPY apps/desktop ./apps/desktop

RUN pnpm -C apps/desktop build

# Stage 2: Build the headless Rust web server (no GTK / WebKitGTK dependencies)
FROM rust:1-bookworm AS backend-builder
WORKDIR /src

RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential \
    && rm -rf /var/lib/apt/lists/*

COPY apps/desktop/src-tauri ./apps/desktop/src-tauri

WORKDIR /src/apps/desktop/src-tauri
RUN cargo build --release --no-default-features --features web --bin apiark-server

# Stage 3: Minimal non-root runtime image
FROM debian:bookworm-slim AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 1000 apiark \
    && useradd --uid 1000 --gid apiark --home-dir /data/config --shell /usr/sbin/nologin apiark \
    && mkdir -p /app /data/collections /data/config \
    && chown -R apiark:apiark /app /data

COPY --from=backend-builder --chown=apiark:apiark /src/apps/desktop/src-tauri/target/release/apiark-server /usr/local/bin/apiark-server
COPY --from=frontend-builder --chown=apiark:apiark /src/apps/desktop/dist /app/dist

USER apiark
WORKDIR /app

ENV APIARK_HOST=0.0.0.0 \
    APIARK_PORT=8080 \
    APIARK_STATIC_DIR=/app/dist \
    APIARK_DATA_DIR=/data/config \
    APIARK_COLLECTIONS_DIR=/data/collections

EXPOSE 8080
VOLUME ["/data/collections", "/data/config"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["/usr/local/bin/apiark-server", "--healthcheck"]

ENTRYPOINT ["/usr/local/bin/apiark-server"]
