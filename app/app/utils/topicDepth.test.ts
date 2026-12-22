import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { bucketHistogram, composeBrief, dedupeTopClaims, rankTopicalClaims, topVoices, versionTimeline } from './topicDepth.ts'

describe('topicDepth', () => {
  it('dedupes claims by lowercase first-60-char key, importance first', () => {
    let pad = 'x'.repeat(80)
    let rows = [
      { text: `Hello world claim one ${pad}`, stance: 'fact', importance: 0.6, articleId: 'b', headline: 'B' },
      { text: `HELLO WORLD CLAIM ONE ${pad}`, stance: 'opinion', importance: 0.9, articleId: 'a', headline: 'A' },
      { text: 'An entirely different claim about evals and benchmarks here.', stance: 'fact', importance: 0.7, articleId: 'c', headline: 'C' },
    ]
    let top = dedupeTopClaims(rows, 5)
    assert.equal(top.length, 2)
    assert.equal(top[0].articleId, 'a')
    assert.equal(top[1].articleId, 'c')
  })

  it('caps claims at the limit', () => {
    let rows = Array.from({ length: 10 }, (_, i) => ({
      text: `Distinct claim number ${i} about models and releases today.`,
      stance: 'fact',
      importance: 0.5 + i / 100,
      articleId: `id-${i}`,
      headline: `H${i}`,
    }))
    assert.equal(dedupeTopClaims(rows, 5).length, 5)
  })

  it('buckets timestamps into 12 calendar months', () => {
    let now = new Date(2026, 8, 8).getTime()
    let stamps = [
      new Date(2026, 8, 1).getTime(),
      new Date(2026, 8, 2).getTime(),
      new Date(2026, 7, 15).getTime(),
      new Date(2024, 0, 1).getTime(),
    ]
    let buckets = bucketHistogram(stamps, now, 12)
    assert.equal(buckets.length, 12)
    assert.equal(buckets[11].count, 2)
    assert.equal(buckets[10].count, 1)
    assert.equal(buckets.reduce((n, b) => n + b.count, 0), 3)
  })

  it('ranks voices with counts and folds blanks into unknown', () => {
    let out = topVoices(['A', 'B', 'A', null, '', 'B', 'A'], 6)
    assert.equal(out[0].name, 'A')
    assert.equal(out[0].count, 3)
    assert.equal(out.find((v) => v.name === 'unknown')?.count, 2)
  })

  it('returns empty when no version labels exist', () => {
    assert.equal(versionTimeline([{ label: 'research', count: 4 }], [{ label: 'policy', count: 2 }]).length, 0)
  })

  it('rankTopicalClaims boosts claims mentioning topic terms', () => {
    let rows = [
      { text: 'The company announced record quarterly revenue growth today overall.', stance: 'fact', importance: 0.95, articleId: 'a', headline: 'A' },
      { text: 'Claude Opus 4.8 leads the finance agent benchmark with a new state of the art result.', stance: 'fact', importance: 0.7, articleId: 'b', headline: 'B' },
    ]
    let top = rankTopicalClaims(rows, ['Anthropic', 'Opus', 'Claude'], 5)
    assert.equal(top[0].articleId, 'b')
    assert.equal(top.length, 2)
  })

  it('rankTopicalClaims with no terms behaves like importance ranking', () => {
    let rows = [
      { text: 'Lower importance claim here for testing purposes only today.', stance: 'fact', importance: 0.5, articleId: 'a', headline: 'A' },
      { text: 'Higher importance claim here for testing purposes only today.', stance: 'fact', importance: 0.9, articleId: 'b', headline: 'B' },
    ]
    assert.equal(rankTopicalClaims(rows, [], 5)[0].articleId, 'b')
  })

  it('rankTopicalClaims guarantees one non-fact voice when available', () => {
    let rows = [
      { text: 'First fact claim about models and benchmarks today here.', stance: 'fact', importance: 0.95, articleId: 'a', headline: 'A' },
      { text: 'Second fact claim about models and benchmarks today here.', stance: 'fact', importance: 0.9, articleId: 'b', headline: 'B' },
      { text: 'Third fact claim about models and benchmarks today here.', stance: 'fact', importance: 0.85, articleId: 'c', headline: 'C' },
      { text: 'A prediction that open models will dominate enterprise by next year.', stance: 'prediction', importance: 0.6, articleId: 'd', headline: 'D' },
    ]
    let top = rankTopicalClaims(rows, [], 3)
    assert.equal(top.length, 3)
    assert.equal(top.some((r) => r.stance === 'prediction'), true)
  })

  it('composeBrief falls back to the theme form without members', () => {
    let brief = composeBrief({
      label: 'AI safety',
      kind: 'topic',
      articleCount: 580,
      members: [],
      latestHeadline: null,
      latestAt: null,
      coTopics: ['policy'],
    })
    assert.equal(brief.includes('recurring theme across 580 articles'), true)
    assert.equal(brief.includes('policy'), true)
  })
})
