// Theme 7 — compound ?with= (AND) + chip URL-builder unit tests.
import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'
import { createSqliteDatabase } from 'remix/data-table/sqlite'

import { allMigrations } from '../../data/migrations.ts'
import { articles, articleTags, sources, tags } from '../../data/schema.ts'
import { getTopic, parseCoverageRange } from '../../data/queries.ts'
import { buildTopicUrl, removeWith, toggleWith } from './filters.ts'

// :memory: forces the analytics raw helpers onto the ORM fallback path.
process.env.RSSWIKI_DB = ':memory:'

async function seedDb() {
  let db = createSqliteDatabase({ filename: ':memory:' })
  await db.migrate(await allMigrations())
  let s = (await db.create(sources, { name: 'S', homepage: 'https://s.test', created_at: 1 })) as unknown as {
    insertId: number
  }
  let mk = async (label: string) =>
    Number(((await db.create(tags, { pref_label: label, kind: 'topic' })) as unknown as { insertId: number }).insertId)
  let tT = await mk('TopicT')
  let tX = await mk('TagX')
  let tY = await mk('TagY')
  let art = async (id: string, headline: string) =>
    db.create(articles, { id, source_id: Number(s.insertId), headline, url_canonical: `https://s.test/${id}`, fetched_at: 1, content_hash: id })
  // A tagged T+X+Y, B tagged T+X only.
  await art('a-and', 'Article A both')
  await art('b-xonly', 'Article B x only')
  await db.create(articleTags, { article_id: 'a-and', tag_id: tT, relevance: 0.9, origin: 'rss' })
  await db.create(articleTags, { article_id: 'a-and', tag_id: tX, relevance: 0.8, origin: 'rss' })
  await db.create(articleTags, { article_id: 'a-and', tag_id: tY, relevance: 0.7, origin: 'rss' })
  await db.create(articleTags, { article_id: 'b-xonly', tag_id: tT, relevance: 0.9, origin: 'rss' })
  await db.create(articleTags, { article_id: 'b-xonly', tag_id: tX, relevance: 0.8, origin: 'rss' })
  return db
}

describe('topic compound with-filters', () => {
  it('two-tag AND returns only the intersection', async () => {
    let db = await seedDb()
    let topic = await getTopic(db, 'topict', { with: ['tagx', 'tagy'] })
    assert.ok(topic, 'topic resolves')
    assert.equal(topic!.filteredCount, 1)
    assert.equal(topic!.items[0].id, 'a-and')
    assert.equal(topic!.articleCount, 2)
  })

  it('single with (string) keeps legacy behavior', async () => {
    let db = await seedDb()
    let topic = await getTopic(db, 'topict', { with: 'tagx' })
    assert.ok(topic, 'topic resolves')
    assert.equal(topic!.filteredCount, 2)
  })

  it('single with (one-element array) matches the string form', async () => {
    let db = await seedDb()
    let topic = await getTopic(db, 'topict', { with: ['tagx'] })
    assert.ok(topic, 'topic resolves')
    assert.equal(topic!.filteredCount, 2)
  })

  it('unknown with-tag empties the intersection', async () => {
    let db = await seedDb()
    let topic = await getTopic(db, 'topict', { with: ['tagx', 'nope-missing'] })
    assert.ok(topic, 'topic resolves')
    assert.equal(topic!.filteredCount, 0)
  })

  it('buildTopicUrl emits repeated with params preserving q/sort', () => {
    let url = buildTopicUrl('/topics/Claude', { q: 'foo', withFilters: ['AI safety', 'Anthropic'], sort: 'newest' })
    assert.equal(url.includes('q=foo'), true)
    assert.equal(url.includes('sort=newest'), true)
    assert.equal(url.includes('with=AI+safety'), true)
    assert.equal(url.includes('with=Anthropic'), true)
  })

  it('buildTopicUrl drops empty with/sort=relevance', () => {
    assert.equal(buildTopicUrl('/topics/Claude', { q: '', withFilters: [], sort: 'relevance' }), '/topics/Claude')
  })

  it('buildTopicUrl preserves range=3/6, drops range=12', () => {
    assert.equal(
      buildTopicUrl('/topics/Claude', { q: '', withFilters: [], sort: 'relevance', range: 3 }),
      '/topics/Claude?range=3',
    )
    assert.equal(
      buildTopicUrl('/topics/Claude', { q: '', withFilters: [], sort: 'relevance', range: 6 }),
      '/topics/Claude?range=6',
    )
    assert.equal(buildTopicUrl('/topics/Claude', { q: '', withFilters: [], sort: 'relevance', range: 12 }), '/topics/Claude')
  })

  it('parseCoverageRange accepts 3/6/12, defaults anything else', () => {
    assert.equal(parseCoverageRange('3'), 3)
    assert.equal(parseCoverageRange('6'), 6)
    assert.equal(parseCoverageRange('12'), 12)
    assert.equal(parseCoverageRange(null), 12)
    assert.equal(parseCoverageRange('99'), 12)
    assert.equal(parseCoverageRange('abc'), 12)
  })

  it('getTopic range narrows the histogram window', async () => {
    let db = await seedDb()
    let full = await getTopic(db, 'topict', {})
    assert.ok(full, 'topic resolves')
    assert.equal(full!.histogram.length, 12)
    let narrow = await getTopic(db, 'topict', { range: 3 })
    assert.ok(narrow, 'topic resolves')
    assert.equal(narrow!.histogram.length, 3)
    // 3M window is the tail of the 12M window.
    assert.equal(JSON.stringify(narrow!.histogram.map((b) => b.key)), JSON.stringify(full!.histogram.slice(-3).map((b) => b.key)))
  })

  it('toggleWith adds then removes', () => {
    assert.equal(JSON.stringify(toggleWith([], 'Anthropic')), JSON.stringify(['Anthropic']))
    assert.equal(
      JSON.stringify(toggleWith(['AI safety', 'Anthropic'], 'Anthropic')),
      JSON.stringify(['AI safety']),
    )
    assert.equal(
      JSON.stringify(toggleWith(['AI safety'], 'Anthropic')),
      JSON.stringify(['AI safety', 'Anthropic']),
    )
  })

  it('removeWith drops just that filter', () => {
    assert.equal(
      JSON.stringify(removeWith(['AI safety', 'Anthropic'], 'AI safety')),
      JSON.stringify(['Anthropic']),
    )
  })
})
