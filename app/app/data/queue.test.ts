import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'
import { createSqliteDatabase } from 'remix/data-table/sqlite'

import { allMigrations } from './migrations.ts'
import { ensureSource } from './ingest.ts'
import { articles, sources } from './schema.ts'
import { enqueueUrls, listPending, processQueue, queueStats } from './queue.ts'

process.env.RSSWIKI_DB = ':memory:'

async function seedDb() {
  let db = createSqliteDatabase({ filename: ':memory:' })
  await db.migrate(await allMigrations())
  let s = (await db.create(sources, { name: 'Q', homepage: 'https://q.test', created_at: 1 })) as unknown as {
    insertId: number
  }
  await db.create(articles, {
    id: 'already-here',
    source_id: Number(s.insertId),
    headline: 'Already ingested',
    url_canonical: 'https://q.test/old',
    fetched_at: 1,
    content_hash: 'x',
  })
  return { db, sourceId: Number(s.insertId) }
}

describe('sources', () => {
  it('keeps several feeds from one site apart', async () => {
    let { db } = await seedDb()
    let feed = (n: string) => ({ slug: n, name: n, homepage: 'https://r.test', feedUrl: `https://r.test/${n}.rss`, mode: 'feeds' as const })
    let a = await ensureSource(db, feed('a'))
    let b = await ensureSource(db, feed('b'))
    assert.notEqual(a, b)
    assert.equal(await ensureSource(db, feed('a')), a)
  })
})

describe('ingest queue', () => {
  it('dedupes against articles and itself at enqueue', async () => {
    let { db, sourceId } = await seedDb()
    let stats = await enqueueUrls(db, sourceId, 'q', [
      { url: 'https://q.test/old', title: 'Old' },
      { url: 'https://q.test/new-1', title: 'New 1' },
      { url: 'https://q.test/new-1', title: 'New 1 dup' },
      { url: 'https://q.test/new-2?utm=x#frag', title: 'New 2' },
    ])
    assert.equal(stats.queued, 2)
    assert.equal(stats.known, 2)
    let counts = await queueStats(db)
    assert.equal(counts.pending, 2)
  })

  it('lists pending oldest-first', async () => {
    let { db, sourceId } = await seedDb()
    await enqueueUrls(db, sourceId, 'q', [
      { url: 'https://q.test/b', title: 'B' },
      { url: 'https://q.test/a', title: 'A' },
    ])
    let items = await listPending(db, 10)
    assert.equal(items.length, 2)
    assert.equal(items[0].discoveredAt <= items[1].discoveredAt, true)
  })

  it('marks unreachable URLs failed and pre-ingested ones skipped', async () => {
    let { db, sourceId } = await seedDb()
    await enqueueUrls(db, sourceId, 'q', [{ url: 'https://127.0.0.1:9/unreachable', title: 'Down' }])
    // Sneak an article in after enqueue (simulates a parallel direct ingest).
    await enqueueUrls(db, sourceId, 'q', [{ url: 'https://q.test/sneak', title: 'Sneak' }])
    await db.create(articles, {
      id: 'sneak',
      source_id: sourceId,
      headline: 'Sneak',
      url_canonical: 'https://q.test/sneak',
      fetched_at: 1,
      content_hash: 'y',
    })
    let stats = await processQueue(db, 10)
    assert.equal(stats.failed, 1)
    assert.equal(stats.skipped, 1)
    assert.equal(stats.done, 0)
    let counts = await queueStats(db)
    assert.equal(counts.failed, 1)
    assert.equal(counts.skipped, 1)
    assert.equal(counts.pending, 0)
  })
})
