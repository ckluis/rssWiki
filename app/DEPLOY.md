# Deploying rssWiki to DigitalOcean

Target: one $6/mo droplet (1 vCPU / 1 GB — the app idles near 200 MB RSS;
the 100 MB SQLite file is I/O-light). Docker for the app, Caddy for TLS,
systemd for the app + the hourly poll timer.

## 0. Droplet

- Ubuntu 24.04, 1 GB RAM, enable backups ($1.20/mo — worth it).
- Firewall: allow 22 (your IP), 80, 443. Deny everything else.
- Create a volume `rsswiki-data` (docker named volume is enough; a DO
  Block Volume only matters past ~25 GB — this DB grows ~1 MB/day).

## 1. First deploy (run from this folder)

```sh
# A. Copy the repo up (or git clone — same thing).
rsync -av --exclude node_modules --exclude tmp --exclude 'db/*.db*' --exclude .env \
  ./ root@DROPLET:/srv/rsswiki/

# B. Migrate the database (ONE time — after this the droplet owns it).
scp db/rsswiki.db root@DROPLET:/root/rsswiki.db
ssh root@DROPLET "docker volume create rsswiki-data && \
  docker run --rm -v rsswiki-data:/data -v /root/rsswiki.db:/seed.db:ro \
  node:24-bookworm-slim cp /seed.db /data/rsswiki.db"

# C. Owner token: without it anyone who can reach the site can change it.
ssh root@DROPLET "umask 077 && echo RSSWIKI_OWNER_TOKEN=\$(openssl rand -hex 32) > /etc/rsswiki.env"

# D. Build + start. RSSWIKI_DOMAIN picks the folder under app/domains/.
ssh root@DROPLET "cd /srv/rsswiki && docker build --build-arg RSSWIKI_DOMAIN=starter -t rsswiki:latest . && \
  cp deploy/rsswiki.service deploy/rsswiki-poll.* deploy/rsswiki-drain.* /etc/systemd/system/ && \
  systemctl daemon-reload && systemctl enable --now rsswiki.service rsswiki-poll.timer rsswiki-drain.timer"

# E. TLS: install caddy, put your hostname in deploy/Caddyfile, copy it to
# /etc/caddy/Caddyfile, `systemctl reload caddy`.
```

Later deploys are just `rsync` + `docker build` + `systemctl restart rsswiki`
— the DB lives in the volume and is never touched. Migrations auto-apply
on boot (same `ready()` path as local dev).

## 2. What runs where

| Piece | How | Notes |
|---|---|---|
| App | `rsswiki.service` → container, port 44199 on loopback only | `npm start` (`NODE_ENV=production`); healthcheck hits `/` |
| Poll | `rsswiki-poll.timer` → hourly one-shot container | Fills `ingest_queue`; no TCC nonsense on Linux |
| Drain | `rsswiki-drain.timer` → hourly one-shot, staggered 20 min after poll | `--limit=200`; queue never waits for a human |
| Backups | Nightly cron → `sqlite3 /data/rsswiki.db ".backup"` + ship off-box | SQLite backup is online-safe; keep 7 days |

Nightly backup one-liner (root cron):

```sh
0 3 * * * docker run --rm -v rsswiki-data:/data:ro -v /root/backups:/out node:24-bookworm-slim sh -c "node -e \"new (require('node:sqlite').DatabaseSync)('/data/rsswiki.db',{readOnly:true}).exec(\\\"VACUUM INTO '/out/rsswiki-\$(date +\%F).db'\\\")\"" && find /root/backups -mtime +7 -delete
```

## 3. Environment

| Var | Value in container | Notes |
|---|---|---|
| `NODE_ENV` | `production` | Asset pipeline serves minified, no watch |
| `PORT` | `44199` | Loopback-bound by the unit file; Caddy terminates TLS |
| `RSSWIKI_DOMAIN` | set by the image build | Folder under `app/domains/` |
| `RSSWIKI_DB` | `/data/rsswiki.db` | The volume — the only stateful path |
| `RSSWIKI_OWNER_TOKEN` | `<hex>` (required) | Gates every mutation (sources, queue, ingest, suggestions review). The server refuses to listen beyond the container without it |
| `HOST` | `0.0.0.0` (set by the image) | Default elsewhere is `127.0.0.1` |
| `RSSWIKI_READER_FALLBACK` | unset | `1` retries blocked pages through r.jina.ai, which sees their addresses |
| `ANTHROPIC_API_KEY` | unset | Nothing needs it (see Costs) |

Owner access: with the token set, browsers unlock at `/owner` (token form sets a one-year HttpOnly cookie); scripts use `Authorization: Bearer` or `x-owner-token`. Generate with `openssl rand -hex 32`; keep it in `/etc/rsswiki.env`, and make it differ from `MCP_TOKEN`.

Public suggestion loop: anyone may POST a URL to `/sources/suggest` (shape-checked only, never fetched, one per minute). A fresh session runs `source_pending` → `source_evaluate` over MCP: approved suggestions become subscriptions on the next poll; rejected ones keep their reason. Owner review buttons on `/sources` run the identical evaluation.

## 4. Remote driving (MCP over HTTPS — your subscription, zero API spend)

The server runs only deterministic code (ingest, search, queue). Your agent
reads and drives it from anywhere over Streamable HTTP MCP.

Setup (on the droplet):

```sh
# A. Secret for the bearer token (server refuses to start without it).
openssl rand -hex 32 > /etc/rsswiki-mcp.env
# file must read: MCP_TRANSPORT=http / MCP_PORT=44200 / MCP_TOKEN=<hex> /
#   RSSWIKI_DB=/data/rsswiki.db  (one VAR=val per line)
chmod 600 /etc/rsswiki-mcp.env

# B. Start it.
cp deploy/rsswiki-mcp.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now rsswiki-mcp.service
# Caddy already routes /mcp* (see deploy/Caddyfile).
```

On your machine (`~/.config/opencode/opencode.json`):

```json
{ "mcp": { "rsswiki": {
  "type": "remote",
  "url": "https://wiki.example.com/mcp",
  "oauth": false,
  "headers": { "Authorization": "Bearer <same hex>" }
} } }
```

Then: `queue_status` to see the backlog, `queue_process` to drain it,
`wiki_search` / `wiki_topic` to read — from a café, with the droplet doing
nothing but SQLite. Stateless transport: reconnects and parallel clients
are safe (verified: repeated `initialize` calls succeed). If the token ever
leaks, rotate `/etc/rsswiki-mcp.env` and `systemctl restart rsswiki-mcp`.

## 5. Costs

The pipeline is rule-based and calls no paid API. The one optional exception is
`app/scripts/generate-definitions.ts`, which writes topic definitions with a
language model and stays a dry run until you set `ANTHROPIC_API_KEY`.
