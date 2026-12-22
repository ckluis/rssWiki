// Expensive drain: process queued URLs through ingestPage (fetch bodies,
// entities, claims, images), then one graph-cache refresh.
// Run: node --import remix/node-tsx app/scripts/process-queue.ts [--limit 25] [--retry-failed]
// The agent-facing equivalent is the MCP queue_process tool.

import { db, ready } from '../data/db.ts'
import { processQueue, queueStats } from '../data/queue.ts'

async function main() {
  let limit = Number(process.argv.find((a) => a.startsWith('--limit='))?.split('=')[1] ?? 25)
  let retryFailed = process.argv.includes('--retry-failed')
  await ready()
  let start = Date.now()
  let stats = await processQueue(db, limit, retryFailed)
  let q = await queueStats(db)
  console.log(
    `done in ${((Date.now() - start) / 1000).toFixed(1)}s — +${stats.done} articles, ${stats.skipped} skipped, ${stats.failed} failed` +
      ` | queue: ${q.pending} pending, ${q.done} done, ${q.failed} failed, ${q.skipped} skipped`,
  )
  for (let e of stats.errors.slice(0, 10)) console.log(`  ERR ${e.url} — ${e.error}`)
}

await main()
