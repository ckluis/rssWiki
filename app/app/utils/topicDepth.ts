// Pure computed-section helpers for Theme 4 topic depth.
// No fetch, no DB — testable in isolation. DB access lives in
// app/data/queries.ts (getTopic) and app/data/analytics.ts (raw SQL).

import { domain } from '../domain/index.ts'
import { isVersionedLabel } from './derive.ts'

export interface ClaimRow {
  text: string
  stance: string
  importance: number
  articleId: string
  headline: string
}

/** Top-N claims: importance-ranked, deduped by lowercase first-60-char key
 *  (same pattern as the homeStats featured computation). All stances kept —
 *  callers render stance badges. */
export function dedupeTopClaims(rows: ClaimRow[], limit = 5): ClaimRow[] {
  return rankTopicalClaims(rows, [], limit)
}

/** Topical claim ranking: importance × (1 + distinct topic-term hits).
 *  Terms are the topic label, its member models, and top co-topics —
 *  without them the section fills with high-importance press-release
 *  boilerplate that happens to sit in a topic article. Dedupe identical. */
export function rankTopicalClaims(rows: ClaimRow[], terms: string[], limit = 5): ClaimRow[] {
  let needles = [...new Set(terms.map((t) => t.toLowerCase().trim()).filter((t) => t.length >= 3))]
  let scored = rows.map((r) => {
    let lower = r.text.toLowerCase()
    let hits = 0
    for (let n of needles) {
      if (lower.includes(n)) hits++
    }
    return { row: r, score: r.importance * (1 + hits) }
  })
  scored.sort((a, b) => b.score - a.score)
  let seen = new Set<string>()
  let out: ClaimRow[] = []
  for (let s of scored) {
    if (out.length >= limit) break
    let key = s.row.text.toLowerCase().slice(0, 60)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(s.row)
  }
  // Stance mix: a wall of five facts reads like a press release. When the
  // pool holds opinions or predictions, guarantee one dissenting voice by
  // swapping the weakest pick for the best-scoring non-fact.
  if (out.length >= 2 && out.every((r) => r.stance === 'fact')) {
    let alt = scored.find((s) => s.row.stance !== 'fact' && !out.includes(s.row))
    if (alt) out[out.length - 1] = alt.row
  }
  return out
}

export interface HistBucket {
  key: string
  label: string
  count: number
}

/** 12-month histogram over article timestamps (published_at ?? fetched_at).
 *  Buckets are calendar months, oldest → newest. */
export function bucketHistogram(stamps: number[], now = Date.now(), months = 12): HistBucket[] {
  let base = new Date(now)
  let buckets: HistBucket[] = []
  for (let i = months - 1; i >= 0; i--) {
    let d = new Date(base.getFullYear(), base.getMonth() - i, 1)
    let key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    let label = d.toLocaleString('en-US', { month: 'short' })
    buckets.push({ key, label, count: 0 })
  }
  let byKey = new Map(buckets.map((b) => [b.key, b]))
  for (let s of stamps) {
    let d = new Date(s)
    if (Number.isNaN(d.getTime())) continue
    let key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    let b = byKey.get(key)
    if (b) b.count++
  }
  return buckets
}

/** Top sources by article count within a topic. Null/empty names fold into
 *  'unknown' so counts always reconcile with the article total. */
export function topVoices(names: Array<string | null>, limit = 6): Array<{ name: string; count: number }> {
  let counts = new Map<string, number>()
  for (let n of names) {
    let key = n?.trim() ? n!.trim() : 'unknown'
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
}

// Natural version order used for single-family strips (Leaf 4 → 4.1 → 5).
// Cross-family mixes sort by coverage instead — versionCompare is
// meaningless across families.
function versionNum(label: string): number[] | null {
  let m = label.match(/(\d+(?:\.\d+)*)\s*$/)
  return m ? m[1].split('.').map(Number) : null
}

/** Version timeline strip. Single-family version runs (from hierarchy
 *  narrower) sort in natural version order; otherwise — e.g. plain topics
 *  like "solar power" — fall back to the top co-occurring version labels by
 *  coverage. Returns [] only when no version labels exist at all, in which
 *  case the caller omits the section. */
export function versionTimeline(
  narrower: Array<{ label: string; count: number }>,
  cooccurring: Array<{ label: string; count: number }>,
  limit = 8,
): Array<{ label: string; count: number }> {
  let narrowVersions = narrower.filter((n) => isVersionedLabel(n.label))
  if (narrowVersions.length >= 2) {
    return narrowVersions
      .slice()
      .sort((a, b) => {
        let va = versionNum(a.label)
        let vb = versionNum(b.label)
        if (va && vb) {
          for (let i = 0; i < Math.max(va.length, vb.length); i++) {
            let d = (va[i] ?? 0) - (vb[i] ?? 0)
            if (d !== 0) return d
          }
        }
        return a.label.localeCompare(b.label)
      })
      .slice(0, limit)
  }
  let have = new Set(narrowVersions.map((n) => n.label))
  let mixed = [
    ...narrowVersions,
    ...cooccurring.filter((c) => isVersionedLabel(c.label) && !have.has(c.label)),
  ]
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
  return mixed
}

// Natural version order: Leaf 3 < Leaf 4 < Leaf 4.5 < Leaf 5.
export function versionCompare(a: { label: string }, b: { label: string }): number {
  let va = a.label.match(/(\d+(?:\.\d+)*)\s*$/)?.[1]
  let vb = b.label.match(/(\d+(?:\.\d+)*)\s*$/)?.[1]
  if (va && vb && va !== vb) {
    let pa = va.split('.').map(Number)
    let pb = vb.split('.').map(Number)
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      let d = (pa[i] ?? 0) - (pb[i] ?? 0)
      if (d !== 0) return d
    }
  }
  return a.label.localeCompare(b.label)
}

export interface BriefMember {
  label: string
  count: number
}

export interface BriefInput {
  label: string
  kind: string
  articleCount: number
  members: BriefMember[]
  latestHeadline: string | null
  latestAt: number | null
  coTopics: string[]
}

function fmtDate(ms: number | null): string {
  if (!ms) return ''
  return new Date(ms).toISOString().slice(0, 7)
}

/** Composed topic brief — the paragraph a curated definition doesn't give:
 *  what the entity builds/contains, how coverage splits, what's newest.
 *  Purely computed; topics with members get the rich form. */
export function composeBrief(input: BriefInput): string {
  let { label, kind, articleCount, members, latestHeadline, latestAt, coTopics } = input
  let articles = articleCount === 1 ? '1 article' : `${articleCount.toLocaleString()} articles`
  let when = latestAt ? ` ${fmtDate(latestAt)}` : ''
  if (members.length > 0) {
    let top = members.slice(0, 4)
    let parts = top.map((m) => `${m.label} (${m.count.toLocaleString()})`)
    let rest = members.length > top.length ? `, plus ${members.length - top.length} more` : ''
    let latest = latestHeadline ? ` Latest${when}: ${latestHeadline}` : ''
    let alongside = coTopics.length > 0 ? ` Most covered alongside ${coTopics.slice(0, 3).join(', ')}.` : ''
    let verb = domain.kinds.verbs[kind] ?? 'covers'
    return `${label} is tracked across ${articles} here and ${verb} ${parts.join(', ')}${rest}.${latest}${alongside}`
  }
  let latest = latestHeadline ? ` Latest${when}: ${latestHeadline}.` : ''
  let alongside = coTopics.length > 0 ? ` Most often covered alongside ${coTopics.slice(0, 3).join(', ')}.` : ''
  return `${label} is a recurring theme across ${articles}.${latest}${alongside}`
}
