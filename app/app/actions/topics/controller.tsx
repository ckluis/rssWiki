import { createController } from 'remix/router'

import { requireDatabase } from '../../middleware/database.ts'
import { routes } from '../../routes.ts'
import { allTags, getTopic, parseCoverageRange, topicCards } from '../../data/queries.ts'
import { topicJsonLd, truncate } from '../../data/seo.ts'
import { TopicsIndexPage, TopicShowPage } from './page.tsx'
import { NotFoundPage } from '../not-found.tsx'
import { domain } from '../../domain/index.ts'

const TOPICS_INDEX_DESCRIPTION = domain.site.topicsDescription

export default createController(routes.topics, {
  actions: {
    async index(context) {
      let db = requireDatabase(context)
      let origin = context.url.origin
      let show = context.url.searchParams.get('show') ?? ''
      return context.render(
        <TopicsIndexPage
          tags={await allTags(db)}
          expanded={show}
          cards={(await topicCards(db)) ?? []}
          head={{
            description: TOPICS_INDEX_DESCRIPTION,
            canonical: `${origin}/topics`,
            ogTitle: `Topics — ${domain.site.title}`,
            ogDescription: TOPICS_INDEX_DESCRIPTION,
            ogType: 'website',
          }}
        />,
      )
    },
    async show(context) {
      let db = requireDatabase(context)
      let origin = context.url.origin
      let label = decodeURIComponent(context.params.tag)
      let params = context.url.searchParams
      let sort = params.get('sort')
      // Theme 7: repeated ?with= params = AND. getAll covers the legacy
      // single-?with= case (one-element array) unchanged.
      let withFilters = params.getAll('with').map((w) => w.trim()).filter((w) => w.length > 0)
      let range = parseCoverageRange(params.get('range'))
      let topic = await getTopic(db, label, {
        q: params.get('q') ?? undefined,
        with: withFilters,
        sort: sort === 'newest' ? 'newest' : 'relevance',
        range,
      })
      if (!topic) {
        return context.render(<NotFoundPage what={`No topic “${label}”`} />, { status: 404 })
      }
      // Canonical strips q/with/sort — filtered views are the same entity.
      // The tab title names the filters so shared links read correctly.
      let url = `${origin}/topics/${encodeURIComponent(topic.label)}`
      let filterSuffix = withFilters.length > 0 ? ` + ${withFilters.join(' + ')}` : ''
      let title = `${topic.label}${filterSuffix} — Topics — ${domain.site.title}`
      let description = truncate(topic.brief || topic.definition, 160)
      return context.render(
        <TopicShowPage
          topic={topic}
          title={title}
          fq={params.get('q') ?? ''}
          fwith={withFilters}
          fsort={sort === 'newest' ? 'newest' : 'relevance'}
          frange={range}
          head={{
            description: withFilters.length > 0 ? `${description} (filtered: ${withFilters.join(', ')})` : description,
            canonical: url,
            ogTitle: withFilters.length > 0 ? `${topic.label} + ${withFilters.join(' + ')} — ${domain.site.title}` : `${topic.label} — ${domain.site.title}`,
            ogDescription: description,
            ogType: 'website',
            jsonLd: topicJsonLd({
              url,
              label: topic.label,
              description,
              items: topic.items.slice(0, 20).map((i) => ({ url: `${origin}/wiki/${i.id}`, headline: i.headline })),
            }),
          }}
        />,
      )
    },
  },
})
