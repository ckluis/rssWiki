import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { toAixMarkdown } from './aix.ts'

describe('aix bundle', () => {
  it('emits AIX L2 frontmatter that stays valid OKF', () => {
    let md = toAixMarkdown({
      id: 'fed-holds-rates',
      headline: 'Fed holds rates',
      urlCanonical: 'https://ex.com/fed',
      sourceUrl: 'https://ex.com/fed',
      generatedAt: '2026-09-07T08:00:00Z',
      tags: [{ prefLabel: 'central banking', relevance: 0.92 }],
      links: [{ rel: 'describes', to: 'federal-reserve' }],
    })
    assert.match(md, /type: Article/)
    assert.match(md, /id: fed-holds-rates/)
    assert.match(md, /rel: describes/)
    // compat rule: every typed link mirrored by a body link
    assert.match(md, /\[federal-reserve\]\(\.\/federal-reserve\.md\)/)
    assert.match(md, /topical_relevance:/)
  })
})
