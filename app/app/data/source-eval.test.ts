import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

import { hostIsPublic, isPublicIp, validateUrl } from './fetch.ts'
import { evaluateSource } from './source-eval.ts'

describe('source-eval', () => {
  it('rejects non-URLs, non-http schemes, and credentialed URLs', () => {
    assert.equal((validateUrl('not a url') as { error: string }).error, 'not a URL')
    assert.equal((validateUrl('ftp://example.com/feed') as { error: string }).error, 'only http(s) URLs')
    assert.equal((validateUrl('https://user:pass@example.com/') as { error: string }).error, 'credentials in URL are not allowed')
    assert.equal((validateUrl('https://example.com/feed') as { url: string }).hasOwnProperty('url'), true)
  })

  it('refuses private, loopback, and special IPs', () => {
    for (let bad of ['127.0.0.1', '10.0.0.5', '172.16.9.9', '172.31.255.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '224.0.0.1', '::1', 'fe80::1', 'fc00::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1']) {
      assert.equal(isPublicIp(bad), false, bad)
    }
    for (let good of ['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.15.0.1', '172.32.0.1', '192.167.1.1', '2606:4700:4700::1111']) {
      assert.equal(isPublicIp(good), true, good)
    }
  })

  it('resolves hosts and rejects unresolvable ones', async () => {
    assert.equal(await hostIsPublic('localhost'), false)
    assert.equal(await hostIsPublic('nonexistent-domain-xyz-12345.invalid'), false)
  })

  it('approves a healthy feed and rejects thin pages (local servers)', async () => {
    let feed = `<?xml version="1.0"?><rss version="2.0"><channel><title>T</title>${'<item><title>Post</title><link>https://example.com/1</link><pubDate>Mon, 01 Sep 2026 00:00:00 GMT</pubDate></item>'.repeat(5)}</channel></rss>`
    // Separate origins: feed discovery probes well-known paths on the
    // SUBMITTED host, so the thin host must not serve a feed or the page
    // would (correctly) onboard as that feed.
    let feedServer = createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/rss+xml' })
      res.end(feed)
    })
    let thinServer = createServer((req, res) => {
      if (req.url === '/thin') {
        res.writeHead(200, { 'Content-Type': 'text/html' })
        res.end('<html><body><p>hi</p></body></html>')
      } else {
        res.writeHead(404)
        res.end('no')
      }
    })
    await new Promise<void>((resolve) => feedServer.listen(0, '127.0.0.1', resolve))
    await new Promise<void>((resolve) => thinServer.listen(0, '127.0.0.1', resolve))
    let feedBase = `http://127.0.0.1:${(feedServer.address() as AddressInfo).port}`
    let thinBase = `http://127.0.0.1:${(thinServer.address() as AddressInfo).port}`
    try {
      let good = await evaluateSource(`${feedBase}/feed.xml`, { allowPrivate: true })
      assert.equal(good.decision, 'approve')
      assert.equal(good.mode, 'feeds')
      assert.equal(good.items >= 3, true)
      let thin = await evaluateSource(`${thinBase}/thin`, { allowPrivate: true })
      assert.equal(thin.decision, 'reject')
      let missing = await evaluateSource(`${thinBase}/nope`, { allowPrivate: true })
      assert.equal(missing.decision, 'reject')
    } finally {
      await new Promise<void>((resolve) => feedServer.close(() => resolve()))
      await new Promise<void>((resolve) => thinServer.close(() => resolve()))
    }
  })

  it('parses single-quoted feed attributes (tbray-style atom)', async () => {
    let feed = `<?xml version='1.0'?><feed><title>T</title>${"<entry><title>Post</title><link href='https://example.com/1' /></entry>".repeat(4)}</feed>`
    let server = createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/atom+xml' })
      res.end(feed)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    let base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    try {
      let v = await evaluateSource(`${base}/ongoing.atom`, { allowPrivate: true })
      assert.equal(v.decision, 'approve')
      assert.equal(v.mode, 'feeds')
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })
  it('refuses loopback without the test flag', async () => {
    let v = await evaluateSource('http://127.0.0.1:9/feed.xml')
    assert.equal(v.decision, 'reject')
  })

  it('onboards a post URL as its host feed when one exists', async () => {
    let feed = `<?xml version="1.0"?><rss version="2.0"><channel><title>T</title>${'<item><title>Post</title><link>https://example.com/1</link></item>'.repeat(4)}</channel></rss>`
    let server = createServer((req, res) => {
      if (req.url === '/feed.xml' || req.url === '/post') {
        let isFeed = req.url === '/feed.xml'
        res.writeHead(200, { 'Content-Type': isFeed ? 'application/rss+xml' : 'text/html' })
        res.end(isFeed ? feed : '<html><body><p>one post</p></body></html>')
      } else {
        res.writeHead(404)
        res.end('no')
      }
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    let base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    try {
      let v = await evaluateSource(`${base}/post`, { allowPrivate: true })
      assert.equal(v.decision, 'approve')
      assert.equal(v.mode, 'feeds')
      assert.equal(v.feedUrl, `${base}/feed.xml`)
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })
})
