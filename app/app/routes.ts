import { get, post, route } from 'remix/routes'

export const routes = route({
  assets: get('/assets/*path'),
  home: '/',
  sources: {
    index: get('/sources'),
    create: post('/sources'),
    fetch: post('/sources/:id/fetch'),
    pause: post('/sources/:id/pause'),
    resume: post('/sources/:id/resume'),
    suggest: post('/sources/suggest'),
    approveSuggestion: post('/sources/suggestions/:id/approve'),
    rejectSuggestion: post('/sources/suggestions/:id/reject'),
  },
  owner: {
    index: get('/owner'),
    unlock: post('/owner/unlock'),
    lock: post('/owner/lock'),
  },
  queue: {
    index: get('/queue'),
    process: post('/queue/process'),
    retry: post('/queue/retry'),
  },
  wiki: {
    index: get('/wiki'),
    show: get('/wiki/:id'),
  },
  search: get('/search'),
  robots: get('/robots.txt'),
  sitemap: get('/sitemap.xml'),
  sitemaps: {
    articles: get('/sitemaps/articles.xml'),
    topics: get('/sitemaps/topics.xml'),
    weeks: get('/sitemaps/weeks.xml'),
  },
  topics: {
    index: get('/topics'),
    show: get('/topics/*tag'),
  },
  week: {
    index: get('/week'),
    show: get('/week/:id'),
  },
  api: route('api', {
    search: get('search'),
    discover: get('discover'),
    ingestPage: post('ingest/page'),
    ingestSubscribe: post('ingest/subscribe'),
    ingestSite: post('ingest/site'),
  }),
  // Catch-all LAST: branded 404. Definition order matters — real routes
  // above must keep matching first (verified on every change here).
  missing: get('/*path'),
})
