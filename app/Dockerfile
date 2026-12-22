FROM node:24-bookworm-slim

WORKDIR /srv/rsswiki

# Which folder under app/domains/ this image serves.
ARG RSSWIKI_DOMAIN=starter
ENV RSSWIKI_DOMAIN=$RSSWIKI_DOMAIN

COPY package.json package-lock.json ./
RUN npm ci

COPY server.ts tsconfig.json ./
COPY app ./app
COPY public ./public
# Migrations ship; the DATABASE does not (mount it, see DEPLOY.md).
COPY db/migrations ./db/migrations

# Timers run plain-JS bundles: they start faster than the TypeScript loader.
RUN for dir in app/scripts app/domains/$RSSWIKI_DOMAIN/scripts; do \
    [ -d "$dir" ] || continue; \
    ./node_modules/.bin/esbuild $dir/*.ts --bundle --platform=node --format=esm \
      --out-extension:.js=.mjs --outdir=tmp --log-level=warning || exit 1; \
  done \
  && npm prune --omit=dev

RUN mkdir -p /data /srv/rsswiki/tmp && chown -R node:node /srv/rsswiki /data
USER node

ENV NODE_ENV=production
ENV PORT=44199
# The published port decides who can connect; this needs RSSWIKI_OWNER_TOKEN.
ENV HOST=0.0.0.0
ENV RSSWIKI_DB=/data/rsswiki.db

VOLUME /data
EXPOSE 44199

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://localhost:44199/').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npm", "start"]
