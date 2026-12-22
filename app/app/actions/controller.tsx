import { createController } from 'remix/router'
import { SuperHeaders as Headers } from 'remix/headers'

import { assets } from '../assets.ts'
import { requireDatabase } from '../middleware/database.ts'
import { routes } from '../routes.ts'
import { searchArticles, searchFacets } from '../data/queries.ts'
import { homeStats, parseCoverageRange } from '../data/queries.ts'
import { weekEpisodes } from '../data/digest.ts'
import { homeJsonLd, sitemapIndex } from '../data/seo.ts'
import { domain } from '../domain/index.ts'
import { HomePage } from './home-page.tsx'
import { NotFoundPage } from './not-found.tsx'
import { SearchPage } from './search/page.tsx'

const HOME_DESCRIPTION = domain.site.description

export default createController(routes, {
  actions: {
    async assets(context) {
      return (await assets.fetch(context.request)) ?? new Response('Not Found', { status: 404 })
    },
    async home(context) {
      let db = requireDatabase(context)
      let origin = context.url.origin
      let range = parseCoverageRange(context.url.searchParams.get('range'))
      return context.render(
        <HomePage
          stats={await homeStats(db, { range })}
          range={range}
          episodes={await weekEpisodes(db)}
          head={{
            description: HOME_DESCRIPTION,
            canonical: `${origin}/`,
            ogTitle: `${domain.site.title} — ${domain.site.tagline}`,
            ogDescription: HOME_DESCRIPTION,
            ogType: 'website',
            jsonLd: homeJsonLd(origin),
          }}
        />,
      )
    },
    async search(context) {
      let db = requireDatabase(context)
      let params = context.url.searchParams
      let q = params.get('q') ?? ''
      let from = params.get('from') ?? undefined
      let tag = params.get('tag') ?? undefined
      let hits = await searchArticles(db, q, tag, from)
      return context.render(
        <SearchPage
          q={q}
          from={from ?? ''}
          tag={tag ?? ''}
          hits={hits}
          facets={await searchFacets(db, hits)}
          head={{ noindex: true, canonical: `${context.url.origin}/search` }}
        />,
      )
    },
    async sitemap(context) {
      let headers = new Headers()
      headers.contentType = { mediaType: 'application/xml', charset: 'utf-8' }
      return new Response(sitemapIndex(context.url.origin, ['/sitemaps/articles.xml', '/sitemaps/topics.xml', '/sitemaps/weeks.xml']), { headers })
    },
    async robots(context) {
      let headers = new Headers()
      headers.contentType = { mediaType: 'text/plain', charset: 'utf-8' }
      return new Response(`User-agent: *\nAllow: /\nSitemap: ${context.url.origin}/sitemap.xml\n`, { headers })
    },
    async missing(context) {
      return context.render(<NotFoundPage what={`Nothing lives at ${context.url.pathname}`} />, { status: 404 })
    },
  },
})
