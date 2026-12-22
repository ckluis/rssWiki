import { createController } from 'remix/router'
import { redirect } from 'remix/response/redirect'

import { databaseContext } from '../../middleware/database.ts'
import { denyUnlessOwner, isOwnerRequest } from '../../middleware/owner.ts'
import { routes } from '../../routes.ts'
import { sources, sourceSuggestions } from '../../data/schema.ts'
import { connect, ingestItems, normalizeUrl, parseFeed, sourceStats, subscribe } from '../../data/ingest.ts'
import { evaluateAndEnact } from '../../data/source-eval.ts'
import { fetchText, validateUrl } from '../../data/fetch.ts'
import { queueStats } from '../../data/queue.ts'
import { discover } from '../../data/discover.ts'
import { runUpdate } from '../../updater.ts'
import { SourcesPage } from './page.tsx'
import type { Database } from 'remix/data-table'

export interface SuggestionRow {
  id: number
  url: string
  name: string | null
  status: string
  reason: string | null
  createdAt: number
}

async function suggestionRows(db: Database): Promise<SuggestionRow[]> {
  let rows = (await db.findMany(sourceSuggestions, {})) as Array<{ id: number; url: string; name: string | null; status: string; evaluation_json: string | null; created_at: number }>
  return rows
    .sort((a, b) => b.created_at - a.created_at)
    .slice(0, 50)
    .map((r) => {
      let reason: string | null = null
      try {
        let v = JSON.parse(r.evaluation_json ?? 'null') as { reason?: string } | null
        reason = v?.reason ?? null
      } catch {
        reason = null
      }
      return { id: r.id, url: r.url, name: r.name, status: r.status, reason, createdAt: r.created_at }
    })
}

async function sourcesView(
  db: Database,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  context: { url: { origin: string }; request: Request; render(...args: any[]): any },
  notice: string | null,
  status?: number,
) {
  return context.render(
    <SourcesPage
      sources={await sourceStats(db)}
      suggestions={await suggestionRows(db)}
      owner={isOwnerRequest(context.request)}
      head={{ description: 'Feed and site subscriptions feeding the wiki — suggest a source, browse connection types and coverage.', canonical: `${context.url.origin}/sources` }}
      notice={notice}
      pending={(await queueStats(db)).pending}
    />,
    status ? { status } : undefined,
  )
}

// Shared approve path lives in data/source-eval.ts so the MCP
// source_evaluate tool runs the identical gate, headlessly.

// Suggest intake is public but hardened: validate shape only, NEVER fetch
// (no SSRF surface here). Global cooldown + pending cap blunt floods.
let lastSuggestAt = 0
const SUGGEST_COOLDOWN_MS = 60_000
const SUGGEST_PENDING_CAP = 100

export default createController(routes.sources, {
  actions: {
    async index(context) {
      let db = context.get(databaseContext)
      if (!db) throw new Error('database missing from request context')
      return sourcesView(db, context, null)
    },
    async create(context) {
      let denied = denyUnlessOwner(context.request)
      if (denied) return denied
      let db = context.get(databaseContext)
      if (!db) throw new Error('database missing from request context')
      let url = (context.get(FormData)?.get('url')?.toString() ?? '').trim()
      let valid = validateUrl(/^https?:\/\//i.test(url) ? url : `https://${url}`)
      if ('error' in valid) return sourcesView(db, context, `That address doesn't work here: ${valid.error}.`, 400)
      let found = await discover(valid.url)
      let feed = found.feeds[0]
      if (!feed) {
        return sourcesView(db, context, 'No feed found there. Paste the address into ⌘K to add just that page, or the whole site.', 400)
      }
      let name = feed.title || found.title || new URL(valid.url).hostname.replace(/^www\./, '')
      let homepage = new URL(valid.url).origin
      let id = await subscribe(db, { slug: 'feed', name, homepage, feedUrl: feed.url, mode: 'feeds' })
      await db.query(sources).where({ id }).update({ last_checked_at: null })
      runUpdate()
      return sourcesView(db, context, `Added ${name}. Its ${feed.count} articles are being read now and will show up over the next few minutes.`)
    },
    // Public suggestion intake: shape-check, dedupe, store pending.
    async suggest(context) {
      let db = context.get(databaseContext)
      if (!db) throw new Error('database missing from request context')
      let fd = context.get(FormData)
      let url = (fd?.get('url')?.toString() ?? '').trim()
      let name = (fd?.get('name')?.toString() ?? '').trim().slice(0, 120) || null
      let valid = validateUrl(url)
      if ('error' in valid) {
        return sourcesView(db, context, `That URL doesn't work here: ${valid.error}.`, 400)
      }
      let existing = (await db.findMany(sourceSuggestions, {})) as Array<{ url: string; status: string }>
      if (existing.some((r) => r.url === valid.url && r.status === 'pending')) {
        return sourcesView(db, context, 'Already suggested — it is awaiting review.', 400)
      }
      if (existing.filter((r) => r.status === 'pending').length >= SUGGEST_PENDING_CAP) {
        return sourcesView(db, context, 'The review queue is full — try again later.', 429)
      }
      let dupes = (await db.findMany(sources, {})) as Array<{ homepage: string; feed_url: string | null }>
      let same = (a: string | null) => a !== null && normalizeUrl(a) === normalizeUrl(valid.url)
      let dupe = dupes.some((d) => same(d.feed_url) || same(d.homepage))
      if (dupe) {
        return sourcesView(db, context, 'Already subscribed.', 400)
      }
      if (Date.now() - lastSuggestAt < SUGGEST_COOLDOWN_MS) {
        return sourcesView(db, context, 'Easy — one suggestion per minute.', 429)
      }
      lastSuggestAt = Date.now()
      await db.create(sourceSuggestions, { url: valid.url, name: name ?? undefined, status: 'pending', created_at: Date.now() })
      return sourcesView(db, context, 'Suggested — it will be evaluated for permanent ingestion.')
    },
    // Owner review: run the same evaluation the MCP loop uses.
    async approveSuggestion(context) {
      let denied = denyUnlessOwner(context.request)
      if (denied) return denied
      let db = context.get(databaseContext)
      if (!db) throw new Error('database missing from request context')
      let result = await evaluateAndEnact(db, Number(context.params.id))
      return sourcesView(
        db,
        context,
        result.approved ? `Approved — subscribed as source #${result.sourceId} (${result.reason}).` : `Not approved: ${result.reason}.`,
      )
    },
    async rejectSuggestion(context) {
      let denied = denyUnlessOwner(context.request)
      if (denied) return denied
      let db = context.get(databaseContext)
      if (!db) throw new Error('database missing from request context')
      let fd = context.get(FormData)
      let reason = (fd?.get('reason')?.toString() ?? 'rejected by owner').trim().slice(0, 200)
      await db
        .query(sourceSuggestions)
        .where({ id: Number(context.params.id) })
        .update({ status: 'rejected', evaluation_json: JSON.stringify({ decision: 'reject', reason }), decided_at: Date.now() })
      return sourcesView(db, context, 'Suggestion rejected.')
    },
    // Fetch-now: pull one source's feed (≤10 items, bodies incl.) synchronously.
    async fetch(context) {
      let denied = denyUnlessOwner(context.request)
      if (denied) return denied
      let db = context.get(databaseContext)
      if (!db) throw new Error('database missing from request context')
      let row = await db.findOne(sources, { where: { id: Number(context.params.id) } })
      if (!row) return new Response('Not Found', { status: 404 })
      let src = row as { id: number; name: string; homepage: string; feed_url: string | null; ingest_mode: string }
      if (!src.feed_url) {
        return sourcesView(db, context, `${src.name} has no feed — so there is nothing to check.`, 400)
      }
      let fetched = await fetchText(src.feed_url)
      if (!fetched.ok) {
        return sourcesView(db, context, `${src.name}: ${fetched.status ? `the feed answered HTTP ${fetched.status}` : 'the feed could not be reached'}.`, 400)
      }
      let stats = await ingestItems(
        db,
        { slug: `manual-${src.id}`, name: src.name, homepage: src.homepage, feedUrl: src.feed_url, mode: 'feeds' },
        src.id,
        parseFeed(fetched.text).slice(0, 10),
        { withBodies: true, bodyConcurrency: 3 },
      )
      await connect(db, stats.ids)
      return sourcesView(db, context, `${src.name}: +${stats.added} articles, ${stats.skippedJunk} junk skipped, bodies ok/blocked=${stats.bodiesOk}/${stats.bodiesBlocked}.`)
    },
    // Pausing keeps the source and its articles, and stops checking the feed.
    async pause(context) {
      return setActive(context, 0)
    },
    async resume(context) {
      return setActive(context, 1)
    },
  },
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function setActive(context: any, active: 0 | 1): Promise<Response> {
  let denied = denyUnlessOwner(context.request)
  if (denied) return denied
  let db = context.get(databaseContext) as Database | undefined
  if (!db) throw new Error('database missing from request context')
  let id = Number(context.params.id)
  if (!(await db.findOne(sources, { where: { id } }))) return new Response('Not Found', { status: 404 })
  await db.query(sources).where({ id }).update({ active })
  if (active) runUpdate()
  return redirect(routes.sources.index.href(), 303)
}
