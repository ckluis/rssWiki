import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { normalizeUrl, parseFeed } from './ingest.ts'

describe('normalizeUrl', () => {
  it('strips trailing slash, hash, and tracking params', async () => {
    assert.equal(normalizeUrl('https://Example.COM/blog/post/?utm_source=rss#frag'), 'https://example.com/blog/post')
  })

  it('preserves identity query params', async () => {
    assert.equal(
      normalizeUrl('https://www.youtube.com/watch?v=abc123&fbclid=x'),
      'https://www.youtube.com/watch?v=abc123',
    )
    assert.equal(normalizeUrl('https://news.ycombinator.com/item?id=99'), 'https://news.ycombinator.com/item?id=99')
  })

  it('unifies feed and pasted forms of the same article', async () => {
    let fromFeed = normalizeUrl('https://simonwillison.net/2026/Sep/6/dns-scams/')
    let pasted = normalizeUrl('https://simonwillison.net/2026/Sep/6/dns-scams')
    assert.equal(fromFeed, pasted)
  })

  it('keeps ports and drops links that are not http(s)', () => {
    assert.equal(normalizeUrl('https://Example.com:8443/a/?utm_source=x#y'), 'https://example.com:8443/a')
    let xml = '<item><title>Good story here</title><link>https://a.test/?a=1&amp;b=2</link></item><item><title>Bad</title><link>javascript:alert(1)</link></item>'
    let items = parseFeed(xml)
    assert.equal(items.length, 1)
    assert.equal(items[0].url, 'https://a.test/?a=1&b=2')
  })
})
