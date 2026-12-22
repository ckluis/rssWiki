import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { extractImages } from './derive.ts'

const PAGE = 'https://example.com/blog/post'

describe('extractImages', () => {
  it('prefers og:image, falls back to twitter:image', () => {
    let html = `<html><head>
      <meta name="twitter:image" content="https://cdn.example.com/tw.jpg" />
      <meta property="og:image" content="https://cdn.example.com/og.jpg" />
      </head><body></body></html>`
    let out = extractImages(html, PAGE)
    assert.equal(out.cover, 'https://cdn.example.com/og.jpg')
    html = `<html><head><meta name="twitter:image" content="https://cdn.example.com/tw.jpg" /></head><body></body></html>`
    assert.equal(extractImages(html, PAGE).cover, 'https://cdn.example.com/tw.jpg')
  })

  it('resolves relative URLs against the page URL', () => {
    let html = `<html><head><meta property="og:image" content="/img/cover.png" /></head>
      <body><article><p>${'x '.repeat(300)}</p><img src="pic/a.jpg" alt="A pec" /></article></body></html>`
    let out = extractImages(html, PAGE)
    assert.equal(out.cover, 'https://example.com/img/cover.png')
    assert.equal(out.images[0].url, 'https://example.com/blog/pic/a.jpg')
    assert.equal(out.images[0].alt, 'A pec')
  })

  it('skips data URIs, pixels, tiny and hidden images; caps at 3', () => {
    let html = `<html><body>
      <img src="data:image/gif;base64,AAAA" alt="inline" />
      <img src="/t.gif" width="1" height="1" />
      <img src="/spacer.png" width="10" height="10" />
      <img src="/hidden.jpg" style="display:none" />
      <img src="/a.jpg" alt="a" /><img src="/b.jpg" /><img src="/c.jpg" /><img src="/d.jpg" />
      </body></html>`
    let out = extractImages(html, PAGE)
    assert.equal(out.cover, null)
    assert.equal(out.images.length, 3)
    assert.equal(out.images.map((i) => i.url).join(','), 'https://example.com/a.jpg,https://example.com/b.jpg,https://example.com/c.jpg')
  })

  it('dedupes the cover out of in-body images', () => {
    let html = `<html><head><meta property="og:image" content="https://cdn.example.com/og.jpg" /></head>
      <body><img src="https://cdn.example.com/og.jpg" /><img src="/other.jpg" /></body></html>`
    let out = extractImages(html, PAGE)
    assert.equal(out.images.length, 1)
    assert.equal(out.images[0].url, 'https://example.com/other.jpg')
  })
})
