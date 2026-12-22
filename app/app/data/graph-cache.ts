// Theme 6 — computed graph as architecture: materialized aggregates in
// stats_cache so hot read paths never aggregate.
//
// Keys (see app/data/GRAPH.md for the full catalog + refresh discipline):
//   tag_counts        { tagId: count }                       one GROUP BY over article_tags
//   cooccur_top       { top: [[t1,t2,overlap]…≤200],
//                       byTag: { tagId: [[other,overlap]…≤40] } }  one self-join GROUP BY
//   monthly_histogram [{ month: 'YYYY-MM', count }]          one GROUP BY over articles
//   source_counts     { sourceId: count }                    one GROUP BY over articles
//
// Refresh discipline: EVERY ingest/write path calls refreshGraphCache(db) at
// the end (stale-while-recompute is acceptable — readers serve the last good
// blob). Bulk scripts pass --skip-graph-refresh for intermediate steps and do
// one final refresh. Reads use the get* helpers below: cache hit within TTL,
// else compute-once + write-through (same pattern as homeStats).
//
// Writes go through the ORM (safe for concurrent server use); the GROUP BYs
// run on the read-only node:sqlite handle in analytics.ts.

import type { Database } from 'remix/data-table'

import { cooccurByTagRaw, cooccurTopRaw, monthlyHistogramRaw, sourceCountsRaw, tagArticleCounts } from './analytics.ts'
import { articles, articleTags, sources, statsCache } from './schema.ts'

export const GRAPH_TTL_MS = 15 * 60_000
export const COOCCUR_GLOBAL_CAP = 200
export const COOCCUR_PER_TAG_CAP = 40
export const MONTH_CAP = 24

export const GRAPH_KEYS = ['tag_counts', 'cooccur_top', 'monthly_histogram', 'source_counts'] as const
export type GraphKey = (typeof GRAPH_KEYS)[number]

export type CooccurTop = { top: Array<[number, number, number]>; byTag: Record<string, Array<[number, number]>> }
export type MonthlyHistogram = Array<{ month: string; count: number }>

// --skip-graph-refresh: bulk scripts skip intermediate refreshes, one final
// refresh at the end. Library write paths also honor opts.skipGraphRefresh.
export function cliSkipsGraphRefresh(argv: string[] = process.argv): boolean {
  return argv.includes('--skip-graph-refresh')
}

async function writeKey(db: Database, key: string, value: unknown): Promise<void> {
  let payload = JSON.stringify(value)
  let now = Date.now()
  try {
    let existing = await db.findOne(statsCache, { where: { key } })
    if (existing) {
      await db.query(statsCache).where({ key }).update({ value: payload, updated_at: now })
    } else {
      await db.create(statsCache, { key, value: payload, updated_at: now })
    }
  } catch {
    // Cache write is best-effort; pages still render via write-through.
  }
}

async function readKey<T>(db: Database, key: string): Promise<{ value: T; updatedAt: number } | null> {
  try {
    let row = await db.findOne(statsCache, { where: { key } })
    if (!row) return null
    let r = row as { value: string; updated_at: number }
    return { value: JSON.parse(r.value) as T, updatedAt: Number(r.updated_at) }
  } catch {
    return null
  }
}

// --- compute (one raw GROUP BY each; ORM counted scan only on :memory:) ---

async function computeTagCounts(db: Database): Promise<Record<string, number>> {
  let raw = tagArticleCounts()
  if (raw) return Object.fromEntries([...raw.entries()].map(([k, v]) => [String(k), v]))
  let out: Record<string, number> = {}
  for (let r of await db.findMany(articleTags, {})) {
    let k = String((r as { tag_id: number }).tag_id)
    out[k] = (out[k] ?? 0) + 1
  }
  return out
}

async function computeCooccur(db: Database): Promise<CooccurTop> {
  let top = cooccurTopRaw(COOCCUR_GLOBAL_CAP)
  let byTag = cooccurByTagRaw(COOCCUR_PER_TAG_CAP)
  if (top && byTag) {
    return { top, byTag: Object.fromEntries([...byTag.entries()].map(([k, v]) => [String(k), v])) }
  }
  // :memory: fallback (tests): pair counting in JS over one bounded scan.
  let rels = (await db.findMany(articleTags, {})) as unknown as Array<{ article_id: string; tag_id: number }>
  let byArticle = new Map<string, number[]>()
  for (let r of rels) {
    if (!byArticle.has(r.article_id)) byArticle.set(r.article_id, [])
    byArticle.get(r.article_id)!.push(Number(r.tag_id))
  }
  let pairs = new Map<string, number>()
  for (let tids of byArticle.values()) {
    for (let i = 0; i < tids.length; i++) {
      for (let j = i + 1; j < tids.length; j++) {
        let [a, b] = tids[i] < tids[j] ? [tids[i], tids[j]] : [tids[j], tids[i]]
        let k = `${a}:${b}`
        pairs.set(k, (pairs.get(k) ?? 0) + 1)
      }
    }
  }
  let ranked = [...pairs.entries()]
    .map(([k, c]) => {
      let [a, b] = k.split(':').map(Number)
      return { a, b, c }
    })
    .sort((x, y) => y.c - x.c)
  let byTagMap = new Map<number, Array<[number, number]>>()
  let push = (t: number, o: number, c: number) => {
    let list = byTagMap.get(t) ?? []
    if (list.length < COOCCUR_PER_TAG_CAP) list.push([o, c])
    byTagMap.set(t, list)
  }
  for (let p of ranked) {
    push(p.a, p.b, p.c)
    push(p.b, p.a, p.c)
  }
  return {
    top: ranked.slice(0, COOCCUR_GLOBAL_CAP).map((p) => [p.a, p.b, p.c]),
    byTag: Object.fromEntries([...byTagMap.entries()].map(([k, v]) => [String(k), v])),
  }
}

async function computeMonthly(db: Database): Promise<MonthlyHistogram> {
  let raw = monthlyHistogramRaw()
  if (raw) return raw
  let buckets = new Map<string, number>()
  for (let r of await db.findMany(articles, {})) {
    let a = r as { published_at: number | null; fetched_at: number }
    let month = new Date(a.published_at ?? a.fetched_at).toISOString().slice(0, 7)
    buckets.set(month, (buckets.get(month) ?? 0) + 1)
  }
  return [...buckets.entries()]
    .sort((x, y) => (x[0] < y[0] ? 1 : -1))
    .slice(0, MONTH_CAP)
    .map(([month, count]) => ({ month, count }))
    .sort((a, b) => (a.month < b.month ? -1 : 1))
}

async function computeSourceCounts(db: Database): Promise<Record<string, number>> {
  let raw = sourceCountsRaw()
  if (raw) return Object.fromEntries([...raw.entries()].map(([k, v]) => [String(k), v]))
  let out: Record<string, number> = {}
  for (let r of await db.findMany(articles, {})) {
    let sid = (r as { source_id: number | null }).source_id
    if (sid == null) continue
    let k = String(sid)
    out[k] = (out[k] ?? 0) + 1
  }
  // Sources with zero articles still listed (stable dashboard keys).
  for (let r of await db.findMany(sources, {})) {
    let k = String((r as { id: number }).id)
    if (!(k in out)) out[k] = 0
  }
  return out
}

// Refresh ALL graph keys. Call at the end of every ingest/write path.
// Never throws (best-effort — stale cache beats a failed ingest).
export async function refreshGraphCache(db: Database): Promise<void> {
  try {
    let [tagCounts, cooccur, monthly, sourceCounts] = await Promise.all([
      computeTagCounts(db),
      computeCooccur(db),
      computeMonthly(db),
      computeSourceCounts(db),
    ])
    await writeKey(db, 'tag_counts', tagCounts)
    await writeKey(db, 'cooccur_top', cooccur)
    await writeKey(db, 'monthly_histogram', monthly)
    await writeKey(db, 'source_counts', sourceCounts)
    // The 'home-v2' dashboard blob is expensive to recompute (claims scan +
    // per-article tag lookups) — invalidate it instead; next read rebuilds.
    // Per-range keys (home-v2:3, home-v2:6) are invalidated too; legacy
    // 'home' is deleted for pre-v2 rows.
    try {
      await db.deleteMany(statsCache, { where: { key: 'home-v2' } })
    } catch {
      // stats_cache missing pre-migration — nothing to invalidate.
    }
    for (let suffix of [':3', ':6', ':12']) {
      try {
        await db.deleteMany(statsCache, { where: { key: `home-v2${suffix}` } })
      } catch {
        // Best-effort only.
      }
    }
    try {
      await db.deleteMany(statsCache, { where: { key: 'home' } })
    } catch {
      // stats_cache missing pre-migration — nothing to invalidate.
    }
  } catch {
    // Best-effort only.
  }
}

// Skip-aware wrapper for library write paths: honors an explicit opt-out
// (bulk loops refresh once at the end) and the CLI flag.
export async function maybeRefreshGraphCache(db: Database, opts: { skipGraphRefresh?: boolean } = {}): Promise<void> {
  if (opts.skipGraphRefresh || cliSkipsGraphRefresh()) return
  await refreshGraphCache(db)
}

// --- cached readers (cache hit → return; miss/stale → compute once + write-through) ---

export async function getTagCounts(db: Database): Promise<Map<number, number>> {
  let hit = await readKey<Record<string, number>>(db, 'tag_counts')
  if (hit && Date.now() - hit.updatedAt < GRAPH_TTL_MS) {
    return new Map(Object.entries(hit.value).map(([k, v]) => [Number(k), Number(v)]))
  }
  let value = await computeTagCounts(db)
  await writeKey(db, 'tag_counts', value)
  return new Map(Object.entries(value).map(([k, v]) => [Number(k), Number(v)]))
}

export async function getCooccurTop(db: Database): Promise<CooccurTop> {
  let hit = await readKey<CooccurTop>(db, 'cooccur_top')
  if (hit && Date.now() - hit.updatedAt < GRAPH_TTL_MS && hit.value?.byTag) return hit.value
  let value = await computeCooccur(db)
  await writeKey(db, 'cooccur_top', value)
  return value
}

export async function getMonthlyHistogram(db: Database): Promise<MonthlyHistogram> {
  let hit = await readKey<MonthlyHistogram>(db, 'monthly_histogram')
  if (hit && Date.now() - hit.updatedAt < GRAPH_TTL_MS && Array.isArray(hit.value)) return hit.value
  let value = await computeMonthly(db)
  await writeKey(db, 'monthly_histogram', value)
  return value
}

export async function getSourceCounts(db: Database): Promise<Map<number, number>> {
  let hit = await readKey<Record<string, number>>(db, 'source_counts')
  if (hit && Date.now() - hit.updatedAt < GRAPH_TTL_MS) {
    return new Map(Object.entries(hit.value).map(([k, v]) => [Number(k), Number(v)]))
  }
  let value = await computeSourceCounts(db)
  await writeKey(db, 'source_counts', value)
  return new Map(Object.entries(value).map(([k, v]) => [Number(k), Number(v)]))
}
