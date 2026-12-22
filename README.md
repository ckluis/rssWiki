# rssWiki

A personal knowledge compiler. It polls the RSS feeds you choose, extracts
key statements and names from every article, and grows a wiki of topics that you
can browse, search with cmd+k, and query from an agent over MCP. The pipeline
is rule-based: no API key is needed.

One core, many wikis: everything specific to a subject (feeds, vocabulary, page
copy, extra pages) lives in one folder under `app/app/domains/`. The included
`starter` domain works as it is, and is the one to copy.

## Run it

Needs Node 24.3 or newer.

```sh
cd app
npm install
cp .env.example .env      # set RSSWIKI_DOMAIN here
npm run dev               # http://localhost:44100
```

The database is created on first run at `app/db/rsswiki.db`. A database
belongs to the domain that created it.

To fill the wiki, list feeds in the domain's `feeds` (or add sources in the
app), then run the two hourly jobs: `./poll-hourly.sh` finds new articles and
`./drain-hourly.sh` ingests them.

## Make your own domain

See [app/app/domains/README.md](app/app/domains/README.md).

## MCP

`npm run mcp` serves the wiki over stdio, with ten tools: `wiki_search`,
`wiki_article`, `wiki_topics`, `wiki_topic`, `wiki_sources`, `wiki_recent`,
`queue_status`, `queue_process`, `source_pending` and `source_evaluate`.

```json
{ "mcp": { "rsswiki": {
  "type": "local",
  "command": ["node", "--env-file-if-exists=.env", "--import", "remix/node-tsx", "app/mcp/server.ts"],
  "cwd": "/path/to/rssWiki/app" } } }
```

## Project page

`docs/index.html` is the GitHub Pages site (Settings, Pages, branch `main`,
folder `/docs`). Its demo runs the real extractor; after changing
`app/app/utils/derive.ts`, run `npm run build:site` in `app/`.

## Docs

- [app/DEPLOY.md](app/DEPLOY.md): one small server, Docker, Caddy, systemd
- [app/AGENTS.md](app/AGENTS.md): code layout and conventions
- Design notes from before the build: [RESEARCH.md](RESEARCH.md),
  [ONTOLOGY.md](ONTOLOGY.md), [STORAGE.md](STORAGE.md), [CMDK.md](CMDK.md)

## License

[MIT](LICENSE)
