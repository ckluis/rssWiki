// Theme 9 — social/video ingest (RSS only): 5 YouTube channels + 4 subreddits.
//
//  node --import remix/node-tsx app/scripts/ingest-social.ts [--limit 10] [--with-bodies] [--skip-graph-refresh]
//
// Defaults to metadata-only (feed title/summary, no body fetch): YouTube
// watch pages are JS shells and Reddit post bodies add little over the
// .rss content excerpt. Pass --with-bodies to attempt full body fetch.
// Canonical URL dedupe makes re-runs no-ops.

import { db, ready } from '../data/db.ts'
import { fetchText } from '../data/fetch.ts'
import { deriveLinks, ensureSource, ingestItems, parseFeed, SOCIAL_PROVIDERS } from '../data/ingest.ts'
import { cliSkipsGraphRefresh, refreshGraphCache } from '../data/graph-cache.ts'

async function main() {
  let limitArg = process.argv.find((a) => a.startsWith('--limit='))?.split('=')[1]
  let limit = Math.max(1, Number(limitArg ?? 10) || 10)
  let only = process.argv.find((a) => a.startsWith('--only='))?.split('=')[1]
  let withBodies = process.argv.includes('--with-bodies')
  await ready()
  let start = Date.now()
  let totals = { added: 0, dupes: 0, junk: 0, ok: 0, blocked: 0, failed: 0 }

  let providers = only ? SOCIAL_PROVIDERS.filter((p) => p.slug.includes(only)) : SOCIAL_PROVIDERS
  for (let p of providers) {
    let sourceId = await ensureSource(db, p)
    if (!p.feedUrl) continue
    let fetched = await fetchText(p.feedUrl)
    if (!fetched.ok) {
      console.log(`FAIL ${p.name}: HTTP ${fetched.status}`)
      continue
    }
    let items = parseFeed(fetched.text).slice(0, limit)
    let stats = await ingestItems(db, p, sourceId, items, { withBodies, bodyConcurrency: 4, skipGraphRefresh: true })
    totals.added += stats.added
    totals.dupes += stats.skippedDupes
    totals.junk += stats.skippedJunk
    totals.ok += stats.bodiesOk
    totals.blocked += stats.bodiesBlocked
    totals.failed += stats.bodiesFailed
    console.log(`${p.name}: feed=${items.length} +${stats.added} articles, ${stats.skippedDupes} dupes, ${stats.skippedJunk} junk`)
  }

  let links = await deriveLinks(db, undefined, { skipGraphRefresh: true })
  // Theme 6: one graph-cache refresh for the whole run (bulk pattern).
  if (!cliSkipsGraphRefresh()) await refreshGraphCache(db)
  console.log(`\nlinks derived: +${links}`)
  console.log(`done in ${((Date.now() - start) / 1000).toFixed(1)}s — ${totals.added} new articles, ${totals.dupes} dupes, ${totals.junk} junk`)
}

await main()
