# syntax=docker/dockerfile:1.7
#   docker build -t reconflow:local .            # production image
#   docker build --target test .                  # run the full test suite on Linux
ARG NODE_IMAGE=node:22.20-bookworm-slim

# ---- build: install all deps, build UI + server bundle ----
FROM ${NODE_IMAGE} AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build -w @reconflow/web && npm run build -w @reconflow/server

# ---- test (opt-in target): typecheck + full suite inside Linux ----
FROM build AS test
RUN npm run typecheck && npm test

# ---- runtime deps: production dependencies of the server-side workspaces only ----
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev --no-audit --no-fund \
      --workspace=@reconflow/server --workspace=@reconflow/db --workspace=@reconflow/core \
  && npm cache clean --force

# ---- runtime ----
FROM ${NODE_IMAGE} AS runtime
LABEL org.opencontainers.image.title="ReconFlow" \
      org.opencontainers.image.description="Local-first attack surface intelligence" \
      org.opencontainers.image.licenses="MIT"
ENV NODE_ENV=production \
    RECONFLOW_WEB_DIR=/app/web \
    RECONFLOW_DATA_DIR=/data \
    RECONFLOW_PORT=8787
WORKDIR /app
COPY --from=deps --chown=root:root /app/node_modules ./node_modules
COPY --from=build --chown=root:root /src/apps/server/dist ./dist
COPY --from=build --chown=root:root /src/apps/web/dist ./web
# /data is only used by the embedded database (single-container mode); app code stays root-owned/read-only.
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--enable-source-maps", "dist/server.mjs"]
