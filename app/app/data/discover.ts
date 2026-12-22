import { fetchText } from './fetch.ts'
import { decodeEntities } from '../utils/html.ts'
import { normalizeUrl, parseFeed } from './ingest.ts'

export interface DiscoveredFeed {
  url: string
  title: string | null
  count: number
}

export interface DiscoverResult {
  url: string
  origin: string
  title: string | null
  feeds: DiscoveredFeed[]
  // Whole-site page estimate from sitemap.xml (fast, one fetch). Null when
  // the site exposes no sitemap — the UI shows "size unknown" and never
  // blocks on this.
  siteCount: number | null
}

// Pure: <link rel="alternate" feed candidates> from page HTML.
export function feedLinksFromHtml(html: string, pageUrl: string): string[] {
  let out: string[] = []
  for (let m of html.matchAll(/<link[^>]*>/gi)) {
    let tag = m[0]
    if (!/rel=["']?alternate["']?/i.test(tag)) continue
    if (!/type=["']?(application\/(rss|atom)\+xml|text\/xml)[^"']*["']?/i.test(tag)) continue
    let href = tag.match(/href=["']([^"']+)["']/i)?.[1]
    if (!href || href.startsWith('data:')) continue
    try {
      out.push(new URL(href, pageUrl).href.split('#')[0])
    } catch {
      // ignore unresolvable hrefs
    }
  }
  return [...new Set(out)]
}

// Pure: conventional feed locations for an origin.
export function wellKnownFeeds(origin: string): string[] {
  return ['/feed', '/feed.xml', '/rss.xml', '/rss', '/atom.xml', '/blog/feed.xml', '/blog/rss.xml'].map(
    (p) => `${origin}${p}`,
  )
}

// Pure: <loc> entries from sitemap XML (urlset or sitemapindex).
export function sitemapLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].trim())
}

export function pageTitle(html: string): string | null {
  let t =
    html.match(/<meta[^>]*property="og:title"[^>]*content="([^"]+)"/i)?.[1] ??
    html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
  if (!t) return null
  return decodeEntities(t)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140)
}

export function channelTitle(xml: string): string | null {
  let t =
    xml.match(/<channel[^>]*>[\s\S]*?<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ??
    xml.match(/<feed[^>]*>[\s\S]*?<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
  if (!t) return null
  return decodeEntities(t)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140)
}

async function probeFeed(url: string): Promise<DiscoveredFeed | null> {
  let fetched = await fetchText(url, 15000)
  if (!fetched.ok) return null
  let items = parseFeed(fetched.text)
  if (items.length === 0) return null
  // Where it was really found, so one feed at two addresses is one feed.
  return { url: fetched.url, title: channelTitle(fetched.text), count: items.length }
}

// Same-origin page URLs from sitemap.xml (+ one sitemapindex level).
// Bounded: max 3 sub-sitemaps, 600 urls. Used for the site count AND for
// whole-site enqueue (caller caps further).
export async function sitemapPageUrls(origin: string): Promise<string[]> {
  let urls: string[] = []
  let roots = [`${origin}/sitemap.xml`, `${origin}/wp-sitemap.xml`]
  let indexLocs: string[] = []
  for (let root of roots) {
    let r = await fetchText(root, 15000)
    if (!r.ok) continue
    let locs = sitemapLocs(r.text)
    if (/<sitemap[\s>]/i.test(r.text)) indexLocs.push(...locs.slice(0, 3))
    else urls.push(...locs)
    if (urls.length > 0) break
  }
  for (let loc of indexLocs) {
    if (urls.length >= 600) break
    let r = await fetchText(loc, 15000)
    if (!r.ok) continue
    urls.push(...sitemapLocs(r.text))
  }
  let seen = new Set<string>()
  let out: string[] = []
  for (let u of urls) {
    let n = normalizeUrl(u)
    if (!n.startsWith(origin)) continue
    if (seen.has(n)) continue
    seen.add(n)
    out.push(n)
    if (out.length >= 600) break
  }
  return out
}

// Full discovery for the ingest modal: page title, verified feeds, fast
// site count. Verified feeds only — a candidate that doesn't parse is
// dropped silently.
export async function discover(rawUrl: string): Promise<DiscoverResult> {
  let url = rawUrl.trim()
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`
  let origin: string
  try {
    origin = new URL(url).origin
  } catch {
    return { url, origin: '', title: null, feeds: [], siteCount: null }
  }
  let fetched = await fetchText(url, 15000)
  let html = fetched.ok ? fetched.text : ''
  let title = html ? pageTitle(html) : null
  let feeds: DiscoveredFeed[] = []
  let seen = new Set<string>()
  // The link may be the feed itself.
  let own = parseFeed(html)
  if (own.length > 0) {
    feeds.push({ url: fetched.url, title: channelTitle(html), count: own.length })
    seen.add(url).add(fetched.url)
  }
  let candidates = [...feedLinksFromHtml(html, url), ...wellKnownFeeds(origin)]
  for (let c of candidates) {
    if (seen.has(c)) continue
    seen.add(c)
    if (feeds.length >= 5) break
    let probed = await probeFeed(c)
    if (probed && !feeds.some((f) => f.url === probed.url)) feeds.push(probed)
  }
  let sitePages = await sitemapPageUrls(origin)
  return { url, origin, title, feeds, siteCount: sitePages.length > 0 ? sitePages.length : null }
}
