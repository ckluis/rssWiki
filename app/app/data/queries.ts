import type { Database } from 'remix/data-table'
import { inList } from 'remix/data-table/operators'

import { articleImages, articles, articleTags, claims, links, sources, statsCache, tags } from './schema.ts'
import {
  freshArticlesRaw,
  ftsArticleSearch,
  ftsArticlesForTags,
  ftsBatchArticles,
  ftsBatchTags,
  ftsRecentIds,
  ftsTagIdByLabel,
  ftsTagMatches,
  latestHeadlineForTag,
  tagLatest,
  topTagsOfKinds,
  topTagsLatest,
  topicTopClaims,
} from './analytics.ts'
import { getCooccurTop, getMonthlyHistogram, getTagCounts, maybeRefreshGraphCache } from './graph-cache.ts'
import { canonicalLabel, isJunkItem, normLabel, PARENT_LINKS, topicRelations } from '../utils/derive.ts'
import { domain } from '../domain/index.ts'
import { domainData } from '../domain/data.ts'
import type { TagRow } from '../domain/types.ts'
import { bucketHistogram, composeBrief, rankTopicalClaims, topVoices, versionCompare, versionTimeline } from '../utils/topicDepth.ts'

export interface NewSource {
  name: string
  homepage: string
  feedUrl?: string
  ingestMode: 'page' | 'site' | 'feeds'
}

export async function listSources(db: Database) {
  return db.findMany(sources, { orderBy: ['id', 'desc'] })
}

export async function createSource(db: Database, input: NewSource) {
  return db.create(sources, {
    name: input.name,
    homepage: input.homepage,
    feed_url: input.feedUrl ?? undefined,
    ingest_mode: input.ingestMode,
    created_at: Date.now(),
  })
}

export interface NewArticleSeed {
  id: string
  sourceId?: number | null
  headline: string
  urlCanonical: string
  summary?: string
  topics: Array<{ label: string; relevance: number }>
}

export async function seedArticle(db: Database, input: NewArticleSeed) {
  let now = Date.now()
  await db.create(articles, {
    id: input.id,
    source_id: input.sourceId ?? undefined,
    headline: input.headline,
    url_canonical: input.urlCanonical,
    summary: input.summary ?? undefined,
    fetched_at: now,
    content_hash: `seed-${input.id}`,
  })
  for (let t of input.topics) {
    // db.create returns write metadata, not the row — norm-aware re-read for the id.
    let want = t.label.trim().toLowerCase().replace(/\s+/g, ' ')
    let match: { id: number } | null = null
    for (let r of await db.findMany(tags, {})) {
      let tr = r as { id: number; pref_label: string }
      if (tr.pref_label.trim().toLowerCase().replace(/\s+/g, ' ') === want) {
        match = { id: tr.id }
        break
      }
    }
    if (!match) {
      let created = (await db.create(tags, { pref_label: t.label })) as unknown as { insertId: number }
      match = { id: Number(created.insertId) }
    }
    await db.create(articleTags, {
      article_id: input.id,
      tag_id: match.id,
      relevance: Math.round(t.relevance * 100) / 100,
      origin: 'llm',
    })
  }
  // Write path discipline (Theme 6): readers serve materialized aggregates,
  // so every write refreshes them — otherwise tag counts read stale until
  // the TTL lapses.
  await maybeRefreshGraphCache(db)
}

export interface WikiPage {
  limit: number
  offset: number
}

export async function listArticlesWithTags(db: Database, page: WikiPage = { limit: 50, offset: 0 }) {
  let rows = await db.findMany(articles, { orderBy: ['fetched_at', 'desc'], limit: page.limit, offset: page.offset })
  let tagRows = await db.findMany(tags, {})
  let idToLabel = new Map<number, string>()
  for (let t of tagRows) {
    let tr = t as { id: number; pref_label: string }
    idToLabel.set(tr.id, tr.pref_label)
  }
  let sourceRows = await db.findMany(sources, {})
  let sourceById = new Map<number, string>()
  for (let s of sourceRows) {
    let sr = s as { id: number; name: string }
    sourceById.set(sr.id, sr.name)
  }
  let aids = rows.map((a) => (a as { id: string }).id)
  let relsByArticle = new Map<string, Array<{ label: string; relevance: number }>>()
  if (aids.length > 0) {
    let rels = await db.findMany(articleTags, { where: inList('article_id', aids) })
    rels.sort((a, b) => Number((b as { relevance: number }).relevance) - Number((a as { relevance: number }).relevance))
    for (let r of rels) {
      let rr = r as { article_id: string; tag_id: number; relevance: string | number }
      let label = idToLabel.get(rr.tag_id)
      if (!label) continue
      if (!relsByArticle.has(rr.article_id)) relsByArticle.set(rr.article_id, [])
      relsByArticle.get(rr.article_id)!.push({ label, relevance: Number(rr.relevance) })
    }
  }
  return rows.map((a) => {
    let ar = a as { id: string; headline: string; summary: string | null; url_canonical: string; source_id: number | null; published_at: number | null }
    return {
      // biome-ignore lint: TableRow access
      article: { ...ar, sourceName: (ar.source_id != null ? sourceById.get(ar.source_id) : undefined) ?? null },
      tags: relsByArticle.get(ar.id) ?? [],
    }
  })
}

export async function topTagsForArticle(db: Database, articleId: string) {
  let rels = await db.findMany(articleTags, { where: { article_id: articleId }, orderBy: ['relevance', 'desc'] })
  let out: Array<{ label: string; relevance: number }> = []
  for (let r of rels) {
    let rr = r as { tag_id: number; relevance: string | number }
    let tag = await db.findOne(tags, { where: { id: rr.tag_id } })
    if (tag) out.push({ label: (tag as { pref_label: string }).pref_label, relevance: Number(rr.relevance) })
  }
  return out
}

export async function getArticle(db: Database, id: string) {
  let article = await db.findOne(articles, { where: { id } })
  if (!article) return null
  let a = article as {
    id: string
    headline: string
    summary: string | null
    body_text: string | null
    url_canonical: string
    cover_image: string | null
    published_at: number | null
    fetched_at: number
    fetch_status: string
    source_id: number | null
  }
  let sourceName: string | null = null
  if (a.source_id) {
    let s = await db.findOne(sources, { where: { id: a.source_id } })
    if (s) sourceName = (s as { name: string }).name
  }
  let linkRows = await db.findMany(links, { where: { from_id: a.id } })
  let related: Array<{ id: string; headline: string; rel: string }> = []
  for (let l of linkRows) {
    let lr = l as { to_id: string; rel: string }
    let target = await db.findOne(articles, { where: { id: lr.to_id } })
    if (target) related.push({ id: lr.to_id, headline: (target as { headline: string }).headline, rel: lr.rel })
  }
  return {
    article: a,
    sourceName,
    tags: await topTagsForArticle(db, a.id),
    claims: await db.findMany(claims, { where: { article_id: a.id } }),
    links: linkRows,
    related,
    // Theme 5: cover + in-body images (hotlinked URLs; null/[] for older rows).
    coverImage: a.cover_image ?? null,
    images: (
      await db.findMany(articleImages, { where: { article_id: a.id }, orderBy: ['position', 'asc'] })
    ).map((r) => {
      let ir = r as { url: string; alt: string | null }
      return { url: ir.url, alt: ir.alt }
    }),
  }
}

export interface TopicPage {
  label: string
  kind: string
  definition: string | null
  definitionSource: 'curated' | 'llm' | 'auto'
  broader: string[]
  narrower: Array<{ label: string; count: number }>
  similar: Array<{ label: string; overlap: number }>
  articleCount: number
  filteredCount: number
  // Theme 7: echo of the active `with` filters (raw request strings) so the
  // page can render removable chips and name them in the empty state.
  withFilters: string[]
  items: Array<{ id: string; headline: string; summary: string | null; relevance: number; fetchedAt: number; publishedAt: number | null; tags: Array<{ label: string; relevance: number }> }>
  relatedTags: Array<{ label: string; overlap: number }>
  // Theme 4 computed depth: all derived from data already loaded or via
  // one bounded raw query — no LLM, no refetch.
  topClaims: Array<{ text: string; stance: string; importance: number; articleId: string; headline: string }>
  histogram: Array<{ key: string; label: string; count: number }>
  voices: Array<{ name: string; count: number }>
  timeline: Array<{ label: string; count: number }>
  // Entity intelligence: composed brief, member roster (models first,
  // newest first), article breakout groups, latest strip.
  brief: string
  roster: Array<{ label: string; kind: string; count: number; latestAt: number | null }>
  // How the roster is ordered, shown beside its title.
  rosterNote: string
  groups: Array<{ label: string; count: number; latestAt: number | null; items: Array<{ id: string; headline: string; tags: Array<{ label: string; relevance: number }> }> }>
  latest: Array<{ id: string; headline: string; publishedAt: number | null; tags: Array<{ label: string; relevance: number }> }>
  // Extra data from the active domain, rendered by its TopicPanel.
  domainInfo: unknown
}

function autoDefinition(kind: string, label: string, count: number, narrower: string[], coTopics: string[]): string {
  let articles = count === 1 ? '1 article' : `${count} articles`
  let head = domain.kinds.describe[kind]?.(label, articles) ?? (kind === 'topic' ? `${label} is a recurring theme across ${articles}` : `${label} appears in ${articles}`)
  let versions = narrower.length > 0 ? ` (includes: ${narrower.slice(0, 4).join(', ')})` : ''
  let alongside = coTopics.length > 0 ? ` Most often covered alongside ${coTopics.slice(0, 3).join(', ')}.` : ''
  return `${head}${versions}.${alongside}`
}

export interface TopicFilter {
  q?: string
  // Theme 7: repeated ?with= params arrive as string[] and mean AND
  // (articles tagged with ALL listed tags). A single string keeps the
  // pre-Theme-7 single-?with= behavior unchanged.
  with?: string | string[]
  sort?: 'relevance' | 'newest'
  // Coverage histogram window (shareable ?range=3/6/12, default 12).
  range?: CoverageRange
}

export async function getTopic(db: Database, label: string, filter: TopicFilter = {}): Promise<TopicPage | null> {
  let allTagRows = await db.findMany(tags, {})
  let tag = allTagRows.find((t) => normLabel((t as { pref_label: string }).pref_label) === normLabel(label))
  // Alias-aware lookup, so short forms resolve. An exact match wins; the alias
  // is only a fallback and never changes which tag owns the articles.
  if (!tag) {
    let canon = normLabel(canonicalLabel(label))
    if (canon !== normLabel(label)) {
      tag = allTagRows.find((t) => normLabel((t as { pref_label: string }).pref_label) === canon)
    }
  }
  if (!tag) return null
  let tr = tag as { id: number; pref_label: string; kind: string; definition: string | null; definition_source: string }
  // Names seen in a single article are too weak to be shown as sub-topics.
  let tagCounts = await getTagCounts(db)
  let allLabels = (allTagRows as unknown as TagRow[])
    .filter((t) => t.kind !== 'other' || (tagCounts.get(t.id) ?? 0) >= 2)
    .map((t) => t.pref_label)
  let rel = topicRelations(tr.pref_label, allLabels)
  // Merge explicit parent links both directions.
  let explicitBroader = PARENT_LINKS[tr.pref_label] ?? []
  let explicitNarrower = allLabels.filter((l) => (PARENT_LINKS[l] ?? []).includes(tr.pref_label))
  let broader = [...new Set([...explicitBroader, ...rel.broader])].sort()
  let narrowerLabels = [...new Set([...explicitNarrower, ...rel.narrower])]
  let tagId = tr.id
  // Bulk load (scale-safe): one SELECTIVE indexed lookup for this topic's
  // own assignments — never a full article_tags scan. Graph-wide aggregates
  // (per-tag counts, co-occurrence) come from stats_cache (Theme 6).
  let ownRels = await db.findMany(articleTags, { where: { tag_id: tagId } })
  ownRels.sort((a, b) => Number((b as { relevance: number }).relevance) - Number((a as { relevance: number }).relevance))
  let articleIds = [...new Set(ownRels.map((r) => (r as { article_id: string }).article_id))]
  let articleById = new Map<string, { id: string; headline: string; summary: string | null; fetched_at: number; published_at: number | null; source_id: number | null }>()
  for (let chunk of chunked(articleIds, 400)) {
    for (let a of await db.findMany(articles, { where: inList('id', chunk) })) {
      let ar = a as { id: string; headline: string; summary: string | null; fetched_at: number; published_at: number | null; source_id: number | null }
      articleById.set(ar.id, ar)
    }
  }
  let relByArticle = new Map<string, number>()
  for (let r of ownRels) relByArticle.set((r as { article_id: string }).article_id, Number((r as { relevance: number }).relevance))
  // Co-occurrence + per-tag article counts from stats_cache (Theme 6) —
  // no per-request aggregation. tagCounts covers every tag; neighbors are
  // this topic's cached top-40 co-occurring tags.
  let neighbors = (await getCooccurTop(db)).byTag[String(tagId)] ?? []
  let cooccur = new Map<number, number>(neighbors)
  let idToLabel = new Map<number, string>()
  for (let t of allTagRows) idToLabel.set((t as { id: number }).id, (t as { pref_label: string }).pref_label)
  let items: TopicPage['items'] = []
  for (let aid of articleIds) {
    let ar = articleById.get(aid)
    if (!ar) continue
    items.push({
      id: ar.id,
      headline: ar.headline,
      summary: ar.summary,
      relevance: relByArticle.get(aid) ?? 0,
      fetchedAt: ar.fetched_at,
      publishedAt: ar.published_at,
      tags: [],
    })
  }
  // In-topic filtering: text query over headline/summary, co-topic constraint(s).
  let fq = (filter.q ?? '').trim().toLowerCase()
  if (fq) {
    items = items.filter(
      (i) => i.headline.toLowerCase().includes(fq) || (i.summary ?? '').toLowerCase().includes(fq),
    )
  }
  // Theme 7 compound filters: each `with` tag contributes a selective
  // indexed lookup (where: { tag_id }) — one per filter, never a full
  // article_tags scan — and the page keeps the INTERSECTION (AND).
  let withList = (Array.isArray(filter.with) ? filter.with : filter.with ? [filter.with] : [])
    .map((w) => w.trim())
    .filter((w) => w.length > 0)
  if (withList.length > 0) {
    let ownIds = new Set(items.map((i) => i.id))
    let keep: Set<string> | null = null
    for (let withLabel of withList) {
      let want = normLabel(withLabel)
      let withIds = new Set<number>()
      for (let t of allTagRows) {
        let tr = t as { id: number; pref_label: string }
        if (normLabel(tr.pref_label) === want) withIds.add(tr.id)
      }
      let have = new Set<string>()
      for (let withId of withIds) {
        for (let r of await db.findMany(articleTags, { where: { tag_id: withId } })) {
          let aid = (r as { article_id: string }).article_id
          if (ownIds.has(aid)) have.add(aid)
        }
      }
      // Unknown tag → empty contribution → intersection is empty.
      if (keep === null) {
        keep = have
      } else {
        let next = new Set<string>()
        for (let id of keep) if (have.has(id)) next.add(id)
        keep = next
      }
      if (keep.size === 0) break
    }
    items = items.filter((i) => keep!.has(i.id))
  }
  if (filter.sort === 'newest') {
    items.sort((a, b) => (b.publishedAt ?? b.fetchedAt) - (a.publishedAt ?? a.fetchedAt))
  } else {
    items.sort((a, b) => b.relevance - a.relevance)
  }
  let relatedTags: TopicPage['relatedTags'] = []
  for (let [oid, overlap] of [...cooccur.entries()].sort((x, y) => y[1] - x[1]).slice(0, 10)) {
    let label = idToLabel.get(oid)
    if (label) relatedTags.push({ label, overlap })
  }
  // Narrower with coverage counts, version-aware order.
  let narrower = narrowerLabels
    .map((label) => {
      let tid = allTagRows.find((t) => (t as { pref_label: string }).pref_label === label) as { id: number } | undefined
      return { label, count: tid ? (tagCounts.get(tid.id) ?? 0) : 0 }
    })
    .sort(versionCompare)
    .slice(0, 16)
  // Similar concepts: Jaccard overlap of article sets (excludes hierarchy).
  let hierSet = new Set([tr.pref_label, ...broader, ...narrowerLabels])
  let similar = [...cooccur.entries()]
    .map(([oid, overlap]) => {
      let label = idToLabel.get(oid)
      if (!label || hierSet.has(label)) return null
      let countB = tagCounts.get(oid) ?? 0
      let jaccard = overlap / Math.max(1, articleIds.length + countB - overlap)
      return { label, overlap, jaccard }
    })
    .filter((s): s is { label: string; overlap: number; jaccard: number } => s !== null)
    .sort((a, b) => b.jaccard - a.jaccard)
    .slice(0, 6)
    .map(({ label, overlap }) => ({ label, overlap }))
  // --- Theme 4 computed depth (all from SQLite, no LLM) ---
  // Theme 7 decision: depth sections (topClaims, histogram, voices,
  // timeline) always describe the WHOLE topic, not the filtered item set.
  // Rationale: they are topic-level context ("what is the coverage
  // like"), stable under filtering, and the cached co-occurrence data they
  // build on is topic-scoped. Only `items`/`filteredCount` reflect `q`+`with`.
  // Top claims: one bounded raw join; chunked ORM scan fallback (:memory:).
  let claimPool: Array<{ text: string; stance: string; importance: number; article_id: string }> = []
  let raw = topicTopClaims(tagId, 120)
  if (raw) {
    claimPool = raw
  } else {
    for (let chunk of chunked(articleIds, 400)) {
      if (claimPool.length >= 300) break
      for (let r of await db.findMany(claims, { where: inList('article_id', chunk) })) {
        let c = r as { text: string; stance: string; importance: string | number | null; article_id: string }
        claimPool.push({ text: c.text, stance: c.stance, importance: Number(c.importance ?? 0.5), article_id: c.article_id })
      }
    }
  }
  let topClaims = rankTopicalClaims(
    claimPool.map((c) => ({
      text: c.text,
      stance: c.stance,
      importance: c.importance,
      articleId: c.article_id,
      headline: articleById.get(c.article_id)?.headline ?? c.article_id,
    })),
    // Topic terms: own label + member models + top co-topics. Claims that
    // name the topic outrank generic press-release boilerplate.
    [tr.pref_label, ...narrowerLabels, ...relatedTags.slice(0, 6).map((r) => r.label)],
  )
  // Histogram over ALL topic articles (not the capped 50 items).
  let stamps: number[] = []
  let voiceIds: Array<number | null> = []
  for (let aid of articleIds) {
    let ar = articleById.get(aid)
    if (!ar) continue
    stamps.push(ar.published_at ?? ar.fetched_at)
    voiceIds.push(ar.source_id)
  }
  let histogram = bucketHistogram(stamps, Date.now(), filter.range ?? 12)
  // Key voices: source names for the topic's articles (sources ≈ 40 rows).
  let sourceById = new Map<number, string>()
  for (let s of await db.findMany(sources, {})) {
    let sr = s as { id: number; name: string }
    sourceById.set(sr.id, sr.name)
  }
  let voices = topVoices(voiceIds.map((id) => (id == null ? null : (sourceById.get(id) ?? 'unknown'))))
  // Version timeline: hierarchy versions, else top co-occurring versions.
  let coVersions: Array<{ label: string; count: number }> = []
  for (let [oid, overlap] of cooccur.entries()) {
    let label = idToLabel.get(oid)
    if (label && !hierSet.has(label)) coVersions.push({ label, count: overlap })
  }
  coVersions.sort((a, b) => b.count - a.count)
  let timeline = versionTimeline(narrower, coVersions)
  // --- Entity intelligence: roster, groups, latest, brief ---
  // Member roster: hierarchy children with kind + coverage + latest
  // activity (one GROUP BY). Members sort newest-first so the
  // latest work leads; everything else sorts by coverage.
  let labelToId = new Map<string, number>()
  let idToKind = new Map<number, string>()
  for (let t of allTagRows) {
    let tr2 = t as { id: number; pref_label: string; kind: string }
    labelToId.set(tr2.pref_label, tr2.id)
    idToKind.set(tr2.id, tr2.kind)
  }
  let memberIds = narrowerLabels.map((l) => labelToId.get(l)).filter((id): id is number => id !== undefined)
  let latestByTag = tagLatest(memberIds) ?? new Map<number, number>()
  let isMember = (kind: string) => domain.kinds.members.includes(kind)
  let roster = narrowerLabels
    .map((label) => {
      let id = labelToId.get(label)
      return { label, kind: id !== undefined ? (idToKind.get(id) ?? 'topic') : 'topic', count: id !== undefined ? (tagCounts.get(id) ?? 0) : 0, latestAt: id !== undefined ? (latestByTag.get(id) ?? null) : null }
    })
    .sort((a, b) => {
      let am = isMember(a.kind) ? 0 : 1
      let bm = isMember(b.kind) ? 0 : 1
      if (am !== bm) return am - bm
      if (am === 0) return (b.latestAt ?? 0) - (a.latestAt ?? 0) || b.count - a.count
      return b.count - a.count
    })
    .slice(0, 12)
  // An owner with no members in the hierarchy may get some from the domain.
  let rosterNote = 'newest first'
  if (roster.length === 0 && domain.kinds.owners.includes(tr.kind)) {
    let fallback = domainData.fallbackRoster?.(tr) ?? null
    if (fallback && fallback.ids.length > 0) {
      let latest = tagLatest(fallback.ids) ?? new Map<number, number>()
      roster = fallback.ids.slice(0, 12).map((id) => ({
        label: idToLabel.get(id) ?? String(id),
        kind: idToKind.get(id) ?? 'topic',
        count: tagCounts.get(id) ?? 0,
        latestAt: latest.get(id) ?? null,
      }))
      rosterNote = fallback.note
    }
  }
  // Breakout groups: members first, else top co-occurring topics.
  // ONE selective lookup, grouped in JS — never a full scan.
  let groupKeys: Array<{ id: number; label: string }> = roster
    .filter((r) => isMember(r.kind))
    .slice(0, 6)
    .map((r) => ({ id: labelToId.get(r.label)!, label: r.label }))
    .filter((g) => g.id !== undefined)
  if (groupKeys.length === 0) {
    for (let r of relatedTags.slice(0, 4)) {
      let id = labelToId.get(r.label)
      if (id !== undefined) groupKeys.push({ id, label: r.label })
    }
  }
  let topicSet = new Set(articleIds)
  let groupArticles = new Map<number, string[]>()
  if (groupKeys.length > 0) {
    for (let r of await db.findMany(articleTags, { where: inList('tag_id', groupKeys.map((g) => g.id)) })) {
      let rr = r as { article_id: string; tag_id: number }
      if (!topicSet.has(rr.article_id)) continue
      if (!groupArticles.has(rr.tag_id)) groupArticles.set(rr.tag_id, [])
      groupArticles.get(rr.tag_id)!.push(rr.article_id)
    }
  }
  let groups = groupKeys
    .map((g) => {
      let aids = [...new Set(groupArticles.get(g.id) ?? [])]
      let dated = aids.map((aid) => {
        let ar = articleById.get(aid)
        return { aid, at: ar ? (ar.published_at ?? ar.fetched_at) : 0 }
      })
      let latestAt = dated.length > 0 ? Math.max(...dated.map((d) => d.at)) : null
      let top = aids
        .sort((x, y) => (relByArticle.get(y) ?? 0) - (relByArticle.get(x) ?? 0))
        .slice(0, 3)
        .map((aid) => ({ id: aid, headline: articleById.get(aid)?.headline ?? aid, tags: [] as Array<{ label: string; relevance: number }> }))
      return { label: g.label, count: aids.length, latestAt, items: top }
    })
    .filter((g) => g.count > 0)
  // Latest strip: newest topic articles across the FULL set (not the
  // top-50 relevance slice), junk-gated. The brief's featured story adds a
  // relevance floor so it leads with substantive coverage, not HN noise.
  // Stricter than isJunkItem: a showcase headline needs ≥4 words.
  let fullDated = articleIds
    .map((aid) => {
      let ar = articleById.get(aid)
      return { aid, at: ar ? (ar.published_at ?? ar.fetched_at) : 0, rel: relByArticle.get(aid) ?? 0, headline: ar?.headline ?? aid, summary: ar?.summary ?? null }
    })
    .sort((a, b) => b.at - a.at)
  let isShowcase = (e: { headline: string; summary: string | null }) =>
    !isJunkItem(e.headline, e.summary ?? '') && e.headline.trim().split(/\s+/).length >= 4
  let cleanFull = fullDated.filter(isShowcase)
  let pool = cleanFull.length > 0 ? cleanFull : fullDated
  let latest = pool.slice(0, 5).map((e) => {
    let ar = articleById.get(e.aid)
    return { id: e.aid, headline: e.headline, publishedAt: ar?.published_at ?? null, tags: [] as Array<{ label: string; relevance: number }> }
  })
  // Featured story for the brief: newest with a REAL publish date and
  // substantive relevance. Undated items (sitemap backfill surfacing on
  // fetch date) never lead, however new they look.
  let dated = (aid: string) => articleById.get(aid)?.published_at ?? null
  let featured =
    pool.find((e) => dated(e.aid) !== null && e.rel >= 0.75) ??
    pool.find((e) => dated(e.aid) !== null) ??
    pool.find((e) => e.rel >= 0.75) ??
    pool[0] ??
    null
  let newestAt = featured ? (dated(featured.aid) ?? articleById.get(featured.aid)?.fetched_at ?? null) : null
  // Tags for every displayed article: ONE batched lookup over the union of
  // visible ids (page items + group tops + latest strip), grouped in JS.
  let shownItems = items.slice(0, 50)
  let displayIds = [
    ...new Set([
      ...shownItems.map((i) => i.id),
      ...groups.flatMap((g) => g.items.map((a) => a.id)),
      ...latest.map((l) => l.id),
    ]),
  ]
  let tagsByArticle = new Map<string, Array<{ label: string; relevance: number }>>()
  for (let chunk of chunked(displayIds, 400)) {
    if (chunk.length === 0) break
    for (let r of await db.findMany(articleTags, { where: inList('article_id', chunk) })) {
      let rr = r as { article_id: string; tag_id: number; relevance: string | number }
      let label = idToLabel.get(rr.tag_id)
      if (!label) continue
      if (!tagsByArticle.has(rr.article_id)) tagsByArticle.set(rr.article_id, [])
      tagsByArticle.get(rr.article_id)!.push({ label, relevance: Number(rr.relevance) })
    }
  }
  for (let list of tagsByArticle.values()) list.sort((a, b) => b.relevance - a.relevance)
  let topTags = (aid: string) => (tagsByArticle.get(aid) ?? []).slice(0, 4)
  for (let g of groups) for (let a of g.items) a.tags = topTags(a.id)
  for (let l of latest) l.tags = topTags(l.id)
  for (let i of shownItems) i.tags = topTags(i.id)
  let domainInfo =
    (await domainData.topicInfo?.(db, { tag: tr, allTags: allTagRows as unknown as TagRow[], narrowerLabels, tagCounts })) ?? null
  // Brief co-topics skip roster members (they are already listed).
  let rosterNames = new Set(roster.map((r) => r.label))
  let briefCoTopics = relatedTags.map((r) => r.label).filter((l) => !rosterNames.has(l)).slice(0, 3)
  let brief = composeBrief({
    label: tr.pref_label,
    kind: tr.kind,
    articleCount: articleIds.length,
    members: roster.filter((r) => isMember(r.kind)).slice(0, 8).map((r) => ({ label: r.label, count: r.count })),
    latestHeadline: featured?.headline ?? null,
    latestAt: newestAt,
    coTopics: briefCoTopics,
  })
  return {
    label: tr.pref_label,
    kind: tr.kind,
    definition:
      tr.definition ??
      autoDefinition(
        tr.kind,
        tr.pref_label,
        articleIds.length,
        narrower.map((n) => n.label),
        relatedTags.map((r) => r.label),
      ),
    definitionSource: tr.definition ? ((tr.definition_source as 'curated' | 'llm' | 'auto') ?? 'curated') : 'auto',
    broader,
    narrower,
    similar,
    articleCount: articleIds.length,
    filteredCount: items.length,
    withFilters: withList,
    items: shownItems,
    relatedTags,
    topClaims,
    histogram,
    voices,
    timeline,
    brief,
    roster,
    rosterNote,
    groups,
    latest,
    domainInfo,
  }
}

function chunked<T>(arr: T[], size: number): T[][] {
  let out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

// Topic/tag coverage from stats_cache (Theme 6). The raw GROUP BY in
// analytics.ts is only hit on cache miss via write-through inside
// getTagCounts — never a full ORM scan on file-backed DBs.
async function tagCountsMap(db: Database): Promise<Map<number, number>> {
  return getTagCounts(db)
}

export interface TopicCard {
  label: string
  kind: string
  count: number
  definition: string
  latestHeadline: string | null
  latestAt: number | null
}

// Featured topic cards for the index: top tags by coverage with their
// definition and newest story. One GROUP BY + N single-row lookups (N=12).
// Null on :memory: (raw helpers unavailable) — the index falls back to
// chips, which render from allTags alone.
let cardsMemo: { at: number; limit: number; cards: TopicCard[] } | null = null

export async function topicCards(db: Database, limit = 12): Promise<TopicCard[] | null> {
  if (cardsMemo && Date.now() - cardsMemo.at < 60_000 && cardsMemo.limit === limit) return cardsMemo.cards
  let top = topTagsLatest(limit)
  if (!top) return null
  let meta = new Map<number, { label: string; kind: string; definition: string | null }>()
  for (let t of await db.findMany(tags, {})) {
    let tr = t as { id: number; pref_label: string; kind: string; definition: string | null }
    meta.set(tr.id, { label: tr.pref_label, kind: tr.kind, definition: tr.definition })
  }
  let cards = top
    .map((r): TopicCard | null => {
      let m = meta.get(r.tag_id)
      if (!m) return null
      let latest = latestHeadlineForTag(r.tag_id)
      return {
        label: m.label,
        kind: m.kind,
        count: Number(r.count),
        definition: m.definition ?? `${m.label} appears in ${Number(r.count).toLocaleString()} articles.`,
        latestHeadline: latest?.headline ?? null,
        latestAt: latest?.at ?? Number(r.latest),
      }
    })
    .filter((c): c is TopicCard => c !== null)
  cardsMemo = { at: Date.now(), limit, cards }
  return cards
}

export async function allTags(db: Database): Promise<Array<{ label: string; count: number; kind: string }>> {
  let rows = await db.findMany(tags, {})
  let counts = await tagCountsMap(db)
  let out: Array<{ label: string; count: number; kind: string }> = []
  for (let t of rows) {
    let tr = t as { id: number; pref_label: string; kind: string }
    let count = counts.get(tr.id) ?? 0
    // A mined name becomes a listed topic once a second article mentions it.
    if (tr.kind === 'other' && count < 2) continue
    out.push({ label: tr.pref_label, count, kind: tr.kind })
  }
  return out.sort((a, b) => b.count - a.count)
}

export interface TopicHit {
  label: string
  kind: string
  count: number
  score: number
}

// Topic search: prefix beats substring; coverage boosts. Empty query → top topics.
export async function searchTopics(db: Database, query: string): Promise<TopicHit[]> {
  let q = query.trim().toLowerCase()
  let rows = await db.findMany(tags, {})
  let counts = await tagCountsMap(db)
  let hits: TopicHit[] = []
  for (let r of rows) {
    let t = r as { id: number; pref_label: string; kind: string }
    let label = t.pref_label.toLowerCase()
    let match = !q || label.startsWith(q) || label.includes(q)
    if (!match) continue
    let count = counts.get(t.id) ?? 0
    if (q && count === 0) continue
    let base = !q ? 0.5 : label.startsWith(q) ? 1 : 0.7
    hits.push({
      label: t.pref_label,
      kind: t.kind,
      count,
      score: Math.round(base * (0.5 + 0.5 * Math.min(1, count / 10)) * 100) / 100,
    })
  }
  return hits.sort((a, b) => b.score - a.score || b.count - a.count).slice(0, q ? 10 : 8)
}

export interface SearchHit {
  id: string
  headline: string
  summary: string | null
  tags: Array<{ label: string; relevance: number }>
  score: number
  sourceName: string | null
  domain: string | null
  publishedAt: number | null
}

function domainOf(url: string | null): string | null {
  if (!url) return null
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return null
  }
}

// Cap for cmd+k + search page: facets group over this capped set.
export const SEARCH_RESULT_CAP = 25

// LIKE-based search blended with topical relevance. No vectors yet —
// sqlite-vec re-rank lands once the corpus outgrows index-first search.
export async function searchArticles(
  db: Database,
  query: string,
  tag?: string,
  from?: string,
): Promise<SearchHit[]> {
  // Fast path: FTS5 + batched raw SQL (3 queries, no N+1). Null when the
  // DB isn't file-backed (:memory: tests) → ORM LIKE-scan fallback below.
  let fast = searchArticlesFts(query, tag, from)
  if (fast) return fast
  return searchArticlesOrm(db, query, tag, from)
}

// FTS5 + BM25 blended with topical relevance. Returns null when the fast
// path is unavailable so the caller falls back to the ORM scan.
function searchArticlesFts(query: string, tag?: string, from?: string): SearchHit[] | null {
  let q = query.trim().toLowerCase()
  let fromQ = (from ?? '').trim().toLowerCase()
  let tagQ = (tag ?? '').trim().toLowerCase()
  let rankById = new Map<string, number>()
  let candidateIds: string[]
  if (q) {
    let fts = ftsArticleSearch(q, 60)
    if (fts === null) return null
    let tagRows = ftsTagMatches(q)
    if (tagRows === null) return null
    let tagIds = tagRows.map((t) => Number(t.tag_id))
    let tagArticleIds = ftsArticlesForTags(tagIds, 60)
    if (tagArticleIds === null) return null
    let seen = new Set<string>()
    candidateIds = []
    for (let h of fts) {
      rankById.set(h.id, h.rank)
      if (!seen.has(h.id)) {
        seen.add(h.id)
        candidateIds.push(h.id)
      }
    }
    for (let id of tagArticleIds) {
      if (!seen.has(id)) {
        seen.add(id)
        candidateIds.push(id)
      }
    }
    candidateIds = candidateIds.slice(0, 80)
  } else if (tagQ) {
    let tagId = ftsTagIdByLabel(tagQ)
    if (tagId === null) {
      // Unknown tag, or no file-backed DB. Unknown tag → empty result;
      // detect which by re-checking: LIKE scan for the label.
      let like = ftsTagMatches(tagQ)
      if (like === null) return null
      return []
    }
    let ids = ftsArticlesForTags([tagId], 200)
    if (ids === null) return null
    candidateIds = ids
  } else {
    let ids = ftsRecentIds(200)
    if (ids === null) return null
    candidateIds = ids
  }
  if (candidateIds.length === 0) return []
  let rows = ftsBatchArticles(candidateIds)
  let tagsByArticle = ftsBatchTags(candidateIds)
  if (!rows || !tagsByArticle) return null
  // Normalize BM25 ranks (lower = better) to 0..1; tag-only recall gets mid weight.
  let ranks = [...rankById.values()]
  let min = ranks.length > 0 ? Math.min(...ranks) : 0
  let max = ranks.length > 0 ? Math.max(...ranks) : 0
  let span = max - min
  let hits: SearchHit[] = []
  for (let id of candidateIds) {
    let a = rows.get(id)
    if (!a) continue
    let relTags = (tagsByArticle.get(id) ?? []).map((t) => ({ label: t.label, relevance: t.relevance }))
    if (tagQ && !relTags.some((t) => t.label.toLowerCase() === tagQ)) continue
    if (fromQ) {
      let hay = `${a.source_name ?? ''} ${a.source_homepage ?? ''} ${a.url_canonical}`.toLowerCase()
      if (!hay.includes(fromQ)) continue
    }
    if (q) {
      let inHeadline = a.headline.toLowerCase().includes(q)
      let inSummary = (a.summary ?? '').toLowerCase().includes(q)
      let tagMatch = relTags.some((t) => t.label.toLowerCase().includes(q))
      if (!inHeadline && !inSummary && !tagMatch && rankById.has(id)) {
        // FTS prefix matched (e.g. stem) but no substring — still recall.
      } else if (!inHeadline && !inSummary && !tagMatch) {
        continue
      }
    }
    let topical = relTags.length > 0 ? Math.max(...relTags.map((t) => t.relevance)) : 0.3
    let rank = rankById.get(id)
    let fts = rank === undefined ? 0.45 : span > 0 ? 1 - (rank - min) / span : 1
    let inHeadline = q ? a.headline.toLowerCase().includes(q) : true
    let exact = q && a.headline.toLowerCase().includes(q) ? 0.2 : 0
    let ageDays = (Date.now() - a.fetched_at) / 86_400_000
    let recency = Math.max(0, 1 - ageDays / 90)
    hits.push({
      id: a.id,
      headline: a.headline,
      summary: a.summary,
      tags: relTags.slice(0, 4),
      score: Math.round((0.4 * topical + 0.3 * fts + 0.15 * (inHeadline ? 1 : 0.4) + 0.15 * recency + exact) * 100) / 100,
      sourceName: a.source_name,
      domain: domainOf(a.url_canonical),
      publishedAt: a.published_at,
    })
  }
  return hits.sort((x, y) => y.score - x.score).slice(0, SEARCH_RESULT_CAP)
}

async function searchArticlesOrm(db: Database, query: string, tag?: string, from?: string): Promise<SearchHit[]> {
  let q = query.trim().toLowerCase()
  let fromQ = (from ?? '').trim().toLowerCase()
  let all = await db.findMany(articles, { orderBy: ['fetched_at', 'desc'] })
  let hits: SearchHit[] = []
  for (let row of all) {
    let a = row as {
      id: string
      headline: string
      summary: string | null
      fetched_at: number
      published_at: number | null
      url_canonical: string
      source_id: number | null
    }
    let articleTags = await topTagsForArticle(db, a.id)
    if (tag && !articleTags.some((t) => t.label.toLowerCase() === tag.toLowerCase())) continue
    let sourceName: string | null = null
    let homepage: string | null = null
    if (a.source_id) {
      let s = await db.findOne(sources, { where: { id: a.source_id } })
      if (s) {
        sourceName = (s as { name: string }).name
        homepage = (s as { homepage: string }).homepage
      }
    }
    if (fromQ) {
      let hay = `${sourceName ?? ''} ${homepage ?? ''} ${a.url_canonical}`.toLowerCase()
      if (!hay.includes(fromQ)) continue
    }
    let inHeadline = q ? a.headline.toLowerCase().includes(q) : true
    let inSummary = q ? (a.summary ?? '').toLowerCase().includes(q) : true
    let tagMatch = q ? articleTags.some((t) => t.label.toLowerCase().includes(q)) : true
    if (q && !inHeadline && !inSummary && !tagMatch) continue
    let topical = articleTags.length > 0 ? Math.max(...articleTags.map((t) => t.relevance)) : 0.3
    let exact = q && a.headline.toLowerCase().includes(q) ? 0.2 : 0
    let ageDays = (Date.now() - a.fetched_at) / 86_400_000
    let recency = Math.max(0, 1 - ageDays / 90)
    hits.push({
      id: a.id,
      headline: a.headline,
      summary: a.summary,
      tags: articleTags.slice(0, 4),
      score: Math.round((0.5 * topical + 0.25 * (inHeadline ? 1 : 0.4) + 0.15 * recency + exact) * 100) / 100,
      sourceName,
      domain: domainOf(a.url_canonical),
      publishedAt: a.published_at,
    })
  }
  return hits.sort((x, y) => y.score - x.score).slice(0, SEARCH_RESULT_CAP)
}

export interface SearchFacets {
  sources: Array<{ name: string; count: number }>
  topics: Array<{ label: string; count: number }>
}

export async function searchFacets(db: Database, hits: SearchHit[]): Promise<SearchFacets> {
  let sources = new Map<string, number>()
  let topics = new Map<string, number>()
  for (let h of hits) {
    let key = h.sourceName ?? h.domain ?? 'unknown'
    sources.set(key, (sources.get(key) ?? 0) + 1)
    for (let t of h.tags) topics.set(t.label, (topics.get(t.label) ?? 0) + 1)
  }
  let byCount = (a: [string, number], b: [string, number]) => b[1] - a[1]
  return {
    sources: [...sources.entries()].sort(byCount).slice(0, 12).map(([name, count]) => ({ name, count })),
    topics: [...topics.entries()].sort(byCount).slice(0, 16).map(([label, count]) => ({ label, count })),
  }
}

// --- homepage dashboard: everything computed, nothing hardcoded ---

export interface HomeStats {
  articles: number
  topics: number
  claims: number
  links: number
  sources: number
  fetchOk: number
  fetchBlocked: number
  featured: Array<{ text: string; stance: string; articleId: string; headline: string }>
  // Dashboard depth: fresh ingest (48h), most active members,
  // site-wide 12-month volume, featured topic cards.
  fresh: Array<{ id: string; headline: string; fetchedAt: number; tags: Array<{ label: string; relevance: number }> }>
  members: Array<{ label: string; count: number; latestAt: number; latestHeadline: string | null }>
  siteHistogram: Array<{ month: string; count: number }>
  featuredTopics: TopicCard[]
}

const HOME_STATS_TTL_MS = 60_000

// Coverage range toggle (home + topic histograms): shareable ?range= param,
// server-rendered. Only 3/6/12 are valid; anything else falls back to 12.
export type CoverageRange = 3 | 6 | 12

export function parseCoverageRange(raw: string | null | undefined): CoverageRange {
  if (raw === '3') return 3
  if (raw === '6') return 6
  return 12
}

function homeCacheKey(range: CoverageRange): string {
  return range === 12 ? 'home-v3' : `home-v3:${range}`
}

let homeMemo: { at: number; range: CoverageRange; stats: HomeStats } | null = null

export function clearHomeMemo(): void {
  homeMemo = null
}

export async function homeStats(db: Database, opts: { force?: boolean; range?: CoverageRange } = {}): Promise<HomeStats> {
  let range: CoverageRange = opts.range ?? 12
  let cacheKey = homeCacheKey(range)
  if (!opts.force && homeMemo && homeMemo.range === range && Date.now() - homeMemo.at < HOME_STATS_TTL_MS) return homeMemo.stats
  if (!opts.force) {
    try {
      let cached = await db.findOne(statsCache, { where: { key: cacheKey } })
      if (cached) {
        let cr = cached as { value: string; updated_at: number }
        if (Date.now() - cr.updated_at < HOME_STATS_TTL_MS) {
          let stats = JSON.parse(cr.value) as HomeStats
          homeMemo = { at: Date.now(), range, stats }
          return stats
        }
      }
    } catch {
      // stats_cache missing pre-migration — compute directly.
    }
  }
  let stats = await computeHomeStats(db, range)
  homeMemo = { at: Date.now(), range, stats }
  try {
    let existing = await db.findOne(statsCache, { where: { key: cacheKey } })
    if (existing) {
      await db.query(statsCache).where({ key: cacheKey }).update({ value: JSON.stringify(stats), updated_at: Date.now() })
    } else {
      await db.create(statsCache, { key: cacheKey, value: JSON.stringify(stats), updated_at: Date.now() })
    }
  } catch {
    // Cache write is best-effort; the page still renders.
  }
  return stats
}

async function computeHomeStats(db: Database, range: CoverageRange = 12): Promise<HomeStats> {
  let [articleCount, claimCount, linkCount, sourceCount, fetchOk, fetchBlocked, tagRows, claimRows] =
    await Promise.all([
      db.count(articles),
      db.count(claims),
      db.count(links),
      db.count(sources),
      db.count(articles, { where: { fetch_status: 'ok' } }),
      db.count(articles, { where: { fetch_status: 'blocked' } }),
      allTags(db),
      db.findMany(claims, { orderBy: ['importance', 'desc'], limit: 100 }),
    ])
  let featured: HomeStats['featured'] = []
  let seenClaim = new Set<string>()
  for (let r of claimRows.filter((c) => (c as { stance: string }).stance === 'fact')) {
    if (featured.length >= 3) break
    let c = r as { text: string; stance: string; article_id: string }
    let key = c.text.toLowerCase().slice(0, 60)
    if (seenClaim.has(key)) continue
    seenClaim.add(key)
    let a = await db.findOne(articles, { where: { id: c.article_id } })
    if (!a) continue
    featured.push({ text: c.text, stance: c.stance, articleId: c.article_id, headline: (a as { headline: string }).headline })
  }
  // Fresh: ingested in the last 48h (light raw SELECT, else ORM scan).
  // Junk-gated like topic latest strips; falls back to newest overall.
  let freshRows = freshArticlesRaw(Date.now() - 48 * 3_600_000, 8)
  if (!freshRows) {
    freshRows = (
      await db.findMany(articles, { orderBy: ['fetched_at', 'desc'], limit: 30 })
    )
      .map((r) => {
        let a = r as { id: string; headline: string; fetched_at: number; published_at: number | null }
        return { id: a.id, headline: a.headline, fetched_at: a.fetched_at, published_at: a.published_at }
      })
      .filter((a) => a.fetched_at > Date.now() - 48 * 3_600_000)
      .slice(0, 8)
  }
  let freshClean = freshRows.filter((a) => !isJunkItem(a.headline, '') && a.headline.trim().split(/\s+/).length >= 4)
  let freshPick = (freshClean.length > 0 ? freshClean : freshRows).slice(0, 8)
  let freshTags = ftsBatchTags(freshPick.map((a) => a.id))
  let fresh: HomeStats['fresh'] = []
  for (let a of freshPick) {
    let tags = freshTags?.get(a.id)?.slice(0, 3).map((t) => ({ label: t.label, relevance: t.relevance })) ?? []
    if (tags.length === 0) tags = (await topTagsForArticle(db, a.id)).slice(0, 3)
    fresh.push({ id: a.id, headline: a.headline, fetchedAt: a.fetched_at, tags })
  }
  // Members by latest activity (one GROUP BY); headlines per row.
  let members: HomeStats['members'] = (domain.site.members ? (topTagsOfKinds(domain.kinds.members, 8) ?? []) : []).map((m) => ({
    label: String(m.label),
    count: Number(m.count),
    latestAt: Number(m.latest),
    latestHeadline: latestHeadlineForTag(Number(m.tag_id))?.headline ?? null,
  }))
  let siteHistogram = (await getMonthlyHistogram(db)).slice(-range)
  let featuredTopics = (await topicCards(db, 6)) ?? []
  return {
    articles: articleCount,
    topics: tagRows.length,
    claims: claimCount,
    links: linkCount,
    sources: sourceCount,
    fetchOk,
    fetchBlocked,
    featured,
    fresh,
    members,
    siteHistogram,
    featuredTopics,
  }
}
