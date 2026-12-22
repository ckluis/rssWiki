import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { bindHost } from './bind.ts'

describe('bindHost', () => {
  it('needs an owner token to listen beyond this computer', () => {
    let prev = process.env.RSSWIKI_OWNER_TOKEN
    try {
      delete process.env.RSSWIKI_OWNER_TOKEN
      assert.equal(bindHost('127.0.0.1'), '127.0.0.1')
      assert.throws(() => bindHost('0.0.0.0'), /RSSWIKI_OWNER_TOKEN/)
      process.env.RSSWIKI_OWNER_TOKEN = 'test-token'
      assert.equal(bindHost('0.0.0.0'), '0.0.0.0')
    } finally {
      if (prev === undefined) delete process.env.RSSWIKI_OWNER_TOKEN
      else process.env.RSSWIKI_OWNER_TOKEN = prev
    }
  })
})
