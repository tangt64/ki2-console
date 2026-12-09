FROM golang:1.25-bookworm AS api
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd/api ./cmd/api
RUN CGO_ENABLED=0 go build -mod=readonly -trimpath -o /ki2-api ./cmd/api
FROM node:24-alpine AS helm
ARG TARGETARCH
RUN apk add --no-cache curl && arch="${TARGETARCH:-$(uname -m)}" && \
    case "$arch" in amd64|x86_64) arch=amd64; sum=97dbeb971be4ac4b27e3839976d9564c0fb35c6f3b1da89dd1e292d236af4096 ;; \
    arm64|aarch64) arch=arm64; sum=1f8de130dfbd04de64978e7b852a7a547be1404956a366608276d2520b678670 ;; *) exit 1 ;; esac && \
    curl -fsSL --retry 3 "https://get.helm.sh/helm-v4.2.0-linux-$arch.tar.gz" -o /tmp/helm.tgz && \
    echo "$sum  /tmp/helm.tgz" | sha256sum -c - && tar -xzf /tmp/helm.tgz -C /tmp "linux-$arch/helm" && cp "/tmp/linux-$arch/helm" /helm
FROM node:24-alpine
WORKDIR /app
COPY --from=api /ki2-api /usr/local/bin/ki2-api
COPY --from=helm /helm /usr/local/bin/helm
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY server server
COPY operator operator
COPY web/live.html web/live.js web/
USER 1000:1000
ENV BIND=0.0.0.0
EXPOSE 8080
CMD ["/usr/local/bin/ki2-api"]
