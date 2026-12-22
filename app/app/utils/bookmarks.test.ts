// Theme 9 — bookmark parser unit tests (pure functions, no DB).
import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { parseBookmarkHtml, parseBookmarkJson } from './bookmarks.ts'

const SAMPLE_HTML = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
<DT><A HREF="https://simonwillison.net/" ADD_DATE="1757280000">Simon Willison's Weblog</A>
<DT><A HREF="https://karpathy.github.io/">Untitled entry without date</A>
<DT><A HREF="ftp://files.example.com/x">Non-http skipped</A>
</DL><p>`

describe('bookmarks', () => {
  it('parses Netscape bookmark HTML (href, title, ADD_DATE seconds)', () => {
    let items = parseBookmarkHtml(SAMPLE_HTML)
    assert.equal(items.length, 2)
    assert.equal(items[0].url, 'https://simonwillison.net/')
    assert.equal(items[0].title, "Simon Willison's Weblog")
    assert.equal(items[0].addedAt, 1757280000 * 1000)
    assert.equal(items[1].addedAt, undefined)
  })

  it('parses generic bookmark JSON array + {bookmarks} wrapper, ms or s', () => {
    let items = parseBookmarkJson(
      JSON.stringify([
        { href: 'https://karpathy.github.io/', name: 'Karpathy', added_at: 1757366400000 },
        { link: 'https://lilianweng.github.io/', text: 'long text title here', timestamp: 1757452800 },
        { nope: 'no url skipped' },
      ]),
    )
    assert.equal(items.length, 2)
    assert.equal(items[0].url, 'https://karpathy.github.io/')
    assert.equal(items[0].addedAt, 1757366400000)
    assert.equal(items[1].addedAt, 1757452800 * 1000)
    let wrapped = parseBookmarkJson(JSON.stringify({ bookmarks: [{ url: 'https://x.test/a' }] }))
    assert.equal(wrapped.length, 1)
  })

  it('returns [] on invalid JSON', () => {
    assert.equal(parseBookmarkJson('not json{{{').length, 0)
  })
})
