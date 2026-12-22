// First-run seed: subscribe the active domain's feeds, ingest feed items with bodies,
// then derive the related-article graph.
/// Run: node --import remix/node-tsx app/scripts/seed-feeds.ts [--limit 20] [--no-bodies] [--skip-graph-refresh]

import { db, ready } from '../data/db.ts'
import { fetchText } from '../data/fetch.ts'
import { deriveLinks, ensureSource, ingestItems, parseFeed, PROVIDERS, pruneOntology } from '../data/ingest.ts'
import { cliSkipsGraphRefresh, refreshGraphCache } from '../data/graph-cache.ts'

async function main() {
  let limit = Number(process.argv.find((a) => a.startsWith('--limit='))?.split('=')[1] ?? 20)
  let withBodies = !process.argv.includes('--no-bodies')
  await ready()
  let start = Date.now()
  let totals = { added: 0, dupes: 0, junk: 0, ok: 0, blocked: 0, failed: 0 }

  for (let p of PROVIDERS) {
    let sourceId = await ensureSource(db, p)
    if (!p.feedUrl) {
      console.log(`(site) ${p.name} — subscribed, crawler pass pending${p.note ? ` (${p.note})` : ''}`)
      continue
    }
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
    console.log(
      `${p.name}: +${stats.added} articles, ${stats.skippedJunk} junk skipped, bodies ok/blocked/failed=${stats.bodiesOk}/${stats.bodiesBlocked}/${stats.bodiesFailed}${p.note ? ` [${p.note}]` : ''}`,
    )
  }

  let links = await deriveLinks(db, undefined, { skipGraphRefresh: true })
  let hygiene = await pruneOntology(db, { skipGraphRefresh: true })
  // Theme 6: one graph-cache refresh for the whole run (bulk pattern).
  if (!cliSkipsGraphRefresh()) await refreshGraphCache(db)
  console.log(`\nlinks derived: +${links}; ontology hygiene: pruned ${hygiene.pruned} singletons, merged ${hygiene.merged} plurals`)
  console.log(
    `done in ${((Date.now() - start) / 1000).toFixed(1)}s — ${totals.added} new articles, ${totals.dupes} dupes, ${totals.junk} junk, bodies ok=${totals.ok} blocked=${totals.blocked} failed=${totals.failed}`,
  )
}

await main()
