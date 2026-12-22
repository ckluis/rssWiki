// Periodic failed-link sweep.
// Moves terminal queue failures (404s, paywalled 401/403s that beat the
// reader fallback, exhausted retries) to `skipped` so the `failed` bucket
// stays actionable (transient DNS/5xx worth one more retry).
// Safe to re-run: only touches rows still in `failed` status.
//
// Run: node --import remix/node-tsx app/scripts/sweep-dead-links.ts [--apply]
import { db, ready } from '../data/db.ts'
import { ingestQueue } from '../data/schema.ts'

let apply = process.argv.includes('--apply')
await ready()

type Row = { id: number; url_canonical: string; attempts: number; last_error: string | null }
let rows = (await db.findMany(ingestQueue, { where: { status: 'failed' }, orderBy: ['id', 'asc'], limit: 5000 })) as unknown as Row[]

let terminal: Row[] = []
let retryable: Row[] = []
for (let r of rows) {
  let err = r.last_error ?? ''
  let is404 = err.startsWith('HTTP 404')
  let isPaywall = /HTTP 40[13] blocked/.test(err)
  let exhausted = r.attempts >= 3
  if (is404 || isPaywall || exhausted) terminal.push(r)
  else retryable.push(r)
}

console.log(`failed total: ${rows.length} — terminal: ${terminal.length}, retryable: ${retryable.length}`)
for (let r of terminal.slice(0, 50)) {
  console.log(`  DEAD [attempts=${r.attempts}] ${r.url_canonical.slice(0, 90)} (${r.last_error?.slice(0, 60)})`)
}

if (!apply) {
  console.log('dry run — pass --apply to move terminal rows to skipped')
  process.exit(0)
}

let stamp = new Date().toISOString().slice(0, 10)
for (let r of terminal) {
  await db.update(ingestQueue, r.id, {
    status: 'skipped',
    last_error: `dead-link quarantined ${stamp}: ${r.last_error ?? ''}`.slice(0, 280),
    processed_at: Date.now(),
  })
}
console.log(`quarantined ${terminal.length} dead links`)
