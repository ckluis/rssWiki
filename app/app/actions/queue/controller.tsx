import { createController } from 'remix/router'
import type { Database } from 'remix/data-table'

import { requireDatabase } from '../../middleware/database.ts'
import { denyUnlessOwner } from '../../middleware/owner.ts'
import { routes } from '../../routes.ts'
import { sources } from '../../data/schema.ts'
import { listFailed, listPending, processQueue, queueStats } from '../../data/queue.ts'
import { QueuePage } from './page.tsx'

// The ingest queue, visible: what discovery found, what processed, what
// needs attention. Bounded synchronous drains (5 at a time) — the queue is
// small by design and every run reports exactly what happened.
const DRAIN_LIMIT = 5

async function model(db: Database, origin: string, notice: string | null) {
  let [stats, pending, failed, sourceRows] = await Promise.all([
    queueStats(db),
    listPending(db, 50),
    listFailed(db, 20),
    db.findMany(sources, {}),
  ])
  let sourceName = new Map<number, string>()
  for (let s of sourceRows) {
    let sr = s as { id: number; name: string }
    sourceName.set(sr.id, sr.name)
  }
  return (
    <QueuePage
      stats={stats}
      pending={pending}
      failed={failed}
      sourceName={Object.fromEntries(sourceName)}
      notice={notice}
      head={{
        description: 'The ingest work queue: discovered URLs waiting for body fetch and analysis, plus failures.',
        canonical: `${origin}/queue`,
      }}
    />
  )
}

export default createController(routes.queue, {
  actions: {
    async index(context) {
      let db = requireDatabase(context)
      return context.render(await model(db, context.url.origin, null))
    },
    async process(context) {
      let denied = denyUnlessOwner(context.request)
      if (denied) return denied
      let db = requireDatabase(context)
      let stats = await processQueue(db, DRAIN_LIMIT, false)
      let left = (await queueStats(db)).pending
      return context.render(
        await model(
          db,
          context.url.origin,
          `+${stats.done} articles, ${stats.skipped} skipped, ${stats.failed} failed — ${left} still pending.` +
            (stats.errors.length > 0 ? ` First error: ${stats.errors[0].error}` : ''),
        ),
      )
    },
    async retry(context) {
      let denied = denyUnlessOwner(context.request)
      if (denied) return denied
      let db = requireDatabase(context)
      let stats = await processQueue(db, DRAIN_LIMIT, true)
      let left = (await queueStats(db)).failed
      return context.render(
        await model(
          db,
          context.url.origin,
          `Retry pass: +${stats.done} articles, ${stats.failed} still failing — ${left} failed total.`,
        ),
      )
    },
  },
})
