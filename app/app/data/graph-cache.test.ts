import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'
import { createSqliteDatabase } from 'remix/data-table/sqlite'

import { articles, articleTags, sources, statsCache, tags } from './schema.ts'
import {
  cliSkipsGraphRefresh,
  COOCCUR_GLOBAL_CAP,
  getCooccurTop,
  getMonthlyHistogram,
  getSourceCounts,
  getTagCounts,
  GRAPH_KEYS,
  refreshGraphCache,
} from './graph-cache.ts'
import { allMigrations } from './migrations.ts'
import { getTopic } from './queries.ts'

// Force the analytics raw helpers onto the :memory: fallback path
// (rawHandle returns null for :memory:), so tests exercise real logic
// against an isolated DB instead of the on-disk corpus.
process.env.RSSWIKI_DB = ':memory:'

async function seedDb() {
  let db = createSqliteDatabase({ filename: ':memory:' })
  await db.migrate(await allMigrations())
  let s1 = (await db.create(sources, { name: 'S1', homepage: 'https://s1.test', created_at: 1 })) as unknown as {
    insertId: number
  }
  let s2 = (await db.create(sources, { name: 'S2', homepage: 'https://s2.test', created_at: 1 })) as unknown as {
    insertId: number
  }
  let tA = (await db.create(tags, { pref_label: 'Alpha', kind: 'topic' })) as unknown as { insertId: number }
  let tB = (await db.create(tags, { pref_label: 'Beta', kind: 'topic' })) as unknown as { insertId: number }
  // Two articles in different months, sharing tag Alpha.
  await db.create(articles, {
    id: 'a1',
    source_id: Number(s1.insertId),
    headline: 'First',
    url_canonical: 'https://s1.test/1',
    fetched_at: Date.parse('2026-01-15'),
    published_at: Date.parse('2026-01-10'),
    content_hash: 'h1',
  })
  await db.create(articles, {
    id: 'a2',
    source_id: Number(s2.insertId),
    headline: 'Second',
    url_canonical: 'https://s2.test/2',
    fetched_at: Date.parse('2026-02-15'),
    published_at: Date.parse('2026-02-10'),
    content_hash: 'h2',
  })
  await db.create(articleTags, { article_id: 'a1', tag_id: Number(tA.insertId), relevance: 0.9, origin: 'rss' })
  await db.create(articleTags, { article_id: 'a1', tag_id: Number(tB.insertId), relevance: 0.7, origin: 'entity' })
  await db.create(articleTags, { article_id: 'a2', tag_id: Number(tA.insertId), relevance: 0.8, origin: 'rss' })
  return { db, tagA: Number(tA.insertId), tagB: Number(tB.insertId), src1: Number(s1.insertId) }
}

describe('graph-cache', () => {
  it('parses --skip-graph-refresh', () => {
    assert.equal(cliSkipsGraphRefresh(['node', 'x.ts', '--skip-graph-refresh']), true)
    assert.equal(cliSkipsGraphRefresh(['node', 'x.ts', '--limit', '5']), false)
  })

  it('refresh writes all four keys with the right shapes', async () => {
    let { db, tagA, tagB, src1 } = await seedDb()
    await refreshGraphCache(db)
    let rows = (await db.findMany(statsCache, {})) as unknown as Array<{ key: string }>
    for (let k of GRAPH_KEYS) assert.equal(rows.some((r) => r.key === k), true, `missing key ${k}`)

    let counts = await getTagCounts(db)
    assert.equal(counts.get(tagA), 2)
    assert.equal(counts.get(tagB), 1)

    let co = await getCooccurTop(db)
    assert.equal(co.top.length <= COOCCUR_GLOBAL_CAP, true)
    assert.equal(
      co.top.some(([a, b, c]) => a === Math.min(tagA, tagB) && b === Math.max(tagA, tagB) && c === 1),
      true,
    )
    assert.equal(
      (co.byTag[String(tagA)] ?? []).some(([o, c]) => o === tagB && c === 1),
      true,
    )

    let months = await getMonthlyHistogram(db)
    assert.equal(
      months.some((m) => m.month === '2026-01' && m.count === 1),
      true,
    )
    assert.equal(
      months.some((m) => m.month === '2026-02' && m.count === 1),
      true,
    )

    let sc = await getSourceCounts(db)
    assert.equal(sc.get(src1), 1)
  })

  it('getTopic serves co-occurrence from cache (poisoned overlap visible)', async () => {
    let { db, tagA, tagB } = await seedDb()
    await refreshGraphCache(db)
    // Poison the cached overlap: if getTopic recomputed from article_tags
    // it would report 1; from cache it reports 9999.
    let poison = { top: [[tagA, tagB, 9999]], byTag: { [String(tagA)]: [[tagB, 9999]], [String(tagB)]: [[tagA, 9999]] } }
    await db.query(statsCache).where({ key: 'cooccur_top' }).update({ value: JSON.stringify(poison), updated_at: Date.now() })
    let topic = await getTopic(db, 'alpha')
    assert.ok(topic, 'topic resolves')
    let beta = topic!.relatedTags.find((r) => r.label === 'Beta')
    assert.ok(beta, 'Beta listed as related')
    assert.equal(beta!.overlap, 9999)
  })

  it('getTopic performs no unbounded article_tags scan', async () => {
    let { db } = await seedDb()
    await refreshGraphCache(db)
    let unbounded = 0
    let orig = db.findMany.bind(db)
    db.findMany = (async (table: unknown, query: unknown) => {
      if (table === articleTags) {
        let q = query as { where?: unknown } | undefined
        if (!q?.where) unbounded++
      }
      return orig(table as never, query as never)
    }) as typeof db.findMany
    await getTopic(db, 'alpha')
    db.findMany = orig
    assert.equal(unbounded, 0)
  })
})
