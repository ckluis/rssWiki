import { DatabaseSync } from 'node:sqlite'

// Fast analytics reads that the data-table ORM can't express (no aggregate
// SELECT): single GROUP BY queries over a dedicated read-only handle.
// Falls back to null when the DB isn't a file (e.g. :memory: tests) —
// callers then use a single ORM scan counted in JS. Never throws.
let handle: DatabaseSync | null = null
let handleFor: string | null = null

export function rawHandle(): DatabaseSync | null {
  let filename = process.env.RSSWIKI_DB ?? './db/rsswiki.db'
  if (filename === ':memory:') return null
  if (handle && handleFor === filename) return handle
  try {
    handle = new DatabaseSync(filename, { readOnly: true })
    handleFor = filename
    return handle
  } catch {
    return null
  }
}

// tag_id → article count, one GROUP BY. Null when no file-backed DB.
export function tagArticleCounts(): Map<number, number> | null {
  let db = rawHandle()
  if (!db) return null
  try {
    let rows = db.prepare('select tag_id, count(*) as c from article_tags group by tag_id').all() as Array<{
      tag_id: number
      c: number
    }>
    return new Map(rows.map((r) => [Number(r.tag_id), Number(r.c)]))
  } catch {
    return null
  }
}

/** Tag id for a normalized label. Undefined when there is no file-backed DB. */
export function tagIdByNorm(norm: string): number | null | undefined {
  let db = rawHandle()
  if (!db) return undefined
  try {
    let row = db.prepare('select id from tags where lower(trim(pref_label)) = ? limit 1').get(norm) as { id: number } | undefined
    return row ? Number(row.id) : null
  } catch {
    return undefined
  }
}

/** Multi-word names that few articles carry yet, among those on these articles. */
export function newNames(articleIds: string[]): Array<{ tagId: number; label: string }> {
  let db = rawHandle()
  if (!db) return []
  let out = new Map<number, string>()
  let stmt = db.prepare(`select t.id as id, t.pref_label as label from article_tags x join tags t on t.id = x.tag_id
    where x.article_id = ? and t.kind = 'other' and t.pref_label like '% %'
      and (select count(*) from article_tags y where y.tag_id = t.id) <= 3`)
  for (let id of articleIds) for (let r of stmt.all(id) as Array<{ id: number; label: string }>) out.set(Number(r.id), r.label)
  return [...out].map(([tagId, label]) => ({ tagId, label }))
}

/** Articles whose text has this exact phrase but not the tag. */
export function articlesMentioning(phrase: string, withoutTag: number, limit = 50): Array<{ id: string; text: string }> {
  let db = rawHandle()
  let words = phrase.match(/[\p{L}\p{N}]+/gu)
  if (!db || !words) return []
  return db
    .prepare(`select a.id as id, a.headline || char(10) || ifnull(a.body_text, '') as text
      from articles_fts f join articles a on a.rowid = f.rowid
      where articles_fts match ? and not exists (select 1 from article_tags x where x.article_id = a.id and x.tag_id = ?) limit ?`)
    .all(`"${words.join(' ')}"`, withoutTag, limit) as Array<{ id: string; text: string }>
}

// Latest activity per tag: MAX(published_at ?? fetched_at) over the tag's
// articles, one GROUP BY. Drives roster recency sort (latest models first).
// Null when no file-backed DB — callers sort by count instead. Never throws.
export function tagLatest(tagIds: number[]): Map<number, number> | null {
  let db = rawHandle()
  if (!db || tagIds.length === 0) return null
  try {
    let placeholders = tagIds.map(() => '?').join(',')
    let rows = db
      .prepare(
        `select at.tag_id as tag_id, max(coalesce(a.published_at, a.fetched_at)) as latest
         from article_tags at join articles a on a.id = at.article_id
         where at.tag_id in (${placeholders}) group by at.tag_id`,
      )
      .all(...tagIds) as Array<{ tag_id: number; latest: number }>
    return new Map(rows.map((r) => [Number(r.tag_id), Number(r.latest)]))
  } catch {
    return null
  }
}

// Top co-occurring tag pairs: ONE self-join GROUP BY over article_tags.
// Returns [tagA, tagB, overlap] ordered by overlap desc, capped at `limit`.
export function cooccurTopRaw(limit: number): Array<[number, number, number]> | null {
  let db = rawHandle()
  if (!db) return null
  try {
    let rows = db
      .prepare(
        `select a.tag_id as t1, b.tag_id as t2, count(*) as c
         from article_tags a join article_tags b
           on a.article_id = b.article_id and a.tag_id < b.tag_id
         group by a.tag_id, b.tag_id order by c desc limit ?`,
      )
      .all(limit) as Array<{ t1: number; t2: number; c: number }>
    return rows.map((r) => [Number(r.t1), Number(r.t2), Number(r.c)])
  } catch {
    return null
  }
}

// Per-tag neighbor lists: same ONE self-join GROUP BY without a global cap,
// so every topic page (not just the global top pairs) can be served from
// cache. Returns tagId → [[otherTagId, overlap]] sorted desc, capped per tag.
// Null when no file-backed DB. Never throws.
export function cooccurByTagRaw(perTag: number): Map<number, Array<[number, number]>> | null {
  let db = rawHandle()
  if (!db) return null
  try {
    let rows = db
      .prepare(
        `select a.tag_id as t1, b.tag_id as t2, count(*) as c
         from article_tags a join article_tags b
           on a.article_id = b.article_id and a.tag_id < b.tag_id
         group by a.tag_id, b.tag_id order by c desc`,
      )
      .all() as Array<{ t1: number; t2: number; c: number }>
    let out = new Map<number, Array<[number, number]>>()
    let push = (t: number, o: number, c: number) => {
      let list = out.get(t)
      if (!list) {
        list = []
        out.set(t, list)
      }
      if (list.length < perTag) list.push([Number(o), Number(c)])
    }
    for (let r of rows) {
      push(Number(r.t1), Number(r.t2), Number(r.c))
      push(Number(r.t2), Number(r.t1), Number(r.c))
    }
    return out
  } catch {
    return null
  }
}

// Site-wide article buckets per month (last 24 months): ONE GROUP BY over
// articles on coalesced publish/fetch time. Null when no file DB.
export function monthlyHistogramRaw(): Array<{ month: string; count: number }> | null {
  let db = rawHandle()
  if (!db) return null
  try {
    let rows = db
      .prepare(
        `select strftime('%Y-%m', datetime(coalesce(published_at, fetched_at) / 1000, 'unixepoch')) as month,
                count(*) as c
         from articles group by month order by month desc limit 24`,
      )
      .all() as Array<{ month: string; c: number }>
    return rows.map((r) => ({ month: String(r.month), count: Number(r.c) })).sort((a, b) => (a.month < b.month ? -1 : 1))
  } catch {
    return null
  }
}

// source_id → article count: ONE GROUP BY over articles.
// Null when no file-backed DB. Never throws.
export function sourceCountsRaw(): Map<number, number> | null {
  let db = rawHandle()
  if (!db) return null
  try {
    let rows = db.prepare('select source_id, count(*) as c from articles group by source_id').all() as Array<{
      source_id: number | null
      c: number
    }>
    let out = new Map<number, number>()
    for (let r of rows) {
      if (r.source_id != null) out.set(Number(r.source_id), Number(r.c))
    }
    return out
  } catch {
    return null
  }
}
// Total articles, one indexed COUNT. Null when no file-backed DB.
export function articleTotal(): number | null {
  let db = rawHandle()
  if (!db) return null
  try {
    let row = db.prepare('select count(*) as c from articles').get() as { c: number }
    return Number(row.c)
  } catch {
    return null
  }
}

// --- FTS5 fast path for cmd+k (data-table ORM cannot express MATCH) ---

export interface FtsHit {
  id: string
  rank: number
}

export interface FtsArticleRow {
  id: string
  headline: string
  summary: string | null
  fetched_at: number
  published_at: number | null
  url_canonical: string
  source_id: number | null
  source_name: string | null
  source_homepage: string | null
}

export interface FtsTagRow {
  article_id: string
  label: string
  relevance: number
}

// Tokenize free text into double-quoted FTS5 prefix terms.
// Returns null when nothing searchable remains. Never throws.
export function ftsMatchExpr(query: string): string | null {
  let terms = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .map((t) => t.replace(/"/g, ''))
    .filter((t) => t.length > 0)
    .slice(0, 8)
  if (terms.length === 0) return null
  return terms.map((t) => `"${t}"*`).join(' ')
}

// Candidate article ids ranked by BM25 (lower rank = better).
// Null when no file-backed DB or no usable FTS index — callers fall back
// to the ORM LIKE scan. Never throws.
export function ftsArticleSearch(query: string, limit: number): FtsHit[] | null {
  let expr = ftsMatchExpr(query)
  if (!expr) return []
  let db = rawHandle()
  if (!db) return null
  try {
    let rows = db
      .prepare(
        `select a.id as id, bm25(articles_fts, 8, 3, 1) as rank
         from articles_fts join articles a on a.rowid = articles_fts.rowid
         where articles_fts match ? order by rank limit ?`,
      )
      .all(expr, limit) as Array<{ id: string; rank: number }>
    return rows.map((r) => ({ id: String(r.id), rank: Number(r.rank) }))
  } catch {
    return null
  }
}

// Article ids with a tag whose label matches exactly (case-insensitive).
// Null when no file-backed DB. Never throws.
export function ftsTagIdByLabel(label: string): number | null {
  let want = label.trim().toLowerCase()
  if (!want) return null
  let db = rawHandle()
  if (!db) return null
  try {
    let rows = db.prepare('select id, pref_label from tags').all() as Array<{ id: number; pref_label: string }>
    for (let r of rows) {
      if (String(r.pref_label).trim().toLowerCase().replace(/\s+/g, ' ') === want.replace(/\s+/g, ' ')) {
        return Number(r.id)
      }
    }
    return null
  } catch {
    return null
  }
}

// Most-recent article ids. Null when no file-backed DB. Never throws.
export function ftsRecentIds(limit: number): string[] | null {
  let db = rawHandle()
  if (!db) return null
  try {
    let rows = db.prepare('select id from articles order by fetched_at desc limit ?').all(limit) as Array<{
      id: string
    }>
    return rows.map((r) => String(r.id))
  } catch {
    return null
  }
}
// Tag ids whose label contains the query (LIKE), for tag-match recall the
// FTS index can't see. Null when no file-backed DB. Never throws.
export function ftsTagMatches(query: string): Array<{ tag_id: number; label: string }> | null {
  let q = query.trim().toLowerCase()
  if (!q) return []
  let db = rawHandle()
  if (!db) return null
  try {
    return db
      .prepare(`select id as tag_id, pref_label as label from tags where lower(pref_label) like ? escape '\\' limit 40`)
      .all(`%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`) as Array<{ tag_id: number; label: string }>
  } catch {
    return null
  }
}

// Article ids for tag ids, most-relevant first. Null when no file DB.
export function ftsArticlesForTags(tagIds: number[], limit: number): string[] | null {
  if (tagIds.length === 0) return []
  let db = rawHandle()
  if (!db) return null
  try {
    let placeholders = tagIds.map(() => '?').join(',')
    let rows = db
      .prepare(
        `select article_id from article_tags where tag_id in (${placeholders}) order by relevance desc limit ?`,
      )
      .all(...tagIds, limit) as Array<{ article_id: string }>
    return rows.map((r) => String(r.article_id))
  } catch {
    return null
  }
}

// Top claims for one topic: single indexed join, importance-ranked, bounded.
// Null when no file-backed DB — callers fall back to a chunked ORM scan.
export interface TopicClaimRow {
  text: string
  stance: string
  importance: number
  article_id: string
}

export function topicTopClaims(tagId: number, limit: number): TopicClaimRow[] | null {
  let db = rawHandle()
  if (!db) return null
  try {
    let rows = db
      .prepare(
        `select c.text as text, c.stance as stance,
                coalesce(c.importance, 0.5) as importance, c.article_id as article_id
         from claims c join article_tags at on at.article_id = c.article_id
         where at.tag_id = ? order by c.importance desc limit ?`,
      )
      .all(tagId, limit) as Array<{ text: string; stance: string; importance: string | number; article_id: string }>
    return rows.map((r) => ({
      text: String(r.text),
      stance: String(r.stance),
      importance: Number(r.importance),
      article_id: String(r.article_id),
    }))
  } catch {
    return null
  }
}
// One SELECT for many articles + source names. Null when no file DB.
export function ftsBatchArticles(ids: string[]): Map<string, FtsArticleRow> | null {
  if (ids.length === 0) return new Map()
  let db = rawHandle()
  if (!db) return null
  try {
    let placeholders = ids.map(() => '?').join(',')
    let rows = db
      .prepare(
        `select a.id as id, a.headline as headline, a.summary as summary,
                a.fetched_at as fetched_at, a.published_at as published_at,
                a.url_canonical as url_canonical, a.source_id as source_id,
                s.name as source_name, s.homepage as source_homepage
         from articles a left join sources s on s.id = a.source_id
         where a.id in (${placeholders})`,
      )
      .all(...ids) as unknown as FtsArticleRow[]
    return new Map(rows.map((r) => [String(r.id), { ...r, id: String(r.id) }]))
  } catch {
    return null
  }
}

// One SELECT for all tags of many articles. Null when no file DB.
export function ftsBatchTags(ids: string[]): Map<string, FtsTagRow[]> | null {
  if (ids.length === 0) return new Map()
  let db = rawHandle()
  if (!db) return null
  try {
    let placeholders = ids.map(() => '?').join(',')
    let rows = db
      .prepare(
        `select at.article_id as article_id, t.pref_label as label, at.relevance as relevance
         from article_tags at join tags t on t.id = at.tag_id
         where at.article_id in (${placeholders}) order by at.relevance desc`,
      )
      .all(...ids) as Array<{ article_id: string; label: string; relevance: string | number }>
    let out = new Map<string, FtsTagRow[]>()
    for (let r of rows) {
      let aid = String(r.article_id)
      if (!out.has(aid)) out.set(aid, [])
      out.get(aid)!.push({ article_id: aid, label: String(r.label), relevance: Number(r.relevance) })
    }
    return out
  } catch {
    return null
  }
}

// Fresh articles: ingested since `sinceMs`, newest first. Light SELECT (no
// bodies). Null when no file-backed DB — callers fall back to an ORM
// recency scan. Never throws.
export function freshArticlesRaw(
  sinceMs: number,
  limit: number,
): Array<{ id: string; headline: string; fetched_at: number; published_at: number | null }> | null {
  let db = rawHandle()
  if (!db) return null
  try {
    return db
      .prepare('select id, headline, fetched_at, published_at from articles where fetched_at > ? order by published_at desc limit ?')
      .all(sinceMs, limit) as Array<{ id: string; headline: string; fetched_at: number; published_at: number | null }>
  } catch {
    return null
  }
}

// Most active tags of the given kinds, with coverage. ONE GROUP BY with a
// kind join. Null when no file-backed DB.
export function topTagsOfKinds(kinds: string[], limit: number): Array<{ tag_id: number; label: string; count: number; latest: number }> | null {
  let db = rawHandle()
  if (!db) return null
  try {
    return db
      .prepare(
        `select at.tag_id as tag_id, t.pref_label as label, count(*) as count, max(coalesce(a.published_at, a.fetched_at)) as latest
         from article_tags at join articles a on a.id = at.article_id join tags t on t.id = at.tag_id
         where t.kind in (${kinds.map(() => '?').join(',')}) group by at.tag_id order by latest desc limit ?`,
      )
      .all(...kinds, limit) as Array<{ tag_id: number; label: string; count: number; latest: number }>
  } catch {
    return null
  }
}

// Top tags by coverage with latest activity: ONE GROUP BY (count + max).
// Powers featured topic cards. Null when no file-backed DB. Never throws.
export function topTagsLatest(limit: number): Array<{ tag_id: number; count: number; latest: number }> | null {
  let db = rawHandle()
  if (!db) return null
  try {
    return db
      .prepare(
        `select at.tag_id as tag_id, count(*) as count, max(coalesce(a.published_at, a.fetched_at)) as latest
         from article_tags at join articles a on a.id = at.article_id
         group by at.tag_id order by count desc limit ?`,
      )
      .all(limit) as Array<{ tag_id: number; count: number; latest: number }>
  } catch {
    return null
  }
}

// Newest headline for one tag (featured cards). Indexed, single row.
export function latestHeadlineForTag(tagId: number): { headline: string; at: number } | null {
  let db = rawHandle()
  if (!db) return null
  try {
    let row = db
      .prepare(
        `select a.headline as headline, coalesce(a.published_at, a.fetched_at) as stamped
         from article_tags at join articles a on a.id = at.article_id
         where at.tag_id = ? order by stamped desc limit 1`,
      )
      .get(tagId) as { headline: string; stamped: number } | undefined
    return row ? { headline: String(row.headline), at: Number(row.stamped) } : null
  } catch {
    return null
  }
}
// Null when no file-backed DB — the sitemap controller serves an empty set.
// Never throws.
export function sitemapArticleRows(): Array<{ id: string; fetched_at: number }> | null {
  let db = rawHandle()
  if (!db) return null
  try {
    return db.prepare('select id, fetched_at from articles order by fetched_at desc').all() as Array<{
      id: string
      fetched_at: number
    }>
  } catch {
    return null
  }
}

export function sitemapTagRows(): Array<{ pref_label: string }> | null {
  let db = rawHandle()
  if (!db) return null
  try {
    return db.prepare(`select pref_label from tags t where (select count(*) from article_tags at where at.tag_id = t.id) >= (case when kind = 'other' then 2 else 1 end) order by pref_label`).all() as Array<{ pref_label: string }>
  } catch {
    return null
  }
}

// First-seen per tag: MIN(published_at ?? fetched_at) over the tag's
// articles. Reads as "first covered".
// One GROUP BY. Null when no file-backed DB. Never throws.
export function tagFirstSeen(): Map<number, number> | null {
  let db = rawHandle()
  if (!db) return null
  try {
    let rows = db
      .prepare(
        `select at.tag_id as tag_id, min(coalesce(a.published_at, a.fetched_at)) as first
         from article_tags at join articles a on a.id = at.article_id
         group by at.tag_id`,
      )
      .all() as Array<{ tag_id: number; first: number }>
    return new Map(rows.map((r) => [Number(r.tag_id), Number(r.first)]))
  } catch {
    return null
  }
}
