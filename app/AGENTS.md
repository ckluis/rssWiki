# rssWiki Agent Guide

A Remix 3 app: a domain-neutral core plus one folder per subject under `app/domains/`.

## Commands

```sh
npm i
npm run dev
npm run hmr
npm run start
npm run update      # check feeds and read new articles once
npm test
npm run typecheck
```

## Building Features

Refer to ./.agents/skills/remix/SKILL.md

## Core and domains

- Core never imports a specific domain. It reads the active one (`RSSWIKI_DOMAIN`)
  through `app/domain/index.ts`, `data.ts` and `web.ts`.
- Put feeds, vocabulary, copy, extra tables, extra pages and extra scripts for a
  subject in `app/domains/<id>/`. The contract is `app/domain/types.ts`.
- Migration files are checksummed in live databases. Add new ones; never edit or
  rename an applied one.

## Layout

- `app/actions/controller.tsx` owns the top-level route actions
- `app/actions/public/` contains the browser runtime entry and the command palette
- `app/data/` holds the schema, queries, ingest, queue and digest code
- `app/utils/derive.ts` turns article text into entities, claims and topics
- `app/mcp/server.ts` is the MCP server; `app/scripts/` holds command-line jobs
- `app/updater.ts` runs `app/data/update.ts` in its own process on a timer (see `app/data/QUEUE.md`)
- `app/routes.ts` defines the shared route contract used by server and browser modules for type-safe hrefs
- `app/router.ts` wires routes to route handlers and installs the standard Remix UI renderer used by actions
- `app/assets.ts` owns the server-side asset pipeline used by the asset route and render middleware
- Root `public/` contains static files served unchanged from the app root

## Route Ownership

- Start from `app/routes.ts` and map each route to the narrowest owner on disk.
- Put top-level route actions in `app/actions/controller.tsx`.
- Add `app/actions/<route-key>/controller.tsx` for nested route maps that need their own actions or middleware.
- Keep route-owned page modules next to the route that owns them.
- Move shared UI to `app/ui/`, not `app/actions/`.

## Build-Out Notes

- Prefer putting code in the narrowest owner before introducing shared modules.
- Avoid generic dumping-ground directories like `app/lib/` or `app/components/`.
