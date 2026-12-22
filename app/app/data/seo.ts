// Pure SEO helpers: JSON-LD builders, description truncation, sitemap XML.
// No fetch, no DB — testable in isolation. DB access for sitemap rows lives
// in app/data/analytics.ts (light raw SELECTs, no body_text).

import { domain } from '../domain/index.ts'

/** Truncate to ~n chars at a word boundary for meta descriptions. */
export function truncate(s: string | null, n = 160): string {
  let t = (s ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= n) return t
  let cut = t.lastIndexOf(' ', n)
  return `${t.slice(0, cut > 40 ? cut : n)}…`
}

function safeJson(value: unknown): string {
  // </script> inside data would break out of the tag — escape it.
  return JSON.stringify(value).replace(/<\//g, '<\\/')
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export interface ArticleSeo {
  url: string
  headline: string
  description: string | null
  publishedAt: number | null
  sourceName: string | null
  tags: string[]
  image: string | null
  originalUrl: string
}

export function articleJsonLd(a: ArticleSeo): string {
  return safeJson({
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: a.headline,
    description: a.description ?? undefined,
    url: a.url,
    datePublished: a.publishedAt ? new Date(a.publishedAt).toISOString() : undefined,
    image: a.image ?? undefined,
    author: a.sourceName ? { '@type': 'Organization', name: a.sourceName } : undefined,
    publisher: { '@type': 'Organization', name: 'rssWiki' },
    keywords: a.tags.length > 0 ? a.tags.join(', ') : undefined,
    isBasedOn: a.originalUrl,
  })
}

export interface TopicSeo {
  url: string
  label: string
  description: string
  items: Array<{ url: string; headline: string }>
}

export function topicJsonLd(t: TopicSeo): string {
  return safeJson({
    '@context': 'https://schema.org',
    '@type': 'AboutPage',
    name: `${t.label} — rssWiki`,
    description: t.description,
    url: t.url,
    mainEntity: {
      '@type': 'ItemList',
      name: `${t.label} articles`,
      itemListElement: t.items.slice(0, 20).map((a, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        url: a.url,
        name: a.headline,
      })),
    },
  })
}

export function homeJsonLd(origin: string): string {
  return safeJson({
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'rssWiki',
    description: domain.site.seoDescription,
    url: `${origin}/`,
    potentialAction: {
      '@type': 'SearchAction',
      target: `${origin}/search?q={search_term_string}`,
      'query-input': 'required name=search_term_string',
    },
  })
}

export interface SitemapUrl {
  loc: string
  lastmod?: string
  changefreq?: 'hourly' | 'daily' | 'weekly'
}

export function sitemapIndex(origin: string, maps: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${maps
    .map((m) => `  <sitemap><loc>${escapeXml(origin)}${m}</loc></sitemap>`)
    .join('\n')}\n</sitemapindex>`
}

export function sitemapUrlset(urls: SitemapUrl[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map(
      (u) =>
        `  <url><loc>${escapeXml(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}${u.changefreq ? `<changefreq>${u.changefreq}</changefreq>` : ''}</url>`,
    )
    .join('\n')}\n</urlset>`
}
