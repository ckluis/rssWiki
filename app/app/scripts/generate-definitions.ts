// LLM-drafted definitions for ontology concepts lacking curated ones.
/// Dry run (prints drafts, writes nothing):
///   ANTHROPIC_API_KEY=... node --import remix/node-tsx app/scripts/generate-definitions.ts [--limit 10]
/// Apply:
///   ... --apply  (writes definition + definition_source='llm')
///
/// Skips tags that already have curated/llm definitions. Each draft is
/// grounded in the tag's own top articles (headlines + summaries + claims).

import { domain } from '../domain/index.ts'
import { db, ready } from '../data/db.ts'
import { articles, articleTags, claims, tags } from '../data/schema.ts'
import { cliSkipsGraphRefresh, refreshGraphCache } from '../data/graph-cache.ts'

const MODEL = process.env.DEFINITIONS_MODEL ?? 'claude-haiku-5-5'
const API_KEY = process.env.ANTHROPIC_API_KEY ?? ''

interface Draft {
  label: string
  kind: string
  count: number
  definition: string
}

async function candidates(limit: number): Promise<Array<{ id: number; pref_label: string; kind: string; count: number }>> {
  let rows = await db.findMany(tags, {})
  let out: Array<{ id: number; pref_label: string; kind: string; count: number }> = []
  for (let r of rows) {
    let t = r as { id: number; pref_label: string; kind: string; definition: string | null }
    if (t.definition) continue
    let count = await db.count(articleTags, { where: { tag_id: t.id } })
    if (count === 0) continue
    out.push({ id: t.id, pref_label: t.pref_label, kind: t.kind, count })
  }
  return out.sort((a, b) => b.count - a.count).slice(0, limit)
}

async function contextFor(tagId: number): Promise<string> {
  let rels = await db.findMany(articleTags, { where: { tag_id: tagId }, orderBy: ['relevance', 'desc'] })
  let lines: string[] = []
  for (let r of rels.slice(0, 6)) {
    let rr = r as { article_id: string }
    let a = await db.findOne(articles, { where: { id: rr.article_id } })
    if (!a) continue
    let ar = a as { headline: string; summary: string | null }
    lines.push(`- ${ar.headline}${ar.summary ? ` — ${ar.summary.slice(0, 160)}` : ''}`)
    for (let c of await db.findMany(claims, { where: { article_id: rr.article_id } })) {
      lines.push(`  · claim: ${(c as { text: string }).text.slice(0, 160)}`)
    }
  }
  return lines.join('\n').slice(0, 4000)
}

async function draft(label: string, kind: string, context: string): Promise<string> {
  let res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': API_KEY,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 120,
      system:
        `Write a one-sentence, neutral definition of a knowledge-base concept for a personal wiki (${domain.site.title}). No preamble, no quotes, one sentence only, under 30 words.`,
      messages: [{ role: 'user', content: `Concept: "${label}" (kind: ${kind})\nCovered in these wiki excerpts:\n${context}\n\nOne-sentence definition:` }],
    }),
  })
  if (!res.ok) throw new Error(`API ${res.status}: ${(await res.text()).slice(0, 200)}`)
  let json = (await res.json()) as { content: Array<{ type: string; text?: string }> }
  let text = json.content.find((b) => b.type === 'text')?.text?.trim() ?? ''
  return text.replace(/^["']|["']$/g, '')
}

async function main() {
  let limit = Number(process.argv.find((a) => a.startsWith('--limit='))?.split('=')[1] ?? 10)
  let apply = process.argv.includes('--apply')
  await ready()
  let cands = await candidates(apply ? limit : Math.min(limit, 10))
  if (!API_KEY) {
    console.log('No ANTHROPIC_API_KEY — showing what would be drafted (dry run):')
    for (let c of cands) console.log(`  - ${c.pref_label} [${c.kind}, ×${c.count}]`)
    console.log('\nSet ANTHROPIC_API_KEY to generate. Nothing written.')
    return
  }
  for (let c of cands) {
    let ctx = await contextFor(c.id)
    try {
      let definition = await draft(c.pref_label, c.kind, ctx)
      console.log(`\n## ${c.pref_label} [${c.kind}]\n${definition}`)
      if (apply) {
        await db.update(tags, c.id, { definition, definition_source: 'llm' })
        console.log('  → written (source=llm, review pending)')
      }
    } catch (err) {
      console.log(`\n## ${c.pref_label} — FAILED: ${(err as Error).message}`)
    }
  }
  if (!apply) console.log('\nDry run — nothing written. Add --apply to write drafts.')
  // Theme 6: definition writes refresh the graph cache (uniform discipline).
  else if (!cliSkipsGraphRefresh()) await refreshGraphCache(db)
}

await main()
