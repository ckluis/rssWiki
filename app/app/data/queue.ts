import type { Database } from 'remix/data-table'

import { articles, ingestQueue, sources } from './schema.ts'
import { refreshGraphCache } from './graph-cache.ts'
import { fetchText, fetchViaReader } from './fetch.ts'
import { connect, ingestPage, normalizeUrl } from './ingest.ts'
import { isHttpUrl } from '../utils/html.ts'
import type { Provider } from './ingest.ts'

export type QueueStatus = 'pending' | 'processing' | 'done' | 'failed' | 'skipped'

export interface QueueCounts {
  pending: number
  processing: number
  done: number
  failed: number
  skipped: number
  oldestPendingAt: number | null
}

const STATUSES: QueueStatus[] = ['pending', 'processing', 'done', 'failed', 'skipped']

export async function queueStats(db: Database): Promise<QueueCounts> {
  let out: QueueCounts = { pending: 0, processing: 0, done: 0, failed: 0, skipped: 0, oldestPendingAt: null }
  for (let s of STATUSES) out[s] = await db.count(ingestQueue, { where: { status: s } })
  let oldest = await db.findMany(ingestQueue, { where: { status: 'pending' }, orderBy: ['discovered_at', 'asc'], limit: 1 })
  if (oldest.length > 0) out.oldestPendingAt = (oldest[0] as { discovered_at: number }).discovered_at
  return out
}

export interface EnqueueStats {
  queued: number
  known: number
}

// Dedupe at enqueue: skip URLs already ingested OR already queued.
export async function enqueueUrls(
  db: Database,
  sourceId: number,
  providerSlug: string,
  items: Array<{ url: string; title: string; published?: number; text?: string }>,
): Promise<EnqueueStats> {
  let stats: EnqueueStats = { queued: 0, known: 0 }
  for (let item of items) {
    let canonical = normalizeUrl(item.url)
    if (!isHttpUrl(canonical)) continue
    if (await db.findOne(articles, { where: { url_canonical: canonical } })) {
      stats.known++
      continue
    }
    if (await db.findOne(ingestQueue, { where: { url_canonical: canonical } })) {
      stats.known++
      continue
    }
    await db.create(ingestQueue, {
      url_canonical: canonical,
      source_id: sourceId,
      provider_slug: providerSlug,
      title: item.title.slice(0, 280) || undefined,
      status: 'pending',
      attempts: 0,
      discovered_at: Date.now(),
      published_at: item.published,
      feed_text: item.text || undefined,
    })
    stats.queued++
  }
  return stats
}

export interface QueuedItem {
  id: number
  url: string
  title: string | null
  sourceId: number | null
  providerSlug: string
  attempts: number
  discoveredAt: number
}

export async function listPending(db: Database, limit: number): Promise<QueuedItem[]> {
  let rows = await db.findMany(ingestQueue, { where: { status: 'pending' }, orderBy: ['discovered_at', 'asc'], limit })
  return rows.map((r) => {
    let q = r as { id: number; url_canonical: string; title: string | null; source_id: number | null; provider_slug: string; attempts: number; discovered_at: number }
    return { id: q.id, url: q.url_canonical, title: q.title, sourceId: q.source_id, providerSlug: q.provider_slug, attempts: q.attempts, discoveredAt: q.discovered_at }
  })
}

export interface FailedItem extends QueuedItem {
  error: string | null
  processedAt: number | null
}

export async function listFailed(db: Database, limit: number): Promise<FailedItem[]> {
  let rows = await db.findMany(ingestQueue, { where: { status: 'failed' }, orderBy: ['discovered_at', 'desc'], limit })
  return rows.map((r) => {
    let q = r as { id: number; url_canonical: string; title: string | null; source_id: number | null; provider_slug: string; attempts: number; discovered_at: number; last_error: string | null; processed_at: number | null }
    return { id: q.id, url: q.url_canonical, title: q.title, sourceId: q.source_id, providerSlug: q.provider_slug, attempts: q.attempts, discoveredAt: q.discovered_at, error: q.last_error, processedAt: q.processed_at }
  })
}

const SHOW_EVERY_MS = 10_000
const STALE_MS = 10 * 60_000
const MIN_FEED_TEXT = 80

export interface ProcessStats {
  done: number
  skipped: number
  failed: number
  errors: Array<{ url: string; error: string }>
}

/**
 * Reads queued pages one by one. Topics, links and counts are brought up to date
 * every few seconds along the way, so a long first read shows its progress.
 */
export async function processQueue(db: Database, limit: number, includeFailed = false): Promise<ProcessStats> {
  let stats: ProcessStats = { done: 0, skipped: 0, failed: 0, errors: [] }
  // A run that died mid-item leaves its row 'processing'; hand it back.
  for (let r of (await db.findMany(ingestQueue, { where: { status: 'processing' } })) as Array<{ id: number; processed_at: number | null }>) {
    if ((r.processed_at ?? 0) < Date.now() - STALE_MS) await db.update(ingestQueue, r.id, { status: 'pending' })
  }
  let added: string[] = []
  let where = includeFailed ? undefined : { status: 'pending' as const }
  // Failed-retry pass only picks failed rows with attempts < 3.
  let rows = where
    ? await db.findMany(ingestQueue, { where, orderBy: ['discovered_at', 'asc'], limit })
    : (await db.findMany(ingestQueue, { where: { status: 'failed' }, orderBy: ['discovered_at', 'asc'], limit: 1000 }))
        .filter((r) => ((r as { attempts: number }).attempts ?? 0) < 3)
        .slice(0, limit)
  let jobs = rows.map((r) => {
    let q = r as { id: number; url_canonical: string; title: string | null; source_id: number | null; provider_slug: string; attempts: number; published_at: number | null; feed_text: string | null }
    return { id: q.id, url: q.url_canonical, title: q.title, sourceId: q.source_id, providerSlug: q.provider_slug, attempts: q.attempts, published: q.published_at, feedText: q.feed_text }
  })
  let shown = Date.now()
  let show = async () => {
    await connect(db, added.splice(0))
    await refreshGraphCache(db)
    shown = Date.now()
  }
  for (let q of jobs) {
    if (added.length > 0 && Date.now() - shown > SHOW_EVERY_MS) await show()
    if (await db.findOne(articles, { where: { url_canonical: q.url } })) {
      await db.update(ingestQueue, q.id, { status: 'skipped', processed_at: Date.now() })
      stats.skipped++
      continue
    }
    await db.update(ingestQueue, q.id, { status: 'processing', attempts: q.attempts + 1, processed_at: Date.now() })
    try {
      let { provider, sourceId } = await providerFor(db, q.sourceId, q.providerSlug)
      let page = { url: q.url, title: q.title ?? undefined, published: q.published ?? undefined, skipGraphRefresh: true }
      let fetched = await fetchText(q.url, 15000)
      let blocked = [401, 403, 429].includes(fetched.status)
      let res = fetched.ok ? await ingestPage(db, provider, sourceId, { ...page, html: fetched.text }) : null
      if (!res && blocked) {
        let via = await fetchViaReader(q.url)
        if (via.ok) res = await ingestPage(db, provider, sourceId, { ...page, bodyText: via.text })
      }
      // Blocked or script-only pages (YouTube, Reddit): the feed's own text is
      // better than nothing.
      if (!res && (fetched.ok || blocked) && (q.feedText?.length ?? 0) >= MIN_FEED_TEXT) {
        res = await ingestPage(db, provider, sourceId, { ...page, bodyText: q.feedText! })
      }
      if (!res && !fetched.ok) {
        await fail(db, q.id, q.url, fetched.status ? `The page answered HTTP ${fetched.status}` : 'The page could not be reached', stats)
        continue
      }
      if (!res) {
        // Fetched fine but gated as junk/empty — terminal, never retry.
        await db.update(ingestQueue, q.id, { status: 'skipped', last_error: 'No readable text on the page', processed_at: Date.now() })
        stats.skipped++
        continue
      }
      await db.update(ingestQueue, q.id, { status: 'done', processed_at: Date.now() })
      stats.done++
      added.push(res.id)
    } catch (error) {
      let message = error instanceof Error ? error.message.slice(0, 280) : String(error).slice(0, 280)
      await fail(db, q.id, q.url, message, stats)
    }
  }
  await show()
  return stats
}

async function fail(db: Database, id: number, url: string, error: string, stats: ProcessStats): Promise<void> {
  await db.update(ingestQueue, id, { status: 'failed', last_error: error.slice(0, 280), processed_at: Date.now() })
  stats.failed++
  stats.errors.push({ url, error })
}

async function providerFor(db: Database, sourceId: number | null, slug: string): Promise<{ provider: Provider; sourceId: number }> {
  if (sourceId != null) {
    let s = await db.findOne(sources, { where: { id: sourceId } })
    if (s) {
      let sr = s as { id: number; name: string; homepage: string }
      return { provider: { slug, name: sr.name, homepage: sr.homepage, mode: 'feeds' }, sourceId: sr.id }
    }
  }
  throw new Error(`queue item references missing source ${sourceId}`)
}
