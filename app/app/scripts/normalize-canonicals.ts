// One-time hygiene: normalize stored url_canonical to the shared
// normalizeUrl form (trailing slash / tracking / case) and merge rows that
// collapse onto the same canonical (feed-form vs pasted-form dupes).
// Dry run by default; --write applies.
// Run: node --import remix/node-tsx app/scripts/normalize-canonicals.ts [--write]

import { db, ready } from '../data/db.ts'
import { normalizeUrl } from '../data/ingest.ts'
import { articles, articleImages, articleTags, claims, ingestQueue, links } from '../data/schema.ts'

async function repoint(table: 'tags' | 'claims' | 'images' | 'links-from' | 'links-to', from: string, to: string) {
  if (table === 'tags') {
    for (let r of await db.findMany(articleTags, { where: { article_id: from } })) {
      let rr = r as { tag_id: number; relevance: number; origin: string }
      let clash = await db.findOne(articleTags, { where: { article_id: to, tag_id: rr.tag_id } })
      if (!clash) await db.create(articleTags, { article_id: to, tag_id: rr.tag_id, relevance: rr.relevance, origin: rr.origin })
    }
    await db.deleteMany(articleTags, { where: { article_id: from } })
  } else if (table === 'claims') {
    for (let r of await db.findMany(claims, { where: { article_id: from } })) {
      let c = r as { text: string; stance: string; importance: number | null; quote: string | null }
      await db.create(claims, { article_id: to, text: c.text, stance: c.stance, importance: c.importance ?? undefined, quote: c.quote ?? undefined })
    }
    await db.deleteMany(claims, { where: { article_id: from } })
  } else if (table === 'images') {
    for (let r of await db.findMany(articleImages, { where: { article_id: from } })) {
      let im = r as { url: string; alt: string | null; caption: string | null; position: number }
      await db.create(articleImages, { article_id: to, url: im.url, alt: im.alt ?? undefined, caption: im.caption ?? undefined, position: im.position })
    }
    await db.deleteMany(articleImages, { where: { article_id: from } })
  } else if (table === 'links-from') {
    for (let r of await db.findMany(links, { where: { from_id: from } })) {
      let l = r as { to_id: string; rel: string; note: string | null }
      await db.create(links, { from_id: to, to_id: l.to_id, rel: l.rel, note: l.note ?? undefined })
    }
    await db.deleteMany(links, { where: { from_id: from } })
  } else {
    for (let r of await db.findMany(links, { where: { to_id: from } })) {
      let l = r as { from_id: string; rel: string; note: string | null }
      await db.create(links, { from_id: l.from_id, to_id: to, rel: l.rel, note: l.note ?? undefined })
    }
    await db.deleteMany(links, { where: { to_id: from } })
  }
}

async function main() {
  let write = process.argv.includes('--write')
  await ready()
  let rows = await db.findMany(articles, {})
  // Group by normalized canonical.
  let byCanon = new Map<string, Array<{ id: string; url: string; fetched: number; body: number }>>()
  let miscUpdates = 0
  for (let r of rows) {
    let a = r as { id: string; url_canonical: string; fetched_at: number; body_text: string | null }
    let norm = normalizeUrl(a.url_canonical)
    if (!byCanon.has(norm)) byCanon.set(norm, [])
    byCanon.get(norm)!.push({ id: a.id, url: a.url_canonical, fetched: a.fetched_at, body: (a.body_text ?? '').length })
  }
  let merged = 0
  // Phase 1: merge collapsing groups (delete losers BEFORE any rename —
  // the unslashed twin often already holds the target canonical).
  for (let group of byCanon.values()) {
    if (group.length < 2) continue
    // Winner: richest body, then earliest fetch.
    group.sort((a, b) => b.body - a.body || a.fetched - b.fetched)
    let winner = group[0]
    for (let loser of group.slice(1)) {
      merged++
      if (!write) continue
      await repoint('tags', loser.id, winner.id)
      await repoint('claims', loser.id, winner.id)
      await repoint('images', loser.id, winner.id)
      await repoint('links-from', loser.id, winner.id)
      await repoint('links-to', loser.id, winner.id)
      await db.query(articles).where({ id: loser.id }).delete()
    }
  }
  // Phase 2: rename survivors to canonical form.
  let renamed = 0
  for (let r of await db.findMany(articles, {})) {
    let a = r as { id: string; url_canonical: string }
    let norm = normalizeUrl(a.url_canonical)
    if (norm !== a.url_canonical) {
      renamed++
      if (write) await db.query(articles).where({ id: a.id }).update({ url_canonical: norm })
    }
  }
  // Queue rows reference URLs too.
  let qrows = await db.findMany(ingestQueue, {})
  let qfixed = 0
  for (let r of qrows) {
    let q = r as { id: number; url_canonical: string }
    let norm = normalizeUrl(q.url_canonical)
    if (norm !== q.url_canonical) {
      qfixed++
      if (write) await db.update(ingestQueue, q.id, { url_canonical: norm })
    }
  }
  void miscUpdates
  console.log(`${write ? 'APPLIED' : 'DRY RUN'} — articles: ${rows.length}, groups collapsing: ${[...byCanon.values()].filter((g) => g.length > 1).length}, merged: ${merged}, url renames: ${renamed}, queue renames: ${qfixed}`)
}

await main()
