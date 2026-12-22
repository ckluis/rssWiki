import { createHash } from 'node:crypto'
import type { Database } from 'remix/data-table'

import { articles, articleImages, articleTags, claims, links, pageBlocks, sources, tags } from './schema.ts'
import { articlesMentioning, newNames, tagIdByNorm } from './analytics.ts'
import { getSourceCounts, maybeRefreshGraphCache } from './graph-cache.ts'
import { canonicalLabel, countNames, deriveClaims, deriveEntities, deriveSummary, deriveVariantTags, deriveVersions, extractDate, extractImages, extractReadable, isJunkItem, isWriter, normLabel, tagTopics } from '../utils/derive.ts'
import { decodeEntities, isHttpUrl } from '../utils/html.ts'
import { fetchText } from './fetch.ts'
import { domain } from '../domain/index.ts'
import type { Provider, TagKind } from '../domain/types.ts'

export type { Provider }

// Feed catalog of the active domain.
export const PROVIDERS: Provider[] = domain.feeds

// "Post title | Publisher" → "Post title", for publishers the domain names.
const TITLE_SUFFIX = domain.vocabulary.titleSuffixes.length > 0 ? new RegExp(`\\s*[|–—-]\\s*(${domain.vocabulary.titleSuffixes.join('|')})\\s*$`, 'i') : /$^/

// Theme 9 — social/video, RSS-based only. YouTube channel RSS needs no key;
// subreddit .rss needs only a proper User-Agent (no OAuth). There is NO
// honest free path for X/Twitter — see app/data/SOCIAL.md (bookmark import
// instead: app/scripts/ingest-bookmarks.ts). Ingested through the standard
// ingestItems path with ingest_mode 'feeds'; videos/posts render on existing
// wiki/topic/search pages with no special-casing.
export const SOCIAL_PROVIDERS: Provider[] = domain.socialFeeds

/** Canonical URL identity: lowercase host, no hash, no trailing slash,
 *  tracking params stripped — but identity query (?v=, ?id=) preserved.
 *  Used by EVERY ingest path so feed items, pasted links, and queue rows
 *  dedupe against each other. */
const TRACKING_PARAM = /^(utm_[^=]*|fbclid|gclid|gclsrc|dclid|wbraid|gbraid|mc_[^=]*|igshid|mkt_tok)$/i

export function normalizeUrl(url: string): string {
  try {
    let u = new URL(url.trim())
    for (let k of [...u.searchParams.keys()]) {
      if (TRACKING_PARAM.test(k)) u.searchParams.delete(k)
    }
    let path = u.pathname.replace(/\/+$/, '') || '/'
    let search = u.searchParams.toString()
    return `${u.protocol}//${u.host}${path}${search ? `?${search}` : ''}`
  } catch {
    return url.split('#')[0].replace(/\/+$/, '')
  }
}

export interface FeedItem {
  title: string
  url: string
  published: number
  summary: string
  /** Everything the feed says about the item, as plain text. */
  text: string
}

export function stripHtml(s: string): string {
  // Decode FIRST so escaped markup (&lt;div&gt;, CDATA payloads) becomes
  // real tags before stripping; otherwise entity-encoded tags survive as
  // literal "<div>" text in summaries (seen on Reddit .rss content).
  return decodeEntities(s).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
}

function pick(match: RegExpMatchArray | null): string {
  return (match?.[1] ?? '').trim()
}

// Inner-text capture: for patterns shaped <(A|B)>(payload)</(A|B)>,
// group 1/3 are the tag names — the payload is always group 2.
// (pick() on these used to return the tag name itself, so feed summaries
// ingested as the literal strings "description"/"content"/"summary".)
function pickInner(match: RegExpMatchArray | null): string {
  return (match?.[2] ?? '').trim()
}

const MAX_FEED_TEXT = 12_000

function feedItem(block: string, url: string, date: string, texts: string[]): FeedItem | null {
  let title = stripHtml(pick(block.match(/<title[^>]*>([\s\S]*?)<\/title>/)))
  if (!title || !isHttpUrl(url)) return null
  let plain = texts.map((t) => stripHtml(t)).filter(Boolean)
  return {
    title,
    url,
    published: Date.parse(decodeEntities(date)) || Date.now(),
    summary: (plain[0] ?? '').slice(0, 280),
    text: plain.reduce((a, b) => (b.length > a.length ? b : a), '').slice(0, MAX_FEED_TEXT),
  }
}

export function parseFeed(xml: string): FeedItem[] {
  let items: FeedItem[] = []
  let add = (item: FeedItem | null) => item && items.push(item)
  for (let block of xml.match(/<item[\s>][\s\S]*?<\/item>/g) ?? []) {
    let url = decodeEntities(pick(block.match(/<link[^>]*>([\s\S]*?)<\/link>/))).trim() || pick(block.match(/<link[^>]*href=["']([^"']+)["']/))
    let date = pick(block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/)) || pick(block.match(/<dc:date[^>]*>([\s\S]*?)<\/dc:date>/))
    add(
      feedItem(block, url, date, [
        pick(block.match(/<description[^>]*>([\s\S]*?)<\/description>/)),
        pick(block.match(/<content:encoded[^>]*>([\s\S]*?)<\/content:encoded>/)),
      ]),
    )
  }
  for (let block of xml.match(/<entry[\s>][\s\S]*?<\/entry>/g) ?? []) {
    let links = [...block.matchAll(/<link\b[^>]*>/g)].map((m) => m[0])
    // An entry can list its comments or an enclosure before the article itself.
    let link = links.find((l) => !/\brel=/.test(l) || /\brel=["']alternate["']/.test(l)) ?? links[0] ?? ''
    let url = decodeEntities(pick(link.match(/href=["']([^"']+)["']/))) || pick(block.match(/<link[^>]*>([\s\S]*?)<\/link>/))
    let date = pickInner(block.match(/<(published|updated)[^>]*>([\s\S]*?)<\/(published|updated)>/))
    add(
      feedItem(block, url, date, [
        pick(block.match(/<summary[^>]*>([\s\S]*?)<\/summary>/)),
        pick(block.match(/<content(?:\s[^>]*)?>([\s\S]*?)<\/content>/)),
        pick(block.match(/<media:description[^>]*>([\s\S]*?)<\/media:description>/)),
      ]),
    )
  }
  return items
}

function slugify(s: string): string {
  let plain = s.normalize('NFKD').replace(/\p{M}+/gu, '').normalize('NFC').toLowerCase()
  return plain.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 60).replace(/^-+|-+$/g, '') || 'untitled'
}

function dayStamp(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

export async function ensureSource(db: Database, p: Provider): Promise<number> {
  // One site can have several feeds (subreddits, channels), so the feed decides.
  let sameSite = (await db.findMany(sources, { where: { homepage: p.homepage } })) as { id: number; feed_url?: string | null }[]
  let existing = sameSite.find((s) => (s.feed_url ?? null) === (p.feedUrl ?? null)) ?? (p.feedUrl ? undefined : sameSite[0])
  if (existing) return existing.id
  // A site added before its feed was known gets the feed.
  let bare = sameSite.find((s) => !s.feed_url)
  if (bare) {
    await db.update(sources, bare.id, { feed_url: p.feedUrl, ingest_mode: p.mode })
    return bare.id
  }
  let created = (await db.create(sources, {
    name: p.name,
    homepage: p.homepage,
    feed_url: p.feedUrl ?? undefined,
    ingest_mode: p.mode,
    created_at: Date.now(),
  })) as unknown as { insertId: number }
  return Number(created.insertId)
}

/** Subscribes to a feed, or picks a paused one up again. */
export async function subscribe(db: Database, p: Provider): Promise<number> {
  let id = await ensureSource(db, p)
  await db.query(sources).where({ id }).update({ active: 1 })
  return id
}

async function ensureTag(db: Database, label: string, kind: TagKind = 'topic'): Promise<number> {
  // Canonical identity: aliases resolve, then norm match (case/space-insensitive).
  label = canonicalLabel(label)
  let exact = (await db.findOne(tags, { where: { pref_label: label.trim() } })) as { id: number } | null
  if (exact) return exact.id
  let want = normLabel(label)
  let known = tagIdByNorm(want)
  if (known) return known
  // No file-backed DB (tests): compare every label.
  for (let r of known === undefined ? await db.findMany(tags, {}) : []) {
    let t = r as { id: number; pref_label: string }
    if (normLabel(t.pref_label) === want) return t.id
  }
  let created = (await db.create(tags, { pref_label: label.trim(), kind })) as unknown as { insertId: number }
  return Number(created.insertId)
}

export interface IngestStats {
  added: number
  skippedDupes: number
  skippedJunk: number
  bodiesOk: number
  bodiesBlocked: number
  bodiesFailed: number
  ids: string[]
}

export interface ExtraTag {
  label: string
  relevance: number
  kind?: TagKind
}

async function attachTags(
  db: Database,
  articleId: string,
  topics: Array<{ label: string; relevance: number; kind?: TagKind }>,
  origin: string,
) {
  for (let t of topics) {
    let tagId = await ensureTag(db, t.label, t.kind ?? 'topic')
    let existing = await db.findOne(articleTags, { where: { article_id: articleId, tag_id: tagId } })
    if (!existing) {
      await db.create(articleTags, { article_id: articleId, tag_id: tagId, relevance: Math.round(t.relevance * 100) / 100, origin })
    }
  }
}

const FURNITURE_AT = 3

/**
 * Drops paragraphs that also appeared in earlier articles from this source:
 * sign-up boxes, event banners, "more stories" lists, author notes.
 */
export async function dropFurniture(db: Database, sourceId: number, text: string): Promise<string> {
  let kept: string[] = []
  let seenHere = new Set<string>()
  for (let block of text.split('\n\n')) {
    let hash = createHash('sha256').update(block.replace(/\s+/g, ' ').trim()).digest('base64url').slice(0, 16)
    if (seenHere.has(hash)) continue
    seenHere.add(hash)
    let row = (await db.findOne(pageBlocks, { where: { source_id: sourceId, hash } })) as { seen: number } | null
    if (row) await db.query(pageBlocks).where({ source_id: sourceId, hash }).update({ seen: row.seen + 1 })
    else await db.create(pageBlocks, { source_id: sourceId, hash, seen: 1 })
    if ((row?.seen ?? 0) + 1 < FURNITURE_AT) kept.push(block)
  }
  let out = kept.join('\n\n')
  return out.length >= 200 ? out : text
}

function pageAuthor(html: string): string {
  let metas = html.match(/<meta\b[^>]*(?:name|property)=["'](?:author|article:author|parsely-author|twitter:creator)["'][^>]*>/gi) ?? []
  return stripHtml(metas.map((m) => m.match(/content=["']([^"']*)["']/i)?.[1] ?? '').join(', '))
}

const MAX_KNOWN_NAMES = 6

/**
 * Names found in an article, from its headline and text together. A name that
 * is already in the wiki counts from its first mention; a new one has to recur.
 */
export function entityTags(headline: string, text: string, author = ''): Array<{ label: string; relevance: number; kind: TagKind }> {
  let all = `${headline}\n\n${text}`
  let found = [...deriveEntities(all, 8, headline), ...deriveVariantTags(all, headline), ...deriveVersions(all, headline)]
    .map((e) => ({ label: e.label, relevance: e.relevance, kind: e.kind }))
    .filter((e) => e.kind !== 'other' || !isWriter(e.label, all, author))
  let have = new Set(found.map((e) => normLabel(e.label)))
  let known = [...countNames(all)]
    .filter(([name]) => name.includes(' ') && !have.has(normLabel(name)) && tagIdByNorm(normLabel(canonicalLabel(name))) && !isWriter(name, all, author))
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_KNOWN_NAMES)
    .map(([label]) => ({ label, relevance: 0.4, kind: 'other' as TagKind }))
  return [...found, ...known]
}

/**
 * Tags older articles that mention, in passing, a name the given articles are
 * about, so it doesn't matter which of them was read first.
 */
export async function spreadNames(db: Database, ids: string[]): Promise<void> {
  for (let { tagId, label } of newNames(ids)) {
    for (let a of articlesMentioning(label, tagId)) {
      if (!countNames(a.text).has(label) || isWriter(label, a.text)) continue
      await db.create(articleTags, { article_id: a.id, tag_id: tagId, relevance: 0.4, origin: 'entity' })
    }
  }
}

/** Places newly read articles in the wiki: shared names first, then links. */
export async function connect(db: Database, ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await spreadNames(db, ids)
  await deriveLinks(db, ids, { skipGraphRefresh: true })
}

async function ingestBody(db: Database, sourceId: number, articleId: string, url: string): Promise<'ok' | 'blocked' | 'failed' | 'empty'> {
  let fetched = await fetchText(url, 15000)
  if (!fetched.ok) {
    let status: 'blocked' | 'failed' =
      fetched.status === 403 || fetched.status === 401 || fetched.status === 429 ? 'blocked' : 'failed'
    await db.update(articles, articleId, { fetch_status: status })
    return status
  }
  let { text: raw, status } = extractReadable(fetched.text)
  if (status === 'empty') {
    await db.update(articles, articleId, { fetch_status: 'empty' })
    return 'empty'
  }
  let text = await dropFurniture(db, sourceId, raw)
  await db.update(articles, articleId, { body_text: text, fetch_status: 'ok' })
  let headRow = (await db.findOne(articles, { where: { id: articleId } })) as { headline?: string } | null
  let headline = headRow?.headline ?? ''
  await saveImages(db, articleId, fetched.text, url)
  for (let c of deriveClaims(text)) {
    await db.create(claims, { article_id: articleId, text: c.text, stance: c.stance, importance: c.importance, quote: c.quote })
  }
  await attachTags(db, articleId, entityTags(headline, text, pageAuthor(fetched.text)), 'entity')
  return 'ok'
}

// Theme 5: persist hotlinked images (URLs only — never proxy/download/host).
// Runs on the NEW-article paths below (ingestBody for feeds, ingestPage for
// single pages). Pre-existing articles are NOT backfilled: raw HTML is not
// stored (only body_text), so their images are unrecoverable without
// refetching — see app/data/IMAGES.md.
async function saveImages(db: Database, articleId: string, html: string, pageUrl: string): Promise<void> {
  if (!html) return
  let { cover, images } = extractImages(html, pageUrl)
  if (cover) await db.update(articles, articleId, { cover_image: cover })
  let position = 0
  for (let img of images) {
    await db.create(articleImages, {
      article_id: articleId,
      url: img.url,
      alt: img.alt ?? undefined,
      position: position++,
    })
  }
}

export async function ingestItems(
  db: Database,
  provider: Provider,
  sourceId: number,
  items: FeedItem[],
  opts: { withBodies: boolean; bodyConcurrency?: number; extraTags?: ExtraTag[]; skipGraphRefresh?: boolean },
): Promise<IngestStats> {
  let stats: IngestStats = { added: 0, skippedDupes: 0, skippedJunk: 0, bodiesOk: 0, bodiesBlocked: 0, bodiesFailed: 0, ids: [] }
  let needBodies: Array<{ id: string; url: string }> = []
  for (let item of items) {
    if (isJunkItem(item.title, item.summary)) {
      stats.skippedJunk++
      continue
    }
    let canonical = normalizeUrl(item.url)
    if (await db.findOne(articles, { where: { url_canonical: canonical } })) {
      stats.skippedDupes++
      continue
    }
    let base = `${provider.slug}-${dayStamp(item.published)}-${slugify(item.title)}`.slice(0, 90)
    let id = base
    for (let n = 2; await db.findOne(articles, { where: { id } }); n++) id = `${base}-${n}`
    let topics = tagTopics(item.title, item.summary, provider.slug)
    await db.create(articles, {
      id,
      source_id: sourceId,
      headline: item.title,
      url_canonical: canonical,
      summary: item.summary || undefined,
      published_at: item.published,
      fetched_at: Date.now(),
      content_hash: createHash('sha256').update(canonical).digest('hex').slice(0, 16),
      confidence: 'low',
      source_class: 'external',
      status: 'stable',
      fetch_status: opts.withBodies ? 'pending' : 'skipped',
    })
    await attachTags(db, id, topics, 'rss')
    if (opts.extraTags) await attachTags(db, id, opts.extraTags, 'curated')
    stats.added++
    stats.ids.push(id)
    if (opts.withBodies) needBodies.push({ id, url: canonical })
  }
  // bounded-concurrency body pass
  let workers = Array.from({ length: Math.max(1, opts.bodyConcurrency ?? 4) }, async () => {
    while (needBodies.length > 0) {
      let job = needBodies.shift()
      if (!job) return
      let r = await ingestBody(db, sourceId, job.id, job.url)
      if (r === 'ok') stats.bodiesOk++
      else if (r === 'blocked') stats.bodiesBlocked++
      else stats.bodiesFailed++
    }
  })
  await Promise.all(workers)
  // Theme 6: one graph-cache refresh covers the row + body writes above.
  await maybeRefreshGraphCache(db, opts)
  return stats
}

// Ontology hygiene: drop mined names no article uses any more, and fold plural duplicates into the more-covered form.
export async function pruneOntology(db: Database, opts: { skipGraphRefresh?: boolean } = {}): Promise<{ pruned: number; merged: number }> {
  let pruned = 0
  let merged = 0
  let rows = await db.findMany(tags, { where: { kind: 'other' } })
  for (let r of rows) {
    let t = r as { id: number }
    if ((await db.count(articleTags, { where: { tag_id: t.id } })) === 0) {
      await db.deleteMany(articleTags, { where: { tag_id: t.id } })
      await db.delete(tags, t.id)
      pruned++
    }
  }
  let all = await db.findMany(tags, {})
  let byNorm = new Map<string, Array<{ id: number; pref_label: string }>>()
  for (let r of all) {
    let t = r as { id: number; pref_label: string }
    let key = normLabel(t.pref_label)
    if (!byNorm.has(key)) byNorm.set(key, [])
    byNorm.get(key)!.push(t)
  }
  // plural fold: "extensions" → "extension" when both exist
  for (let [key, group] of byNorm) {
    if (group.length > 1 || !key.endsWith('s') || key.endsWith('ss') || key.length < 5) continue
    let singular = key.slice(0, -1)
    let target = byNorm.get(singular)
    if (!target || target.length !== 1) continue
    let loser = group[0]
    let winner = target[0]
    let loserCount = await db.count(articleTags, { where: { tag_id: loser.id } })
    let winnerCount = await db.count(articleTags, { where: { tag_id: winner.id } })
    let [keep, drop] = winnerCount >= loserCount ? [winner, loser] : [loser, winner]
    for (let rel of await db.findMany(articleTags, { where: { tag_id: drop.id } })) {
      let rr = rel as { article_id: string; tag_id: number }
      let clash = await db.findOne(articleTags, { where: { article_id: rr.article_id, tag_id: keep.id } })
      if (!clash) {
        await db.create(articleTags, { article_id: rr.article_id, tag_id: keep.id, relevance: 0.6, origin: 'entity' })
      }
    }
    await db.deleteMany(articleTags, { where: { tag_id: drop.id } })
    await db.delete(tags, drop.id)
    merged++
  }
  await maybeRefreshGraphCache(db, opts)
  return { pruned, merged }
}

// Single-page ingest ("add this page"): fetch, extract, derive, force-tag.
// Returns the article id, or null when skipped/failed.
export async function ingestPage(
  db: Database,
  provider: Provider,
  sourceId: number,
  page: { url: string; title?: string; published?: number; extraTags?: ExtraTag[]; html?: string; bodyText?: string; author?: string; skipGraphRefresh?: boolean },
): Promise<{ id: string; status: string } | null> {
  let canonical = normalizeUrl(page.url)
  if (!isHttpUrl(canonical)) return null
  if (await db.findOne(articles, { where: { url_canonical: canonical } })) return null
  let html: string
  let preText: string | null = page.bodyText ?? null
  if (preText) {
    html = ''
  } else if (page.html !== undefined) {
    html = page.html
  } else {
    let fetched = await fetchText(canonical)
    if (!fetched.ok) return null
    html = fetched.text
  }
  let title =
    page.title ??
    decodeEntities(
      html.match(/<meta[^>]*property="og:title"[^>]*content="([^"]+)"/i)?.[1] ??
        html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ??
        canonical,
    )
      .replace(/\s+/g, ' ')
      .trim()
      .replace(TITLE_SUFFIX, '')
  if (/^https?:\/\//.test(title)) {
    // Title extraction failed (challenge pages, PDFs) — humanize the slug.
    let slug = canonical.split('/').filter(Boolean).pop() ?? 'untitled'
    title = slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 120)
  }
  let { text: raw, status } = preText ? { text: preText.slice(0, 12000), status: 'ok' as const } : extractReadable(html)
  if (isJunkItem(title, raw.slice(0, 280)) || status === 'empty') return null
  let text = await dropFurniture(db, sourceId, raw)
  // Unknown publish date stays null (never fake it with today).
  let published = page.published ?? extractDate(html) ?? null
  let base = `${provider.slug}-${published ? dayStamp(published).slice(0, 10) : 'undated'}-${slugify(title)}`.slice(0, 90)
  let id = base
  for (let n = 2; await db.findOne(articles, { where: { id } }); n++) id = `${base}-${n}`
  await db.create(articles, {
    id,
    source_id: sourceId,
    headline: title,
    url_canonical: canonical,
    summary: deriveSummary(text),
    body_text: text,
    published_at: published ?? undefined,
    fetched_at: Date.now(),
    content_hash: createHash('sha256').update(canonical).digest('hex').slice(0, 16),
    confidence: 'low',
    source_class: 'primary',
    status: 'stable',
    fetch_status: 'ok',
  })
  if (html) await saveImages(db, id, html, canonical)
  await attachTags(db, id, tagTopics(title, text.slice(0, 500), provider.slug), 'rss')
  await attachTags(db, id, entityTags(title, text, page.author || pageAuthor(html)), 'entity')
  if (page.extraTags) await attachTags(db, id, page.extraTags, 'curated')
  for (let c of deriveClaims(text)) {
    await db.create(claims, { article_id: id, text: c.text, stance: c.stance, importance: c.importance, quote: c.quote })
  }
  await maybeRefreshGraphCache(db, { skipGraphRefresh: page.skipGraphRefresh })
  return { id, status: 'ok' }
}

// Related-article graph: shared entity/topic overlap → typed links.
//
// Scale-safe: loads the assignment table ONCE, builds an inverted index in
// memory, and (optionally) links only `onlyIds` — new articles still match
// against the full corpus.
export async function deriveLinks(db: Database, onlyIds?: string[], opts: { skipGraphRefresh?: boolean } = {}): Promise<number> {
  // Ids only: the full rows carry every article's text.
  let ids = (await db.query(articles).select('id').all()).map((a) => a.id)
  let known = new Set(ids)
  let targets = onlyIds && onlyIds.length > 0 ? onlyIds.filter((id) => known.has(id)) : ids
  if (targets.length === 0) return 0

  // One pass: tag id → label; article → labels + origins.
  let tagLabel = new Map<number, string>()
  for (let t of await db.findMany(tags, {})) {
    let tr = t as { id: number; pref_label: string }
    tagLabel.set(tr.id, tr.pref_label)
  }
  let articleLabels = new Map<string, Set<string>>()
  let articleOrigins = new Map<string, Map<string, string>>()
  for (let r of await db.findMany(articleTags, {})) {
    let rr = r as { article_id: string; tag_id: number; origin: string }
    let label = tagLabel.get(rr.tag_id)
    if (!label) continue
    if (!articleLabels.has(rr.article_id)) {
      articleLabels.set(rr.article_id, new Set())
      articleOrigins.set(rr.article_id, new Map())
    }
    articleLabels.get(rr.article_id)!.add(label)
    articleOrigins.get(rr.article_id)!.set(label, rr.origin)
  }
  // Inverted index: label → article ids.
  let posting = new Map<string, Set<string>>()
  for (let [aid, labels] of articleLabels) {
    for (let l of labels) {
      if (!posting.has(l)) posting.set(l, new Set())
      posting.get(l)!.add(aid)
    }
  }
  let existing = new Set(
    (await db.findMany(links, {})).map((l) => `${(l as { from_id: string }).from_id}→${(l as { to_id: string }).to_id}`),
  )
  let created = 0
  for (let id of targets) {
    let mine = articleLabels.get(id) ?? new Set<string>()
    let mineOrigins = articleOrigins.get(id) ?? new Map<string, string>()
    let scores = new Map<string, number>()
    let entityHit = new Set<string>()
    for (let label of mine) {
      let entity = (mineOrigins.get(label) ?? 'rss') !== 'rss'
      let sharers = posting.get(label) ?? new Set<string>()
      // Rare tags say more: one on half the articles is worth almost nothing.
      let weight = (entity ? 2 : 1) * Math.log((ids.length + 1) / Math.max(1, sharers.size))
      for (let other of sharers) {
        if (other === id) continue
        scores.set(other, (scores.get(other) ?? 0) + weight)
        if (entity) entityHit.add(other)
      }
    }
    let scored = [...scores.entries()]
      .map(([other, score]) => ({ other, score }))
      .sort((a, b) => b.score - a.score)
    let pool = scored.filter((s) => entityHit.has(s.other))
    let rel = 'relates-to'
    if (pool.length === 0) {
      pool = scored
      rel = 'shares-topic'
    }
    for (let s of pool.slice(0, 6)) {
      let key = `${id}→${s.other}`
      if (existing.has(key)) continue
      await db.create(links, {
        from_id: id,
        to_id: s.other,
        rel,
        note: rel === 'relates-to' ? `score ${s.score.toFixed(1)} shared entities/topics` : `score ${s.score.toFixed(1)} shared topics`,
      })
      existing.add(key)
      created++
    }
  }
  await maybeRefreshGraphCache(db, opts)
  return created
}

export interface SourceStats {
  id: number
  name: string
  homepage: string
  feed_url: string | null
  ingest_mode: string
  active: number
  last_checked_at: number | null
  last_error: string | null
  articleCount: number
}

export async function sourceStats(db: Database): Promise<SourceStats[]> {
  let rows = await db.findMany(sources, { orderBy: ['id', 'desc'] })
  // Theme 6: counts from stats_cache (one GROUP BY at refresh time), not
  // N per-source COUNTs on the read path.
  let counts = await getSourceCounts(db)
  let out: SourceStats[] = []
  for (let r of rows) {
    let s = r as Omit<SourceStats, 'articleCount'>
    out.push({ ...s, articleCount: counts.get(s.id) ?? 0 })
  }
  return out
}
