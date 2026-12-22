import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { channelTitle, feedLinksFromHtml, pageTitle, sitemapLocs, wellKnownFeeds } from './discover.ts'

describe('discovery', () => {
  it('extracts alternate feed links and resolves relative hrefs', async () => {
    let html = `<html><head>
      <link rel="alternate" type="application/rss+xml" title="Blog" href="/blog/feed.xml" />
      <link rel="alternate" type="application/atom+xml" href="https://cdn.example.com/atom" />
      <link rel="stylesheet" href="/style.css" />
      <link rel="alternate" type="text/html" href="/other" />
    </head></html>`
    let links = feedLinksFromHtml(html, 'https://example.com/posts/1')
    assert.equal(links.length, 2)
    assert.equal(links[0], 'https://example.com/blog/feed.xml')
    assert.equal(links[1], 'https://cdn.example.com/atom')
  })

  it('ignores data URIs and dedupes', async () => {
    let html = `<link rel="alternate" type="application/rss+xml" href="/f.xml" /><link rel="alternate" type="application/rss+xml" href="/f.xml" /><link rel="alternate" type="application/rss+xml" href="data:text/xml,hi" />`
    assert.equal(feedLinksFromHtml(html, 'https://example.com/').length, 1)
  })

  it('builds well-known feed guesses', async () => {
    let guesses = wellKnownFeeds('https://example.com')
    assert.equal(guesses.includes('https://example.com/feed.xml'), true)
    assert.equal(guesses.includes('https://example.com/rss.xml'), true)
    assert.equal(guesses.length > 3, true)
  })

  it('reads sitemap locs from urlset and index', async () => {
    let xml = `<?xml version="1.0"?><urlset><url><loc>https://example.com/a</loc></url><url><loc> https://example.com/b </loc></url></urlset>`
    assert.equal(sitemapLocs(xml).length, 2)
    let index = `<sitemapindex><sitemap><loc>https://example.com/s1.xml</loc></sitemap></sitemapindex>`
    assert.equal(sitemapLocs(index)[0], 'https://example.com/s1.xml')
  })

  it('prefers og:title for page titles', async () => {
    let html = `<html><head><meta property="og:title" content="Real Title" /><title>Real Title | Site</title></head></html>`
    assert.equal(pageTitle(html), 'Real Title')
  })

  it('reads channel titles from rss and atom', async () => {
    assert.equal(channelTitle(`<rss><channel><title><![CDATA[My Blog]]></title></channel></rss>`), 'My Blog')
    assert.equal(channelTitle(`<feed><title>Atom Blog</title></feed>`), 'Atom Blog')
  })
})
