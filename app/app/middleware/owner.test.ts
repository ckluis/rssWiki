import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { denyUnlessOwner, isOwnerRequest, ownerCookieHeader } from './owner.ts'

function req(headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/sources', { headers })
}

describe('owner gate', () => {
  it('stands open without a configured token (local-dev posture)', () => {
    let prev = process.env.RSSWIKI_OWNER_TOKEN
    delete process.env.RSSWIKI_OWNER_TOKEN
    try {
      assert.equal(isOwnerRequest(req()), true)
      assert.equal(denyUnlessOwner(req()), null)
    } finally {
      if (prev !== undefined) process.env.RSSWIKI_OWNER_TOKEN = prev
    }
  })

  it('denies strangers and honors cookie, bearer, and header tokens', () => {
    let prev = process.env.RSSWIKI_OWNER_TOKEN
    process.env.RSSWIKI_OWNER_TOKEN = 'test-owner-secret'
    try {
      assert.equal(isOwnerRequest(req()), false)
      assert.equal(denyUnlessOwner(req())?.status, 403)
      assert.equal(isOwnerRequest(req({ cookie: 'other=1; rsswiki_owner=test-owner-secret' })), true)
      assert.equal(isOwnerRequest(req({ cookie: 'rsswiki_owner=wrong' })), false)
      assert.equal(isOwnerRequest(req({ authorization: 'Bearer test-owner-secret' })), true)
      assert.equal(isOwnerRequest(req({ authorization: 'Bearer wrong' })), false)
      assert.equal(isOwnerRequest(req({ 'x-owner-token': 'test-owner-secret' })), true)
      // Prefix attacks fail the length gate.
      assert.equal(isOwnerRequest(req({ cookie: 'rsswiki_owner=test-owner-secre' })), false)
    } finally {
      if (prev !== undefined) process.env.RSSWIKI_OWNER_TOKEN = prev
      else delete process.env.RSSWIKI_OWNER_TOKEN
    }
  })

  it('emits a clearing cookie for lock', () => {
    assert.equal(ownerCookieHeader('', true).includes('Max-Age=0'), true)
    assert.equal(ownerCookieHeader('x').includes('HttpOnly'), true)
  })
})
