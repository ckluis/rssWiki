import { createController } from 'remix/router'
import * as s from 'remix/data-schema'
import * as f from 'remix/data-schema/form-data'
import { redirect } from 'remix/response/redirect'

import { databaseContext } from '../../middleware/database.ts'
import { denyUnlessOwner, isOwnerRequest } from '../../middleware/owner.ts'
import { routes } from '../../routes.ts'
import { sources, sourceSuggestions } from '../../data/schema.ts'
import { createSource } from '../../data/queries.ts'
import { deriveLinks, ingestItems, parseFeed, sourceStats } from '../../data/ingest.ts'
import { evaluateAndEnact } from '../../data/source-eval.ts'
import { fetchText, validateUrl } from '../../data/fetch.ts'
import { queueStats } from '../../data/queue.ts'
import { isHttpUrl } from '../../utils/html.ts'
import { SourcesPage } from './page.tsx'
import type { Database } from 'remix/data-table'

let sourceSchema = f.object({
  name: f.field(s.string()),
  homepage: f.field(s.string()),
  feedUrl: f.field(s.optional(s.string())),
  ingestMode: f.field(s.union([s.literal('page'), s.literal('site'), s.literal('feeds')])),
})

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
      let parsed = s.parseSafe(sourceSchema, context.get(FormData))
      if (!parsed.success) {
        return sourcesView(db, context, "Check the submission — something didn't validate.", 400)
      }
      if (!isHttpUrl(parsed.value.homepage) || (parsed.value.feedUrl && !isHttpUrl(parsed.value.feedUrl))) {
        return sourcesView(db, context, 'Homepage and feed must be http(s) links.', 400)
      }
      await createSource(db, {
        name: parsed.value.name,
        homepage: parsed.value.homepage,
        feedUrl: parsed.value.feedUrl || undefined,
        ingestMode: parsed.value.ingestMode as 'page' | 'site' | 'feeds',
      })
      return redirect(routes.sources.index.href(), 303)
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
      let dupes = (await db.findMany(sources, {})) as Array<{ homepage: string }>
      let host = new URL(valid.url).hostname.replace(/^www\./, '')
      let dupe = dupes.some((d) => {
        try {
          return new URL(d.homepage).hostname.replace(/^www\./, '') === host
        } catch {
          return false
        }
      })
      if (dupe) {
        return sourcesView(db, context, 'Already subscribed under a nearby URL.', 400)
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
        return sourcesView(db, context, `${src.name} has no feed — site-mode sources need the browser reader pass.`, 400)
      }
      let fetched = await fetchText(src.feed_url)
      if (!fetched.ok) {
        return sourcesView(db, context, `${src.name}: feed fetch failed (HTTP ${fetched.status}).`, 400)
      }
      let stats = await ingestItems(
        db,
        { slug: `manual-${src.id}`, name: src.name, homepage: src.homepage, feedUrl: src.feed_url, mode: 'feeds' },
        src.id,
        parseFeed(fetched.text).slice(0, 10),
        { withBodies: true, bodyConcurrency: 3 },
      )
      await deriveLinks(db, stats.ids, { skipGraphRefresh: true })
      return sourcesView(db, context, `${src.name}: +${stats.added} articles, ${stats.skippedJunk} junk skipped, bodies ok/blocked=${stats.bodiesOk}/${stats.bodiesBlocked}.`)
    },
    // Settings edit: rename / feed URL / mode, from the per-source <details> editor.
    async update(context) {
      let denied = denyUnlessOwner(context.request)
      if (denied) return denied
      let db = context.get(databaseContext)
      if (!db) throw new Error('database missing from request context')
      let id = Number(context.params.id)
      let row = await db.findOne(sources, { where: { id } })
      if (!row) return new Response('Not Found', { status: 404 })
      let fd = context.get(FormData)
      let name = (fd?.get('name')?.toString() ?? '').trim()
      let feedUrl = (fd?.get('feedUrl')?.toString() ?? '').trim()
      let ingestMode = (fd?.get('ingestMode')?.toString() ?? '').trim()
      if (!name) {
        return sourcesView(db, context, 'Name cannot be empty.', 400)
      }
      if (ingestMode && ingestMode !== 'page' && ingestMode !== 'site' && ingestMode !== 'feeds') {
        return sourcesView(db, context, 'Unknown ingest mode.', 400)
      }
      await db.query(sources).where({ id }).update({
        name,
        feed_url: feedUrl || undefined,
        ...(ingestMode ? { ingest_mode: ingestMode } : {}),
      })
      return redirect(routes.sources.index.href(), 303)
    },
  },
})
