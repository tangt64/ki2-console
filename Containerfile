FROM golang:1.25-bookworm AS api
ENV GOTOOLCHAIN=go1.26.12
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd ./cmd
RUN CGO_ENABLED=0 go build -mod=readonly -trimpath -o /ki2-api ./cmd/api && CGO_ENABLED=0 go build -mod=readonly -trimpath -o /ki2-operator ./cmd/operator

FROM node:24-alpine AS assets
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM scratch
WORKDIR /app
COPY --from=api /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=api /ki2-api /ki2-operator /usr/local/bin/
COPY --from=assets /app/node_modules/@xterm/xterm/lib/xterm.js node_modules/@xterm/xterm/lib/
COPY --from=assets /app/node_modules/@xterm/xterm/css/xterm.css node_modules/@xterm/xterm/css/
COPY --from=assets /app/node_modules/@xterm/xterm/LICENSE node_modules/@xterm/xterm/
COPY --from=assets /app/node_modules/@novnc/novnc node_modules/@novnc/novnc
COPY --chown=1000:1000 server/catalog server/catalog
COPY --chmod=0644 deploy/helm/ki2-console/templates/snapshot-schedules.yaml server/catalog/vm-schedule/templates/
COPY --chmod=0644 web/live.html web/live.js web/yaml-editor.js web/yaml-editor.css web/vnc.js web/
USER 1000:1000
ENV BIND=0.0.0.0
EXPOSE 8080
CMD ["/usr/local/bin/ki2-api"]
