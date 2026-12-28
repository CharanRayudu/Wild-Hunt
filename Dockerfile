FROM rust:1-slim AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock* ./
COPY crates ./crates
COPY migrations ./migrations
RUN cargo build --release -p horse-server

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system horse && useradd --system --gid horse --home /app horse \
    && mkdir -p /app /data/vault && chown -R horse:horse /app /data
WORKDIR /app
COPY --from=build /src/target/release/horse-server /usr/local/bin/horse-server
USER horse
ENV HORSE_VAULT_DIR=/data/vault
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=3s CMD ["bash", "-c", "cat < /dev/null > /dev/tcp/127.0.0.1/8000"]
CMD ["horse-server", "serve", "--port", "8000"]
