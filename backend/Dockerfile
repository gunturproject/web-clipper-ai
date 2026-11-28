FROM rust:1.83-bookworm AS builder
WORKDIR /app
COPY Cargo.toml ./
RUN mkdir src && echo "fn main(){}" > src/main.rs && cargo build --release || true
COPY src ./src
RUN cargo build --release

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=builder /app/target/release/web-clipper-backend /usr/local/bin/web-clipper-backend
ENV HOST=0.0.0.0 PORT=8080
EXPOSE 8080
CMD ["web-clipper-backend"]
