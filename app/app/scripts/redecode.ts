// Re-decode stored bodies (hex entities the old decoder missed) and
// re-derive claims from the cleaned text. No network.
/// Run: node --import remix/node-tsx app/scripts/redecode.ts [--skip-graph-refresh]

import { db, ready } from '../data/db.ts'
import { articles, claims } from '../data/schema.ts'
import { deriveClaims, deriveSummary } from '../utils/derive.ts'
import { cliSkipsGraphRefresh, refreshGraphCache } from '../data/graph-cache.ts'

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)))
}

async function main() {
  await ready()
  let rows = await db.findMany(articles, {})
  let bodies = 0
  let reclaimed = 0
  for (let r of rows) {
    let a = r as { id: string; body_text: string | null; summary: string | null }
    if (a.body_text && /&#[xX0-9]/.test(a.body_text)) {
      let clean = decodeEntities(a.body_text)
      await db.update(articles, a.id, { body_text: clean, summary: deriveSummary(clean) })
      bodies++
    }
    let existing = await db.findMany(claims, { where: { article_id: a.id } })
    let dirty = existing.some((c) => /&#[xX0-9]/.test((c as { text: string }).text))
    if (dirty) {
      await db.deleteMany(claims, { where: { article_id: a.id } })
      let text = (a.body_text && /&#[xX0-9]/.test(a.body_text) ? decodeEntities(a.body_text) : a.body_text) ?? ''
      for (let c of deriveClaims(text)) {
        await db.create(claims, { article_id: a.id, text: c.text, stance: c.stance, importance: c.importance, quote: c.quote })
      }
      reclaimed++
    }
  }
  console.log(`cleaned ${bodies} bodies, re-derived claims for ${reclaimed} articles`)
  // Theme 6: body/claim writes refresh the graph cache (uniform discipline).
  if (!cliSkipsGraphRefresh()) await refreshGraphCache(db)
}

await main()
