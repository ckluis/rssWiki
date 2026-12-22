// Checks the feeds and reads what is new. The server runs this on a timer;
// run it by hand with: npm run update
import { db, ready } from '../data/db.ts'
import { update } from '../data/update.ts'

let minutes = Number(process.argv.find((a) => a.startsWith('--older-than='))?.split('=')[1] ?? 0)

await ready()
let start = Date.now()
let r = await update(db, { minAgeMs: minutes * 60_000 })
for (let p of r.problems) console.log(`feed problem: ${p}`)
if (r.feeds > 0 || r.added > 0 || r.failed > 0) {
  console.log(`update: ${r.feeds} feeds checked, ${r.queued} new links, ${r.added} articles added, ${r.failed} failed (${((Date.now() - start) / 1000).toFixed(1)}s)`)
}
