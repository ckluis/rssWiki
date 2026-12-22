// Pure helpers for topical-relevance tagging.
// No router, no Response, no imports from actions — testable in isolation.

export interface TopicCandidate {
  prefLabel: string
  relevance: number
  origin: 'iptc' | 'llm' | 'user' | 'rss'
  iptcId?: string
  qid?: string
}

export function normalizeLabel(label: string): string {
  return label.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function clampRelevance(value: number): number {
  if (Number.isNaN(value)) return 0
  return Math.min(1, Math.max(0, Math.round(value * 100) / 100))
}

/**
 * Merge duplicate topic candidates (case/whitespace-insensitive),
 * keeping the highest relevance and preferring user > llm > iptc.
 */
export function dedupeTopics(candidates: TopicCandidate[]): TopicCandidate[] {
  let rank: Record<TopicCandidate['origin'], number> = { user: 0, llm: 1, rss: 2, iptc: 3 }
  let byLabel = new Map<string, TopicCandidate>()
  for (let c of candidates) {
    let key = normalizeLabel(c.prefLabel)
    if (!key) continue
    let existing = byLabel.get(key)
    if (!existing) {
      byLabel.set(key, { ...c, prefLabel: c.prefLabel.trim(), relevance: clampRelevance(c.relevance) })
      continue
    }
    let relevance = Math.max(existing.relevance, clampRelevance(c.relevance))
    let winner = rank[c.origin] < rank[existing.origin] ? c : existing
    byLabel.set(key, { ...winner, prefLabel: winner.prefLabel.trim(), relevance })
  }
  return [...byLabel.values()].sort((a, b) => b.relevance - a.relevance)
}

/**
 * Score used by cmd+k: semantic base blended with topical relevance,
 * frecency, recency, source trust. Pure so ranking stays testable.
 */
export function rankScore(input: {
  semantic: number
  topicalRelevance: number
  frecency: number
  recency: number
  sourceTrust: number
}): number {
  let s = (v: number) => Math.min(1, Math.max(0, v))
  return (
    0.4 * s(input.semantic) +
    0.25 * s(input.topicalRelevance) +
    0.15 * s(input.frecency) +
    0.1 * s(input.recency) +
    0.1 * s(input.sourceTrust)
  )
}
