import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { db } from './data/db.ts'
import { ensureSource } from './data/ingest.ts'
import { router } from './router.ts'
import { routes } from './routes.ts'

// Undici rejects relative Request inputs — resolve hrefs against a dummy
// origin (the router only reads path + query).
function req(href: string, init?: RequestInit): Request {
  return new Request(new URL(href, 'http://localhost'), init)
}

describe('rssWiki routes', () => {
  it('renders home with counts', async () => {
    let res = await router.fetch(req(routes.home.href(), { headers: { Accept: 'text/html' } }))
    assert.equal(res.status, 200)
    let html = await res.text()
    assert.match(html, /rssWiki/)
  })

  it('lists, pauses and resumes a source', async () => {
    let id = await ensureSource(db, { slug: 't', name: 'Test Feed', homepage: 'https://example.com', feedUrl: 'https://example.com/feed', mode: 'feeds' })
    let list = async () => (await router.fetch(req(routes.sources.index.href()))).text()
    assert.match(await list(), /Test Feed/)
    assert.equal((await router.fetch(req(routes.sources.pause.href({ id: String(id) }), { method: 'POST' }))).status, 303)
    assert.match(await list(), /paused/)
    assert.equal((await router.fetch(req(routes.sources.resume.href({ id: String(id) }), { method: 'POST' }))).status, 303)
    assert.equal((await list()).includes('paused'), false)
  })

  it('refuses to add an address that is not public', async () => {
    let form = new FormData()
    form.set('url', 'ftp://example.com')
    let res = await router.fetch(req(routes.sources.create.href(), { method: 'POST', body: form }))
    assert.equal(res.status, 400)
  })

  it('search API returns grouped articles+topics', async () => {
    let res = await router.fetch(req(`${routes.api.search.href()}?q=test`, { headers: { Accept: 'application/json' } }))
    assert.equal(res.status, 200)
    let json = (await res.json()) as { articles: unknown[]; topics: unknown[] }
    assert.equal(Array.isArray(json.articles), true)
    assert.equal(Array.isArray(json.topics), true)
    let scoped = await router.fetch(
      req(`${routes.api.search.href()}?q=test&scope=topics`, { headers: { Accept: 'application/json' } }),
    )
    let scopedJson = (await scoped.json()) as { articles: unknown[]; topics: unknown[] }
    assert.equal(scopedJson.articles.length, 0)
  })

  it('topics index renders and unknown topic 404s', async () => {
    let index = await router.fetch(req(routes.topics.index.href()))
    assert.equal(index.status, 200)
    assert.match(await index.text(), /Topics/)
    let missing = await router.fetch(req(routes.topics.show.href({ tag: 'no-such-topic-xyz' })))
    assert.equal(missing.status, 404)
  })

  it('topic page filters by q and with', async () => {
    let { seedArticle } = await import('./data/queries.ts')
    let { db } = await import('./data/db.ts')
    await seedArticle(db, {
      id: 'filter-test-safety',
      headline: 'Frontier safety evals advance',
      urlCanonical: 'https://example.com/filter-safety',
      summary: 'Safety evals for frontier models.',
      topics: [{ label: 'FilterTopic', relevance: 0.9 }],
    })
    await seedArticle(db, {
      id: 'filter-test-unrelated',
      headline: 'Unrelated cooking post',
      urlCanonical: 'https://example.com/filter-cooking',
      topics: [{ label: 'FilterTopic', relevance: 0.8 }],
    })
    let all = await router.fetch(req(routes.topics.show.href({ tag: 'FilterTopic' })))
    assert.equal(all.status, 200)
    let allHtml = await all.text()
    assert.match(allHtml, /Frontier safety evals advance/)
    let filtered = await router.fetch(req(`${routes.topics.show.href({ tag: 'FilterTopic' })}?q=safety`))
    let filteredHtml = await filtered.text()
    assert.match(filteredHtml, /Frontier safety evals advance/)
    assert.equal(filteredHtml.includes('Unrelated cooking post'), false)
  })

  it('fetch-now on missing source 404s', async () => {
    let res = await router.fetch(
      req(routes.sources.fetch.href({ id: '999999' }), { method: 'POST' }),
    )
    assert.equal(res.status, 404)
  })

  it('search page renders with facets', async () => {
    let res = await router.fetch(req(`${routes.search.href()}?q=test`))
    assert.equal(res.status, 200)
    let html = await res.text()
    assert.match(html, /Search/)
    assert.match(html, /Sources/)
  })

  it('wiki index paginates 50 per page', async () => {
    let first = await router.fetch(req(routes.wiki.index.href()))
    assert.equal(first.status, 200)
    assert.match(await first.text(), /page 1 of/)
    let clamped = await router.fetch(req(`${routes.wiki.index.href()}?page=999999`))
    assert.equal(clamped.status, 200)
    let clampedHtml = await clamped.text()
    assert.match(clampedHtml, /page \d+ of \d+/)
    assert.equal(clampedHtml.includes('page 999999 of'), false)
  })

  it('allTags counts assignments without per-tag queries', async () => {
    let { allTags, seedArticle } = await import('./data/queries.ts')
    let { db } = await import('./data/db.ts')
    await seedArticle(db, {
      id: 'count-test-one',
      headline: 'Count test one',
      urlCanonical: 'https://example.com/count-one',
      topics: [{ label: 'CountProbe', relevance: 0.9 }],
    })
    await seedArticle(db, {
      id: 'count-test-two',
      headline: 'Count test two',
      urlCanonical: 'https://example.com/count-two',
      topics: [{ label: 'CountProbe', relevance: 0.7 }],
    })
    let tagList = await allTags(db)
    let probe = tagList.find((t) => t.label === 'CountProbe')
    assert.equal(probe?.count, 2)
  })

  it('week index renders with no digests', async () => {
    let res = await router.fetch(req('/week'))
    assert.equal(res.status, 200)
    assert.match(await res.text(), /This Week/)
  })

  it('unknown weeks 404', async () => {
    let res = await router.fetch(req('/week/2026-W99'))
    assert.equal(res.status, 404)
    let bad = await router.fetch(req('/week/not-a-week'))
    assert.equal(bad.status, 404)
  })

  it('source suggestions validate without fetching', async () => {
    let bad = await router.fetch(
      req('/sources/suggest', { method: 'POST', body: (() => { let f = new FormData(); f.set('url', 'not a url'); return f })() }),
    )
    assert.equal(bad.status, 400)
    let ok = await router.fetch(
      req('/sources/suggest', { method: 'POST', body: (() => { let f = new FormData(); f.set('url', 'https://suggest-example.invalid/feed.xml'); f.set('name', 'Example'); return f })() }),
    )
    assert.equal(ok.status, 200)
    assert.match(await ok.text(), /Suggested/)
    let dupe = await router.fetch(
      req('/sources/suggest', { method: 'POST', body: (() => { let f = new FormData(); f.set('url', 'https://suggest-example.invalid/feed.xml'); return f })() }),
    )
    assert.equal(dupe.status, 400)
  })

  it('mutations require the owner token when configured', async () => {
    let prev = process.env.RSSWIKI_OWNER_TOKEN
    process.env.RSSWIKI_OWNER_TOKEN = 'route-test-secret'
    try {
      let form = new FormData()
      form.set('name', 'X')
      form.set('homepage', 'https://example.com')
      form.set('ingestMode', 'feeds')
      let created = await router.fetch(req('/sources', { method: 'POST', body: form }))
      assert.equal(created.status, 403)
      let drained = await router.fetch(req('/queue/process', { method: 'POST' }))
      assert.equal(drained.status, 403)
      let apiForm = new FormData()
      apiForm.set('url', 'https://example.com/x')
      let api = await router.fetch(req('/api/ingest/page', { method: 'POST', body: apiForm }))
      assert.equal(api.status, 403)
      // Unlock with the token, then the same cookie passes.
      let unlockForm = new FormData()
      unlockForm.set('token', 'route-test-secret')
      let unlocked = await router.fetch(req('/owner/unlock', { method: 'POST', body: unlockForm }))
      assert.equal(unlocked.status, 303)
      let cookie = (unlocked.headers.get('set-cookie') ?? '').split(';')[0]
      assert.match(cookie, /rsswiki_owner=/)
      let authed = await router.fetch(req('/queue/process', { method: 'POST', headers: { cookie } }))
      assert.equal(authed.status !== 403, true)
    } finally {
      if (prev !== undefined) process.env.RSSWIKI_OWNER_TOKEN = prev
      else delete process.env.RSSWIKI_OWNER_TOKEN
    }
  })

  it('search API honors from filter', async () => {
    let res = await router.fetch(
      req(`${routes.api.search.href()}?q=test&from=definitely-not-a-source`, {
        headers: { Accept: 'application/json' },
      }),
    )
    let json = (await res.json()) as { articles: unknown[] }
    assert.equal(json.articles.length, 0)
  })

  it('search API caps articles at 25', async () => {
    let { seedArticle, SEARCH_RESULT_CAP } = await import('./data/queries.ts')
    let { db } = await import('./data/db.ts')
    for (let i = 0; i < 30; i++) {
      await seedArticle(db, {
        id: `cap-test-${i}`,
        headline: `CapProbeZzx headline number ${i}`,
        urlCanonical: `https://example.com/cap-${i}`,
        summary: 'CapProbeZzx summary body.',
        topics: [{ label: 'CapProbeTag', relevance: 0.9 }],
      })
    }
    let res = await router.fetch(
      req(`${routes.api.search.href()}?q=capprobezzx`, { headers: { Accept: 'application/json' } }),
    )
    assert.equal(res.status, 200)
    let json = (await res.json()) as { articles: unknown[] }
    assert.equal(json.articles.length <= SEARCH_RESULT_CAP, true)
    assert.equal(json.articles.length, SEARCH_RESULT_CAP)
  })
})
