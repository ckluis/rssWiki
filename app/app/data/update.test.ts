import { mkdtempSync, rmSync } from 'node:fs'
import * as http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'
import { createSqliteDatabase } from 'remix/data-table/sqlite'

import { discover } from './discover.ts'
import { connect, ensureSource, ingestPage } from './ingest.ts'
import { allMigrations } from './migrations.ts'
import { articles, articleTags, ingestQueue, links, sources, tags } from './schema.ts'
import { checkFeeds, update } from './update.ts'

const LONG = 'The Harbour Trust opened a second pier on Monday. The Harbour Trust expects 40 percent more ferries by summer. Local traders welcomed the news and asked for longer opening hours. '.repeat(4)

/** A site with one good page, one that refuses readers, and one that needs a browser. */
async function site(run: (origin: string) => Promise<void>) {
  let server = http.createServer((request, response) => {
    let origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    let item = (n: string, text: string) =>
      `<item><title>Pier news ${n}</title><link>${origin}/${n}</link><pubDate>Mon, 07 Dec 2026 10:00:00 GMT</pubDate><description>${text}</description></item>`
    if (request.url === '/feed.xml') {
      response.end(`<rss><channel><title>Pier</title>${item('good', 'Short.')}${item('blocked', LONG)}${item('script', LONG)}${item('gone', 'Short.')}</channel></rss>`)
    } else if (request.url === '/feed') {
      response.writeHead(302, { location: '/feed.xml' }).end()
    } else if (request.url === '/good') {
      response.end(`<html><body><article><p>${LONG}</p></article></body></html>`)
    } else if (request.url === '/script') {
      response.end('<html><body><div id="app"></div></body></html>')
    } else {
      response.statusCode = request.url === '/blocked' ? 403 : 404
      response.end()
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  process.env.RSSWIKI_ALLOW_PRIVATE_HOSTS = '1'
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
  } finally {
    delete process.env.RSSWIKI_ALLOW_PRIVATE_HOSTS
    server.close()
  }
}

async function freshDb() {
  let db = createSqliteDatabase({ filename: ':memory:' })
  await db.migrate(await allMigrations())
  return db
}

/** Name lookups read the database file directly, so these need a real one. */
async function withFileDb(run: (db: Awaited<ReturnType<typeof freshDb>>) => Promise<void>) {
  let dir = mkdtempSync(join(tmpdir(), 'rsswiki-'))
  let before = process.env.RSSWIKI_DB
  process.env.RSSWIKI_DB = join(dir, 'test.db')
  try {
    let db = createSqliteDatabase({ filename: process.env.RSSWIKI_DB })
    await db.migrate(await allMigrations())
    await run(db)
  } finally {
    process.env.RSSWIKI_DB = before
    rmSync(dir, { recursive: true, force: true })
  }
}

const FILLER = 'The council met on a rainy evening and agreed to look at the plan again next month, once the figures are in. Nobody raised an objection to the delay. '

async function read(db: Awaited<ReturnType<typeof freshDb>>, n: number, text: string) {
  let site = { slug: 'x', name: 'X', homepage: 'https://x.test', mode: 'feeds' as const }
  let page = await ingestPage(db, site, await ensureSource(db, site), { url: `https://x.test/${n}`, title: `Council story ${n}`, bodyText: text })
  await connect(db, [page!.id])
  return page!.id
}

async function tagged(db: Awaited<ReturnType<typeof freshDb>>, label: string): Promise<string[]> {
  let tag = (await db.findOne(tags, { where: { pref_label: label } })) as { id: number } | null
  if (!tag) return []
  return (await db.findMany(articleTags, { where: { tag_id: tag.id } })).map((r) => (r as { article_id: string }).article_id).sort()
}

describe('names across articles', () => {
  it('counts a passing mention whichever article is read first', async () => {
    await withFileDb(async (db) => {
      let before = await read(db, 1, `${FILLER}The boats belong to Tern Ferries. ${FILLER}`)
      let about = await read(db, 2, `${FILLER}We spoke to Tern Ferries. A manager at Tern Ferries was pleased. ${FILLER}`)
      let after = await read(db, 3, `${FILLER}The pier is leased to Tern Ferries. ${FILLER}`)
      assert.deepEqual(await tagged(db, 'Tern Ferries'), [before, about, after].sort())
    })
  })

  it('drops paragraphs a site puts on every page', async () => {
    await withFileDb(async (db) => {
      let promo = 'Come to Harbour Expo this autumn. Tickets for Harbour Expo are on sale and Harbour Expo has room for you.'
      for (let n of [1, 2, 3, 4]) await read(db, n, `${FILLER}${FILLER}Story number ${n} ends here.\n\n${promo}`)
      let rows = (await db.findMany(articles, {})) as Array<{ body_text: string }>
      assert.equal(rows.filter((r) => r.body_text.includes('Harbour Expo')).length, 2)
    })
  })
})

describe('update', () => {
  it('reads new articles, falling back to the feed text', async () => {
    await site(async (origin) => {
      let db = await freshDb()
      await ensureSource(db, { slug: 'pier', name: 'Pier', homepage: origin, feedUrl: `${origin}/feed.xml`, mode: 'feeds' })
      let first = await update(db)
      assert.equal(first.queued, 4)
      assert.equal(first.added, 3)
      let rows = (await db.findMany(articles, {})) as Array<{ headline: string; published_at: number; body_text: string }>
      assert.deepEqual(rows.map((r) => r.headline).sort(), ['Pier news blocked', 'Pier news good', 'Pier news script'])
      assert.equal(rows.every((r) => r.published_at === Date.UTC(2026, 11, 7, 10) && r.body_text.includes('Harbour Trust')), true)
      assert.equal((await db.count(links)) > 0, true)
      assert.equal(await db.count(ingestQueue, { where: { status: 'failed' } }), 1)
      assert.equal((await update(db)).queued, 0)
    })
  })

  it('remembers a broken feed, skips fresh and paused ones', async () => {
    await site(async (origin) => {
      let db = await freshDb()
      let good = await ensureSource(db, { slug: 'a', name: 'A', homepage: origin, feedUrl: `${origin}/feed.xml`, mode: 'feeds' })
      let bad = await ensureSource(db, { slug: 'b', name: 'B', homepage: `${origin}/b`, feedUrl: `${origin}/missing`, mode: 'feeds' })
      let r = await checkFeeds(db)
      assert.equal(r.feeds, 2)
      assert.equal(r.queued, 4)
      assert.match(((await db.findOne(sources, { where: { id: bad } })) as { last_error: string }).last_error, /404/)
      assert.equal(((await db.findOne(sources, { where: { id: good } })) as { last_error: string | null }).last_error, null)
      assert.equal((await checkFeeds(db, { minAgeMs: 60_000 })).feeds, 0)
      await db.query(sources).where({ id: bad }).update({ active: 0 })
      assert.equal((await checkFeeds(db)).feeds, 1)
    })
  })
})

describe('discover', () => {
  it('lists a feed once when several addresses lead to it', async () => {
    await site(async (origin) => {
      let found = await discover(`${origin}/feed`)
      assert.deepEqual(found.feeds.map((f) => f.url), [`${origin}/feed.xml`])
    })
  })
})
