import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { currentWeekId, weekBounds, weekIdFor } from './digest.ts'

describe('digest weeks', () => {
  it('computes ISO week ids (Monday-start)', () => {
    // 2026-09-16 is a Wednesday.
    assert.equal(weekIdFor(Date.UTC(2026, 8, 16)), '2026-W38')
    // Monday and Sunday of the same week agree.
    assert.equal(weekIdFor(Date.UTC(2026, 8, 14)), '2026-W38')
    assert.equal(weekIdFor(Date.UTC(2026, 8, 20)), '2026-W38')
    // Year boundary: 2026-01-01 (Thursday) is W01, 2025-12-28 (Sunday) is 2025-W52.
    assert.equal(weekIdFor(Date.UTC(2026, 0, 1)), '2026-W01')
    assert.equal(weekIdFor(Date.UTC(2025, 11, 28)), '2025-W52')
  })

  it('resolves week bounds to Monday 00:00 UTC spans', () => {
    let [start, end] = weekBounds('2026-W38')
    assert.equal(new Date(start).toISOString(), '2026-09-14T00:00:00.000Z')
    assert.equal(new Date(end).toISOString(), '2026-09-21T00:00:00.000Z')
    assert.equal(new Date(start).getUTCDay(), 1)
    // Round-trip: every day in the span maps back to the id.
    for (let d = 0; d < 7; d++) {
      assert.equal(weekIdFor(start + d * 86400000), '2026-W38')
    }
  })

  it('rejects malformed week ids', () => {
    let threw = false
    try {
      weekBounds('not-a-week')
    } catch {
      threw = true
    }
    assert.equal(threw, true)
  })

  it('currentWeekId matches weekIdFor(now)', () => {
    assert.equal(currentWeekId(), weekIdFor(Date.now()))
  })
})
