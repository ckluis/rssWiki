import { createController } from 'remix/router'

import { requireDatabase } from '../../middleware/database.ts'
import { routes } from '../../routes.ts'
import { weekBounds, weekIdFor, type WeekDigest, type WeekTheme } from '../../data/digest.ts'
import { articles, weekDigests } from '../../data/schema.ts'
import { truncate } from '../../data/seo.ts'
import { domainData } from '../../domain/data.ts'
import { domain } from '../../domain/index.ts'
import { NotFoundPage } from '../not-found.tsx'
import { WeekIndexPage, WeekPage } from './page.tsx'

interface DigestRow {
  week: string
  status: string
  payload_json: string
  themes_json: string
}

function safeDigest(row: DigestRow): { payload: WeekDigest | null; themes: WeekTheme[] } {
  let payload: WeekDigest | null = null
  let themes: WeekTheme[] = []
  try {
    payload = JSON.parse(row.payload_json) as WeekDigest
  } catch {
    payload = null
  }
  try {
    let raw = JSON.parse(row.themes_json) as unknown
    if (Array.isArray(raw)) themes = raw as WeekTheme[]
  } catch {
    themes = []
  }
  return { payload, themes }
}

export default createController(routes.week, {
  actions: {
    async index(context) {
      let db = requireDatabase(context)
      let origin = context.url.origin
      let rows = ((await db.findMany(weekDigests, {})) as DigestRow[]).sort((a, b) => b.week.localeCompare(a.week))
      let items = rows.map((r) => {
        let { payload, themes } = safeDigest(r)
        return {
          week: r.week,
          status: r.status,
          startDay: payload?.startDay ?? '',
          endDay: payload?.endDay ?? '',
          articleCount: payload?.articleCount ?? 0,
          notes: payload ? (domainData.digestNotes?.(payload).index ?? []) : [],
          themeCount: themes.length,
        }
      })
      let description = domain.site.digest.description
      return context.render(
        <WeekIndexPage
          items={items}
          head={{
            description,
            canonical: `${origin}/week`,
            ogTitle: `${domain.site.digest.title} — ${domain.site.title}`,
            ogDescription: description,
            ogType: 'website',
          }}
        />,
      )
    },
    async show(context) {
      let db = requireDatabase(context)
      let origin = context.url.origin
      let id = decodeURIComponent(context.params.id)
      if (!/^\d\d\d\d-W\d\d$/.test(id)) {
        return context.render(<NotFoundPage what={`No week “${id}”`} />, { status: 404 })
      }
      let row = (await db.findOne(weekDigests, { where: { week: id } })) as DigestRow | null
      if (!row) {
        return context.render(<NotFoundPage what={`No digest for ${id} yet`} />, { status: 404 })
      }
      let { payload, themes } = safeDigest(row)
      if (!payload) {
        return context.render(<NotFoundPage what={`Digest for ${id} is unreadable`} />, { status: 500 })
      }
      // Theme links resolve to headlines (payload only carries ids).
      let wantIds = [...new Set(themes.flatMap((t) => t.articleIds))]
      let headById = new Map<string, string>()
      if (wantIds.length > 0) {
        let artRows = (await db.findMany(articles, {})) as Array<{ id: string; headline: string }>
        for (let a of artRows) {
          if (wantIds.includes(a.id)) headById.set(a.id, a.headline)
        }
      }
      let richThemes = themes.map((t) => ({
        ...t,
        articles: t.articleIds.map((aid) => ({ id: aid, headline: headById.get(aid) ?? aid })),
      }))
      let [start] = weekBounds(id)
      let prev = weekIdFor(start - 1)
      let next = weekIdFor(start + 7 * 86400000)
      let draft = row.status !== 'published'
      let facts = [`${payload.articleCount} articles`, ...(domainData.digestNotes?.(payload).meta ?? [])]
      let description = truncate(
        `${domain.site.digest.title}, ${payload.startDay} → ${payload.endDay}: ${facts.join(', ')}.`,
        160,
      )
      return context.render(
        <WeekPage
          digest={payload}
          themes={richThemes}
          draft={draft}
          prev={prev}
          next={next}
          head={{
            description,
            canonical: `${origin}/week/${id}`,
            ogTitle: `${domain.site.digest.label(id)} — ${domain.site.title}`,
            ogDescription: description,
            ogType: 'article',
            noindex: draft ? true : undefined,
          }}
        />,
      )
    },
  },
})
