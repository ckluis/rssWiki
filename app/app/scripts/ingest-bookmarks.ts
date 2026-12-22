// Theme 9 — bookmark import (the supported X/Twitter path): import a user's
// bookmark export through the EXISTING ingestPage path with canonical dedupe.
//
//  node --import remix/node-tsx app/scripts/ingest-bookmarks.ts --file <path> [--skip-graph-refresh]
//
// Supported formats (auto-detected: JSON.parse try first, else HTML):
// - Netscape bookmark HTML (Chrome/Firefox/Safari export; most X bookmark
//   exporter tools also offer this): <A HREF="…" ADD_DATE="…">Title</A>
// - Generic bookmark JSON: array (or {bookmarks:[…]}) of objects with
//   url|href|link|expanded_url + optional title|name|text|full_text +
//   optional addedAt|added_at|createdAt|created_at|timestamp (sec or ms).
// See app/utils/bookmarks.ts (pure parsers) and app/data/SOCIAL.md (why this
// exists instead of an X scraper).

import { readFileSync } from 'node:fs'

import { db, ready } from '../data/db.ts'
import { ensureSource, ingestPage, type ExtraTag, type Provider } from '../data/ingest.ts'
import { refreshGraphCache, cliSkipsGraphRefresh } from '../data/graph-cache.ts'
import { parseBookmarkHtml, parseBookmarkJson } from '../utils/bookmarks.ts'

export const BOOKMARK_PROVIDER: Provider = {
  slug: 'bookmarks',
  name: 'Bookmark Imports',
  homepage: 'https://x.com/i/bookmarks',
  mode: 'site',
  note: 'User-supplied bookmark exports (no X API, no scraper)',
}

const BOOKMARK_TAGS: ExtraTag[] = [{ label: 'bookmark', relevance: 1, kind: 'topic' }]

async function main() {
  let eq = process.argv.find((a) => a.startsWith('--file='))?.split('=')[1]
  let file = eq ?? process.argv[process.argv.indexOf('--file') + 1]
  if (!file) {
    console.error('usage: ingest-bookmarks.ts --file <bookmarks.html|bookmarks.json>')
    process.exit(1)
  }
  let text = readFileSync(file, 'utf8')
  let items = parseBookmarkJson(text)
  let format = 'json'
  if (items.length === 0) {
    items = parseBookmarkHtml(text)
    if (items.length > 0) format = 'html'
  }
  await ready()
  let sourceId = await ensureSource(db, BOOKMARK_PROVIDER)
  let added = 0
  let skipped = 0
  for (let b of items) {
    let r = await ingestPage(db, BOOKMARK_PROVIDER, sourceId, {
      url: b.url,
      title: b.title,
      published: b.addedAt,
      extraTags: BOOKMARK_TAGS,
      skipGraphRefresh: true,
    })
    if (r) {
      added++
      console.log(`+ ${r.id} ← ${b.url}`)
    } else {
      skipped++
      console.log(`-- skipped (dupe/unreadable): ${b.url}`)
    }
  }
  // Theme 6: one graph-cache refresh for the whole run (bulk pattern).
  if (!cliSkipsGraphRefresh()) await refreshGraphCache(db)
  console.log(`\ndone — ${format} format, ${items.length} bookmarks, ${added} added, ${skipped} skipped`)
}

await main()
