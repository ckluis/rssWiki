import { createController } from 'remix/router'
import { SuperHeaders as Headers } from 'remix/headers'

import { routes } from '../../routes.ts'
import { requireDatabase } from '../../middleware/database.ts'
import { sitemapArticleRows, sitemapTagRows } from '../../data/analytics.ts'
import { weekDigests } from '../../data/schema.ts'
import { sitemapIndex, sitemapUrlset } from '../../data/seo.ts'

const SITEMAP_TTL_MS = 3_600_000

let memo: { at: number; articles: string; topics: string } | null = null

function xml(data: string): Response {
  let headers = new Headers()
  headers.contentType = { mediaType: 'application/xml', charset: 'utf-8' }
  return new Response(data, { headers })
}

function fresh(): { articles: string; topics: string } | null {
  if (memo && Date.now() - memo.at < SITEMAP_TTL_MS) return memo
  let articleRows = sitemapArticleRows()
  let tagRows = sitemapTagRows()
  if (!articleRows || !tagRows) return null
  // request-independent paths; origin is substituted per request below.
  memo = {
    at: Date.now(),
    articles: JSON.stringify(
      articleRows.map((r) => ({ id: r.id, fetched_at: r.fetched_at })),
    ),
    topics: JSON.stringify(tagRows.map((r) => r.pref_label)),
  }
  return memo
}

export const sitemapsController = createController(routes.sitemaps, {
  actions: {
    async articles(context) {
      let snap = fresh()
      if (!snap) return xml(sitemapUrlset([]))
      let rows = JSON.parse(snap.articles) as Array<{ id: string; fetched_at: number }>
      return xml(
        sitemapUrlset(
          rows.map((r) => ({
            loc: `${context.url.origin}/wiki/${r.id}`,
            lastmod: new Date(r.fetched_at).toISOString().slice(0, 10),
            changefreq: 'weekly' as const,
          })),
        ),
      )
    },
    async topics(context) {
      let snap = fresh()
      if (!snap) return xml(sitemapUrlset([]))
      let labels = JSON.parse(snap.topics) as string[]
      return xml(
        sitemapUrlset(
          labels.map((label) => ({
            loc: `${context.url.origin}/topics/${encodeURIComponent(label)}`,
            changefreq: 'daily' as const,
          })),
        ),
      )
    },
    async weeks(context) {
      // Published digests only — drafts stay out of search.
      let db = requireDatabase(context)
      let rows = (await db.findMany(weekDigests, {})) as Array<{ week: string; status: string; updated_at: number }>
      return xml(
        sitemapUrlset(
          rows
            .filter((r) => r.status === 'published')
            .sort((a, b) => b.week.localeCompare(a.week))
            .map((r) => ({
              // Frozen artifacts: lastmod only, no changefreq.
              loc: `${context.url.origin}/week/${r.week}`,
              lastmod: new Date(r.updated_at).toISOString().slice(0, 10),
            })),
        ),
      )
    },
  },
})
