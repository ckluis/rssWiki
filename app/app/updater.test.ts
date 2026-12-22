import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { updateMinutes } from './updater.ts'

describe('update timer', () => {
  it('defaults to hourly, accepts 0 for off, and refuses nonsense', () => {
    assert.equal(updateMinutes(''), 60)
    assert.equal(updateMinutes('15'), 15)
    assert.equal(updateMinutes('0'), 0)
    assert.throws(() => updateMinutes('often'))
    assert.throws(() => updateMinutes('-5'))
  })
})
