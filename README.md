# rssWiki

A personal knowledge compiler. It reads the feeds you choose, pulls key
statements and names out of every article, and grows a wiki of topics that you
can browse, search with cmd+k, and query from an agent over MCP. It works by
fixed rules: no API key is needed.

See it work at [ckluis.github.io/rssWiki](https://ckluis.github.io/rssWiki/).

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

Open Sources and paste the address of a site or feed. Its articles are read in the
background, and while the server runs it looks for new ones every hour
(`RSSWIKI_UPDATE_MINUTES` changes that). A name gets its own topic page once two
articles mention it, so a few sources on the same subject work better than many
unrelated ones.

The database is created on first run at `app/db/rsswiki.db`. A database
belongs to the domain that created it.

### With Docker

```sh
cd app
echo "RSSWIKI_OWNER_TOKEN=$(openssl rand -hex 32)" > .env
docker compose up -d --build      # http://localhost:44199
```

Unlock editing at `/owner` with that token.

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

## Limits

- Statements are sentences lifted from articles. Nothing checks whether they are true.
- Names are found by capital letters and repetition. That works in most European
  languages, less well in German, and not in Chinese, Japanese, Arabic and other
  scripts without capitals. There you list the names in the domain's vocabulary.
- One owner per wiki. There are no user accounts.

## Docs

- [app/DEPLOY.md](app/DEPLOY.md): one small server with Docker and HTTPS
- [app/AGENTS.md](app/AGENTS.md): code layout and conventions
- Design notes from before the build: [RESEARCH.md](RESEARCH.md),
  [ONTOLOGY.md](ONTOLOGY.md), [STORAGE.md](STORAGE.md), [CMDK.md](CMDK.md)

## License

[MIT](LICENSE)
