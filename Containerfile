FROM golang:1.25-bookworm AS api
ENV GOTOOLCHAIN=go1.26.10
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd ./cmd
RUN CGO_ENABLED=0 go build -mod=readonly -trimpath -o /ki2-api ./cmd/api && CGO_ENABLED=0 go build -mod=readonly -trimpath -o /ki2-operator ./cmd/operator
FROM node:24-alpine
WORKDIR /app
COPY --from=api /ki2-api /ki2-operator /usr/local/bin/
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY server server
COPY web/live.html web/live.js web/
USER 1000:1000
ENV BIND=0.0.0.0
EXPOSE 8080
CMD ["/usr/local/bin/ki2-api"]
