FROM node:24-bookworm-slim

WORKDIR /srv/rsswiki

# Which folder under app/domains/ this image serves.
ARG RSSWIKI_DOMAIN=starter
ENV RSSWIKI_DOMAIN=$RSSWIKI_DOMAIN
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server.ts tsconfig.json ./
COPY app ./app
COPY public ./public
# Migrations ship; the DATABASE does not (mount it, see DEPLOY.md).
COPY db/migrations ./db/migrations

RUN mkdir -p /data /srv/rsswiki/tmp && chown node:node /data /srv/rsswiki /srv/rsswiki/tmp
USER node

ENV PORT=44199
# The published port decides who can connect; this needs RSSWIKI_OWNER_TOKEN.
ENV HOST=0.0.0.0
ENV RSSWIKI_DB=/data/rsswiki.db

VOLUME /data
EXPOSE 44199

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://localhost:' + process.env.PORT + '/').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Node directly, not through npm, so it receives the stop signal.
CMD ["node", "--import", "remix/node-tsx", "server.ts"]
