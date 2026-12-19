# syntax=docker/dockerfile:1
# HubCore images (ADR-0003). Targets:
#   build    full toolchain: compiles the apps; also runs migrations and the seed (`migrate` service in Compose)
#   runtime  the API, production dependencies only, non-root
#   worker   the background worker (used with Kafka, D-27)

FROM node:25-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
# Manifests and the Prisma schema first, so the dependency layer is cached until they change
# (`postinstall` generates the Prisma client from the schema).
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml prisma.config.ts ./
COPY prisma ./prisma
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM build AS prod-deps
# Native modules are already built in `build`; pruning must not run install scripts again.
RUN pnpm prune --prod --ignore-scripts

FROM node:25-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps /app/package.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# Nothing here runs npm or corepack (the image starts node directly): remove them and the packages they bundle
# (their tar was the image scan's only finding besides the accepted one, D-40).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
  /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
USER node
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=3s --retries=20 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/ready').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "--enable-source-maps", "dist/apps/scheduler-api/src/main.js"]

FROM runtime AS worker
HEALTHCHECK NONE
CMD ["node", "--enable-source-maps", "dist/apps/scheduler-worker/src/main.js"]
