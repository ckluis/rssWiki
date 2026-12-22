import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { decodeEntities, isHttpUrl } from './html.ts'

describe('html', () => {
  it('decodes named, numeric and astral entities once', () => {
    assert.equal(decodeEntities('It&rsquo;s&nbsp;50&euro; &#128640; &#x1F680;'), 'It’s 50€ 🚀 🚀')
    assert.equal(decodeEntities('&amp;lt;b&amp;gt;'), '&lt;b&gt;')
    assert.equal(decodeEntities('AT&T; &unknown;'), 'AT&T; &unknown;')
  })

  it('accepts only http(s) links', () => {
    assert.equal(isHttpUrl('https://example.com'), true)
    assert.equal(isHttpUrl('javascript:alert(1)'), false)
  })
})
