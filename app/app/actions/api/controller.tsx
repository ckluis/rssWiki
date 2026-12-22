import { createController } from 'remix/router'
import { SuperHeaders as Headers } from 'remix/headers'

import { requireDatabase } from '../../middleware/database.ts'
import { denyUnlessOwner } from '../../middleware/owner.ts'
import { routes } from '../../routes.ts'
import { articles } from '../../data/schema.ts'
import { searchArticles, searchTopics } from '../../data/queries.ts'
import { channelTitle, discover, sitemapPageUrls } from '../../data/discover.ts'
import { enqueueUrls } from '../../data/queue.ts'
import { fetchText } from '../../data/fetch.ts'
import { connect, ensureSource, ingestItems, ingestPage, normalizeUrl, parseFeed, subscribe } from '../../data/ingest.ts'
import { runUpdate, updateMinutes } from '../../updater.ts'

function json(data: unknown, status = 200): Response {
  let headers = new Headers()
  headers.contentType = { mediaType: 'application/json', charset: 'utf-8' }
  headers.cacheControl = { noStore: true }
  return new Response(JSON.stringify(data), { status, headers })
}

function form(context: { get: (key: typeof FormData) => FormData | undefined }, name: string): string {
  return (context.get(FormData)?.get(name)?.toString() ?? '').trim()
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export default createController(routes.api, {
  actions: {
    async search(context) {
      let db = requireDatabase(context)
      let q = context.url.searchParams.get('q') ?? ''
      let tag = context.url.searchParams.get('tag') ?? undefined
      let from = context.url.searchParams.get('from') ?? undefined
      let scope = context.url.searchParams.get('scope') ?? 'all'
      let articles = scope === 'topics' ? [] : await searchArticles(db, q, tag, from)
      let topics = await searchTopics(db, q)
      return json({ articles, topics })
    },
    // Ingest modal backend: what can this URL become?
    async discover(context) {
      let url = context.url.searchParams.get('url') ?? ''
      if (!url.trim()) return json({ ok: false, error: 'Paste a link first.' }, 400)
      try {
        return json({ ok: true, ...(await discover(url)) })
      } catch {
        return json({ ok: false, error: 'Could not reach that page.' }, 502)
      }
    },
    // "Just this page": single-page ingest, auto-subscribes the domain.
    async ingestPage(context) {
      let denied = denyUnlessOwner(context.request)
      if (denied) return json({ ok: false, error: 'Forbidden — owner access required.' }, 403)
      let db = requireDatabase(context)
      let url = form(context, 'url')
      if (!url) return json({ ok: false, error: 'Missing url.' }, 400)
      let origin: string
      try {
        origin = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).origin
      } catch {
        return json({ ok: false, error: 'That does not look like a URL.' }, 400)
      }
      let slug = `page-${hostOf(origin)}`
      let provider = { slug, name: hostOf(origin), homepage: origin, mode: 'page' as const }
      let sourceId = await ensureSource(db, provider)
      let canonical = normalizeUrl(url)
      let existing = await db.findOne(articles, { where: { url_canonical: canonical } })
      if (existing) return json({ ok: true, id: (existing as { id: string }).id, deduped: true })
      let res = await ingestPage(db, provider, sourceId, { url })
      if (!res) {
        // Park it on the queue: the next update retries with the reader fallback.
        await enqueueUrls(db, sourceId, slug, [{ url, title: url }])
        return json({ ok: false, error: 'Could not read that page (blocked or empty). It is queued for another try.' })
      }
      await connect(db, [res.id])
      return json({ ok: true, id: res.id })
    },
    // "Specific feeds": subscribe + first fetch (10 now, the rest in the background).
    async ingestSubscribe(context) {
      let denied = denyUnlessOwner(context.request)
      if (denied) return json({ ok: false, error: 'Forbidden — owner access required.' }, 403)
      let db = requireDatabase(context)
      let feedUrl = form(context, 'feedUrl')
      if (!feedUrl) return json({ ok: false, error: 'Missing feedUrl.' }, 400)
      let fetched = await fetchText(feedUrl)
      if (!fetched.ok) return json({ ok: false, error: fetched.status ? `The feed answered HTTP ${fetched.status}.` : 'That address could not be reached, or it is on a private network.' })
      let items = parseFeed(fetched.text)
      if (items.length === 0) return json({ ok: false, error: 'No entries found in that feed.' })
      let name = channelTitle(fetched.text) ?? hostOf(feedUrl)
      let homepage = form(context, 'homepage') || new URL(feedUrl).origin
      let sourceId = await subscribe(db, { slug: `feed-${hostOf(feedUrl)}`, name, homepage, feedUrl, mode: 'feeds' })
      let stats = await ingestItems(
        db,
        { slug: `feed-${hostOf(feedUrl)}`, name, homepage, feedUrl, mode: 'feeds' },
        sourceId,
        items.slice(0, 10),
        { withBodies: true, bodyConcurrency: 3 },
      )
      await connect(db, stats.ids)
      runUpdate() // reads the rest of the feed in the background
      return json({ ok: true, sourceId, added: stats.added, total: items.length })
    },
    // "Whole website": subscribe in site mode + enqueue sitemap URLs (cap 200) to read in the background.
    async ingestSite(context) {
      let denied = denyUnlessOwner(context.request)
      if (denied) return json({ ok: false, error: 'Forbidden — owner access required.' }, 403)
      let db = requireDatabase(context)
      let raw = form(context, 'url')
      if (!raw) return json({ ok: false, error: 'Missing url.' }, 400)
      let origin: string
      try {
        origin = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).origin
      } catch {
        return json({ ok: false, error: 'That does not look like a URL.' }, 400)
      }
      let name = form(context, 'name') || hostOf(origin)
      let sourceId = await subscribe(db, { slug: `site-${hostOf(origin)}`, name, homepage: origin, mode: 'site' })
      let pages = (await sitemapPageUrls(origin)).slice(0, 200)
      let stats = await enqueueUrls(
        db,
        sourceId,
        `site-${hostOf(origin)}`,
        pages.map((u) => ({ url: u, title: u.split('/').filter(Boolean).pop()?.replace(/[-_]+/g, ' ') ?? u })),
      )
      runUpdate(updateMinutes())
      return json({ ok: true, sourceId, enqueued: stats.queued, known: stats.known, total: pages.length })
    },
  },
})
