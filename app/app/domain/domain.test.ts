import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { allMigrations } from '../data/migrations.ts'
import { domainId } from './active.ts'
import { domain } from './index.ts'

// Runs against whichever domain RSSWIKI_DOMAIN selects.
describe('active domain', () => {
  it('is the one RSSWIKI_DOMAIN names', () => {
    assert.equal(domain.id, domainId)
  })

  it('has unique feed slugs', () => {
    let slugs = domain.feeds.map((f) => f.slug)
    assert.equal(new Set(slugs).size, slugs.length)
  })

  it('has unique migration ids', async () => {
    let ids = (await allMigrations()).map((m) => m.id)
    assert.equal(new Set(ids).size, ids.length)
  })
})
