import type { Database } from 'remix/data-table'

import { fetchText } from './fetch.ts'
import { ensureSource, parseFeed, PROVIDERS, pruneOntology, SOCIAL_PROVIDERS } from './ingest.ts'
import { enqueueUrls, processQueue } from './queue.ts'
import { sources } from './schema.ts'

export interface UpdateReport {
  feeds: number
  queued: number
  added: number
  failed: number
  problems: string[]
}

let sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Fetches a feed, waiting once when the site says to slow down (Reddit does). */
async function fetchFeed(url: string) {
  let res = await fetchText(url)
  if (res.status !== 429 && res.status !== 503) return res
  await sleep(10_000)
  return fetchText(url)
}

/**
 * Checks every active feed for new links and puts them on the queue. Feeds
 * checked less than `minAgeMs` ago are left alone. One broken feed never stops
 * the others: its error is kept on the source and shown on the Sources page.
 */
export async function checkFeeds(db: Database, opts: { minAgeMs?: number; perFeed?: number } = {}): Promise<Pick<UpdateReport, 'feeds' | 'queued' | 'problems'>> {
  let report = { feeds: 0, queued: 0, problems: [] as string[] }
  let slugs = new Map<number, string>()
  for (let p of [...PROVIDERS, ...SOCIAL_PROVIDERS]) slugs.set(await ensureSource(db, p), p.slug)
  let rows = (await db.findMany(sources, { where: { active: 1 } })) as Array<{ id: number; name: string; feed_url: string | null; last_checked_at: number | null }>
  let due = rows.filter((s) => s.feed_url && (s.last_checked_at ?? 0) <= Date.now() - (opts.minAgeMs ?? 0))
  for (let [i, s] of due.entries()) {
    if (i > 0) await sleep(300)
    let problem: string | null = null
    try {
      let res = await fetchFeed(s.feed_url!)
      let items = res.ok ? parseFeed(res.text).slice(0, opts.perFeed ?? 200) : []
      if (!res.ok) problem = res.status ? `The feed answered HTTP ${res.status}` : 'The feed could not be reached'
      else if (items.length === 0) problem = 'The feed has no entries'
      report.queued += (await enqueueUrls(db, s.id, slugs.get(s.id) ?? `db-${s.id}`, items)).queued
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error)
    }
    await db.query(sources).where({ id: s.id }).update({ last_checked_at: Date.now(), last_error: problem })
    if (problem) report.problems.push(`${s.name}: ${problem}`)
    report.feeds++
  }
  return report
}

/** One full update: check the feeds, read what is new, retry what failed before. */
export async function update(db: Database, opts: { minAgeMs?: number; limit?: number } = {}): Promise<UpdateReport> {
  let found = await checkFeeds(db, opts)
  // Failures first, so nothing is tried twice in one run.
  let retried = await processQueue(db, 50, true)
  let fresh = await processQueue(db, opts.limit ?? 500)
  let added = fresh.done + retried.done
  if (added > 0) await pruneOntology(db)
  return { ...found, added, failed: fresh.failed + retried.failed }
}
