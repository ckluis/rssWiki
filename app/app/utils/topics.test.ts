import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { clampRelevance, dedupeTopics, normalizeLabel, rankScore } from './topics.ts'

describe('topics', () => {
  it('normalizes labels', () => {
    assert.equal(normalizeLabel('  Large   Language Models '), 'large language models')
  })

  it('clamps relevance to 0..1', () => {
    assert.equal(clampRelevance(1.4), 1)
    assert.equal(clampRelevance(-0.2), 0)
    assert.equal(clampRelevance(0.456), 0.46)
  })

  it('dedupes topics keeping highest relevance', () => {
    let out = dedupeTopics([
      { prefLabel: 'AI', relevance: 0.4, origin: 'iptc' },
      { prefLabel: ' ai ', relevance: 0.9, origin: 'llm' },
      { prefLabel: 'Economy', relevance: 0.7, origin: 'iptc' },
    ])
    assert.equal(out.length, 2)
    assert.equal(out[0].prefLabel, 'ai')
    assert.equal(out[0].relevance, 0.9)
  })

  it('ranks topical relevance above weak semantic matches', () => {
    let topical = rankScore({ semantic: 0.2, topicalRelevance: 0.95, frecency: 0, recency: 0.5, sourceTrust: 0.5 })
    let generic = rankScore({ semantic: 0.5, topicalRelevance: 0.1, frecency: 0, recency: 0.5, sourceTrust: 0.5 })
    assert.equal(topical > generic, true)
  })
})
