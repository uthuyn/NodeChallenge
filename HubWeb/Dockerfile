# syntax=docker/dockerfile:1
# HubWeb: static build served by nginx (unprivileged), which also proxies /v1 to the API, so the browser talks to
# one origin and needs no CORS (ADR-0013).
FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM nginxinc/nginx-unprivileged:1.31-alpine
# Alpine fixes published after the base image was built (the image scan in CI fails on fixable HIGH/CRITICAL, D-40).
USER root
RUN apk upgrade --no-cache
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY nginx-ui-headers.inc /etc/nginx/conf.d/ui-headers.inc
COPY --from=build /app/dist /usr/share/nginx/html
# The base image already runs as nginx (uid 101); said explicitly so scanners and readers see it (Trivy DS-0002).
USER 101
EXPOSE 8080
