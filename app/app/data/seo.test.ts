import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { articleJsonLd, homeJsonLd, sitemapIndex, sitemapUrlset, topicJsonLd, truncate } from './seo.ts'

describe('seo', () => {
  it('truncates descriptions at word boundaries', () => {
    assert.equal(truncate('short', 160), 'short')
    let long = `word ${'x'.repeat(200)}`
    let t = truncate(`lorem ipsum dolor sit amet ${long}`, 40)
    assert.equal(t.length <= 41, true)
    assert.equal(t.endsWith('…'), true)
  })

  it('article JSON-LD parses and carries headline, publisher, keywords', () => {
    let json = JSON.parse(
      articleJsonLd({
        url: 'https://wiki.example/wiki/a1',
        headline: 'Test headline',
        description: 'Test description',
        publishedAt: Date.parse('2026-09-01'),
        sourceName: 'Example Blog',
        tags: ['Claude', 'agents'],
        image: null,
        originalUrl: 'https://example.com/a1',
      }),
    ) as { headline: string; publisher: { name: string }; keywords: string; datePublished: string }
    assert.equal(json.headline, 'Test headline')
    assert.equal(json.publisher.name, 'rssWiki')
    assert.equal(json.keywords, 'Claude, agents')
    assert.equal(json.datePublished.startsWith('2026-09-01'), true)
  })

  it('JSON-LD cannot break out of the script tag', () => {
    let out = articleJsonLd({
      url: 'x',
      headline: 'Evil </script><script>alert(1)',
      description: null,
      publishedAt: null,
      sourceName: null,
      tags: [],
      image: null,
      originalUrl: 'x',
    })
    assert.equal(out.includes('</script><script>'), false)
    assert.equal(JSON.parse(out) !== null, true)
  })

  it('topic JSON-LD carries AboutPage with ItemList positions', () => {
    let json = JSON.parse(
      topicJsonLd({
        url: 'https://wiki.example/topics/Claude',
        label: 'Claude',
        description: 'Model family.',
        items: [{ url: 'https://wiki.example/wiki/a', headline: 'A' }],
      }),
    ) as { mainEntity: { itemListElement: Array<{ position: number }> } }
    assert.equal(json.mainEntity.itemListElement[0].position, 1)
  })

  it('home JSON-LD exposes the site search action', () => {
    let json = JSON.parse(homeJsonLd('https://wiki.example')) as {
      potentialAction: { target: string }
    }
    assert.equal(json.potentialAction.target.includes('/search?q='), true)
  })

  it('sitemap XML escapes locs', () => {
    let xml = sitemapUrlset([{ loc: 'https://wiki.example/wiki/a?x=1&y=2', lastmod: '2026-09-01', changefreq: 'weekly' }])
    assert.equal(xml.includes('&amp;'), true)
    assert.equal(xml.includes('<urlset'), true)
    let index = sitemapIndex('https://wiki.example', ['/sitemaps/articles.xml'])
    assert.equal(index.includes('<sitemapindex'), true)
  })
})
