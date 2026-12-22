// Cheap scheduled discovery: fetch every catalog feed, enqueue unseen URLs.
// No bodies, no entities, no graph refresh — that happens at drain time.
// Run: node --import remix/node-tsx app/scripts/poll-feeds.ts [--limit 200]
// Safe to run hourly (canonical dedupe: re-runs enqueue ~0).
// Timer: ~/Library/LaunchAgents/com.rsswiki.poll.plist (see QUEUE.md).

import { db, ready } from '../data/db.ts'
import { sources } from '../data/schema.ts'
import { fetchText } from '../data/fetch.ts'
import { ensureSource, parseFeed, PROVIDERS, SOCIAL_PROVIDERS } from '../data/ingest.ts'
import { enqueueUrls, queueStats } from '../data/queue.ts'

let sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Polite fetch: 429s (Reddit especially) get two retries with escalating
// breathers, and feeds are spaced so rapid-fire polling doesn't trigger
// limits in the first place.
async function politeFetch(url: string): Promise<{ ok: boolean; status: number; text: string }> {
  let r = await fetchText(url)
  if (r.ok || (r.status !== 429 && r.status !== 503)) return r
  await sleep(10000)
  r = await fetchText(url)
  if (r.ok || (r.status !== 429 && r.status !== 503)) return r
  await sleep(60000)
  return fetchText(url)
}

async function main() {
  let limit = Number(process.argv.find((a) => a.startsWith('--limit='))?.split('=')[1] ?? 200)
  await ready()
  let start = Date.now()
  let totals = { queued: 0, known: 0, failed: 0 }
  let catalog = [...PROVIDERS, ...SOCIAL_PROVIDERS]
  for (let p of catalog) {
    if (!p.feedUrl) {
      console.log(`(skip) ${p.name} — no feed URL (${p.note ?? p.mode})`)
      continue
    }
    let sourceId = await ensureSource(db, p)
    let fetched = await politeFetch(p.feedUrl)
    if (!fetched.ok) {
      console.log(`FAIL ${p.name}: HTTP ${fetched.status}`)
      totals.failed++
      continue
    }
    let items = parseFeed(fetched.text).slice(0, limit)
    let stats = await enqueueUrls(
      db,
      sourceId,
      p.slug,
      items.map((i) => ({ url: i.url, title: i.title })),
    )
    totals.queued += stats.queued
    totals.known += stats.known
    console.log(`${p.name}: +${stats.queued} queued, ${stats.known} known (${items.length} in feed)`)
    await sleep(500)
  }
  await pollDbSources(new Set(catalog.map((p) => p.feedUrl)), limit, totals)
  let q = await queueStats(db)
  console.log(
    `done in ${((Date.now() - start) / 1000).toFixed(1)}s — +${totals.queued} queued, ${totals.known} known, ${totals.failed} failed feeds` +
      ` | queue: ${q.pending} pending, ${q.done} done, ${q.failed} failed, ${q.skipped} skipped`,
  )
}

async function pollDbSources(catalogUrls: Set<string | undefined>, limit: number, totals: { queued: number; known: number; failed: number }) {
  // Sources subscribed outside the catalog (cmd+k modal, manual adds) carry
  // their own feed_url — poll those too, or they go stale silently.
  for (let r of await db.findMany(sources, {})) {
    let s = r as { id: number; name: string; homepage: string; feed_url: string | null }
    if (!s.feed_url || catalogUrls.has(s.feed_url)) continue
    let fetched = await politeFetch(s.feed_url)
    if (!fetched.ok) {
      console.log(`FAIL ${s.name}: HTTP ${fetched.status}`)
      totals.failed++
      continue
    }
    let items = parseFeed(fetched.text).slice(0, limit)
    let stats = await enqueueUrls(
      db,
      s.id,
      `db-${s.id}`,
      items.map((i) => ({ url: i.url, title: i.title })),
    )
    totals.queued += stats.queued
    totals.known += stats.known
    console.log(`${s.name}: +${stats.queued} queued, ${stats.known} known (${items.length} in feed)`)
    await sleep(500)
  }
}

await main()
