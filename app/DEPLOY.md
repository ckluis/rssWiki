# Putting rssWiki on a server

One small server is enough: 1 CPU, 1 GB of memory. Docker runs the app and Caddy
in front of it provides HTTPS. These steps are for Ubuntu; allow ports 22, 80 and
443 through the firewall and nothing else.

## 1. Start it

On the server, with Docker installed:

```sh
git clone https://github.com/ckluis/rssWiki /srv/rsswiki
cd /srv/rsswiki/app
umask 077
echo "RSSWIKI_OWNER_TOKEN=$(openssl rand -hex 32)" > .env
docker compose up -d --build
```

The wiki now answers on `127.0.0.1:44199`, on that machine only. It starts again
after a reboot, checks the feeds every hour, and keeps its database in the Docker
volume `rsswiki_data`.

Add HTTPS: install Caddy, put your hostname in `deploy/Caddyfile`, copy it to
`/etc/caddy/Caddyfile` and run `systemctl reload caddy`.

Then open `/owner` on your site and enter the token from `.env`. Visitors without
it can read summaries and suggest sources, and can't change anything.

To bring a database you already have, before the first start:

```sh
docker compose create wiki
docker compose cp rsswiki.db wiki:/data/rsswiki.db
docker compose run --rm --no-deps --user root wiki chown node:node /data/rsswiki.db
```

## 2. Update it

```sh
cd /srv/rsswiki && git pull && cd app && docker compose up -d --build
```

Database changes are applied when it starts. The database itself stays in the volume.

## 3. Back it up

Everything is in one SQLite file. This makes a clean copy while the app runs:

```sh
docker compose exec wiki node -e "new (require('node:sqlite').DatabaseSync)('/data/rsswiki.db').exec(\"VACUUM INTO '/data/backup.db'\")"
docker compose cp wiki:/data/backup.db "./rsswiki-$(date +%F).db"
docker compose exec wiki rm /data/backup.db
```

## 4. Settings

Put these in `.env`, then run `docker compose up -d` again.

| Name | Unless set | What it does |
|---|---|---|
| `RSSWIKI_OWNER_TOKEN` | required | Whoever has it can change the wiki |
| `RSSWIKI_UPDATE_MINUTES` | `60` | Minutes between feed checks, `0` for never |
| `RSSWIKI_DOMAIN` | `starter` | Folder under `app/domains/`. Needs a rebuild |
| `RSSWIKI_READER_FALLBACK` | off | `1` retries blocked pages through r.jina.ai, which then sees their addresses |
| `RSSWIKI_ALLOW_PRIVATE_HOSTS` | off | `1` allows feeds on your own network |
| `MCP_TOKEN` | none | For agents on other machines, see below |

Scripts can send the owner token as `Authorization: Bearer <token>`.

## 5. Let an agent read it from elsewhere

```sh
echo "MCP_TOKEN=$(openssl rand -hex 32)" >> .env
docker compose --profile mcp up -d
```

The Caddyfile already sends `/mcp` there. Point your agent at it:

```json
{ "mcp": { "rsswiki": {
  "type": "remote",
  "url": "https://wiki.example.com/mcp",
  "headers": { "Authorization": "Bearer <MCP_TOKEN>" }
} } }
```

This token lets an agent read everything, read the queue and review suggested
sources. Use a different one from the owner token.

## Costs

Nothing here calls a paid service. The one exception is optional:
`app/scripts/generate-definitions.ts` writes topic definitions with a language
model, and only does so when you set `ANTHROPIC_API_KEY` and run it.
