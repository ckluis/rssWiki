import { createController } from 'remix/router'

import { requireDatabase } from '../../middleware/database.ts'
import { isOwnerRequest } from '../../middleware/owner.ts'
import { routes } from '../../routes.ts'
import { articles } from '../../data/schema.ts'
import { getArticle, listArticlesWithTags } from '../../data/queries.ts'
import { articleJsonLd, truncate } from '../../data/seo.ts'
import { WikiIndexPage, WikiShowPage } from './page.tsx'
import { NotFoundPage } from '../not-found.tsx'
import { domain } from '../../domain/index.ts'

const WIKI_PAGE_SIZE = 50

const WIKI_INDEX_DESCRIPTION =
  'Every compiled article in the wiki with topical-relevance tags — the same signal search ranks on and agents read.'

export default createController(routes.wiki, {
  actions: {
    async index(context) {
      let db = requireDatabase(context)
      let origin = context.url.origin
      let raw = Number(context.url.searchParams.get('page') ?? '1')
      let page = Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 1
      let total = await db.count(articles)
      let totalPages = Math.max(1, Math.ceil(total / WIKI_PAGE_SIZE))
      if (page > totalPages) page = totalPages
      let items = await listArticlesWithTags(db, { limit: WIKI_PAGE_SIZE, offset: (page - 1) * WIKI_PAGE_SIZE })
      let canonical = page > 1 ? `${origin}/wiki?page=${page}` : `${origin}/wiki`
      return context.render(
        <WikiIndexPage
          items={items}
          page={page}
          totalPages={totalPages}
          total={total}
          head={{
            description: page > 1 ? `${WIKI_INDEX_DESCRIPTION} (page ${page} of ${totalPages})` : WIKI_INDEX_DESCRIPTION,
            canonical,
            ogTitle: page > 1 ? `Wiki — page ${page} — ${domain.site.title}` : `Wiki — ${domain.site.title}`,
            ogDescription: WIKI_INDEX_DESCRIPTION,
            ogType: 'website',
          }}
        />,
      )
    },
    async show(context) {
      let db = requireDatabase(context)
      let origin = context.url.origin
      let found = await getArticle(db, context.params.id)
      if (!found) {
        return context.render(<NotFoundPage what={`No article “${context.params.id}”`} />, { status: 404 })
      }
      let article = { ...found.article, cover_image: found.coverImage }
      let url = `${origin}/wiki/${article.id}`
      let description = truncate(article.summary ?? article.body_text, 160)
      return context.render(
        <WikiShowPage
          article={article}
          owner={isOwnerRequest(context.request)}
          sourceName={found.sourceName}
          tags={found.tags}
          claims={found.claims}
          related={found.related}
          images={found.images}
          head={{
            description,
            canonical: url,
            ogTitle: article.headline,
            ogDescription: description,
            ogType: 'article',
            ogImage: found.coverImage ?? undefined,
            publishedAt: article.published_at ?? undefined,
            jsonLd: articleJsonLd({
              url,
              headline: article.headline,
              description,
              publishedAt: article.published_at,
              sourceName: found.sourceName,
              tags: found.tags.map((t) => t.label),
              image: found.coverImage,
              originalUrl: article.url_canonical,
            }),
          }}
        />,
      )
    },
  },
})
