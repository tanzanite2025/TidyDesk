# syntax=docker/dockerfile:1
# Built from the canonical staged runtime context (`node scripts/package-sync-server.cjs --stage-only`)
# so the GHCR image and the standalone Release ZIP ship byte-for-byte identical server/web artifacts.
FROM node:22-alpine

ARG APP_VERSION=0.0.0

LABEL org.opencontainers.image.title="TidyDesk Sync Server" \
      org.opencontainers.image.description="Zero-dependency TidyDesk collaborative sync server & Mobile PWA host" \
      org.opencontainers.image.source="https://github.com/tanzanite2025/TidyDesk" \
      org.opencontainers.image.version="${APP_VERSION}"

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    TIDYDESK_DATA_DIR=/data/sync

WORKDIR /app

RUN mkdir -p /data/sync && chown -R node:node /app /data/sync

COPY --chown=node:node package.json ./package.json
COPY --chown=node:node src ./src
COPY --chown=node:node sql ./sql
COPY --chown=node:node dist ./dist

USER node

VOLUME ["/data/sync"]

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "src/healthcheck.mjs"]

ENTRYPOINT ["node", "src/index.mjs"]
