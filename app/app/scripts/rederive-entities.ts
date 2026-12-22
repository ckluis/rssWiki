// Re-derive entity/version tags over STORED body_text. No network, no LLM.
//
// Generalizes backfill-versions.ts: full entity re-derivation (gazetteer +
// versions + family tags) with the current derive.ts rules, then junk pruning,
// alias/canonical merges, and a tag-gardening report.
//
// Resume-safe: progress lives in tmp/rederive-entities.progress.json keyed by
// GAZETTEER_VERSION — processed articles are skipped unless --force.
//
//   node --import remix/node-tsx app/scripts/rederive-entities.ts [--force] [--limit N] [--dry-run] [--skip-graph-refresh]
//
// backfill-versions.ts is left untouched (older versions-only pass; still works).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { and } from 'remix/data-table/operators'

import { db, ready } from '../data/db.ts'
import { articles, articleTags, tags } from '../data/schema.ts'
import { domain } from '../domain/index.ts'
import { cliSkipsGraphRefresh, refreshGraphCache } from '../data/graph-cache.ts'
import {
  canonicalLabel,
  deriveEntities,
  deriveVariantTags,
  deriveVersions,
  GAZETTEER_VERSION,
  gazetteerEntries,
  isVersionedLabel,
  nearDuplicatePairs,
  normLabel,
} from '../utils/derive.ts'

const PROGRESS_PATH = './tmp/rederive-entities.progress.json'
const REPORT_PATH = './tmp/tag-gardening.md'

interface Progress {
  version: number
  done: string[]
}

function loadProgress(force: boolean): Set<string> {
  if (force) return new Set()
  try {
    if (!existsSync(PROGRESS_PATH)) return new Set()
    let p = JSON.parse(readFileSync(PROGRESS_PATH, 'utf8')) as Progress
    if (p.version !== GAZETTEER_VERSION) return new Set()
    return new Set(p.done)
  } catch {
    return new Set()
  }
}

function saveProgress(done: Set<string>) {
  mkdirSync('./tmp', { recursive: true })
  writeFileSync(PROGRESS_PATH, JSON.stringify({ version: GAZETTEER_VERSION, done: [...done] }))
}

type TagRow = { id: number; pref_label: string; kind: string }
interface RelRow {
  article_id: string
  tag_id: number
  relevance: number
  origin: string
}

async function main() {
  let args = process.argv.slice(2)
  let force = args.includes('--force')
  let dryRun = args.includes('--dry-run')
  let limitIdx = args.indexOf('--limit')
  let limit = limitIdx >= 0 ? Number(args[limitIdx + 1]) || 0 : 0

  await ready()
  let done = loadProgress(force)

  // --- preload everything (one scan each; no per-row N+1) ---
  let tagRows = (await db.findMany(tags, {})) as unknown as TagRow[]
  let byId = new Map<number, TagRow>()
  let byNorm = new Map<string, TagRow>()
  for (let t of tagRows) {
    byId.set(t.id, t)
    if (!byNorm.has(normLabel(t.pref_label))) byNorm.set(normLabel(t.pref_label), t)
  }
  let relRows = (await db.findMany(articleTags, {})) as unknown as RelRow[]
  // article_id → surviving (non-entity) tag ids + full row list for counts
  let tagsByArticle = new Map<string, Set<number>>()
  let originByArticle = new Map<string, Map<number, string>>()
  let countByTag = new Map<number, number>()
  for (let r of relRows) {
    if (!tagsByArticle.has(r.article_id)) {
      tagsByArticle.set(r.article_id, new Set())
      originByArticle.set(r.article_id, new Map())
    }
    tagsByArticle.get(r.article_id)!.add(r.tag_id)
    originByArticle.get(r.article_id)!.set(r.tag_id, r.origin)
    countByTag.set(r.tag_id, (countByTag.get(r.tag_id) ?? 0) + 1)
  }
  let articleRows = (await db.findMany(articles, {})) as unknown as Array<{
    id: string
    headline: string
    body_text: string | null
  }>

  let otherShare = () => {
    let total = [...countByTag.values()].reduce((a, b) => a + b, 0)
    let other = [...countByTag.entries()]
      .filter(([id]) => byId.get(id)?.kind === 'other')
      .reduce((a, [, c]) => a + c, 0)
    return { total, other, share: other / Math.max(1, total) }
  }
  let before = { tags: byId.size, ...otherShare() }
  console.log(
    `before: ${before.tags} tags, ${before.total} assignments, other-share ${before.share.toFixed(4)} (${before.other})`,
  )

  let ensureTag = async (label: string, kind: string): Promise<number> => {
    label = canonicalLabel(label)
    let hit = byNorm.get(normLabel(label))
    if (hit) return hit.id
    if (dryRun) return -1
    let created = (await db.create(tags, { pref_label: label, kind })) as unknown as { insertId: number }
    let row: TagRow = { id: Number(created.insertId), pref_label: label, kind }
    byId.set(row.id, row)
    byNorm.set(normLabel(label), row)
    return row.id
  }

  let attach = async (articleId: string, tagId: number, relevance: number, origin: string) => {
    if (tagId === -1) return false
    let set = tagsByArticle.get(articleId)
    if (set?.has(tagId)) return false
    if (!dryRun) {
      await db.create(articleTags, { article_id: articleId, tag_id: tagId, relevance, origin })
    }
    if (!set) {
      set = new Set()
      tagsByArticle.set(articleId, set)
    }
    set.add(tagId)
    originByArticle.get(articleId)?.set(tagId, origin)
    countByTag.set(tagId, (countByTag.get(tagId) ?? 0) + 1)
    return true
  }

  // --- 1. re-derive entity/version assignments over stored bodies ---
  let withBodies = articleRows.filter((a) => (a.body_text ?? '').length > 0)
  let fresh = withBodies.filter((a) => !done.has(a.id))
  let todo = limit > 0 ? fresh.slice(0, limit) : fresh
  console.log(`articles with bodies: ${withBodies.length}, skipped (done): ${withBodies.length - fresh.length}, to process: ${todo.length}`)

  let rederived = 0
  let attached = 0
  for (let [i, a] of todo.entries()) {
    let text = `${a.headline}\n\n${a.body_text ?? ''}`
    if (!dryRun) {
      await db.deleteMany(articleTags, { where: and({ article_id: a.id }, { origin: 'entity' }) })
      // Mirror the delete in memory: drop entity-origin rows for this article.
      let set = tagsByArticle.get(a.id)
      let origins = originByArticle.get(a.id)
      if (set && origins) {
        for (let [tid, origin] of [...origins.entries()]) {
          if (origin === 'entity') {
            set.delete(tid)
            origins.delete(tid)
            countByTag.set(tid, Math.max(0, (countByTag.get(tid) ?? 1) - 1))
          }
        }
      }
    } else {
      // Dry run: simulate the delete in memory only.
      let set = tagsByArticle.get(a.id)
      let origins = originByArticle.get(a.id)
      if (set && origins) {
        for (let [tid, origin] of [...origins.entries()]) {
          if (origin === 'entity') {
            set.delete(tid)
            countByTag.set(tid, Math.max(0, (countByTag.get(tid) ?? 1) - 1))
          }
        }
        originByArticle.set(a.id, new Map([...origins.entries()].filter(([, o]) => o !== 'entity')))
      }
    }
    for (let e of deriveEntities(text, 8, a.headline)) {
      let tagId = await ensureTag(e.label, e.kind)
      if (await attach(a.id, tagId, e.relevance, 'entity')) attached++
    }
    // Named-variant expansion (Owner → Family → Variant): the gazetteer
    // emits the family per span ("Leaf-5 Pro" → Pro); this adds the
    // qualified variant tag alongside it.
    for (let e of deriveVariantTags(text, a.headline)) {
      let tagId = await ensureTag(e.label, e.kind)
      if (await attach(a.id, tagId, e.relevance, 'entity')) attached++
    }
    for (let v of deriveVersions(text, a.headline)) {
      let tagId = await ensureTag(v.label, domain.vocabulary.familyKind)
      if (await attach(a.id, tagId, v.relevance, 'entity')) attached++
      let famId = await ensureTag(v.family, domain.vocabulary.familyKind)
      if (await attach(a.id, famId, 0.55, 'entity')) attached++
    }
    done.add(a.id)
    rederived++
    if ((i + 1) % 500 === 0) {
      console.log(`  …${i + 1}/${todo.length} (attached ${attached})`)
      if (!dryRun) saveProgress(done)
    }
  }
  if (!dryRun) saveProgress(done)
  console.log(`re-derived ${rederived} articles, attached ${attached} entity assignments`)

  // --- 2. rekindle: gazetteer kinds + version kinds win over stale 'other' ---
  // Also revert bogus 'version' kinds (mined phrases with trailing numbers
  // that an earlier lax check mislabeled) back to 'other' for pruning below.
  let gazKind = new Map(gazetteerEntries().map((e) => [normLabel(e.label), e.kind]))
  let rekindled = 0
  let reverted = 0
  for (let t of byId.values()) {
    let gaz = gazKind.get(normLabel(canonicalLabel(t.pref_label)))
    let want = gaz ?? (isVersionedLabel(t.pref_label) ? 'version' : null)
    if (want && t.kind !== want) {
      if (!dryRun) await db.update(tags, t.id, { kind: want })
      t.kind = want
      rekindled++
    } else if (!want && t.kind === 'version') {
      if (!dryRun) await db.update(tags, t.id, { kind: 'other' })
      t.kind = 'other'
      reverted++
    }
  }
  console.log(`rekindled ${rekindled} tags to gazetteer/version kinds, reverted ${reverted} bogus 'version' kinds`)

  // --- 3. aliases → canonical merges (re-point article_tags, delete losers) ---
  let merges: Array<{ from: string; to: string; moved: number }> = []
  for (let t of [...byId.values()]) {
    let canon = canonicalLabel(t.pref_label)
    if (normLabel(canon) === normLabel(t.pref_label)) continue
    let winnerId = await ensureTag(canon, gazKind.get(normLabel(canon)) ?? t.kind)
    if (winnerId === -1 || winnerId === t.id) continue
    let moved = 0
    // Re-point via the preloaded in-memory index (DB rows for this tag).
    let losers: RelRow[] = []
    for (let [aid, set] of tagsByArticle) {
      if (set.has(t.id)) losers.push({ article_id: aid, tag_id: t.id, relevance: 0.6, origin: originByArticle.get(aid)?.get(t.id) ?? 'entity' })
    }
    for (let l of losers) {
      if (!dryRun) {
        await db.deleteMany(articleTags, { where: and({ article_id: l.article_id }, { tag_id: t.id }) })
        let clash = tagsByArticle.get(l.article_id)?.has(winnerId)
        if (!clash) {
          await db.create(articleTags, { article_id: l.article_id, tag_id: winnerId, relevance: l.relevance, origin: l.origin })
        }
      }
      tagsByArticle.get(l.article_id)?.delete(t.id)
      if (!tagsByArticle.get(l.article_id)?.has(winnerId)) {
        tagsByArticle.get(l.article_id)?.add(winnerId)
        countByTag.set(winnerId, (countByTag.get(winnerId) ?? 0) + 1)
      }
      countByTag.set(t.id, Math.max(0, (countByTag.get(t.id) ?? 1) - 1))
      moved++
    }
    if (!dryRun) {
      await db.deleteMany(articleTags, { where: { tag_id: t.id } })
      await db.delete(tags, t.id)
    }
    byId.delete(t.id)
    byNorm.delete(normLabel(t.pref_label))
    countByTag.delete(t.id)
    merges.push({ from: t.pref_label, to: canon, moved })
  }
  console.log(`alias merges: ${merges.length} (${merges.map((m) => `${m.from}→${m.to} [${m.moved}]`).join(', ') || 'none'})`)

  // --- 4. prune junk: unused kind='other' tags ---
  let pruned = 0
  for (let t of [...byId.values()]) {
    if (t.kind !== 'other') continue
    if ((countByTag.get(t.id) ?? 0) === 0) {
      if (!dryRun) {
        await db.deleteMany(articleTags, { where: { tag_id: t.id } })
        await db.delete(tags, t.id)
      }
      byId.delete(t.id)
      byNorm.delete(normLabel(t.pref_label))
      countByTag.delete(t.id)
      pruned++
    }
  }
  console.log(`pruned ${pruned} orphan 'other' tags`)

  // --- 5. gardening analysis + report ---
  let after = { tags: byId.size, ...otherShare() }
  console.log(
    `after: ${after.tags} tags, ${after.total} assignments, other-share ${after.share.toFixed(4)} (${after.other})`,
  )
  let singletons = [...countByTag.entries()]
    .filter(([, c]) => c === 1)
    .map(([id]) => byId.get(id)?.pref_label ?? `?${id}`)
    .sort()
  let pairs = nearDuplicatePairs([...byId.values()].map((t) => t.pref_label))
  let mergeable = pairs.filter((p) => p.mergeable)
  let blocked = pairs.filter((p) => !p.mergeable)
  if (!dryRun) {
    mkdirSync('./tmp', { recursive: true })
    let lines = [
      '# Tag gardening report',
      '',
      `Generated by app/scripts/rederive-entities.ts (gazetteer v${GAZETTEER_VERSION}).`,
      'Only unambiguous merges are applied: identical normalized forms',
      '(modulo case/punctuation/plural) or explicit alias pairs listed here.',
      'Version siblings (Leaf 4 vs Leaf 5) are never merged.',
      '',
      '## Counts',
      '',
      `| metric | before | after |`,
      `|---|---|---|`,
      `| tags | ${before.tags} | ${after.tags} |`,
      `| assignments | ${before.total} | ${after.total} |`,
      `| other-kind assignments | ${before.other} | ${after.other} |`,
      `| other-share | ${before.share.toFixed(4)} | ${after.share.toFixed(4)} |`,
      '',
      `Articles re-derived this run: ${rederived} (resume-safe via tmp/rederive-entities.progress.json).`,
      `Entity assignments attached: ${attached}. Tags rekindled to gazetteer/version kinds: ${rekindled}.`,
      '',
      '## Alias merges applied',
      '',
      ...(merges.length > 0
        ? merges.map((m) => `- ${m.from} → ${m.to} (${m.moved} assignments re-pointed)`)
        : ['(none — every alias already resolves to its canonical tag)']),
      '',
      `Pruned orphan 'other' tags: ${pruned}.`,
      '',
      '## Singletons (tags with exactly 1 article)',
      '',
      `Count: ${singletons.length}`,
      '',
      ...(singletons.length > 0 ? singletons.map((s) => `- ${s}`) : ['(none)']),
      '',
      '## Near-duplicates (normalized Levenshtein ≤ 2)',
      '',
      `Mergeable pairs: ${mergeable.length}. Version-blocked pairs: ${blocked.length}.`,
      '',
      ...(mergeable.length > 0
        ? ['### Unambiguous (case/punctuation/plural) — safe to merge', '', ...mergeable.map((p) => `- (d=${p.dist}) ${p.a} | ${p.b}`), '']
        : []),
      ...(blocked.length > 0
        ? ['### Review-only — NOT merged (version siblings, acronym collisions)', '', ...blocked.map((p) => `- (d=${p.dist}) ${p.a} | ${p.b}`), '']
        : []),
    ]
    writeFileSync(REPORT_PATH, lines.join('\n'))
    console.log(`report written to ${REPORT_PATH}`)
  } else {
    console.log(`(dry run — report not written; singletons=${singletons.length}, mergeable=${mergeable.length}, blocked=${blocked.length})`)
  }
  // Theme 6: entity/tag merges rewrite article_tags — refresh the graph
  // cache once for the whole run (bulk pattern). Dry runs write nothing.
  if (!dryRun && !cliSkipsGraphRefresh()) await refreshGraphCache(db)
}

await main()
